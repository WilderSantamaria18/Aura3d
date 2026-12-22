import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Disc3,
  Film,
  HardDrive,
  Heart,
  Info,
  ListMusic,
  ListPlus,
  Loader2,
  Music,
  Plus,
  Radio,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { offlineAudioCache } from '../../services/offlineAudioCache';
import { streamingPrefsService } from '../../services/streamingPrefsService';
import { infiniteRadioService } from '../../services/infiniteRadioService';
import {
  buildBaseTrackCredits,
  buildShareableTrackUrl,
  fetchTrackCredits,
  findTrackCounterpart,
  TRACK_ACTION_SHEET_EVENT,
  type TrackCredits,
} from '../../services/trackCreditsService';
import type { Track } from '../../types/audio';

export const TrackActionSheet: React.FC = () => {
  const [track, setTrack] = useState<Track | null>(null);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<Track>).detail;
      if (detail) setTrack(detail);
    };
    window.addEventListener(TRACK_ACTION_SHEET_EVENT, onOpen);
    return () => window.removeEventListener(TRACK_ACTION_SHEET_EVENT, onOpen);
  }, []);

  if (!track) return null;
  return <TrackActionSheetContent track={track} onClose={() => setTrack(null)} />;
};

const TrackActionSheetContent: React.FC<{ track: Track; onClose: () => void }> = ({
  track,
  onClose,
}) => {
  const {
    currentTrack,
    favorites,
    playlists,
    toggleFavorite,
    playNext,
    addToQueue,
    createPlaylist,
    addToPlaylist,
    removeFromPlaylist,
    setAudioError,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      favorites: s.favorites,
      playlists: s.playlists,
      toggleFavorite: s.toggleFavorite,
      playNext: s.playNext,
      addToQueue: s.addToQueue,
      createPlaylist: s.createPlaylist,
      addToPlaylist: s.addToPlaylist,
      removeFromPlaylist: s.removeFromPlaylist,
      setAudioError: s.setAudioError,
    }))
  );

  const { loadYouTubeTrack } = useAudioPlayerActions();

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showPlaylists, setShowPlaylists] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [showCredits, setShowCredits] = useState(false);
  const [credits, setCredits] = useState<TrackCredits>(() => buildBaseTrackCredits(track));
  const [loadingCredits, setLoadingCredits] = useState(false);
  const [busyAction, setBusyAction] = useState<'radio' | 'counterpart' | 'offline' | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const isFav = favorites.some(
    (f) => f.id === track.id || (Boolean(track.youtubeId) && f.youtubeId === track.youtubeId)
  );
  const isCurrent = currentTrack?.id === track.id;
  const looksLikeVideo = /\b(official\s+(music\s+)?video|video\s+oficial|mv|videoclip)\b/i.test(
    track.title
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleToggleCredits = async () => {
    const next = !showCredits;
    setShowCredits(next);
    if (next && !loadingCredits) {
      setLoadingCredits(true);
      try {
        const full = await fetchTrackCredits(track);
        setCredits(full);
      } finally {
        setLoadingCredits(false);
      }
    }
  };

  const handleStartRadio = async () => {
    if (busyAction) return;
    setBusyAction('radio');
    setStatusMsg('Creando Radio Mix oficial…');
    try {
      const { count } = await infiniteRadioService.startRadioFromTrack(track);
      if (count === 0) {
        setStatusMsg('No se encontraron pistas relacionadas en este momento.');
        return;
      }
      setStatusMsg(`Radio iniciada: ${count} pistas listas en la cola.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al iniciar radio';
      setStatusMsg(msg);
      setAudioError(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSwitchCounterpart = async () => {
    if (busyAction) return;
    setBusyAction('counterpart');
    setStatusMsg(looksLikeVideo ? 'Buscando versión audio limpio...' : 'Buscando videoclip oficial...');
    try {
      const counterpart = await findTrackCounterpart(track);
      if (!counterpart) {
        setStatusMsg('No se encontró una versión alternativa compatible.');
        return;
      }
      const liveTime = usePlayerStore.getState().currentTime;
      const resumeAt = isCurrent && liveTime > 2 ? liveTime : 0;
      await loadYouTubeTrack(counterpart.youtubeId, {
        title: counterpart.title,
        artist: counterpart.artist,
        thumbnail: counterpart.thumbnail,
      });
      if (resumeAt > 2) {
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('aura:youtube-seek', { detail: { seconds: resumeAt } }));
        }, 900);
      }
      onClose();
    } catch {
      setStatusMsg('No se pudo alternar entre video y audio.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveOffline = async () => {
    if (busyAction) return;
    const guard = streamingPrefsService.canDownloadNow();
    if (!guard.allowed) {
      setStatusMsg(guard.reason || 'Descarga bloqueada por política de red.');
      return;
    }
    if (!track.file && !track.youtubeId) {
      setStatusMsg('Solo pistas locales o de YouTube pueden guardarse offline.');
      return;
    }
    setBusyAction('offline');
    setStatusMsg('Guardando pista en caché offline...');
    try {
      const summary = await offlineAudioCache.cacheTracksBatch([track]);
      if (summary.blockedReason) {
        setStatusMsg(summary.blockedReason);
      } else if (summary.saved > 0) {
        setStatusMsg('Guardada en caché offline.');
      } else if (summary.skipped > 0) {
        setStatusMsg('Esta pista ya estaba disponible offline.');
      } else {
        setStatusMsg('No se pudo almacenar el audio offline.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyLink = async () => {
    const url = buildShareableTrackUrl(track);
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setStatusMsg('Enlace copiado al portapapeles.');
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setStatusMsg(url);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center p-0 sm:p-5 bg-black/55 pointer-events-auto select-none animate-aura-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Opciones para ${track.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[440px] ios-glass-chrome liquify-refract rounded-t-[28px] sm:rounded-[28px] border border-white/[0.16] overflow-hidden shadow-[0_32px_84px_-12px_rgba(0,0,0,0.88)] animate-aura-modal flex flex-col max-h-[86dvh]">
        {/* Cabecera de pista */}
        <div className="px-5 pt-4 pb-3.5 border-b border-white/[0.08] flex items-center gap-3 shrink-0">
          <div className="w-12 h-12 rounded-2xl overflow-hidden bg-white/[0.06] border border-white/[0.12] flex items-center justify-center shrink-0">
            {track.coverUrl ? (
              <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
            ) : (
              <Music className="w-5 h-5 text-white/55" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-aesthetic text-[15.5px] text-white leading-tight truncate">
              {track.title}
            </h3>
            <p className="font-editorial-serif italic text-[13px] text-white/60 truncate mt-0.5">
              {track.artist}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full ios-glass-tile text-white/75 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Cerrar menú de pista"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Acciones principales */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2 liquid-glass-scrollbar">
          {statusMsg && (
            <div className="rounded-[16px] bg-white/[0.05] border border-white/[0.1] px-3.5 py-2 text-[12px] font-editorial-serif italic text-white/80">
              {statusMsg}
            </div>
          )}

          <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] divide-y divide-white/[0.06] overflow-hidden">
            <button
              type="button"
              onClick={() => {
                playNext(track);
                setStatusMsg('Añadida como siguiente en la cola.');
              }}
              className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left text-[13px] text-white/90 hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <ListPlus className="w-4 h-4 text-white/70 shrink-0" />
              <span className="font-medium">Reproducir a continuación</span>
            </button>

            <button
              type="button"
              onClick={() => {
                addToQueue(track);
                setStatusMsg('Añadida al final de la cola.');
              }}
              className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left text-[13px] text-white/90 hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <ListMusic className="w-4 h-4 text-white/70 shrink-0" />
              <span className="font-medium">Añadir al final de la cola</span>
            </button>

            <button
              type="button"
              onClick={() => {
                toggleFavorite(track);
                setStatusMsg(isFav ? 'Quitada de Favoritos.' : 'Guardada en Favoritos.');
              }}
              className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left text-[13px] text-white/90 hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <Heart
                className={`w-4 h-4 shrink-0 ${
                  isFav ? 'fill-rose-500 text-rose-500' : 'text-white/70'
                }`}
              />
              <span className="font-medium">
                {isFav ? 'Quitar de Favoritos' : 'Guardar en Favoritos'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowPlaylists((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left text-[13px] text-white/90 hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3">
                <Plus className="w-4 h-4 text-white/70 shrink-0" />
                <span className="font-medium">Añadir a lista local</span>
              </span>
              <span className="font-mono tabular-nums text-[10.5px] text-white/45">
                {playlists.length}
              </span>
            </button>

            {showPlaylists && (
              <div className="px-3.5 py-3 bg-white/[0.025] space-y-2.5">
                {playlists.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {playlists.map((pl) => {
                      const alreadyIn = pl.tracks.some((t) => t.id === track.id);
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => {
                            if (alreadyIn) {
                              removeFromPlaylist(pl.id, track.id);
                              setStatusMsg(`Quitada de «${pl.name}».`);
                            } else {
                              addToPlaylist(pl.id, track);
                              setStatusMsg(`Añadida a «${pl.name}».`);
                            }
                          }}
                          className={`h-7 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 border transition-all cursor-pointer ${
                            alreadyIn
                              ? 'ios-pill-active border-transparent'
                              : 'ios-glass-tile border-white/[0.1] text-white/85 hover:text-white'
                          }`}
                        >
                          {alreadyIn && <Check className="w-3 h-3 shrink-0" />}
                          <span className="truncate max-w-[160px]">{pl.name}</span>
                          <span className="font-mono text-[10px] opacity-65">({pl.tracks.length})</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = newPlaylistName.trim();
                    if (!trimmed) return;
                    createPlaylist(trimmed);
                    const latest = usePlayerStore.getState().playlists;
                    const created = latest[latest.length - 1];
                    if (created) {
                      addToPlaylist(created.id, track);
                      setStatusMsg(`Lista «${trimmed}» creada y canción añadida.`);
                    }
                    setNewPlaylistName('');
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder="Nueva lista local..."
                    className="flex-1 h-8 px-3 rounded-full bg-white/[0.06] border border-white/[0.12] text-[11.5px] text-white placeholder:text-white/40 focus:outline-none focus:border-white/35"
                  />
                  <button
                    type="submit"
                    disabled={!newPlaylistName.trim()}
                    className="h-8 px-3 rounded-full ios-pill-active text-[11px] font-bold disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    Crear y añadir
                  </button>
                </form>
              </div>
            )}
          </div>

          {/* Descubrimiento, Contraparte y Offline */}
          <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] divide-y divide-white/[0.06] overflow-hidden">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleStartRadio()}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left text-[13px] text-white/90 hover:bg-white/[0.05] transition-colors cursor-pointer disabled:opacity-50"
            >
              <span className="flex items-center gap-3">
                {busyAction === 'radio' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-white/75 shrink-0" />
                ) : (
                  <Radio className="w-4 h-4 text-white/70 shrink-0" />
                )}
                <span className="font-medium">Iniciar radio de esta canción</span>
              </span>
              <span className="font-mono text-[10px] uppercase text-white/45">MIX</span>
            </button>

            {track.sourceType !== 'radio' && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleSwitchCounterpart()}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left text-[13px] text-white/90 hover:bg-white/[0.05] transition-colors cursor-pointer disabled:opacity-50"
              >
                <span className="flex items-center gap-3">
                  {busyAction === 'counterpart' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-white/75 shrink-0" />
                  ) : looksLikeVideo ? (
                    <Disc3 className="w-4 h-4 text-white/70 shrink-0" />
                  ) : (
                    <Film className="w-4 h-4 text-white/70 shrink-0" />
                  )}
                  <span className="font-medium">
                    {looksLikeVideo ? 'Cambiar a audio de estudio' : 'Cambiar a videoclip oficial'}
                  </span>
                </span>
                <span className="font-mono text-[10px] uppercase text-white/45">SYNC</span>
              </button>
            )}

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleSaveOffline()}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left text-[13px] text-white/90 hover:bg-white/[0.05] transition-colors cursor-pointer disabled:opacity-50"
            >
              <span className="flex items-center gap-3">
                {busyAction === 'offline' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-white/75 shrink-0" />
                ) : (
                  <HardDrive className="w-4 h-4 text-white/70 shrink-0" />
                )}
                <span className="font-medium">Guardar en caché offline</span>
              </span>
              <span className="font-mono text-[10px] uppercase text-white/45">OFFLINE</span>
            </button>
          </div>

          {/* Créditos y Compartir */}
          <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] divide-y divide-white/[0.06] overflow-hidden">
            <button
              type="button"
              onClick={() => void handleToggleCredits()}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left text-[13px] text-white/90 hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3">
                <Info className="w-4 h-4 text-white/70 shrink-0" />
                <span className="font-medium">Ver créditos de la pista</span>
              </span>
              <span className="font-mono text-[10px] uppercase text-white/45">
                {loadingCredits ? '...' : showCredits ? 'OCULTAR' : 'INFO'}
              </span>
            </button>

            {showCredits && (
              <div className="px-3.5 py-3 bg-white/[0.02] space-y-2 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/50">Intérpretes</span>
                  <span className="text-white/90 font-medium text-right truncate max-w-[240px]">
                    {credits.artists.join(', ') || track.artist}
                  </span>
                </div>
                {credits.album && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-white/50">Álbum</span>
                    <span className="text-white/85 text-right truncate max-w-[240px]">
                      {credits.album}
                    </span>
                  </div>
                )}
                {credits.releaseDate && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-white/50">Lanzamiento</span>
                    <span className="font-mono tabular-nums text-white/85">{credits.releaseDate}</span>
                  </div>
                )}
                {credits.label && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-white/50">Sello</span>
                    <span className="text-white/85 text-right truncate max-w-[240px]">
                      {credits.label}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/50">Fuente</span>
                  <span className="font-mono text-[11px] text-white/80">
                    {credits.sourceLabel}
                    {credits.bpm ? ` · ${Math.round(credits.bpm)} BPM` : ''}
                    {credits.camelotKey ? ` · ${credits.camelotKey}` : ''}
                  </span>
                </div>
                {credits.genres.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {credits.genres.map((g) => (
                      <span
                        key={g}
                        className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.09] text-[10px] font-mono text-white/70"
                      >
                        {g}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left text-[13px] text-white/90 hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              {copiedLink ? (
                <Check className="w-4 h-4 text-emerald-300 shrink-0" />
              ) : (
                <Copy className="w-4 h-4 text-white/70 shrink-0" />
              )}
              <span className="font-medium">
                {copiedLink ? 'Enlace copiado' : 'Copiar enlace directo'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
