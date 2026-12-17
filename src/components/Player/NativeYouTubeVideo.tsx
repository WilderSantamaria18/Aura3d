import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { AudioEngine } from '../../services/audioEngine';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';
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
}

/**
 * Reproductor de vídeo nativo `<video>` sincronizado con AudioEngine (estilo Square).
 * Reproduce vídeos de YouTube vía `/api/youtube/video-stream` (InnerTube directo) sin IFrame,
 * eliminando los errores 101/150 ("reproducción incrustada no permitida") y los anuncios.
 */
export const NativeYouTubeVideo: React.FC<NativeYouTubeVideoProps> = ({
  videoId,
  className = 'w-full aspect-video rounded-2xl bg-black overflow-hidden',
  borderRadius = '12px',
  cropScaleX = 1,
  showFullscreenButton = true,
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
  const [fallbackStep, setFallbackStep] = useState<0 | 1 | 2>(0); // 0=VP9 WebM, 1=H.264 MP4, 2=muxed
  const [failed, setFailed] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeSrc, setActiveSrc] = useState<string>('');

  useEffect(() => {
    return streamingPrefsService.subscribe(() => {
      setQualityMode(streamingPrefsService.get().qualityMode);
    });
  }, []);

  useEffect(() => {
    setFallbackStep(0);
    setFailed(false);
    setIsReady(false);
  }, [videoId]);

  // En ventana pequeña usamos 720p VP9 ágil (carga 2× más rápido); en pantalla completa sube a 1080p si está en 'high'
  const qParam =
    qualityMode === 'saver'
      ? 'saver'
      : qualityMode === 'high' && isFullscreen
        ? 'high'
        : 'medium';
  const baseUrl = resolveBackendBaseUrl();
  const codecSuffix = fallbackStep === 1 ? '&codec=mp4' : fallbackStep === 2 ? '&mode=muxed' : '';
  const targetSrc = `${baseUrl}/api/youtube/video-stream?v=${encodeURIComponent(videoId)}&q=${qParam}${codecSuffix}`;

  // Dwell de 220 ms al cambiar de canción: evita saturar las 6 conexiones HTTP de localhost al saltar
  // rápido entre pistas, y libera explícitamente el socket del vídeo anterior en cleanup.
  useEffect(() => {
    setIsReady(false);
    setActiveSrc('');
    const timer = window.setTimeout(() => {
      setActiveSrc(targetSrc);
    }, 220);
    return () => {
      window.clearTimeout(timer);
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
  }, [targetSrc]);

  // Avisar al sistema estético que hay vídeo activo (activa GPU isolation y pausa Ambilight)
  useEffect(() => {
    if (failed) return;
    useAestheticStore.getState().setYouTubeVideoVisible(true);
    return () => {
      useAestheticStore.getState().setYouTubeVideoVisible(false);
    };
  }, [failed, videoId]);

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
    if (!v || failed) return;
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
  }, [isPlaying, audioSpeed, failed, src]);

  // Sincronización suave sin vaciar el decodificador hardware:
  // - Deriva < 1.6 s → ajuste fino de playbackRate (±4.5 % / ±8 %) manteniendo 60 fps fluidos.
  // - Deriva > 1.6 s (scrub/salto manual) → hard-seek acotado (máx. 1 cada 1.5 s).
  useEffect(() => {
    if (!isPlaying || failed) return;
    const id = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.readyState < 2 || v.seeking || document.hidden) return;
      const audioTime = AudioEngine.getInstance().getCurrentTime();
      if (!Number.isFinite(audioTime) || audioTime < 0) return;

      const baseSpeed = Math.max(0.5, Math.min(2, usePlayerStore.getState().audioSpeed || 1));
      const drift = audioTime - v.currentTime; // > 0 significa que el vídeo va atrasado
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
  }, [isPlaying, failed, videoId]);

  const handleToggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen?.().catch(() => undefined);
    } else {
      void el.requestFullscreen?.().catch(() => undefined);
    }
  };

  const scaleX = !isFullscreen && cropScaleX > 1.01 ? cropScaleX : 1;

  return (
    <div
      ref={containerRef}
      className={`relative group ${className}`}
      style={{ borderRadius: isFullscreen ? '0px' : borderRadius }}
      aria-label="Reproductor de vídeo HD directo"
    >
      {/* Respaldo visual de portada HD: evita JAMÁS mostrar una caja negra vacía mientras carga o si falla */}
      {coverUrl && (
        <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
          <img
            src={coverUrl}
            alt={trackTitle}
            className={`w-full h-full object-cover transition-opacity duration-300 ${
              isReady && !failed ? 'opacity-0' : 'opacity-90'
            }`}
          />
        </div>
      )}

      {src && !failed && (
        <video
          key={`${videoId}_${fallbackStep}_${qParam}`}
          ref={videoRef}
          src={src}
          muted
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
            if (usePlayerStore.getState().isPlaying) {
              void v.play().catch(() => undefined);
            }
          }}
          onError={() => {
            if (fallbackStep < 2) {
              setFallbackStep((s) => (s + 1) as 0 | 1 | 2);
            } else {
              setFailed(true);
            }
          }}
          className={`w-full h-full object-cover block select-none pointer-events-none transition-opacity duration-300 ${
            isReady ? 'opacity-100' : 'opacity-0'
          }`}
          style={{
            transform: scaleX > 1 ? `translateZ(0) scale(${scaleX.toFixed(3)})` : 'translateZ(0)',
          }}
        />
      )}
      {!isReady && !failed && (
        <div
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center bg-black/35 pointer-events-none"
        >
          <span className="w-6 h-6 rounded-full border-2 border-white/25 border-t-white/90 animate-spin" />
        </div>
      )}

      {showFullscreenButton && (
        <button
          type="button"
          onClick={handleToggleFullscreen}
          aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Agrandar video a pantalla completa'}
          title={isFullscreen ? 'Salir de pantalla completa' : 'Agrandar video a pantalla completa'}
          className="absolute right-2.5 bottom-2.5 z-20 w-9 h-9 rounded-full flex items-center justify-center bg-black/75 hover:bg-black/90 border border-white/25 text-white opacity-85 group-hover:opacity-100 transition-opacity cursor-pointer"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      )}
    </div>
  );
};

export default NativeYouTubeVideo;
