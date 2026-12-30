import React, { useEffect, useRef, useState } from 'react';
import { Music } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import {
  fetchAnimatedCover,
  type CanvasPlatform,
  type CanvasSourcePreference,
} from '../../services/animatedCoverService';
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
  spotifyId?: string;
  platform?: CanvasPlatform;
  forcedCanvasSource?: CanvasSourcePreference;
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
    spotifyId,
    platform,
    forcedCanvasSource,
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
    const [loadedSrc, setLoadedSrc] = useState('');
    const [prevLoadedSrc, setPrevLoadedSrc] = useState('');

    const [canvasState, setCanvasState] = useState<{
      key: string;
      url: string | null;
      ready: boolean;
      failed: boolean;
    }>({ key: '', url: null, ready: false, failed: false });

    const videoRef = useRef<HTMLVideoElement | null>(null);
    const { dataSaver, animationsEnabled, canvasSource } = useMochyStore(
      useShallow((s) => ({
        dataSaver: s.dataSaver,
        animationsEnabled: s.animationsEnabled,
        canvasSource: s.canvasSource,
      }))
    );
    const activeMusicPlatform = usePlayerStore((s) => s.activeMusicPlatform);
    const effectivePlatform: CanvasPlatform =
      platform || (activeMusicPlatform === 'spotify' ? 'spotify' : 'youtube');
    // En Liner (forcedCanvasSource) o entorno Spotify se respeta la fuente forzada estricta.
    const effectiveCanvasSource: CanvasSourcePreference =
      forcedCanvasSource || (effectivePlatform === 'spotify' ? 'apple-music' : canvasSource);

    const canAnimate =
      enabled &&
      (forcedCanvasSource ? true : !dataSaver && animationsEnabled) &&
      tier !== 'eco' &&
      !prefersReducedMotion();
    const trackKey = `${effectivePlatform}::${effectiveCanvasSource}::${spotifyId || youtubeId || ''}::${title || ''}::${artist || ''}::${album || ''}`;

    const activeSrc =
      fallbackState.baseUrl === stillUrl
        ? fallbackState.exhausted
          ? ''
          : fallbackState.resolvedUrl || stillUrl
        : stillUrl;

    const needsLetterboxCrop = isLetterboxedYouTubeCover(activeSrc);
    const isImageReady = Boolean(activeSrc && loadedSrc === activeSrc);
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
      if (!canAnimate || (!title && !album && !spotifyId && !youtubeId)) {
        setCanvasState({ key: trackKey, url: null, ready: false, failed: false });
        return;
      }

      setCanvasState((prev) =>
        prev.key === trackKey ? prev : { key: trackKey, url: null, ready: false, failed: false }
      );

      const ctrl = new AbortController();
      void fetchAnimatedCover(
        {
          title,
          artist,
          album,
          platform: effectivePlatform,
          preferredSource: effectiveCanvasSource,
          spotifyId,
          youtubeId,
        },
        ctrl.signal
      ).then((res) => {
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
    }, [
      canAnimate,
      trackKey,
      title,
      artist,
      album,
      effectivePlatform,
      effectiveCanvasSource,
      spotifyId,
      youtubeId,
    ]);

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
        {prevLoadedSrc && prevLoadedSrc !== activeSrc && !isImageReady && (
          <img
            src={prevLoadedSrc}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            decoding="async"
            draggable={false}
            onError={() => setPrevLoadedSrc('')}
            className={`absolute inset-0 ${imgClassName} ${
              isLetterboxedYouTubeCover(prevLoadedSrc) ? 'scale-[1.33]' : ''
            }`}
          />
        )}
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
              setPrevLoadedSrc(activeSrc);
              setLoadedSrc(activeSrc);
            }}
            onError={advanceStillFallback}
            className={`${imgClassName} transition-opacity duration-300 ease-out ${
              isImageReady || !prevLoadedSrc ? 'opacity-100' : 'opacity-0'
            } ${needsLetterboxCrop ? 'scale-[1.33]' : ''}`}
          />
        ) : showFallbackIcon ? (
          <div className="w-full h-full flex items-center justify-center bg-[#141417]">
            <Music className="w-[48px] h-[48px] text-white/35" aria-hidden="true" />
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="w-full h-full bg-gradient-to-br from-zinc-900 via-neutral-950 to-black"
          />
        )}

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
            aria-hidden="true"
            onCanPlay={(e) => {
              setCanvasState((prev) => (prev.key === trackKey ? { ...prev, ready: true } : prev));
              if (!paused && !document.hidden && e.currentTarget.paused) {
                e.currentTarget.play().catch(() => {
                  /* autoplay bloqueado */
                });
              }
            }}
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
