import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Heart,
  Loader2,
  Music,
  Play,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { useDebounce } from '../../hooks/useDebounce';
import { searchHistoryService } from '../../services/pinnedAndSearchHistoryService';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';
import { resolveYouTubeIdForTrack } from '../../services/linerRadioService';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import type { Track } from '../../types/audio';

type SearchFilter = 'all' | 'songs' | 'lyrics' | 'library';

interface LyricsHit {
  id: string;
  title: string;
  artist: string;
  snippet?: string;
  thumbnail?: string;
}

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * MochySearchPage — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/pages/search.rs`:
 *  - Campo de búsqueda Mochy con historial en chips, cápsulas de filtro (`Todo · Canciones · Por letra · Biblioteca`),
 *    coincidencias instantáneas de biblioteca y resultados aislados para Spotify / YouTube Music.
 */
export const MochySearchPage: React.FC = React.memo(() => {
  const openArtist = useMochyStore((s) => s.openArtist);
  const { activeMusicPlatform, isSpotifyConnected, favorites, playlists, toggleFavorite } =
    usePlayerStore(
      useShallow((s) => ({
        activeMusicPlatform: s.activeMusicPlatform,
        isSpotifyConnected: s.isSpotifyConnected,
        favorites: s.favorites,
        playlists: s.playlists,
        toggleFavorite: s.toggleFavorite,
      }))
    );

  const { searchYouTube, searchResults, isSearching, loadYouTubeTrack, playTrack } =
    useAudioPlayerActions();
  const { searchSpotifyTracks, playUri } = useSpotifyPlayer();
  const isSpotifyMode = isSpotifyConnected && activeMusicPlatform === 'spotify';

  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query, 280);
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [history, setHistory] = useState<string[]>(() => searchHistoryService.getHistory());
  const [spResults, setSpResults] = useState<Track[]>([]);
  const [searchingSp, setSearchingSp] = useState(false);
  const [lyricsHits, setLyricsHits] = useState<LyricsHit[]>([]);
  const [searchingLyrics, setSearchingLyrics] = useState(false);

  useEffect(() => {
    return searchHistoryService.subscribe(() => setHistory(searchHistoryService.getHistory()));
  }, []);

  // Disparar búsqueda real en YouTube, Spotify o Por Letra según filtro y entorno
  useEffect(() => {
    const q = debouncedQuery.trim();
    if (q.length < 2) {
      setSpResults([]);
      setLyricsHits([]);
      return;
    }

    let cancelled = false;
    if (filter === 'lyrics') {
      setSearchingLyrics(true);
      const base = resolveBackendBaseUrl();
      void fetch(`${base}/api/lyrics/search?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (cancelled || !data) return;
          const items: Array<Record<string, unknown>> = Array.isArray(data.results)
            ? data.results
            : Array.isArray(data.tracks)
              ? data.tracks
              : [];
          setLyricsHits(
            items.slice(0, 20).map((it, idx) => ({
              id: String(it.id || `lyr-${idx}`),
              title: String(it.title || it.trackName || 'Sin título'),
              artist: String(it.artist || it.artistName || 'Artista'),
              snippet: typeof it.snippet === 'string' ? it.snippet : typeof it.syncedLyrics === 'string' ? it.syncedLyrics.slice(0, 90) : undefined,
              thumbnail: typeof it.thumbnail === 'string' ? it.thumbnail : typeof it.coverUrl === 'string' ? it.coverUrl : undefined,
            }))
          );
        })
        .catch(() => {
          if (!cancelled) setLyricsHits([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingLyrics(false);
        });
      return () => {
        cancelled = true;
      };
    }

    if (filter === 'library') return;

    if (isSpotifyMode) {
      setSearchingSp(true);
      void searchSpotifyTracks(q, 24)
        .then((tracks) => {
          if (!cancelled) setSpResults(tracks);
        })
        .catch(() => {
          if (!cancelled) setSpResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingSp(false);
        });
    } else {
      void searchYouTube(q);
    }

    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, filter, isSpotifyMode, searchSpotifyTracks, searchYouTube]);

  // Coincidencias instantáneas de tu biblioteca local / favoritos
  const libraryHits = useMemo<Track[]>(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const pool = [...favorites, ...playlists.flatMap((p) => p.tracks)].filter((t) =>
      isSpotifyMode ? t.sourceType === 'spotify' : t.sourceType !== 'spotify'
    );
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const tr of pool) {
      const k = tr.spotifyUri || tr.youtubeId || tr.id;
      if (seen.has(k)) continue;
      if (tr.title.toLowerCase().includes(q) || tr.artist.toLowerCase().includes(q)) {
        seen.add(k);
        out.push(tr);
      }
      if (out.length >= 12) break;
    }
    return out;
  }, [query, favorites, playlists, isSpotifyMode]);

  const ytTracks = useMemo<Track[]>(
    () =>
      (searchResults || []).map((item) => ({
        id: `yt_${item.id}`,
        youtubeId: item.id,
        title: item.title,
        artist: item.artist || 'YouTube',
        album: '',
        duration: item.duration || 0,
        coverUrl: item.thumbnail || `https://i.ytimg.com/vi/${item.id}/mqdefault.jpg`,
        sourceType: 'youtube',
        addedAt: Date.now(),
      })),
    [searchResults]
  );

  const remoteTracks = isSpotifyMode ? spResults : ytTracks;
  const busy = filter === 'lyrics' ? searchingLyrics : isSpotifyMode ? searchingSp : isSearching;

  const handlePlayTrack = (tr: Track, list?: Track[]) => {
    if (query.trim().length >= 2) searchHistoryService.record(query.trim());
    if (tr.spotifyUri && isSpotifyConnected) {
      const uris = (list || [])
        .map((x) => x.spotifyUri)
        .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
      void playUri(tr.spotifyUri, null, uris.length > 0 ? uris : undefined, { track: tr, queueTracks: list });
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
  };

  const handlePlayLyricsHit = async (hit: LyricsHit) => {
    if (query.trim().length >= 2) searchHistoryService.record(query.trim());
    if (isSpotifyMode) {
      const found = await searchSpotifyTracks(`${hit.title} ${hit.artist}`, 3);
      if (found[0]?.spotifyUri) {
        void playUri(found[0].spotifyUri, null, undefined, { track: found[0] });
        return;
      }
    }
    const ytId = await resolveYouTubeIdForTrack(hit.title, hit.artist);
    if (ytId) {
      void loadYouTubeTrack(ytId, {
        title: hit.title,
        artist: hit.artist,
        thumbnail: hit.thumbnail,
      });
    }
  };

  const topResult = filter === 'all' && remoteTracks.length > 0 ? remoteTracks[0] : null;
  const listTracks = filter === 'library' ? libraryHits : topResult ? remoteTracks.slice(1) : remoteTracks;

  return (
    <div className="w-full min-h-full px-[24px] py-[20px] space-y-[18px] select-none">
      {/* Barra de búsqueda Mochy */}
      <div className="flex flex-col gap-[12px]">
        <div className="lg-surface relative flex items-center h-[42px] px-[14px] rounded-[12px] focus-within:border-[var(--lg-border-strong)] focus-within:bg-[var(--lg-surface-hover)] transition-colors">
          <Search className="w-[16px] h-[16px] text-white/48 mr-[10px] shrink-0" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim().length >= 2) {
                searchHistoryService.record(query.trim());
              } else if (e.key === 'Escape' && query) {
                setQuery('');
              }
            }}
            placeholder={
              filter === 'lyrics'
                ? 'Escribe una frase de la letra...'
                : isSpotifyMode
                  ? 'Buscar canciones, álbumes o artistas en Spotify...'
                  : 'Buscar canciones, vídeos o artistas en YouTube...'
            }
            aria-label="Buscar música"
            autoFocus
            className="flex-1 bg-transparent outline-none text-[14px] font-medium text-white placeholder:text-white/42"
          />
          {busy ? (
            <Loader2 className="w-[16px] h-[16px] text-white/65 animate-spin shrink-0 ml-2" />
          ) : (
            query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpiar búsqueda"
                className="w-6 h-6 rounded-full hover:bg-[var(--lg-surface-hover)] flex items-center justify-center text-white/55 hover:text-white cursor-pointer ml-2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )
          )}
        </div>

        {/* Cápsulas de filtro Mochy */}
        <div className="flex items-center gap-[8px] flex-wrap">
          {(
            [
              ['all', 'Todo'],
              ['songs', 'Canciones'],
              ['lyrics', 'Por letra'],
              ['library', 'En tu biblioteca'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-active={filter === id ? 'true' : undefined}
              onClick={() => setFilter(id)}
              className="mochy-filter-capsule cursor-pointer"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Estado inicial: Búsquedas recientes */}
      {query.trim().length < 2 ? (
        <div className="space-y-[14px] pt-[6px]">
          {history.length > 0 ? (
            <>
              <div className="flex items-center gap-2 text-[12px] font-semibold text-white/50">
                <Clock className="w-3.5 h-3.5" />
                <span>Búsquedas recientes</span>
              </div>
              <div className="flex flex-wrap gap-[8px]">
                {history.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setQuery(term)}
                    className="mochy-filter-capsule cursor-pointer"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="py-[56px] text-center text-[13.5px] text-white/45">
              Escribe un título, artista o fragmento de letra para buscar en{' '}
              {isSpotifyMode ? 'Spotify' : 'YouTube Music'}.
            </div>
          )}
        </div>
      ) : filter === 'lyrics' ? (
        /* Resultados por letra */
        <div className="space-y-[4px]">
          {lyricsHits.length === 0 && !busy ? (
            <p className="py-12 text-center text-[13.5px] text-white/48">
              No se encontraron letras para «{query}».
            </p>
          ) : (
            lyricsHits.map((hit) => (
              <div
                key={hit.id}
                role="button"
                tabIndex={0}
                onClick={() => void handlePlayLyricsHit(hit)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') void handlePlayLyricsHit(hit);
                }}
                className="group p-[10px] rounded-[10px] hover:bg-[var(--lg-surface-hover)] flex items-center gap-[12px] cursor-pointer transition-colors"
              >
                <div className="lg-surface w-[42px] h-[42px] rounded-[8px] overflow-hidden shrink-0 flex items-center justify-center">
                  {hit.thumbnail ? (
                    <img src={optimizeThumbnailUrl(hit.thumbnail, 100)} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  ) : (
                    <Music className="w-4 h-4 text-white/35" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-semibold text-white truncate">{hit.title}</p>
                  <p className="text-[12px] text-white/60 truncate">{hit.artist}</p>
                  {hit.snippet && (
                    <p className="text-[11.5px] text-white/42 truncate mt-0.5 italic">“{hit.snippet}”</p>
                  )}
                </div>
                <Play className="w-4 h-4 text-white/65 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 fill-current" />
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-[22px]">
          {/* Mejor resultado (`Top Result` estilo Mochy) */}
          {topResult && (
            <section className="space-y-[8px]">
              <h2 className="text-[16px] font-bold tracking-[-0.015em] text-white">Mejor resultado</h2>
              <div
                role="button"
                tabIndex={0}
                onClick={() => handlePlayTrack(topResult, remoteTracks)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') handlePlayTrack(topResult, remoteTracks);
                }}
                className="mochy-surface group p-[14px] max-w-[460px] flex items-center gap-[14px] cursor-pointer"
              >
                <div className="lg-surface w-[64px] h-[64px] rounded-[10px] overflow-hidden shrink-0 flex items-center justify-center">
                  {topResult.coverUrl ? (
                    <img
                      src={optimizeThumbnailUrl(topResult.coverUrl, 160)}
                      alt={topResult.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Music className="w-6 h-6 text-white/35" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[16px] font-bold text-white truncate leading-tight">
                    {topResult.title}
                  </p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openArtist({ name: topResult.artist.split(',')[0].trim(), imageUrl: topResult.coverUrl });
                    }}
                    className="text-[12.5px] text-white/65 hover:text-white hover:underline truncate mt-[3px] block cursor-pointer"
                  >
                    {topResult.artist}
                  </button>
                </div>
                <span className="w-[38px] h-[38px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center shrink-0">
                  <Play className="w-[15px] h-[15px] fill-current translate-x-[0.5px]" />
                </span>
              </div>
            </section>
          )}

          {/* Lista de canciones (`48px` filas Mochy) */}
          <section className="space-y-[8px]">
            <h2 className="text-[16px] font-bold tracking-[-0.015em] text-white">
              {filter === 'library' ? 'Coincidencias en tu biblioteca' : 'Canciones'}
            </h2>
            {listTracks.length === 0 && !busy ? (
              <p className="text-[13px] text-white/48 py-6">Sin resultados para «{query}».</p>
            ) : (
              <div className="flex flex-col gap-[2px]">
                {listTracks.map((tr) => {
                  const isFav = favorites.some((f) => f.id === tr.id);
                  const dur = fmtDur(tr.duration);
                  return (
                    <div
                      key={tr.spotifyUri || tr.youtubeId || tr.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => handlePlayTrack(tr, remoteTracks)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') handlePlayTrack(tr, remoteTracks);
                      }}
                      className="mochy-track-row group px-[8px] flex items-center gap-[10px] cursor-pointer"
                    >
                      <div className="lg-surface relative w-[40px] h-[40px] rounded-[6px] overflow-hidden shrink-0 flex items-center justify-center">
                        {tr.coverUrl ? (
                          <img
                            src={optimizeThumbnailUrl(tr.coverUrl, 100)}
                            alt={tr.title}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Music className="w-4 h-4 text-white/35" />
                        )}
                        <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <Play className="w-3.5 h-3.5 text-white fill-white translate-x-[0.5px]" />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-white truncate leading-tight">
                          {tr.title}
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openArtist({ name: tr.artist.split(',')[0].trim(), imageUrl: tr.coverUrl });
                          }}
                          className="text-[11.5px] text-white/55 hover:text-white hover:underline truncate mt-[2px] block cursor-pointer"
                        >
                          {tr.artist}
                        </button>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openArtist({ name: tr.artist.split(',')[0].trim(), imageUrl: tr.coverUrl });
                          }}
                          aria-label={`Ver artista ${tr.artist}`}
                          className="w-7 h-7 rounded-[6px] opacity-0 group-hover:opacity-100 hover:bg-white/[0.08] flex items-center justify-center text-white/60 hover:text-white cursor-pointer"
                        >
                          <UserRound className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavorite(tr);
                          }}
                          aria-label="Favorito"
                          className={`cursor-pointer ${
                            isFav ? 'text-[#e4e4e7]' : 'text-white/35 opacity-0 group-hover:opacity-100 hover:text-white'
                          }`}
                        >
                          <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                        </button>
                        {dur && (
                          <span className="font-mono text-[11px] tabular-nums text-white/42 min-w-[32px] text-right">
                            {dur}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
});

MochySearchPage.displayName = 'MochySearchPage';
export default MochySearchPage;
