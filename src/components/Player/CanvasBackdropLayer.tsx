import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { glassAppearanceService } from '../../services/glassAppearanceService';

/**
 * CanvasBackdropLayer — Fondo Canvas en movimiento (inspirado en Lelonio/Square CanvasSurface).
 *
 * - Montado por encima de la base del escenario (`z-[12]`, `pointer-events-none`) para ser
 *   siempre visible detrás del HUD Liquid Glass sin interferir con clics ni visualizadores.
 * - Si la pista tiene video de YouTube (`youtubeId`): reproduce un loop ambiental silenciado
 *   que sigue el estado `isPlaying`.
 * - Si la pista es Spotify o local (sin `youtubeId`, con `coverUrl`): renderiza un Canvas
 *   cinematográfico animado (Ken Burns + deriva de luz) que se pausa al pausar la música.
 */
export const CanvasBackdropLayer: React.FC = React.memo(() => {
  const [enabled, setEnabled] = useState(() => glassAppearanceService.get().canvasBackdrop);

  useEffect(() => {
    return glassAppearanceService.subscribe(() => {
      setEnabled(glassAppearanceService.get().canvasBackdrop);
    });
  }, []);

  if (!enabled) return null;

  return <CanvasBackdropInner />;
});

const CanvasBackdropInner: React.FC = React.memo(() => {
  const { youtubeId, coverUrl, isPlaying, isVideoTheaterOpen } = usePlayerStore(
    useShallow((s) => ({
      youtubeId: s.currentTrack?.youtubeId ?? null,
      coverUrl: s.currentTrack?.coverUrl ?? null,
      isPlaying: s.isPlaying,
      isVideoTheaterOpen: s.isVideoTheaterOpen,
    }))
  );

  const isOverlayOpen = useAestheticStore(
    (s) => s.isCoverFlowOpen || s.isSpotifyHubOpen || s.isCollectionOpen
  );

  if (isVideoTheaterOpen || isOverlayOpen || (!youtubeId && !coverUrl)) return null;

  if (youtubeId) {
    const src = `https://www.youtube.com/embed/${encodeURIComponent(youtubeId)}?autoplay=${
      isPlaying ? 1 : 0
    }&mute=1&controls=0&loop=1&playlist=${encodeURIComponent(
      youtubeId
    )}&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3`;

    return (
      <div
        aria-hidden="true"
        className="fixed inset-0 z-[12] pointer-events-none overflow-hidden select-none"
      >
        <iframe
          key={`${youtubeId}_${isPlaying ? 'play' : 'pause'}`}
          src={src}
          title="Canvas ambiental"
          allow="autoplay; encrypted-media"
          className="absolute top-1/2 left-1/2 w-[140vw] h-[140vh] -translate-x-1/2 -translate-y-1/2 opacity-[0.38] mix-blend-screen saturate-125 pointer-events-none border-0"
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 50% 45%, rgba(4,6,14,0.12) 0%, rgba(4,6,14,0.58) 68%, rgba(2,4,10,0.84) 100%)',
          }}
        />
      </div>
    );
  }

  // Spotify / Local: Canvas cinematográfico vivo derivado de la portada
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[12] pointer-events-none overflow-hidden select-none"
    >
      <img
        key={coverUrl}
        src={coverUrl || ''}
        alt=""
        decoding="async"
        className="aura-canvas-drift absolute inset-0 w-full h-full object-cover opacity-[0.26] mix-blend-screen blur-[18px] saturate-150"
        style={{
          animationPlayState: isPlaying ? 'running' : 'paused',
        }}
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(4,6,14,0.16) 0%, rgba(4,6,14,0.56) 72%, rgba(2,4,10,0.82) 100%)',
        }}
      />
    </div>
  );
});

CanvasBackdropLayer.displayName = 'CanvasBackdropLayer';
CanvasBackdropInner.displayName = 'CanvasBackdropInner';

export default CanvasBackdropLayer;
