import React, { useEffect } from 'react';
import { GlobalYouTubePlayer } from './GlobalYouTubePlayer';

export interface SharedInlineYouTubeVideoProps {
  active: boolean;
  trackId?: string;
  isIframePlayback?: boolean;
  zIndex: number;
  borderRadius?: string;
  isExiting?: boolean;
  maskImage?: string;
  maskComposite?: string;
  className?: string;
}

/**
 * Visualizador de vídeo de YouTube compartido 1:1 entre Liner y Mochy.
 * Encapsula el portal unificado `GlobalYouTubePlayer` (WebM VP9/Opus nativo o IFrame oficial
 * con controles ocultos), animación de entrada `.liner-video-enter`, escudo transparente
 * contra interacciones/hovers nativos y resincronización del slot en 60ms/380ms.
 */
export const SharedInlineYouTubeVideo: React.FC<SharedInlineYouTubeVideoProps> = React.memo(
  ({
    active,
    trackId,
    isIframePlayback,
    zIndex,
    borderRadius = '16px',
    isExiting = false,
    maskImage,
    maskComposite,
    className = '',
  }) => {
    useEffect(() => {
      if (!active) return;
      const sync = () => {
        window.dispatchEvent(new Event('aura:sync-yt-slot'));
        window.dispatchEvent(new Event('resize'));
      };
      const t1 = window.setTimeout(sync, 60);
      const t2 = window.setTimeout(sync, 380);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
      };
    }, [active, trackId, isIframePlayback, zIndex]);

    if (!active) return null;

    return (
      <div
        className={`liner-video-enter absolute inset-0 overflow-hidden bg-black transition-opacity duration-[150ms] ease-out ${
          isExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
        } ${className}`}
      >
        <GlobalYouTubePlayer
          interactive={false}
          showFullscreenButton={false}
          showVideoInPlayer={active && !isExiting}
          isExiting={isExiting}
          borderRadius={borderRadius}
          zIndex={zIndex}
          maskImage={maskImage}
          maskComposite={maskComposite}
          className="w-full h-full"
        />
        {/* Escudo transparente que bloquea cualquier hover o botón nativo de YouTube */}
        <div
          aria-hidden="true"
          className={`absolute inset-0 z-20 cursor-default ${
            isExiting ? 'pointer-events-none' : 'pointer-events-auto'
          }`}
        />
      </div>
    );
  }
);

SharedInlineYouTubeVideo.displayName = 'SharedInlineYouTubeVideo';
export default SharedInlineYouTubeVideo;
