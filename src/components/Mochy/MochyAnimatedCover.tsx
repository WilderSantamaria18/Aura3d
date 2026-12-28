import React, { useEffect, useRef, useState } from 'react';
import { Music } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { fetchAnimatedCover } from '../../services/animatedCoverService';
import {
  getFallbackCoverUrl,
  isLetterboxedYouTubeCover,
  isYouTubePlaceholderDimensions,
} from '../../utils/coverUrlUpgrade';

interface MochyAnimatedCoverProps {
  stillUrl: string;
  title?: string;
  artist?: string;
  album?: string;
  youtubeId?: string;
  enabled?: boolean;
  paused?: boolean;
  tier?: 'high' | 'medium' | 'eco';
  alt?: string;
  className?: string;
  imgClassName?: string;
  showFallbackIcon?: boolean;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * MochyAnimatedCover — Réplica de `native/src/canvas.rs` con encuadre perfecto de portadas YouTube:
 *  - Cascada automática `maxresdefault → sddefault → hqdefault → mqdefault` (incluyendo detección
 *    del placeholder gris `120×90` de YouTube).
 *  - Recorta automáticamente las franjas negras 4:3 de `hqdefault`/`sddefault` (`scale-[1.35]`)
 *    para que la carátula llene el cuadrado o columna Edge-to-Edge sin barras negras.
 *  - Crossfade suave de `450ms` con portada animada Apple Music / Boidu (`<video loop muted playsInline>`).
 */
export const MochyAnimatedCover: React.FC<MochyAnimatedCoverProps> = React.memo(
  ({
    stillUrl,
    title,
    artist,
    album,
    youtubeId,
    enabled = true,
    paused = false,
    tier = 'high',
    alt = '',
    className = 'w-full h-full',
    imgClassName = 'w-full h-full object-cover object-center',
    showFallbackIcon = true,
  }) => {
    const [fallbackState, setFallbackState] = useState<{
      baseUrl: string;
      resolvedUrl: string | null;
      exhausted: boolean;
    }>({ baseUrl: '', resolvedUrl: null, exhausted: false });

    const [canvasState, setCanvasState] = useState<{
      key: string;
      url: string | null;
      ready: boolean;
      failed: boolean;
    }>({ key: '', url: null, ready: false, failed: false });

    const videoRef = useRef<HTMLVideoElement | null>(null);
    const { dataSaver, animationsEnabled } = useMochyStore(
      useShallow((s) => ({
        dataSaver: s.dataSaver,
        animationsEnabled: s.animationsEnabled,
      }))
    );

    const canAnimate =
      enabled && !dataSaver && animationsEnabled && tier !== 'eco' && !prefersReducedMotion();
    const trackKey = `${title || ''}::${artist || ''}::${album || ''}`;

    const activeSrc =
      fallbackState.baseUrl === stillUrl
        ? fallbackState.exhausted
          ? ''
          : fallbackState.resolvedUrl || stillUrl
        : stillUrl;

    const [wideYtCrop, setWideYtCrop] = useState<{ src: string; wide: boolean }>({
      src: '',
      wide: false,
    });
    const isWideYouTubeStill = wideYtCrop.src === activeSrc && wideYtCrop.wide;
    const needsLetterboxCrop = isLetterboxedYouTubeCover(activeSrc);
    const isCurrentCanvas = canvasState.key === trackKey;
    const videoUrl = isCurrentCanvas ? canvasState.url : null;
    const videoReady = isCurrentCanvas ? canvasState.ready : false;
    const videoFailed = isCurrentCanvas ? canvasState.failed : false;

    const advanceStillFallback = () => {
      const next = getFallbackCoverUrl(activeSrc, youtubeId);
      if (next && next !== activeSrc) {
        setFallbackState({ baseUrl: stillUrl, resolvedUrl: next, exhausted: false });
      } else {
        setFallbackState({ baseUrl: stillUrl, resolvedUrl: null, exhausted: true });
      }
    };

    useEffect(() => {
      if (!canAnimate || (!title && !album)) return;

      const ctrl = new AbortController();
      void fetchAnimatedCover({ title, artist, album }, ctrl.signal).then((res) => {
        if (ctrl.signal.aborted) return;
        setCanvasState({
          key: trackKey,
          url: res.videoUrl || null,
          ready: false,
          failed: false,
        });
      });

      return () => {
        ctrl.abort();
      };
    }, [canAnimate, trackKey, title, artist, album]);

    useEffect(() => {
      const el = videoRef.current;
      if (!el || !videoUrl || videoFailed) return;

      const syncPlayback = () => {
        const shouldPause = paused || document.hidden;
        if (shouldPause) {
          if (!el.paused) el.pause();
        } else if (el.paused) {
          el.play().catch(() => {
            /* autoplay bloqueado */
          });
        }
      };

      syncPlayback();
      document.addEventListener('visibilitychange', syncPlayback);
      return () => {
        document.removeEventListener('visibilitychange', syncPlayback);
      };
    }, [paused, videoUrl, videoFailed]);

    return (
      <div className={`relative overflow-hidden ${className}`}>
        {activeSrc ? (
          <img
            src={activeSrc}
            alt={alt}
            referrerPolicy="no-referrer"
            decoding="async"
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (
                activeSrc.includes('/maxresdefault.jpg') &&
                isYouTubePlaceholderDimensions(img.naturalWidth, img.naturalHeight)
              ) {
                advanceStillFallback();
                return;
              }
              // Detectar miniaturas 16:9 de YouTube (1280×720) con portada cuadrada centrada
              if (
                img.naturalHeight > 0 &&
                img.naturalWidth / img.naturalHeight >= 1.55 &&
                /(?:ytimg\.com|googleusercontent\.com)/i.test(activeSrc)
              ) {
                setWideYtCrop({ src: activeSrc, wide: true });
              }
            }}
            onError={advanceStillFallback}
            className={`${imgClassName} ${
              needsLetterboxCrop ? 'scale-[1.36]' : isWideYouTubeStill ? 'scale-[1.08]' : ''
            }`}
          />
        ) : showFallbackIcon ? (
          <div className="w-full h-full flex items-center justify-center bg-[#141417]">
            <Music className="w-[48px] h-[48px] text-white/35" aria-hidden="true" />
          </div>
        ) : null}

        {canAnimate && videoUrl && !videoFailed && (
          <video
            ref={videoRef}
            src={videoUrl}
            autoPlay={!paused}
            loop
            muted
            playsInline
            disablePictureInPicture
            disableRemotePlayback
            preload="auto"
            crossOrigin="anonymous"
            aria-hidden="true"
            onCanPlay={() =>
              setCanvasState((prev) => (prev.key === trackKey ? { ...prev, ready: true } : prev))
            }
            onPlaying={() =>
              setCanvasState((prev) => (prev.key === trackKey ? { ...prev, ready: true } : prev))
            }
            onError={() =>
              setCanvasState((prev) =>
                prev.key === trackKey ? { ...prev, ready: false, failed: true } : prev
              )
            }
            className={`absolute inset-0 w-full h-full object-cover pointer-events-none transition-opacity duration-[450ms] ease-out ${
              videoReady ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}
      </div>
    );
  }
);

MochyAnimatedCover.displayName = 'MochyAnimatedCover';
export default MochyAnimatedCover;
