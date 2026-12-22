import React, { useEffect, useState } from 'react';
import { ChevronDown, Plus, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
import {
  ATMOSPHERE_CATALOG,
  getAtmosphereMeta,
  getDynamicAtmosphereSwatch,
} from '../../config/vizAtmosphere';
import {
  ATMOSPHERE_CONTRAST_MODES,
  ATMOSPHERE_TINT_MODES,
  customAtmosphereService,
  type AtmosphereContrastMode,
  type AtmosphereTintMode,
  type CustomAtmospherePreset,
} from '../../services/customAtmosphereService';
import type { BackgroundAtmosphere, BlobCustomSettings } from '../../types/audio';

interface ReactiveBackgroundsSectionProps {
  blobSettings: BlobCustomSettings;
  updateBlobSettings: (patch: Partial<BlobCustomSettings>) => void;
  coverPrimary: string;
  coverSecondary: string;
}

export const ReactiveBackgroundsSection: React.FC<ReactiveBackgroundsSectionProps> = ({
  blobSettings,
  updateBlobSettings,
  coverPrimary,
  coverSecondary,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [galleryFilter, setGalleryFilter] = useState<'all' | 'obsidian' | 'fluid' | 'optical'>('all');
  const [savedList, setSavedList] = useState<CustomAtmospherePreset[]>(() =>
    customAtmosphereService.list()
  );
  const [customName, setCustomName] = useState('');
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => customAtmosphereService.subscribe(() => setSavedList(customAtmosphereService.list())), []);

  const currentAtm = (blobSettings?.backgroundAtmosphere ?? 'none') as BackgroundAtmosphere;
  const activeMeta = getAtmosphereMeta(currentAtm);
  const activeSwatch = getDynamicAtmosphereSwatch(currentAtm, coverPrimary, coverSecondary);
  const blurPx = typeof blobSettings?.atmosphereBlur === 'number' ? Math.round(blobSettings.atmosphereBlur) : 14;
  const speed = typeof blobSettings?.atmosphereSpeed === 'number' ? blobSettings.atmosphereSpeed : 1;
  const glow = typeof blobSettings?.atmosphereGlow === 'number' ? blobSettings.atmosphereGlow : 1;
  const coverMix = typeof blobSettings?.atmosphereCoverMix === 'number' ? blobSettings.atmosphereCoverMix : 0.65;
  const tintMode = (blobSettings?.atmosphereTintMode || 'fresnel') as AtmosphereTintMode;
  const contrastMode = (blobSettings?.atmosphereContrastMode || 'balanced') as AtmosphereContrastMode;

  const activeTemplate: Exclude<BackgroundAtmosphere, 'none'> =
    currentAtm === 'none' ? 'obsidian_caustic' : currentAtm;

  const handleOpenCustomize = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsExpanded(true);
    setIsCustomizing((v) => !v);
    if (currentAtm === 'none') {
      updateBlobSettings({ backgroundAtmosphere: 'obsidian_caustic' });
    }
  };

  const handleSaveCustom = () => {
    const label = customName.trim() || `${activeMeta.shortLabel} Personal`;
    customAtmosphereService.save({
      name: label,
      template: activeTemplate,
      blurPx,
      speed,
      intensity: glow,
      coverMix,
      tintMode,
      contrastMode,
    });
    setCustomName('');
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1800);
  };

  const applySavedPreset = (preset: CustomAtmospherePreset) => {
    updateBlobSettings({
      backgroundAtmosphere: preset.template,
      atmosphereBlur: preset.blurPx,
      atmosphereSpeed: preset.speed,
      atmosphereGlow: preset.intensity,
      atmosphereCoverMix: preset.coverMix,
      atmosphereTintMode: preset.tintMode,
      atmosphereContrastMode: preset.contrastMode ?? 'balanced',
    });
  };

  return (
    <div className="liquify-card rounded-[20px] p-3.5 space-y-2.5">
      {/* Cabecera desplegable */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
          aria-expanded={isExpanded}
        >
          <span
            aria-hidden="true"
            className="w-7 h-7 rounded-xl shrink-0 border border-white/20 shadow-inner"
            style={{ background: activeSwatch }}
          />
          <span className="min-w-0 flex-1">
            <span className="font-aesthetic text-[13.5px] text-white leading-tight block truncate">
              Fondos Reactivos
            </span>
            <span className="text-[10.5px] text-white/55 block truncate">
              {activeMeta.label} · {ATMOSPHERE_CATALOG.length - 1} diseños
            </span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-white/60 group-hover:text-white transition-transform duration-200 shrink-0 ${
              isExpanded ? 'rotate-180' : ''
            }`}
          />
        </button>

        <button
          type="button"
          onClick={handleOpenCustomize}
          className={`h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[10.5px] font-semibold cursor-pointer ios-press shrink-0 border transition-colors ${
            isCustomizing && isExpanded
              ? 'ios-pill-active border-transparent'
              : 'ios-glass-tile text-white/85 hover:text-white border-white/[0.10]'
          }`}
          title="Personalizar o crear fondo desde plantilla"
        >
          <SlidersHorizontal className="w-3 h-3" />
          <span>{isCustomizing && isExpanded ? 'Galería' : 'Personalizar'}</span>
        </button>
      </div>

      {isExpanded && (
        <div className="pt-2 border-t border-white/[0.08] space-y-3">
          {isCustomizing ? (
            /* ── Estudio de Personalización y Plantillas ── */
            <div className="space-y-3">
              {/* Plantilla base */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-white/75 block">
                  Plantilla base
                </span>
                <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-0.5 custom-scrollbar">
                  {ATMOSPHERE_CATALOG.filter((i) => i.id !== 'none').map((item) => {
                    const selected = activeTemplate === item.id;
                    const liveSwatch = getDynamicAtmosphereSwatch(item.id, coverPrimary, coverSecondary);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => updateBlobSettings({ backgroundAtmosphere: item.id })}
                        className={`flex items-center gap-2 rounded-xl px-2 py-1.5 text-left cursor-pointer ios-press border ${
                          selected
                            ? 'ios-pill-active border-transparent'
                            : 'ios-glass-tile text-white/80 hover:text-white border-white/[0.08]'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="w-4 h-4 rounded-md shrink-0 border border-white/20"
                          style={{ background: liveSwatch }}
                        />
                        <span className="truncate text-[10.5px] font-semibold">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Perfil de refracción Fresnel */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-white/75 block">
                  Refracción Fresnel
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {ATMOSPHERE_TINT_MODES.map((m) => {
                    const active = tintMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateBlobSettings({ atmosphereTintMode: m.id })}
                        className={`h-7 px-2 rounded-xl flex items-center gap-1.5 text-[10.5px] font-semibold cursor-pointer ios-press border ${
                          active
                            ? 'ios-pill-active border-transparent'
                            : 'ios-glass-tile text-white/78 hover:text-white border-white/[0.08]'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="w-3 h-3 rounded-full shrink-0 border border-white/25"
                          style={{ background: m.swatch }}
                        />
                        <span className="truncate">{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Perfiles rápidos de contraste */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-white/75 block">
                  Fusión y contraste
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {ATMOSPHERE_CONTRAST_MODES.map((cm) => {
                    const active = contrastMode === cm.id;
                    return (
                      <button
                        key={cm.id}
                        type="button"
                        onClick={() => updateBlobSettings({ atmosphereContrastMode: cm.id })}
                        title={cm.desc}
                        className={`h-7 px-2 rounded-xl flex items-center justify-center text-[10px] font-semibold cursor-pointer ios-press border ${
                          active
                            ? 'ios-pill-active border-transparent'
                            : 'ios-glass-tile text-white/78 hover:text-white border-white/[0.08]'
                        }`}
                      >
                        <span className="truncate">{cm.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Controles de ajuste fino */}
              <div className="space-y-2.5">
                <label className="block space-y-1">
                  <span className="flex justify-between text-[11px]">
                    <span className="text-white/75">Difuminado</span>
                    <span className="tabular-nums text-white/55">{blurPx}px</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={48}
                    step={2}
                    value={blurPx}
                    onChange={(e) => updateBlobSettings({ atmosphereBlur: Number(e.target.value) })}
                    className="w-full accent-white h-1.5 rounded-full bg-white/15 cursor-pointer"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="flex justify-between text-[11px]">
                    <span className="text-white/75">Velocidad de flujo</span>
                    <span className="tabular-nums text-white/55">{speed.toFixed(1)}×</span>
                  </span>
                  <input
                    type="range"
                    min={0.3}
                    max={2.2}
                    step={0.1}
                    value={speed}
                    onChange={(e) => updateBlobSettings({ atmosphereSpeed: Number(e.target.value) })}
                    className="w-full accent-white h-1.5 rounded-full bg-white/15 cursor-pointer"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="flex justify-between text-[11px]">
                    <span className="text-white/75">Intensidad Fresnel</span>
                    <span className="tabular-nums text-white/55">{Math.round(glow * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    min={0.4}
                    max={1.6}
                    step={0.05}
                    value={glow}
                    onChange={(e) => updateBlobSettings({ atmosphereGlow: Number(e.target.value) })}
                    className="w-full accent-white h-1.5 rounded-full bg-white/15 cursor-pointer"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="flex justify-between text-[11px]">
                    <span className="text-white/75">Color de portada</span>
                    <span className="tabular-nums text-white/55">{Math.round(coverMix * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={coverMix}
                    onChange={(e) => updateBlobSettings({ atmosphereCoverMix: Number(e.target.value) })}
                    className="w-full accent-white h-1.5 rounded-full bg-white/15 cursor-pointer"
                  />
                </label>
              </div>

              {/* Guardar como fondo personalizado */}
              <div className="flex items-center gap-1.5 pt-1">
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveCustom();
                  }}
                  placeholder="Nombre del fondo..."
                  maxLength={32}
                  aria-label="Nombre del fondo personalizado"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-xl bg-white/[0.06] border border-white/[0.12] text-[11.5px] text-white placeholder:text-white/40 outline-none focus:border-white/35"
                />
                <button
                  type="button"
                  onClick={handleSaveCustom}
                  className="h-8 px-3 rounded-xl bg-white text-[#05070c] text-[11px] font-semibold inline-flex items-center gap-1.5 hover:bg-white/90 active:scale-95 transition-all cursor-pointer shrink-0"
                >
                  {justSaved ? <Plus className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                  <span>{justSaved ? 'Guardado' : 'Guardar'}</span>
                </button>
              </div>
            </div>
          ) : (
            /* ── Galería completa de Fondos Guardados + 16 Fondos Cáusticos ── */
            <>
              {savedList.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-white/50 block">
                    Tus fondos guardados ({savedList.length})
                  </span>
                  <div className="space-y-1">
                    {savedList.map((preset) => {
                      const sw = getDynamicAtmosphereSwatch(preset.template, coverPrimary, coverSecondary);
                      return (
                        <div
                          key={preset.id}
                          className="flex items-center gap-1.5 rounded-xl ios-glass-tile border border-white/[0.08] px-2 py-1.5"
                        >
                          <button
                            type="button"
                            onClick={() => applySavedPreset(preset)}
                            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <span
                              aria-hidden="true"
                              className="w-5 h-5 rounded-md shrink-0 border border-white/20"
                              style={{ background: sw }}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[11px] font-semibold text-white">
                                {preset.name}
                              </span>
                              <span className="block truncate text-[9.5px] text-white/48">
                                {getAtmosphereMeta(preset.template).shortLabel} · {preset.blurPx}px
                              </span>
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => customAtmosphereService.remove(preset.id)}
                            aria-label={`Eliminar ${preset.name}`}
                            className="w-6 h-6 rounded-lg flex items-center justify-center text-white/45 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Filtros rápidos de familia para explorar los fondos al instante */}
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    ['all', 'Todos'],
                    ['obsidian', 'Obsidiana'],
                    ['fluid', 'Fluidos'],
                    ['optical', 'Ópticos'],
                  ] as const
                ).map(([fid, flabel]) => {
                  const active = galleryFilter === fid;
                  return (
                    <button
                      key={fid}
                      type="button"
                      onClick={() => setGalleryFilter(fid)}
                      className={`h-7 rounded-xl text-[10px] font-semibold transition-[transform,background-color,border-color,color] duration-150 cursor-pointer ios-press border ${
                        active
                          ? 'ios-pill-active border-transparent'
                          : 'ios-glass-tile text-white/70 hover:text-white border-white/[0.08]'
                      }`}
                    >
                      {flabel}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-1.5 max-h-60 overflow-y-auto pr-0.5 custom-scrollbar">
                {ATMOSPHERE_CATALOG.filter((item) => {
                  if (galleryFilter === 'all' || item.id === 'none') return true;
                  const hay = `${item.id} ${item.label} ${item.desc}`.toLowerCase();
                  if (galleryFilter === 'obsidian') return /obsid|abyss|noct|void|velvet|eclipse|shadow|dark/.test(hay);
                  if (galleryFilter === 'fluid') return /liquid|mercury|silk|wave|tide|flow|nebula|mist|cloud|aura|bloom|drift/.test(hay);
                  return /prism|caustic|glass|crystal|lens|halo|corona|iris|chrome|frost|pearl|opal|quartz/.test(hay);
                }).map((item) => {
                  const selected = currentAtm === item.id;
                  const liveSwatch = getDynamicAtmosphereSwatch(item.id, coverPrimary, coverSecondary);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => updateBlobSettings({ backgroundAtmosphere: item.id })}
                      title={item.desc}
                      className={`flex items-center gap-2 rounded-2xl px-2.5 py-2 text-left transition-[transform,background-color,border-color,color] duration-150 cursor-pointer ios-press border ${
                        selected
                          ? 'ios-pill-active border-transparent'
                          : 'ios-glass-tile text-white/85 hover:text-white border-white/[0.08]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-6 h-6 rounded-lg shrink-0 border border-white/20 shadow-inner"
                        style={{ background: liveSwatch }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-semibold leading-tight">
                          {item.label}
                        </span>
                        <span
                          className={`block truncate text-[9.5px] leading-tight mt-0.5 ${
                            selected ? 'text-[#05080f]/65' : 'text-white/48'
                          }`}
                        >
                          {item.shortLabel}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Control rápido de difuminado del fondo */}
              {currentAtm !== 'none' && (
                <div className="pt-2 border-t border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-white/75 font-medium">Difuminado del fondo</span>
                    <span className="tabular-nums text-white/60">{blurPx}px</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        [0, 'Nítido'],
                        [14, 'Óptico'],
                        [28, 'Suave'],
                        [44, 'Difuso'],
                      ] as const
                    ).map(([px, label]) => {
                      const active = Math.abs(blurPx - px) <= 3;
                      return (
                        <button
                          key={px}
                          type="button"
                          onClick={() => updateBlobSettings({ atmosphereBlur: px })}
                          className={`h-7 rounded-xl text-[10.5px] font-semibold transition-[transform,background-color,border-color,color] duration-150 cursor-pointer ios-press border ${
                            active
                              ? 'ios-pill-active border-transparent'
                              : 'ios-glass-tile text-white/75 hover:text-white border-white/[0.08]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
