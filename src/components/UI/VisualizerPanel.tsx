import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Layers, Maximize2, Minimize2, RotateCcw, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { ATMOSPHERE_LABELS, ATMOSPHERE_POLICY } from '../../config/vizAtmosphere';
import type { BackgroundAtmosphere } from '../../types/audio';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { STUDIO_MOODS, useAestheticStore, type EdgeLightMode } from '../../stores/aestheticStore';
import {
  effectiveValue,
  getVizSchema,
  matchPreset,
  presetSettings,
  valueControls,
  clampToControl,
  type ActionControl,
  type ChoiceControl,
  type NoteControl,
  type RangeControl,
  type TrackingControl,
  type ToggleControl,
  type VizContext,
  type VizGroup,
  type VizModeSchema,
} from '../../config/vizControls';
import { IOSSegmentedControl, type IOSSegmentOption } from './IOSSegmentedControl';

/**
 * Panel de ajustes de los visualizadores (Synthwave 3D, Terreno 3D, etc.) con diseño iOS Liquid Glass.
 *  - Escritorio: panel lateral flotante a la derecha. Móvil: hoja inferior. Sin telón para mantener la escena viva.
 *  - Tres pestañas con pill deslizante iOS: Esencial (presets/vista), Ajustes (parámetros del modo), Entorno (paleta/atmósfera/calidad).
 *  - Se puede plegar a una píldora flotante y recuperar con ratón, toque o teclado.
 */

type PanelTabId = 'esencial' | 'ajustes' | 'entorno';

const focusRing =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70';

function useChromeInsets(active: boolean): { top: number; bottom: number } {
  const [insets, setInsets] = useState({ top: 76, bottom: 12 });
  useEffect(() => {
    if (!active) return;
    const measure = () => {
      let top = 0;
      document.querySelectorAll('header > *').forEach((el) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        if (r.height > 0 && r.top < window.innerHeight / 2) top = Math.max(top, r.bottom);
      });
      const dock = document.querySelector('.aura-dock');
      let bottom = 0;
      if (dock) {
        const r = dock.getBoundingClientRect();
        const hidden = getComputedStyle(dock.parentElement ?? dock).opacity === '0';
        if (!hidden && r.height > 0 && r.top < window.innerHeight) bottom = Math.max(0, Math.round(window.innerHeight - r.top));
      }
      const next = { top: Math.max(12, Math.round(top) + 8), bottom: Math.max(12, bottom + 12) };
      setInsets((p) => (p.top === next.top && p.bottom === next.bottom ? p : next));
    };
    measure();
    const id = window.setInterval(measure, 400);
    window.addEventListener('resize', measure);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('resize', measure);
    };
  }, [active]);
  return insets;
}

const formatValue = (c: RangeControl, v: number) => {
  if (c.unit === '%') return `${Math.round(v * 100)}%`;
  if (c.unit === '') return Number.isInteger(c.step) ? String(Math.round(v)) : v.toFixed(1);
  return `${v.toFixed(1)}×`;
};

// ── Controles iOS Liquid Glass ───────────────────────────────────────────────

const RangeRow: React.FC<{
  control: RangeControl;
  value: number;
  disabledReason: string | null;
  onChange: (v: number) => void;
}> = ({ control, value, disabledReason, onChange }) => {
  const id = useId();
  const describedBy = [control.hint ? `${id}-hint` : '', disabledReason ? `${id}-why` : ''].filter(Boolean).join(' ') || undefined;
  const disabled = !!disabledReason;
  return (
    <div className={`py-2 ${disabled ? 'opacity-50' : ''}`}>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-[12.5px] font-medium text-white/85">
          {control.label}
        </label>
        <output
          htmlFor={id}
          className="font-mono text-[11px] font-semibold tabular-nums text-white/95 bg-white/[0.08] border border-white/[0.1] px-2 py-0.5 rounded-full"
        >
          {formatValue(control, value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={control.min}
        max={control.max}
        step={control.step}
        value={value}
        disabled={disabled}
        aria-describedby={describedBy}
        onChange={(e) => onChange(clampToControl(control, parseFloat(e.target.value)))}
        onDoubleClick={() => onChange(control.def)}
        title="Doble clic para restablecer valor"
        style={{ ['--viz-fill' as string]: `${((value - control.min) / (control.max - control.min)) * 100}%` }}
        className={`viz-range mt-1.5 w-full cursor-pointer disabled:cursor-not-allowed ${focusRing}`}
      />
      {control.hint && (
        <p id={`${id}-hint`} className="mt-1 text-[11px] leading-snug text-white/45">
          {control.hint}
        </p>
      )}
      {disabledReason && (
        <p id={`${id}-why`} className="mt-0.5 text-[11px] leading-snug text-amber-300/90">
          {disabledReason}
        </p>
      )}
    </div>
  );
};

const ToggleRow: React.FC<{
  control: ToggleControl;
  value: boolean;
  disabledReason: string | null;
  onChange: (v: boolean) => void;
}> = ({ control, value, disabledReason, onChange }) => {
  const id = useId();
  const disabled = !!disabledReason;
  return (
    <div className={`py-1.5 ${disabled ? 'opacity-50' : ''}`}>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-describedby={`${id}-d`}
        disabled={disabled}
        onClick={() => onChange(!value)}
        className={`flex min-h-[42px] w-full items-center justify-between gap-3 rounded-2xl px-2 py-1 text-left transition-colors hover:bg-white/[0.05] disabled:cursor-not-allowed cursor-pointer ${focusRing}`}
      >
        <span className="text-[12.5px] font-medium text-white/88">{control.label}</span>
        <span
          aria-hidden="true"
          className={`relative h-[26px] w-[44px] flex-shrink-0 rounded-full p-[2px] transition-colors duration-200 ${
            value ? 'bg-[#34c759]' : 'bg-white/[0.16]'
          }`}
        >
          <span
            className={`block h-[22px] w-[22px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.35)] transition-transform duration-200 ${
              value ? 'translate-x-[18px]' : 'translate-x-0'
            }`}
          />
        </span>
      </button>
      <p id={`${id}-d`} className="px-2 text-[11px] leading-snug text-white/45">
        {disabledReason ? <span className="text-amber-300/90">{disabledReason}</span> : control.hint}
      </p>
    </div>
  );
};

const ChoiceGrid: React.FC<{
  control: ChoiceControl;
  value: string;
  disabledReason: string | null;
  onChange: (v: string) => void;
}> = ({ control, value, disabledReason, onChange }) => {
  const id = useId();
  const disabled = !!disabledReason;
  const cols = control.cols === 4 ? 'grid-cols-4' : control.cols === 3 ? 'grid-cols-3' : 'grid-cols-2';
  const renderOption = (o: ChoiceControl['options'][number]) => {
    const selected = value === o.value;
    return (
      <button
        key={o.value}
        type="button"
        role="radio"
        aria-checked={selected}
        aria-label={o.hint ? `${o.label}: ${o.hint}` : o.label}
        title={o.hint ? `${o.label} — ${o.hint}` : o.label}
        disabled={disabled}
        onClick={() => onChange(o.value)}
        className={`flex min-h-[42px] flex-col justify-center rounded-2xl border px-2.5 py-1.5 text-left transition-all cursor-pointer disabled:cursor-not-allowed ios-press ${focusRing} ${
          selected
            ? 'bg-white text-[#05080f] border-white shadow-[0_6px_16px_-4px_rgba(0,0,0,0.45)]'
            : 'ios-glass-tile text-white/75 hover:text-white'
        }`}
      >
        <span className="flex items-center gap-1.5 text-[11.5px] font-semibold leading-tight">
          {o.label}
          {selected && <Check aria-hidden="true" className="ml-auto h-3 w-3 text-[#05080f]" />}
        </span>
        {o.hint && (
          <span className={`text-[10.5px] leading-tight mt-0.5 ${selected ? 'text-[#05080f]/65' : 'text-white/45'}`}>
            {o.hint}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className={`py-2 ${disabled ? 'opacity-50' : ''}`}>
      <div id={id} className="mb-1.5 text-[12.5px] font-medium text-white/85">
        {control.label}
      </div>
      <div role="radiogroup" aria-labelledby={id} aria-describedby={disabled ? `${id}-why` : undefined}>
        {control.families ? (
          control.families.map((f) => (
            <div key={f.id} className="mb-2.5">
              <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/45">{f.label}</div>
              <div className={`grid ${cols} gap-1.5`}>{control.options.filter((o) => o.family === f.id).map(renderOption)}</div>
            </div>
          ))
        ) : (
          <div className={`grid ${cols} gap-1.5`}>{control.options.map(renderOption)}</div>
        )}
      </div>
      {disabledReason && (
        <p id={`${id}-why`} className="mt-0.5 text-[11px] leading-snug text-amber-300/90">
          {disabledReason}
        </p>
      )}
    </div>
  );
};

const NoteRow: React.FC<{ control: NoteControl; coarse: boolean }> = ({ control, coarse }) => (
  <div className="py-1.5">
    <div className="text-[12.5px] font-medium text-white/85">{control.label}</div>
    <p className="text-[11px] leading-snug text-white/48">{coarse ? control.coarse : control.fine}</p>
  </div>
);

type TrackingState = 'unsupported' | 'denied' | 'prompt' | 'ready' | 'active';
const TrackingRow: React.FC<{ control: TrackingControl; active: boolean; onToggle: () => void }> = ({ control, active, onToggle }) => {
  const [perm, setPerm] = useState<'unknown' | 'granted' | 'denied' | 'prompt'>('unknown');
  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  useEffect(() => {
    if (!supported || !navigator.permissions?.query) return;
    let status: PermissionStatus | null = null;
    let cancelled = false;
    const sync = () => status && !cancelled && setPerm(status.state as 'granted' | 'denied' | 'prompt');
    navigator.permissions
      .query({ name: 'camera' as PermissionName })
      .then((s) => {
        status = s;
        sync();
        s.addEventListener('change', sync);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      status?.removeEventListener('change', sync);
    };
  }, [supported]);

  const state: TrackingState = !supported ? 'unsupported' : active ? 'active' : perm === 'denied' ? 'denied' : perm === 'granted' ? 'ready' : 'prompt';
  const label: Record<TrackingState, string> = {
    unsupported: 'No compatible',
    denied: 'Permiso denegado',
    prompt: 'Requiere permiso',
    ready: 'Listo',
    active: 'Activo',
  };
  const explain: Record<TrackingState, string> = {
    unsupported: 'Este navegador o dispositivo no da acceso a la cámara.',
    denied: 'Habilita la cámara para este sitio en los ajustes del navegador.',
    prompt: 'Al activarlo el navegador pedirá permiso para usar la cámara.',
    ready: control.hint ?? '',
    active: 'La cámara está siguiendo tus manos o tu cuerpo.',
  };
  const disabled = state === 'unsupported' || state === 'denied';
  return (
    <div className="py-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-white/85">{control.label}</span>
        <span
          data-testid="tracking-state"
          className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
            state === 'active'
              ? 'bg-[#34c759]/20 text-[#34c759]'
              : disabled
                ? 'bg-white/[0.08] text-white/45'
                : 'bg-amber-400/15 text-amber-300'
          }`}
        >
          {label[state]}
        </span>
      </div>
      <p className="mt-0.5 text-[11px] leading-snug text-white/48">{explain[state]}</p>
      <button
        type="button"
        disabled={disabled}
        onClick={onToggle}
        className={`mt-2 min-h-[42px] w-full rounded-2xl text-[12.5px] font-semibold transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ios-press ${focusRing} ${
          active
            ? 'bg-white text-[#05080f] shadow-[0_6px_16px_-4px_rgba(0,0,0,0.45)]'
            : 'ios-glass-tile text-white/85 hover:text-white'
        }`}
      >
        {active ? 'Desactivar seguimiento' : 'Activar seguimiento'}
      </button>
    </div>
  );
};

const ActionRow: React.FC<{ control: ActionControl }> = ({ control }) => (
  <div className="py-1.5">
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent(control.event))}
      className={`flex min-h-[42px] w-full items-center justify-center gap-2 rounded-2xl ios-glass-tile text-[12.5px] font-semibold text-white/85 hover:text-white cursor-pointer ios-press ${focusRing}`}
    >
      <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
      {control.label}
    </button>
    {control.hint && <p className="mt-1 px-1 text-[11px] leading-snug text-white/48">{control.hint}</p>}
  </div>
);

const GroupedCard: React.FC<{ group: VizGroup; defaultOpen: boolean; children: React.ReactNode }> = ({ group, defaultOpen, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className="rounded-[20px] bg-white/[0.035] border border-white/[0.08] overflow-hidden">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className={`flex min-h-[42px] w-full items-center justify-between px-3.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/60 hover:text-white transition-colors cursor-pointer ${focusRing}`}
        >
          <span>{group.title}</span>
          <ChevronDown aria-hidden="true" className={`h-4 w-4 text-white/50 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
        </button>
      </h3>
      <div id={id} hidden={!open} className="px-3.5 pb-3 pt-0.5 border-t border-white/[0.06]">
        {children}
      </div>
    </section>
  );
};

// ── Panel Principal ──────────────────────────────────────────────────────────
export const VisualizerPanel: React.FC = () => {
  const {
    visualizerMode,
    isOpen,
    setOpen,
    blobSettings,
    updateBlobSettings,
    cameraPreset,
    setCameraPreset,
    performanceTier,
    effectiveTier,
    setPerformanceTier,
    mouseEffectsEnabled,
  } = usePlayerStore(
    useShallow((s) => ({
      visualizerMode: s.visualizerMode,
      isOpen: s.isVisualizerSettingsOpen,
      setOpen: s.setVisualizerSettingsOpen,
      blobSettings: s.blobSettings,
      updateBlobSettings: s.updateBlobSettings,
      cameraPreset: s.cameraPreset,
      setCameraPreset: s.setCameraPreset,
      performanceTier: s.performanceTier,
      effectiveTier: s.effectiveTier,
      setPerformanceTier: s.setPerformanceTier,
      mouseEffectsEnabled: s.mouseEffectsEnabled,
    }))
  );

  const {
    studioMood,
    setStudioMood,
    livingAlbumBackdrop,
    toggleLivingAlbumBackdrop,
    edgeLightMode,
    setEdgeLightMode,
  } = useAestheticStore(
    useShallow((s) => ({
      studioMood: s.studioMood,
      setStudioMood: s.setStudioMood,
      livingAlbumBackdrop: s.livingAlbumBackdrop,
      toggleLivingAlbumBackdrop: s.toggleLivingAlbumBackdrop,
      edgeLightMode: s.edgeLightMode,
      setEdgeLightMode: s.setEdgeLightMode,
    }))
  );

  const schema: VizModeSchema | null = getVizSchema(visualizerMode);
  const [collapsed, setCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<PanelTabId>('esencial');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const asideRef = useRef<HTMLElement>(null);
  const insets = useChromeInsets(isOpen && !!schema);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const coarsePointer = useMemo(
    () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(pointer: coarse)').matches,
    []
  );

  const ctx: VizContext = useMemo(() => {
    return { ...(blobSettings as unknown as Record<string, unknown>), mouseEffectsEnabled, coarsePointer };
  }, [blobSettings, mouseEffectsEnabled, coarsePointer]);

  const writeControl = useCallback(
    (key: string, value: unknown, _fromStore?: boolean) => {
      updateBlobSettings({ [key]: value } as never);
    },
    [updateBlobSettings]
  );

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    onChange();
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const hasPresets = !!schema && schema.presets.length > 0;
  const hasEssentials = hasPresets || !!schema?.cameras;

  useEffect(() => {
    if (!isOpen || !schema) return;
    const previous = document.activeElement as HTMLElement | null;
    setCollapsed(false);
    setActiveTab(hasEssentials ? 'esencial' : 'ajustes');
    headingRef.current?.focus({ preventScroll: true });
    return () => previous?.focus?.({ preventScroll: true });
  }, [isOpen, schema?.mode, hasEssentials]); // eslint-disable-line react-hooks/exhaustive-deps

  const tabOptions: IOSSegmentOption<PanelTabId>[] = useMemo(() => {
    const list: IOSSegmentOption<PanelTabId>[] = [];
    if (hasEssentials) {
      list.push({ id: 'esencial', label: 'Esencial', icon: Sparkles });
    }
    list.push({ id: 'ajustes', label: 'Ajustes', icon: SlidersHorizontal });
    list.push({ id: 'entorno', label: 'Entorno', icon: Layers });
    return list;
  }, [hasEssentials]);

  const active = schema && hasPresets ? matchPreset(schema, ctx, cameraPreset) : null;

  const applyPreset = useCallback(
    (id: string) => {
      if (!schema) return;
      const p = schema.presets.find((x) => x.id === id);
      if (!p) return;
      updateBlobSettings(presetSettings(schema, p) as never);
      if (p.camera) setCameraPreset(p.camera);
    },
    [schema, updateBlobSettings, setCameraPreset]
  );

  const reset = useCallback(() => {
    if (!schema) return;
    const blobDefaults: Record<string, unknown> = {};
    for (const c of valueControls(schema)) {
      if (c.store) writeControl(c.key, c.def, true);
      else blobDefaults[c.key] = c.kind === 'choice' && c.numeric ? Number(c.def) : c.def;
    }
    updateBlobSettings(blobDefaults as never);
    if (schema.defaultCamera) setCameraPreset(schema.defaultCamera);
  }, [schema, updateBlobSettings, setCameraPreset, writeControl]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  if (!isOpen || !schema || blobSettings?.isUiHidden) return null;

  const isDefault =
    valueControls(schema).every((c) => {
      const v = effectiveValue(c, ctx);
      return typeof v === 'number' ? Math.abs(v - (c.def as number)) < 1e-6 : v === c.def;
    }) && (!schema.defaultCamera || cameraPreset === schema.defaultCamera);

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        aria-label={`Abrir ajustes de ${schema.title}`}
        style={{ bottom: insets.bottom, ['--viz-top' as string]: `${insets.top}px` }}
        className={`fixed right-3 z-40 flex min-h-[44px] items-center gap-2.5 rounded-full px-4 text-[12.5px] font-semibold text-white ios-glass-chrome ios-press cursor-pointer pointer-events-auto md:!bottom-auto md:top-[var(--viz-top)] ${focusRing}`}
      >
        <SlidersHorizontal aria-hidden="true" className="h-4 w-4 text-white/85" />
        <span className="font-aesthetic text-[13.5px]">{schema.title}</span>
        {hasPresets && <span className="text-white/55 font-normal">· {active ? active.name : 'Personalizado'}</span>}
      </button>
    );
  }

  const fullscreenLabel = isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa';

  return (
    <aside
      ref={asideRef}
      role="complementary"
      aria-label={`Ajustes de ${schema.title}`}
      data-testid="visualizer-panel"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          setOpen(false);
        }
      }}
      style={{ bottom: insets.bottom, ['--viz-top' as string]: `${insets.top}px` }}
      className="pointer-events-auto md:top-[var(--viz-top)] fixed inset-x-2 z-40 flex max-h-[54dvh] flex-col rounded-[28px] ios-glass-sheet font-sans text-white md:inset-x-auto md:right-3 md:max-h-none md:w-[364px] overflow-hidden"
    >
      {/* Cabecera iOS Editorial */}
      <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4 border-b border-white/[0.08]">
        <div className="min-w-0">
          <h2 ref={headingRef} tabIndex={-1} className="truncate font-aesthetic text-[18px] text-white leading-tight outline-none">
            {schema.title}
          </h2>
          <p className="font-editorial-serif italic text-[14px] text-white/60 leading-snug mt-0.5">
            Ajustes del visualizador
          </p>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={fullscreenLabel}
            title={fullscreenLabel}
            className={`flex h-9 w-9 items-center justify-center rounded-full ios-glass-tile text-white/75 hover:text-white cursor-pointer ios-press ${focusRing}`}
          >
            {isFullscreen ? <Minimize2 aria-hidden="true" className="h-3.5 w-3.5" /> : <Maximize2 aria-hidden="true" className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Ocultar panel y ver la escena"
            title="Ocultar panel"
            className={`flex h-9 w-9 items-center justify-center rounded-full ios-glass-tile text-white/75 hover:text-white cursor-pointer ios-press ${focusRing}`}
          >
            <ChevronDown aria-hidden="true" className="h-4 w-4 md:-rotate-90" />
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Cerrar ajustes"
            className={`flex h-9 w-9 items-center justify-center rounded-full ios-glass-tile text-white/75 hover:text-white cursor-pointer ios-press ${focusRing}`}
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Navegación por Pestañas iOS */}
      <div className="px-4 pt-3 pb-2.5 border-b border-white/[0.06]">
        <IOSSegmentedControl
          options={tabOptions}
          value={activeTab}
          onChange={setActiveTab}
          layoutId="visualizer-panel-tab"
          ariaLabel="Secciones de ajustes del visualizador"
        />
      </div>

      {/* Cuerpo */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-3 custom-scrollbar pb-[max(0.85rem,env(safe-area-inset-bottom))]">
        {/* TAB: ESENCIAL (Presets + Vista/Cámara) */}
        {activeTab === 'esencial' && (
          <>
            {hasPresets && (
              <div className="rounded-[20px] bg-white/[0.035] border border-white/[0.08] p-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span id="viz-preset-label" className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/55">
                    Preset de escena
                  </span>
                  <span
                    data-testid="preset-state"
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                      active ? 'bg-white text-[#05080f]' : 'bg-white/[0.1] text-white/80'
                    }`}
                  >
                    {active ? active.name : 'Personalizado'}
                  </span>
                </div>
                <div role="radiogroup" aria-labelledby="viz-preset-label" className="grid grid-cols-3 gap-1.5 md:grid-cols-1">
                  {schema.presets.map((p) => {
                    const selected = active?.id === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => applyPreset(p.id)}
                        title={p.desc}
                        className={`flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border px-2.5 py-2 text-center transition-all cursor-pointer md:justify-between md:px-3.5 md:text-left ios-press ${focusRing} ${
                          selected
                            ? 'bg-white text-[#05080f] border-white shadow-[0_8px_20px_-6px_rgba(0,0,0,0.5)]'
                            : 'ios-glass-tile text-white/80 hover:text-white'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block text-[13px] font-semibold leading-tight">{p.name}</span>
                          <span className={`hidden text-[11px] leading-tight mt-0.5 md:block ${selected ? 'text-[#05080f]/65' : 'text-white/48'}`}>
                            {p.desc}
                          </span>
                        </span>
                        {selected && <Check aria-hidden="true" className="hidden h-4 w-4 flex-shrink-0 text-[#05080f] md:block" />}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] leading-snug text-white/50 md:hidden">
                  {active ? active.desc : 'Ningún preset coincide con los ajustes actuales'}
                </p>
              </div>
            )}

            {schema.cameras && (
              <div className="rounded-[20px] bg-white/[0.035] border border-white/[0.08] p-3.5">
                <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/55">
                  Ángulo de cámara
                </div>
                <div role="radiogroup" aria-label="Cámara" className="grid grid-cols-5 gap-1.5">
                  {schema.cameras.map((c) => {
                    const selected = cameraPreset === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        title={c.hint}
                        onClick={() => setCameraPreset(c.id)}
                        className={`min-h-[42px] rounded-xl border px-1 text-[11px] font-semibold transition-all cursor-pointer ios-press ${focusRing} ${
                          selected
                            ? 'bg-white text-[#05080f] border-white shadow-[0_6px_14px_-4px_rgba(0,0,0,0.45)]'
                            : 'ios-glass-tile text-white/75 hover:text-white'
                        }`}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] leading-snug text-white/50" aria-live="polite">
                  {schema.cameras.find((c) => c.id === cameraPreset)?.hint}
                </p>
              </div>
            )}
          </>
        )}

        {/* TAB: AJUSTES (Grupos del visualizador) */}
        {activeTab === 'ajustes' && (
          <div className="space-y-2.5">
            {schema.groups.map((g, i) => (
              <GroupedCard key={g.id} group={g} defaultOpen={i < 2}>
                {g.controls.map((c) => {
                  if (c.kind === 'action') return <ActionRow key={c.key} control={c} />;
                  if (c.kind === 'note') return <NoteRow key={c.key} control={c} coarse={coarsePointer} />;
                  if (c.kind === 'tracking') return null;
                  const why = c.disabledReason?.(ctx) ?? null;
                  const v = effectiveValue(c, ctx);
                  if (c.kind === 'range')
                    return <RangeRow key={c.key} control={c} value={v as number} disabledReason={why} onChange={(n) => writeControl(c.key, n, c.store)} />;
                  if (c.kind === 'toggle')
                    return <ToggleRow key={c.key} control={c} value={v as boolean} disabledReason={why} onChange={(b) => writeControl(c.key, b, c.store)} />;
                  return (
                    <ChoiceGrid
                      key={c.key}
                      control={c}
                      value={String(v)}
                      disabledReason={why}
                      onChange={(val) => writeControl(c.key, c.numeric ? Number(val) : val, c.store)}
                    />
                  );
                })}
              </GroupedCard>
            ))}
          </div>
        )}

        {/* TAB: ENTORNO (Paleta + Fondo + Calidad y comodidad) */}
        {activeTab === 'entorno' && (
          <div className="space-y-2.5">
            {/* Ambiente de Color (Studio Moods en lugar de Lucid) */}
            <GroupedCard group={{ id: 'palette', title: 'Ambiente de color', controls: [] }} defaultOpen>
              <div role="radiogroup" aria-label="Ambiente de color" className="py-1.5 grid grid-cols-2 gap-1.5">
                {STUDIO_MOODS.map((m) => {
                  const selected = studioMood === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setStudioMood(m.id)}
                      title={m.desc}
                      className={`flex min-h-[42px] items-center gap-2 rounded-2xl border px-2.5 text-left text-[12px] font-semibold transition-all cursor-pointer ios-press ${focusRing} ${
                        selected
                          ? 'bg-white text-[#05080f] border-white shadow-[0_6px_14px_-4px_rgba(0,0,0,0.45)]'
                          : 'ios-glass-tile text-white/80 hover:text-white'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="h-3.5 w-3.5 rounded-full border border-black/30 shrink-0"
                        style={{
                          background:
                            m.id === 'cover'
                              ? 'conic-gradient(#ffb340, #fb7185, #38bdf8, #34c759, #ffb340)'
                              : `linear-gradient(135deg, ${m.primary}, ${m.secondary})`,
                        }}
                      />
                      <span className="truncate">{m.label}</span>
                    </button>
                  );
                })}
              </div>

              <ToggleRow
                control={{
                  kind: 'toggle',
                  key: 'livingBackdrop',
                  label: 'Fondo vivo de portada (Kawarp)',
                  def: true,
                  hint: 'Mezcla la carátula difuminada detrás del visualizador.',
                }}
                value={livingAlbumBackdrop}
                disabledReason={null}
                onChange={() => toggleLivingAlbumBackdrop()}
              />

              <div className="pt-1.5">
                <div className="mb-1.5 text-[12px] font-medium text-white/80">Luces de borde (Edge Light)</div>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-black/35 border border-white/[0.08]">
                  {(
                    [
                      { id: 'perimeter25', label: '25' },
                      { id: 'orbit', label: 'Órbita' },
                      { id: 'pulse', label: 'Pulso' },
                      { id: 'off', label: 'Off' },
                    ] as { id: EdgeLightMode; label: string }[]
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setEdgeLightMode(mode.id)}
                      className={`h-7 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                        edgeLightMode === mode.id ? 'bg-white text-[#05080f]' : 'text-white/60 hover:text-white'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>
            </GroupedCard>

            {/* Fondo / Atmósfera */}
            {ATMOSPHERE_POLICY[schema.mode] && (
              <GroupedCard group={{ id: 'background', title: 'Atmósfera de fondo', controls: [] }} defaultOpen>
                {(() => {
                  const policy = ATMOSPHERE_POLICY[schema.mode]!;
                  const current = (blobSettings?.backgroundAtmosphere ?? 'none') as BackgroundAtmosphere;
                  const options: BackgroundAtmosphere[] = ['none', ...policy.recommended];
                  if (!options.includes(current)) options.push(current);
                  return (
                    <div className="py-1.5">
                      <div role="radiogroup" aria-label="Atmósfera" className="grid grid-cols-2 gap-1.5">
                        {options.map((o) => {
                          const selected = current === o;
                          return (
                            <button
                              key={o}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() => updateBlobSettings({ backgroundAtmosphere: o })}
                              className={`flex min-h-[44px] flex-col justify-center rounded-2xl border px-3 py-1.5 text-left transition-all cursor-pointer ios-press ${focusRing} ${
                                selected
                                  ? 'bg-white text-[#05080f] border-white shadow-[0_6px_14px_-4px_rgba(0,0,0,0.45)]'
                                  : 'ios-glass-tile text-white/80 hover:text-white'
                              }`}
                            >
                              <span className="text-[12px] font-semibold leading-tight">{ATMOSPHERE_LABELS[o]}</span>
                              {policy.recommended.includes(o) && (
                                <span className={`text-[10.5px] leading-tight mt-0.5 ${selected ? 'text-[#05080f]/65' : 'text-white/45'}`}>
                                  Recomendada
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-2 text-[11px] leading-snug text-white/48">{policy.note}</p>
                    </div>
                  );
                })()}
              </GroupedCard>
            )}

            {/* Calidad y comodidad */}
            <GroupedCard group={{ id: 'system', title: 'Calidad y comodidad', controls: [] }} defaultOpen>
              <div className="py-1.5">
                <div id="viz-quality-label" className="mb-1.5 text-[12.5px] font-medium text-white/85">
                  Calidad gráfica
                </div>
                <div role="radiogroup" aria-labelledby="viz-quality-label" className="grid grid-cols-3 gap-1.5">
                  {(['high', 'medium', 'eco'] as const).map((t) => {
                    const selected = performanceTier === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setPerformanceTier(t)}
                        className={`min-h-[40px] rounded-xl border text-[12px] font-semibold transition-all cursor-pointer ios-press ${focusRing} ${
                          selected
                            ? 'bg-white text-[#05080f] border-white shadow-[0_6px_14px_-4px_rgba(0,0,0,0.45)]'
                            : 'ios-glass-tile text-white/75 hover:text-white'
                        }`}
                      >
                        {t === 'high' ? 'Alta' : t === 'medium' ? 'Media' : 'Eco'}
                      </button>
                    );
                  })}
                </div>
                {effectiveTier !== performanceTier && (
                  <p className="mt-1.5 text-[11px] leading-snug text-amber-300/90">
                    La calidad automática está limitando a «{effectiveTier === 'medium' ? 'Media' : effectiveTier === 'eco' ? 'Eco' : 'Alta'}» para mantener la fluidez.
                  </p>
                )}
              </div>
              <ToggleRow
                control={{
                  kind: 'toggle',
                  key: 'vizReducedMotion',
                  label: 'Movimiento reducido',
                  def: false,
                  hint: 'Modera balanceos, torsión y cambios de campo de visión. La respuesta luminosa se mantiene.',
                }}
                value={(blobSettings?.vizReducedMotion ?? (typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)) as boolean}
                disabledReason={null}
                onChange={(b) => updateBlobSettings({ vizReducedMotion: b })}
              />
            </GroupedCard>
          </div>
        )}
      </div>

      {/* Pie: restaurar */}
      <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] px-4 py-2.5 bg-black/15">
        <button
          type="button"
          onClick={reset}
          disabled={isDefault}
          className={`flex min-h-[38px] items-center gap-2 rounded-full px-3.5 text-[12px] font-semibold ios-glass-tile text-white/80 hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ios-press ${focusRing}`}
        >
          <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
          Restaurar {schema.title}
        </button>
        <span className="text-[11px] font-mono text-white/40">Esc cierra</span>
      </div>
    </aside>
  );
};

export default VisualizerPanel;
