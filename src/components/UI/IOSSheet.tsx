import React, { useEffect, useCallback } from 'react';
import { motion, AnimatePresence, type PanInfo } from 'framer-motion';
import { IOS_SPRING } from '../../motion/iosSprings';

export interface IOSSheetProps {
  isOpen: boolean;
  onClose: () => void;
  /** 'right' abre inspector lateral en desktop y bottom sheet en móvil; 'center' abre modal flotante */
  desktopPlacement?: 'right' | 'center';
  /** Etiqueta accesible del diálogo */
  ariaLabel: string;
  /** Clases adicionales para el contenedor de la hoja */
  className?: string;
  children: React.ReactNode;
}

/**
 * IOSSheet — Contenedor adaptable iOS / visionOS Liquid Glass.
 *
 * - En móvil (`< 768px`): Bottom Sheet nativo con grabber superior y gesto `drag="y"`
 *   para cerrar por arrastre o inercia (`flick-to-dismiss`).
 * - En desktop (`>= 768px`): Inspector lateral o tarjeta centrada con entrada spring
 *   GPU-pura (`transform` + `opacity`) y cierre con tecla `Escape`.
 */
export const IOSSheet: React.FC<IOSSheetProps> = ({
  isOpen,
  onClose,
  desktopPlacement = 'right',
  ariaLabel,
  className = '',
  children,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleDragEnd = useCallback(
    (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (info.offset.y > 90 || info.velocity.y > 420) {
        onClose();
      }
    },
    [onClose]
  );

  const isRight = desktopPlacement === 'right';

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:justify-end pointer-events-none"
          aria-modal="true"
          role="dialog"
          aria-label={ariaLabel}
        >
          {/* Scrim sutil sin blur doble para no castigar el WebGL */}
          <motion.div
            key="ios-sheet-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 pointer-events-auto"
          />

          <motion.div
            key="ios-sheet-panel"
            initial={isRight ? { opacity: 0, x: 36, y: 24, scale: 0.98 } : { opacity: 0, y: 28, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
            exit={isRight ? { opacity: 0, x: 28, y: 20, scale: 0.98 } : { opacity: 0, y: 22, scale: 0.97 }}
            transition={IOS_SPRING.sheet}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.35 }}
            onDragEnd={handleDragEnd}
            className={`relative z-10 pointer-events-auto ios-glass-sheet flex flex-col overflow-hidden w-full max-h-[88dvh] rounded-t-[28px] md:rounded-[28px] ${
              isRight
                ? 'md:w-[400px] md:h-[calc(100dvh-28px)] md:max-h-[calc(100dvh-28px)] md:mr-3.5'
                : 'md:max-w-[780px] md:mx-auto'
            } ${className}`}
          >
            {/* Grabber táctil visible en móvil para arrastre iOS */}
            <div className="md:hidden pt-2.5 pb-1 flex justify-center cursor-grab active:cursor-grabbing shrink-0">
              <span className="ios-grabber" />
            </div>

            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default IOSSheet;
