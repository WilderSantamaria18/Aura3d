import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlignLeft,
  Heart,
  Info,
  Layers,
  ListMusic,
  Loader2,
  MonitorSpeaker,
  Music,
  PenLine,
  Radio,
  Repeat,
  Repeat1,
  Settings,
  Shuffle,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { glassAppearanceService } from '../../services/glassAppearanceService';
import { startMochyMixOrRadio } from '../../services/mochyMixRadioService';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { MochyIcon } from './MochyIcons';
import { MochySpotifyConnectMenu } from './MochySpotifyConnectMenu';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { resolveSpotifyCover, useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { usePlaybackLoop } from '../../hooks/usePlaybackLoop';
import { isLetterboxedYouTubeCover, optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const TOP_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/**
 * MochyTopMiniBar — Reproductor minimalista compacto superior con difuminado en el borde superior:
 *  - Muestra solo lo esencial: portada + título/artista, reproducción (Anterior, Play/Pause, Siguiente),
 *    volumen compacto y botón desplegable `···` con el resto de opciones (Me gusta, Aleatorio, Repetir,
 *    Cola, Letras, Creador de letras, Spotify Connect y Expandir).
 *  - Al salir del Reproductor de Letras, se acopla suavemente arriba con la capa de difuminado
 *    progresivo (`lg-top-window-blur`) sobre el contenido desplazable.
 */
export const MochyTopMiniBar: React.FC = React.memo(() => {
  const {
    fullPlayerOpen,
    setFullPlayerOpen,
    rightPane,
    setRightPane,
    toggleRightPane,
    setLyricsEditorOpen,
    setSongDetailsTrack,
    setRemoteModalOpen,
    setSettingsOpen,
    animationsEnabled,
  } = useMochyStore(
    useShallow((s) => ({
      fullPlayerOpen: s.fullPlayerOpen,
      setFullPlayerOpen: s.setFullPlayerOpen,
      rightPane: s.rightPane,
      setRightPane: s.setRightPane,
      toggleRightPane: s.toggleRightPane,
      setLyricsEditorOpen: s.setLyricsEditorOpen,
      setSongDetailsTrack: s.setSongDetailsTrack,
      setRemoteModalOpen: s.setRemoteModalOpen,
      setSettingsOpen: s.setSettingsOpen,
      animationsEnabled: s.animationsEnabled,
    }))
  );

  const {
    currentTrack,
    isPlaying,
    duration,
    isShuffled,
    repeatMode,
    volume,
    isMuted,
    isSpotifyConnected,
    activeMusicPlatform,
    spotifyConnectMode,
    spotifyActiveDeviceId,
    spotifyActiveDeviceName,
    playbackStatus,
    toggleShuffle,
    setRepeatMode,
    toggleFavorite,
    setVolume,
    toggleMute,
    setQueue,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      duration: s.duration,
      isShuffled: s.isShuffled,
      repeatMode: s.repeatMode,
      volume: s.volume,
      isMuted: s.isMuted,
      isSpotifyConnected: s.isSpotifyConnected,
      activeMusicPlatform: s.activeMusicPlatform,
      spotifyConnectMode: s.spotifyConnectMode,
      spotifyActiveDeviceId: s.spotifyActiveDeviceId,
      spotifyActiveDeviceName: s.spotifyActiveDeviceName,
      playbackStatus: s.playbackStatus,
      toggleShuffle: s.toggleShuffle,
      setRepeatMode: s.setRepeatMode,
      toggleFavorite: s.toggleFavorite,
      setVolume: s.setVolume,
      toggleMute: s.toggleMute,
      setQueue: s.setQueue,
    }))
  );

  const isFav = usePlayerStore((s) =>
    s.currentTrack ? s.favorites.some((t) => t.id === s.currentTrack!.id) : false
  );

  const { togglePlayPause, playNext, playPrevious, seek: engineSeek } = useAudioPlayerActions();
  const {
    togglePlayPause: spotifyToggle,
    playNext: spotifyNext,
    playPrevious: spotifyPrev,
    seek: spotifySeek,
    setSpotifyShuffle,
    setSpotifyRepeat,
    fetchSpotifyDevices,
    transferToAuraStudio,
    transferToDevice,
  } = useSpotifyActions();

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [connectMenuOpen, setConnectMenuOpen] = useState(false);
  const [mixingRadio, setMixingRadio] = useState(false);
  const menuAnchorRef = useRef<HTMLDivElement>(null);

  const handleStartMixOrRadio = async () => {
    if (!currentTrack || mixingRadio) return;
    setMixingRadio(true);
    try {
      const tracks = await startMochyMixOrRadio(currentTrack, { spotifyActive });
      if (tracks.length > 1) {
        setQueue(tracks, 0);
        setRightPane('queue');
      }
    } finally {
      setMixingRadio(false);
      setMoreMenuOpen(false);
    }
  };

  useEffect(() => {
    if (!moreMenuOpen && !connectMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuAnchorRef.current && !menuAnchorRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
        setConnectMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreMenuOpen(false);
        setConnectMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen, connectMenuOpen]);

  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack, activeMusicPlatform });
  const hasSong = Boolean(currentTrack);
  const isBuffering =
    playbackStatus === 'loading' || playbackStatus === 'searching' || playbackStatus === 'retrying';
  const effectiveDuration = duration > 0 ? duration : currentTrack?.duration || 0;

  // Línea de progreso ultrafina actualizada a 60fps sin re-renders de React (interactiva para adelantar/retroceder)
  const seekBarRef = useRef<HTMLDivElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const draggingSeekRef = useRef(false);
  const durationRef = useRef(effectiveDuration);
  useEffect(() => {
    durationRef.current = effectiveDuration;
  }, [effectiveDuration]);

  const [failedCoverSrc, setFailedCoverSrc] = useState<string>('');
  const rawCover =
    currentTrack?.coverUrl ||
    (currentTrack?.sourceType === 'spotify' ? resolveSpotifyCover(currentTrack) : '') ||
    (currentTrack?.youtubeId
      ? `https://i.ytimg.com/vi/${currentTrack.youtubeId}/mqdefault.jpg`
      : '');
  const coverUrl = rawCover ? optimizeThumbnailUrl(rawCover, 96) : '';
  const coverFailed = Boolean(coverUrl) && failedCoverSrc === coverUrl;
  const needsCrop = isLetterboxedYouTubeCover(coverUrl);

  const handlePlaybackTick = useCallback((timeSec: number) => {
    if (draggingSeekRef.current) return;
    const dur = durationRef.current;
    const pct = dur > 0 ? clamp01(timeSec / dur) : 0;
    if (progressFillRef.current) {
      progressFillRef.current.style.width = `${(pct * 100).toFixed(2)}%`;
    }
  }, []);

  const commitSeekFromClientX = useCallback(
    (clientX: number, commit: boolean) => {
      const el = seekBarRef.current;
      const dur = durationRef.current;
      if (!el || dur <= 0) return;
      const rect = el.getBoundingClientRect();
      const ratio = clamp01((clientX - rect.left) / Math.max(1, rect.width));
      if (progressFillRef.current) {
        progressFillRef.current.style.width = `${(ratio * 100).toFixed(2)}%`;
      }
      if (commit) {
        const targetSec = ratio * dur;
        if (spotifyActive) void spotifySeek(Math.round(targetSec * 1000));
        else engineSeek(targetSec);
      }
    },
    [spotifyActive, spotifySeek, engineSeek]
  );

  usePlaybackLoop(handlePlaybackTick, isPlaying && !fullPlayerOpen, 30);

  // Slider de volumen compacto
  const volBarRef = useRef<HTMLDivElement>(null);
  const [draggingVol, setDraggingVol] = useState(false);
  const effectiveVolume = isMuted ? 0 : clamp01(volume);

  const updateVolumeFromClientX = useCallback(
    (clientX: number) => {
      const el = volBarRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const next = clamp01((clientX - rect.left) / Math.max(1, rect.width));
      setVolume(next);
    },
    [setVolume]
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

  const visible = !fullPlayerOpen;

  return (
    <AnimatePresence initial={false}>
      {visible && (
        <motion.header
          key="mochy-top-mini-bar"
          aria-label="Reproductor minimalista superior"
          initial={animationsEnabled ? { opacity: 0, y: -20 } : false}
          animate={{
            opacity: 1,
            y: 0,
            transition: {
              duration: animationsEnabled ? 0.42 : 0,
              delay: animationsEnabled ? 0.06 : 0,
              ease: TOP_EASE,
            },
          }}
          exit={
            animationsEnabled
              ? {
                  opacity: 0,
                  y: -16,
                  transition: { duration: 0.24, ease: TOP_EASE },
                }
              : undefined
          }
          className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[82px] flex items-start justify-center pt-[4px] px-[clamp(10px,1.5vw,20px)]"
        >
          {/* Difuminado progresivo superior estilo Mochy (3 capas reales sin corte duro) */}
          <div aria-hidden="true" className="lg-top-window-blur">
            <div className="lg-top-blur-layer-strong" />
            <div className="lg-top-blur-layer-mid" />
            <div className="lg-top-blur-scrim" />
          </div>

          {/* Cápsula minimalista acoplada al borde superior: Portada · Reproducción · Volumen · Menú */}
          <motion.div
            initial={animationsEnabled ? { scale: 0.96 } : false}
            animate={{
              scale: 1,
              transition: { duration: animationsEnabled ? 0.36 : 0, ease: TOP_EASE },
            }}
            exit={
              animationsEnabled
                ? { scale: 0.96, transition: { duration: 0.18, ease: TOP_EASE } }
                : undefined
            }
            className="lg-top-mini-pill lg-no-drag pointer-events-auto relative h-[36px] w-full max-w-[clamp(280px,42vw,452px)] rounded-full px-[5px] pr-[8px] flex items-center gap-[6px] select-none"
          >
            {/* 1. Portada + Título/Artista (abre el reproductor de letras) */}
            <button
              type="button"
              disabled={!hasSong}
              onClick={() => hasSong && setFullPlayerOpen(true)}
              title={hasSong ? 'Abrir reproductor de letras' : undefined}
              className="min-w-0 flex-1 flex items-center gap-[7px] py-[2px] pr-[4px] rounded-full hover:bg-white/[0.06] active:scale-[0.98] transition-[transform,background-color] duration-150 cursor-pointer disabled:cursor-default disabled:hover:bg-transparent text-left"
            >
              <span className="lg-surface relative w-[26px] h-[26px] rounded-full overflow-hidden shrink-0 flex items-center justify-center">
                {coverUrl && !coverFailed ? (
                  <img
                    src={coverUrl}
                    alt={currentTrack?.title || ''}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    draggable={false}
                    onError={() => setFailedCoverSrc(coverUrl)}
                    className={`w-full h-full object-cover ${needsCrop ? 'scale-[1.36]' : ''}`}
                  />
                ) : (
                  <Music className="w-[13px] h-[13px] text-white/60" aria-hidden="true" />
                )}
                {isBuffering && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 bg-black/45 animate-pulse"
                  />
                )}
              </span>

              <span className="min-w-0 flex flex-col">
                <span
                  className={`text-[12px] font-semibold truncate leading-tight ${
                    hasSong ? 'text-white' : 'text-white/65'
                  }`}
                >
                  {currentTrack?.title || 'Sin reproducción'}
                </span>
                <span className="text-[10.5px] text-white/55 truncate leading-tight">
                  {currentTrack?.artist || 'Elige una canción'}
                </span>
              </span>
            </button>

            {/* 2. Controles de reproducción esenciales (transparentes) */}
            <div className="flex items-center gap-[1px] shrink-0">
              <button
                type="button"
                onClick={() => (spotifyActive ? void spotifyPrev() : playPrevious())}
                aria-label="Anterior"
                className="w-[24px] h-[24px] rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.1] active:scale-[0.88] transition-[transform,background-color,color] duration-150 cursor-pointer"
              >
                <MochyIcon name="prev" size={11.5} />
              </button>

              <button
                type="button"
                onClick={() => (spotifyActive ? void spotifyToggle() : togglePlayPause())}
                aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                className="dock-play w-[26px] h-[26px] rounded-full flex items-center justify-center text-white hover:bg-white/[0.14] active:scale-[0.90] transition-[transform,background-color] duration-150 cursor-pointer"
              >
                <MochyIcon name={isPlaying ? 'pause' : 'play'} size={12.5} />
              </button>

              <button
                type="button"
                onClick={() => (spotifyActive ? void spotifyNext() : playNext())}
                aria-label="Siguiente"
                className="w-[24px] h-[24px] rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.1] active:scale-[0.88] transition-[transform,background-color,color] duration-150 cursor-pointer"
              >
                <MochyIcon name="next" size={11.5} />
              </button>
            </div>

            {/* 3. Volumen compacto */}
            <div className="hidden sm:flex items-center gap-[4px] shrink-0 pl-[2px]">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted || effectiveVolume === 0 ? 'Activar sonido' : 'Silenciar'}
                className="w-[26px] h-[26px] rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/[0.1] active:scale-[0.88] transition-[transform,background-color,color] duration-150 cursor-pointer"
              >
                {isMuted || effectiveVolume === 0 ? (
                  <VolumeX className="w-[13.5px] h-[13.5px]" />
                ) : (
                  <Volume2 className="w-[13.5px] h-[13.5px]" />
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
                  if (draggingVol) updateVolumeFromClientX(e.clientX);
                }}
                onPointerUp={() => setDraggingVol(false)}
                className="group relative w-[52px] h-[16px] flex items-center cursor-pointer touch-none"
              >
                <div
                  className={`w-full rounded-full bg-white/[0.16] overflow-hidden transition-[height] duration-150 ${
                    draggingVol ? 'h-[5px]' : 'h-[3px] group-hover:h-[4.5px]'
                  }`}
                >
                  <div
                    style={{ width: `${(effectiveVolume * 100).toFixed(1)}%` }}
                    className="h-full bg-[#e4e4e7] rounded-full"
                  />
                </div>
              </div>
            </div>

            {/* 4. Menú desplegable `···` con Cola, Letras, Aleatorio, Repetir, Me gusta, Spotify Connect y Expandir */}
            <div ref={menuAnchorRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  setConnectMenuOpen(false);
                  setMoreMenuOpen((v) => !v);
                }}
                aria-haspopup="menu"
                aria-expanded={moreMenuOpen}
                aria-label="Más opciones del reproductor"
                title="Más opciones"
                className={`w-[28px] h-[28px] rounded-full flex items-center justify-center active:scale-[0.88] transition-[transform,background-color,color] duration-150 cursor-pointer ${
                  moreMenuOpen || connectMenuOpen
                    ? 'bg-white/[0.16] text-white'
                    : 'text-white/70 hover:text-white hover:bg-white/[0.1]'
                }`}
              >
                <MochyIcon name="more" size={14} />
              </button>

              <AnimatePresence>
                {moreMenuOpen && (
                  <motion.div
                    key="top-mini-more-menu"
                    role="menu"
                    aria-label="Opciones del reproductor"
                    initial={animationsEnabled ? { opacity: 0, y: -6, scale: 0.96 } : false}
                    animate={{
                      opacity: 1,
                      y: 0,
                      scale: 1,
                      transition: { duration: animationsEnabled ? 0.16 : 0, ease: TOP_EASE },
                    }}
                    exit={
                      animationsEnabled
                        ? { opacity: 0, y: -6, scale: 0.96, transition: { duration: 0.12 } }
                        : undefined
                    }
                    className="lg-fp-sheet absolute right-0 top-[38px] z-50 w-[224px] rounded-[13px] p-[5px] flex flex-col gap-[2px] text-white shadow-[0_18px_40px_rgba(0,0,0,0.55)]"
                  >
                    {hasSong && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setFullPlayerOpen(true);
                        }}
                        className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer"
                      >
                        <span className="flex items-center gap-[9px]">
                          <MochyIcon name="expand" size={13} className="text-white/70" />
                          <span>Reproductor de letras</span>
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        toggleRightPane('queue');
                        setMoreMenuOpen(false);
                      }}
                      className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer"
                    >
                      <span className="flex items-center gap-[9px]">
                        <ListMusic className="w-[14px] h-[14px] text-white/70" />
                        <span>Cola de reproducción</span>
                      </span>
                      {rightPane === 'queue' && (
                        <span className="w-[6px] h-[6px] rounded-full bg-[#e4e4e7]" />
                      )}
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        toggleRightPane('lyrics');
                        setMoreMenuOpen(false);
                      }}
                      className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer"
                    >
                      <span className="flex items-center gap-[9px]">
                        <AlignLeft className="w-[14px] h-[14px] text-white/70" />
                        <span>Panel de letras</span>
                      </span>
                      {rightPane === 'lyrics' && (
                        <span className="w-[6px] h-[6px] rounded-full bg-[#e4e4e7]" />
                      )}
                    </button>

                    {hasSong && (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={mixingRadio}
                        onClick={() => void handleStartMixOrRadio()}
                        className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer disabled:opacity-45"
                      >
                        <span className="flex items-center gap-[9px]">
                          {mixingRadio ? (
                            <Loader2 className="w-[14px] h-[14px] text-white/70 animate-spin" />
                          ) : (
                            <Radio className="w-[14px] h-[14px] text-white/70" />
                          )}
                          <span>{spotifyActive ? 'Iniciar radio' : 'Mixear'}</span>
                        </span>
                      </button>
                    )}

                    <div className="my-[3px] h-px bg-white/[0.08]" />

                    {hasSong && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          if (currentTrack) toggleFavorite(currentTrack);
                          setMoreMenuOpen(false);
                        }}
                        className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer"
                      >
                        <span className="flex items-center gap-[9px]">
                          <Heart
                            className={`w-[14px] h-[14px] ${
                              isFav ? 'fill-current text-white' : 'text-white/70'
                            }`}
                          />
                          <span>{isFav ? 'Quitar de Me gusta' : 'Añadir a Me gusta'}</span>
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleShuffle}
                      className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer"
                    >
                      <span className="flex items-center gap-[9px]">
                        <Shuffle className="w-[14px] h-[14px] text-white/70" />
                        <span>Aleatorio</span>
                      </span>
                      <span className="text-[11px] text-white/55">
                        {isShuffled ? 'On' : 'Off'}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleRepeat}
                      className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer"
                    >
                      <span className="flex items-center gap-[9px]">
                        {repeatMode === 'one' ? (
                          <Repeat1 className="w-[14px] h-[14px] text-white/70" />
                        ) : (
                          <Repeat className="w-[14px] h-[14px] text-white/70" />
                        )}
                        <span>Repetir</span>
                      </span>
                      <span className="text-[11px] text-white/55">
                        {repeatMode === 'one' ? '1' : repeatMode === 'all' ? 'Todo' : 'Off'}
                      </span>
                    </button>

                    {isSpotifyConnected && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setConnectMenuOpen(true);
                        }}
                        className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer"
                      >
                        <span className="flex items-center gap-[9px]">
                          <MonitorSpeaker className="w-[14px] h-[14px] text-emerald-400" />
                          <span>Dispositivos Spotify</span>
                        </span>
                      </button>
                    )}

                    {hasSong && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          if (currentTrack) setSongDetailsTrack(currentTrack);
                          setMoreMenuOpen(false);
                        }}
                        className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer"
                      >
                        <span className="flex items-center gap-[9px]">
                          <Info className="w-[14px] h-[14px] text-white/70" />
                          <span>Detalles de la canción</span>
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setRemoteModalOpen(true);
                      }}
                      className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer"
                    >
                      <span className="flex items-center gap-[9px]">
                        <Smartphone className="w-[14px] h-[14px] text-white/70" />
                        <span>Control remoto LAN</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setLyricsEditorOpen(true);
                      }}
                      className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer"
                    >
                      <span className="flex items-center gap-[9px]">
                        <PenLine className="w-[14px] h-[14px] text-white/70" />
                        <span>Creador de letras</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setFullPlayerOpen(false);
                        setSettingsOpen(false);
                        glassAppearanceService.update({ uiStyle: 'liner' });
                      }}
                      className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer"
                    >
                      <span className="flex items-center gap-[9px]">
                        <Layers className="w-[14px] h-[14px] text-white/70" />
                        <span>Cambiar a Liner</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setSettingsOpen(true);
                      }}
                      className="h-[34px] px-[10px] rounded-[8px] flex items-center justify-between text-[12.5px] font-medium text-white/90 hover:bg-white/[0.09] cursor-pointer"
                    >
                      <span className="flex items-center gap-[9px]">
                        <Settings className="w-[14px] h-[14px] text-white/70" />
                        <span>Ajustes</span>
                      </span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              {connectMenuOpen && isSpotifyConnected && (
                <MochySpotifyConnectMenu
                  placement="down"
                  activeDeviceId={spotifyActiveDeviceId}
                  activeDeviceName={spotifyActiveDeviceName}
                  connectMode={spotifyConnectMode}
                  fetchDevices={fetchSpotifyDevices}
                  onSelectAuraStudio={async () => {
                    const ok = await transferToAuraStudio();
                    setConnectMenuOpen(false);
                    return ok;
                  }}
                  onSelectDevice={async (deviceId, deviceName) => {
                    const ok = await transferToDevice(deviceId, deviceName);
                    setConnectMenuOpen(false);
                    return ok;
                  }}
                  onClose={() => setConnectMenuOpen(false)}
                />
              )}
            </div>

            {/* Línea de progreso ultrafina e interactiva en el borde inferior de la cápsula */}
            <div
              ref={seekBarRef}
              role="slider"
              tabIndex={hasSong && effectiveDuration > 0 ? 0 : -1}
              aria-label="Posición de reproducción"
              aria-valuemin={0}
              aria-valuemax={Math.round(effectiveDuration)}
              onPointerDown={(e) => {
                if (!hasSong || durationRef.current <= 0) return;
                e.stopPropagation();
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  /* ignorar en entornos sin captura de puntero */
                }
                draggingSeekRef.current = true;
                commitSeekFromClientX(e.clientX, false);
              }}
              onPointerMove={(e) => {
                if (!draggingSeekRef.current) return;
                commitSeekFromClientX(e.clientX, false);
              }}
              onPointerUp={(e) => {
                if (!draggingSeekRef.current) return;
                draggingSeekRef.current = false;
                commitSeekFromClientX(e.clientX, true);
              }}
              onPointerCancel={(e) => {
                if (!draggingSeekRef.current) return;
                draggingSeekRef.current = false;
                commitSeekFromClientX(e.clientX, true);
              }}
              className="pointer-events-auto absolute inset-x-[16px] bottom-0 h-[8px] flex items-end cursor-pointer touch-none"
            >
              <div className="w-full h-[2px] bg-white/[0.07] rounded-full overflow-hidden">
                <div
                  ref={progressFillRef}
                  style={{ width: '0%' }}
                  className="h-full bg-white/75 rounded-full"
                />
              </div>
            </div>
          </motion.div>
        </motion.header>
      )}
    </AnimatePresence>
  );
});

MochyTopMiniBar.displayName = 'MochyTopMiniBar';
export default MochyTopMiniBar;
