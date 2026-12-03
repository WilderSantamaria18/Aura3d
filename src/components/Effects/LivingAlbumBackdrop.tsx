import React from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { CoverFlowKawarpBackdrop } from '../Player/CoverFlowKawarpBackdrop';

/**
 * LivingAlbumBackdrop — Fondo Kawarp Líquido Global para Rainbow Void.
 *
 * Funde la portada del álbum actual en dos capas contrarrotantes difuminadas y saturadas
 * detrás de Rainbow Void. Cristal Líquido y Letras Líquidas pintan su propio escenario Kawarp.
 */
export const LivingAlbumBackdrop: React.FC = React.memo(() => {
  const livingAlbumBackdrop = useAestheticStore((s) => s.livingAlbumBackdrop);
  const liquifyCoverTiles = useAestheticStore((s) => s.liquifyCoverTiles);
  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
  const isYouTubeVideoVisible = useAestheticStore((s) => s.isYouTubeVideoVisible);
  const coverUrl = usePlayerStore((s) => s.currentTrack?.coverUrl);
  const trackId = usePlayerStore((s) => s.currentTrack?.id);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const hasStarted = usePlayerStore((s) => s.hasStarted);
  const visualizerMode = usePlayerStore((s) => s.visualizerMode);
  const isVideoTheaterOpen = usePlayerStore((s) => s.isVideoTheaterOpen);
  const palette = useChameleonPalette();

  if (
    !livingAlbumBackdrop ||
    !hasStarted ||
    isCoverFlowOpen ||
    isVideoTheaterOpen ||
    isYouTubeVideoVisible ||
    visualizerMode === 'liquid_glass' ||
    visualizerMode === 'lyrics_stage'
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
