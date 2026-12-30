import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  ListMusic,
  Loader2,
  Music,
  PenLine,
  Play,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { startMochyMixOrRadio } from '../../services/mochyMixRadioService';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { MochyIcon } from './MochyIcons';
import { MochyLyricsStage } from './MochyLyricsStage';
import { MochyLyricsSourceMenu } from './MochyLyricsSourceMenu';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { resolveSpotifyCover, useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import { useLyrics } from '../../hooks/useLyrics';
import { lyricsOutputDelayService } from '../../services/lyricsOutputDelayService';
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
    savePlaylist,
    setQueue,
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
      savePlaylist: s.savePlaylist,
      setQueue: s.setQueue,
    }))
  );
  const [queueSaved, setQueueSaved] = useState(false);

  const { playTrack, loadYouTubeTrack } = useAudioPlayerActions();
  const { playUri, setSpotifyShuffle, setSpotifyRepeat, isSpotifyDjActive } = useSpotifyActions();
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });
  const isSpotifyMode = isSpotifyConnected && activeMusicPlatform === 'spotify';
  const djManagesQueue = isSpotifyMode && isSpotifyDjActive;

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
    if (djManagesQueue) return [];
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
  }, [djManagesQueue, queue, currentIdxInQueue, currentTrack]);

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

  const [mixingRadio, setMixingRadio] = useState(false);

  const handleStartMixOrRadio = async () => {
    if (!currentTrack || mixingRadio) return;
    setMixingRadio(true);
    try {
      const tracks = await startMochyMixOrRadio(currentTrack, { spotifyActive });
      if (tracks.length > 1) {
        setQueue(tracks, 0);
      }
    } finally {
      setMixingRadio(false);
    }
  };

  const isEmpty = !currentTrack && historyTracks.length === 0 && upNextItems.length === 0;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Barra compacta de controles de cola */}
      <div className="px-[14px] py-[8px] border-b border-[var(--lg-border)] flex flex-wrap items-center justify-between gap-[6px] shrink-0">
        <div className="flex flex-wrap items-center gap-[4px]">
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

          {currentTrack && !djManagesQueue && (
            <button
              type="button"
              disabled={mixingRadio}
              onClick={() => void handleStartMixOrRadio()}
              title={spotifyActive ? 'Iniciar radio desde esta canción' : 'Mixear canciones similares'}
              className="lg-surface h-[26px] px-[9px] rounded-full text-[11.5px] font-medium text-white/82 hover:text-white hover:bg-[var(--lg-surface-hover)] flex items-center gap-[5px] transition-colors cursor-pointer disabled:opacity-45"
            >
              {mixingRadio ? (
                <Loader2 className="w-[12px] h-[12px] animate-spin" />
              ) : (
                <Radio className="w-[12px] h-[12px]" />
              )}
              <span>{spotifyActive ? 'Iniciar radio' : 'Mixear'}</span>
            </button>
          )}
        </div>

        {upNextItems.length > 0 && (
          <div className="flex items-center gap-[2px] shrink-0">
            <button
              type="button"
              onClick={() => {
                const list = currentTrack
                  ? [currentTrack, ...upNextItems.map((it) => it.track)]
                  : upNextItems.map((it) => it.track);
                const label = currentTrack?.title
                  ? `Cola · ${currentTrack.title.slice(0, 28)}`
                  : 'Cola guardada';
                savePlaylist(label, list);
                setQueueSaved(true);
                window.setTimeout(() => setQueueSaved(false), 2000);
              }}
              title="Guardar cola como playlist permanente"
              className="h-[26px] px-[8px] rounded-[7px] text-[11.5px] font-medium text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] transition-colors cursor-pointer"
            >
              {queueSaved ? 'Guardada' : 'Guardar'}
            </button>
            <button
              type="button"
              onClick={clearQueue}
              title="Vaciar cola"
              className="h-[26px] px-[8px] rounded-[7px] text-[11.5px] font-medium text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] transition-colors cursor-pointer"
            >
              Limpiar
            </button>
          </div>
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
                  {djManagesQueue
                    ? 'DJ Fabi está gestionando la cola en Spotify'
                    : 'No hay más pistas en cola.'}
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
  const { currentTrack, isPlaying, isSpotifyConnected, lyricsOffset, adjustLyricsOffset, setLyricsOffset } =
    usePlayerStore(
      useShallow((s) => ({
        currentTrack: s.currentTrack,
        isPlaying: s.isPlaying,
        isSpotifyConnected: s.isSpotifyConnected,
        lyricsOffset: s.lyricsOffset,
        adjustLyricsOffset: s.adjustLyricsOffset,
        setLyricsOffset: s.setLyricsOffset,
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
    preferredProvider,
    probeSources,
    selectLyricsCandidate,
    resetToAutoProvider,
    retry,
  } = useLyrics();

  const deviceDelaySec = useSyncExternalStore(
    (cb) => lyricsOutputDelayService.subscribe(cb),
    () => lyricsOutputDelayService.getOffsetForDevice(),
    () => 0
  );

  const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
  const menuAnchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sourceMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuAnchorRef.current && !menuAnchorRef.current.contains(e.target as Node)) {
        setSourceMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [sourceMenuOpen]);

  const handleSeekToLine = useCallback(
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

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Franja compacta de proveedor (abre menú 13 proveedores) + creador de letras */}
      <div
        ref={menuAnchorRef}
        className="relative px-[14px] py-[8px] border-b border-[var(--lg-border)] flex items-center justify-between gap-[6px] shrink-0"
      >
        <div className="flex items-center gap-[5px] min-w-0">
          <button
            type="button"
            onClick={() => setSourceMenuOpen((v) => !v)}
            disabled={!currentTrack}
            title="Elegir proveedor de letras y offset"
            className={`lg-surface h-[25px] px-[9px] rounded-full text-[11px] font-medium truncate max-w-[130px] transition-colors cursor-pointer disabled:opacity-40 ${
              sourceMenuOpen
                ? 'lg-pill-active text-white'
                : 'text-white/85 hover:bg-[var(--lg-surface-hover)] hover:text-white'
            }`}
          >
            {lyricsSource || 'Auto'}
          </button>

          {lyricsData.synced && Math.abs(lyricsOffset) >= 0.05 && (
            <span className="text-[10.5px] text-white/65 tabular-nums">
              {lyricsOffset > 0 ? `+${lyricsOffset.toFixed(1)}s` : `${lyricsOffset.toFixed(1)}s`}
            </span>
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

        {sourceMenuOpen && currentTrack && (
          <MochyLyricsSourceMenu
            currentSource={lyricsSource || 'Auto'}
            preferredProvider={preferredProvider}
            lyricsOffset={lyricsOffset}
            deviceDelaySec={deviceDelaySec}
            isSynced={lyricsData.synced}
            trackKey={currentTrack.id}
            probeSources={probeSources}
            onSelectCandidate={selectLyricsCandidate}
            onResetAuto={resetToAutoProvider}
            onAdjustOffset={adjustLyricsOffset}
            onResetOffset={() => setLyricsOffset(0)}
            onRetry={retry}
            onOpenEditor={() => setLyricsEditorOpen(true)}
            onClose={() => setSourceMenuOpen(false)}
            className="absolute top-[42px] left-[10px] right-[10px] !w-auto"
          />
        )}
      </div>

      <MochyLyricsStage
        lyricsData={lyricsData}
        status={status}
        isLoading={isLoading}
        activeLineIndex={activeLineIndex}
        isPlaying={isPlaying}
        hasTrack={Boolean(currentTrack)}
        variant="pane"
        onSeekToTime={handleSeekToLine}
        onRetry={retry}
        onOpenEditor={() => setLyricsEditorOpen(true)}
      />
    </div>
  );
});
MochyLyricsTab.displayName = 'MochyLyricsTab';

/**
 * MochyRightPane — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/pane.rs`:
 *  - Apertura `360ms` / cierre `280ms` con curva iOS `[0.32, 0.72, 0, 1]`
 *  - En escritorio (`>= 1024px`) expande suavemente `0 ↔ 328px` empujando el lienzo sin cortes
 *  - En ventanas estrechas (`< 1024px`) desliza sobre el contenido con scrim oscuro animado (`rgba(0,0,0,0.52)`)
 *  - Cabecera estilo cápsula con indicador deslizante `Cola | Letras` y botón circular `32×32px`
 */
const PANE_EASE: [number, number, number, number] = [0.32, 0.72, 0, 1];

export const MochyRightPane: React.FC = React.memo(() => {
  const { rightPane, setRightPane, animationsEnabled } = useMochyStore(
    useShallow((s) => ({
      rightPane: s.rightPane,
      setRightPane: s.setRightPane,
      animationsEnabled: s.animationsEnabled,
    }))
  );

  const activeTab: 'queue' | 'lyrics' = rightPane ?? 'queue';

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Cerrar con Escape en modo superpuesto (< 1024px)
  useEffect(() => {
    if (!rightPane) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDesktop) {
        setRightPane(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rightPane, isDesktop, setRightPane]);

  const openDuration = animationsEnabled ? 0.36 : 0;
  const closeDuration = animationsEnabled ? 0.28 : 0;
  const tabSpring = animationsEnabled
    ? { type: 'spring' as const, stiffness: 440, damping: 34, mass: 0.7 }
    : { duration: 0 };

  return (
    <AnimatePresence initial={false}>
      {rightPane && (
        <motion.div
          key="mochy-right-pane-wrap"
          initial={
            isDesktop
              ? { width: 0, marginLeft: -8, opacity: 0 }
              : { opacity: 0 }
          }
          animate={
            isDesktop
              ? {
                  width: 328,
                  marginLeft: 0,
                  opacity: 1,
                  transition: { duration: openDuration, ease: PANE_EASE },
                }
              : {
                  opacity: 1,
                  transition: { duration: openDuration, ease: PANE_EASE },
                }
          }
          exit={
            isDesktop
              ? {
                  width: 0,
                  marginLeft: -8,
                  opacity: 0,
                  transition: { duration: closeDuration, ease: PANE_EASE },
                }
              : {
                  opacity: 0,
                  transition: { duration: closeDuration, ease: PANE_EASE },
                }
          }
          className="fixed inset-0 z-40 flex justify-end p-[clamp(6px,0.75vw,12px)] pb-[84px] lg:static lg:inset-auto lg:z-auto lg:p-0 lg:h-full lg:shrink-0 lg:overflow-hidden"
        >
          {/* Scrim oscuro animado solo en ventanas estrechas (< lg) */}
          <motion.button
            type="button"
            aria-label="Cerrar panel derecho"
            onClick={() => setRightPane(null)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: openDuration, ease: PANE_EASE } }}
            exit={{ opacity: 0, transition: { duration: closeDuration, ease: PANE_EASE } }}
            className="lg-scrim lg:hidden absolute inset-0 cursor-default"
          />

          <motion.aside
            aria-label={activeTab === 'queue' ? 'Cola de reproducción' : 'Letras sincronizadas'}
            initial={{ x: 24, opacity: 0 }}
            animate={{
              x: 0,
              opacity: 1,
              transition: { duration: openDuration, ease: PANE_EASE },
            }}
            exit={{
              x: 24,
              opacity: 0,
              transition: { duration: closeDuration, ease: PANE_EASE },
            }}
            className="lg-panel relative z-10 w-[clamp(268px,24vw,344px)] lg:w-[328px] max-w-[calc(100vw-24px)] shrink-0 h-full rounded-[12px] flex flex-col overflow-hidden select-none"
          >
            {/* Cabecera exacta `pane.rs` en cristal óptico */}
            <div className="px-[12px] py-[10px] border-b border-[var(--lg-border)] flex items-center justify-between gap-[8px] shrink-0">
              <div
                role="tablist"
                aria-label="Selector de panel derecho"
                className="lg-surface inline-flex items-center p-[3px] rounded-full"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'queue'}
                  onClick={() => setRightPane('queue')}
                  className={`relative h-[26px] px-[12px] rounded-full text-[12.5px] font-semibold flex items-center gap-[6px] active:scale-[0.94] transition-[transform,color] duration-150 cursor-pointer ${
                    activeTab === 'queue'
                      ? 'text-white'
                      : 'text-white/68 hover:text-white'
                  }`}
                >
                  {activeTab === 'queue' && (
                    <motion.span
                      layoutId="mochy-pane-tab-pill"
                      transition={tabSpring}
                      aria-hidden="true"
                      className="lg-pill-active absolute inset-0 rounded-full pointer-events-none"
                    />
                  )}
                  <ListMusic className="relative z-10 w-[13px] h-[13px]" />
                  <span className="relative z-10">Cola</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'lyrics'}
                  onClick={() => setRightPane('lyrics')}
                  className={`relative h-[26px] px-[12px] rounded-full text-[12.5px] font-semibold flex items-center gap-[6px] active:scale-[0.94] transition-[transform,color] duration-150 cursor-pointer ${
                    activeTab === 'lyrics'
                      ? 'text-white'
                      : 'text-white/68 hover:text-white'
                  }`}
                >
                  {activeTab === 'lyrics' && (
                    <motion.span
                      layoutId="mochy-pane-tab-pill"
                      transition={tabSpring}
                      aria-hidden="true"
                      className="lg-pill-active absolute inset-0 rounded-full pointer-events-none"
                    />
                  )}
                  <AlignLeft className="relative z-10 w-[13px] h-[13px]" />
                  <span className="relative z-10">Letras</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setRightPane(null)}
                aria-label="Cerrar panel derecho"
                className="w-[32px] h-[32px] rounded-full flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.92] transition-[transform,background-color,color] duration-150 cursor-pointer"
              >
                <MochyIcon name="close" size={14} />
              </button>
            </div>

            {/* Transición suave entre Cola y Letras */}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeTab}
                initial={animationsEnabled ? { opacity: 0, x: activeTab === 'queue' ? -10 : 10 } : false}
                animate={{
                  opacity: 1,
                  x: 0,
                  transition: { duration: animationsEnabled ? 0.18 : 0, ease: PANE_EASE },
                }}
                exit={
                  animationsEnabled
                    ? {
                        opacity: 0,
                        x: activeTab === 'queue' ? 10 : -10,
                        transition: { duration: 0.14, ease: PANE_EASE },
                      }
                    : undefined
                }
                className="flex-1 min-h-0 flex flex-col overflow-hidden"
              >
                {activeTab === 'queue' ? <MochyQueueTab /> : <MochyLyricsTab />}
              </motion.div>
            </AnimatePresence>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
});

MochyRightPane.displayName = 'MochyRightPane';
export default MochyRightPane;
