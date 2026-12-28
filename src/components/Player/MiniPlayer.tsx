import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlignLeft, Clock, ListMusic, Loader2, Play, Search, Upload, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { fetchRelatedTracks, type YouTubeSearchResult } from '../../services/youtubeDiscovery';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { IOS_SPRING } from '../../motion/iosSprings';
import { parseMediaDeepLink } from '../../services/deepLinkService';
import { searchHistoryService } from '../../services/searchHistoryService';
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
    activeMusicPlatform,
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
      activeMusicPlatform: s.activeMusicPlatform,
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

  const primarySearchPlatform: 'youtube' | 'spotify' =
    activeMusicPlatform === 'spotify' && isSpotifyConnected ? 'spotify' : 'youtube';
  const [searchSource, setSearchSource] = useState<'youtube' | 'spotify' | 'lyrics'>(primarySearchPlatform);

  // Sincronizar automáticamente el buscador al servicio activo (sin mezclar YouTube y Spotify)
  useEffect(() => {
    setSearchSource((prev) => (prev === 'lyrics' ? 'lyrics' : primarySearchPlatform));
  }, [primarySearchPlatform]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState<'video' | 'playlist'>('video');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => searchHistoryService.getAll());
  useEffect(() => searchHistoryService.subscribe(() => setRecentSearches(searchHistoryService.getAll())), []);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [spotifyResults, setSpotifyResults] = useState<Track[]>([]);
  const [isSearchingSpotify, setIsSearchingSpotify] = useState(false);
  const [lyricsResults, setLyricsResults] = useState<
    {
      id: string;
      youtubeId?: string;
      thumbnail?: string;
      source?: string;
      title: string;
      artist: string;
      album: string;
      duration: number;
      snippet: string;
    }[]
  >([]);
  const [isSearchingLyrics, setIsSearchingLyrics] = useState(false);
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);

  const pushRecentSearch = useCallback((term: string) => {
    searchHistoryService.add(term);
  }, []);

  const removeRecentSearch = useCallback((term: string) => {
    searchHistoryService.remove(term);
  }, []);

  const clearRecentSearches = useCallback(() => {
    searchHistoryService.clear();
  }, []);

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

    // Detección instantánea de enlaces directos (YouTube / YouTube Music / Spotify) estilo Square
    const deepLink = parseMediaDeepLink(q);
    if (deepLink) {
      if (deepLink.source === 'youtube' && deepLink.kind === 'video') {
        setSearchQuery('');
        void loadYouTubeTrack(deepLink.id).then((track) => {
          setQueue([track], 0);
          populateYouTubeMixBehindTrack(track, deepLink.id);
          setMiniPlayerOpen(false);
        });
        return;
      }
      if (deepLink.source === 'youtube' && deepLink.kind === 'playlist') {
        setSearchQuery('');
        void loadYouTubePlaylist(deepLink.id, 'Playlist de YouTube', 'YouTube').then(() =>
          setMiniPlayerOpen(false)
        );
        return;
      }
      if (deepLink.source === 'spotify' && isSpotifyConnected) {
        setSearchQuery('');
        if (deepLink.kind === 'track') {
          void playUri(deepLink.uri).then(() => setMiniPlayerOpen(false));
        } else {
          void playUri(deepLink.uri, deepLink.uri).then(() => setMiniPlayerOpen(false));
        }
        return;
      }
    }

    if (searchSource === 'youtube') {
      if (q.length >= 2) {
        searchYouTube(q, false, searchFilter);
        // Sugerencias instantáneas InnerTube (como Square)
        let cancelled = false;
        const backendUrl =
          (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
          (typeof window !== 'undefined'
            ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
            : 'http://localhost:4000');
        const sugTimer = window.setTimeout(() => {
          fetch(`${backendUrl}/api/youtube/suggestions?q=${encodeURIComponent(q)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (!cancelled && Array.isArray(d?.suggestions)) {
                setSuggestions(d.suggestions.slice(0, 5));
              }
            })
            .catch(() => undefined);
        }, 200);
        return () => {
          cancelled = true;
          window.clearTimeout(sugTimer);
        };
      } else {
        setSuggestions([]);
      }
      return;
    }

    if (searchSource === 'lyrics') {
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
      searchSpotifyTracks(q, 10)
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
    pushRecentSearch(searchQuery || item.title);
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

      // Limpiar canciones anteriores de la cola y empezar una sesión fresca con la pista elegida
      setQueue([track], 0);

      // Cargar el Mix oficial de YouTube (RD<videoId>) diversificado por género/artistas similares
      fetchRelatedTracks(item.id, item.title, item.artist, item.duration).then((mixTracks) => {
        if (!mixTracks || mixTracks.length === 0) return;
        const latest = usePlayerStore.getState();
        if (latest.activeMusicPlatform !== 'youtube') return;
        const active = latest.currentTrack;
        if (!active || (active.id !== track.id && active.youtubeId !== item.id)) return;

        const existingIds = new Set([active.id, active.youtubeId, item.id].filter(Boolean));
        const freshMix = mixTracks.filter(
          (r) => !existingIds.has(r.id) && !(r.youtubeId && existingIds.has(r.youtubeId))
        );
        if (freshMix.length > 0) {
          latest.setPlatformSessionQueue('youtube', [active, ...freshMix], 0);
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

  const handleSelectSpotifyTrack = async (track: Track, _idx: number) => {
    const uri = track.spotifyUri || track.id;
    if (!uri) return;
    pushRecentSearch(searchQuery || track.title);
    setLoadingTrackId(track.id);
    try {
      // Exclusión mutua inmediata antes de iniciar nueva pista desde el buscador.
      // Enviamos SOLO la pista elegida (`[uri]`) con `contextUri: null` para evitar reproducir
      // en bucle los demás resultados de búsqueda o heredar la playlist anterior.
      usePlayerStore.getState().stopAllExcept('spotify-sdk');
      const ok = await playUri(uri, null, [uri], {
        track,
        queueTracks: [track],
      });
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

  // Búsqueda por frase de letra (LRCLIB vía backend)
  useEffect(() => {
    if (!isMiniPlayerOpen || searchSource !== 'lyrics') return;
    const q = searchQuery.trim();
    if (q.length < 3) {
      setLyricsResults([]);
      setIsSearchingLyrics(false);
      return;
    }
    let cancelled = false;
    setIsSearchingLyrics(true);
    const timer = setTimeout(() => {
      fetch(`/api/lyrics/search?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!cancelled) {
            setLyricsResults(Array.isArray(data?.results) ? data.results : []);
          }
        })
        .catch(() => {
          if (!cancelled) setLyricsResults([]);
        })
        .finally(() => {
          if (!cancelled) setIsSearchingLyrics(false);
        });
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isMiniPlayerOpen, searchSource, searchQuery]);

  const populateYouTubeMixBehindTrack = (seedTrack: Track, seedVideoId: string) => {
    void fetchRelatedTracks(
      seedVideoId,
      seedTrack.title,
      seedTrack.artist,
      seedTrack.duration
    ).then((mixTracks) => {
      if (!mixTracks || mixTracks.length === 0) return;
      const latest = usePlayerStore.getState();
      if (latest.activeMusicPlatform !== 'youtube') return;
      const active = latest.currentTrack;
      if (!active || (active.id !== seedTrack.id && active.youtubeId !== seedVideoId)) return;

      const existingIds = new Set([active.id, active.youtubeId, seedVideoId].filter(Boolean));
      const freshMix = mixTracks.filter(
        (r) => !existingIds.has(r.id) && !(r.youtubeId && existingIds.has(r.youtubeId))
      );
      if (freshMix.length > 0) {
        latest.setPlatformSessionQueue('youtube', [active, ...freshMix], 0);
      }
    });
  };

  const handleSelectLyricsMatch = async (item: {
    id: string;
    youtubeId?: string;
    thumbnail?: string;
    title: string;
    artist: string;
  }) => {
    pushRecentSearch(searchQuery || item.title);
    setLoadingTrackId(item.id);
    try {
      // Buscador contextual: si estamos en el entorno de Spotify, reproducir dentro de Spotify
      // sin mezclar ni cambiar a la cola de YouTube.
      if (primarySearchPlatform === 'spotify' && isSpotifyConnected) {
        const matches = await searchSpotifyTracks(`${item.title} ${item.artist}`, 5);
        if (matches.length > 0) {
          const top = matches[0];
          const uri = top.spotifyUri || top.id;
          const orderedUris = matches
            .map((t) => t.spotifyUri || t.id)
            .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
          const ok = await playUri(uri, null, orderedUris, { track: top, queueTracks: matches });
          if (ok) {
            setMiniPlayerOpen(false);
          }
          return;
        }
      }

      if (item.youtubeId) {
        const track = await loadYouTubeTrack(item.youtubeId, {
          title: item.title,
          artist: item.artist,
          thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${item.youtubeId}/hqdefault.jpg`,
        });
        setQueue([track], 0);
        populateYouTubeMixBehindTrack(track, item.youtubeId);
        setMiniPlayerOpen(false);
        return;
      }

      const res = await fetch(
        `/api/youtube/search?q=${encodeURIComponent(`${item.artist} ${item.title} official audio`)}&type=video`
      );
      const data = res.ok ? await res.json() : null;
      const first = (
        Array.isArray(data?.results) ? data.results : Array.isArray(data?.videos) ? data.videos : []
      )[0];
      if (first?.id) {
        const track = await loadYouTubeTrack(first.id, {
          title: item.title,
          artist: item.artist,
          thumbnail: first.thumbnail || `https://i.ytimg.com/vi/${first.id}/hqdefault.jpg`,
        });
        setQueue([track], 0);
        populateYouTubeMixBehindTrack(track, first.id);
        setMiniPlayerOpen(false);
      }
    } finally {
      setLoadingTrackId(null);
    }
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
            className="aura-search-popup fixed bottom-[114px] sm:bottom-[104px] inset-x-2.5 sm:inset-x-auto sm:left-5 z-50 sm:w-[376px] max-h-[calc(100dvh-11.5rem)] flex flex-col rounded-[28px] overflow-hidden ios-glass-sheet pointer-events-auto select-none font-sans text-white"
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
                      : searchSource === 'lyrics'
                        ? 'bg-white/[0.08] border-white/[0.16] text-white/90'
                        : 'bg-red-500/15 border-red-400/25 text-red-400'
                  }`}
                >
                  {searchSource === 'lyrics' ? (
                    <AlignLeft className="w-3.5 h-3.5" />
                  ) : searchSource === 'spotify' ? (
                    <Search className="w-3.5 h-3.5" />
                  ) : (
                    <YouTubeIcon className="w-3.5 h-3.5" />
                  )}
                </span>
                <span className="font-aesthetic text-[15px] text-white tracking-[-0.02em] truncate">
                  {searchSource === 'spotify'
                    ? 'Buscar en Spotify'
                    : searchSource === 'lyrics'
                      ? 'Buscar por letra'
                      : 'Buscar en YouTube'}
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

            {/* Selector de fuente coherente con el servicio activo (YouTube o Spotify + Por letra) */}
            <div className="px-4 pt-3 pb-2.5 flex flex-col gap-2.5 shrink-0">
              <div className="optical-pill-tabs grid grid-cols-2 gap-1">
                {primarySearchPlatform === 'youtube' ? (
                  <button
                    type="button"
                    onClick={() => setSearchSource('youtube')}
                    className={`ios-press h-7 rounded-full text-[11px] font-semibold transition-[transform,background-color,color] duration-150 cursor-pointer flex items-center justify-center gap-1 ${
                      searchSource === 'youtube' ? 'ios-pill-active' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    <YouTubeIcon className="w-3 h-3" />
                    <span>YouTube</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSearchSource('spotify')}
                    className={`ios-press h-7 rounded-full text-[11px] font-semibold transition-[transform,background-color,color] duration-150 cursor-pointer flex items-center justify-center gap-1 ${
                      searchSource === 'spotify' ? 'ios-pill-active' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954]" />
                    <span>Spotify</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSearchSource('lyrics')}
                  className={`ios-press h-7 rounded-full text-[11px] font-semibold transition-[transform,background-color,color] duration-150 cursor-pointer flex items-center justify-center gap-1 ${
                    searchSource === 'lyrics' ? 'ios-pill-active' : 'text-white/65 hover:text-white'
                  }`}
                >
                  <span>Por letra</span>
                </button>
              </div>

              <div className="glass-input relative flex items-center h-10 px-3">
                <Search className="w-3.5 h-3.5 text-white/50 pointer-events-none shrink-0 mr-2" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && searchQuery) {
                      e.stopPropagation();
                      setSearchQuery('');
                    }
                  }}
                  placeholder={
                    searchSource === 'spotify'
                      ? 'Buscar canción o artista en Spotify…'
                      : searchSource === 'lyrics'
                        ? 'Escribe una frase que recuerdes de la letra…'
                        : 'Canción, artista o playlist en YouTube…'
                  }
                  className="w-full bg-transparent text-[13px] text-white placeholder:text-white/45 focus:outline-none"
                />
                {(searchSource === 'spotify'
                  ? isSearchingSpotify
                  : searchSource === 'lyrics'
                    ? isSearchingLyrics
                    : isSearching) ? (
                  <Loader2 className="w-3.5 h-3.5 text-white/80 animate-spin shrink-0 ml-2" />
                ) : searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Limpiar búsqueda"
                    className="ios-press text-white/50 hover:text-white cursor-pointer shrink-0 ml-2"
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
              {/* Historial de búsquedas recientes (estilo Square) cuando el buscador está vacío */}
              {!searchQuery.trim() && recentSearches.length > 0 && (
                <div className="space-y-1.5 pb-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[10.5px] font-mono uppercase tracking-wider text-white/50">
                      Búsquedas recientes
                    </span>
                    <button
                      type="button"
                      onClick={clearRecentSearches}
                      className="text-[10.5px] text-white/45 hover:text-white cursor-pointer"
                    >
                      Limpiar
                    </button>
                  </div>
                  <div className="flex flex-col gap-1">
                    {recentSearches.map((term) => (
                      <div
                        key={term}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.05] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => setSearchQuery(term)}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <Clock className="w-3.5 h-3.5 text-white/40 shrink-0" />
                          <span className="text-xs text-white/85 truncate">{term}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeRecentSearch(term)}
                          aria-label={`Quitar ${term}`}
                          className="text-white/35 hover:text-white p-0.5 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Sugerencias instantáneas InnerTube al escribir en YouTube */}
              {searchSource === 'youtube' && searchQuery.trim().length >= 2 && suggestions.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 shrink-0">
                  {suggestions.map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => setSearchQuery(sug)}
                      className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] text-[11px] text-white/80 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      {sug}
                    </button>
                  ))}
                </div>
              )}

              {searchSource === 'lyrics' ? (
                isSearchingLyrics && lyricsResults.length === 0 ? (
                  <div className="py-10 flex flex-col items-center justify-center gap-2 text-white/55 text-xs">
                    <Loader2 className="w-5 h-5 text-white/75 animate-spin" />
                    <span>Buscando coincidencias de letra…</span>
                  </div>
                ) : searchQuery.trim().length < 3 ? (
                  <div className="py-8 text-center text-xs text-white/50 flex flex-col items-center gap-2 px-4">
                    <AlignLeft className="w-5 h-5 text-white/30" />
                    <span className="font-editorial-serif italic text-[13px] text-white/60">
                      Escribe al menos 3 letras de un verso para encontrar la canción
                    </span>
                  </div>
                ) : lyricsResults.length === 0 ? (
                  <div className="py-10 text-center text-xs text-white/45">
                    Sin canciones con esa frase: «{searchQuery}»
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {lyricsResults.map((item) => (
                      <button
                        key={`lyr_${item.id}`}
                        type="button"
                        onClick={() => void handleSelectLyricsMatch(item)}
                        className="cv-track-row group w-full text-left flex items-center gap-2.5 p-2 rounded-[18px] bg-white/[0.03] hover:bg-white/[0.09] border border-white/[0.06] hover:border-white/[0.16] transition-all cursor-pointer"
                      >
                        <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-white/[0.06] border border-white/10 shrink-0 flex items-center justify-center text-white/60">
                          {item.thumbnail ? (
                            <img
                              src={item.thumbnail}
                              alt={item.title}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <AlignLeft className="w-4 h-4" />
                          )}
                          {loadingTrackId === item.id ? (
                            <div className="absolute inset-0 bg-black/65 flex items-center justify-center">
                              <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
                            </div>
                          ) : (
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <Play className="w-3.5 h-3.5 text-white fill-current" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-aesthetic text-[13px] text-white truncate">{item.title}</p>
                          <p className="text-[11.5px] text-white/65 truncate">{item.artist}</p>
                          {item.snippet && (
                            <p className="font-editorial-serif italic text-[11.5px] text-white/50 truncate mt-0.5">
                              “{item.snippet}”
                            </p>
                          )}
                        </div>
                        <span className="text-[10.5px] font-mono tabular-nums text-white/45 group-hover:text-white/75 shrink-0">
                          {item.duration > 0 ? formatTime(item.duration) : item.source || 'LRC'}
                        </span>
                      </button>
                    ))}
                  </div>
                )
              ) : searchSource === 'spotify' ? (
                !isSpotifyConnected ? (
                  <div className="py-8 px-3 text-center flex flex-col items-center gap-3">
                    <p className="text-xs text-white/65">
                      Conecta tu cuenta de Spotify para buscar y reproducir canciones directamente desde el buscador.
                    </p>
                    <button
                      type="button"
                      onClick={() => void connectSpotify()}
                      className="px-4 py-2 rounded-full ios-pill-active text-xs font-semibold cursor-pointer ios-press"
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
                      className="cv-track-row group w-full text-left flex items-center justify-between p-2 rounded-[18px] bg-white/[0.03] hover:bg-white/[0.09] border border-white/[0.06] hover:border-white/[0.16] transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-white/[0.06] shrink-0 border border-white/10">
                          {track.coverUrl ? (
                            <img
                              src={track.coverUrl}
                              alt={track.title}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-white/60">
                              <Play className="w-3.5 h-3.5" />
                            </div>
                          )}
                          {loadingTrackId === track.id ? (
                            <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                              <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
                            </div>
                          ) : (
                            <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <Play className="w-3.5 h-3.5 text-white fill-current" />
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
                        <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-white/[0.06] shrink-0 border border-white/10 flex items-center justify-center text-white/60">
                          {item.thumbnail ? (
                            <img
                              src={item.thumbnail}
                              alt={item.title}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                if (item.type === 'playlist') {
                                  (e.target as HTMLImageElement).style.display = 'none';
                                } else {
                                  (e.target as HTMLImageElement).src = `https://img.youtube.com/vi/${item.id}/hqdefault.jpg`;
                                }
                              }}
                            />
                          ) : (
                            <ListMusic className="w-4 h-4" />
                          )}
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
