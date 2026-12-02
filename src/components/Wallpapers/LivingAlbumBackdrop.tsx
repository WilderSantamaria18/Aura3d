import React from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useWallpaperStore } from '../../stores/wallpaperStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { CoverFlowKawarpBackdrop } from '../Player/CoverFlowKawarpBackdrop';

/**
 * LivingAlbumBackdrop — Fondo Kawarp Líquido Global para TODOS los Visualizadores
 *
 * Funde la portada del álbum actual en dos capas contrarrotantes difuminadas y saturadas
 * detrás de Rainbow Void, Synthwave 3D y Terreno 3D. Cede automáticamente si el usuario
 * elige un fondo personalizado de 4K en Wallpaper Studio, y aplica Pause-on-Idle real.
 */
export const LivingAlbumBackdrop: React.FC = React.memo(() => {
  const livingAlbumBackdrop = useAestheticStore((s) => s.livingAlbumBackdrop);
  const liquifyCoverTiles = useAestheticStore((s) => s.liquifyCoverTiles);
  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
  const coverUrl = usePlayerStore((s) => s.currentTrack?.coverUrl);
  const trackId = usePlayerStore((s) => s.currentTrack?.id);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const hasStarted = usePlayerStore((s) => s.hasStarted);
  const visualizerMode = usePlayerStore((s) => s.visualizerMode);
  const isVideoTheaterOpen = usePlayerStore((s) => s.isVideoTheaterOpen);
  const currentWallpaper = useWallpaperStore((s) => s.currentWallpaper);
  const palette = useChameleonPalette();

  // No duplicar capas GPU cuando Cover Flow / Video Theater están encima, Cristal Líquido pinta su propio fondo
  // o el usuario tiene un wallpaper 4K activo.
  if (
    !livingAlbumBackdrop ||
    !hasStarted ||
    currentWallpaper ||
    isCoverFlowOpen ||
    isVideoTheaterOpen ||
    visualizerMode === 'liquid_glass'
  ) {
    return null;
  }

  const coverKey = trackId || `${palette.primary}-${palette.secondary}`;

  if (liquifyCoverTiles && coverUrl) {
    return (
      <div className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden contain-strict transition-opacity duration-500">
        <div
          className={`liquify-animated-tile liquify-animated-tile--a ${!isPlaying ? 'is-paused' : ''}`}
          style={{ backgroundImage: `url(${coverUrl})` }}
        />
        <div
          className={`liquify-animated-tile liquify-animated-tile--b ${!isPlaying ? 'is-paused' : ''}`}
          style={{ backgroundImage: `url(${coverUrl})` }}
        />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden contain-strict">
      <CoverFlowKawarpBackdrop
        coverUrl={coverUrl}
        coverKey={coverKey}
        primaryColor={palette.primary}
        secondaryColor={palette.secondary}
        isPlaying={isPlaying}
      />
    </div>
  );
});

LivingAlbumBackdrop.displayName = 'LivingAlbumBackdrop';

export default LivingAlbumBackdrop;
