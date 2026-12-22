import { useEffect, useRef, useState, type RefObject } from 'react';

export interface VirtualWindow {
  startIndex: number;
  endIndex: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
  isVirtualized: boolean;
}

export function computeVirtualWindow(params: {
  itemCount: number;
  itemHeight: number;
  scrollTop: number;
  viewportHeight: number;
  overscan?: number;
  threshold?: number;
}): VirtualWindow {
  const {
    itemCount,
    itemHeight,
    scrollTop,
    viewportHeight,
    overscan = 8,
    threshold = 40,
  } = params;

  if (itemCount <= 0) {
    return { startIndex: 0, endIndex: 0, topSpacerPx: 0, bottomSpacerPx: 0, isVirtualized: false };
  }

  if (itemCount <= threshold || itemHeight <= 0 || viewportHeight <= 0) {
    return {
      startIndex: 0,
      endIndex: itemCount,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      isVirtualized: false,
    };
  }

  const safeScrollTop = Math.max(0, scrollTop);
  const firstVisible = Math.floor(safeScrollTop / itemHeight);
  const visibleCount = Math.ceil(viewportHeight / itemHeight);

  const startIndex = Math.max(0, firstVisible - overscan);
  const endIndex = Math.min(itemCount, firstVisible + visibleCount + overscan);

  const topSpacerPx = startIndex * itemHeight;
  const bottomSpacerPx = Math.max(0, (itemCount - endIndex) * itemHeight);

  return {
    startIndex,
    endIndex,
    topSpacerPx,
    bottomSpacerPx,
    isVirtualized: true,
  };
}

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement || null;
  while (node) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

/**
 * useVirtualList — Windowing ligero sin dependencias externas.
 * Mantiene el DOM constante (< 40 nodos) para listas de cientos o miles de canciones.
 */
export function useVirtualList(options: {
  itemCount: number;
  itemHeight: number;
  overscan?: number;
  threshold?: number;
  scrollContainerRef?: RefObject<HTMLElement | null>;
}) {
  const { itemCount, itemHeight, overscan = 8, threshold = 40, scrollContainerRef } = options;
  const listRef = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState({ scrollTop: 0, viewportHeight: 720 });

  const shouldVirtualize = itemCount > threshold;

  useEffect(() => {
    if (!shouldVirtualize || typeof window === 'undefined') return;
    const listEl = listRef.current;
    const scrollEl = scrollContainerRef?.current || findScrollParent(listEl);
    if (!scrollEl) return;

    let rafId = 0;
    const update = () => {
      rafId = 0;
      const listOffsetTop = listEl ? listEl.offsetTop : 0;
      const relativeScroll = Math.max(0, scrollEl.scrollTop - listOffsetTop);
      const vh = scrollEl.clientHeight || window.innerHeight || 720;
      setMetrics((prev) =>
        Math.abs(prev.scrollTop - relativeScroll) < itemHeight * 0.5 &&
        prev.viewportHeight === vh
          ? prev
          : { scrollTop: relativeScroll, viewportHeight: vh }
      );
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(update);
    };

    update();
    scrollEl.addEventListener('scroll', onScroll, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onScroll) : null;
    ro?.observe(scrollEl);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      scrollEl.removeEventListener('scroll', onScroll);
      ro?.disconnect();
    };
  }, [shouldVirtualize, itemHeight, scrollContainerRef]);

  const windowSlice = computeVirtualWindow({
    itemCount,
    itemHeight,
    scrollTop: metrics.scrollTop,
    viewportHeight: metrics.viewportHeight,
    overscan,
    threshold,
  });

  return { listRef, ...windowSlice };
}
