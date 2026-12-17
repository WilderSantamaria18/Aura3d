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
  const [qualityMode, setQualityMode] = useState<StreamingQualityMode>(
    () => streamingPrefsService.get().qualityMode
  );
  const [useMuxedFallback, setUseMuxedFallback] = useState(false);
  const [failed, setFailed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    return streamingPrefsService.subscribe(() => {
      setQualityMode(streamingPrefsService.get().qualityMode);
    });
  }, []);

  useEffect(() => {
    setUseMuxedFallback(false);
    setFailed(false);
  }, [videoId]);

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

  const qParam =
    qualityMode === 'saver' ? 'saver' : qualityMode === 'medium' ? 'medium' : 'high';
  const baseUrl = resolveBackendBaseUrl();
  const src = `${baseUrl}/api/youtube/video-stream?v=${encodeURIComponent(videoId)}&q=${qParam}${
    useMuxedFallback ? '&mode=muxed' : ''
  }`;

  // Sincronizar play/pause, velocidad y deriva de tiempo con AudioEngine
  useEffect(() => {
    const v = videoRef.current;
    if (!v || failed) return;
    v.playbackRate = Math.max(0.5, Math.min(2, audioSpeed || 1));
    if (isPlaying) {
      const target = AudioEngine.getInstance().getCurrentTime();
      if (Number.isFinite(target) && target > 0 && Math.abs(v.currentTime - target) > 0.35) {
        try {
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

  useEffect(() => {
    if (!isPlaying || failed) return;
    const id = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.readyState < 2 || document.hidden) return;
      const audioTime = AudioEngine.getInstance().getCurrentTime();
      if (!Number.isFinite(audioTime) || audioTime < 0) return;
      const drift = Math.abs(v.currentTime - audioTime);
      if (drift > 0.25) {
        try {
          v.currentTime = audioTime;
        } catch {
          /* ignorar */
        }
      }
      if (v.paused && usePlayerStore.getState().isPlaying) {
        void v.play().catch(() => undefined);
      }
    }, 280);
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

  if (failed) return null;

  const scaleX = !isFullscreen && cropScaleX > 1.01 ? cropScaleX : 1;

  return (
    <div
      ref={containerRef}
      className={`relative group ${className}`}
      style={{ borderRadius: isFullscreen ? '0px' : borderRadius }}
      aria-label="Reproductor de vídeo HD directo"
    >
      <video
        ref={videoRef}
        src={src}
        muted
        playsInline
        preload="auto"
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
          if (!useMuxedFallback) {
            setUseMuxedFallback(true);
          } else {
            setFailed(true);
          }
        }}
        className="w-full h-full object-cover block select-none pointer-events-none"
        style={{
          transform: scaleX > 1 ? `translateZ(0) scale(${scaleX.toFixed(3)})` : 'translateZ(0)',
        }}
      />

      {showFullscreenButton && (
        <button
          type="button"
          onClick={handleToggleFullscreen}
          aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Agrandar video a pantalla completa'}
          title={isFullscreen ? 'Salir de pantalla completa' : 'Agrandar video a pantalla completa'}
          className="absolute right-2.5 bottom-2.5 z-20 w-9 h-9 rounded-full flex items-center justify-center bg-black/60 hover:bg-black/80 border border-white/25 text-white backdrop-blur-md opacity-85 group-hover:opacity-100 transition-opacity cursor-pointer"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      )}
    </div>
  );
};

export default NativeYouTubeVideo;
