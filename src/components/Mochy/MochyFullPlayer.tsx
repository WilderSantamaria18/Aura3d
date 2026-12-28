import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  ChevronDown,
  Film,
  Heart,
  LayoutGrid,
  ListMusic,
  Loader2,
  Music,
  PanelRightClose,
  Pause,
  PenLine,
  Play,
  RefreshCw,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { MochyAmbientBackdrop } from './MochyAmbientBackdrop';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { resolveSpotifyCover, useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { formatClock, usePlaybackLoop } from '../../hooks/usePlaybackLoop';
import { useLyrics } from '../../hooks/useLyrics';
import { GlobalYouTubePlayer } from '../Player/GlobalYouTubePlayer';
import { optimizeThumbnailUrl, upgradeCoverUrl } from '../../utils/coverUrlUpgrade';
import type { Track } from '../../types/audio';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

type RightPanelMode = 'lyrics' | 'queue' | 'none';

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * MochyFullPlayer — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/player.rs`
 * + `shell/player_square.rs` + `shaders/ambient.agsl` & `warp.agsl`:
 *  - Reemplaza los visualizadores antiguos por el escenario nativo de Mochy-Desktop.
 *  - Modo Square Card (por defecto): portada `radius 16px` con sombra `44px` + vídeo YouTube blindado
 *    (sin botones nativos de YouTube!), seekbar 60fps, título/artista y transporte hover-reveal.
 *  - Modo Edge-to-Edge: carátula atmosférica a sangre a la izquierda disuelta sobre el shader.
 *  - Columna derecha: Letras grandes sincronizadas (blur escalonado `1.15px`/`2.4px`, stagger `55ms`,
 *    clic para seek, editor de letras) o toggle instantáneo a Cola completa.
 */
const MochyFullPlayerOverlay: React.FC = React.memo(() => {
  const {
    setFullPlayerOpen,
    playerLayout,
    setPlayerLayout,
    backdropStyle,
    setBackdropStyle,
    setLyricsEditorOpen,
    lyricsEditorOpen,
    settingsOpen,
    openArtist,
    glassPreset,
    glassIntensity,
  } = useMochyStore(
    useShallow((s) => ({
      setFullPlayerOpen: s.setFullPlayerOpen,
      playerLayout: s.playerLayout,
      setPlayerLayout: s.setPlayerLayout,
      backdropStyle: s.backdropStyle,
      setBackdropStyle: s.setBackdropStyle,
      setLyricsEditorOpen: s.setLyricsEditorOpen,
      lyricsEditorOpen: s.lyricsEditorOpen,
      settingsOpen: s.settingsOpen,
      openArtist: s.openArtist,
      glassPreset: s.glassPreset,
      glassIntensity: s.glassIntensity,
    }))
  );

  const {
    currentTrack,
    queue,
    queueIndex,
    isPlaying,
    duration,
    isShuffled,
    repeatMode,
    volume,
    isMuted,
    isSpotifyConnected,
    lyricsOffset,
    effectiveTier,
    adjustLyricsOffset,
    toggleShuffle,
    setRepeatMode,
    toggleFavorite,
    setVolume,
    toggleMute,
    removeFromQueue,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      queue: s.queue,
      queueIndex: s.queueIndex,
      isPlaying: s.isPlaying,
      duration: s.duration,
      isShuffled: s.isShuffled,
      repeatMode: s.repeatMode,
      volume: s.volume,
      isMuted: s.isMuted,
      isSpotifyConnected: s.isSpotifyConnected,
      lyricsOffset: s.lyricsOffset,
      effectiveTier: s.effectiveTier,
      adjustLyricsOffset: s.adjustLyricsOffset,
      toggleShuffle: s.toggleShuffle,
      setRepeatMode: s.setRepeatMode,
      toggleFavorite: s.toggleFavorite,
      setVolume: s.setVolume,
      toggleMute: s.toggleMute,
      removeFromQueue: s.removeFromQueue,
    }))
  );

  const isFav = usePlayerStore((s) =>
    s.currentTrack ? s.favorites.some((t) => t.id === s.currentTrack!.id) : false
  );

  const { togglePlayPause, playNext, playPrevious, seek: engineSeek, playTrack, loadYouTubeTrack } =
    useAudioPlayerActions();
  const {
    togglePlayPause: spotifyToggle,
    playNext: spotifyNext,
    playPrevious: spotifyPrev,
    seek: spotifySeek,
    playUri,
    setSpotifyShuffle,
    setSpotifyRepeat,
  } = useSpotifyActions();

  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });
  const canShowYouTubeVideo = Boolean(!spotifyActive && currentTrack?.youtubeId);
  const [showVideo, setShowVideo] = useState(false);
  const [rightMode, setRightMode] = useState<RightPanelMode>('lyrics');
  const [nearInfo, setNearInfo] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);

  // Cerrar con Escape (solo si no hay un modal superior abierto)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !lyricsEditorOpen && !settingsOpen) {
        setFullPlayerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lyricsEditorOpen, settingsOpen, setFullPlayerOpen]);

  // Apagar el modo vídeo al cambiar a pista sin vídeo (ej. Spotify o audio local)
  useEffect(() => {
    if (!canShowYouTubeVideo && showVideo) {
      setShowVideo(false);
    }
  }, [canShowYouTubeVideo, showVideo]);

  const rawCover =
    currentTrack?.coverUrl ||
    (currentTrack?.sourceType === 'spotify' ? resolveSpotifyCover(currentTrack) : '') ||
    (currentTrack?.youtubeId ? `https://i.ytimg.com/vi/${currentTrack.youtubeId}/hqdefault.jpg` : '');
  const hqCover = rawCover ? upgradeCoverUrl(rawCover) : '';

  useEffect(() => {
    setCoverFailed(false);
  }, [hqCover]);

  // Seekbar 60fps ref-driven (sin re-renderizar React por fotograma)
  const effectiveDuration = duration > 0 ? duration : currentTrack?.duration || 0;
  const seekBarRef = useRef<HTMLDivElement>(null);
  const seekFillRef = useRef<HTMLDivElement>(null);
  const posLabelRef = useRef<HTMLSpanElement>(null);
  const draggingSeekRef = useRef(false);
  const durationRef = useRef(effectiveDuration);
  useEffect(() => {
    durationRef.current = effectiveDuration;
  }, [effectiveDuration]);

  const [isSeeking, setIsSeeking] = useState(false);

  usePlaybackLoop((timeSec) => {
    if (draggingSeekRef.current) return;
    const dur = durationRef.current;
    const pct = dur > 0 ? clamp01(timeSec / dur) : 0;
    if (seekFillRef.current) {
      seekFillRef.current.style.width = `${(pct * 100).toFixed(2)}%`;
    }
    if (posLabelRef.current) {
      posLabelRef.current.textContent = formatClock(timeSec);
    }
  }, isPlaying, 30);

  const commitSeekFromClientX = useCallback(
    (clientX: number, commit: boolean) => {
      const el = seekBarRef.current;
      const dur = durationRef.current;
      if (!el || dur <= 0) return;
      const rect = el.getBoundingClientRect();
      const ratio = clamp01((clientX - rect.left) / Math.max(1, rect.width));
      const targetSec = ratio * dur;
      if (seekFillRef.current) {
        seekFillRef.current.style.width = `${(ratio * 100).toFixed(2)}%`;
      }
      if (posLabelRef.current) {
        posLabelRef.current.textContent = formatClock(targetSec);
      }
      if (commit) {
        if (spotifyActive) void spotifySeek(Math.round(targetSec * 1000));
        else engineSeek(targetSec);
      }
    },
    [spotifyActive, spotifySeek, engineSeek]
  );

  // Slider de volumen compacto
  const volBarRef = useRef<HTMLDivElement>(null);
  const [draggingVol, setDraggingVol] = useState(false);
  const effectiveVolume = isMuted ? 0 : clamp01(volume);
  const updateVolumeFromClientX = useCallback(
    (clientX: number) => {
      const el = volBarRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setVolume(clamp01((clientX - rect.left) / Math.max(1, rect.width)));
    },
    [setVolume]
  );

  // Letras sincronizadas (solo activas cuando el reproductor completo está montado)
  const {
    lyricsData,
    status: lyricsStatus,
    isLoading: lyricsLoading,
    activeLineIndex,
    lyricsSource,
    cycleLyricsProvider,
    retry: retryLyrics,
  } = useLyrics();

  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const userScrolledUntilRef = useRef(0);

  useEffect(() => {
    if (rightMode !== 'lyrics') return;
    if (!lyricsData.synced || activeLineIndex < 0) return;
    if (Date.now() < userScrolledUntilRef.current) return;
    const el = lineRefs.current[activeLineIndex];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [rightMode, activeLineIndex, lyricsData.synced]);

  const handleSeekToLyric = useCallback(
    (timeSec: number) => {
      if (!lyricsData.synced || !Number.isFinite(timeSec)) return;
      userScrolledUntilRef.current = 0;
      const target = Math.max(0, timeSec);
      if (spotifyActive) void spotifySeek(Math.round(target * 1000));
      else engineSeek(target);
    },
    [lyricsData.synced, spotifyActive, spotifySeek, engineSeek]
  );

  // Cola para la pestaña Cola del Full Player
  const upNextItems = useMemo(() => {
    if (!currentTrack) return queue.map((track, queuePos) => ({ track, queuePos }));
    const curIdx = queue.findIndex(
      (t) =>
        t.id === currentTrack.id ||
        (Boolean(currentTrack.spotifyUri) && t.spotifyUri === currentTrack.spotifyUri)
    );
    const start = curIdx >= 0 ? curIdx + 1 : Math.max(0, queueIndex + 1);
    const out: Array<{ track: Track; queuePos: number }> = [];
    for (let i = start; i < queue.length; i++) {
      const tr = queue[i];
      if (tr.id === currentTrack.id) continue;
      out.push({ track: tr, queuePos: i });
    }
    return out;
  }, [queue, queueIndex, currentTrack]);

  const handlePlayQueueTrack = useCallback(
    (tr: Track) => {
      if (tr.spotifyUri && isSpotifyConnected) {
        void playUri(tr.spotifyUri, null, undefined, { track: tr });
        return;
      }
      if (tr.youtubeId) {
        void loadYouTubeTrack(tr.youtubeId, {
          title: tr.title,
          artist: tr.artist,
          thumbnail: tr.coverUrl,
        });
        return;
      }
      playTrack(tr);
    },
    [isSpotifyConnected, playUri, loadYouTubeTrack, playTrack]
  );

  const handleShuffle = () => {
    const next = !isShuffled;
    toggleShuffle();
    if (spotifyActive) void setSpotifyShuffle(next);
  };

  const handleRepeat = () => {
    const next = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
    setRepeatMode(next);
    if (spotifyActive) void setSpotifyRepeat(next);
  };

  const isEdgeMode = playerLayout === 'edge';
  const showTransport = nearInfo || !isPlaying || isSeeking || draggingVol;
  const videoVisibleNow = showVideo && canShowYouTubeVideo && !lyricsEditorOpen && !settingsOpen;
  const lines = lyricsData.lines;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Reproductor completo Mochy"
      data-lg-preset={glassPreset}
      data-lg-intensity={glassIntensity}
      data-lg-tier={effectiveTier}
      className="mochy-lg-root fixed inset-0 z-[60] flex flex-col overflow-hidden text-white select-none bg-[#0a0a0c]"
    >
      {/* Fondo reactivo 1:1 (`ambient.agsl` o `warp.agsl`) */}
      <MochyAmbientBackdrop
        coverUrl={hqCover}
        styleMode={backdropStyle}
        paused={lyricsEditorOpen || settingsOpen}
      />

      {/* En modo Edge-to-Edge (`player.rs`), portada a sangre en la mitad izquierda disuelta hacia la derecha */}
      {isEdgeMode && hqCover && !coverFailed && !videoVisibleNow && (
        <div
          aria-hidden="true"
          style={{
            WebkitMaskImage: 'linear-gradient(to right, #000 0%, #000 58%, transparent 100%)',
            maskImage: 'linear-gradient(to right, #000 0%, #000 58%, transparent 100%)',
          }}
          className="absolute inset-y-0 left-0 w-full lg:w-[58%] pointer-events-none opacity-85"
        >
          <img
            src={hqCover}
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-black/35" />
        </div>
      )}

      {/* Barra superior en cristal esmerilado */}
      <header className="relative z-20 px-[20px] md:px-[28px] py-[14px] flex items-center justify-between gap-[12px] shrink-0">
        <button
          type="button"
          onClick={() => setFullPlayerOpen(false)}
          aria-label="Minimizar reproductor completo"
          className="lg-stage-chip h-[34px] px-[12px] rounded-full text-[12.5px] font-semibold text-white/92 hover:text-white flex items-center gap-[6px] transition-colors cursor-pointer"
        >
          <ChevronDown className="w-[15px] h-[15px]" />
          <span>Volver</span>
        </button>

        {/* Controles rápidos de diseño y escena */}
        <div className="flex items-center gap-[6px] flex-wrap justify-end">
          {/* Toggle Shader: Ambient (`ambient.agsl`) ↔ Warp (`warp.agsl`) */}
          <button
            type="button"
            onClick={() => setBackdropStyle(backdropStyle === 'ambient' ? 'warp' : 'ambient')}
            title={`Fondo: ${backdropStyle === 'ambient' ? 'Ambient 4×4' : 'Warp líquido'} (clic para alternar)`}
            className="lg-stage-chip h-[32px] px-[11px] rounded-full text-[12px] font-medium text-white/88 hover:text-white flex items-center gap-[6px] transition-colors cursor-pointer"
          >
            {backdropStyle === 'ambient' ? (
              <Sparkles className="w-[13px] h-[13px]" />
            ) : (
              <Waves className="w-[13px] h-[13px]" />
            )}
            <span className="hidden sm:inline">
              {backdropStyle === 'ambient' ? 'Ambient' : 'Warp'}
            </span>
          </button>

          {/* Toggle Layout: Square Card (`player_square.rs`) ↔ Edge-to-Edge (`player.rs`) */}
          <button
            type="button"
            onClick={() => setPlayerLayout(isEdgeMode ? 'square' : 'edge')}
            title={`Diseño: ${isEdgeMode ? 'Edge-to-Edge' : 'Square Card'} (clic para alternar)`}
            className="lg-stage-chip h-[32px] px-[11px] rounded-full text-[12px] font-medium text-white/88 hover:text-white flex items-center gap-[6px] transition-colors cursor-pointer"
          >
            <LayoutGrid className="w-[13px] h-[13px]" />
            <span className="hidden sm:inline">{isEdgeMode ? 'Edge' : 'Square'}</span>
          </button>

          {/* Toggle Vídeo YouTube (solo en pistas YouTube; siempre blindado sin controles nativos YT) */}
          {canShowYouTubeVideo && (
            <button
              type="button"
              onClick={() => setShowVideo((v) => !v)}
              aria-pressed={showVideo}
              title={showVideo ? 'Mostrar portada' : 'Mostrar vídeo YouTube'}
              className={`h-[32px] px-[11px] rounded-full text-[12px] font-semibold flex items-center gap-[6px] transition-colors cursor-pointer ${
                showVideo
                  ? 'lg-play-pill'
                  : 'lg-stage-chip text-white/88 hover:text-white'
              }`}
            >
              <Film className="w-[13px] h-[13px]" />
              <span className="hidden sm:inline">Vídeo</span>
            </button>
          )}

          {/* Switcher de columna derecha: Letras | Cola | Ocultar */}
          <div className="lg-stage-chip inline-flex items-center p-[2px] rounded-full">
            <button
              type="button"
              onClick={() => setRightMode(rightMode === 'lyrics' ? 'none' : 'lyrics')}
              aria-pressed={rightMode === 'lyrics'}
              title="Letras sincronizadas"
              className={`h-[26px] px-[10px] rounded-full text-[12px] font-semibold flex items-center gap-[5px] transition-colors cursor-pointer ${
                rightMode === 'lyrics' ? 'lg-pill-active text-white' : 'text-white/68 hover:text-white'
              }`}
            >
              <AlignLeft className="w-[12.5px] h-[12.5px]" />
              <span className="hidden md:inline">Letras</span>
            </button>
            <button
              type="button"
              onClick={() => setRightMode(rightMode === 'queue' ? 'none' : 'queue')}
              aria-pressed={rightMode === 'queue'}
              title="Cola de reproducción"
              className={`h-[26px] px-[10px] rounded-full text-[12px] font-semibold flex items-center gap-[5px] transition-colors cursor-pointer ${
                rightMode === 'queue' ? 'lg-pill-active text-white' : 'text-white/68 hover:text-white'
              }`}
            >
              <ListMusic className="w-[12.5px] h-[12.5px]" />
              <span className="hidden md:inline">Cola</span>
            </button>
            {rightMode !== 'none' && (
              <button
                type="button"
                onClick={() => setRightMode('none')}
                aria-label="Ocultar columna lateral"
                title="Enfocar solo portada"
                className="w-[26px] h-[26px] rounded-full flex items-center justify-center text-white/68 hover:text-white cursor-pointer"
              >
                <PanelRightClose className="w-[13px] h-[13px]" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Escenario principal 2 columnas (o centrado si rightMode === 'none') */}
      <div
        className={`relative z-10 flex-1 min-h-0 w-full max-w-[1380px] mx-auto px-[24px] md:px-[44px] pb-[28px] pt-[6px] grid items-center gap-[28px] lg:gap-[52px] ${
          rightMode === 'none'
            ? 'grid-cols-1 justify-items-center'
            : 'grid-cols-1 lg:grid-cols-[minmax(320px,460px)_minmax(0,1fr)]'
        }`}
      >
        {/* COLUMNA IZQUIERDA: Portada Square (`RADIUS 16px`, sombra `44px`) o Vídeo blindado + Info + Transporte hover-reveal */}
        <div
          onMouseEnter={() => setNearInfo(true)}
          onMouseLeave={() => setNearInfo(false)}
          onFocusCapture={() => setNearInfo(true)}
          className={`w-full flex flex-col items-center ${
            isEdgeMode && !videoVisibleNow ? 'justify-end h-full pb-[16px]' : 'justify-center'
          } ${
            videoVisibleNow
              ? 'max-w-[min(640px,100%)]'
              : rightMode === 'none'
                ? 'max-w-[440px]'
                : 'max-w-[420px]'
          }`}
        >
          {/* Tarjeta cuadrada (oculta en Edge-to-Edge salvo si el usuario activó Vídeo) */}
          {(!isEdgeMode || videoVisibleNow) && (
            <div
              className={`lg-stage-cover-frame relative w-full overflow-hidden rounded-[16px] bg-[#141417] transition-[aspect-ratio] duration-300 ${
                videoVisibleNow ? 'aspect-video' : 'aspect-square max-h-[50vh]'
              }`}
            >
              {!videoVisibleNow ? (
                hqCover && !coverFailed ? (
                  <img
                    src={hqCover}
                    alt={currentTrack?.title || ''}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    draggable={false}
                    onError={() => setCoverFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Music className="w-[48px] h-[48px] text-white/35" aria-hidden="true" />
                  </div>
                )
              ) : (
                <div className="relative w-full h-full bg-black overflow-hidden">
                  <GlobalYouTubePlayer
                    interactive={false}
                    showFullscreenButton={false}
                    borderRadius="16px"
                    zIndex={65}
                    className="w-full h-full"
                  />
                  {/* Escudo transparente que bloquea cualquier clic/hover a botones nativos de YouTube */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 z-20 pointer-events-auto cursor-default"
                  />
                </div>
              )}
            </div>
          )}

          {/* Bloque Info (`INFO_GAP: 22px`) + Seekbar + Transporte hover-reveal (`TRANSPORT_H: 66px`) */}
          <div className="w-full mt-[22px] space-y-[12px]">
            {/* Seekbar 60fps + tiempos */}
            <div className="w-full space-y-[4px]">
              <div
                ref={seekBarRef}
                role="slider"
                tabIndex={0}
                aria-label="Posición de reproducción"
                aria-valuemin={0}
                aria-valuemax={Math.round(effectiveDuration)}
                onPointerDown={(e) => {
                  if (!currentTrack || durationRef.current <= 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  draggingSeekRef.current = true;
                  setIsSeeking(true);
                  commitSeekFromClientX(e.clientX, false);
                }}
                onPointerMove={(e) => {
                  if (!draggingSeekRef.current) return;
                  commitSeekFromClientX(e.clientX, false);
                }}
                onPointerUp={(e) => {
                  if (!draggingSeekRef.current) return;
                  draggingSeekRef.current = false;
                  setIsSeeking(false);
                  commitSeekFromClientX(e.clientX, true);
                }}
                className="group relative h-[14px] flex items-center cursor-pointer"
              >
                <div
                  className={`w-full rounded-full bg-white/20 overflow-hidden transition-[height] duration-150 ${
                    isSeeking ? 'h-[5px]' : 'h-[3.5px] group-hover:h-[5px]'
                  }`}
                >
                  <div
                    ref={seekFillRef}
                    className="h-full rounded-full bg-[#e4e4e7]"
                    style={{ width: '0%' }}
                  />
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px] text-white/68 tabular-nums">
                <span ref={posLabelRef}>0:00</span>
                <span>{formatClock(effectiveDuration)}</span>
              </div>
            </div>

            {/* Título, artista y Me gusta */}
            <div className="flex items-center justify-between gap-[12px]">
              <div className="min-w-0 flex-1">
                <h1 className="text-[22px] font-bold tracking-[-0.03em] text-white truncate leading-tight">
                  {currentTrack?.title || 'Sin reproducción'}
                </h1>
                <button
                  type="button"
                  disabled={!currentTrack?.artist}
                  onClick={() => {
                    if (!currentTrack?.artist) return;
                    setFullPlayerOpen(false);
                    openArtist({ name: currentTrack.artist, imageUrl: hqCover });
                  }}
                  className="mt-[3px] text-[14.5px] font-medium text-white/70 hover:text-white hover:underline truncate max-w-full text-left cursor-pointer disabled:cursor-default disabled:no-underline"
                >
                  {currentTrack?.artist || 'Elige una canción'}
                </button>
              </div>

              <button
                type="button"
                disabled={!currentTrack}
                onClick={() => currentTrack && toggleFavorite(currentTrack)}
                aria-label={isFav ? 'Quitar de Me gusta' : 'Añadir a Me gusta'}
                className={`w-[36px] h-[36px] rounded-full flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer shrink-0 ${
                  isFav ? 'text-[#e4e4e7]' : 'text-white/68 hover:text-white'
                }`}
              >
                <Heart className={`w-[18px] h-[18px] ${isFav ? 'fill-current' : ''}`} />
              </button>
            </div>

            {/* Transporte `TRANSPORT_H: 66px` revelado suavemente al acercar el puntero (`near_info`) */}
            <div
              className={`min-h-[66px] pt-[4px] flex flex-col gap-[10px] transition-[opacity,transform] duration-200 ease-out ${
                showTransport ? 'opacity-100 translate-y-0' : 'opacity-45 translate-y-[2px]'
              }`}
            >
              <div className="flex items-center justify-center gap-[12px]">
                <button
                  type="button"
                  onClick={handleShuffle}
                  aria-pressed={isShuffled}
                  aria-label="Aleatorio"
                  className={`relative w-[34px] h-[34px] rounded-full flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer ${
                    isShuffled ? 'text-white' : 'text-white/65 hover:text-white'
                  }`}
                >
                  <Shuffle className="w-[15px] h-[15px]" />
                  {isShuffled && (
                    <span className="absolute bottom-[3px] w-[3.5px] h-[3.5px] rounded-full bg-[#e4e4e7]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => (spotifyActive ? spotifyPrev() : playPrevious())}
                  aria-label="Anterior"
                  className="w-[38px] h-[38px] rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <SkipBack className="w-[19px] h-[19px] fill-current" />
                </button>

                <button
                  type="button"
                  onClick={() => (spotifyActive ? spotifyToggle() : togglePlayPause())}
                  aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                  className="lg-play-pill w-[48px] h-[48px] rounded-full active:scale-[0.94] flex items-center justify-center transition-[transform,background-color] duration-150 cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="w-[20px] h-[20px] fill-current" />
                  ) : (
                    <Play className="w-[20px] h-[20px] fill-current translate-x-[1px]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => (spotifyActive ? spotifyNext() : playNext())}
                  aria-label="Siguiente"
                  className="w-[38px] h-[38px] rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <SkipForward className="w-[19px] h-[19px] fill-current" />
                </button>

                <button
                  type="button"
                  onClick={handleRepeat}
                  aria-pressed={repeatMode !== 'off'}
                  aria-label="Repetir"
                  className={`relative w-[34px] h-[34px] rounded-full flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer ${
                    repeatMode !== 'off' ? 'text-white' : 'text-white/65 hover:text-white'
                  }`}
                >
                  {repeatMode === 'one' ? (
                    <Repeat1 className="w-[15px] h-[15px]" />
                  ) : (
                    <Repeat className="w-[15px] h-[15px]" />
                  )}
                  {repeatMode !== 'off' && (
                    <span className="absolute bottom-[3px] w-[3.5px] h-[3.5px] rounded-full bg-[#e4e4e7]" />
                  )}
                </button>
              </div>

              {/* Volumen discreto + acceso directo al creador de letras */}
              <div className="flex items-center justify-between gap-[12px] px-[4px]">
                <div className="flex items-center gap-[8px] flex-1 max-w-[170px]">
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
                    className="w-[26px] h-[26px] rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 cursor-pointer"
                  >
                    {isMuted || effectiveVolume === 0 ? (
                      <VolumeX className="w-[14px] h-[14px]" />
                    ) : (
                      <Volume2 className="w-[14px] h-[14px]" />
                    )}
                  </button>
                  <div
                    ref={volBarRef}
                    role="slider"
                    tabIndex={0}
                    aria-label="Volumen"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(effectiveVolume * 100)}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDraggingVol(true);
                      updateVolumeFromClientX(e.clientX);
                    }}
                    onPointerMove={(e) => {
                      if (!draggingVol) return;
                      updateVolumeFromClientX(e.clientX);
                    }}
                    onPointerUp={() => setDraggingVol(false)}
                    className="flex-1 h-[14px] flex items-center cursor-pointer"
                  >
                    <div className="w-full h-[3.5px] rounded-full bg-white/20 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#e4e4e7]"
                        style={{ width: `${Math.round(effectiveVolume * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!currentTrack}
                  onClick={() => setLyricsEditorOpen(true)}
                  className="lg-stage-chip h-[28px] px-[11px] rounded-full text-[11.5px] font-semibold text-white/92 flex items-center gap-[5px] transition-colors cursor-pointer disabled:opacity-40"
                >
                  <PenLine className="w-[12px] h-[12px]" />
                  <span>Creador de letras</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* COLUMNA DERECHA: Letras grandes sincronizadas o Cola completa */}
        {rightMode !== 'none' && (
          <section
            aria-label={rightMode === 'lyrics' ? 'Letras en pantalla completa' : 'Cola en pantalla completa'}
            className="h-full max-h-[calc(100vh-110px)] min-h-0 flex flex-col overflow-hidden"
          >
            {rightMode === 'lyrics' ? (
              <>
                {/* Controles sutiles de fuente/offset en cristal */}
                <div className="pb-[10px] flex items-center justify-end gap-[6px] shrink-0">
                  <button
                    type="button"
                    onClick={cycleLyricsProvider}
                    disabled={!currentTrack}
                    title="Cambiar proveedor de letras"
                    className="lg-stage-chip h-[26px] px-[10px] rounded-full text-[11.5px] font-medium text-white/88 transition-colors cursor-pointer"
                  >
                    {lyricsSource || 'Auto'}
                  </button>
                  {lyricsData.synced && (
                    <div className="lg-stage-chip inline-flex items-center h-[26px] px-[4px] rounded-full">
                      <button
                        type="button"
                        onClick={() => adjustLyricsOffset(-0.2)}
                        aria-label="Retrasar letras 0.2s"
                        className="px-[6px] text-[12px] font-semibold text-white/75 hover:text-white cursor-pointer"
                      >
                        −
                      </button>
                      <span className="text-[11px] text-white/85 tabular-nums px-[2px]">
                        {lyricsOffset === 0
                          ? '0.0s'
                          : `${lyricsOffset > 0 ? '+' : ''}${lyricsOffset.toFixed(1)}s`}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustLyricsOffset(0.2)}
                        aria-label="Adelantar letras 0.2s"
                        className="px-[6px] text-[12px] font-semibold text-white/75 hover:text-white cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={retryLyrics}
                    disabled={!currentTrack || lyricsLoading}
                    aria-label="Recargar letras"
                    className="lg-stage-chip w-[26px] h-[26px] rounded-full flex items-center justify-center text-white/85 hover:text-white cursor-pointer"
                  >
                    <RefreshCw className={`w-[12px] h-[12px] ${lyricsLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {/* Versos grandes con edge_fade + blur escalonado + stagger 55ms */}
                <div
                  onWheel={() => {
                    userScrolledUntilRef.current = Date.now() + 4500;
                  }}
                  onTouchMove={() => {
                    userScrolledUntilRef.current = Date.now() + 4500;
                  }}
                  style={{
                    WebkitMaskImage:
                      lines.length > 0
                        ? 'linear-gradient(to bottom, transparent 0%, #000 14%, #000 82%, transparent 100%)'
                        : undefined,
                    maskImage:
                      lines.length > 0
                        ? 'linear-gradient(to bottom, transparent 0%, #000 14%, #000 82%, transparent 100%)'
                        : undefined,
                  }}
                  className="flex-1 min-h-0 overflow-y-auto liquid-glass-scrollbar px-[8px] py-[44px]"
                >
                  {lyricsLoading ? (
                    <div className="h-full flex flex-col items-center justify-center gap-[10px]">
                      <Loader2 className="w-[24px] h-[24px] text-white/75 animate-spin" />
                      <p className="text-[13.5px] text-white/75">Cargando letras…</p>
                    </div>
                  ) : lines.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center gap-[10px]">
                      <AlignLeft className="w-[28px] h-[28px] text-white/45" />
                      <p className="text-[15px] font-semibold text-white/85">
                        {lyricsStatus === 'error'
                          ? 'Error al cargar letras'
                          : 'Sin letras disponibles para esta pista'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setLyricsEditorOpen(true)}
                        className="lg-play-pill mt-[4px] h-[34px] px-[16px] rounded-full text-[12.5px] font-semibold cursor-pointer"
                      >
                        Crear o sincronizar letra
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-[20px] pb-[45%]">
                      {lines.map((line, index) => {
                        const isSynced = lyricsData.synced;
                        const isActive = isSynced && index === activeLineIndex;
                        const dist =
                          isSynced && activeLineIndex >= 0 ? Math.abs(index - activeLineIndex) : 0;
                        const isPast = isSynced && activeLineIndex >= 0 && index < activeLineIndex;
                        const blurPx =
                          !isSynced || isActive || activeLineIndex < 0
                            ? 0
                            : dist <= 2
                              ? 1.15
                              : 2.4;
                        const staggerMs =
                          isSynced && activeLineIndex >= 0 ? Math.min(dist, 5) * 55 : 0;

                        return (
                          <button
                            key={`fp-lyr-${line.id}-${index}`}
                            ref={(el) => {
                              lineRefs.current[index] = el;
                            }}
                            type="button"
                            disabled={!isSynced}
                            onClick={() => handleSeekToLyric(line.time)}
                            style={{
                              filter: blurPx > 0 ? `blur(${blurPx}px)` : 'none',
                              transitionDelay: `${staggerMs}ms`,
                            }}
                            className={`block w-full text-left rounded-[10px] px-[8px] py-[4px] origin-left transition-[transform,opacity,filter,color] duration-300 ease-out ${
                              isSynced
                                ? 'cursor-pointer hover:!blur-none hover:opacity-100'
                                : 'cursor-default'
                            } ${
                              isActive
                                ? 'text-white font-bold text-[26px] md:text-[31px] leading-[1.28] tracking-[-0.025em] opacity-100 scale-[1.02]'
                                : isPast
                                  ? 'text-white/42 font-bold text-[22px] md:text-[25px] leading-[1.34] tracking-[-0.02em] opacity-70'
                                  : isSynced
                                    ? 'text-white/65 font-bold text-[23px] md:text-[26px] leading-[1.34] tracking-[-0.02em] opacity-82'
                                    : 'text-white/85 font-semibold text-[20px] md:text-[22px] leading-[1.5]'
                            }`}
                          >
                            {line.text.trim() || '•••'}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Cola completa en vidrio ahumado dentro del Full Player */
              <div className="lg-stage-panel flex-1 min-h-0 flex flex-col rounded-[14px] overflow-hidden">
                <div className="px-[16px] py-[12px] border-b border-[var(--lg-border)] flex items-center justify-between">
                  <h2 className="text-[14px] font-bold text-white">
                    A continuación{upNextItems.length > 0 ? ` · ${upNextItems.length}` : ''}
                  </h2>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto liquid-glass-scrollbar p-[10px] space-y-[2px]">
                  {upNextItems.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center gap-[8px] text-white/60">
                      <ListMusic className="w-[24px] h-[24px] text-white/40" />
                      <p className="text-[13px]">No hay más pistas en la cola.</p>
                    </div>
                  ) : (
                    upNextItems.map(({ track, queuePos }) => {
                      const thumb = track.coverUrl
                        ? optimizeThumbnailUrl(track.coverUrl, 96)
                        : track.youtubeId
                          ? `https://i.ytimg.com/vi/${track.youtubeId}/mqdefault.jpg`
                          : '';
                      return (
                        <div
                          key={`fp-q-${track.id}-${queuePos}`}
                          className="group h-[54px] px-[8px] rounded-[8px] flex items-center gap-[10px] hover:bg-white/[0.08] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => handlePlayQueueTrack(track)}
                            className="min-w-0 flex-1 flex items-center gap-[10px] text-left cursor-pointer"
                          >
                            <div className="w-[40px] h-[40px] rounded-[6px] overflow-hidden bg-white/[0.08] shrink-0 flex items-center justify-center">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={track.title}
                                  referrerPolicy="no-referrer"
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <Music className="w-[14px] h-[14px] text-white/50" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-[13.5px] font-medium text-white truncate">
                                {track.title}
                              </p>
                              <p className="text-[12px] text-white/65 truncate">{track.artist}</p>
                            </div>
                          </button>
                          <span className="text-[11.5px] text-white/50 tabular-nums group-hover:hidden">
                            {fmtDur(track.duration)}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeFromQueue(queuePos)}
                            aria-label={`Quitar ${track.title}`}
                            className="hidden group-hover:flex w-[28px] h-[28px] rounded-[7px] items-center justify-center text-white/70 hover:text-white hover:bg-white/15 cursor-pointer"
                          >
                            <Trash2 className="w-[13px] h-[13px]" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
});

MochyFullPlayerOverlay.displayName = 'MochyFullPlayerOverlay';

export const MochyFullPlayer: React.FC = React.memo(() => {
  const fullPlayerOpen = useMochyStore((s) => s.fullPlayerOpen);
  if (!fullPlayerOpen) return null;
  return <MochyFullPlayerOverlay />;
});

MochyFullPlayer.displayName = 'MochyFullPlayer';
export default MochyFullPlayer;
