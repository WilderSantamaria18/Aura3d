import React, { useEffect } from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { Sparkles, X, CheckCircle2, AlertTriangle } from 'lucide-react';

/**
 * AutoModeToast — HUD Toast Global Unificado (.glassify-surface).
 * Muestra confirmaciones breves y limpias en la parte superior central (sin bloquear clics).
 */
export const AutoModeToast: React.FC = () => {
  const autoMode = usePlayerStore((s) => s.autoMode);
  const autoFeedbackToast = usePlayerStore((s) => s.autoFeedbackToast);
  const setAutoFeedbackToast = usePlayerStore((s) => s.setAutoFeedbackToast);
  const autoNotification = usePlayerStore((s) => s.autoNotification);
  const setAutoNotification = usePlayerStore((s) => s.setAutoNotification);

  const visible = Boolean(autoNotification || (autoFeedbackToast && autoMode));

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      setAutoFeedbackToast(false);
      setAutoNotification(null);
    }, 2800);
    return () => clearTimeout(timer);
  }, [visible, autoNotification?.id, setAutoFeedbackToast, setAutoNotification]);

  if (!visible) return null;

  const message = autoNotification?.message || 'Modo Inteligente activado';
  const type = autoNotification?.type || 'info';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-20 left-1/2 -translate-x-1/2 z-[90] pointer-events-none max-w-[92vw] animate-aura-popover"
    >
      <div className="pointer-events-auto glassify-surface rounded-full pl-3.5 pr-2.5 py-2 text-white font-sans flex items-center gap-2.5">
        {type === 'success' ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
        ) : type === 'warning' ? (
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
        ) : (
          <Sparkles className="w-4 h-4 text-white/85 shrink-0" />
        )}
        <span className="text-[12.5px] font-medium text-white/95 truncate max-w-[70vw] sm:max-w-[360px]">
          {message}
        </span>
        <button
          type="button"
          onClick={() => {
            setAutoFeedbackToast(false);
            setAutoNotification(null);
          }}
          className="p-1 rounded-full hover:bg-white/12 text-white/55 hover:text-white transition-colors cursor-pointer"
          aria-label="Cerrar notificación"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export default AutoModeToast;


