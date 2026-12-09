import React, { useRef, useState } from 'react';

interface SwipeableCoverProps {
  onNext: () => void;
  onPrevious: () => void;
  canGoNext?: boolean;
  canGoPrevious?: boolean;
  className?: string;
  children: React.ReactNode;
}

const COMMIT_THRESHOLD_PX = 56;
const MAX_OFFSET_PX = 96;

/**
 * SwipeableCover — Gesto horizontal en la portada para cambiar de canción
 * (inspirado en Square CoverGestures.kt).
 *
 * - Sigue al puntero/dedo con atenuación proporcional (alpha 1 → 0.45) y micro-escala (1 → 0.94).
 * - Aplica resistencia elástica del 25 % en direcciones bloqueadas para que el gesto nunca parezca roto.
 */
export const SwipeableCover: React.FC<SwipeableCoverProps> = ({
  onNext,
  onPrevious,
  canGoNext = true,
  canGoPrevious = true,
  className = '',
  children,
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number; locked: 'none' | 'h' | 'v' } | null>(null);
  const committedRef = useRef(false);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    committedRef.current = false;
    startRef.current = { x: e.clientX, y: e.clientY, locked: 'none' };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const start = startRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (start.locked === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      start.locked = Math.abs(dx) > Math.abs(dy) * 1.35 ? 'h' : 'v';
    }
    if (start.locked !== 'h') return;

    const blocked = (dx < 0 && !canGoNext) || (dx > 0 && !canGoPrevious);
    const scaled = blocked ? dx * 0.25 : dx;
    const clamped = Math.max(-MAX_OFFSET_PX, Math.min(MAX_OFFSET_PX, scaled));
    setDragging(true);
    setOffsetX(clamped);
  };

  const finishDrag = () => {
    const cur = offsetX;
    startRef.current = null;
    setDragging(false);

    if (cur <= -COMMIT_THRESHOLD_PX && canGoNext) {
      committedRef.current = true;
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(14);
        } catch {
          /* ignorar */
        }
      }
      onNext();
    } else if (cur >= COMMIT_THRESHOLD_PX && canGoPrevious) {
      committedRef.current = true;
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(14);
        } catch {
          /* ignorar */
        }
      }
      onPrevious();
    }
    setOffsetX(0);
  };

  const travel = Math.min(1, Math.abs(offsetX) / COMMIT_THRESHOLD_PX);
  const alpha = Math.max(0.45, 1 - travel * 0.45);
  const scale = Math.max(0.94, 1 - travel * 0.06);

  return (
    <div
      className={className}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClickCapture={(e) => {
        if (committedRef.current) {
          committedRef.current = false;
          e.stopPropagation();
          e.preventDefault();
        }
      }}
      style={{
        touchAction: 'pan-y',
        transform:
          offsetX !== 0
            ? `translate3d(${offsetX.toFixed(1)}px, 0, 0) scale(${scale.toFixed(3)})`
            : undefined,
        opacity: offsetX !== 0 ? alpha : undefined,
        transition: dragging ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
      }}
    >
      {children}
    </div>
  );
};
