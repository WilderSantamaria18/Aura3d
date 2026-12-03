import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, Play, Search, Upload, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { fetchRelatedTracks, type YouTubeSearchResult } from '../../services/youtubeDiscovery';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { IOS_SPRING } from '../../motion/iosSprings';
import type { Track } from '../../types/audio';

const YouTubeIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

const formatTime = (secs: number) => {
  if (!secs || Number.isNaN(secs) || !Number.isFinite(secs)) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

/**
 * MiniPlayer (Aura Search) — Buscador minimalista de canciones y playlists de YouTube.
 *
 * Diseño Spotlight iOS Liquid Glass: enfocado exclusivamente en buscar y lanzar música
 * de YouTube (con Mix automático RD<videoId>) o abrir un archivo local. Sin video
 * embebido ni pestañas redundantes.
 */
export const MiniPlayer: React.FC = () => {
  const {
    isMiniPlayerOpen,
    setMiniPlayerOpen,
    isPlaying,
    isUiIdle,
    isLucid,
    lucidTheme,
    isUiHidden,
    playbackStatus,
    playbackMessage,
    audioError,
    setQueue,
  } = usePlayerStore(
    useShallow((s) => ({
      isMiniPlayerOpen: s.isMiniPlayerOpen,
      setMiniPlayerOpen: s.setMiniPlayerOpen,
      isPlaying: s.isPlaying,
      isUiIdle: s.isUiIdle,
      isLucid: s.isLucid,
      lucidTheme: s.lucidTheme,
      isUiHidden: s.blobSettings?.isUiHidden || false,
      playbackStatus: s.playbackStatus,
      playbackMessage: s.playbackMessage,
      audioError: s.audioError,
      setQueue: s.setQueue,
    }))
  );

  const {
    loadYouTubeTrack,
    loadYouTubePlaylist,
    loadFile: loadAudioFile,
    searchYouTube,
    searchResults,
    isSearching,
  } = useAudioPlayerActions();
  const {
    isSpotifyConnected,
    searchSpotifyTracks,
    playUri,
    connectSpotify,
  } = useSpotifyPlayer();

  const [searchSource, setSearchSource] = useState<'youtube' | 'spotify'>('youtube');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState<'video' | 'playlist'>('video');
  const [spotifyResults, setSpotifyResults] = useState<Track[]>([]);
  const [isSearchingSpotify, setIsSearchingSpotify] = useState(false);
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isMiniPlayerOpen) return;
    const t = window.setTimeout(() => searchInputRef.current?.focus(), 80);
    return () => window.clearTimeout(t);
  }, [isMiniPlayerOpen]);

  useEffect(() => {
    if (!isMiniPlayerOpen) return;
    const q = searchQuery.trim();
    if (searchSource === 'youtube') {
      if (q.length >= 2) {
        searchYouTube(q, false, searchFilter);
      }
      return;
    }

    // Búsqueda en catálogo real de Spotify con debounce
    if (!isSpotifyConnected || q.length < 2) {
      setSpotifyResults([]);
      setIsSearchingSpotify(false);
      return;
    }
    let cancelled = false;
    setIsSearchingSpotify(true);
    const timer = window.setTimeout(() => {
      searchSpotifyTracks(q, 15)
        .then((tracks) => {
          if (!cancelled) setSpotifyResults(tracks);
        })
        .finally(() => {
          if (!cancelled) setIsSearchingSpotify(false);
        });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, searchFilter, searchSource, isMiniPlayerOpen, isSpotifyConnected, searchYouTube, searchSpotifyTracks]);

  useEffect(() => {
    if (!isMiniPlayerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMiniPlayerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMiniPlayerOpen, setMiniPlayerOpen]);

  const handleSelectYouTubeTrack = async (item: YouTubeSearchResult) => {
    setLoadingTrackId(item.id);
    try {
      if (item.type === 'playlist') {
        await loadYouTubePlaylist(item.id, item.title, item.artist);
        setMiniPlayerOpen(false);
        return;
      }

      const track = await loadYouTubeTrack(item.id, {
        title: item.title,
        artist: item.artist,
        thumbnail: item.thumbnail,
      });

      // Anclar la pista elegida en la cola preservando historial inmediato (máx 10 previas)
      const liveState = usePlayerStore.getState();
      const prevHistory = liveState.queue
        .slice(Math.max(0, liveState.queueIndex - 10), liveState.queueIndex + 1)
        .filter((t) => t.id !== track.id && t.youtubeId !== item.id);
      const baseQueue = [...prevHistory, track];
      setQueue(baseQueue, baseQueue.length - 1);

      // Cargar el Mix oficial de YouTube (RD<videoId>) verificando que siga siendo la canción activa
      fetchRelatedTracks(item.id, item.title, item.artist, item.duration).then((mixTracks) => {
        if (!mixTracks || mixTracks.length === 0) return;
        const latest = usePlayerStore.getState();
        const active = latest.currentTrack;
        if (!active || (active.id !== track.id && active.youtubeId !== item.id)) return;

        const currentIdx = latest.queue.findIndex(
          (t) => t.id === active.id || (Boolean(active.youtubeId) && t.youtubeId === active.youtubeId)
        );
        const prefix = currentIdx >= 0 ? latest.queue.slice(0, currentIdx + 1) : [active];
        const existingIds = new Set(prefix.flatMap((t) => [t.id, t.youtubeId].filter(Boolean)));
        const freshMix = mixTracks.filter(
          (r) => !existingIds.has(r.id) && !(r.youtubeId && existingIds.has(r.youtubeId))
        );
        if (freshMix.length > 0) {
          usePlayerStore.setState({
            queue: [...prefix, ...freshMix],
            queueIndex: prefix.length - 1,
          });
        }
      });

      setMiniPlayerOpen(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      console.error('[Aura Search] Error playing YouTube result:', err);
    } finally {
      setLoadingTrackId(null);
    }
  };

  const handleSelectSpotifyTrack = async (track: Track, idx: number) => {
    const uri = track.spotifyUri || track.id;
    if (!uri) return;
    setLoadingTrackId(track.id);
    try {
      const orderedUris = spotifyResults
        .slice(idx)
        .map((t) => t.spotifyUri || t.id)
        .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
      const ok = await playUri(uri, null, orderedUris);
      if (ok) {
        setMiniPlayerOpen(false);
      }
    } finally {
      setLoadingTrackId(null);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      await loadAudioFile(e.target.files[0]);
      setMiniPlayerOpen(false);
    }
    e.target.value = '';
  };

  const palette = useChameleonPalette();
  const isEffectivelyHidden = isUiHidden || (isUiIdle && isPlaying);

  if (!isMiniPlayerOpen) return null;

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac"
        onChange={handleFileSelect}
        className="hidden"
      />

      <AnimatePresence>
        {!isEffectivelyHidden && (
          <motion.aside
            role="dialog"
            aria-label="Buscador de YouTube"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={IOS_SPRING.sheet}
            className="fixed bottom-[114px] sm:bottom-[104px] inset-x-2.5 sm:inset-x-auto sm:left-5 z-50 sm:w-[376px] max-h-[calc(100dvh-11.5rem)] flex flex-col rounded-[28px] overflow-hidden ios-glass-sheet pointer-events-auto select-none font-sans text-white"
            style={{
              borderColor: isLucid ? lucidTheme.borderColor : palette.border,
            }}
          >
            {/* Cabecera limpia Spotlight (YouTube + Spotify) */}
            <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5 border-b border-white/[0.08] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-7 h-7 rounded-xl border flex items-center justify-center shrink-0 ${
                    searchSource === 'spotify'
                      ? 'bg-[#1DB954]/15 border-[#1DB954]/35 text-[#1DB954]'
                      : 'bg-red-500/15 border-red-400/25 text-red-400'
                  }`}
                >
                  {searchSource === 'spotify' ? (
                    <Search className="w-3.5 h-3.5" />
                  ) : (
                    <YouTubeIcon className="w-3.5 h-3.5" />
                  )}
                </span>
                <span className="font-aesthetic text-[15px] text-white tracking-[-0.02em] truncate">
                  {searchSource === 'spotify' ? 'Buscar en Spotify' : 'Buscar en YouTube'}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-2.5 rounded-full ios-glass-tile ios-press text-[11px] font-semibold text-white/75 hover:text-white flex items-center gap-1 cursor-pointer"
                  title="Abrir archivo de audio local"
                >
                  <Upload className="w-3 h-3" />
                  <span>Local</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMiniPlayerOpen(false)}
                  className="w-8 h-8 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                  aria-label="Cerrar buscador"
                  title="Cerrar (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Selector de fuente (YouTube / Spotify) + Buscador */}
            <div className="px-4 pt-3 pb-2.5 flex flex-col gap-2.5 shrink-0">
              <div className="flex items-center gap-1 p-0.5 liquify-segment-track rounded-full">
                <button
                  type="button"
                  onClick={() => setSearchSource('youtube')}
                  className={`flex-1 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    searchSource === 'youtube' ? 'ios-pill-active' : 'text-white/65 hover:text-white'
                  }`}
                >
                  <YouTubeIcon className="w-3 h-3" />
                  <span>YouTube</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSearchSource('spotify')}
                  className={`flex-1 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    searchSource === 'spotify' ? 'ios-pill-active' : 'text-white/65 hover:text-white'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954]" />
                  <span>Spotify</span>
                </button>
              </div>

              <div className="relative flex items-center">
                <Search className="absolute left-3.5 w-3.5 h-3.5 text-white/45 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    searchSource === 'spotify'
                      ? 'Buscar canción o artista en Spotify…'
                      : 'Canción, artista o playlist en YouTube…'
                  }
                  className="w-full pl-9 pr-8 py-2.5 rounded-full liquify-card text-[13px] text-white placeholder-white/45 focus:outline-none focus:ring-1 focus:ring-white/35 transition-all"
                />
                {(searchSource === 'spotify' ? isSearchingSpotify : isSearching) ? (
                  <Loader2 className="absolute right-3.5 w-3.5 h-3.5 text-white/80 animate-spin" />
                ) : searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-3 text-white/45 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : null}
              </div>

              {searchSource === 'youtube' && (
                <div className="flex items-center gap-1 p-0.5 liquify-segment-track rounded-full">
                  <button
                    type="button"
                    onClick={() => {
                      setSearchFilter('video');
                      if (searchQuery.trim().length >= 2) searchYouTube(searchQuery, true, 'video');
                    }}
                    className={`flex-1 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                      searchFilter === 'video' ? 'ios-pill-active' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    Canciones
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchFilter('playlist');
                      if (searchQuery.trim().length >= 2) searchYouTube(searchQuery, true, 'playlist');
                    }}
                    className={`flex-1 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                      searchFilter === 'playlist' ? 'ios-pill-active' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    Playlists
                  </button>
                </div>
              )}
            </div>

            {/* Resultados */}
            <div className="px-4 pb-4 flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-1.5">
              {searchSource === 'spotify' ? (
                !isSpotifyConnected ? (
                  <div className="py-8 px-3 text-center flex flex-col items-center gap-3">
                    <p className="text-xs text-white/65">
                      Conecta tu cuenta de Spotify para buscar y reproducir canciones directamente desde el buscador.
                    </p>
                    <button
                      type="button"
                      onClick={() => void connectSpotify()}
                      className="px-4 py-2 rounded-full bg-[#1DB954] text-[#05080f] text-xs font-bold cursor-pointer hover:brightness-110 transition-all"
                    >
                      Conectar Spotify
                    </button>
                  </div>
                ) : isSearchingSpotify && spotifyResults.length === 0 ? (
                  <div className="py-10 flex flex-col items-center justify-center gap-2 text-white/55 text-xs">
                    <Loader2 className="w-5 h-5 text-[#1DB954] animate-spin" />
                    <span>Buscando en Spotify…</span>
                  </div>
                ) : !searchQuery.trim() ? (
                  <div className="py-10 text-center text-xs text-white/45 flex flex-col items-center gap-1.5">
                    <Search className="w-5 h-5 text-[#1DB954]/50" />
                    <span>Escribe una canción o artista para buscar en Spotify</span>
                  </div>
                ) : !isSearchingSpotify && searchQuery.trim().length >= 2 && spotifyResults.length === 0 ? (
                  <div className="py-10 text-center text-xs text-white/45">
                    Sin resultados en Spotify para «{searchQuery}»
                  </div>
                ) : (
                  spotifyResults.map((track, idx) => (
                    <button
                      key={`${track.id}_${idx}`}
                      type="button"
                      onClick={() => void handleSelectSpotifyTrack(track, idx)}
                      className="group w-full text-left flex items-center justify-between p-2 rounded-2xl bg-white/[0.03] hover:bg-white/[0.09] border border-white/[0.05] hover:border-[#1DB954]/35 transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-black/40 shrink-0 border border-white/10">
                          {track.coverUrl ? (
                            <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[#1DB954]">
                              <Play className="w-3.5 h-3.5" />
                            </div>
                          )}
                          {loadingTrackId === track.id ? (
                            <div className="absolute inset-0 bg-black/70 flex items-center justify-center">
                              <Loader2 className="w-3.5 h-3.5 text-[#1DB954] animate-spin" />
                            </div>
                          ) : (
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <Play className="w-3.5 h-3.5 text-[#1DB954] fill-current" />
                            </div>
                          )}
                        </div>
                        <div className="flex flex-col min-w-0 pr-1">
                          <span className="font-aesthetic text-[13px] text-white truncate">
                            {track.title}
                          </span>
                          <span className="font-editorial-serif italic text-[12.5px] text-white/60 truncate">
                            {track.artist}
                          </span>
                        </div>
                      </div>
                      <span className="text-[10.5px] font-mono tabular-nums text-white/45 group-hover:text-white/75 ml-2 shrink-0">
                        {formatTime(track.duration)}
                      </span>
                    </button>
                  ))
                )
              ) : (
                <>
                  {isSearching && searchResults.length === 0 && (
                    <div className="py-10 flex flex-col items-center justify-center gap-2 text-white/55 text-xs">
                      <Loader2 className="w-5 h-5 text-white/75 animate-spin" />
                      <span>Buscando…</span>
                    </div>
                  )}

                  {!isSearching && searchQuery.trim().length >= 2 && searchResults.length === 0 && (
                    <div className="py-10 text-center text-xs text-white/45">
                      Sin resultados para «{searchQuery}»
                    </div>
                  )}

                  {!searchQuery.trim() && (
                    <div className="py-10 text-center text-xs text-white/45 flex flex-col items-center gap-1.5">
                      <Search className="w-5 h-5 text-white/25" />
                      <span>Escribe el nombre de una canción o artista</span>
                    </div>
                  )}

                  {searchResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectYouTubeTrack(item)}
                      className="group w-full text-left flex items-center justify-between p-2 rounded-2xl bg-white/[0.03] hover:bg-white/[0.09] border border-white/[0.05] hover:border-white/15 transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-black/40 shrink-0 border border-white/10">
                          <img
                            src={item.thumbnail}
                            alt={item.title}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = `https://img.youtube.com/vi/${item.id}/hqdefault.jpg`;
                            }}
                          />
                          {loadingTrackId === item.id ? (
                            <div className="absolute inset-0 bg-black/70 flex items-center justify-center">
                              <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
                            </div>
                          ) : (
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <Play className="w-3.5 h-3.5 text-white fill-current" />
                            </div>
                          )}
                        </div>

                        <div className="flex flex-col min-w-0 pr-1">
                          <span className="font-aesthetic text-[13px] text-white truncate">
                            {item.title}
                          </span>
                          <span className="font-editorial-serif italic text-[12.5px] text-white/60 truncate">
                            {item.artist}
                          </span>
                        </div>
                      </div>

                      <span className="text-[10.5px] font-mono tabular-nums text-white/45 group-hover:text-white/75 ml-2 shrink-0">
                        {item.type === 'playlist' ? item.videoCount || 'Lista' : formatTime(item.duration)}
                      </span>
                    </button>
                  ))}
                </>
              )}

              {/* Estado de carga o error */}
              {(playbackStatus === 'searching' ||
                playbackStatus === 'loading' ||
                playbackStatus === 'retrying') &&
                playbackMessage && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="mt-1 flex items-center gap-2 rounded-2xl liquify-card px-3 py-2 text-[11px] text-white/85"
                  >
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                    <span className="min-w-0 truncate">{playbackMessage}</span>
                  </div>
                )}

              {(audioError || playbackStatus === 'error' || playbackStatus === 'unavailable') && (
                <div role="alert" className="mt-1 p-2.5 rounded-2xl bg-rose-500/15 border border-rose-400/25 text-[11px] text-rose-200">
                  {audioError || playbackMessage || 'No se pudo reproducir la canción.'}
                </div>
              )}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
};

export default MiniPlayer;
