import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { IOS_EASE } from '../../motion/iosSprings';

interface GlassConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * GlassConfirmDialog — Diálogo de confirmación Liquid Glass (reemplaza `window.confirm` nativo).
 * Cumple estrictamente `docs/DESING_RULES.md`: superficie `.ios-glass-chrome`,
 * tipografía `font-aesthetic` + `font-editorial-serif italic`, cierre por `Escape` y confirmación por `Enter`.
 */
export const GlassConfirmDialog: React.FC<GlassConfirmDialogProps> = ({
  isOpen,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onConfirm();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onCancel, onConfirm]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="glass-confirm-title"
          aria-describedby="glass-confirm-desc"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: IOS_EASE.out }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onCancel();
          }}
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/55 select-none"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.22, ease: IOS_EASE.out }}
            className="w-full max-w-[390px] ios-glass-chrome rounded-[28px] p-5 space-y-4 text-white"
          >
            <div className="space-y-1.5">
              <h3 id="glass-confirm-title" className="font-aesthetic text-[17px] text-white leading-snug">
                {title}
              </h3>
              <p
                id="glass-confirm-desc"
                className="font-editorial-serif italic text-[14.5px] text-white/70 leading-relaxed"
              >
                {description}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={onCancel}
                className="h-9 px-4 rounded-full ios-glass-tile ios-press text-[12px] font-semibold text-white/80 hover:text-white cursor-pointer"
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className={`h-9 px-4 rounded-full ios-press text-[12px] font-semibold cursor-pointer transition-colors ${
                  danger
                    ? 'bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/40 text-rose-100'
                    : 'ios-pill-active'
                }`}
              >
                {confirmLabel}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default GlassConfirmDialog;
