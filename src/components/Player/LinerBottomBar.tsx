import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { fetchSimilarTracksForSeed } from '../../services/linerRadioService';
import { positionClock } from '../../services/playbackClock';
import { CrossfadeCover } from './CrossfadeCover';
import { VolumeControl } from './VolumeControl';
import { LinerAudioFxPopover } from '../Liner/LinerAudioFxPopover';
import { toggleLinerFullscreen } from '../Liner/LinerStageView';

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * LinerBottomBar — Port 1:1 de `tryliner/desktop/src/features/player/ui/MiniPlayer.tsx`.
 *
 * Estructura exacta:
 * - Contenedor `h-[66px] w-full rounded-[14px] bg-[#0a0a0a]` (sin borde, sobre `#000000`)
 * - Grilla de 3 columnas `grid-cols-[280px_minmax(0,1fr)_280px]`
 * - Izquierda: carátula `50×50px rounded-[8px]`, título `15px`, artista `13px text-white/45`, corazón `#dcf4ca`
 * - Centro: Shuffle (punto 3.5px) · Prev · Play/Pause `34×34px bg-[#dcf4ca] text-[#10140d]` · Next · Repeat
 *           + Timeline delgado `max-w-[460px]` con relleno `#dcf4ca`
 * - Derecha: Stats para Nerds, Cola (`RightDrawer`), Volumen perceptual y Ajustes
 */
export const LinerBottomBar: React.FC = React.memo(() => {
  const {
    currentTrack,
    isPlaying,
    duration,
    currentTime,
    isShuffled,
    repeatMode,
    isSpotifyConnected,
    isSidebarOpen,
    toggleShuffle,
    setRepeatMode,
    toggleFavorite,
    setSidebarOpen,
    setMiniPlayerOpen,
    setQueue,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      duration: s.duration,
      currentTime: s.currentTime,
      isShuffled: s.isShuffled,
      repeatMode: s.repeatMode,
      isSpotifyConnected: s.isSpotifyConnected,
      isSidebarOpen: s.isSidebarOpen,
      toggleShuffle: s.toggleShuffle,
      setRepeatMode: s.setRepeatMode,
      toggleFavorite: s.toggleFavorite,
      setSidebarOpen: s.setSidebarOpen,
      setMiniPlayerOpen: s.setMiniPlayerOpen,
      setQueue: s.setQueue,
    }))
  );

  const { setSpotifyHubOpen, setCollectionOpen } = useAestheticStore(
    useShallow((s) => ({
      setSpotifyHubOpen: s.setSpotifyHubOpen,
      setCollectionOpen: s.setCollectionOpen,
    }))
  );
  const [loadingMix, setLoadingMix] = useState(false);
  const [fxOpen, setFxOpen] = useState(false);
  const [fxAnchor, setFxAnchor] = useState<DOMRect | null>(null);
  const [isMinimized, setIsMinimized] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (isMinimized) {
      document.documentElement.setAttribute('data-liner-minimized', '1');
    } else {
      document.documentElement.removeAttribute('data-liner-minimized');
    }
    return () => {
      document.documentElement.removeAttribute('data-liner-minimized');
    };
  }, [isMinimized]);

  const isFav = usePlayerStore((s) =>
    s.currentTrack ? s.favorites.some((t) => t.id === s.currentTrack!.id) : false
  );

  const { togglePlayPause, playNext, playPrevious, seek } = useAudioPlayerActions();
  const {
    togglePlayPause: spotifyTogglePlayPause,
    playNext: spotifyPlayNext,
    playPrevious: spotifyPlayPrevious,
    seek: spotifySeek,
    setSpotifyShuffle,
    setSpotifyRepeat,
  } = useSpotifyActions();

  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });

  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const trackBarRef = useRef<HTMLDivElement>(null);

  const effectiveDuration = duration > 0 ? duration : currentTrack?.duration || 0;
  const ratio =
    dragRatio !== null
      ? dragRatio
      : effectiveDuration > 0
        ? Math.max(0, Math.min(1, currentTime / effectiveDuration))
        : 0;
  const shownTime = dragRatio !== null ? dragRatio * effectiveDuration : currentTime;

  const commitSeek = useCallback(
    (nextRatio: number) => {
      if (!effectiveDuration || effectiveDuration <= 0) return;
      const targetSec = Math.max(0, Math.min(effectiveDuration, nextRatio * effectiveDuration));
      positionClock.syncSeconds(targetSec, usePlayerStore.getState().isPlaying);
      usePlayerStore.getState().setCurrentTime(targetSec);
      if (spotifyActive) {
        spotifySeek(Math.round(targetSec * 1000));
      } else {
        seek(targetSec);
      }
    },
    [effectiveDuration, spotifyActive, spotifySeek, seek]
  );

  const handleBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = trackBarRef.current;
    if (!el || !effectiveDuration) return;
    const calc = (clientX: number) => {
      const rect = el.getBoundingClientRect();
      return Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    };
    const r0 = calc(e.clientX);
    setDragRatio(r0);
    const onMove = (ev: PointerEvent) => setDragRatio(calc(ev.clientX));
    const onUp = (ev: PointerEvent) => {
      const finalR = calc(ev.clientX);
      setDragRatio(null);
      commitSeek(finalR);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  useEffect(() => {
    setDragRatio(null);
  }, [currentTrack?.id]);

  const handlePlayPause = () => {
    if (spotifyActive) void spotifyTogglePlayPause();
    else void togglePlayPause();
  };

  const handleNext = () => {
    if (spotifyActive) void spotifyPlayNext();
    else void playNext();
  };

  const handlePrev = () => {
    if (spotifyActive) void spotifyPlayPrevious();
    else void playPrevious();
  };

  const handleToggleShuffle = () => {
    const nextShuffled = !isShuffled;
    toggleShuffle();
    if (spotifyActive) void setSpotifyShuffle(nextShuffled);
  };

  const cycleRepeat = () => {
    const next = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
    setRepeatMode(next);
    if (spotifyActive) void setSpotifyRepeat(next);
  };

  const handleOpenStage = () => {
    setSpotifyHubOpen(false);
    setCollectionOpen(false);
    setMiniPlayerOpen(false);
  };

  const handleQuickMix = async () => {
    if (!currentTrack || loadingMix) return;
    setLoadingMix(true);
    try {
      const sim = await fetchSimilarTracksForSeed({
        youtubeId: currentTrack.youtubeId,
        title: currentTrack.title,
        artist: currentTrack.artist,
      });
      if (sim.length > 0) {
        setQueue([currentTrack, ...sim]);
        setSidebarOpen(true);
      }
    } finally {
      setLoadingMix(false);
    }
  };

  const iconBtn =
    'inline-flex h-[32px] w-[32px] items-center justify-center rounded-[8px] border-0 bg-transparent text-white/60 hover:text-white hover:bg-white/[0.08] transition-colors duration-150 active:scale-[0.94] cursor-pointer';

  const coverUrl =
    currentTrack?.coverUrl ||
    (currentTrack?.youtubeId ? `https://i.ytimg.com/vi/${currentTrack.youtubeId}/hqdefault.jpg` : '');

  return (
    <div className="liner-chrome-surface h-[66px] w-full overflow-hidden rounded-[14px] bg-[#0a0a0a] pointer-events-auto select-none">
      <div className="grid h-full grid-cols-[minmax(160px,280px)_minmax(0,1fr)_minmax(160px,280px)] items-center">
        {/* ── COLUMNA 1: Carátula 50×50 + Título/Artista (clic abre Escenario) + Corazón ── */}
        <div className="flex h-full items-center gap-[12px] pl-[8px] pr-[10px] min-w-0">
          <button
            type="button"
            onClick={handleOpenStage}
            title="Ver portada, vídeo y letras"
            className="flex items-center gap-[12px] min-w-0 flex-1 text-left bg-transparent border-0 p-0 cursor-pointer group"
          >
            <div className="relative h-[50px] w-[50px] shrink-0 overflow-hidden rounded-[8px] bg-[#141414] transition-transform duration-150 group-hover:scale-[1.03]">
              <CrossfadeCover
                src={coverUrl}
                alt={currentTrack?.title || 'Sin pista'}
                youtubeId={currentTrack?.youtubeId}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="min-w-0 flex-1 flex flex-col justify-center">
              <p className="m-0 truncate text-[14.5px] font-normal leading-[17px] text-white group-hover:underline">
                {currentTrack?.title || 'Auralis Studio'}
              </p>
              <p className="m-0 mt-[3px] truncate text-[12.5px] font-light leading-[15px] text-white/45">
                {currentTrack?.artist || 'Selecciona una canción'}
              </p>
            </div>
          </button>

          {currentTrack && (
            <button
              type="button"
              onClick={() => toggleFavorite(currentTrack)}
              aria-label={isFav ? 'Quitar de favoritos' : 'Guardar en favoritos'}
              aria-pressed={isFav}
              className={`${iconBtn} shrink-0`}
              style={isFav ? { color: 'var(--liner-accent-brand, #dcf4ca)' } : undefined}
            >
              <Heart className={`w-[18px] h-[18px] ${isFav ? 'fill-current' : ''}`} />
            </button>
          )}
        </div>

        {/* ── COLUMNA 2: Controles de transporte + Timeline delgado (#dcf4ca) ── */}
        <div className="flex h-full flex-col items-center justify-center gap-[3px] px-[12px] min-w-0">
          <div className="flex items-center gap-[8px]">
            <button
              type="button"
              onClick={handleToggleShuffle}
              aria-label="Aleatorio"
              aria-pressed={isShuffled}
              className={`relative ${iconBtn} ${isShuffled ? '!text-white' : ''}`}
            >
              <Shuffle className="w-[15px] h-[15px]" />
              {isShuffled && (
                <span
                  className="absolute bottom-[2px] h-[3.5px] w-[3.5px] rounded-full"
                  style={{ backgroundColor: 'var(--liner-accent-brand, #dcf4ca)' }}
                />
              )}
            </button>

            <button type="button" onClick={handlePrev} aria-label="Canción anterior" className={iconBtn}>
              <SkipBack className="w-[17px] h-[17px] fill-current" />
            </button>

            <button
              type="button"
              onClick={handlePlayPause}
              aria-label={isPlaying ? 'Pausar reproducción' : 'Iniciar reproducción'}
              style={{
                backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                color: 'var(--liner-btn-primary-text, #10140d)',
              }}
              className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-full transition-transform duration-150 ease-out hover:scale-105 active:scale-[0.95] border-0 cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-[16px] h-[16px] fill-current" />
              ) : (
                <Play className="w-[16px] h-[16px] fill-current translate-x-[0.5px]" />
              )}
            </button>

            <button type="button" onClick={handleNext} aria-label="Siguiente canción" className={iconBtn}>
              <SkipForward className="w-[17px] h-[17px] fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeat}
              aria-label="Repetir"
              aria-pressed={repeatMode !== 'off'}
              className={`relative ${iconBtn} ${repeatMode !== 'off' ? '!text-white' : ''}`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="w-[15px] h-[15px]" />
              ) : (
                <Repeat className="w-[15px] h-[15px]" />
              )}
              {repeatMode !== 'off' && (
                <span
                  className="absolute bottom-[2px] h-[3.5px] w-[3.5px] rounded-full"
                  style={{ backgroundColor: 'var(--liner-accent-brand, #dcf4ca)' }}
                />
              )}
            </button>
          </div>

          <div className="w-full max-w-[460px] flex items-center gap-[8px] h-[14px]">
            <span className="text-[11px] font-mono tabular-nums text-white/45 w-[34px] text-right shrink-0">
              {fmtTime(shownTime)}
            </span>
            <div
              ref={trackBarRef}
              onPointerDown={handleBarPointerDown}
              onKeyDown={(e) => {
                if (!duration) return;
                if (e.key === 'ArrowRight') commitSeek(Math.min(1, ratio + 5 / duration));
                if (e.key === 'ArrowLeft') commitSeek(Math.max(0, ratio - 5 / duration));
              }}
              role="slider"
              aria-label="Progreso de reproducción"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration || 0)}
              aria-valuenow={Math.round(shownTime || 0)}
              tabIndex={0}
              className="group relative flex-1 h-[14px] flex items-center cursor-pointer"
            >
              <div className="w-full h-[3px] group-hover:h-[4px] rounded-full bg-white/[0.18] overflow-hidden transition-[height] duration-150">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${(ratio * 100).toFixed(2)}%`,
                    backgroundColor: 'var(--liner-accent-brand, #dcf4ca)',
                  }}
                />
              </div>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[10px] h-[10px] rounded-full opacity-0 group-hover:opacity-100 transition-opacity shadow-sm"
                style={{
                  left: `${(ratio * 100).toFixed(2)}%`,
                  backgroundColor: 'var(--liner-accent-brand, #dcf4ca)',
                }}
              />
            </div>
            <span className="text-[11px] font-mono tabular-nums text-white/45 w-[34px] shrink-0">
              {fmtTime(duration || 0)}
            </span>
          </div>
        </div>

        {/* ── COLUMNA 3: Utilidades limpias (FX, Mix, Cola, Volumen, Pantalla Completa y Minimizar) ── */}
        <div className="flex h-full items-center justify-end gap-[4px] pr-[12px] pl-[8px]">
          <button
            type="button"
            onClick={(e) => {
              setFxAnchor(e.currentTarget.getBoundingClientRect());
              setFxOpen((v) => !v);
            }}
            title="Efectos de audio (Velocidad, Tono y Reverberación)"
            aria-label="Efectos de audio"
            aria-pressed={fxOpen}
            className={`${iconBtn} ${fxOpen ? '!bg-white/[0.10]' : ''}`}
            style={fxOpen ? { color: 'var(--liner-accent-brand, #dcf4ca)' } : undefined}
          >
            <SlidersHorizontal className="w-[15px] h-[15px]" />
          </button>

          {currentTrack && (
            <button
              type="button"
              disabled={loadingMix}
              onClick={() => void handleQuickMix()}
              title="Iniciar Radio de canciones del mismo estilo"
              aria-label="Iniciar Radio de canciones similares"
              className={iconBtn}
            >
              {loadingMix ? (
                <Loader2 className="w-[15px] h-[15px] animate-spin" />
              ) : (
                <Radio className="w-[16px] h-[16px]" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setSidebarOpen(!isSidebarOpen)}
            title="Cola de reproducción"
            aria-label="Cola de reproducción"
            aria-pressed={isSidebarOpen}
            className={`${iconBtn} ${isSidebarOpen ? '!bg-white/[0.10]' : ''}`}
            style={isSidebarOpen ? { color: 'var(--liner-accent-brand, #dcf4ca)' } : undefined}
          >
            <ListMusic className="w-[16px] h-[16px]" />
          </button>

          <div className="hidden lg:flex items-center">
            <VolumeControl compact />
          </div>

          <button
            type="button"
            onClick={() => toggleLinerFullscreen()}
            title="Visualizador en pantalla completa"
            aria-label="Visualizador en pantalla completa"
            className={iconBtn}
          >
            <Maximize2 className="w-[15px] h-[15px]" />
          </button>

          <button
            type="button"
            onClick={() => setIsMinimized((v) => !v)}
            title={isMinimized ? 'Restaurar vista completa' : 'Minimizar a MiniPlayer compacto'}
            aria-label={isMinimized ? 'Restaurar vista completa' : 'Minimizar a MiniPlayer compacto'}
            aria-pressed={isMinimized}
            className={iconBtn}
          >
            <Minimize2 className="w-[15px] h-[15px]" />
          </button>
        </div>
      </div>

      {/* Tarjeta MiniPlayer compacto flotante cuando se activa Minimizar */}
      {isMinimized && (
        <div className="liner-modal-enter fixed right-4 bottom-4 z-[85] w-[min(350px,calc(100vw-32px))] rounded-[16px] bg-[#101012]/95 backdrop-blur-xl border border-white/[0.12] shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] overflow-hidden">
          <div className="p-3 flex items-center gap-3">
            <div className="w-[46px] h-[46px] rounded-[9px] overflow-hidden bg-[#1a1a1a] shrink-0">
              <CrossfadeCover
                src={currentTrack?.coverUrl || ''}
                alt={currentTrack?.title || ''}
                youtubeId={currentTrack?.youtubeId}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-[600] text-white truncate">
                {currentTrack?.title || 'Sin reproducción'}
              </div>
              <div className="text-[12px] text-white/50 truncate">
                {currentTrack?.artist || 'Auralis Studio'}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Anterior"
                className="w-8 h-8 rounded-[8px] hover:bg-white/[0.08] flex items-center justify-center text-white/75 hover:text-white cursor-pointer bg-transparent border-0"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>
              <button
                type="button"
                onClick={handlePlayPause}
                aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer border-0"
                style={{
                  backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                  color: 'var(--liner-btn-primary-text, #10140d)',
                }}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current translate-x-[1px]" />
                )}
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Siguiente"
                className="w-8 h-8 rounded-[8px] hover:bg-white/[0.08] flex items-center justify-center text-white/75 hover:text-white cursor-pointer bg-transparent border-0"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>
              <button
                type="button"
                onClick={() => setIsMinimized(false)}
                title="Expandir Auralis"
                aria-label="Expandir Auralis"
                className="w-8 h-8 rounded-[8px] hover:bg-white/[0.10] flex items-center justify-center text-white/70 hover:text-white cursor-pointer bg-transparent border-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="w-full h-[3px] bg-white/[0.10]">
            <div
              className="h-full transition-[width] duration-200"
              style={{
                width: `${(ratio * 100).toFixed(2)}%`,
                backgroundColor: 'var(--liner-accent-brand, #dcf4ca)',
              }}
            />
          </div>
        </div>
      )}

      <LinerAudioFxPopover
        isOpen={fxOpen}
        anchorRect={fxAnchor}
        onClose={() => setFxOpen(false)}
      />
    </div>
  );
});

LinerBottomBar.displayName = 'LinerBottomBar';
export default LinerBottomBar;
