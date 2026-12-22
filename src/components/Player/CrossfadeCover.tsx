import React, { useCallback, useEffect, useState } from 'react';
import { getFallbackCoverUrl } from '../../utils/coverUrlUpgrade';

export interface CrossfadeCoverProps {
  src?: string | null;
  alt?: string;
  youtubeId?: string | null;
  className?: string;
  fallbackIcon?: React.ReactNode;
}

interface LayerEntry {
  url: string;
  loaded: boolean;
}

const decodedUrls = new Set<string>();

/**
 * CrossfadeCover — Carátula con doble búfer sin parpadeo (inspirado en Liner `CrossfadeCover.tsx`).
 *
 * Mantiene visible la carátula saliente mientras la nueva se decodifica; en cuanto
 * termina `onLoad`, hace un fundido suave de 240 ms y retira la capa inferior,
 * eliminando por completo el flash negro/vacío entre pistas.
 */
export const CrossfadeCover: React.FC<CrossfadeCoverProps> = React.memo(
  ({ src, alt = '', youtubeId, className = 'w-full h-full object-cover', fallbackIcon }) => {
    const cleanSrc = (src || '').trim();
    const [layers, setLayers] = useState<LayerEntry[]>(() =>
      cleanSrc ? [{ url: cleanSrc, loaded: decodedUrls.has(cleanSrc) }] : []
    );

    useEffect(() => {
      if (!cleanSrc) {
        setLayers([]);
        return;
      }
      setLayers((prev) => {
        const top = prev[prev.length - 1];
        if (top && top.url === cleanSrc) return prev;
        const alreadyLoaded = decodedUrls.has(cleanSrc);
        if (alreadyLoaded) {
          // Si ya estaba decodificada en memoria, conservar solo la anterior 1 tick para el fundido
          const base = top ? [top] : [];
          return [...base, { url: cleanSrc, loaded: true }];
        }
        const trimmed = prev.slice(-1);
        return [...trimmed, { url: cleanSrc, loaded: false }];
      });
    }, [cleanSrc]);

    const handleLoad = useCallback((url: string) => {
      decodedUrls.add(url);
      if (decodedUrls.size > 64) {
        const oldest = decodedUrls.values().next().value;
        if (oldest) decodedUrls.delete(oldest);
      }
      setLayers((prev) => {
        const idx = prev.findIndex((l) => l.url === url);
        if (idx === -1) return prev;
        const updated = prev.map((l, i) => (i === idx ? { ...l, loaded: true } : l));
        // Cuando la capa superior ya cargó, descartar capas inferiores tras el fade
        if (idx === updated.length - 1 && updated.length > 1) {
          window.setTimeout(() => {
            setLayers((cur) => {
              const last = cur[cur.length - 1];
              return last && last.url === url && last.loaded ? [last] : cur;
            });
          }, 260);
        }
        return updated;
      });
    }, []);

    const handleError = useCallback(
      (url: string, imgEl: HTMLImageElement) => {
        const fallback = getFallbackCoverUrl(imgEl.src, youtubeId || undefined);
        if (fallback && imgEl.dataset.fallbackApplied !== fallback) {
          imgEl.dataset.fallbackApplied = fallback;
          imgEl.src = fallback;
          return;
        }
        setLayers((prev) => prev.filter((l) => l.url !== url));
      },
      [youtubeId]
    );

    if (layers.length === 0) {
      return <>{fallbackIcon || null}</>;
    }

    return (
      <div className="relative w-full h-full overflow-hidden">
        {layers.map((layer, index) => {
          const isBase = index === 0;
          const visible = isBase ? true : layer.loaded;
          return (
            <img
              key={`${layer.url}-${index}`}
              src={layer.url}
              alt={alt}
              referrerPolicy="no-referrer"
              draggable={false}
              decoding="async"
              onLoad={() => handleLoad(layer.url)}
              onError={(e) => handleError(layer.url, e.currentTarget)}
              style={{
                opacity: visible ? 1 : 0,
                transition: 'opacity 240ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className={`absolute inset-0 ${className}`}
            />
          );
        })}
      </div>
    );
  }
);

CrossfadeCover.displayName = 'CrossfadeCover';
export default CrossfadeCover;
