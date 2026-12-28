/**
 * VideoTheaterModal — Widescreen Cinema Stage with Reactive Ambilight
 *
 * visionOS / Apple Cinema Aesthetic:
 *  - Floating 16:9 Cinema Canvas with deep black glass framing
 *  - Dynamic Reactive Ambilight: Multi-stage glowing aura synced with real-time audio bass & beat
 *  - Auto-hiding VisionOS glass transport deck
 *  - Instant zero-reload transition from MiniPlayer via GlobalYouTubePlayer singleton
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import {
  X,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Sparkles,
  Maximize2,
  Minimize2,
  RotateCw,
  AlignLeft,
  PictureInPicture2,
} from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { useLyrics } from '../../hooks/useLyrics';
import { GlobalYouTubePlayer, toggleYouTubeVideoFullscreen } from './GlobalYouTubePlayer';
import { getCachedEmbeddableMirror } from '../../services/youtubeEmbedMirror';
import { useYouTubePillarbox } from '../../services/videoPillarboxService';
import { audioEngine } from '../../services/audioEngine';
import { formatClock } from '../../hooks/usePlaybackLoop';
import {
  getVideoSwitchSnapshot,
  saveVideoSwitchSnapshot,
  subscribeVideoSwitchSnapshot,
  type VideoSwitchSnapshot,
} from '../../services/videoSwitchBridge';

type AmbilightMode = 'reactive' | 'static' | 'off';

export const VideoTheaterModal: React.FC = () => {
  const isVideoTheaterOpen = usePlayerStore((s) => s.isVideoTheaterOpen);
  if (!isVideoTheaterOpen) return null;
  return <VideoTheaterContent />;
};

const TheaterTimelineBar: React.FC<{ accentColor: string; seek: (sec: number) => void }> = React.memo(
  ({ accentColor, seek }) => {
    const currentTime = usePlayerStore((s) => s.currentTime);
    const duration = usePlayerStore((s) => s.duration);
    const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

    return (
      <div className="flex items-center gap-3">
        <span className="text-[11px] font-mono tabular-nums text-white/70 min-w-[38px] text-right">
          {formatClock(currentTime)}
        </span>

        <div
          className="relative flex-1 h-1.5 hover:h-2.5 bg-white/20 hover:bg-white/30 rounded-full cursor-pointer transition-all group/bar"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            if (duration > 0) seek(pct * duration);
          }}
        >
          <div
            className="h-full rounded-full relative"
            style={{
              width: `${progressPercent}%`,
              backgroundColor: accentColor,
            }}
          >
            <div className="absolute right-0 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white shadow-md opacity-0 group-hover/bar:opacity-100 transition-opacity" />
          </div>
        </div>

        <span className="text-[11px] font-mono tabular-nums text-white/50 min-w-[38px]">
          {formatClock(duration)}
        </span>
      </div>
    );
  }
);
TheaterTimelineBar.displayName = 'TheaterTimelineBar';

const VideoTheaterContent: React.FC = () => {
  const isVideoTheaterOpen = true;
  const setVideoTheaterOpen = usePlayerStore((s) => s.setVideoTheaterOpen);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const lucidPrimaryColor = usePlayerStore((s) => s.lucidPrimaryColor);
  const lucidTheme = usePlayerStore((s) => s.lucidTheme);

  const { togglePlay, playNext, playPrevious, setVolume, toggleMute, seek } = useAudioPlayerActions();
  const { play: spotifyPlay, seek: spotifySeek } = useSpotifyPlayer();
  const { activeLine, lyricsData, activeLineIndex } = useLyrics();
  const [videoSnap, setVideoSnap] = useState<VideoSwitchSnapshot | null>(() => getVideoSwitchSnapshot());
  useEffect(() => subscribeVideoSwitchSnapshot(() => setVideoSnap(getVideoSwitchSnapshot())), []);
  const theaterYtId =
    currentTrack?.youtubeId ||
    (currentTrack?.id?.startsWith('yt_') ? currentTrack.id.replace(/^yt_/, '') : undefined);
  const pillarbox = useYouTubePillarbox(isVideoTheaterOpen ? theaterYtId : null);
  const [uncropTheaterId, setUncropTheaterId] = useState<string | null>(null);
  const [isVideoFullscreen, setIsVideoFullscreen] = useState(false);

  useEffect(() => {
    const syncFs = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as unknown as { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
      setIsVideoFullscreen(Boolean(fsEl));
    };
    syncFs();
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);
  const isCroppedSquare = Boolean(
    pillarbox.isPillarboxed && theaterYtId && uncropTheaterId !== theaterYtId
  );

  useEffect(() => {
    if (!isVideoTheaterOpen) return;
    const t = window.setTimeout(() => {
      window.dispatchEvent(new Event('aura:sync-yt-slot'));
    }, 60);
    return () => window.clearTimeout(t);
  }, [isVideoTheaterOpen, isCroppedSquare, pillarbox.cropScaleX]);

  const handleReturnToAudio = useCallback(async () => {
    const snap = getVideoSwitchSnapshot();
    if (!snap) {
      setVideoTheaterOpen(false);
      return;
    }
    const resumeSec = Math.max(0, usePlayerStore.getState().currentTime || 0);
    window.dispatchEvent(new CustomEvent('aura:youtube-pause'));
    setVideoTheaterOpen(false);
    usePlayerStore.setState({
      currentTrack: snap.originalTrack,
      queue: snap.queue.length > 0 ? snap.queue : usePlayerStore.getState().queue,
      queueIndex: snap.queueIndex,
      currentTime: resumeSec,
    });
    saveVideoSwitchSnapshot(null);
    if (snap.wasSpotify) {
      await spotifyPlay().catch(() => undefined);
      setTimeout(() => {
        void spotifySeek(Math.round(resumeSec * 1000)).catch(() => undefined);
      }, 320);
    }
  }, [setVideoTheaterOpen, spotifyPlay, spotifySeek]);

  // Picture-in-Picture (PiP) flotante estilo Lelonio/Square
  const handleOpenPiP = useCallback(async () => {
    const rawYtId = currentTrack?.youtubeId;
    if (!rawYtId) return;
    const ytId = getCachedEmbeddableMirror(rawYtId) || rawYtId;
    const startSec = Math.max(0, Math.floor(usePlayerStore.getState().currentTime || 0));
    const embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(ytId)}?autoplay=1&start=${startSec}&rel=0&modestbranding=1`;

    window.dispatchEvent(new CustomEvent('aura:youtube-pause'));
    usePlayerStore.getState().setIsPlaying(false);

    const docPip = (window as unknown as {
      documentPictureInPicture?: {
        requestWindow: (opts: { width: number; height: number }) => Promise<Window>;
      };
    }).documentPictureInPicture;

    if (docPip) {
      try {
        const pipWin = await docPip.requestWindow({ width: 480, height: 270 });
        pipWin.document.body.style.margin = '0';
        pipWin.document.body.style.background = '#000';
        const iframe = pipWin.document.createElement('iframe');
        iframe.src = embedUrl;
        iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
        iframe.allowFullscreen = true;
        iframe.style.width = '100vw';
        iframe.style.height = '100vh';
        iframe.style.border = '0';
        pipWin.document.body.appendChild(iframe);
        setVideoTheaterOpen(false);
        return;
      } catch {
        /* fallback a ventana emergente compacta */
      }
    }

    window.open(embedUrl, 'aura3d_pip_video', 'width=480,height=270,resizable=yes');
    setVideoTheaterOpen(false);
  }, [currentTrack?.youtubeId, setVideoTheaterOpen]);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const nextSubtitleText =
    activeLineIndex >= 0 && activeLineIndex + 1 < lyricsData.lines.length
      ? lyricsData.lines[activeLineIndex + 1]?.text
      : null;

  const [ambilightMode, setAmbilightMode] = useState<AmbilightMode>('reactive');
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideControlsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Audio-reactive ambilight glow — mutación directa por ref (0 re-renders de React por frame)
  const ambilightRef = useRef<HTMLDivElement>(null);
  const ambScaleRef = useRef(1);
  const ambOpacityRef = useRef(0.65);
  const animFrameRef = useRef<number>(0);

  const accentColor = lucidPrimaryColor || lucidTheme?.primary || '#00f0ff';
  const title = currentTrack?.title || 'Video en reproducción';
  const artist = currentTrack?.artist || 'YouTube';

  // ── Auto-hide controls on mouse idle ──────────────────────────────────────
  const scheduleHideControls = useCallback(() => {
    if (hideControlsTimer.current) clearTimeout(hideControlsTimer.current);
    hideControlsTimer.current = setTimeout(() => {
      if (isPlaying) setControlsVisible(false);
    }, 3500);
  }, [isPlaying]);

  const resetControlsTimer = useCallback(() => {
    setControlsVisible(true);
    scheduleHideControls();
  }, [scheduleHideControls]);

  const [prevTheaterOpen, setPrevTheaterOpen] = useState(isVideoTheaterOpen);
  if (prevTheaterOpen !== isVideoTheaterOpen) {
    setPrevTheaterOpen(isVideoTheaterOpen);
    if (isVideoTheaterOpen) setControlsVisible(true);
  }

  useEffect(() => {
    if (!isVideoTheaterOpen) return;
    scheduleHideControls();

    // El iframe vive en un portal hermano (z-85), no dentro de esta capa de controles.
    // Se escucha el movimiento global para que los controles reaparezcan también cuando el
    // puntero está sobre el vídeo real.
    const onPointerMove = () => resetControlsTimer();
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      if (hideControlsTimer.current) clearTimeout(hideControlsTimer.current);
    };
  }, [isVideoTheaterOpen, scheduleHideControls, resetControlsTimer]);

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  useEffect(() => {
    if (!isVideoTheaterOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) return;
        setVideoTheaterOpen(false);
      } else if (e.key === ' ' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        togglePlay();
      } else if ((e.key === 't' || e.key === 'T') && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        setVideoTheaterOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isVideoTheaterOpen, setVideoTheaterOpen, togglePlay]);

  // ── Real-time audio reactive ambilight loop (DOM ref directo, ~20 Hz para 0 sobrecarga GPU) ──
  useEffect(() => {
    if (!isVideoTheaterOpen || ambilightMode !== 'reactive') {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (ambilightRef.current) {
        ambilightRef.current.style.transform = 'scale(1)';
        ambilightRef.current.style.opacity = ambilightMode === 'static' ? '0.65' : '0';
      }
      return;
    }

    let isMounted = true;
    let lastPaint = 0;
    const updateGlow = (now: number) => {
      if (!isMounted) return;
      if (now - lastPaint >= 48) {
        lastPaint = now;
        try {
          const visualData = audioEngine.getRealtimeVisualData();
          const bassEnergy = visualData.bass || 0;
          const targetScale = 1 + bassEnergy * 0.16;
          const targetOpacity = 0.5 + bassEnergy * 0.32;
          ambScaleRef.current = ambScaleRef.current * 0.8 + targetScale * 0.2;
          ambOpacityRef.current = ambOpacityRef.current * 0.8 + targetOpacity * 0.2;
          if (ambilightRef.current) {
            ambilightRef.current.style.transform = `scale(${ambScaleRef.current.toFixed(3)})`;
            ambilightRef.current.style.opacity = ambOpacityRef.current.toFixed(3);
          }
        } catch {
          /* fallback */
        }
      }
      animFrameRef.current = requestAnimationFrame(updateGlow);
    };
    animFrameRef.current = requestAnimationFrame(updateGlow);

    return () => {
      isMounted = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [isVideoTheaterOpen, ambilightMode]);

  // ── Cycle Ambilight Mode ──────────────────────────────────────────────────
  const cycleAmbilight = () => {
    setAmbilightMode((prev) => {
      if (prev === 'reactive') return 'static';
      if (prev === 'static') return 'off';
      return 'reactive';
    });
  };

  if (!isVideoTheaterOpen) return null;

  return (
    <>
      {/* Capa 1 (z-80): backdrop + Ambilight, por DEBAJO del vídeo. Se monta en body
          para no quedar atrapada dentro del stacking context de los controles. */}
      {createPortal(
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.24 }}
          onClick={() => setVideoTheaterOpen(false)}
          data-youtube-theater-layer="backdrop"
          className="fixed inset-0 z-[80] bg-black/92 select-none"
          aria-hidden="true"
        >
          {/* ── Reactive Ambilight Halo Layer (1 sola capa GPU ligera) ── */}
          {ambilightMode !== 'off' && (
            <div
              ref={ambilightRef}
              className={`absolute inset-0 m-auto pointer-events-none will-change-transform ${
                isCroppedSquare
                  ? 'w-[min(86vw,580px,76dvh)] aspect-square'
                  : 'w-[min(94vw,1040px)] aspect-video'
              }`}
              style={{
                transform: 'scale(1)',
                opacity: ambilightMode === 'static' ? 0.65 : 0.55,
              }}
            >
              <div
                className="absolute -inset-8 sm:-inset-14 rounded-[44px] blur-2xl opacity-70"
                style={{
                  background: `radial-gradient(circle, ${accentColor} 0%, rgba(168,85,247,0.25) 58%, transparent 78%)`,
                }}
              />
            </div>
          )}
        </motion.div>,
        document.body
      )}

      {/* Capa 3 (z-90): marco, escudo de bloqueo YouTube (igual que Liner) y controles propios */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.28 }}
        data-youtube-theater-layer="controls"
        className="fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-6 pointer-events-none select-none"
      >
        {/* ── Main Cinema Stage Chassis ── */}
        <motion.div
          initial={{ scale: 0.92, opacity: 0, y: 20 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.92, opacity: 0, y: 20 }}
          transition={{ type: 'spring', damping: 28, stiffness: 280 }}
          className={`relative rounded-2xl sm:rounded-3xl overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.95)] border border-white/20 bg-transparent flex flex-col group/stage pointer-events-none transition-[width] duration-300 ${
            isCroppedSquare ? 'w-[min(86vw,580px,76dvh)]' : 'w-[min(94vw,1040px)]'
          }`}
        >
          {/* YouTube Video Slot (botones nativos de YouTube bloqueados igual que en Liner) */}
          <div
            data-youtube-host="cinema"
            className={`relative w-full pointer-events-none ${
              isCroppedSquare ? 'aspect-square' : 'aspect-video'
            }`}
          >
            <GlobalYouTubePlayer
              showVideoInPlayer={isVideoTheaterOpen}
              interactive={false}
              showFullscreenButton={false}
              className="absolute inset-0 w-full h-full pointer-events-none"
              borderRadius="24px"
              /* El modal vive en z-[80]: el portal debe quedar por encima o el vídeo se vería
                 detrás del fondo negro con blur (era el fallo del Modo Cine). */
              zIndex={85}
              cropScaleX={isCroppedSquare ? pillarbox.cropScaleX : 1}
            />
            {/* Escudo transparente que bloquea cualquier hover o botón nativo de YouTube */}
            <div
              aria-hidden="true"
              onClick={togglePlay}
              onDoubleClick={() => void toggleYouTubeVideoFullscreen()}
              className="absolute inset-0 z-20 pointer-events-auto cursor-default"
            />
          </div>

          {/* ── Top Cinema Glass Header ── */}
          <div
            className={`absolute top-0 inset-x-0 z-30 p-3 sm:p-4 flex items-center justify-between bg-gradient-to-b from-black/80 via-black/40 to-transparent transition-opacity duration-300 pointer-events-auto ${
              controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            {/* Left Info Badge */}
            <div className="flex items-center gap-2.5 min-w-0 pr-2">
              {pillarbox.isPillarboxed && theaterYtId && (
                <button
                  type="button"
                  onClick={() =>
                    setUncropTheaterId((prev) => (prev === theaterYtId ? null : theaterYtId))
                  }
                  className="h-7 px-2.5 rounded-full ios-glass-tile border border-white/20 text-[10px] font-mono tabular-nums font-semibold text-white/90 hover:text-white cursor-pointer shrink-0"
                  title={
                    isCroppedSquare
                      ? 'Recorte automático 1:1 HD activo — clic para ver 16:9'
                      : 'Mostrando 16:9 — clic para recortar bandas oscuras a 1:1 HD'
                  }
                >
                  {isCroppedSquare ? '1:1' : '16:9'}
                </button>
              )}
              <span className="liquify-badge flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold text-white/90">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                CINEMA
              </span>
              <div className="min-w-0">
                <h2 className="font-aesthetic text-xs sm:text-sm font-bold text-white tracking-tight truncate max-w-[280px] sm:max-w-[480px]">
                  {title}
                </h2>
                <p className="font-editorial-serif italic text-[12px] sm:text-[13px] text-white/65 truncate">
                  {artist}
                </p>
              </div>
            </div>

            {/* Right Tools */}
            <div className="flex items-center gap-1.5 flex-shrink-0">
              {/* Picture-in-Picture flotante */}
              {currentTrack?.youtubeId && (
                <button
                  type="button"
                  onClick={() => void handleOpenPiP()}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/10 text-white/90 hover:bg-white/20 border border-white/15 transition-all ios-press cursor-pointer"
                  title="Abrir video en ventana flotante (Picture-in-Picture)"
                >
                  <PictureInPicture2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">PiP</span>
                </button>
              )}

              {/* Volver a audio original en el segundo exacto (estilo Square) */}
              {videoSnap && (
                <button
                  type="button"
                  onClick={() => void handleReturnToAudio()}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#1DB954] text-[#05080f] hover:brightness-110 transition-all ios-press cursor-pointer"
                  title="Volver a la canción en audio conservando el minuto actual"
                >
                  <span>Volver a audio</span>
                </button>
              )}

              {/* Subtítulos sincronizados toggle */}
              <button
                type="button"
                onClick={() => setShowSubtitles((v) => !v)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-all ios-press cursor-pointer ${
                  showSubtitles
                    ? 'ios-pill-active border-white'
                    : 'bg-white/[0.06] text-white/55 hover:text-white border-white/10'
                }`}
                title="Mostrar u ocultar letras sobre el vídeo"
              >
                <AlignLeft className="w-3.5 h-3.5" />
                <span className="text-[10px] font-mono hidden sm:inline">Letras</span>
              </button>

              {/* Ambilight Mode Selector */}
              <button
                onClick={cycleAmbilight}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-all ios-press cursor-pointer ${
                  ambilightMode === 'reactive'
                    ? 'ios-pill-active border-white'
                    : ambilightMode === 'static'
                    ? 'liquify-card text-white/90 border-white/25'
                    : 'bg-white/[0.06] text-white/50 hover:text-white border-white/10'
                }`}
                title={`Modo Ambilight: ${ambilightMode.toUpperCase()} (Clic para alternar)`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span className="text-[10px] font-mono hidden sm:inline capitalize">
                  {ambilightMode}
                </span>
              </button>

              {/* Force Reload if Frozen */}
              <button
                onClick={() => window.dispatchEvent(new CustomEvent('aura:youtube-reload'))}
                className="dock-btn w-8 h-8 flex items-center justify-center text-white/75 hover:text-white"
                title="Recargar reproducción si se congela"
                aria-label="Recargar reproducción"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>

              {/* Pantalla completa nativa del propio video YouTube (sin enlaces externos a YouTube) */}
              {currentTrack?.youtubeId && (
                <button
                  type="button"
                  onClick={toggleYouTubeVideoFullscreen}
                  className="dock-btn w-8 h-8 flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
                  title={isVideoFullscreen ? 'Salir de pantalla completa' : 'Agrandar video a pantalla completa'}
                  aria-label={isVideoFullscreen ? 'Salir de pantalla completa' : 'Agrandar video a pantalla completa'}
                >
                  {isVideoFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
              )}

              {/* Exit Cinema Mode */}
              <button
                onClick={() => setVideoTheaterOpen(false)}
                className="dock-btn w-8 h-8 flex items-center justify-center text-white/85 hover:text-white"
                title="Salir del Modo Cine (Esc)"
                aria-label="Salir del Modo Cine"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* ── Subtítulos Sincronizados en Zona Segura sobre el Vídeo ── */}
          {showSubtitles && activeLine?.text && (
            <div
              className={`pointer-events-none absolute inset-x-6 z-25 flex justify-center transition-all duration-300 ${
                controlsVisible ? 'bottom-28 sm:bottom-32' : 'bottom-8 sm:bottom-12'
              }`}
            >
              <div className="glassify-surface rounded-2xl px-4 py-2 max-w-[min(86%,680px)] text-center">
                <p className="font-aesthetic text-[15px] sm:text-[18px] font-bold text-white leading-snug">
                  {activeLine.text}
                </p>
                {nextSubtitleText && (
                  <p className="font-editorial-serif italic text-[13px] sm:text-[15px] text-white/62 mt-0.5 truncate">
                    {nextSubtitleText}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* ── Bottom Cinema Floating Transport Deck ── */}
          <div
            className={`absolute bottom-0 inset-x-0 z-30 p-3 sm:p-5 flex flex-col gap-2.5 bg-gradient-to-t from-black/85 via-black/50 to-transparent transition-opacity duration-300 pointer-events-auto ${
              controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            {/* Timeline Bar aislada (evita re-renderizar el modal y el video cada frame) */}
            <TheaterTimelineBar accentColor={accentColor} seek={seek} />

            {/* Transport Button Cluster */}
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                {/* Prev */}
                <button
                  onClick={playPrevious}
                  className="p-2 rounded-full text-white/70 hover:text-white hover:bg-white/10 transition-colors btn-spring"
                  title="Anterior"
                >
                  <SkipBack className="w-4 h-4 fill-current" />
                </button>

                {/* Hero Play / Pause */}
                <button
                  onClick={togglePlay}
                  className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-all shadow-[0_0_20px_rgba(255,255,255,0.4)]"
                  title={isPlaying ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'}
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current translate-x-0.5" />
                  )}
                </button>

                {/* Next */}
                <button
                  onClick={playNext}
                  className="p-2 rounded-full text-white/70 hover:text-white hover:bg-white/10 transition-colors btn-spring"
                  title="Siguiente"
                >
                  <SkipForward className="w-4 h-4 fill-current" />
                </button>
              </div>

              {/* Volume Slider Capsule */}
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full liquify-card">
                <button
                  onClick={toggleMute}
                  className="text-white/75 hover:text-white transition-colors cursor-pointer"
                  title={isMuted ? 'Activar sonido' : 'Silenciar'}
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.02"
                  value={isMuted ? 0 : volume}
                  onChange={(e) => setVolume(parseFloat(e.target.value))}
                  className="w-16 sm:w-20 accent-white h-1 bg-white/20 rounded-full cursor-pointer"
                  title={`Volumen: ${Math.round(volume * 100)}%`}
                />
              </div>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </>
  );
};

export default VideoTheaterModal;
