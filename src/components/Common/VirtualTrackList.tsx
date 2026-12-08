import React, { useEffect, useRef, useState } from 'react';

interface VirtualTrackListProps<T> {
  items: readonly T[];
  itemHeight?: number;
  overscan?: number;
  virtualizeThreshold?: number;
  gapPx?: number;
  className?: string;
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => React.ReactNode;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
}

/**
 * VirtualTrackList — Lista virtualizada ligera sin dependencias externas.
 *
 * Para listas pequeñas (<= virtualizeThreshold) renderiza de forma normal sin overhead.
 * Para listas largas (> 50 pistas) renderiza únicamente la ventana visible + overscan
 * escuchando de forma pasiva el contenedor desplazable más cercano.
 */
export function VirtualTrackList<T>({
  items,
  itemHeight = 62,
  overscan = 6,
  virtualizeThreshold = 50,
  gapPx = 8,
  className = '',
  getKey,
  renderItem,
  scrollContainerRef,
}: VirtualTrackListProps<T>): React.ReactElement {
  const hostRef = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: Math.min(items.length, 32),
  });

  const shouldVirtualize = items.length > virtualizeThreshold;
  const stride = itemHeight + gapPx;

  useEffect(() => {
    if (!shouldVirtualize) return;

    const findScrollParent = (el: HTMLElement | null): HTMLElement | null => {
      if (scrollContainerRef?.current) return scrollContainerRef.current;
      let node = el?.parentElement ?? null;
      while (node) {
        const style = window.getComputedStyle(node);
        if (/(auto|scroll)/.test(style.overflowY)) {
          return node;
        }
        node = node.parentElement;
      }
      return null;
    };

    const container = findScrollParent(hostRef.current);
    if (!container) return;

    let rafId = 0;

    const recompute = () => {
      rafId = 0;
      const host = hostRef.current;
      if (!host) return;
      const containerRect = container.getBoundingClientRect();
      const hostRect = host.getBoundingClientRect();
      const offsetTop = Math.max(0, containerRect.top - hostRect.top);
      const viewportH = container.clientHeight || 520;

      const start = Math.max(0, Math.floor(offsetTop / stride) - overscan);
      const visibleCount = Math.ceil(viewportH / stride) + overscan * 2;
      const end = Math.min(items.length, start + visibleCount);

      setRange((prev) =>
        prev.start === start && prev.end === end ? prev : { start, end }
      );
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(recompute);
      }
    };

    recompute();
    container.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [items.length, overscan, scrollContainerRef, shouldVirtualize, stride]);

  if (!shouldVirtualize) {
    return (
      <div className={`space-y-2 ${className}`}>
        {items.map((item, idx) => (
          <React.Fragment key={getKey(item, idx)}>{renderItem(item, idx)}</React.Fragment>
        ))}
      </div>
    );
  }

  const safeStart = Math.max(0, Math.min(range.start, items.length));
  const safeEnd = Math.max(safeStart, Math.min(range.end, items.length));
  const topPad = safeStart * stride;
  const bottomPad = Math.max(0, (items.length - safeEnd) * stride);

  return (
    <div ref={hostRef} className={className}>
      {topPad > 0 && <div style={{ height: `${topPad}px` }} aria-hidden="true" />}
      <div className="space-y-2">
        {items.slice(safeStart, safeEnd).map((item, offset) => {
          const idx = safeStart + offset;
          return (
            <React.Fragment key={getKey(item, idx)}>{renderItem(item, idx)}</React.Fragment>
          );
        })}
      </div>
      {bottomPad > 0 && <div style={{ height: `${bottomPad}px` }} aria-hidden="true" />}
    </div>
  );
}
