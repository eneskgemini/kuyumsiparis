import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';

const siteTheme = () => (document.documentElement.classList.contains('dark') ? 'dark' : 'light');

// public/araclar altındaki bağımsız bir HTML uygulamasını panelin içinde açar.
// Aktif olmadığında kaldırılmaz, yalnızca görünmez olur; böylece içindeki iş sürer.
const EmbeddedTool = forwardRef(({ title, src, active }, ref) => {
    const frameRef = useRef(null);
    const [loaded, setLoaded] = useState(false);

    useImperativeHandle(ref, () => ({
        // Sahra Rötuş, çalışan ya da sırada bekleyen iş varken "Durdur" düğmesini gösterir.
        isBusy: () => {
            try {
                const stop = frameRef.current.contentDocument.getElementById('btnStop');
                return !!stop && !stop.hidden;
            } catch (e) { return false; }
        },
    }), []);

    // Uygulamanın teması "Sistem"de bırakıldıysa sitenin açık/koyu moduna uysun.
    const syncTheme = useCallback(() => {
        try {
            const root = frameRef.current.contentDocument.documentElement;
            if (root.dataset.theme === 'auto') root.dataset.theme = siteTheme();
        } catch (e) { /* sayfa henüz hazır değil */ }
    }, []);

    useEffect(() => {
        let previous = siteTheme();
        const observer = new MutationObserver(() => {
            const next = siteTheme();
            if (next === previous) return;
            try {
                const root = frameRef.current.contentDocument.documentElement;
                const chosen = JSON.parse(window.localStorage.getItem('sahraRotus.v1') || '{}').theme || 'auto';
                if (root.dataset.theme && chosen === 'auto') root.dataset.theme = next;
            } catch (e) { /* yoksay */ }
            previous = next;
        });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        return () => observer.disconnect();
    }, []);

    const handleLoad = () => { setLoaded(true); syncTheme(); };

    return (
        <div className={`absolute inset-0 bg-stone-50 dark:bg-ink-950 ${active ? '' : 'invisible pointer-events-none'}`} aria-hidden={!active}>
            {!loaded && (
                <div className="absolute inset-0 flex items-center justify-center gap-2 text-ink-400">
                    <Loader2 size={18} className="animate-spin" /> Yükleniyor...
                </div>
            )}
            <iframe
                ref={frameRef}
                src={src}
                title={title}
                onLoad={handleLoad}
                allow="clipboard-write; fullscreen"
                className="relative w-full h-full border-0 block"
            />
        </div>
    );
});

export default EmbeddedTool;
