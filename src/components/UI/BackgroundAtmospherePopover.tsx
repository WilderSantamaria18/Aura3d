import React, { useState, useRef, useEffect } from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { useWallpaperStore } from '../../stores/wallpaperStore';
import { useAestheticStore, type LiquifyCoverAnim } from '../../stores/aestheticStore';
import type { BackgroundAtmosphere } from '../../types/audio';
import {
  Image,
  Upload,
  Trash2,
  Sparkles,
  X,
  SlidersHorizontal,
  SunMedium,
  Gauge,
  Eye,
  EyeOff,
  RotateCcw,
  MousePointer,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { IOSSegmentedControl } from './IOSSegmentedControl';

export interface BackgroundAtmospherePopoverProps {
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  showTrigger?: boolean;
}

export const BackgroundAtmospherePopover: React.FC<BackgroundAtmospherePopoverProps> = ({
  isOpen: controlledIsOpen,
  onOpenChange,
  showTrigger = true,
}) => {
  const {
    blobSettings,
    updateBlobSettings,
    isLucid,
    lucidTheme,
    lucidPrimaryColor,
    mouseEffectsEnabled,
    toggleMouseEffects,
  } = usePlayerStore(
    useShallow((s) => ({
      blobSettings: s.blobSettings,
      updateBlobSettings: s.updateBlobSettings,
      isLucid: s.isLucid,
      lucidTheme: s.lucidTheme,
      lucidPrimaryColor: s.lucidPrimaryColor,
      mouseEffectsEnabled: s.mouseEffectsEnabled,
      toggleMouseEffects: s.toggleMouseEffects,
    }))
  );

  const {
    liquifyRefraction,
    liquifyVinylMode,
    liquifyTonearm,
    liquifyCoverAnim,
    liquifyPlaybarEq,
    liquifyCoverTiles,
    setLiquifyRefraction,
    setLiquifyVinylMode,
    setLiquifyTonearm,
    setLiquifyCoverAnim,
    setLiquifyPlaybarEq,
    setLiquifyCoverTiles,
  } = useAestheticStore(
    useShallow((s) => ({
      liquifyRefraction: s.liquifyRefraction,
      liquifyVinylMode: s.liquifyVinylMode,
      liquifyTonearm: s.liquifyTonearm,
      liquifyCoverAnim: s.liquifyCoverAnim,
      liquifyPlaybarEq: s.liquifyPlaybarEq,
      liquifyCoverTiles: s.liquifyCoverTiles,
      setLiquifyRefraction: s.setLiquifyRefraction,
      setLiquifyVinylMode: s.setLiquifyVinylMode,
      setLiquifyTonearm: s.setLiquifyTonearm,
      setLiquifyCoverAnim: s.setLiquifyCoverAnim,
      setLiquifyPlaybarEq: s.setLiquifyPlaybarEq,
      setLiquifyCoverTiles: s.setLiquifyCoverTiles,
    }))
  );

  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const isControlled = controlledIsOpen !== undefined;
  const isOpen = isControlled ? controlledIsOpen : internalIsOpen;

  const setIsOpen = React.useCallback(
    (val: boolean) => {
      if (onOpenChange) onOpenChange(val);
      if (!isControlled) setInternalIsOpen(val);
    },
    [onOpenChange, isControlled]
  );

  const [activeTab, setActiveTab] = useState<'image' | 'atmosphere' | 'dynamics'>('image');
  const [isPreviewing, setIsPreviewing] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const bgFileInputRef = useRef<HTMLInputElement>(null);

  // Close when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setIsPreviewing(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [isOpen, setIsOpen]);

  const hasActiveBg =
    Boolean(blobSettings.customBackgroundImage) ||
    (Boolean(blobSettings.backgroundAtmosphere) && blobSettings.backgroundAtmosphere !== 'none');

  const accentColor = isLucid ? (lucidPrimaryColor || lucidTheme.primary || '#00e5ff') : '#00f2fe';

  const handleResetDefaults = () => {
    updateBlobSettings({
      backgroundOpacity: 1,
      backgroundFit: 'cover',
      backgroundScale: 1.0,
      backgroundBlur: 0,
      atmosphereSpeed: 1.0,
      atmosphereGlow: 1.0,
      atmosphereSmoothing: 0.20,
      atmosphereBlend: 'none',
    });
  };

  return (
    <div className="relative inline-flex items-center" ref={popoverRef}>
      {/* Trigger Button */}
      {showTrigger && (
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] text-xs font-sans transition-all duration-200 border active:scale-[0.97] ${
            isOpen || hasActiveBg
              ? 'ios-pill-active text-white border-white/25'
              : 'bg-white/[0.03] text-white/70 hover:text-white border-white/[0.08] hover:bg-white/[0.06]'
          }`}
          style={
            isLucid && (isOpen || hasActiveBg)
              ? {
                  backgroundColor: `${accentColor}18`,
                  borderColor: `${accentColor}50`,
                  color: accentColor,
                  boxShadow: `0 0 16px ${lucidTheme.glow}`,
                }
              : undefined
          }
          title="Personalizar Fondo, Imagen, Opacidad, Difuminado y Efectos Atmosféricos"
          aria-label="Fondo y Atmósfera"
        >
          <Image className="w-3.5 h-3.5 flex-shrink-0" />
          <span className="hidden min-[480px]:inline text-[11px] font-medium">Fondo</span>
          {hasActiveBg && (
            <span
              className="w-1.5 h-1.5 rounded-full animate-pulse"
              style={{ backgroundColor: accentColor }}
            />
          )}
        </button>
      )}

      {/* Popover Menu */}
      {isOpen && (
        <>
          {/* Mobile backdrop for safe click-away */}
          <div
            className="fixed inset-0 z-40 bg-black/55 sm:hidden"
            onClick={() => {
              setIsOpen(false);
              setIsPreviewing(false);
            }}
            aria-hidden="true"
          />

          <div
            className={`fixed inset-x-3 top-14 max-w-[400px] mx-auto sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2.5 sm:w-[388px] sm:max-w-[calc(100vw-24px)] max-h-[min(540px,calc(100vh-4.5rem))] overflow-y-auto custom-scrollbar ios-glass-sheet liquify-refract-soft liquify-popup-enter rounded-[22px] p-4 z-50 flex flex-col gap-3 select-none text-white font-sans transition-opacity duration-200 ${
              isPreviewing ? 'opacity-25 hover:opacity-100' : 'opacity-100'
            }`}
            style={
              isLucid
                ? {
                    borderColor: `${accentColor}40`,
                  }
                : undefined
            }
          >
            {/* Header with Title & Quick Controls */}
            <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.08]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-2xl ios-glass-tile flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" style={{ color: accentColor }} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-aesthetic text-[16px] text-white leading-tight truncate">
                    Fondo & Atmósfera
                  </h3>
                  <p className="font-editorial-serif italic text-[13px] text-white/55 leading-tight">
                    Capas, efectos y dinámica visual
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {/* Peek / Preview Button */}
                <button
                  type="button"
                  onClick={() => setIsPreviewing(!isPreviewing)}
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ios-press ${
                    isPreviewing
                      ? 'bg-white text-[#05080f]'
                      : 'ios-glass-tile text-white/70 hover:text-white'
                  }`}
                  title={isPreviewing ? 'Restaurar opacidad del panel' : 'Ver fondo completo (panel translúcido)'}
                  aria-label="Ver fondo completo"
                >
                  {isPreviewing ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>

                {/* Close Button */}
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    setIsPreviewing(false);
                  }}
                  className="w-8 h-8 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/70 hover:text-white cursor-pointer"
                  aria-label="Cerrar panel de fondo"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Navigation Tabs — iOS Liquid Pill */}
            <IOSSegmentedControl
              options={[
                {
                  id: 'image',
                  label: 'Imagen',
                  icon: Image,
                  dotColor: blobSettings.customBackgroundImage ? '#34c759' : undefined,
                },
                {
                  id: 'atmosphere',
                  label: 'Efectos',
                  icon: Sparkles,
                  dotColor:
                    blobSettings.backgroundAtmosphere && blobSettings.backgroundAtmosphere !== 'none'
                      ? accentColor
                      : undefined,
                },
                {
                  id: 'dynamics',
                  label: 'Dinámica',
                  icon: SlidersHorizontal,
                },
              ]}
              value={activeTab}
              onChange={setActiveTab}
              layoutId="atmosphere-popover-tab"
              ariaLabel="Secciones de fondo y atmósfera"
            />

            {/* Hidden Image Input */}
            <input
              ref={bgFileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  const file = e.target.files[0];
                  const reader = new FileReader();
                  reader.onload = (ev) => {
                    if (ev.target?.result) {
                      updateBlobSettings({ customBackgroundImage: ev.target.result as string });
                    }
                  };
                  reader.readAsDataURL(file);
                }
              }}
            />

            {/* TAB 1: Imagen de Fondo */}
            {activeTab === 'image' && (
              <div className="flex flex-col gap-3">
                {/* Image Upload & Clear Buttons */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => bgFileInputRef.current?.click()}
                    className="liquify-card flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-mono text-white/90 transition-all hover:border-white/25 active:scale-[0.98]"
                  >
                    <Upload className="w-3.5 h-3.5 text-white/75" />
                    <span className="truncate">
                      {blobSettings.customBackgroundImage ? 'Cambiar Imagen' : 'Subir Imagen'}
                    </span>
                  </button>

                  {/* Botón Acceso Directo Generador Fondo IA */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      useWallpaperStore.getState().setPanelOpen(true);
                      useWallpaperStore.getState().setActiveTab('generate');
                    }}
                    className="flex items-center gap-1.5 py-2 px-3 rounded-xl bg-white hover:bg-white/90 text-black text-xs font-mono font-bold transition-all active:scale-95"
                    title="Generar fondo minimalista 4K con IA"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Fondo IA</span>
                  </button>

                  {blobSettings.customBackgroundImage && (
                    <button
                      type="button"
                      onClick={() => updateBlobSettings({ customBackgroundImage: null })}
                      className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 transition-all active:scale-95 flex-shrink-0"
                      title="Quitar imagen de fondo"
                      aria-label="Quitar imagen de fondo"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Custom Image Adjustments (Fit & Zoom) */}
                {blobSettings.customBackgroundImage && (
                  <div className="liquify-card flex flex-col gap-2.5 p-2.5 rounded-xl">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono text-white/70">Ajuste de Imagen</span>
                      <div className="liquify-segment-track flex rounded-full p-0.5">
                        <button
                          type="button"
                          onClick={() => updateBlobSettings({ backgroundFit: 'cover' })}
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono transition-all ${
                            (blobSettings.backgroundFit || 'cover') === 'cover'
                              ? 'ios-pill-active text-white font-semibold'
                              : 'text-white/45 hover:text-white'
                          }`}
                          title="Cubrir fondo completo proporcionalmente"
                        >
                          Cubrir
                        </button>
                        <button
                          type="button"
                          onClick={() => updateBlobSettings({ backgroundFit: 'contain' })}
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono transition-all ${
                            blobSettings.backgroundFit === 'contain'
                              ? 'ios-pill-active text-white font-semibold'
                              : 'text-white/45 hover:text-white'
                          }`}
                          title="Ajustar imagen completa sin recortar bordes"
                        >
                          Contener
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1">
                      <div className="flex justify-between text-[10px] font-mono text-white/60">
                        <span>Escala / Zoom</span>
                        <span className="text-white font-mono tabular-nums">
                          {((blobSettings.backgroundScale || 1.0) * 100).toFixed(0)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0.75"
                        max="1.75"
                        step="0.05"
                        value={blobSettings.backgroundScale || 1.0}
                        onChange={(e) => updateBlobSettings({ backgroundScale: parseFloat(e.target.value) })}
                        className="w-full h-1.5 bg-white/10 rounded-lg cursor-pointer accent-white"
                      />
                    </div>
                  </div>
                )}

                {/* Transparency (Opacity) Slider */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px] font-mono text-white/70">
                    <span>Opacidad del Fondo</span>
                    <span className="text-white font-mono tabular-nums">
                      {Math.round((blobSettings.backgroundOpacity ?? 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.05"
                    max="1"
                    step="0.05"
                    value={blobSettings.backgroundOpacity ?? 1}
                    onChange={(e) => updateBlobSettings({ backgroundOpacity: parseFloat(e.target.value) })}
                    className="w-full h-1.5 bg-white/10 rounded-lg cursor-pointer accent-white"
                  />
                </div>

                {/* Blur (Difuminar) Slider */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px] font-mono text-white/70">
                    <span>Difuminado (Desenfoque)</span>
                    <span className="text-white font-mono tabular-nums">{blobSettings.backgroundBlur ?? 0}px</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="40"
                    step="1"
                    value={blobSettings.backgroundBlur ?? 0}
                    onChange={(e) => updateBlobSettings({ backgroundBlur: parseInt(e.target.value, 10) })}
                    className="w-full h-1.5 bg-white/10 rounded-lg cursor-pointer accent-white"
                  />
                </div>

                {/* ── Control de Contraste, Legibilidad de Letras y Fusión Cromática ── */}
                <div className="liquify-card flex flex-col gap-2 p-2.5 rounded-xl">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono font-semibold text-white/90">
                      Contraste & Fusión de Color
                    </span>
                    <span className="liquify-badge text-[9px] px-1.5 py-0.5 rounded-full text-white/80 font-mono uppercase font-semibold">
                      {blobSettings.backgroundContrastMode === 'lucid_tint'
                        ? 'Fusión Lúcida'
                        : blobSettings.backgroundContrastMode === 'deep_cinema'
                        ? 'Cine Oscuro'
                        : blobSettings.backgroundContrastMode === 'none'
                        ? 'Puro'
                        : 'Legibilidad'}
                    </span>
                  </div>

                  {/* Mode Selector Buttons */}
                  <div className="grid grid-cols-2 gap-1">
                    {[
                      { id: 'text_clarity', label: 'Protección Texto', desc: 'Contraste nítido para letras' },
                      { id: 'lucid_tint', label: 'Fusión Lúcida', desc: 'Combina con el color del tema' },
                      { id: 'deep_cinema', label: 'Cine Oscuro', desc: 'Oscurecimiento cinematográfico' },
                      { id: 'none', label: 'Sin Filtro', desc: 'Imagen 100% directa' },
                    ].map((m) => {
                      const isActive = (blobSettings.backgroundContrastMode || 'text_clarity') === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => updateBlobSettings({ backgroundContrastMode: m.id as any })}
                          className={`p-1.5 rounded-lg text-left transition-all border ${
                            isActive
                              ? 'ios-pill-active text-white border-white/30 shadow-sm'
                              : 'bg-black/30 text-white/60 border-white/[0.06] hover:text-white hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="text-[10px] font-mono font-semibold">{m.label}</div>
                          <div className="text-[8px] text-white/45 leading-tight truncate">{m.desc}</div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Scrim & Protection Slider */}
                  {(blobSettings.backgroundContrastMode || 'text_clarity') !== 'none' && (
                    <>
                      <div className="flex flex-col gap-1 mt-1">
                        <div className="flex justify-between text-[10px] font-mono text-white/70">
                          <span>Oscurecimiento / Contraste Letras</span>
                          <span className="text-white/90 font-mono tabular-nums">
                            {Math.round((blobSettings.backgroundTextScrim ?? 0.65) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          value={blobSettings.backgroundTextScrim ?? 0.65}
                          onChange={(e) => updateBlobSettings({ backgroundTextScrim: parseFloat(e.target.value) })}
                          className="w-full h-1.5 bg-white/10 rounded-lg cursor-pointer accent-white"
                        />
                      </div>

                      <div className="flex flex-col gap-1">
                        <div className="flex justify-between text-[10px] font-mono text-white/70">
                          <span>Intensidad de Tinte del Tema</span>
                          <span className="text-white/90 font-mono tabular-nums">
                            {Math.round((blobSettings.backgroundThemeTint ?? 0.35) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          value={blobSettings.backgroundThemeTint ?? 0.35}
                          onChange={(e) => updateBlobSettings({ backgroundThemeTint: parseFloat(e.target.value) })}
                          className="w-full h-1.5 bg-white/10 rounded-lg cursor-pointer accent-white"
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: Atmósferas y Efectos */}
            {activeTab === 'atmosphere' && (
              <div className="flex flex-col gap-3">
                {/* Primary Atmosphere Effect Selector */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono text-white/50 uppercase tracking-wider">
                      Efecto Principal
                    </span>
                    <span className="text-[10px] font-mono text-white/85 font-semibold">
                      {blobSettings.backgroundAtmosphere || 'none'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['none', 'Limpio'],
                        ['sunset', 'Atardecer'],
                        ['rain', 'Lluvia'],
                        ['sand', 'Arena'],
                        ['stars', 'Estrellas'],
                        ['radial_burst', 'Estallido'],
                        ['stardust_drift', 'Polvo'],
                        ['light_beams', 'Haces Luz'],
                        ['quantum_waves', 'Ondas'],
                      ] as const
                    ).map(([id, label]) => {
                      const isActive = (blobSettings.backgroundAtmosphere || 'none') === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updateBlobSettings({ backgroundAtmosphere: id as BackgroundAtmosphere })}
                          className={`py-1.5 px-1 rounded-xl text-[10px] font-mono transition-all text-center border active:scale-95 ${
                            isActive
                              ? 'ios-pill-active text-white border-white/30 font-semibold shadow-sm'
                              : 'bg-white/[0.02] text-white/60 hover:text-white hover:bg-white/[0.06] border-transparent'
                          }`}
                          style={
                            isLucid && isActive
                              ? {
                                  backgroundColor: `${accentColor}25`,
                                  borderColor: `${accentColor}60`,
                                  color: '#ffffff',
                                }
                              : undefined
                          }
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Effect Blending / Variation Selector */}
                <div className="flex flex-col gap-1.5 pt-2 border-t border-white/[0.08]">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono text-white/50 uppercase tracking-wider">
                      Mezcla con Segundo Efecto
                    </span>
                    <span className="text-[9px] font-mono text-white/80 font-semibold">
                      {blobSettings.atmosphereBlend || 'none'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['none', 'Sin Mezcla'],
                        ['radial_burst', 'Estallido'],
                        ['stars', 'Estrellas'],
                        ['stardust_drift', 'Polvo'],
                        ['light_beams', 'Haces Luz'],
                        ['quantum_waves', 'Ondas'],
                        ['sunset', 'Atardecer'],
                        ['rain', 'Lluvia'],
                        ['sand', 'Arena'],
                      ] as const
                    ).map(([id, label]) => {
                      const isActive = (blobSettings.atmosphereBlend || 'none') === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updateBlobSettings({ atmosphereBlend: id as BackgroundAtmosphere | 'none' })}
                          className={`py-1.5 px-1 rounded-xl text-[9px] font-mono transition-all text-center border active:scale-95 ${
                            isActive
                              ? 'ios-pill-active text-white border-white/30 font-semibold'
                              : 'bg-white/[0.02] text-white/50 hover:text-white hover:bg-white/[0.06] border-transparent'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: Dinámica y Movimiento */}
            {activeTab === 'dynamics' && (
              <div className="flex flex-col gap-3">
                {/* Speed Slider */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[10px] font-mono text-white/70">
                    <div className="flex items-center gap-1">
                      <Gauge className="w-3 h-3 text-white/75" />
                      <span>Velocidad de Movimiento</span>
                    </div>
                    <span className="text-white/90 font-mono tabular-nums">
                      {(blobSettings.atmosphereSpeed || 1.0).toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.25"
                    max="2.5"
                    step="0.10"
                    value={blobSettings.atmosphereSpeed || 1.0}
                    onChange={(e) => updateBlobSettings({ atmosphereSpeed: parseFloat(e.target.value) })}
                    className="w-full h-1.5 bg-white/10 rounded-lg cursor-pointer accent-white"
                  />
                </div>

                {/* Illumination / Glow Slider */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[10px] font-mono text-white/70">
                    <div className="flex items-center gap-1">
                      <SunMedium className="w-3 h-3 text-white/75" />
                      <span>Iluminación & Resplandor</span>
                    </div>
                    <span className="text-white/90 font-mono tabular-nums">
                      {(blobSettings.atmosphereGlow || 1.0).toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.30"
                    max="2.5"
                    step="0.10"
                    value={blobSettings.atmosphereGlow || 1.0}
                    onChange={(e) => updateBlobSettings({ atmosphereGlow: parseFloat(e.target.value) })}
                    className="w-full h-1.5 bg-white/10 rounded-lg cursor-pointer accent-white"
                  />
                </div>

                {/* Transition Smoothing Slider */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[10px] font-mono text-white/70">
                    <span>Tiempo de Transición / Inercia</span>
                    <span className="text-white/90 font-mono tabular-nums">
                      {Math.round((1 - (blobSettings.atmosphereSmoothing || 0.20)) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.08"
                    max="0.40"
                    step="0.02"
                    value={blobSettings.atmosphereSmoothing || 0.20}
                    onChange={(e) => updateBlobSettings({ atmosphereSmoothing: parseFloat(e.target.value) })}
                    className="w-full h-1.5 bg-white/10 rounded-lg cursor-pointer accent-white"
                  />
                </div>

                {/* Mouse & Cursor Particle Trail Toggle */}
                <div className="liquify-card flex items-center justify-between p-2 rounded-xl">
                  <div className="flex flex-col">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/90">
                      <MousePointer className={`w-3.5 h-3.5 ${mouseEffectsEnabled ? 'text-white' : 'text-white/40'}`} />
                      <span>Efectos de Cursor 3D</span>
                    </div>
                    <span className="text-[9px] text-white/40">Desactivado por defecto (ahorro de FPS)</span>
                  </div>
                  <button
                    type="button"
                    onClick={toggleMouseEffects}
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase transition-all ${
                      mouseEffectsEnabled
                        ? 'bg-[#34c759] text-black shadow-sm'
                        : 'bg-white/5 text-white/45 border border-white/10 hover:text-white'
                    }`}
                  >
                    {mouseEffectsEnabled ? 'Activo' : 'Eco (Off)'}
                  </button>
                </div>

                {/* ── Estética Liquify (Refracción SVG, Vinilo, Mini-EQ, Cover Tiles) ── */}
                <div className="liquify-card flex flex-col gap-2 p-2.5 rounded-xl">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-semibold text-white/85 uppercase tracking-wider">
                      Estética Liquify
                    </span>
                    <span className="liquify-badge text-[9px] px-1.5 py-0.5 rounded-full text-white/75 font-mono">
                      Liquid Glass
                    </span>
                  </div>

                  {[
                    {
                      label: 'Refracción Óptica SVG',
                      desc: 'Lente cromática en Dock y tarjetas (auto-off en Eco)',
                      checked: liquifyRefraction,
                      onToggle: () => setLiquifyRefraction(!liquifyRefraction),
                    },
                    {
                      label: 'Mini-EQ sobre el Dock',
                      desc: 'Espectro reactivo acoplado al borde superior',
                      checked: liquifyPlaybarEq,
                      onToggle: () => setLiquifyPlaybarEq(!liquifyPlaybarEq),
                    },
                    {
                      label: 'Carátula Vinilo + Tonearm',
                      desc: 'Disco giratorio con surcos y brazo fonocaptor',
                      checked: liquifyVinylMode,
                      onToggle: () => setLiquifyVinylMode(!liquifyVinylMode),
                    },
                    {
                      label: 'Fondo Cover Tiles',
                      desc: 'Discos de carátula difuminados contrarrotantes',
                      checked: liquifyCoverTiles,
                      onToggle: () => setLiquifyCoverTiles(!liquifyCoverTiles),
                    },
                  ].map((item) => (
                    <div key={item.label} className="flex items-center justify-between gap-2 py-0.5">
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-white/90 leading-tight">{item.label}</div>
                        <div className="text-[9px] text-white/45 leading-tight truncate">{item.desc}</div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.checked}
                        onClick={item.onToggle}
                        className={`relative w-9 h-5 rounded-full shrink-0 transition-colors cursor-pointer ${
                          item.checked ? 'bg-[#34c759]' : 'bg-white/15'
                        }`}
                      >
                        <span
                          className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-200"
                          style={{ transform: item.checked ? 'translateX(16px)' : 'translateX(0)' }}
                        />
                      </button>
                    </div>
                  ))}

                  {liquifyVinylMode && (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                      <span className="text-[10.5px] text-white/75">Brazo fonocaptor (Tonearm)</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={liquifyTonearm}
                        onClick={() => setLiquifyTonearm(!liquifyTonearm)}
                        className={`relative w-9 h-5 rounded-full shrink-0 transition-colors cursor-pointer ${
                          liquifyTonearm ? 'bg-[#34c759]' : 'bg-white/15'
                        }`}
                      >
                        <span
                          className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-200"
                          style={{ transform: liquifyTonearm ? 'translateX(16px)' : 'translateX(0)' }}
                        />
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                    <span className="text-[10.5px] font-mono text-white/70">Cambio de Carátula</span>
                    <div className="liquify-segment-track flex rounded-full p-0.5">
                      {(['flip', 'swipe', 'off'] as LiquifyCoverAnim[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setLiquifyCoverAnim(mode)}
                          className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono uppercase transition-all cursor-pointer ${
                            liquifyCoverAnim === mode
                              ? 'ios-pill-active text-white font-semibold'
                              : 'text-white/45 hover:text-white'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Quick Reset to Defaults */}
                <div className="pt-2 border-t border-white/[0.08] flex justify-end">
                  <button
                    type="button"
                    onClick={handleResetDefaults}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[10px] font-mono text-white/65 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 transition-all active:scale-95"
                    title="Restablecer controles a valores originales"
                  >
                    <RotateCcw className="w-3 h-3 text-white/75" />
                    <span>Restablecer Valores</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default BackgroundAtmospherePopover;
