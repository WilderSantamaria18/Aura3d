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
  const useEqualGrid = options.length <= 4;

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      style={
        useEqualGrid
          ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }
          : undefined
      }
      className={`relative items-center gap-1 p-1 liquify-segment-track select-none max-w-full ${
        useEqualGrid ? 'grid' : 'inline-flex overflow-x-auto scrollbar-none'
      } ${isStacked ? 'rounded-[18px]' : 'rounded-full'} ${className}`}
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
            className={`relative flex items-center justify-center overflow-hidden cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50 ${
              useEqualGrid ? 'w-full min-w-0' : 'shrink-0'
            } ${
              isStacked
                ? 'flex-col gap-1 py-2 px-1.5 rounded-[14px] min-h-[46px]'
                : `gap-1.5 h-8 sm:h-9 ${useEqualGrid ? 'px-1.5 sm:px-2.5' : 'px-3.5'} rounded-full whitespace-nowrap`
            } ${isActive ? 'text-[#05080f] font-semibold' : 'text-white/68 hover:text-white font-medium'}`}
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
                  isActive ? 'text-[#05080f]' : 'text-white/68'
                }`}
              />
            )}

            <span
              className={`relative z-10 leading-none tracking-[-0.01em] truncate ${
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
                className={`relative z-10 text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-full leading-none tabular-nums shrink-0 ${
                  isActive ? 'bg-black/12 text-[#05080f]' : 'bg-white/10 text-white/75'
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
