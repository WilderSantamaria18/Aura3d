import React, { useId } from 'react';

/**
 * Controles iOS Liquid Glass para la calibración de Rainbow Void.
 * Superficies agrupadas tipo iOS Settings, interruptores nativos verde Apple (#34c759),
 * selectores segmentados en píldora blanca y cifras tabulares limpias (cero halos neón).
 */

export const Section: React.FC<{
  title?: string;
  hint?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, hint, action, children }) => (
  <section className="p-3.5 bg-white/[0.045] hover:bg-white/[0.06] rounded-[20px] border border-white/[0.09] space-y-3 transition-colors">
    {(title || action) && (
      <div className="flex items-start justify-between gap-2 pb-2 border-b border-white/[0.07]">
        <div className="min-w-0">
          {title && <h5 className="font-aesthetic text-[14px] text-white">{title}</h5>}
          {hint && <p className="text-[11.5px] leading-snug text-white/58 mt-0.5">{hint}</p>}
        </div>
        {action}
      </div>
    )}
    {children}
  </section>
);

export const SliderRow: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  /** Texto de la lectura (por defecto el valor con 2 decimales) */
  display?: string;
  /** Ayuda de una línea: qué cambia al mover el control */
  hint?: string;
}> = ({ label, value, min, max, step, onChange, display, hint }) => {
  const id = useId();
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <div className="space-y-1.5 py-0.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[12.5px] font-medium text-white/90 cursor-pointer">
          {label}
        </label>
        <output
          htmlFor={id}
          className="text-[11.5px] font-mono font-semibold tabular-nums text-white/90 bg-white/[0.08] border border-white/[0.12] px-2.5 py-0.5 rounded-full whitespace-nowrap"
        >
          {display ?? value.toFixed(2)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ ['--viz-fill' as string]: `${pct}%` }}
        className="viz-range w-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
      />
      {hint && <p className="text-[11px] leading-snug text-white/55">{hint}</p>}
    </div>
  );
};

export const Choice: React.FC<{
  label?: string;
  options: ReadonlyArray<{ id: string; label: string }>;
  value: string;
  onChange: (id: string) => void;
  hint?: string;
  columns?: number;
}> = ({ label, options, value, onChange, hint, columns }) => (
  <div className="space-y-2 py-0.5">
    {label && <span className="text-[12.5px] font-medium text-white/90 block">{label}</span>}
    <div
      role="radiogroup"
      aria-label={label}
      className="grid gap-1 p-1 rounded-[16px] bg-black/35 border border-white/[0.09]"
      style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.id)}
            className={`min-h-[34px] px-2.5 rounded-[12px] text-[12px] cursor-pointer transition-colors ios-press focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white ${
              on
                ? 'bg-white text-[#05080f] font-semibold shadow-sm'
                : 'text-white/68 hover:text-white hover:bg-white/[0.06] font-medium'
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
    {hint && <p className="text-[11px] leading-snug text-white/55">{hint}</p>}
  </div>
);

export const SwitchRow: React.FC<{
  label: string;
  hint?: string;
  on: boolean;
  onChange: (v: boolean) => void;
}> = ({ label, hint, on, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    onClick={() => onChange(!on)}
    className="w-full flex items-center gap-3 text-left cursor-pointer rounded-[14px] px-2 py-2 hover:bg-white/[0.05] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
  >
    <span className="flex-1 min-w-0">
      <span className="block text-[13px] font-medium text-white/92">{label}</span>
      {hint && <span className="block text-[11px] leading-snug text-white/55 mt-0.5">{hint}</span>}
    </span>
    {/* Auténtico iOS Switch (#34c759 Apple Green) */}
    <span
      aria-hidden="true"
      className={`relative w-[44px] h-[26px] rounded-full shrink-0 transition-colors duration-200 ${
        on ? 'bg-[#34c759]' : 'bg-white/[0.18]'
      }`}
    >
      <span
        className={`absolute top-[3px] left-[3px] w-5 h-5 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.35)] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          on ? 'translate-x-[18px]' : 'translate-x-0'
        }`}
      />
    </span>
  </button>
);
