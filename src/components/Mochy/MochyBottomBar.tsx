import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlignLeft,
  Heart,
  ListMusic,
  Maximize2,
  MonitorSpeaker,
  Music,
  Pause,
  PenLine,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { MochySpotifyConnectMenu } from './MochySpotifyConnectMenu';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { resolveSpotifyCover, useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { formatClock, usePlaybackLoop } from '../../hooks/usePlaybackLoop';
import {
  getFallbackCoverUrl,
  isLetterboxedYouTubeCover,
  optimizeThumbnailUrl,
} from '../../utils/coverUrlUpgrade';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * MochyBottomBar — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/pill.rs` + `volume.rs`.
 * - Altura fija `68px`, fondo `#101012`, radio `12px`, borde `rgba(255,255,255,0.06)`, padding X `14px`.
 * - 3 zonas exactas (`grow 3` / `grow 4` / `grow 3`):
 *   - Izquierda: Chip de portada `44×44px` (`radius 8px`) + título `13.5px` + artista `12px` + Me gusta `32×32px`.
 *   - Centro: Transporte (`28/30/34/30/28px`) con punto `#e4e4e7` en modos activos + seekbar `3px → 5px` + tiempos `11px`.
 *   - Derecha: Creador de letras, Letras, Cola, Volumen horizontal compacto y Expandir Full Player.
 */
export const MochyBottomBar: React.FC = React.memo(() => {
  const { rightPane, toggleRightPane, setFullPlayerOpen, setLyricsEditorOpen } = useMochyStore(
    useShallow((s) => ({
      rightPane: s.rightPane,
      toggleRightPane: s.toggleRightPane,
      setFullPlayerOpen: s.setFullPlayerOpen,
      setLyricsEditorOpen: s.setLyricsEditorOpen,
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

  const [connectMenuOpen, setConnectMenuOpen] = useState(false);
  const connectAnchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!connectMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (connectAnchorRef.current && !connectAnchorRef.current.contains(e.target as Node)) {
        setConnectMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [connectMenuOpen]);

  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack, activeMusicPlatform });
  const hasSong = Boolean(currentTrack);
  const isBuffering =
    playbackStatus === 'loading' || playbackStatus === 'searching' || playbackStatus === 'retrying';
  const effectiveDuration = duration > 0 ? duration : currentTrack?.duration || 0;

  // Refs GPU-directos para actualizar el seekbar y tiempo a 60fps sin re-renderizar React
  const seekBarRef = useRef<HTMLDivElement>(null);
  const seekFillRef = useRef<HTMLDivElement>(null);
  const posLabelRef = useRef<HTMLSpanElement>(null);
  const draggingSeekRef = useRef(false);
  const dragRatioRef = useRef(0);
  const durationRef = useRef(effectiveDuration);
  useEffect(() => {
    durationRef.current = effectiveDuration;
  }, [effectiveDuration]);

  const [isSeeking, setIsSeeking] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  const [coverOverride, setCoverOverride] = useState<string | null>(null);

  const rawCover =
    currentTrack?.coverUrl ||
    (currentTrack?.sourceType === 'spotify' ? resolveSpotifyCover(currentTrack) : '') ||
    (currentTrack?.youtubeId ? `https://i.ytimg.com/vi/${currentTrack.youtubeId}/mqdefault.jpg` : '');
  const baseCoverSrc = rawCover ? optimizeThumbnailUrl(rawCover, 120) : '';
  const coverSrc = coverOverride || baseCoverSrc;
  useEffect(() => {
    setCoverFailed(false);
    setCoverOverride(null);
  }, [baseCoverSrc]);

  usePlaybackLoop((timeSec) => {
    if (draggingSeekRef.current) return;
    const dur = durationRef.current;
    const pct = dur > 0 ? clamp01(timeSec / dur) : 0;
    if (seekFillRef.current) {
      seekFillRef.current.style.width = `${(pct * 100).toFixed(2)}%`;
    }
    if (posLabelRef.current) {
      posLabelRef.current.textContent = hasSong ? formatClock(timeSec) : '0:00';
    }
  }, isPlaying, 30);

  const commitSeekFromClientX = useCallback(
    (clientX: number, commit: boolean) => {
      const el = seekBarRef.current;
      const dur = durationRef.current;
      if (!el || dur <= 0) return;
      const rect = el.getBoundingClientRect();
      const ratio = clamp01((clientX - rect.left) / Math.max(1, rect.width));
      dragRatioRef.current = ratio;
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

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasSong || durationRef.current <= 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignorar en entornos sin captura de puntero */
    }
    draggingSeekRef.current = true;
    setIsSeeking(true);
    commitSeekFromClientX(e.clientX, false);
  };

  const handleSeekPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingSeekRef.current) return;
    commitSeekFromClientX(e.clientX, false);
  };

  const handleSeekPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingSeekRef.current) return;
    draggingSeekRef.current = false;
    setIsSeeking(false);
    commitSeekFromClientX(e.clientX, true);
  };

  // Slider de volumen horizontal estilo volume.rs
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

  return (
    <footer
      aria-label="Barra de reproducción Mochy"
      className="lg-panel h-[68px] shrink-0 w-full rounded-[12px] px-[14px] flex items-center gap-[12px] select-none overflow-hidden"
    >
      {/* 1. IZQUIERDA (grow 3): Chip pista + Me gusta */}
      <div className="flex-[3_3_0%] min-w-[160px] sm:min-w-[200px] flex items-center gap-[10px]">
        <button
          type="button"
          onClick={() => hasSong && setFullPlayerOpen(true)}
          disabled={!hasSong}
          title={hasSong ? 'Abrir reproductor completo' : undefined}
          className="min-w-0 flex items-center gap-[10px] py-[4px] pr-[8px] pl-[4px] rounded-[10px] hover:bg-[var(--lg-surface-hover)] active:scale-[0.98] transition-[transform,background-color] duration-150 cursor-pointer disabled:cursor-default disabled:hover:bg-transparent text-left"
        >
          <div className="lg-surface relative w-[44px] h-[44px] rounded-[8px] overflow-hidden shrink-0 flex items-center justify-center">
            {coverSrc && !coverFailed ? (
              <img
                src={coverSrc}
                alt={currentTrack?.title || ''}
                referrerPolicy="no-referrer"
                decoding="async"
                draggable={false}
                onError={() => {
                  const next = getFallbackCoverUrl(coverSrc, currentTrack?.youtubeId);
                  if (next && next !== coverSrc) {
                    setCoverOverride(next);
                  } else {
                    setCoverFailed(true);
                  }
                }}
                className={`w-full h-full object-cover ${
                  isLetterboxedYouTubeCover(coverSrc) ? 'scale-[1.36]' : ''
                }`}
              />
            ) : (
              <Music className="w-[16px] h-[16px] text-white/68" aria-hidden="true" />
            )}
            {isBuffering && (
              <span
                aria-hidden="true"
                className="absolute inset-0 bg-black/45 animate-pulse"
              />
            )}
          </div>

          <div className="min-w-0 flex flex-col gap-[2px]">
            <span
              className={`text-[13.5px] font-semibold truncate leading-tight ${
                hasSong ? 'text-white' : 'text-white/68'
              }`}
            >
              {currentTrack?.title || 'Sin reproducción'}
            </span>
            <span className="text-[12px] text-white/68 truncate leading-tight">
              {currentTrack?.artist || 'Elige una canción'}
            </span>
          </div>
        </button>

        <button
          type="button"
          disabled={!hasSong}
          onClick={() => currentTrack && toggleFavorite(currentTrack)}
          aria-label={isFav ? 'Quitar de Me gusta' : 'Añadir a Me gusta'}
          className={`w-[32px] h-[32px] rounded-[8px] shrink-0 flex items-center justify-center hover:bg-[var(--lg-surface-hover)] active:scale-[0.90] transition-[transform,background-color,color] duration-150 cursor-pointer disabled:opacity-35 disabled:cursor-default ${
            isFav ? 'text-[#e4e4e7]' : 'text-white/68 hover:text-white'
          }`}
        >
          <Heart className={`w-[15px] h-[15px] ${isFav ? 'fill-current' : ''}`} />
        </button>
      </div>

      {/* 2. CENTRO (grow 4): Transporte + Seekbar con tiempos */}
      <div className="flex-[4_4_0%] min-w-[200px] sm:min-w-[260px] flex flex-col items-center justify-center gap-[2px]">
        {/* Fila de transporte */}
        <div className="flex items-center gap-[8px] shrink-0">
          <button
            type="button"
            onClick={handleShuffle}
            aria-pressed={isShuffled}
            aria-label="Aleatorio"
            className={`relative w-[28px] h-[28px] rounded-[8px] flex items-center justify-center hover:bg-[var(--lg-surface-hover)] active:scale-[0.90] transition-[transform,background-color,color] duration-150 cursor-pointer ${
              isShuffled ? 'text-white' : 'text-white/68 hover:text-white'
            }`}
          >
            <Shuffle className="w-[14px] h-[14px]" />
            {isShuffled && (
              <span
                aria-hidden="true"
                className="absolute bottom-[2px] w-[3.5px] h-[3.5px] rounded-full bg-[#e4e4e7]"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => (spotifyActive ? spotifyPrev() : playPrevious())}
            aria-label="Anterior"
            className="w-[30px] h-[30px] rounded-[8px] flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.90] transition-[transform,background-color,color] duration-150 cursor-pointer"
          >
            <SkipBack className="w-[15px] h-[15px] fill-current" />
          </button>

          <button
            type="button"
            onClick={() => (spotifyActive ? spotifyToggle() : togglePlayPause())}
            aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
            className="dock-play lg-play-pill w-[34px] h-[34px] rounded-full flex items-center justify-center active:scale-[0.92] transition-[transform,background-color] duration-150 cursor-pointer"
          >
            {isPlaying ? (
              <Pause className="w-[14px] h-[14px] fill-current" />
            ) : (
              <Play className="w-[14px] h-[14px] fill-current translate-x-[0.5px]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => (spotifyActive ? spotifyNext() : playNext())}
            aria-label="Siguiente"
            className="w-[30px] h-[30px] rounded-[8px] flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.90] transition-[transform,background-color,color] duration-150 cursor-pointer"
          >
            <SkipForward className="w-[15px] h-[15px] fill-current" />
          </button>

          <button
            type="button"
            onClick={handleRepeat}
            aria-pressed={repeatMode !== 'off'}
            aria-label="Repetir"
            className={`relative w-[28px] h-[28px] rounded-[8px] flex items-center justify-center hover:bg-[var(--lg-surface-hover)] active:scale-[0.90] transition-[transform,background-color,color] duration-150 cursor-pointer ${
              repeatMode !== 'off' ? 'text-white' : 'text-white/68 hover:text-white'
            }`}
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="w-[14px] h-[14px]" />
            ) : (
              <Repeat className="w-[14px] h-[14px]" />
            )}
            {repeatMode !== 'off' && (
              <span
                aria-hidden="true"
                className="absolute bottom-[2px] w-[3.5px] h-[3.5px] rounded-full bg-[#e4e4e7]"
              />
            )}
          </button>
        </div>

        {/* Fila de Seekbar (`max-w 460px`, rail `3px -> 5px` en hover/drag) */}
        <div className="w-full max-w-[460px] flex items-center gap-[8px]">
          <span
            ref={posLabelRef}
            className="text-[11px] font-semibold font-mono tabular-nums text-white/42 shrink-0 min-w-[30px] text-right"
          >
            0:00
          </span>

          <div
            ref={seekBarRef}
            role="slider"
            tabIndex={0}
            aria-label="Progreso de reproducción"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveDuration)}
            onPointerDown={handleSeekPointerDown}
            onPointerMove={handleSeekPointerMove}
            onPointerUp={handleSeekPointerUp}
            onPointerCancel={handleSeekPointerUp}
            className="group relative flex-1 min-w-[60px] h-[14px] flex items-center cursor-pointer touch-none"
          >
            <div
              className={`w-full rounded-full bg-white/[0.14] overflow-hidden transition-[height] duration-150 ${
                isSeeking ? 'h-[5px]' : 'h-[3px] group-hover:h-[5px]'
              }`}
            >
              <div
                ref={seekFillRef}
                className="h-full bg-white/[0.92] rounded-full"
                style={{ width: '0%' }}
              />
            </div>
          </div>

          <span className="text-[11px] font-semibold font-mono tabular-nums text-white/42 shrink-0 min-w-[30px]">
            {effectiveDuration > 0 ? formatClock(effectiveDuration) : '0:00'}
          </span>
        </div>
      </div>

      {/* 3. DERECHA (grow 3): Spotify Connect, Creador de letras, Letras, Cola, Volumen, Expandir */}
      <div className="flex-[3_3_0%] min-w-[120px] sm:min-w-[180px] flex items-center justify-end gap-[4px]">
        {isSpotifyConnected && (
          <div ref={connectAnchorRef} className="relative">
            <button
              type="button"
              onClick={() => setConnectMenuOpen((v) => !v)}
              aria-expanded={connectMenuOpen}
              aria-label="Dispositivos Spotify Connect"
              title={
                spotifyConnectMode === 'sdk'
                  ? 'Spotify Connect: Aura Studio (clic para cambiar dispositivo)'
                  : spotifyConnectMode === 'youtube-fallback'
                    ? 'Reproducción directa · YT Music Bridge (clic para cambiar dispositivo)'
                    : spotifyActiveDeviceName
                      ? `Spotify Connect: ${spotifyActiveDeviceName} (clic para cambiar)`
                      : 'Dispositivos Spotify Connect'
              }
              className={`relative w-[30px] h-[30px] rounded-[8px] shrink-0 flex items-center justify-center active:scale-[0.90] transition-[transform,background-color,color] duration-150 cursor-pointer ${
                connectMenuOpen
                  ? 'lg-pill-active text-white'
                  : spotifyConnectMode === 'remote'
                    ? 'text-[#1db954] hover:bg-[var(--lg-surface-hover)]'
                    : 'text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)]'
              }`}
            >
              <MonitorSpeaker className="w-[14px] h-[14px]" />
              {spotifyConnectMode === 'sdk' && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-[3px] right-[4px] w-[5px] h-[5px] rounded-full bg-[#1db954]"
                />
              )}
              {spotifyConnectMode === 'youtube-fallback' && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-[3px] right-[4px] w-[5px] h-[5px] rounded-full bg-sky-400/90"
                />
              )}
            </button>

            {connectMenuOpen && (
              <MochySpotifyConnectMenu
                connectMode={spotifyConnectMode}
                activeDeviceId={spotifyActiveDeviceId}
                activeDeviceName={spotifyActiveDeviceName}
                fetchDevices={fetchSpotifyDevices}
                onSelectAuraStudio={transferToAuraStudio}
                onSelectDevice={transferToDevice}
                onClose={() => setConnectMenuOpen(false)}
              />
            )}
          </div>
        )}

        <button
          type="button"
          disabled={!hasSong}
          onClick={() => setLyricsEditorOpen(true)}
          aria-label="Creador y editor de letras"
          title="Creador y editor de letras"
          className="w-[30px] h-[30px] rounded-[8px] shrink-0 flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.90] transition-[transform,background-color,color] duration-150 cursor-pointer disabled:opacity-35 disabled:cursor-default"
        >
          <PenLine className="w-[14px] h-[14px]" />
        </button>

        <button
          type="button"
          onClick={() => toggleRightPane('lyrics')}
          aria-pressed={rightPane === 'lyrics'}
          aria-label="Letras"
          title="Letras"
          className={`w-[30px] h-[30px] rounded-[8px] shrink-0 flex items-center justify-center active:scale-[0.90] transition-[transform,background-color,color] duration-150 cursor-pointer ${
            rightPane === 'lyrics'
              ? 'lg-pill-active text-white'
              : 'text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)]'
          }`}
        >
          <AlignLeft className="w-[14px] h-[14px]" />
        </button>

        <button
          type="button"
          onClick={() => toggleRightPane('queue')}
          aria-pressed={rightPane === 'queue'}
          aria-label="Cola"
          title="Cola"
          className={`w-[30px] h-[30px] rounded-[8px] shrink-0 flex items-center justify-center active:scale-[0.90] transition-[transform,background-color,color] duration-150 cursor-pointer ${
            rightPane === 'queue'
              ? 'lg-pill-active text-white'
              : 'text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)]'
          }`}
        >
          <ListMusic className="w-[14px] h-[14px]" />
        </button>

        {/* Volumen horizontal compacto (`volume::mini`) */}
        <div className="hidden md:flex items-center gap-[4px] pl-[2px] pr-[4px]">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted || effectiveVolume === 0 ? 'Activar sonido' : 'Silenciar'}
            className="w-[28px] h-[28px] rounded-[8px] flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.90] transition-[transform,background-color,color] duration-150 cursor-pointer"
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
            onPointerCancel={() => setDraggingVol(false)}
            className="group w-[74px] h-[16px] flex items-center cursor-pointer touch-none"
          >
            <div
              className={`w-full rounded-full bg-white/[0.14] overflow-hidden transition-[height] duration-150 ${
                draggingVol ? 'h-[5px]' : 'h-[3px] group-hover:h-[5px]'
              }`}
            >
              <div
                className="h-full bg-white/[0.92] rounded-full"
                style={{ width: `${Math.round(effectiveVolume * 100)}%` }}
              />
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={!hasSong}
          onClick={() => setFullPlayerOpen(true)}
          aria-label="Abrir reproductor completo"
          title="Reproductor completo"
          className="w-[30px] h-[30px] rounded-[8px] shrink-0 flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.90] transition-[transform,background-color,color] duration-150 cursor-pointer disabled:opacity-35 disabled:cursor-default"
        >
          <Maximize2 className="w-[14px] h-[14px]" />
        </button>
      </div>
    </footer>
  );
});

MochyBottomBar.displayName = 'MochyBottomBar';
export default MochyBottomBar;
