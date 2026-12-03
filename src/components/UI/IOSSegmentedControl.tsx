import React from 'react';
import { motion } from 'framer-motion';
import { IOS_SPRING } from '../../motion/iosSprings';

export interface IOSSegmentOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  badge?: number | string;
  dotColor?: string;
}

interface IOSSegmentedControlProps<T extends string> {
  options: ReadonlyArray<IOSSegmentOption<T>>;
  value: T;
  onChange: (id: T) => void;
  layoutId: string;
  ariaLabel: string;
  /** 'inline' = píldora horizontal; 'stacked' = ícono arriba + etiqueta (ideal para 4-5 pestañas compactas) */
  layout?: 'inline' | 'stacked';
  className?: string;
}

/**
 * IOSSegmentedControl — Selector de pestañas unificado estilo iOS 18 / 26 Liquid Glass.
 *
 * Píldora blanca sólida deslizante con física `IOS_SPRING.snappy` sobre pista oscura
 * translúcida sin `backdrop-filter` anidado.
 */
export function IOSSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel,
  layout = 'inline',
  className = '',
}: IOSSegmentedControlProps<T>) {
  const isStacked = layout === 'stacked';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`relative flex items-center gap-0.5 p-1 liquify-segment-track select-none max-w-full overflow-x-auto scrollbar-none ${
        isStacked ? 'rounded-[18px]' : 'rounded-full'
      } ${className}`}
    >
      {options.map((opt) => {
        const Icon = opt.icon;
        const isActive = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(opt.id)}
            className={`relative flex-1 min-w-0 flex items-center justify-center cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
              isStacked
                ? 'flex-col gap-1 py-2 px-1 sm:px-1.5 rounded-[14px] min-h-[46px]'
                : 'gap-1 sm:gap-1.5 py-1.5 sm:py-2 px-2 sm:px-3 rounded-full min-h-[36px] whitespace-nowrap'
            } ${isActive ? 'text-[#05080f] font-bold' : 'text-white/70 hover:text-white'}`}
          >
            {isActive && (
              <motion.span
                layoutId={layoutId}
                transition={IOS_SPRING.snappy}
                className={`absolute inset-0 ios-pill-active ${
                  isStacked ? 'rounded-[14px]' : 'rounded-full'
                }`}
              />
            )}

            {Icon && (
              <Icon
                className={`relative z-10 shrink-0 w-3.5 h-3.5 ${
                  isActive ? 'text-[#05080f]' : 'text-white/70'
                }`}
              />
            )}

            <span
              className={`relative z-10 leading-none tracking-tight truncate ${
                isStacked ? 'text-[10.5px] sm:text-[11px] max-w-full' : 'text-[11.5px] sm:text-[12px]'
              }`}
            >
              {opt.label}
            </span>

            {opt.dotColor && (
              <span
                className="relative z-10 w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: isActive ? '#05080f' : opt.dotColor }}
                aria-hidden="true"
              />
            )}

            {opt.badge !== undefined && opt.badge !== 0 && (
              <span
                className={`relative z-10 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full leading-none tabular-nums shrink-0 ${
                  isActive ? 'bg-black/15 text-[#05080f]' : 'bg-white/12 text-white/80'
                }`}
              >
                {typeof opt.badge === 'number' && opt.badge > 99 ? '99+' : opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export default IOSSegmentedControl;
