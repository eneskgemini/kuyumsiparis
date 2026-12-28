import React, { useState, useCallback, useEffect, useRef, Suspense, lazy } from 'react';
import { doc, updateDoc, collection, addDoc, serverTimestamp, query, where, onSnapshot } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { LogOut, LayoutDashboard, Box, ClipboardList, Image as ImageIcon, Sparkles, MessageSquare, Settings, Store, Loader2, CheckSquare, X, Trash, BookOpen } from 'lucide-react';
import { db, auth } from '../../config/firebase';
import { DEFAULT_LOGO_URL } from '../../utils/constants';
import { uploadImageToStorage } from '../../utils/helpers';

// Alt Bileşen İçe Aktarımları
import ConfirmationModal from '../common/ConfirmationModal';
import AdminDashboard from './AdminDashboard';
import AdminProductManager from './AdminProductManager';
import AdminOrderManager from './AdminOrderManager';
import AdminCatalogueManager from './AdminCatalogueManager';
import AdminSettings from './AdminSettings';
import EmbeddedTool from '../studio/EmbeddedTool';

// Mesajlaşma ağır bir modül — yalnızca sekmesine tıklandığında yükleniyor.
const MessagingModule = lazy(() => import('../messaging/MessagingModule'));

const TabLoading = () => (
    <div className="flex items-center justify-center gap-2 text-ink-400 py-24">
        <Loader2 size={18} className="animate-spin" /> Yükleniyor...
    </div>
);

const NAV_ITEMS = [
    { key: 'dashboard', label: 'Özet', icon: LayoutDashboard },
    { key: 'products', label: 'Ürün Yönetimi', icon: Box },
    { key: 'orders', label: 'Siparişler', icon: ClipboardList },
    { key: 'catalogue', label: 'Katalog', icon: ImageIcon },
    { key: 'social', label: 'Stüdyo', icon: Sparkles },
    { key: 'layout', label: 'Katalog Dizimi', icon: BookOpen },
    { key: 'messages', label: 'Mesajlar', icon: MessageSquare },
    { key: 'settings', label: 'Ayarlar', icon: Settings },
];

// public/araclar altındaki bağımsız uygulamalar. Güncellemek için yalnızca
// ilgili HTML dosyasını yenisiyle değiştirmek yeterli.
const TOOLS = [
    { key: 'social', title: 'Sahra Rötuş', src: '/araclar/sahra-rotus.html' },
    { key: 'layout', title: 'Sahra Katalog', src: '/araclar/sahra-katalog.html' },
];
const isToolTab = (key) => TOOLS.some(t => t.key === key);

const AdminPanelContent = ({ user, currentUserProfile, appId, products, orders, onClose, handleDeleteProduct, handleDeleteMultipleProducts, handleUpdateStatus, setNotification, onCreateNewOrder, onViewOrder, handleDeleteOrder, logoUrl }) => {
    const getAdminParams = () => {
        try {
            const params = new URLSearchParams(window.location.search);
            return { tab: params.get('tab') || "dashboard" };
        } catch (e) { return { tab: "dashboard" }; }
    };
    const [activeTab, setActiveTab] = useState(getAdminParams().tab);

    // Bir araç ilk açıldığında yüklenir ve panel kapanana kadar açık kalır:
    // başka sekmeye geçince süren rötuş işi ya da açık katalog kaybolmaz.
    const [openedTools, setOpenedTools] = useState(() => new Set());
    const studioRef = useRef(null);
    useEffect(() => {
        if (isToolTab(activeTab)) setOpenedTools(prev => (prev.has(activeTab) ? prev : new Set(prev).add(activeTab)));
    }, [activeTab]);

    // Ücretli rötuş sürerken panelden çıkılırsa iş yarıda kalır; önce sor.
    const confirmLeave = () => !studioRef.current?.isBusy()
        || window.confirm('Stüdyoda rötuş devam ediyor. Şimdi çıkarsan yarıda kalır. Yine de çıkılsın mı?');

    const [dashboardDate, setDashboardDate] = useState(new Date());
    const [dragActive, setDragActive] = useState(false);
    const [newProduct, setNewProduct] = useState({ code: '', gram: '', category: 'Yüzük', subcategory: 'AS-B', imageUrl: '', imageFile: null });
    const [isLoading, setIsLoading] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const scrollContainerRef = useRef(null);
    const seenMessageIds = useRef(new Set());
    const isFirstMessagesSnapshot = useRef(true);

    // "Ürün Yönetimi" başlığı (Seç / Toplam Ürün çubuğu) BİLEREK burada, scroll
    // olan alanın DIŞINDA tutuluyor (aşağıdaki JSX'te ayrı bir "flex-shrink-0"
    // kutu içinde). Önceden bu başlık AdminProductManager'ın içindeydi ve
    // "position: sticky" ile en üstte tutulmaya çalışılıyordu, ama bazı
    // durumlarda (tarayıcı/OS'e göre) ürün kartları yine de başlığın üstünden
    // geçiyormuş gibi görünüyordu. Başlığı fiziksel olarak scroll edilen
    // alanın dışına çıkarınca bu sorun kökten imkansız hale geliyor - artık
    // hiçbir şey onun "üstünde" render olamaz, çünkü aynı kaydırılabilir
    // kutunun içinde değil.
    const [selectionMode, setSelectionMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);

    useEffect(() => {
        if (activeTab !== 'products') {
            setSelectionMode(false);
            setSelectedIds(new Set());
        }
    }, [activeTab]);

    const toggleSelectionMode = useCallback(() => {
        setSelectionMode(prev => {
            if (prev) setSelectedIds(new Set());
            return !prev;
        });
    }, []);

    const toggleSelect = useCallback((id) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    }, []);

    const executeBulkDelete = useCallback(() => {
        if (selectedIds.size > 0 && handleDeleteMultipleProducts) {
            handleDeleteMultipleProducts(Array.from(selectedIds));
        }
        setSelectedIds(new Set());
        setSelectionMode(false);
        setBulkDeleteConfirmOpen(false);
    }, [selectedIds, handleDeleteMultipleProducts]);

    // Tarayıcı bildirim izni: sayfa ilk açıldığında bir kere sorulur.
    useEffect(() => {
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission().catch(() => {});
        }
    }, []);

    // Kısa, hoş bir "ding" sesi — dosya gerektirmeden Web Audio API ile üretiliyor.
    const playMessageSound = () => {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            const ctx = new AudioCtx();
            const now = ctx.currentTime;
            [880, 1320].forEach((freq, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.value = freq;
                const start = now + i * 0.12;
                gain.gain.setValueAtTime(0, start);
                gain.gain.linearRampToValueAtTime(0.25, start + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
                osc.connect(gain).connect(ctx.destination);
                osc.start(start);
                osc.stop(start + 0.3);
            });
            setTimeout(() => { ctx.close().catch(() => {}); }, 800);
        } catch (e) { console.error('[Mesaj sesi] Çalınamadı:', e); }
    };

    // Yeni mesaj geldiğinde (hangi sekmede olursa olsun, admin paneli açıkken)
    // tarayıcı bildirimi göster ve ses çal. Mesajlar sekmesine girmeye gerek yok.
    useEffect(() => {
        if (!user || !user.uid) return;
        seenMessageIds.current = new Set();
        isFirstMessagesSnapshot.current = true;
        const q = query(collection(db, 'artifacts', appId, 'public', 'data', 'messages'), where('receiverId', '==', user.uid));
        const unsub = onSnapshot(q, (snap) => {
            if (isFirstMessagesSnapshot.current) {
                // İlk yüklemede mevcut mesaj geçmişini "zaten görülmüş" say;
                // yalnızca bundan sonra gelen yeni mesajlar bildirim tetikler.
                snap.docs.forEach(d => seenMessageIds.current.add(d.id));
                isFirstMessagesSnapshot.current = false;
                return;
            }
            snap.docChanges().forEach((change) => {
                if (change.type !== 'added' || seenMessageIds.current.has(change.doc.id)) return;
                seenMessageIds.current.add(change.doc.id);
                const m = change.doc.data();
                playMessageSound();
                try {
                    if ('Notification' in window && Notification.permission === 'granted') {
                        const title = m.senderName || 'Yeni Mesaj';
                        const body = m.type === 'image' ? '📷 Görsel gönderildi' : m.type === 'file' ? `📎 ${m.fileName || 'Dosya gönderildi'}` : (m.content || 'Yeni mesaj');
                        const notif = new Notification(title, { body, icon: logoUrl || DEFAULT_LOGO_URL, tag: 'sahra-message-' + change.doc.id });
                        notif.onclick = () => { window.focus(); };
                    }
                } catch (e) { console.error('[Mesaj bildirimi] Gösterilemedi:', e); }
            });
        }, (err) => console.error('[Mesaj bildirimi] Dinlenemedi:', err));
        return () => unsub();
    }, [user, appId, logoUrl]);

    const handleClose = () => { if (confirmLeave()) onClose(); };
    const handleLogout = async () => {
        if (!confirmLeave()) return;
        if (currentUserProfile && currentUserProfile.uid) {
            try {
                await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'app_users', currentUserProfile.uid), {
                    isOnline: false
                });
            } catch(e) { console.error(e); }
        }
        await signOut(auth);
        window.location.reload();
    };

    const startEditing = useCallback((product) => {
        setEditingId(product.id);
        setNewProduct(Object.assign({}, { code: product.code, gram: product.gram, category: product.category, subcategory: product.subcategory || 'Genel', imageUrl: product.imageUrl, imageFile: null }));
        if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
    }, []);

    const cancelEditing = useCallback(() => { setEditingId(null); setNewProduct({ code: '', gram: '', category: 'Yüzük', subcategory: 'AS-B', imageUrl: '', imageFile: null }); }, []);

    const handleDrag = (e) => { e.preventDefault(); e.stopPropagation(); if (e.type === "dragenter" || e.type === "dragover") { setDragActive(true); } else if (e.type === "dragleave") { setDragActive(false); } };
    const handleDrop = (e) => { e.preventDefault(); e.stopPropagation(); setDragActive(false); if (e.dataTransfer.files && e.dataTransfer.files[0]) { setNewProduct(Object.assign({}, newProduct, { imageFile: e.dataTransfer.files[0] })); } };

    const handleAddProduct = async (e) => {
        e.preventDefault();
        if(!newProduct.code || !newProduct.gram) return alert("Lütfen kod ve gram giriniz.");
        const normalizedCode = newProduct.code.trim().toLowerCase();
        if (products.some(p => p.code.trim().toLowerCase() === normalizedCode && p.id !== editingId)) { setNotification({ type: 'error', message: 'Bu kod ile zaten bir ürün mevcut' }); return; }
        setIsLoading(true);
        try {
            let finalImageUrl = newProduct.imageUrl || logoUrl || DEFAULT_LOGO_URL;
            // Görseller artık Firestore belgesine devasa bir metin (base64) olarak değil,
            // Firebase Storage'a yüklenip sadece küçük bir link olarak kaydediliyor.
            // Bu sayede ürün listesinin ilk yüklenmesi çok daha hızlı oluyor.
            if (newProduct.imageFile) finalImageUrl = (await uploadImageToStorage(newProduct.imageFile, 'products')).url;
            const productData = Object.assign({}, { code: newProduct.code, gram: newProduct.gram, category: newProduct.category, subcategory: newProduct.subcategory, imageUrl: finalImageUrl });
            if (editingId) { await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'products', editingId), Object.assign({}, productData, { updatedAt: serverTimestamp() })); setNotification({ type: 'success', message: 'Ürün güncellendi' }); setEditingId(null); }
            else { await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'products'), Object.assign({}, productData, { createdAt: serverTimestamp() })); setNotification({ type: 'success', message: 'Ürün eklendi' }); }
            setNewProduct({ code: '', gram: '', category: newProduct.category, subcategory: newProduct.subcategory, imageUrl: '', imageFile: null });
        } catch (error) { setNotification({ type: 'error', message: error.message }); } finally { setIsLoading(false); }
    };

    return (
        <div className="flex flex-col md:flex-row h-screen bg-stone-50 dark:bg-ink-950">
            <div className="md:w-64 bg-white dark:bg-ink-900 border-b md:border-b-0 md:border-r border-stone-200 dark:border-ink-700 text-ink-900 dark:text-ink-100 flex flex-col flex-shrink-0">
                <div className="p-6 border-b border-stone-100 dark:border-ink-800 flex flex-col items-center relative">
                    <div className="w-16 h-16 bg-stone-100 dark:bg-ink-800 rounded-full flex items-center justify-center mb-3 text-xl font-bold text-gold-600 dark:text-gold-400 overflow-hidden ring-1 ring-stone-200 dark:ring-ink-700">{user.photoURL ? <img src={user.photoURL} className="w-full h-full object-cover" alt="Profil"/> : user.email[0].toUpperCase()}</div>
                    <div className="text-sm font-bold text-ink-900 dark:text-ink-100 truncate max-w-full">{user.email}</div>
                    <div className="text-[11px] text-ink-400 font-semibold uppercase tracking-wide mt-0.5">Yönetici</div>
                </div>

                <nav className="flex-1 p-3 space-y-1 overflow-x-auto md:overflow-visible flex md:flex-col custom-scrollbar">
                    {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
                        <button key={key} onClick={() => setActiveTab(key)} className={`sidebar-link whitespace-nowrap md:whitespace-normal ${activeTab === key ? 'bg-ink-900 dark:bg-ink-700 text-white dark:text-stone-50 shadow-soft' : 'text-ink-500 dark:text-ink-400 hover:bg-stone-100 dark:hover:bg-ink-800 hover:text-ink-900 dark:hover:text-gold-300'}`}>
                            <Icon size={17} className={activeTab === key ? 'text-gold-400' : ''}/> {label}
                        </button>
                    ))}
                </nav>
                <div className="p-4 border-t border-stone-100 dark:border-ink-800 space-y-2 hidden md:block">
                    <button onClick={handleClose} className="btn-secondary w-full !py-2.5"><Store size={15}/> Mağazaya Dön</button>
                    <button onClick={handleLogout} className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 text-red-600 dark:text-red-400 rounded-xl text-xs font-bold transition-colors"><LogOut size={14}/> Çıkış Yap</button>
                </div>

                 <div className="p-4 border-t border-stone-100 dark:border-ink-800 flex gap-2 md:hidden">
                    <button onClick={handleClose} className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-stone-100 dark:bg-ink-800 hover:bg-stone-200 dark:hover:bg-ink-700 rounded-lg text-xs font-bold text-ink-700 dark:text-ink-200">Mağaza</button>
                    <button onClick={handleLogout} className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 text-red-600 dark:text-red-400 rounded-lg text-xs font-bold"><LogOut size={14}/></button>
                </div>
            </div>

            <div className="flex-1 flex flex-col overflow-hidden relative min-h-0">
                {TOOLS.filter(t => openedTools.has(t.key)).map(({ key, title, src }) => (
                    <EmbeddedTool key={key} ref={key === 'social' ? studioRef : null} title={title} src={src} active={activeTab === key} />
                ))}
                {activeTab === 'products' && (
                    <div className="p-4 md:p-8 pb-0 flex-shrink-0">
                        <ConfirmationModal
                            isOpen={bulkDeleteConfirmOpen}
                            onClose={() => setBulkDeleteConfirmOpen(false)}
                            onConfirm={executeBulkDelete}
                            title="Seçili Ürünleri Sil"
                            message={`${selectedIds.size} ürünü silmek istediğinize emin misiniz? Bu işlem geri alınamaz.`}
                        />
                        <div className="card p-4 flex flex-col md:flex-row justify-between items-center mb-2 gap-4">
                            <h2 className="text-2xl font-bold text-ink-900 dark:text-ink-100 flex items-center gap-2"><Box className="text-gold-500"/> Ürün Yönetimi</h2>
                            <div className="flex items-center gap-4 w-full md:w-auto justify-between md:justify-end">
                                {selectionMode ? (
                                    <div className="flex items-center gap-2">
                                        <span className="text-sm font-bold text-ink-500 dark:text-ink-400">{selectedIds.size} seçili</span>
                                        <button
                                            onClick={() => setBulkDeleteConfirmOpen(true)}
                                            disabled={selectedIds.size === 0}
                                            className="btn-danger py-2 px-3 text-sm flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                                        >
                                            <Trash size={14}/> Seçilenleri Sil
                                        </button>
                                        <button onClick={toggleSelectionMode} className="btn-secondary py-2 px-3 text-sm flex items-center gap-1.5">
                                            <X size={14}/> Vazgeç
                                        </button>
                                    </div>
                                ) : (
                                    <button onClick={toggleSelectionMode} className="btn-secondary py-2 px-3 text-sm flex items-center gap-1.5">
                                        <CheckSquare size={14}/> Seç
                                    </button>
                                )}
                                <div className="text-right"><div className="text-xs font-bold text-ink-400 dark:text-ink-500 uppercase tracking-wide">Toplam Ürün</div><div className="text-2xl font-bold text-ink-900 dark:text-ink-100">{products.length} <span className="text-sm font-semibold text-ink-400 dark:text-ink-500">Adet</span></div></div>
                            </div>
                        </div>
                    </div>
                )}
                <div className={`flex-1 overflow-y-auto p-4 md:p-8 relative custom-scrollbar ${isToolTab(activeTab) ? 'hidden' : ''}`} ref={scrollContainerRef}>
                    {activeTab === 'dashboard' && <AdminDashboard products={products} orders={orders} dashboardDate={dashboardDate} setDashboardDate={setDashboardDate} onViewOrder={onViewOrder} />}
                    {activeTab === 'products' && <AdminProductManager products={products} editingId={editingId} startEditing={startEditing} cancelEditing={cancelEditing} handleDeleteProduct={handleDeleteProduct} handleAddProduct={handleAddProduct} newProduct={newProduct} setNewProduct={setNewProduct} dragActive={dragActive} handleDrag={handleDrag} handleDrop={handleDrop} isLoading={isLoading} logoUrl={logoUrl} selectionMode={selectionMode} selectedIds={selectedIds} onToggleSelect={toggleSelect} />}
                    {activeTab === 'orders' && <AdminOrderManager orders={orders} onCreateNewOrder={onCreateNewOrder} onViewOrder={onViewOrder} handleUpdateStatus={handleUpdateStatus} handleDeleteOrder={handleDeleteOrder} />}
                    {activeTab === 'catalogue' && <AdminCatalogueManager appId={appId} setNotification={setNotification} />}
                    {activeTab === 'messages' && <div className="h-full pb-10"><h2 className="text-2xl font-bold text-ink-900 dark:text-ink-100 mb-4">Mesajlar</h2><Suspense fallback={<TabLoading />}><MessagingModule appId={appId} currentUserProfile={currentUserProfile} /></Suspense></div>}
                    {activeTab === 'settings' && <AdminSettings setNotification={setNotification} currentUid={user.uid} />}
                </div>
            </div>
        </div>
    );
};

export default AdminPanelContent;
