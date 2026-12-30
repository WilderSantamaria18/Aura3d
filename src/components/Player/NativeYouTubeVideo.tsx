import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { AudioEngine } from '../../services/audioEngine';
import { positionClock } from '../../services/playbackClock';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';
import { getFallbackCoverUrl } from '../../utils/coverUrlUpgrade';
import {
  streamingPrefsService,
  type StreamingQualityMode,
} from '../../services/streamingPrefsService';

interface NativeYouTubeVideoProps {
  videoId: string;
  className?: string;
  borderRadius?: string;
  cropScaleX?: number;
  showFullscreenButton?: boolean;
  isExiting?: boolean;
}

export interface VideoStreamHealthResult {
  ok: boolean;
  reachable: boolean;
  status: number;
}

/**
 * Sondea el stream de vídeo InnerTube con `Range: bytes=0-1` antes de montarlo en `<video>`
 * para evitar errores de media pipeline cuando el backend `:4000` está caído o YouTube responde 403.
 */
export async function probeVideoStreamHealth(
  url: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<VideoStreamHealthResult> {
  const localCtrl = new AbortController();
  const onAbort = () => localCtrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 3500);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-1' },
      signal: localCtrl.signal,
    });
    const contentType = res.headers?.get?.('content-type') || '';
    try {
      void res.body?.cancel?.();
    } catch {
      /* ignorar */
    }
    const isVideoStatus = res.status === 200 || res.status === 206;
    const isVideoType = !contentType || /^video\//i.test(contentType);
    return {
      ok: isVideoStatus && isVideoType,
      reachable: true,
      status: res.status,
    };
  } catch {
    return { ok: false, reachable: false, status: 0 };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Detecta si el navegador/Electron actual puede decodificar H.264 (avc1) de fábrica.
 * Electron estándar en Windows/Linux no incluye H.264 propietario, por lo que WebM/VP9 es prioritario.
 */
export function canBrowserPlayH264(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const v = document.createElement('video');
    return v.canPlayType('video/mp4; codecs="avc1.42E01E"') !== '';
  } catch {
    return false;
  }
}

/**
 * URL limpia del reproductor embebido de respaldo (sin controles, silencioso para mantener AudioEngine).
 */
export function buildYouTubeFallbackEmbedUrl(videoId: string, startSec = 0): string {
  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '0',
    disablekb: '1',
    fs: '0',
    iv_load_policy: '3',
    rel: '0',
    playsinline: '1',
  });
  if (
    typeof window !== 'undefined' &&
    window.location?.origin &&
    window.location.origin !== 'null'
  ) {
    params.set('origin', window.location.origin);
  }
  if (Number.isFinite(startSec) && startSec > 1) {
    params.set('start', String(Math.floor(startSec)));
  }
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
}

/**
 * Reproductor de vídeo nativo `<video>` sincronizado con AudioEngine (estilo Square).
 * Reproduce vídeos de YouTube vía `/api/youtube/video-stream` (InnerTube directo) solo cuando
 * responde 200/206; ante 403, error de media pipeline o backend `:4000` caído, hace fallback
 * automático instantáneo al `iframe` embebido limpio (o portada HD + gradiente).
 */
export const NativeYouTubeVideo: React.FC<NativeYouTubeVideoProps> = ({
  videoId,
  className = 'w-full aspect-video rounded-2xl bg-black overflow-hidden',
  borderRadius = '12px',
  cropScaleX = 1,
  showFullscreenButton = true,
  isExiting = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const audioSpeed = usePlayerStore((s) => s.audioSpeed || 1);
  const coverUrl = usePlayerStore((s) => s.currentTrack?.coverUrl);
  const trackTitle = usePlayerStore((s) => s.currentTrack?.title || '');
  const [qualityMode, setQualityMode] = useState<StreamingQualityMode>(
    () => streamingPrefsService.get().qualityMode
  );
  const [fallbackStep, setFallbackStep] = useState<0 | 1 | 2>(0); // 0=WebM VP9, 1=WebM?refresh=1 (o MP4 si H.264), 2=muxed si H.264
  const [refreshRequested, setRefreshRequested] = useState(false);
  const [useIframeFallback, setUseIframeFallback] = useState(false);
  const [iframeStartSec, setIframeStartSec] = useState(0);
  const [failed, setFailed] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeSrc, setActiveSrc] = useState<string>('');
  const [resolvedCover, setResolvedCover] = useState<string>(coverUrl || '');
  const [coverBroken, setCoverBroken] = useState(false);

  useEffect(() => {
    setResolvedCover(coverUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);
    setCoverBroken(false);
  }, [coverUrl, videoId]);

  useEffect(() => {
    return streamingPrefsService.subscribe(() => {
      setQualityMode(streamingPrefsService.get().qualityMode);
    });
  }, []);

  useEffect(() => {
    setFallbackStep(0);
    setRefreshRequested(false);
    setUseIframeFallback(false);
    setIframeStartSec(0);
    setFailed(false);
    setIsReady(false);
  }, [videoId]);

  // Al iniciar la salida del visualizador: pausar suavemente SIN desmontar `src` en medio
  // de un frame GPU (el stream se libera en el cleanup tras completar `onExitComplete`).
  useEffect(() => {
    if (!isExiting) return;
    useAestheticStore.getState().setYouTubeVideoVisible(false);
    const v = videoRef.current;
    const engine = AudioEngine.getInstance();
    const audioTime = engine.getCurrentTime();
    if (v) {
      const videoTime = v.currentTime;
      if (
        Number.isFinite(videoTime) &&
        videoTime > 0 &&
        (!Number.isFinite(audioTime) || audioTime < 0.25)
      ) {
        positionClock.syncSeconds(videoTime, usePlayerStore.getState().isPlaying);
      }
      try {
        v.pause();
      } catch {
        /* ignorar */
      }
    }
  }, [isExiting]);

  // En ventana pequeña usamos 720p VP9 ágil (carga 2× más rápido); en pantalla completa sube a 1080p si está en 'high'
  const qParam =
    qualityMode === 'saver'
      ? 'saver'
      : qualityMode === 'high' && isFullscreen
        ? 'high'
        : 'medium';
  const baseUrl = resolveBackendBaseUrl();
  const h264Supported = canBrowserPlayH264();
  const codecSuffix =
    fallbackStep === 0
      ? '&codec=webm'
      : fallbackStep === 1
        ? h264Supported
          ? '&codec=mp4&refresh=1'
          : '&codec=webm&refresh=1'
        : '&mode=muxed&refresh=1';
  const refreshSuffix = refreshRequested && !codecSuffix.includes('refresh=1') ? '&refresh=1' : '';
  const targetSrc = `${baseUrl}/api/youtube/video-stream?v=${encodeURIComponent(videoId)}&q=${qParam}${codecSuffix}${refreshSuffix}`;

  const activateIframeFallback = () => {
    const t = AudioEngine.getInstance().getCurrentTime();
    setIframeStartSec(Number.isFinite(t) && t > 1 ? Math.floor(t) : 0);
    setUseIframeFallback(true);
    setFailed(true);
    setIsReady(true);
  };

  // Dwell de 220 ms + sonda Range 200/206 antes de asignar `<video src="...">`
  useEffect(() => {
    if (useIframeFallback || isExiting) return;
    setIsReady(false);
    setActiveSrc('');
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      void probeVideoStreamHealth(targetSrc, ctrl.signal).then((health) => {
        if (ctrl.signal.aborted) return;
        if (health.ok) {
          setActiveSrc(targetSrc);
          return;
        }
        // Backend `:4000` caído o YouTube 403 -> fallback instantáneo a iframe embebido limpio
        if (!health.reachable || health.status === 403) {
          activateIframeFallback();
          return;
        }
        if (fallbackStep === 0) {
          setFallbackStep(1);
        } else {
          activateIframeFallback();
        }
      });
    }, 220);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [targetSrc, fallbackStep, useIframeFallback, isExiting]);

  // Liberación definitiva del `<video>` únicamente al desmontar (tras finalizar animación de salida)
  useEffect(() => {
    return () => {
      const v = videoRef.current;
      if (v) {
        try {
          v.pause();
          v.removeAttribute('src');
          v.load();
        } catch {
          /* ignorar */
        }
      }
    };
  }, []);

  // Avisar al sistema estético que hay vídeo activo (activa GPU isolation y pausa Ambilight)
  useEffect(() => {
    if (isExiting) {
      useAestheticStore.getState().setYouTubeVideoVisible(false);
      return;
    }
    useAestheticStore.getState().setYouTubeVideoVisible(true);
    return () => {
      useAestheticStore.getState().setYouTubeVideoVisible(false);
    };
  }, [videoId, isExiting]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === containerRef.current));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const src = activeSrc;
  const lastHardSeekRef = useRef(0);

  // Sincronizar play/pause y velocidad inicial con AudioEngine
  useEffect(() => {
    const v = videoRef.current;
    if (!v || failed || useIframeFallback || isExiting) return;
    v.playbackRate = Math.max(0.5, Math.min(2, audioSpeed || 1));
    if (isPlaying) {
      const target = AudioEngine.getInstance().getCurrentTime();
      if (Number.isFinite(target) && target > 0 && Math.abs(v.currentTime - target) > 1.4 && !v.seeking) {
        try {
          lastHardSeekRef.current = performance.now();
          v.currentTime = target;
        } catch {
          /* aún cargando metadatos */
        }
      }
      void v.play().catch(() => undefined);
    } else {
      v.pause();
    }
  }, [isPlaying, audioSpeed, failed, useIframeFallback, isExiting, src]);

  // Sincronización suave sin vaciar el decodificador hardware
  useEffect(() => {
    if (!isPlaying || failed || useIframeFallback || isExiting) return;
    const id = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.readyState < 2 || v.seeking || document.hidden) return;
      const audioTime = AudioEngine.getInstance().getCurrentTime();
      if (!Number.isFinite(audioTime) || audioTime < 0) return;

      const baseSpeed = Math.max(0.5, Math.min(2, usePlayerStore.getState().audioSpeed || 1));
      const drift = audioTime - v.currentTime;
      const absDrift = Math.abs(drift);

      if (absDrift > 1.6) {
        const now = performance.now();
        if (now - lastHardSeekRef.current > 1500) {
          lastHardSeekRef.current = now;
          try {
            v.currentTime = audioTime;
            v.playbackRate = baseSpeed;
          } catch {
            /* ignorar */
          }
        }
      } else if (absDrift > 0.45) {
        v.playbackRate = Math.max(0.5, Math.min(2, baseSpeed * (drift > 0 ? 1.08 : 0.92)));
      } else if (absDrift > 0.1) {
        v.playbackRate = Math.max(0.5, Math.min(2, baseSpeed * (drift > 0 ? 1.04 : 0.96)));
      } else if (Math.abs(v.playbackRate - baseSpeed) > 0.005) {
        v.playbackRate = baseSpeed;
      }

      if (v.paused && usePlayerStore.getState().isPlaying) {
        void v.play().catch(() => undefined);
      }
    }, 400);
    return () => window.clearInterval(id);
  }, [isPlaying, failed, useIframeFallback, isExiting, videoId]);

  const handleToggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen?.().catch(() => undefined);
    } else {
      void el.requestFullscreen?.().catch(() => undefined);
    }
  };

  const handleCoverError = () => {
    const next = getFallbackCoverUrl(resolvedCover, videoId);
    if (next && next !== resolvedCover) {
      setResolvedCover(next);
    } else {
      setCoverBroken(true);
    }
  };

  const scaleX = !isFullscreen && cropScaleX > 1.01 ? cropScaleX : 1;

  return (
    <div
      ref={containerRef}
      className={`relative group bg-gradient-to-br from-zinc-900 via-neutral-950 to-black ${className}`}
      style={{ borderRadius: isFullscreen ? '0px' : borderRadius }}
      aria-label="Reproductor de vídeo HD directo"
    >
      {/* Respaldo visual de portada HD: evita JAMÁS mostrar una caja negra o imagen rota */}
      {resolvedCover && !coverBroken && (
        <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
          <img
            src={resolvedCover}
            alt={trackTitle}
            referrerPolicy="no-referrer"
            onError={handleCoverError}
            className={`w-full h-full object-cover transition-opacity duration-[150ms] ease-out ${
              isExiting
                ? 'opacity-0'
                : isReady && !useIframeFallback
                  ? 'opacity-0'
                  : 'opacity-90'
            }`}
          />
        </div>
      )}

      {useIframeFallback ? (
        <iframe
          key={`yt-embed-${videoId}`}
          src={buildYouTubeFallbackEmbedUrl(videoId, iframeStartSec)}
          title={trackTitle || 'Video de YouTube'}
          allow="autoplay; encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          className={`absolute inset-0 w-full h-full border-0 pointer-events-none transition-opacity duration-[150ms] ease-out ${
            isExiting ? 'opacity-0' : 'opacity-100'
          }`}
        />
      ) : (
        src &&
        !failed && (
          <video
            key={`${videoId}_${fallbackStep}_${qParam}`}
            ref={videoRef}
            src={src}
            muted
            controls={false}
            playsInline
            preload="auto"
            onCanPlay={() => setIsReady(true)}
            onLoadedMetadata={() => {
              const v = videoRef.current;
              if (!v) return;
              const t = AudioEngine.getInstance().getCurrentTime();
              if (Number.isFinite(t) && t > 0.2) {
                try {
                  v.currentTime = t;
                } catch {
                  /* ignorar */
                }
              }
              if (usePlayerStore.getState().isPlaying && !isExiting) {
                void v.play().catch(() => undefined);
              }
            }}
            onError={() => {
              if (!refreshRequested) {
                setRefreshRequested(true);
                setFallbackStep(1);
              } else if (fallbackStep === 1 && h264Supported) {
                setFallbackStep(2);
              } else {
                activateIframeFallback();
              }
            }}
            className={`w-full h-full object-cover block select-none pointer-events-none transition-opacity duration-[150ms] ease-out ${
              isExiting ? 'opacity-0' : isReady ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              transform: scaleX > 1 ? `translateZ(0) scale(${scaleX.toFixed(3)})` : 'translateZ(0)',
            }}
          />
        )
      )}

      {!isReady && !failed && !useIframeFallback && !isExiting && (
        <div
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center bg-black/35 pointer-events-none"
        >
          <span className="w-6 h-6 rounded-full border-2 border-white/25 border-t-white/90 animate-spin" />
        </div>
      )}

      {showFullscreenButton && !isExiting && (
        <button
          type="button"
          onClick={handleToggleFullscreen}
          aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Agrandar video a pantalla completa'}
          className="absolute top-3 right-3 z-30 w-9 h-9 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      )}
    </div>
  );
};

export default NativeYouTubeVideo;
