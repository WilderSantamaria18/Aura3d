import React, { useEffect, useState } from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { glassAppearanceService } from '../../services/glassAppearanceService';

/**
 * CanvasBackdropLayer — Loop ambiental de video de fondo (estilo Spotify Canvas).
 * Solo se monta cuando el usuario activa "Fondo Canvas (Video)" en Cristal y hay
 * una pista con video de YouTube (y no está abierto el modal Cinema).
 */
export const CanvasBackdropLayer: React.FC = () => {
  const [enabled, setEnabled] = useState(() => glassAppearanceService.get().canvasBackdrop);
  const youtubeId = usePlayerStore((s) => s.currentTrack?.youtubeId ?? null);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isVideoTheaterOpen = usePlayerStore((s) => s.isVideoTheaterOpen);

  useEffect(() => {
    return glassAppearanceService.subscribe(() => {
      setEnabled(glassAppearanceService.get().canvasBackdrop);
    });
  }, []);

  if (!enabled || !youtubeId || isVideoTheaterOpen) return null;

  const src = `https://www.youtube.com/embed/${encodeURIComponent(youtubeId)}?autoplay=${isPlaying ? 1 : 0}&mute=1&controls=0&loop=1&playlist=${encodeURIComponent(youtubeId)}&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3`;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[1] pointer-events-none overflow-hidden select-none"
    >
      <iframe
        key={`${youtubeId}_${isPlaying ? 'play' : 'pause'}`}
        src={src}
        title="Canvas ambiental"
        allow="autoplay; encrypted-media"
        className="absolute top-1/2 left-1/2 w-[135vw] h-[135vh] -translate-x-1/2 -translate-y-1/2 opacity-30 blur-[2px] saturate-125 pointer-events-none border-0"
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(4,6,14,0.22) 0%, rgba(4,6,14,0.72) 70%, rgba(2,4,10,0.92) 100%)',
        }}
      />
    </div>
  );
};

export default CanvasBackdropLayer;
