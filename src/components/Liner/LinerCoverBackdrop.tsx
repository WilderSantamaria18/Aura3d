import React, { useSyncExternalStore } from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { linerAccentService, isLinerLightTheme } from '../../services/linerAccentService';
import { upgradeCoverUrl } from '../../utils/coverUrlUpgrade';

interface LinerCoverBackdropProps {
  /** 'stage' para el visualizador principal (más presencia) o 'surface' para Inicio/Biblioteca/Buscador (sutil) */
  variant?: 'stage' | 'surface';
}

/**
 * LinerCoverBackdrop — Refleja la portada de la canción actual como fondo difuminado atmosférico
 * (100 % capa GPU estática sin WebGL ni rAF, respetando legibilidad sobre `#0a0a0a`).
 */
export const LinerCoverBackdrop: React.FC<LinerCoverBackdropProps> = React.memo(
  ({ variant = 'surface' }) => {
    const currentTrack = usePlayerStore((s) => s.currentTrack);
    const prefs = useSyncExternalStore(
      (cb) => linerAccentService.subscribe(cb),
      () => linerAccentService.get(),
      () => linerAccentService.get()
    );

    if (!prefs.blurredCoverBackdrop) return null;

    const coverUrl =
      upgradeCoverUrl(currentTrack?.coverUrl, 512) ||
      currentTrack?.coverUrl ||
      (currentTrack?.youtubeId
        ? `https://i.ytimg.com/vi/${currentTrack.youtubeId}/hqdefault.jpg`
        : '');

    const intensityScale =
      prefs.blurBackdropIntensity === 'vivid'
        ? 1.35
        : prefs.blurBackdropIntensity === 'subtle'
          ? 0.65
          : 1;

    const lightMode = isLinerLightTheme(prefs);
    const baseOpacity = variant === 'stage' ? (lightMode ? 0.22 : 0.34) : lightMode ? 0.14 : 0.18;
    const imgOpacity = Math.min(0.55, baseOpacity * intensityScale);

    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      >
        {coverUrl && (
          <img
            key={coverUrl}
            src={coverUrl}
            alt=""
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover scale-125 blur-[76px] saturate-150 transition-opacity duration-700"
            style={{ opacity: imgOpacity }}
          />
        )}
        <div
          className="absolute inset-0 transition-opacity duration-700"
          style={{
            background: lightMode
              ? variant === 'stage'
                ? 'radial-gradient(circle at 26% 42%, color-mix(in srgb, var(--chameleon-primary, #16a34a) 15%, transparent) 0%, transparent 58%), radial-gradient(ellipse at 30% 45%, rgba(244,245,247,0.52) 0%, rgba(244,245,247,0.90) 78%, #f4f5f7 100%)'
                : 'radial-gradient(ellipse at 25% 18%, color-mix(in srgb, var(--chameleon-primary, #16a34a) 11%, transparent) 0%, transparent 55%), linear-gradient(180deg, rgba(244,245,247,0.72) 0%, rgba(244,245,247,0.93) 55%, #f4f5f7 100%)'
              : variant === 'stage'
                ? 'radial-gradient(circle at 26% 42%, color-mix(in srgb, var(--chameleon-primary, #dcf4ca) 22%, transparent) 0%, transparent 58%), radial-gradient(circle at 78% 58%, color-mix(in srgb, var(--chameleon-accent, #7dd3fc) 14%, transparent) 0%, transparent 54%), radial-gradient(ellipse at 30% 45%, rgba(10,10,10,0.22) 0%, rgba(10,10,10,0.82) 78%, #0a0a0a 100%)'
                : 'radial-gradient(ellipse at 25% 18%, color-mix(in srgb, var(--chameleon-primary, #dcf4ca) 14%, transparent) 0%, transparent 55%), linear-gradient(180deg, rgba(10,10,10,0.58) 0%, rgba(10,10,10,0.88) 55%, #0a0a0a 100%)',
          }}
        />
      </div>
    );
  }
);

LinerCoverBackdrop.displayName = 'LinerCoverBackdrop';
export default LinerCoverBackdrop;
