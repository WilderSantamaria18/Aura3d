import React, { useRef, useState } from 'react';
import { ListPlus, Trash2 } from 'lucide-react';

interface SwipeableTrackRowProps {
  onQueue?: () => void;
  onRemove?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}

const THRESHOLD_PX = 72;
const MAX_DRAG_PX = 104;

/**
 * SwipeableTrackRow — Gesto horizontal amortiguado estilo Square SwipeToQueue.kt.
 *
 * - Deslizar a la izquierda → Encolar siguiente (la fila rebota de vuelta, no desaparece).
 * - Deslizar a la derecha (si `onRemove` está definido) → Quitar de la lista.
 * - Bloqueo de eje horizontal (`|dx| > |dy| * 1.4`) para jamás pelear con el scroll vertical.
 */
export const SwipeableTrackRow: React.FC<SwipeableTrackRowProps> = ({
  onQueue,
  onRemove,
  disabled = false,
  children,
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number; locked: 'none' | 'horizontal' | 'vertical' } | null>(null);
  const didSwipeRef = useRef(false);

  if (disabled || (!onQueue && !onRemove)) {
    return <>{children}</>;
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    didSwipeRef.current = false;
    startRef.current = { x: t.clientX, y: t.clientY, locked: 'none' };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const start = startRef.current;
    const t = e.touches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;

    if (start.locked === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      start.locked = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'horizontal' : 'vertical';
    }
    if (start.locked !== 'horizontal') return;

    const minX = onQueue ? -MAX_DRAG_PX : 0;
    const maxX = onRemove ? MAX_DRAG_PX : 0;
    const clamped = Math.max(minX, Math.min(maxX, dx));
    if (clamped !== 0) {
      didSwipeRef.current = true;
      setIsDragging(true);
      setOffsetX(clamped);
    }
  };

  const handleTouchEnd = () => {
    const current = offsetX;
    startRef.current = null;
    setIsDragging(false);

    if (onQueue && -current >= THRESHOLD_PX) {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(14);
        } catch {
          /* ignorar */
        }
      }
      onQueue();
      setOffsetX(0);
      return;
    }

    if (onRemove && current >= THRESHOLD_PX) {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(16);
        } catch {
          /* ignorar */
        }
      }
      setOffsetX(0);
      onRemove();
      return;
    }

    setOffsetX(0);
  };

  const progress = Math.min(1, Math.abs(offsetX) / THRESHOLD_PX);
  const isRemoving = offsetX > 0;

  return (
    <div
      className="relative overflow-hidden rounded-2xl"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onClickCapture={(e) => {
        if (didSwipeRef.current) {
          didSwipeRef.current = false;
          e.stopPropagation();
          e.preventDefault();
        }
      }}
    >
      {progress > 0.05 && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 flex items-center px-5 pointer-events-none ${
            isRemoving ? 'justify-start text-rose-300' : 'justify-end text-white'
          }`}
          style={{ opacity: progress }}
        >
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
            {isRemoving ? (
              <>
                <Trash2 className="w-4 h-4" />
                <span>Quitar</span>
              </>
            ) : (
              <>
                <ListPlus className="w-4 h-4" />
                <span>Encolar</span>
              </>
            )}
          </div>
        </div>
      )}

      <div
        style={{
          transform: offsetX !== 0 ? `translate3d(${offsetX}px, 0, 0)` : undefined,
          transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {children}
      </div>
    </div>
  );
};
