import React, { type RefObject } from 'react';
import { useVirtualList } from '../../hooks/useVirtualList';

export interface VirtualTrackListProps<T> {
  items: T[];
  itemHeight?: number;
  gapPx?: number;
  overscan?: number;
  threshold?: number;
  className?: string;
  scrollContainerRef?: RefObject<HTMLElement | null>;
  getKey?: (item: T, index: number) => React.Key;
  renderItem: (item: T, index: number) => React.ReactNode;
}

/**
 * VirtualTrackList — Renderiza solo la ventana visible cuando `items.length > threshold`.
 * Para listas cortas (<= 40 pistas) renderiza directamente sin spacers.
 */
export function VirtualTrackList<T>({
  items,
  itemHeight = 58,
  gapPx = 0,
  overscan = 8,
  threshold = 40,
  className = 'space-y-0.5',
  scrollContainerRef,
  getKey,
  renderItem,
}: VirtualTrackListProps<T>) {
  const effectiveItemHeight = itemHeight + gapPx;
  const { listRef, startIndex, endIndex, topSpacerPx, bottomSpacerPx, isVirtualized } =
    useVirtualList({
      itemCount: items.length,
      itemHeight: effectiveItemHeight,
      overscan,
      threshold,
      scrollContainerRef,
    });

  const wrapItem = (item: T, idx: number) => {
    const content = renderItem(item, idx);
    if (!getKey) return content;
    return <React.Fragment key={getKey(item, idx)}>{content}</React.Fragment>;
  };

  if (!isVirtualized) {
    return (
      <div ref={listRef} className={className} style={gapPx > 0 ? { display: 'flex', flexDirection: 'column', gap: `${gapPx}px` } : undefined}>
        {items.map((item, idx) => wrapItem(item, idx))}
      </div>
    );
  }

  const visibleItems = items.slice(startIndex, endIndex);
  return (
    <div ref={listRef} className={className} style={gapPx > 0 ? { display: 'flex', flexDirection: 'column', gap: `${gapPx}px` } : undefined}>
      {topSpacerPx > 0 && <div aria-hidden="true" style={{ height: `${topSpacerPx}px` }} />}
      {visibleItems.map((item, offset) => wrapItem(item, startIndex + offset))}
      {bottomSpacerPx > 0 && <div aria-hidden="true" style={{ height: `${bottomSpacerPx}px` }} />}
    </div>
  );
}
