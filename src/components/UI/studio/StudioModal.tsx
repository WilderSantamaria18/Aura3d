import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export interface StudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: React.ReactNode;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  className?: string;
}

export const StudioModal: React.FC<StudioModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  badge,
  icon,
  headerRight,
  children,
  maxWidth = '2xl',
  className = '',
}) => {
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const maxWidthStyles = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    '3xl': 'max-w-3xl',
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-3 sm:p-6 bg-black/65 pointer-events-auto select-none font-sans animate-aura-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-modal-title"
      aria-describedby={subtitle ? 'studio-modal-desc' : undefined}
    >
      <div
        className={`ios-glass-sheet rounded-[28px] p-5 sm:p-6 w-full max-w-[calc(100vw-1.5rem)] ${maxWidthStyles[maxWidth]} relative flex flex-col max-h-[88vh] overflow-hidden animate-aura-modal ${className}`}
        style={{ fontFeatureSettings: "'ss01', 'cv01'" }}
      >
        {/* Header iOS Editorial */}
        <div className="flex items-center justify-between pb-4 border-b border-white/[0.10] flex-shrink-0 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {icon && (
              <div className="ios-glass-tile rounded-2xl w-10 h-10 flex items-center justify-center text-white/90 flex-shrink-0">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 id="studio-modal-title" className="font-aesthetic text-white text-[19px] sm:text-[21px] leading-tight truncate">
                  {title}
                </h2>
                {badge && (
                  <span className="text-[11px] font-mono tracking-wider px-2.5 py-0.5 rounded-full border border-white/15 bg-white/[0.08] text-white/85 font-semibold uppercase shrink-0">
                    {badge}
                  </span>
                )}
              </div>
              {subtitle && (
                <p id="studio-modal-desc" className="font-editorial-serif italic text-white/72 text-[15px] leading-snug mt-0.5 truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerRight}
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
              aria-label="Cerrar modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto pt-4 pr-1 custom-scrollbar">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default StudioModal;
