import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  ListMusic,
  Loader2,
  Music,
  PenLine,
  Play,
  RefreshCw,
  Repeat,
  Repeat1,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { resolveSpotifyCover, useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import { useLyrics } from '../../hooks/useLyrics';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import type { Track } from '../../types/audio';

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function getTrackThumb(track: Track): string {
  const raw =
    track.coverUrl ||
    (track.sourceType === 'spotify' ? resolveSpotifyCover(track) : '') ||
    (track.youtubeId ? `https://i.ytimg.com/vi/${track.youtubeId}/mqdefault.jpg` : '');
  return raw ? optimizeThumbnailUrl(raw, 96) : '';
}

const QueueThumb: React.FC<{ track: Track; isActive?: boolean; isPlaying?: boolean }> = React.memo(
  ({ track, isActive, isPlaying }) => {
    const src = getTrackThumb(track);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
      setFailed(false);
    }, [src]);

    return (
      <div className="lg-surface relative w-[40px] h-[40px] rounded-[6px] overflow-hidden shrink-0 flex items-center justify-center">
        {src && !failed ? (
          <img
            src={src}
            alt={track.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <Music className="w-[15px] h-[15px] text-white/55" aria-hidden="true" />
        )}
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute inset-0 bg-black/45 flex items-center justify-center"
          >
            <span className="flex items-end gap-[2px] h-[12px]">
              <span
                className={`w-[2.5px] rounded-full bg-[#e4e4e7] ${
                  isPlaying ? 'h-[11px] animate-pulse' : 'h-[5px]'
                }`}
              />
              <span
                className={`w-[2.5px] rounded-full bg-[#e4e4e7] ${
                  isPlaying ? 'h-[7px] animate-pulse' : 'h-[8px]'
                }`}
              />
              <span
                className={`w-[2.5px] rounded-full bg-[#e4e4e7] ${
                  isPlaying ? 'h-[12px] animate-pulse' : 'h-[4px]'
                }`}
              />
            </span>
          </span>
        )}
      </div>
    );
  }
);
QueueThumb.displayName = 'QueueThumb';

/**
 * Cola 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/queue.rs`:
 *  - Secciones: Historial (`opacity 0.55` + Limpiar), Reproduciendo ahora (iluminada y centrada al abrir),
 *    A continuación (`THUMB 40px`, `PITCH 54px`, Shuffle/Repeat, reordenar y quitar).
 */
const MochyQueueTab: React.FC = React.memo(() => {
  const openArtist = useMochyStore((s) => s.openArtist);
  const {
    queue,
    queueIndex,
    currentTrack,
    isPlaying,
    isShuffled,
    repeatMode,
    isSpotifyConnected,
    activeMusicPlatform,
    toggleShuffle,
    setRepeatMode,
    removeFromQueue,
    reorderQueue,
    clearQueue,
  } = usePlayerStore(
    useShallow((s) => ({
      queue: s.queue,
      queueIndex: s.queueIndex,
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      isShuffled: s.isShuffled,
      repeatMode: s.repeatMode,
      isSpotifyConnected: s.isSpotifyConnected,
      activeMusicPlatform: s.activeMusicPlatform,
      toggleShuffle: s.toggleShuffle,
      setRepeatMode: s.setRepeatMode,
      removeFromQueue: s.removeFromQueue,
      reorderQueue: s.reorderQueue,
      clearQueue: s.clearQueue,
    }))
  );

  const { playTrack, loadYouTubeTrack } = useAudioPlayerActions();
  const { playUri, setSpotifyShuffle, setSpotifyRepeat } = useSpotifyActions();
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });
  const isSpotifyMode = isSpotifyConnected && activeMusicPlatform === 'spotify';

  const historySnapshot = useSyncExternalStore(
    (cb) => playbackHistoryService.subscribe(cb),
    () => playbackHistoryService.getAll(),
    () => playbackHistoryService.getAll()
  );

  const nowPlayingRef = useRef<HTMLDivElement>(null);

  // Al abrir la cola, centrar la fila "Reproduciendo ahora" arriba como en queue.rs
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      nowPlayingRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  const currentIdxInQueue = useMemo(() => {
    if (!currentTrack) return -1;
    const byId = queue.findIndex(
      (t) =>
        t.id === currentTrack.id ||
        (Boolean(currentTrack.spotifyUri) && t.spotifyUri === currentTrack.spotifyUri)
    );
    if (byId >= 0) return byId;
    if (queueIndex >= 0 && queueIndex < queue.length) return queueIndex;
    return -1;
  }, [queue, queueIndex, currentTrack]);

  // Historial reciente de la plataforma activa (excluye pista actual)
  const historyTracks = useMemo(() => {
    const filtered = historySnapshot
      .map((entry) => entry.track)
      .filter((t) => {
        if (currentTrack && (t.id === currentTrack.id || (t.spotifyUri && t.spotifyUri === currentTrack.spotifyUri))) {
          return false;
        }
        return isSpotifyMode ? t.sourceType === 'spotify' : t.sourceType !== 'spotify';
      });
    return filtered.slice(0, 12);
  }, [historySnapshot, currentTrack, isSpotifyMode]);

  // Pistas "A continuación" con su índice real dentro de `queue` para reordenar/quitar sin desfase
  const upNextItems = useMemo(() => {
    const start = currentIdxInQueue >= 0 ? currentIdxInQueue + 1 : 0;
    const out: Array<{ track: Track; queuePos: number }> = [];
    for (let i = start; i < queue.length; i++) {
      const tr = queue[i];
      if (
        currentTrack &&
        (tr.id === currentTrack.id ||
          (Boolean(currentTrack.spotifyUri) && tr.spotifyUri === currentTrack.spotifyUri))
      ) {
        continue;
      }
      out.push({ track: tr, queuePos: i });
    }
    return out;
  }, [queue, currentIdxInQueue, currentTrack]);

  const handlePlayTrack = useCallback(
    (track: Track) => {
      if (track.spotifyUri && isSpotifyConnected) {
        void playUri(track.spotifyUri, null, undefined, { track });
        return;
      }
      if (track.youtubeId) {
        void loadYouTubeTrack(track.youtubeId, {
          title: track.title,
          artist: track.artist,
          thumbnail: track.coverUrl,
        });
        return;
      }
      playTrack(track);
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

  const isEmpty = !currentTrack && historyTracks.length === 0 && upNextItems.length === 0;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Barra compacta de controles de cola */}
      <div className="px-[14px] py-[8px] border-b border-[var(--lg-border)] flex items-center justify-between gap-[6px] shrink-0">
        <div className="flex items-center gap-[4px]">
          <button
            type="button"
            onClick={handleShuffle}
            aria-pressed={isShuffled}
            title="Aleatorio"
            className={`h-[26px] px-[9px] rounded-full text-[11.5px] font-medium flex items-center gap-[5px] transition-colors cursor-pointer ${
              isShuffled
                ? 'lg-pill-active text-white'
                : 'text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)]'
            }`}
          >
            <Shuffle className="w-[12px] h-[12px]" />
            <span>Aleatorio</span>
          </button>

          <button
            type="button"
            onClick={handleRepeat}
            aria-pressed={repeatMode !== 'off'}
            title={
              repeatMode === 'one'
                ? 'Repetir pista'
                : repeatMode === 'all'
                  ? 'Repetir cola'
                  : 'Repetir desactivado'
            }
            className={`h-[26px] px-[9px] rounded-full text-[11.5px] font-medium flex items-center gap-[5px] transition-colors cursor-pointer ${
              repeatMode !== 'off'
                ? 'lg-pill-active text-white'
                : 'text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)]'
            }`}
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="w-[12px] h-[12px]" />
            ) : (
              <Repeat className="w-[12px] h-[12px]" />
            )}
            <span>{repeatMode === 'one' ? '1 pista' : 'Repetir'}</span>
          </button>
        </div>

        {upNextItems.length > 0 && (
          <button
            type="button"
            onClick={clearQueue}
            title="Vaciar cola"
            className="h-[26px] px-[8px] rounded-[7px] text-[11.5px] font-medium text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] transition-colors cursor-pointer"
          >
            Limpiar
          </button>
        )}
      </div>

      {/* Lista scrollable */}
      <div className="flex-1 min-h-0 overflow-y-auto liquid-glass-scrollbar px-[10px] py-[10px] space-y-[14px]">
        {isEmpty ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-4 gap-[8px]">
            <ListMusic className="w-[24px] h-[24px] text-white/42" aria-hidden="true" />
            <p className="text-[13px] font-semibold text-white/80">Tu cola está vacía</p>
            <p className="text-[12px] text-white/55">
              Reproduce una canción desde Inicio, Buscar o Biblioteca.
            </p>
          </div>
        ) : (
          <>
            {/* 1. Historial (`opacity-55` como en queue.rs) */}
            {historyTracks.length > 0 && (
              <section aria-label="Historial de reproducción">
                <div className="px-[6px] pb-[6px] flex items-center justify-between">
                  <h3 className="text-[12px] font-semibold text-white/68">Historial</h3>
                  <button
                    type="button"
                    onClick={() => playbackHistoryService.clear()}
                    className="text-[11px] font-medium text-white/55 hover:text-white transition-colors cursor-pointer"
                  >
                    Limpiar
                  </button>
                </div>
                <div className="space-y-[2px]">
                  {historyTracks.map((tr) => (
                    <button
                      key={`hist-${tr.id}`}
                      type="button"
                      onClick={() => handlePlayTrack(tr)}
                      className="group w-full h-[54px] px-[6px] rounded-[8px] flex items-center gap-[10px] text-left opacity-55 hover:opacity-100 hover:bg-[var(--lg-surface-hover)] transition-[opacity,background-color] duration-150 cursor-pointer"
                    >
                      <QueueThumb track={tr} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-medium text-white truncate leading-tight">
                          {tr.title}
                        </p>
                        <p className="text-[11.5px] text-white/68 truncate leading-tight mt-[2px]">
                          {tr.artist}
                        </p>
                      </div>
                      <span className="text-[11px] text-white/42 tabular-nums shrink-0 group-hover:hidden">
                        {fmtDur(tr.duration)}
                      </span>
                      <Play className="w-[13px] h-[13px] text-white fill-current hidden group-hover:block shrink-0" />
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* 2. Reproduciendo ahora */}
            {currentTrack && (
              <section ref={nowPlayingRef} aria-label="Reproduciendo ahora" className="scroll-mt-[10px]">
                <div className="px-[6px] pb-[6px] flex items-center justify-between">
                  <h3 className="text-[12px] font-semibold text-white">Reproduciendo ahora</h3>
                </div>
                <div className="lg-now-playing-card w-full min-h-[56px] px-[8px] py-[7px] rounded-[9px] flex items-center gap-[10px]">
                  <QueueThumb track={currentTrack} isActive isPlaying={isPlaying} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-white truncate leading-tight">
                      {currentTrack.title}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        currentTrack.artist &&
                        openArtist({ name: currentTrack.artist, imageUrl: currentTrack.coverUrl })
                      }
                      className="text-[11.5px] text-white/68 hover:text-white hover:underline truncate leading-tight mt-[2px] max-w-full text-left cursor-pointer"
                    >
                      {currentTrack.artist}
                    </button>
                  </div>
                  <span className="text-[11px] text-white/55 tabular-nums shrink-0">
                    {fmtDur(currentTrack.duration)}
                  </span>
                </div>
              </section>
            )}

            {/* 3. A continuación (`PITCH 54px`, `THUMB 40px`) */}
            <section aria-label="A continuación">
              <div className="px-[6px] pb-[6px] flex items-center justify-between">
                <h3 className="text-[12px] font-semibold text-white/68">
                  A continuación{upNextItems.length > 0 ? ` · ${upNextItems.length}` : ''}
                </h3>
              </div>

              {upNextItems.length === 0 ? (
                <p className="px-[6px] py-[10px] text-[12px] text-white/42">
                  No hay más pistas en cola.
                </p>
              ) : (
                <div className="space-y-[2px]">
                  {upNextItems.map(({ track, queuePos }, idx) => (
                    <div
                      key={`next-${track.id}-${queuePos}`}
                      className="group w-full h-[54px] px-[6px] rounded-[8px] flex items-center gap-[10px] hover:bg-[var(--lg-surface-hover)] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => handlePlayTrack(track)}
                        className="min-w-0 flex-1 flex items-center gap-[10px] text-left cursor-pointer"
                      >
                        <QueueThumb track={track} />
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-medium text-white truncate leading-tight">
                            {track.title}
                          </p>
                          <p className="text-[11.5px] text-white/68 truncate leading-tight mt-[2px]">
                            {track.artist}
                          </p>
                        </div>
                      </button>

                      {/* Duración en reposo · Controles reordenar/quitar en hover */}
                      <span className="text-[11px] text-white/42 tabular-nums shrink-0 group-hover:hidden">
                        {fmtDur(track.duration)}
                      </span>

                      <div className="hidden group-hover:flex items-center gap-[2px] shrink-0">
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => reorderQueue(queuePos, upNextItems[idx - 1].queuePos)}
                            aria-label={`Subir ${track.title}`}
                            title="Subir en cola"
                            className="w-[24px] h-[24px] rounded-[6px] flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-pill-active)] cursor-pointer"
                          >
                            <ArrowUp className="w-[12px] h-[12px]" />
                          </button>
                        )}
                        {idx < upNextItems.length - 1 && (
                          <button
                            type="button"
                            onClick={() => reorderQueue(queuePos, upNextItems[idx + 1].queuePos)}
                            aria-label={`Bajar ${track.title}`}
                            title="Bajar en cola"
                            className="w-[24px] h-[24px] rounded-[6px] flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-pill-active)] cursor-pointer"
                          >
                            <ArrowDown className="w-[12px] h-[12px]" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeFromQueue(queuePos)}
                          aria-label={`Quitar ${track.title} de la cola`}
                          title="Quitar de la cola"
                          className="w-[24px] h-[24px] rounded-[6px] flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-pill-active)] cursor-pointer"
                        >
                          <Trash2 className="w-[12px] h-[12px]" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
});
MochyQueueTab.displayName = 'MochyQueueTab';

/**
 * Letras 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/lyrics.rs`:
 *  - Escala activa + blur escalonado (`1.15px` cerca, `2.4px` lejos) con unblur al pasar el cursor
 *  - Edge fade vertical (`EDGE_TOP: 0.32`, `EDGE_BOTTOM: 0.46` suavizado para el panel lateral)
 *  - Stagger de `55ms` por fila respecto al verso activo
 *  - Clic en cualquier verso sincronizado salta directamente (`seek`)
 *  - Acceso directo al Creador / Editor de letras (`LyricsSyncEditorModal`)
 */
const MochyLyricsTab: React.FC = React.memo(() => {
  const setLyricsEditorOpen = useMochyStore((s) => s.setLyricsEditorOpen);
  const { currentTrack, isSpotifyConnected, lyricsOffset, adjustLyricsOffset } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      isSpotifyConnected: s.isSpotifyConnected,
      lyricsOffset: s.lyricsOffset,
      adjustLyricsOffset: s.adjustLyricsOffset,
    }))
  );

  const { seek: engineSeek } = useAudioPlayerActions();
  const { seek: spotifySeek } = useSpotifyActions();
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });

  const {
    lyricsData,
    status,
    isLoading,
    activeLineIndex,
    lyricsSource,
    cycleLyricsProvider,
    retry,
  } = useLyrics();

  const containerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const userScrolledUntilRef = useRef(0);

  const handleUserScroll = () => {
    userScrolledUntilRef.current = Date.now() + 4000;
  };

  // Auto-scroll centrado hacia la línea activa (respeta scroll manual del usuario 4s)
  useEffect(() => {
    if (!lyricsData.synced || activeLineIndex < 0) return;
    if (Date.now() < userScrolledUntilRef.current) return;
    const el = lineRefs.current[activeLineIndex];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLineIndex, lyricsData.synced]);

  const handleSeekToLine = useCallback(
    (timeSec: number) => {
      if (!lyricsData.synced || !Number.isFinite(timeSec)) return;
      userScrolledUntilRef.current = 0;
      const target = Math.max(0, timeSec);
      if (spotifyActive) void spotifySeek(Math.round(target * 1000));
      else engineSeek(target);
    },
    [lyricsData.synced, spotifyActive, spotifySeek, engineSeek]
  );

  const lines = lyricsData.lines;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Franja compacta de proveedor + offset + creador de letras */}
      <div className="px-[14px] py-[8px] border-b border-[var(--lg-border)] flex items-center justify-between gap-[6px] shrink-0">
        <div className="flex items-center gap-[5px] min-w-0">
          <button
            type="button"
            onClick={cycleLyricsProvider}
            disabled={!currentTrack}
            title="Cambiar fuente de letras"
            className="lg-surface h-[25px] px-[9px] rounded-full text-[11px] font-medium text-white/85 hover:bg-[var(--lg-surface-hover)] hover:text-white truncate max-w-[110px] transition-colors cursor-pointer disabled:opacity-40"
          >
            {lyricsSource || 'Auto'}
          </button>

          {lyricsData.synced && (
            <div className="lg-surface flex items-center rounded-full h-[25px] px-[4px]">
              <button
                type="button"
                onClick={() => adjustLyricsOffset(-0.2)}
                aria-label="Retrasar letras 0.2s"
                className="px-[5px] text-[11px] font-semibold text-white/68 hover:text-white cursor-pointer"
              >
                −
              </button>
              <span className="text-[10.5px] text-white/75 tabular-nums px-[2px]">
                {lyricsOffset === 0 ? '0.0s' : `${lyricsOffset > 0 ? '+' : ''}${lyricsOffset.toFixed(1)}s`}
              </span>
              <button
                type="button"
                onClick={() => adjustLyricsOffset(0.2)}
                aria-label="Adelantar letras 0.2s"
                className="px-[5px] text-[11px] font-semibold text-white/68 hover:text-white cursor-pointer"
              >
                +
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-[4px] shrink-0">
          <button
            type="button"
            onClick={retry}
            disabled={!currentTrack || isLoading}
            aria-label="Recargar letras"
            title="Recargar letras"
            className="w-[26px] h-[26px] rounded-[7px] flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] transition-colors cursor-pointer disabled:opacity-40"
          >
            <RefreshCw className={`w-[12.5px] h-[12.5px] ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setLyricsEditorOpen(true)}
            disabled={!currentTrack}
            title="Abrir creador y sincronizador de letras"
            className="lg-surface h-[26px] px-[9px] rounded-[7px] hover:bg-[var(--lg-surface-hover)] text-[11px] font-semibold text-white flex items-center gap-[5px] transition-colors cursor-pointer disabled:opacity-40"
          >
            <PenLine className="w-[11.5px] h-[11.5px]" />
            <span>Editar</span>
          </button>
        </div>
      </div>

      {/* Cuerpo de letras con máscara vertical edge_fade */}
      <div
        ref={containerRef}
        onWheel={handleUserScroll}
        onTouchMove={handleUserScroll}
        style={{
          WebkitMaskImage:
            lines.length > 0
              ? 'linear-gradient(to bottom, transparent 0%, #000 12%, #000 82%, transparent 100%)'
              : undefined,
          maskImage:
            lines.length > 0
              ? 'linear-gradient(to bottom, transparent 0%, #000 12%, #000 82%, transparent 100%)'
              : undefined,
        }}
        className="flex-1 min-h-0 overflow-y-auto liquid-glass-scrollbar px-[18px] py-[28px]"
      >
        {!currentTrack ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center gap-[8px]">
            <AlignLeft className="w-[24px] h-[24px] text-white/42" aria-hidden="true" />
            <p className="text-[13px] font-semibold text-white/80">Sin canción activa</p>
            <p className="text-[12px] text-white/55">
              Las letras sincronizadas aparecerán aquí al reproducir.
            </p>
          </div>
        ) : isLoading ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center gap-[10px]">
            <Loader2 className="w-[20px] h-[20px] text-white/68 animate-spin" aria-hidden="true" />
            <p className="text-[12.5px] text-white/68">Buscando letras sincronizadas…</p>
          </div>
        ) : lines.length === 0 ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center gap-[10px] px-3">
            <AlignLeft className="w-[24px] h-[24px] text-white/42" aria-hidden="true" />
            <p className="text-[13px] font-semibold text-white/85">
              {status === 'error' ? 'No se pudieron cargar las letras' : 'Sin letras disponibles'}
            </p>
            <p className="text-[12px] text-white/55">
              Puedes reintentar otra fuente o sincronizar la letra manualmente.
            </p>
            <div className="flex items-center gap-[8px] pt-[4px]">
              <button
                type="button"
                onClick={retry}
                className="lg-surface h-[30px] px-[12px] rounded-full text-[12px] font-medium text-white hover:bg-[var(--lg-surface-hover)] cursor-pointer transition-colors"
              >
                Reintentar
              </button>
              <button
                type="button"
                onClick={() => setLyricsEditorOpen(true)}
                className="lg-play-pill h-[30px] px-[12px] rounded-full text-[12px] font-semibold cursor-pointer"
              >
                Crear letra
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-[14px] pb-[40%]">
            {lines.map((line, index) => {
              const isSynced = lyricsData.synced;
              const isActive = isSynced && index === activeLineIndex;
              const dist = isSynced && activeLineIndex >= 0 ? Math.abs(index - activeLineIndex) : 0;
              const isPast = isSynced && activeLineIndex >= 0 && index < activeLineIndex;
              const blurPx =
                !isSynced || isActive || activeLineIndex < 0
                  ? 0
                  : dist <= 2
                    ? 1.15
                    : 2.4;
              const staggerMs = isSynced && activeLineIndex >= 0 ? Math.min(dist, 5) * 55 : 0;
              const text = line.text.trim();

              return (
                <button
                  key={`${line.id}-${index}`}
                  ref={(el) => {
                    lineRefs.current[index] = el;
                  }}
                  type="button"
                  disabled={!isSynced}
                  onClick={() => handleSeekToLine(line.time)}
                  style={{
                    filter: blurPx > 0 ? `blur(${blurPx}px)` : 'none',
                    transitionDelay: `${staggerMs}ms`,
                  }}
                  className={`block w-full text-left rounded-[8px] px-[6px] py-[3px] origin-left transition-[transform,opacity,filter,color] duration-300 ease-out ${
                    isSynced ? 'cursor-pointer hover:!blur-none hover:opacity-95' : 'cursor-default'
                  } ${
                    isActive
                      ? 'text-white font-bold text-[18px] leading-[1.35] tracking-[-0.015em] opacity-100 scale-[1.02]'
                      : isPast
                        ? 'text-white/45 font-semibold text-[15.5px] leading-[1.4] opacity-75'
                        : isSynced
                          ? 'text-white/68 font-semibold text-[16px] leading-[1.4] opacity-85'
                          : 'text-white/85 font-medium text-[15px] leading-[1.55]'
                  }`}
                >
                  {text || '•••'}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});
MochyLyricsTab.displayName = 'MochyLyricsTab';

/**
 * MochyRightPane — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/pane.rs`:
 *  - Ancho fijo `328px` junto al contenido principal en escritorio (`lg:flex`)
 *  - Superpuesto con scrim `rgba(0,0,0,0.52)` en ventanas estrechas (`< lg`), cerrando con clic fuera o Escape
 *  - Cabecera unificada con selector `Cola | Letras` + cerrar `X`
 */
export const MochyRightPane: React.FC = React.memo(() => {
  const { rightPane, setRightPane } = useMochyStore(
    useShallow((s) => ({
      rightPane: s.rightPane,
      setRightPane: s.setRightPane,
    }))
  );

  // Cerrar con Escape en modo superpuesto (< 1024px)
  useEffect(() => {
    if (!rightPane) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && window.innerWidth < 1024) {
        setRightPane(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rightPane, setRightPane]);

  if (!rightPane) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end p-[8px] pb-[84px] lg:static lg:inset-auto lg:z-auto lg:p-0 lg:h-full lg:shrink-0">
      {/* Scrim oscuro con blur suave solo en ventanas estrechas (< lg) */}
      <button
        type="button"
        aria-label="Cerrar panel derecho"
        onClick={() => setRightPane(null)}
        className="lg-scrim lg:hidden absolute inset-0 cursor-default"
      />

      <aside
        aria-label={rightPane === 'queue' ? 'Cola de reproducción' : 'Letras sincronizadas'}
        className="lg-panel relative z-10 w-[328px] max-w-[calc(100vw-16px)] shrink-0 h-full rounded-[12px] flex flex-col overflow-hidden select-none"
      >
        {/* Cabecera exacta `pane.rs` en cristal óptico */}
        <div className="px-[12px] py-[10px] border-b border-[var(--lg-border)] flex items-center justify-between gap-[8px] shrink-0">
          <div
            role="tablist"
            aria-label="Selector de panel derecho"
            className="lg-surface inline-flex items-center p-[3px] rounded-[9px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={rightPane === 'queue'}
              onClick={() => setRightPane('queue')}
              className={`h-[26px] px-[12px] rounded-[7px] text-[12.5px] font-semibold flex items-center gap-[6px] transition-colors cursor-pointer ${
                rightPane === 'queue'
                  ? 'lg-pill-active text-white'
                  : 'text-white/68 hover:text-white'
              }`}
            >
              <ListMusic className="w-[13px] h-[13px]" />
              <span>Cola</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={rightPane === 'lyrics'}
              onClick={() => setRightPane('lyrics')}
              className={`h-[26px] px-[12px] rounded-[7px] text-[12.5px] font-semibold flex items-center gap-[6px] transition-colors cursor-pointer ${
                rightPane === 'lyrics'
                  ? 'lg-pill-active text-white'
                  : 'text-white/68 hover:text-white'
              }`}
            >
              <AlignLeft className="w-[13px] h-[13px]" />
              <span>Letras</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setRightPane(null)}
            aria-label="Cerrar panel derecho"
            className="w-[28px] h-[28px] rounded-[8px] flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] transition-colors cursor-pointer"
          >
            <X className="w-[15px] h-[15px]" />
          </button>
        </div>

        {/* Contenido de pestaña activa (montado una sola vez) */}
        {rightPane === 'queue' ? <MochyQueueTab /> : <MochyLyricsTab />}
      </aside>
    </div>
  );
});

MochyRightPane.displayName = 'MochyRightPane';
export default MochyRightPane;
