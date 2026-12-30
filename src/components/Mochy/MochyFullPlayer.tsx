import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { ListMusic, Music, Trash2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { MochyAmbientBackdrop } from './MochyAmbientBackdrop';
import { MochyAnimatedCover } from './MochyAnimatedCover';
import { MochyEdgeBackdrop } from './MochyEdgeBackdrop';
import { MochyLyricsStage } from './MochyLyricsStage';
import { MochyLyricsSourceMenu } from './MochyLyricsSourceMenu';
import { MochyPlayerSheet } from './MochyPlayerSheet';
import {
  MochyBottomCornerStack,
  MochySeekLine,
  MochyTimeRow,
  MochyTopCornerBar,
  MochyTransportRow,
} from './MochyPlayerControls';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { resolveSpotifyCover, useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { formatClock, usePlaybackLoop } from '../../hooks/usePlaybackLoop';
import { useLyrics } from '../../hooks/useLyrics';
import { lyricsOutputDelayService } from '../../services/lyricsOutputDelayService';
import { startMochyMixOrRadio } from '../../services/mochyMixRadioService';
import { forceHideYouTubeVideoPortal } from '../Player/GlobalYouTubePlayer';
import { SharedInlineYouTubeVideo } from '../Player/SharedInlineYouTubeVideo';
import { AudioEngine } from '../../services/audioEngine';
import { positionClock } from '../../services/playbackClock';
import { useAestheticStore } from '../../stores/aestheticStore';
import { getFallbackCoverUrl, optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import { useResolvedArtwork } from '../../services/artworkResolverCache';
import type { Track } from '../../types/audio';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const subscribeLyricsDelay = (cb: () => void) => lyricsOutputDelayService.subscribe(cb);
const getLyricsDelaySnapshot = () => lyricsOutputDelayService.getOffsetForDevice();
const getLyricsDelayServerSnapshot = () => 0;

type RightPanelMode = 'lyrics' | 'queue' | 'none';
type CornerPopover = 'none' | 'more' | 'lyrics';

const CONTROLS_IDLE_MS = 1600;
const MOCHY_EDGE_VIDEO_MASK =
  'linear-gradient(to right, #000 0%, #000 84%, transparent 100%), linear-gradient(to bottom, #000 0%, #000 86%, transparent 100%)';

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * MochyFullPlayer — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/player.rs`
 * + `player_square.rs` + `volume.rs`:
 *  - Fase 3 activa: Modo `Square` exacto (`LYRICS_FROM = 54.5%`, `SIDE_FRAC = 60%` / `HEIGHT_FRAC = 50%`,
 *    `RADIUS = 16px`, sombra `0 18px 44px rgba(0,0,0,0.42)`, `SHADE = 24%`, tiempos arriba de seekbar,
 *    píldora hover `white/9%` con `15.5px bold` + `Artista — Álbum` `14px white/68%`, transporte sin disco
 *    blanco sólido auto-ocultable tras `1.6s`, y columna vertical de discos de esquina con volumen desplegable).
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
    setSettingsOpen,
    openArtist,
    setTab,
    glassPreset,
    glassIntensity,
    animatedCoversEnabled,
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
      setSettingsOpen: s.setSettingsOpen,
      openArtist: s.openArtist,
      setTab: s.setTab,
      glassPreset: s.glassPreset,
      glassIntensity: s.glassIntensity,
      animatedCoversEnabled: s.animatedCoversEnabled,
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
    activeMusicPlatform,
    lyricsOffset,
    sleepTimerMinutes,
    effectiveTier,
    adjustLyricsOffset,
    setLyricsOffset,
    setSleepTimer,
    toggleShuffle,
    setRepeatMode,
    toggleFavorite,
    setVolume,
    setQueue,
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
      activeMusicPlatform: s.activeMusicPlatform,
      lyricsOffset: s.lyricsOffset,
      sleepTimerMinutes: s.sleepTimerMinutes,
      effectiveTier: s.effectiveTier,
      adjustLyricsOffset: s.adjustLyricsOffset,
      setLyricsOffset: s.setLyricsOffset,
      setSleepTimer: s.setSleepTimer,
      toggleShuffle: s.toggleShuffle,
      setRepeatMode: s.setRepeatMode,
      toggleFavorite: s.toggleFavorite,
      setVolume: s.setVolume,
      setQueue: s.setQueue,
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
    isSpotifyDjActive,
  } = useSpotifyActions();

  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack, activeMusicPlatform });
  const djManagesQueue = spotifyActive && isSpotifyDjActive;
  const canShowYouTubeVideo = Boolean(!spotifyActive && currentTrack?.youtubeId);
  const isPresent = useIsPresent();
  const [closing, setClosing] = useState(false);
  const isExiting = closing || !isPresent;
  const [showVideo, setShowVideo] = useState(false);
  const [mixingRadio, setMixingRadio] = useState(false);
  const [rightMode, setRightMode] = useState<RightPanelMode>('lyrics');

  const handleStartMixOrRadio = useCallback(async () => {
    if (!currentTrack || mixingRadio) return;
    setMixingRadio(true);
    try {
      const tracks = await startMochyMixOrRadio(currentTrack, { spotifyActive });
      if (tracks.length > 1) {
        setQueue(tracks, 0);
        setRightMode('queue');
      }
    } finally {
      setMixingRadio(false);
      setOpenPopover('none');
    }
  }, [currentTrack, mixingRadio, spotifyActive, setQueue]);
  const [nearInfo, setNearInfo] = useState(false);
  const [nearCorners, setNearCorners] = useState(false);
  const [controlsAwake, setControlsAwake] = useState(true);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [openPopover, setOpenPopover] = useState<CornerPopover>('none');
  const [isOsFullscreen, setIsOsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const cornerMenuRef = useRef<HTMLDivElement>(null);
  const idleTimerRef = useRef<number | null>(null);
  const lastPointerMoveTsRef = useRef(0);
  const lastNearCornersRef = useRef(false);

  const scheduleIdleHide = useCallback(() => {
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      setControlsAwake(false);
    }, CONTROLS_IDLE_MS);
  }, []);

  const wakeControls = useCallback(() => {
    setControlsAwake(true);
    scheduleIdleHide();
  }, [scheduleIdleHide]);

  // Iniciar el auto-ocultamiento (`1.6s`) al abrir el reproductor, al empezar a reproducir o al entrar en pantalla completa
  useEffect(() => {
    scheduleIdleHide();
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [scheduleIdleHide, isOsFullscreen, isPlaying]);

  const handleStagePointerMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const now = performance.now();
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 720;
      const x = e.clientX;
      const y = e.clientY;
      const inCornerZone =
        (x < 148 && y < 100) || (x > w - 220 && y > h - 260) || (x > w - 160 && y < 100);
      if (inCornerZone !== lastNearCornersRef.current) {
        lastNearCornersRef.current = inCornerZone;
        setNearCorners(inCornerZone);
      }
      if (now - lastPointerMoveTsRef.current >= 100) {
        lastPointerMoveTsRef.current = now;
        wakeControls();
      }
    },
    [wakeControls]
  );

  // Sincronizar estado de pantalla completa del OS
  useEffect(() => {
    const onFsChange = () => {
      setIsOsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleOsFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, []);

  // Cerrar popover al hacer clic fuera
  useEffect(() => {
    if (openPopover === 'none') return;
    const onPointerDown = (e: PointerEvent) => {
      if (cornerMenuRef.current && !cornerMenuRef.current.contains(e.target as Node)) {
        setOpenPopover('none');
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [openPopover]);

  const requestClose = useCallback(
    (afterClose?: () => void) => {
      setClosing(true);
      setOpenPopover('none');
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
      // Garantizar continuidad de audio y liberar el portal fijo negro sobre Home/Collections al instante
      try {
        const audioTime = AudioEngine.getInstance().getCurrentTime();
        if (Number.isFinite(audioTime) && audioTime >= 0) {
          positionClock.syncSeconds(audioTime, usePlayerStore.getState().isPlaying);
        }
      } catch {
        /* ignorar */
      }
      forceHideYouTubeVideoPortal();
      useAestheticStore.getState().setYouTubeVideoVisible(false);
      setFullPlayerOpen(false);
      afterClose?.();
    },
    [setFullPlayerOpen]
  );

  // Cerrar popover o reproductor con Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || lyricsEditorOpen || settingsOpen) return;
      if (openPopover !== 'none') {
        setOpenPopover('none');
        return;
      }
      requestClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lyricsEditorOpen, settingsOpen, openPopover, requestClose]);

  const spotifyFallbackCover =
    currentTrack?.sourceType === 'spotify' ? resolveSpotifyCover(currentTrack) : '';
  const artwork = useResolvedArtwork(currentTrack, spotifyFallbackCover);
  const hqCover = artwork.url;

  // Seekbar 60fps ref-driven
  const effectiveDuration = duration > 0 ? duration : currentTrack?.duration || 0;
  const seekBarRef = useRef<HTMLDivElement>(null);
  const seekFillRef = useRef<HTMLDivElement>(null);
  const posLabelRef = useRef<HTMLSpanElement>(null);
  const draggingSeekRef = useRef(false);
  const lastPosTextRef = useRef('0:00');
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
      seekFillRef.current.style.transform = `scaleX(${pct.toFixed(4)})`;
    }
    if (posLabelRef.current) {
      const nextText = formatClock(timeSec);
      if (nextText !== lastPosTextRef.current) {
        lastPosTextRef.current = nextText;
        posLabelRef.current.textContent = nextText;
      }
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
        seekFillRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
      }
      if (posLabelRef.current) {
        const nextText = formatClock(targetSec);
        if (nextText !== lastPosTextRef.current) {
          lastPosTextRef.current = nextText;
          posLabelRef.current.textContent = nextText;
        }
      }
      if (commit) {
        if (spotifyActive) void spotifySeek(Math.round(targetSec * 1000));
        else engineSeek(targetSec);
      }
    },
    [spotifyActive, spotifySeek, engineSeek]
  );

  // Letras sincronizadas
  const {
    lyricsData,
    status: lyricsStatus,
    isLoading: lyricsLoading,
    activeLineIndex,
    lyricsSource,
    preferredProvider,
    probeSources,
    selectLyricsCandidate,
    resetToAutoProvider,
    retry: retryLyrics,
  } = useLyrics();

  const deviceDelaySec = useSyncExternalStore(
    subscribeLyricsDelay,
    getLyricsDelaySnapshot,
    getLyricsDelayServerSnapshot
  );

  const handleSeekToLyric = useCallback(
    (timeSec: number) => {
      if (!lyricsData.synced || !Number.isFinite(timeSec)) return;
      const totalOffset =
        (usePlayerStore.getState().lyricsOffset || 0) + lyricsOutputDelayService.getOffsetForDevice();
      const target = Math.max(0, timeSec - totalOffset);
      if (spotifyActive) void spotifySeek(Math.round(target * 1000));
      else engineSeek(target);
    },
    [lyricsData.synced, spotifyActive, spotifySeek, engineSeek]
  );

  // Cola para la vista Cola del Full Player
  const upNextItems = useMemo(() => {
    if (djManagesQueue) return [];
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
  }, [djManagesQueue, queue, queueIndex, currentTrack]);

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

  const handleShuffle = useCallback(() => {
    const next = !isShuffled;
    toggleShuffle();
    if (spotifyActive) void setSpotifyShuffle(next);
  }, [isShuffled, toggleShuffle, spotifyActive, setSpotifyShuffle]);

  const handleRepeat = useCallback(() => {
    const next = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
    setRepeatMode(next);
    if (spotifyActive) void setSpotifyRepeat(next);
  }, [repeatMode, setRepeatMode, spotifyActive, setSpotifyRepeat]);

  const handleGoToArtist = () => {
    if (!currentTrack?.artist) return;
    requestClose(() => openArtist({ name: currentTrack.artist, imageUrl: hqCover }));
  };

  const handleGoToAlbum = () => {
    requestClose(() => {
      if (currentTrack?.artist) {
        openArtist({ name: currentTrack.artist, imageUrl: hqCover });
      } else {
        setTab('search');
      }
    });
  };

  const isEdgeMode = playerLayout === 'edge';
  const keepShown =
    nearInfo ||
    !isPlaying ||
    isSeeking ||
    openPopover !== 'none' ||
    rightMode === 'queue' ||
    lyricsEditorOpen ||
    settingsOpen;
  const showTransport = keepShown || controlsAwake;
  const cornersVisible = keepShown || nearCorners || volumeOpen || controlsAwake;
  const hideFullscreenIdleCursor = isOsFullscreen && !cornersVisible && !showTransport;
  const videoVisibleNow = showVideo && canShowYouTubeVideo && !lyricsEditorOpen && !settingsOpen;

  // Re-sincronizar coordenadas exactas del portal YouTube 16:9 al activar vídeo, cambiar layout o pasar a IFrame
  useEffect(() => {
    if (!videoVisibleNow) return;
    const syncSlot = () => {
      window.dispatchEvent(new Event('aura:sync-yt-slot'));
      window.dispatchEvent(new Event('resize'));
    };
    const raf1 = window.requestAnimationFrame(syncSlot);
    const timer = window.setTimeout(syncSlot, 320);
    return () => {
      window.cancelAnimationFrame(raf1);
      window.clearTimeout(timer);
    };
  }, [videoVisibleNow, playerLayout, rightMode, isEdgeMode, currentTrack?.isIframePlayback]);

  const squareSubtitle = currentTrack?.album
    ? `${currentTrack.artist || 'Desconocido'} — ${currentTrack.album}`
    : currentTrack?.artist || 'Elige una canción';
  const edgeSubtitle = currentTrack?.album
    ? `${currentTrack.album} - ${currentTrack.artist || 'Desconocido'}`
    : currentTrack?.artist || 'Elige una canción';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Reproductor completo Mochy"
      tabIndex={-1}
      data-lg-preset={glassPreset}
      data-lg-intensity={glassIntensity}
      data-lg-tier={effectiveTier}
      onMouseMove={handleStagePointerMove}
      onMouseLeave={() => {
        lastNearCornersRef.current = false;
        setNearInfo(false);
        setNearCorners(false);
      }}
      className={`mochy-lg-root relative w-full h-full isolate overflow-hidden outline-none focus:outline-none focus-visible:outline-none text-white select-none bg-[#141416] ${
        hideFullscreenIdleCursor ? 'cursor-none' : ''
      } ${isExiting ? 'pointer-events-none' : ''}`}
    >
      {/* Fondo reactivo 1:1 (`warp.agsl` o `ambient.agsl`, o `VideoAmbient` calmo en modo Vídeo YT) */}
      <MochyAmbientBackdrop
        coverUrl={hqCover}
        styleMode={backdropStyle}
        paused={lyricsEditorOpen || settingsOpen}
        calm={videoVisibleNow}
      />

      {/* Sombra global del modo Square (`player_square.rs`: SHADE = 0.24) */}
      {!isEdgeMode && !videoVisibleNow && (
        <div aria-hidden="true" className="absolute inset-0 bg-black/[0.24] pointer-events-none" />
      )}

      {/* Fondo Edge-to-Edge 1:1 (`dissolve_column` + `draw_mirror` en `player.rs`) */}
      {isEdgeMode && hqCover && !videoVisibleNow && (
        <MochyEdgeBackdrop
          coverUrl={hqCover}
          title={currentTrack?.title}
          artist={currentTrack?.artist}
          album={currentTrack?.album}
          youtubeId={currentTrack?.youtubeId}
          spotifyId={currentTrack?.spotifyUri}
          animatedCoversEnabled={animatedCoversEnabled}
          paused={lyricsEditorOpen || settingsOpen || !isPlaying}
          tier={effectiveTier}
          fullBleed={rightMode === 'none'}
          isSpotify={artwork.isSpotify}
        />
      )}

      {/* ─── ESQUINA SUPERIOR IZQUIERDA (`player.rs`: 24px, 24px, close + expand) ─── */}
      <MochyTopCornerBar
        visible={cornersVisible && !isExiting}
        hideCompletely={true}
        isOsFullscreen={isOsFullscreen}
        onClose={() => requestClose()}
        onToggleFullscreen={toggleOsFullscreen}
      />

      {/* ─── ESCENARIO PRINCIPAL 1:1 (`LYRICS_FROM = 54.5%`) ─── */}
      <div className="relative z-10 w-full h-full flex flex-col lg:flex-row">
        {/* COLUMNA IZQUIERDA: 54.5% en Square (`player_square.rs`) / 47.5% en Edge (`player.rs`) */}
        <div
          onMouseEnter={() => {
            setNearInfo(true);
            wakeControls();
          }}
          onMouseMove={wakeControls}
          onMouseLeave={() => setNearInfo(false)}
          onFocusCapture={() => {
            setNearInfo(true);
            wakeControls();
          }}
          className={`relative shrink-0 flex flex-col ${
            rightMode === 'none'
              ? isEdgeMode && !videoVisibleNow
                ? 'w-full h-full items-center justify-end px-[clamp(24px,6vw,96px)] pb-[6vh] pt-[72px]'
                : 'w-full h-full items-center justify-center px-[24px]'
              : isEdgeMode
                ? videoVisibleNow
                  ? 'w-full lg:w-[47.5%] h-auto lg:h-full items-center justify-center px-[clamp(24px,3.6vw,56px)] pt-[68px] pb-[4vh]'
                  : 'w-full lg:w-[47.5%] h-auto lg:h-full items-start justify-end px-[clamp(36px,5.2vw,96px)] pb-[5.5vh] pt-[72px]'
                : 'w-full lg:w-[54.5%] h-auto lg:h-full items-center justify-center px-[24px] py-[22px]'
          }`}
        >
          {!isEdgeMode ? (
            /* ─── MODO SQUARE 1:1 (`player_square.rs`) ─── */
            <div
              style={{
                width: videoVisibleNow
                  ? 'min(660px, 90%)'
                  : 'clamp(220px, min(32.7vw, 50vh, calc(100vh - 170px)), 520px)',
              }}
              className={`flex flex-col items-center transition-transform duration-[300ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                showTransport ? '-translate-y-[10px]' : 'translate-y-0'
              }`}
            >
              {/* Tarjeta cuadrada (o 16:9 instantánea para vídeo sin transición de aspect-ratio) */}
              <div
                style={{
                  boxShadow: '0 18px 44px rgba(0, 0, 0, 0.42)',
                }}
                className={`relative w-full overflow-hidden rounded-[16px] bg-[#18181b] ring-[0.75px] ring-inset ring-white/[0.08] ${
                  videoVisibleNow ? 'aspect-video' : 'aspect-square'
                }`}
              >
                {/* Capa base: Portada con crossfade suave idéntico a Liner */}
                <div
                  className={`absolute inset-0 transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    videoVisibleNow ? 'opacity-0 pointer-events-none' : 'opacity-100'
                  }`}
                >
                  <MochyAnimatedCover
                    stillUrl={hqCover}
                    title={currentTrack?.title}
                    artist={currentTrack?.artist}
                    album={currentTrack?.album}
                    youtubeId={currentTrack?.youtubeId}
                    spotifyId={currentTrack?.spotifyUri}
                    platform={artwork.isSpotify ? 'spotify' : 'youtube'}
                    alt={currentTrack?.title || ''}
                    enabled={animatedCoversEnabled && !videoVisibleNow}
                    paused={lyricsEditorOpen || settingsOpen || !isPlaying || videoVisibleNow}
                    tier={effectiveTier}
                    className="w-full h-full"
                  />
                </div>

                {/* Capa vídeo: visualizador compartido 1:1 de Liner (zIndex 82 evita oclusión bajo z-50/stale overlays) */}
                <SharedInlineYouTubeVideo
                  active={videoVisibleNow}
                  trackId={currentTrack?.id}
                  isIframePlayback={currentTrack?.isIframePlayback}
                  zIndex={82}
                  borderRadius="16px"
                  isExiting={isExiting}
                />
              </div>

              {/* Bloque info exacto `player_square.rs::info` (`INFO_GAP = 22px`) */}
              <div className="w-full mt-[22px] flex flex-col items-center">
                {/* Tiempos ARRIBA de la seekbar con inset `clamp(6px, 4%, 18px)` */}
                <div className="w-full px-[clamp(6px,4%,18px)]">
                  <MochyTimeRow posLabelRef={posLabelRef} effectiveDuration={effectiveDuration} />
                  <MochySeekLine
                    seekBarRef={seekBarRef}
                    seekFillRef={seekFillRef}
                    effectiveDuration={effectiveDuration}
                    isSeeking={isSeeking}
                    disabled={!currentTrack || effectiveDuration <= 0}
                    onPointerDown={(e) => {
                      if (!currentTrack || durationRef.current <= 0) return;
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        /* ignorar en entornos sin captura de puntero */
                      }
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
                    className="mt-[4px]"
                  />
                </div>

                {/* Píldora hover centrada: `radius 12px`, `bg white/9%`, título `15.5px bold -0.02`, subtítulo `14px white/68%` */}
                <button
                  type="button"
                  disabled={!currentTrack?.artist}
                  onClick={handleGoToArtist}
                  className="mt-[8px] w-full px-[10px] py-[5px] rounded-[12px] hover:bg-white/[0.09] active:scale-[0.985] transition-[background-color,transform] duration-150 text-center cursor-pointer disabled:cursor-default disabled:hover:bg-transparent"
                >
                  <h1 className="text-[15.5px] font-bold tracking-[-0.02em] text-white truncate leading-snug">
                    {currentTrack?.title || 'Sin reproducción'}
                  </h1>
                  <p className="mt-[3px] text-[14px] font-normal text-white/[0.68] truncate leading-snug">
                    {squareSubtitle}
                  </p>
                </button>

                {/* Transporte `player_square.rs` (`margin-top 10px`, `opacity(controls_vis²)`, `offset(0, 10*(1-vis))`) */}
                <div
                  className={`mt-[10px] w-full mochy-fade-wrap will-change-[opacity,transform] transition-[opacity,transform] ${
                    showTransport
                      ? 'duration-[300ms] ease-[cubic-bezier(0.22,1,0.36,1)] opacity-100 translate-y-0 pointer-events-auto'
                      : 'duration-[480ms] ease-out opacity-0 translate-y-[10px] pointer-events-none'
                  }`}
                >
                  <MochyTransportRow
                    isPlaying={isPlaying}
                    isShuffled={isShuffled}
                    repeatMode={repeatMode}
                    onToggleShuffle={handleShuffle}
                    onPrev={() => (spotifyActive ? spotifyPrev() : playPrevious())}
                    onTogglePlay={() => (spotifyActive ? spotifyToggle() : togglePlayPause())}
                    onNext={() => (spotifyActive ? spotifyNext() : playNext())}
                    onCycleRepeat={handleRepeat}
                  />
                </div>
              </div>
            </div>
          ) : (
            /* ─── MODO EDGE-TO-EDGE 1:1 (`player.rs`) ─── */
            <div className="w-full max-w-[680px] flex flex-col">
              {videoVisibleNow && (
                <div
                  style={{
                    WebkitMaskImage: MOCHY_EDGE_VIDEO_MASK,
                    WebkitMaskComposite: 'source-in',
                    maskImage: MOCHY_EDGE_VIDEO_MASK,
                    maskComposite: 'intersect',
                  }}
                  className={`relative w-full aspect-video shrink-0 rounded-[16px] overflow-hidden bg-black mb-[18px] shadow-[0_18px_44px_rgba(0,0,0,0.45)] ring-[0.75px] ring-inset ring-white/[0.08] transition-opacity duration-[150ms] ease-out ${
                    isExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
                  }`}
                >
                  <SharedInlineYouTubeVideo
                    active={videoVisibleNow}
                    trackId={currentTrack?.id}
                    isIframePlayback={currentTrack?.isIframePlayback}
                    zIndex={82}
                    borderRadius="16px"
                    isExiting={isExiting}
                    maskImage={MOCHY_EDGE_VIDEO_MASK}
                    maskComposite="intersect"
                  />
                </div>
              )}

              <div
                className={`w-full transition-transform duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  showTransport ? 'translate-y-0' : 'translate-y-[58px]'
                }`}
              >
                <button
                  type="button"
                  disabled={!currentTrack?.artist}
                  onClick={handleGoToArtist}
                  className="max-w-full flex items-end gap-[10px] px-[8px] py-[4px] -mx-[8px] rounded-[12px] hover:bg-white/[0.09] active:scale-[0.985] transition-[background-color,transform] duration-150 text-left cursor-pointer disabled:cursor-default"
                >
                  <h1 className="text-[clamp(22px,2.2vw,34px)] font-bold tracking-[-0.04em] text-white truncate leading-tight">
                    {currentTrack?.title || 'Sin reproducción'}
                  </h1>
                  <span className="text-[14px] text-white/[0.65] truncate pb-[3px] shrink">
                    {edgeSubtitle}
                  </span>
                </button>

                <MochySeekLine
                  seekBarRef={seekBarRef}
                  seekFillRef={seekFillRef}
                  effectiveDuration={effectiveDuration}
                  isSeeking={isSeeking}
                  disabled={!currentTrack || effectiveDuration <= 0}
                  onPointerDown={(e) => {
                    if (!currentTrack || durationRef.current <= 0) return;
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      /* ignorar en entornos sin captura de puntero */
                    }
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
                  className="mt-[14px]"
                />
                <MochyTimeRow
                  posLabelRef={posLabelRef}
                  effectiveDuration={effectiveDuration}
                  className="mt-[4px]"
                />
              </div>

              <div
                className={`mt-[8px] w-full mochy-fade-wrap will-change-[opacity,transform] transition-[opacity,transform] ${
                  showTransport
                    ? 'duration-[300ms] ease-[cubic-bezier(0.22,1,0.36,1)] opacity-100 translate-y-0 pointer-events-auto'
                    : 'duration-[480ms] ease-out opacity-0 translate-y-[68px] pointer-events-none'
                }`}
              >
                <MochyTransportRow
                  isPlaying={isPlaying}
                  isShuffled={isShuffled}
                  repeatMode={repeatMode}
                  onToggleShuffle={handleShuffle}
                  onPrev={() => (spotifyActive ? spotifyPrev() : playPrevious())}
                  onTogglePlay={() => (spotifyActive ? spotifyToggle() : togglePlayPause())}
                  onNext={() => (spotifyActive ? spotifyNext() : playNext())}
                  onCycleRepeat={handleRepeat}
                />
              </div>
            </div>
          )}
        </div>

        {/* COLUMNA DERECHA (`LYRICS_FROM = 54.5%`, transición `swap` 300ms ±16px entre Letras y Cola) */}
        {rightMode !== 'none' && (
          <section
            aria-label={rightMode === 'lyrics' ? 'Letras en pantalla completa' : 'Cola en pantalla completa'}
            className={`relative flex-1 min-w-0 min-h-0 h-full overflow-hidden pr-[20px] ${
              isEdgeMode ? 'lg:pl-[7%]' : ''
            }`}
          >
            {/* Capa Letras */}
            <div
              aria-hidden={rightMode !== 'lyrics'}
              className={`absolute inset-0 pr-[20px] flex flex-col transition-[opacity,transform] duration-[300ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isEdgeMode ? 'lg:pl-[7%]' : ''
              } ${
                rightMode === 'lyrics'
                  ? 'opacity-100 translate-y-0 pointer-events-auto'
                  : 'opacity-0 -translate-y-[16px] pointer-events-none'
              }`}
            >
              <MochyLyricsStage
                lyricsData={lyricsData}
                status={lyricsStatus}
                isLoading={lyricsLoading}
                activeLineIndex={activeLineIndex}
                isPlaying={isPlaying}
                hasTrack={Boolean(currentTrack)}
                variant="stage"
                edgeFade={!isEdgeMode}
                followAt={isEdgeMode ? 0.34 : 0.42}
                providerCredit={lyricsSource || undefined}
                onSeekToTime={handleSeekToLyric}
                onRetry={retryLyrics}
                onOpenEditor={() => setLyricsEditorOpen(true)}
              />
            </div>

            {/* Capa Cola */}
            <div
              aria-hidden={rightMode !== 'queue'}
              className={`absolute inset-0 pr-[84px] pt-[14vh] pb-[150px] flex flex-col overflow-hidden transition-[opacity,transform] duration-[300ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isEdgeMode ? 'lg:pl-[7%]' : ''
              } ${
                rightMode === 'queue'
                  ? 'opacity-100 translate-y-0 pointer-events-auto'
                  : 'opacity-0 translate-y-[16px] pointer-events-none'
              }`}
            >
              <div className="px-[10px] pb-[12px] flex items-center justify-between">
                <h2 className="text-[15px] font-bold text-white/90">
                  A continuación{upNextItems.length > 0 ? ` · ${upNextItems.length}` : ''}
                </h2>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-[2px]">
                {upNextItems.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center gap-[8px] text-white/55 px-4">
                    {djManagesQueue && currentTrack && (
                      <div className="w-full max-w-[380px] mb-2 p-[10px] rounded-[10px] bg-white/[0.08] flex items-center gap-[10px] text-left">
                        <div className="w-[40px] h-[40px] rounded-[6px] overflow-hidden bg-white/[0.1] shrink-0 flex items-center justify-center">
                          {hqCover ? (
                            <img src={hqCover} alt={currentTrack.title} className="w-full h-full object-cover" />
                          ) : (
                            <Music className="w-[14px] h-[14px] text-white/50" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13.5px] font-medium text-white truncate">{currentTrack.title}</p>
                          <p className="text-[12px] text-white/60 truncate">{currentTrack.artist}</p>
                        </div>
                      </div>
                    )}
                    <ListMusic className="w-[24px] h-[24px] text-white/38" />
                    <p className="text-[13px]">
                      {djManagesQueue
                        ? 'DJ Fabi está gestionando la cola en Spotify'
                        : 'No hay más pistas en la cola.'}
                    </p>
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
                                onError={(e) => {
                                  const img = e.currentTarget;
                                  const next = getFallbackCoverUrl(img.currentSrc || thumb, track.youtubeId);
                                  if (next && img.src !== next) {
                                    img.src = next;
                                  } else {
                                    img.style.display = 'none';
                                  }
                                }}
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
                            <p className="text-[12px] text-white/60 truncate">{track.artist}</p>
                          </div>
                        </button>
                        <span className="text-[11.5px] text-white/48 tabular-nums group-hover:hidden">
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
          </section>
        )}
      </div>

      {/* ─── COLUMNA VERTICAL INFERIOR DERECHA (`player.rs` corner_buttons + `volume.rs`) ─── */}
      <div ref={cornerMenuRef}>
        <MochyBottomCornerStack
          visible={cornersVisible}
          hideCompletely={true}
          sleepTimerMinutes={sleepTimerMinutes}
          volume={volume}
          isMuted={isMuted}
          lyricsMenuOpen={openPopover === 'lyrics'}
          moreMenuOpen={openPopover === 'more'}
          queueOpen={rightMode === 'queue'}
          onChangeVolume={setVolume}
          onVolumeOpenChange={setVolumeOpen}
          onToggleLyricsMenu={() => {
            if (rightMode !== 'lyrics') setRightMode('lyrics');
            setOpenPopover((p) => (p === 'lyrics' ? 'none' : 'lyrics'));
          }}
          onToggleMoreMenu={() => setOpenPopover((p) => (p === 'more' ? 'none' : 'more'))}
          onToggleQueue={() => {
            setOpenPopover('none');
            setRightMode((m) => (m === 'queue' ? 'lyrics' : 'queue'));
          }}
          onClearSleep={() => setSleepTimer(0)}
        >
          {/* Hoja flotante de Fuente de Letras (`lyrics_menu.rs`, se perfecciona en Fase 6) */}
          {openPopover === 'lyrics' && (
            <MochyLyricsSourceMenu
              currentSource={lyricsSource || 'Auto'}
              preferredProvider={preferredProvider}
              lyricsOffset={lyricsOffset}
              deviceDelaySec={deviceDelaySec}
              isSynced={lyricsData.synced}
              trackKey={currentTrack?.id || ''}
              probeSources={probeSources}
              onSelectCandidate={selectLyricsCandidate}
              onResetAuto={resetToAutoProvider}
              onAdjustOffset={adjustLyricsOffset}
              onResetOffset={() => setLyricsOffset(0)}
              onRetry={retryLyrics}
              onOpenEditor={() => setLyricsEditorOpen(true)}
              onClose={() => setOpenPopover('none')}
              className="absolute bottom-[50px] right-[46px]"
            />
          )}

          {/* Hoja desplegable de 3 puntos 1:1 (`sheet.rs` — 290px) */}
          {openPopover === 'more' && (
            <MochyPlayerSheet
              hasTrack={Boolean(currentTrack)}
              hasAlbum={Boolean(currentTrack?.album)}
              hasArtist={Boolean(currentTrack?.artist)}
              isFav={isFav}
              canShowVideo={canShowYouTubeVideo}
              showVideo={showVideo}
              playerLayout={playerLayout}
              backdropStyle={backdropStyle}
              rightPanelHidden={rightMode === 'none'}
              lyricsSource={lyricsSource || 'Auto'}
              sleepTimerMinutes={sleepTimerMinutes}
              isSpotifySource={spotifyActive}
              mixingRadio={mixingRadio}
              onStartMixOrRadio={() => void handleStartMixOrRadio()}
              onToggleFav={() => {
                if (currentTrack) toggleFavorite(currentTrack);
                setOpenPopover('none');
              }}
              onToggleLayout={() => {
                setPlayerLayout(isEdgeMode ? 'square' : 'edge');
                setOpenPopover('none');
              }}
              onToggleVideo={() => {
                setShowVideo((v) => !v);
                setOpenPopover('none');
              }}
              onGoToAlbum={handleGoToAlbum}
              onGoToArtist={handleGoToArtist}
              onOpenLyricsMenu={() => {
                setRightMode('lyrics');
                setOpenPopover('lyrics');
              }}
              onToggleBackdrop={() => {
                setBackdropStyle(backdropStyle === 'ambient' ? 'warp' : 'ambient');
                setOpenPopover('none');
              }}
              onCycleSleepTimer={() => {
                const next =
                  sleepTimerMinutes === 0
                    ? 15
                    : sleepTimerMinutes === 15
                      ? 30
                      : sleepTimerMinutes === 30
                        ? 60
                        : 0;
                setSleepTimer(next);
              }}
              onToggleRightPanel={() => {
                setRightMode((m) => (m === 'none' ? 'lyrics' : 'none'));
                setOpenPopover('none');
              }}
              onOpenLyricsEditor={() => {
                setOpenPopover('none');
                setLyricsEditorOpen(true);
              }}
              onOpenSettings={() => {
                setOpenPopover('none');
                setSettingsOpen(true);
              }}
            />
          )}
        </MochyBottomCornerStack>
      </div>
    </div>
  );
});

MochyFullPlayerOverlay.displayName = 'MochyFullPlayerOverlay';

const FULL_OPEN_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const FULL_CLOSE_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const MochyFullPlayer: React.FC = React.memo(() => {
  const { fullPlayerOpen, animationsEnabled } = useMochyStore(
    useShallow((s) => ({
      fullPlayerOpen: s.fullPlayerOpen,
      animationsEnabled: s.animationsEnabled,
    }))
  );

  const handleExitComplete = useCallback(() => {
    forceHideYouTubeVideoPortal();
    useAestheticStore.getState().setYouTubeVideoVisible(false);
  }, []);

  return (
    <AnimatePresence mode="wait" initial={false} onExitComplete={handleExitComplete}>
      {fullPlayerOpen && (
        <motion.div
          key="mochy-full-player-stage"
          initial={animationsEnabled ? { opacity: 0, scale: 0.97, y: 18 } : false}
          animate={{
            opacity: 1,
            scale: 1,
            y: 0,
            transition: {
              duration: animationsEnabled ? 0.28 : 0,
              ease: FULL_OPEN_EASE,
            },
          }}
          exit={
            animationsEnabled
              ? {
                  opacity: 0,
                  scale: 0.97,
                  y: 18,
                  transition: { duration: 0.24, ease: FULL_CLOSE_EASE },
                }
              : undefined
          }
          style={{
            willChange: animationsEnabled ? 'transform, opacity' : 'auto',
            pointerEvents: fullPlayerOpen ? 'auto' : 'none',
          }}
          className="fixed inset-0 z-50 overflow-hidden"
        >
          <MochyFullPlayerOverlay />
        </motion.div>
      )}
    </AnimatePresence>
  );
});

MochyFullPlayer.displayName = 'MochyFullPlayer';
export default MochyFullPlayer;
