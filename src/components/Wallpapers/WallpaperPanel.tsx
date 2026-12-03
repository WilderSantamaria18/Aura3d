import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { IOS_SPRING } from '../../motion/iosSprings';
import {
  X,
  Sparkles,
  Image as ImageIcon,
  Upload,
  Sliders,
  Eye,
  EyeOff,
  Check,
  Ban,
  CloudFog,
  Wand2,
} from 'lucide-react';
import { useWallpaperStore } from '../../stores/wallpaperStore';
import { usePlayerStore } from '../../stores/playerStore';
import { WallpaperGallery } from './WallpaperGallery';
import { WallpaperUpload } from './WallpaperUpload';
import { WallpaperGenerator } from './WallpaperGenerator';
import { WallpaperAtmospheres } from './WallpaperAtmospheres';
import { WallpaperSettings } from './WallpaperSettings';
import { WallpaperPreview } from './WallpaperPreview';
import { triggerVisualShockwave } from '../UI/VisualFeedbackRipple';
import type { WallpaperPreset, WallpaperGenerationResult } from '../../types/wallpaper';

export const WallpaperPanel: React.FC = () => {
  const isPanelOpen = useWallpaperStore((s) => s.isPanelOpen);
  const setPanelOpen = useWallpaperStore((s) => s.setPanelOpen);
  const activeTab = useWallpaperStore((s) => s.activeTab);
  const setActiveTab = useWallpaperStore((s) => s.setActiveTab);
  const currentWallpaper = useWallpaperStore((s) => s.currentWallpaper);
  const setCurrentWallpaper = useWallpaperStore((s) => s.setCurrentWallpaper);
  const clearWallpaper = useWallpaperStore((s) => s.clearWallpaper);

  const customBg = usePlayerStore((s) => s.blobSettings?.customBackgroundImage);

  const [previewItem, setPreviewItem] = useState<WallpaperPreset | WallpaperGenerationResult | null>(null);
  const [isPeeking, setIsPeeking] = useState(false);
  const [appliedToast, setAppliedToast] = useState<string | null>(null);

  if (!isPanelOpen) return null;

  const showToast = (message: string) => {
    setAppliedToast(message);
    setTimeout(() => {
      setAppliedToast(null);
    }, 2800);
  };

  const handleApply = (item: WallpaperPreset | WallpaperGenerationResult) => {
    const fullResult: WallpaperGenerationResult =
      'source' in item
        ? (item as WallpaperGenerationResult)
        : {
            id: item.id,
            url: item.fullUrl,
            thumbnail: item.thumbnailUrl,
            prompt: item.description,
            style: item.style,
            aspectRatio: item.aspectRatio,
            palette: item.palette,
            seed: 0,
            createdAt: Date.now(),
            source: 'preset',
            isFavorite: false,
            width: 1920,
            height: 1080,
            fileSize: 0,
          };

    setCurrentWallpaper(fullResult);
    triggerVisualShockwave({ color: '#00f2fe' });
    showToast(`Fondo "${'name' in item ? item.name : 'Personalizado'}" aplicado con éxito`);
  };

  const handleClear = () => {
    clearWallpaper();
    triggerVisualShockwave({ color: '#a855f7' });
    showToast('Fondo restablecido a modo limpio predeterminado');
  };

  const activeTitle = currentWallpaper?.prompt || (customBg ? 'Imagen Personalizada' : null);
  const activeThumb = currentWallpaper?.thumbnail || currentWallpaper?.url || customBg;

  const TABS = [
    { id: 'gallery', label: 'Galería', icon: ImageIcon },
    { id: 'upload', label: 'Subir', icon: Upload },
    { id: 'generate', label: 'IA', icon: Sparkles },
    { id: 'atmosphere', label: 'Atmósfera', icon: CloudFog },
    { id: 'settings', label: 'Ajustes', icon: Sliders },
  ] as const;

  return (
    <>
      <AnimatePresence>
        {/* Card anclado bajo el header: sin velo, respetando dock inferior en móvil y escritorio */}
        <div className="fixed top-[68px] sm:top-[76px] inset-x-2.5 sm:inset-x-auto sm:right-4 z-50 w-auto sm:w-[min(456px,calc(100vw-2rem))] max-h-[calc(100dvh-154px)] sm:max-h-[calc(100dvh-100px)] flex pointer-events-none">
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -10 }}
            animate={{ opacity: isPeeking ? 0.08 : 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={IOS_SPRING.sheet}
            style={{ transformOrigin: 'top right' }}
            className={`relative w-full rounded-[26px] overflow-hidden ios-glass-sheet flex flex-col select-none ${
              isPeeking ? 'pointer-events-none' : 'pointer-events-auto'
            }`}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 py-3.5 px-4 border-b border-white/[0.08] bg-black/20">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 shrink-0 rounded-full ios-glass-tile flex items-center justify-center">
                  <Sparkles className="w-4 h-4 text-white/90" />
                </div>
                <div>
                  <h2 className="font-aesthetic text-[16px] text-white flex items-center gap-2">
                    <span className="truncate">Estudio de Fondos</span>
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-white/10 text-white/85 border border-white/15">
                      4K
                    </span>
                  </h2>
                  <p className="font-editorial-serif italic text-[13.5px] text-white/65 truncate">Imagen, IA y atmósferas</p>
                </div>
              </div>

              {/* Action Buttons: Peek Preview & Close */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsPeeking(!isPeeking)}
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ios-press ${
                    isPeeking ? 'ios-pill-active' : 'ios-glass-tile text-white/75 hover:text-white'
                  }`}
                  title={isPeeking ? 'Volver a ver el panel' : 'Vista previa rápida (ver fondo sin el panel)'}
                  aria-label="Vista previa transparente"
                >
                  {isPeeking ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => setPanelOpen(false)}
                  className="w-9 h-9 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                  title="Cerrar panel (Esc o W)"
                  aria-label="Cerrar panel de fondos"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Current Active Wallpaper Status Bar */}
            <div className="px-4 py-2 bg-white/[0.02] border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                {activeThumb ? (
                  <div className="w-7 h-7 rounded-lg overflow-hidden border border-white/30 shrink-0 bg-black/60 shadow-sm">
                    <img
                      src={activeThumb}
                      alt="Miniatura fondo activo"
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                ) : (
                  <div className="w-7 h-7 rounded-lg border border-white/10 shrink-0 bg-black/60 flex items-center justify-center text-[10px] text-white/40">
                    <Ban className="w-3.5 h-3.5" />
                  </div>
                )}

                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono text-white/40 uppercase">Estado:</span>
                    <span className="text-xs font-semibold text-white truncate max-w-[190px]">
                      {activeTitle || 'Fondo Limpio Predeterminado'}
                    </span>
                  </div>
                </div>
              </div>

              {activeThumb && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await usePlayerStore.getState().combineWithWallpaper();
                      if (ok) {
                        showToast('¡Colores Lúcidos combinados con el fondo!');
                      }
                    }}
                    className="glass-btn is-active flex items-center gap-1 px-3 py-1 text-white text-[10px] font-mono"
                    title="Combinar los colores del sistema con este fondo de pantalla"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>Combinar</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleClear}
                    className="glass-btn is-danger flex items-center gap-1 px-3 py-1 text-rose-200 text-[10px] font-mono shrink-0"
                    title="Eliminar fondo actual y regresar al modo original"
                  >
                    <Ban className="w-3 h-3" />
                    <span>Quitar</span>
                  </button>
                </div>
              )}
            </div>

            {/* Navigation Tabs — iOS Liquid Pill (5 columnas limpias en móvil, inline en escritorio) */}
            <div className="px-3 sm:px-4 pt-2.5 pb-2.5 border-b border-white/[0.06]">
              <div
                role="tablist"
                aria-label="Secciones de fondos de pantalla"
                className="grid grid-cols-5 sm:flex items-center gap-0.5 p-1 rounded-[18px] sm:rounded-full liquify-segment-track"
              >
                {TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveTab(tab.id as any)}
                      className={`relative flex-1 min-w-0 py-1.5 px-1 sm:px-2.5 rounded-[14px] sm:rounded-full text-[10px] sm:text-[11.5px] font-semibold flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 transition-colors cursor-pointer min-h-[42px] sm:min-h-[34px] ${
                        isActive ? 'text-[#05080f] font-bold' : 'text-white/65 hover:text-white'
                      }`}
                    >
                      {isActive && (
                        <motion.div
                          layoutId="wallpaper-active-tab"
                          className="absolute inset-0 rounded-[14px] sm:rounded-full ios-pill-active z-0"
                          transition={IOS_SPRING.snappy}
                        />
                      )}
                      <Icon className="w-3.5 h-3.5 relative z-10 shrink-0" />
                      <span className="relative z-10 truncate max-w-full leading-none">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Content Body */}
            {/* El scroll lo maneja el card, no cada pestaña */}
            <div className="p-4 flex-1 min-h-0 overflow-y-auto custom-scrollbar">
              {activeTab === 'gallery' && (
                <WallpaperGallery
                  onPreview={(item) => setPreviewItem(item)}
                  onApply={handleApply}
                />
              )}
              {activeTab === 'upload' && (
                <WallpaperUpload onApplied={() => showToast('Foto personal aplicada como fondo')} />
              )}
              {activeTab === 'generate' && (
                <WallpaperGenerator
                  onPreview={(item) => setPreviewItem(item)}
                  onApply={handleApply}
                />
              )}
              {activeTab === 'atmosphere' && <WallpaperAtmospheres />}
              {activeTab === 'settings' && <WallpaperSettings />}
            </div>

            {/* Confirmation Toast Notification */}
            <AnimatePresence>
              {appliedToast && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 10 }}
                  className="absolute bottom-4 left-1/2 -translate-x-1/2 glass-item is-active !rounded-full px-5 py-2.5 text-white font-semibold text-xs flex items-center gap-2 pointer-events-none z-50"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>{appliedToast}</span>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      </AnimatePresence>

      {/* Preview Modal */}
      {previewItem && (
        <WallpaperPreview
          item={previewItem}
          onClose={() => setPreviewItem(null)}
          onApply={handleApply}
        />
      )}
    </>
  );
};

export default WallpaperPanel;
