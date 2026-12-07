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

  // IMPORTANTE: Nunca montar un segundo iframe de YouTube simultáneo con GlobalYouTubePlayer
  // (YouTube/Chromium pausan y estrangulan el reproductor principal cada ~3 s por concurrencia).
  // Usamos siempre un Canvas cinematográfico ligero (Ken Burns GPU) derivado de la portada o
  // miniatura HD del video: cero doble decodificación, cero lag y audio 100 % continuo.
  const canvasImage =
    coverUrl || (youtubeId ? `https://i.ytimg.com/vi/${encodeURIComponent(youtubeId)}/hqdefault.jpg` : '');

  if (!canvasImage) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[12] pointer-events-none overflow-hidden select-none"
    >
      <img
        key={canvasImage}
        src={canvasImage}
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
