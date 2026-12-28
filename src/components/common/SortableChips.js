import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';

const sameOrder = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// Yan yana dizilen kodların sürükleyerek sıralanması. Fareyle kodun her yerinden,
// dokunmatik ekranda (sayfa kaydırma bozulmasın diye) yalnızca noktalı tutamaktan
// tutulur. Tutamak seçiliyken ok tuşları da çalışır.
//
// Sürükleme sırasında öğeler DOM'da yer değiştirmez, yalnızca CSS "order" değişir;
// böylece dokunma kopmaz. onReorder(yeniSira) kaydı bitirene kadar yeni sıra gösterilir.
const SortableChips = ({ items, onReorder, renderItem, itemClassName = 'chip' }) => {
    const boxRef = useRef(null);
    const pressRef = useRef(null); // { item, x, y, active }
    const orderRef = useRef(null);
    const [order, setOrderState] = useState(null);
    const [dragging, setDragging] = useState(null);

    const setOrder = useCallback((next) => { orderRef.current = next; setOrderState(next); }, []);

    // Kayıt sürerken eklenen ya da silinen kodlar da doğru görünsün.
    const shown = order
        ? [...order.filter(i => items.includes(i)), ...items.filter(i => !order.includes(i))]
        : items;

    const commit = async (next) => {
        if (sameOrder(next, items)) { setOrder(null); return; }
        setOrder(next);
        await onReorder(next);
        if (orderRef.current === next) setOrder(null);
    };

    const cancel = useCallback(() => {
        pressRef.current = null;
        setDragging(null);
        setOrder(null);
    }, [setOrder]);

    useEffect(() => {
        if (dragging === null) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') cancel(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [dragging, cancel]);

    const handlePointerDown = (e) => {
        if (e.button !== 0 || pressRef.current) return;
        const el = e.target.closest('[data-sort-item]');
        const onGrip = !!e.target.closest('[data-grip]');
        if (!el || (!onGrip && (e.pointerType !== 'mouse' || e.target.closest('button, input')))) return;
        pressRef.current = { item: el.dataset.sortItem, x: e.clientX, y: e.clientY, active: false };
        boxRef.current.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e) => {
        const press = pressRef.current;
        if (!press) return;
        if (!press.active) {
            if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5) return;
            press.active = true;
            setDragging(press.item);
            setOrder(shown);
        }

        // İmlece en yakın kodu bul; ortasının solundaysa önüne, sağındaysa arkasına geç.
        let nearest = null;
        let best = Infinity;
        boxRef.current.querySelectorAll('[data-sort-item]').forEach(el => {
            const r = el.getBoundingClientRect();
            const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right);
            const dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
            const distance = dx + dy * 1000; // önce en yakın satır, sonra o satırda en yakın kod
            if (distance < best) { best = distance; nearest = { item: el.dataset.sortItem, middle: (r.left + r.right) / 2 }; }
        });
        if (!nearest || nearest.item === press.item) return;

        const current = orderRef.current;
        const without = current.filter(i => i !== press.item);
        const at = without.indexOf(nearest.item) + (e.clientX > nearest.middle ? 1 : 0);
        const next = [...without.slice(0, at), press.item, ...without.slice(at)];
        if (!sameOrder(next, current)) setOrder(next);
    };

    const handlePointerUp = () => {
        const press = pressRef.current;
        pressRef.current = null;
        if (!press || !press.active) return;
        setDragging(null);
        commit(orderRef.current);
    };

    const handleGripKey = (e, item) => {
        const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const from = shown.indexOf(item);
        const to = from + step;
        if (to < 0 || to >= shown.length) return;
        const next = [...shown];
        next.splice(from, 1);
        next.splice(to, 0, item);
        commit(next);
    };

    return (
        <div
            ref={boxRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={cancel}
            className={`flex flex-wrap gap-2 ${dragging !== null ? 'cursor-grabbing' : ''}`}
        >
            {items.map(item => {
                const custom = renderItem(item);
                const isDragging = dragging === item;
                return (
                    <div
                        key={item}
                        data-sort-item={item}
                        style={{ order: shown.indexOf(item) }}
                        className={custom.plain ? '' : `${itemClassName} select-none ${dragging === null ? 'cursor-grab' : ''} ${isDragging ? '!border-gold-500 ring-2 ring-gold-400 shadow-lift' : ''}`}
                    >
                        {!custom.plain && items.length > 1 && (
                            <button
                                type="button"
                                data-grip
                                onKeyDown={(e) => handleGripKey(e, item)}
                                style={{ touchAction: 'none' }}
                                aria-label={`${item} kodunu taşı`}
                                title="Sürükleyerek taşı"
                                className="-ml-1.5 -my-1.5 py-1.5 text-ink-300 dark:text-ink-500 hover:text-gold-500 cursor-[inherit]"
                            >
                                <GripVertical size={13} />
                            </button>
                        )}
                        {custom.node}
                    </div>
                );
            })}
        </div>
    );
};

export default SortableChips;
