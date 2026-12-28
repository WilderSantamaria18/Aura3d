import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import '../styles/liquidLyrics.css';
import '../styles/mochyLiquidGlass.css';
import { TrackActionSheet } from '../components/UI/TrackActionSheet';
import { MochySidebarRail } from '../components/Mochy/MochySidebarRail';
import { MochyBottomBar } from '../components/Mochy/MochyBottomBar';
import { MochyHomePage } from '../components/Mochy/MochyHomePage';
import { MochyLibraryPage } from '../components/Mochy/MochyLibraryPage';
import { MochyCollectionView } from '../components/Mochy/MochyCollectionView';
import { MochySearchPage } from '../components/Mochy/MochySearchPage';
import { MochyArtistPage } from '../components/Mochy/MochyArtistPage';
import { MochyRightPane } from '../components/Mochy/MochyRightPane';
import { MochyFullPlayer } from '../components/Mochy/MochyFullPlayer';
import { MochySettingsModal } from '../components/Mochy/MochySettingsModal';
import { MochyProfileModal } from '../components/Mochy/MochyProfileModal';
import { useMochyStore, type MochyGlassPreset } from '../components/Mochy/mochyStore';
import { usePlayerStore } from '../stores/playerStore';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function safeLazy<T extends React.ComponentType<any>>(
  loader: () => Promise<Record<string, unknown>>,
  namedExport?: string
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const mod = await loader();
    const candidate =
      (mod && typeof mod === 'object' && 'default' in mod ? mod.default : undefined) ??
      (namedExport && mod && typeof mod === 'object' ? mod[namedExport] : undefined) ??
      (mod && typeof mod === 'object'
        ? Object.values(mod).find(
            (v) => typeof v === 'function' || (typeof v === 'object' && v !== null && '$$typeof' in v)
          )
        : undefined);
    return { default: (candidate ?? (() => null)) as T };
  });
}

const LyricsSyncEditorModal = safeLazy(
  () => import('../components/Lyrics/LyricsSyncEditorModal'),
  'LyricsSyncEditorModal'
);

export interface LiquidGlassShellProps {
  hasStarted: boolean;
  shouldPauseGpuScene: boolean;
  isPowerSuspended: boolean;
  isVideoActive: boolean;
  hasActiveBackdropEffect: boolean;
  isSplitLyricsActive: boolean;
  isFullscreenOverlayOpen: boolean;
  shouldHideUI: boolean;
  isZenGhostMode: boolean;
  isDockHovered: boolean;
  setIsDockHovered: (hovered: boolean) => void;
}

const PRESET_TINTS: Record<MochyGlassPreset, { primary: string; secondary: string }> = {
  obsidian: { primary: '82, 114, 174', secondary: '116, 86, 168' },
  sapphire: { primary: '56, 130, 246', secondary: '34, 211, 238' },
  mercury: { primary: '168, 178, 196', secondary: '114, 126, 148' },
  solid: { primary: '0, 0, 0', secondary: '0, 0, 0' },
};

function parseCssColorToRgbTuple(color?: string | null): string | null {
  if (!color) return null;
  const trimmed = color.trim();
  const hexMatch = /^#([0-9a-f]{6})$/i.exec(trimmed);
  if (hexMatch) {
    const n = parseInt(hexMatch[1], 16);
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  }
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(trimmed);
  if (rgbMatch) {
    return `${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}`;
  }
  return null;
}

/**
 * LiquidGlassShell — Base 1:1 de `ryukeicii/Mochy-Desktop` + Fase 2 Liquid Glass (Bloque 1 activo):
 *   - Tokens `--lg-*` gobernados por `glassPreset`, `glassIntensity` y `effectiveTier` (`high|medium|eco`)
 *   - Lienzo ambiental reactivo de mínimo costo detrás del marco Bento
 */
export const LiquidGlassShell: React.FC<LiquidGlassShellProps> = React.memo(
  ({ hasStarted, shouldPauseGpuScene, isPowerSuspended }) => {
    const {
      tab,
      collectionRoute,
      artistRoute,
      lyricsEditorOpen,
      setLyricsEditorOpen,
      fullPlayerOpen,
      glassPreset,
      glassIntensity,
      ambientCoverTint,
    } = useMochyStore(
      useShallow((s) => ({
        tab: s.tab,
        collectionRoute: s.collectionRoute,
        artistRoute: s.artistRoute,
        lyricsEditorOpen: s.lyricsEditorOpen,
        setLyricsEditorOpen: s.setLyricsEditorOpen,
        fullPlayerOpen: s.fullPlayerOpen,
        glassPreset: s.glassPreset,
        glassIntensity: s.glassIntensity,
        ambientCoverTint: s.ambientCoverTint,
      }))
    );

    const { effectiveTier, currentCoverUrl, dominantColors } = usePlayerStore(
      useShallow((s) => ({
        effectiveTier: s.effectiveTier,
        currentCoverUrl: s.currentTrack?.coverUrl || '',
        dominantColors: s.dominantColors,
      }))
    );

    const [coverRgb, setCoverRgb] = useState<{ primary: string; secondary: string } | null>(null);
    const [tabHidden, setTabHidden] = useState(
      () => typeof document !== 'undefined' && document.hidden
    );

    useEffect(() => {
      const onVis = () => setTabHidden(document.hidden);
      document.addEventListener('visibilitychange', onVis);
      return () => document.removeEventListener('visibilitychange', onVis);
    }, []);

    // Extracción ultra-ligera (canvas 4x4) de tinte reactivo de portada para el lienzo ambiental
    useEffect(() => {
      if (!ambientCoverTint || glassPreset === 'solid' || !currentCoverUrl) {
        setCoverRgb(null);
        return;
      }

      const p = parseCssColorToRgbTuple(dominantColors?.primary);
      const s = parseCssColorToRgbTuple(dominantColors?.secondary);
      if (p && s) {
        setCoverRgb({ primary: p, secondary: s });
        return;
      }

      let cancelled = false;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        if (cancelled) return;
        try {
          const c = document.createElement('canvas');
          c.width = 4;
          c.height = 4;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(img, 0, 0, 4, 4);
          const d = ctx.getImageData(0, 0, 4, 4).data;
          // Tomar dos regiones distintas de la portada (esquina superior-izquierda y centro-inferior)
          const boost = (idx: number) => {
            const r = d[idx] / 255;
            const g = d[idx + 1] / 255;
            const b = d[idx + 2] / 255;
            const avg = (r + g + b) / 3;
            const nr = Math.round(Math.min(1, Math.max(0.12, avg + (r - avg) * 1.45)) * 255);
            const ng = Math.round(Math.min(1, Math.max(0.12, avg + (g - avg) * 1.45)) * 255);
            const nb = Math.round(Math.min(1, Math.max(0.12, avg + (b - avg) * 1.45)) * 255);
            return `${nr}, ${ng}, ${nb}`;
          };
          setCoverRgb({ primary: boost(0), secondary: boost(10 * 4) });
        } catch {
          setCoverRgb(null);
        }
      };
      img.onerror = () => {
        if (!cancelled) setCoverRgb(null);
      };
      img.src = currentCoverUrl;
      return () => {
        cancelled = true;
      };
    }, [ambientCoverTint, glassPreset, currentCoverUrl, dominantColors?.primary, dominantColors?.secondary]);

    const tintStyle = useMemo(() => {
      const base = PRESET_TINTS[glassPreset];
      const chosen = ambientCoverTint && coverRgb ? coverRgb : base;
      return {
        '--lg-tint-primary': chosen.primary,
        '--lg-tint-secondary': chosen.secondary,
      } as React.CSSProperties;
    }, [glassPreset, ambientCoverTint, coverRgb]);

    if (!hasStarted) return null;

    const pauseAmbient = tabHidden || fullPlayerOpen || shouldPauseGpuScene || isPowerSuspended;

    return (
      <>
        <div
          data-lg-preset={glassPreset}
          data-lg-intensity={glassIntensity}
          data-lg-tier={effectiveTier}
          data-lg-paused={pauseAmbient ? 'true' : 'false'}
          style={tintStyle}
          className="mochy-lg-root fixed inset-0 z-30 p-[8px] flex flex-col gap-[8px] overflow-hidden text-white font-sans"
        >
          {/* Fase 2 Bloque 1: Lienzo ambiental reactivo detrás del marco Bento */}
          <div aria-hidden="true" className="lg-ambient-canvas">
            <div className="lg-ambient-orb lg-ambient-orb-a" />
            <div className="lg-ambient-orb lg-ambient-orb-b" />
          </div>

          {/* Fila superior Bento: Rail Izquierdo + Página Central + Panel Derecho (328px) */}
          <div className="relative z-10 flex-1 min-h-0 w-full flex gap-[8px] overflow-hidden">
            <MochySidebarRail />

            {/* Panel Central Liquid Glass (`.lg-panel`, radio 12px exacto de Mochy) */}
            <main className="lg-panel flex-1 min-w-0 h-full rounded-[12px] overflow-y-auto liquid-glass-scrollbar">
              {artistRoute ? (
                <MochyArtistPage artistName={artistRoute.name} initialImage={artistRoute.imageUrl} />
              ) : collectionRoute ? (
                <MochyCollectionView route={collectionRoute} />
              ) : tab === 'home' ? (
                <MochyHomePage />
              ) : tab === 'search' ? (
                <MochySearchPage />
              ) : tab === 'library' ? (
                <MochyLibraryPage key="library" initialFilter="all" />
              ) : (
                <MochyLibraryPage key="local" initialFilter="local" />
              )}
            </main>

            {/* Panel Derecho Dual (`RIGHT_PANE_W: 328px` — Cola + Letras 1:1) */}
            <MochyRightPane />
          </div>

          {/* Barra Inferior Fija (`68px`) */}
          <div className="relative z-10 shrink-0 w-full">
            <MochyBottomBar />
          </div>
        </div>

        {/* Reproductor Completo (`player.rs` + `player_square.rs` + `ambient.agsl`/`warp.agsl`) */}
        <MochyFullPlayer />

        {/* Modal de Ajustes (`shell/settings.rs`) */}
        <MochySettingsModal />

        {/* Modal de Perfil Liquid Glass (con avatar YouTube/Spotify proxied) */}
        <MochyProfileModal />

        <TrackActionSheet />
        <Suspense fallback={null}>
          {lyricsEditorOpen && (
            <LyricsSyncEditorModal
              isOpen={lyricsEditorOpen}
              onClose={() => setLyricsEditorOpen(false)}
            />
          )}
        </Suspense>
      </>
    );
  }
);

LiquidGlassShell.displayName = 'LiquidGlassShell';
export default LiquidGlassShell;
