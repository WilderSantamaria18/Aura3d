import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Disc3,
  Loader2,
  Music,
  Play,
  Shuffle,
  UserRound,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';
import { resolveYouTubeIdForTrack } from '../../services/linerRadioService';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import type { Track } from '../../types/audio';

interface ArtistAlbum {
  id: string;
  title: string;
  year?: string;
  coverUrl?: string;
  spotifyUri?: string;
}

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * MochyArtistPage — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/pages/artist.rs`:
 *  - Botón Volver píldora (`32px`), lavado ambiental superior, avatar circular + nombre `34px bold`
 *  - Top canciones (`48px` filas Mochy) + estantería de álbumes (`138px` covers)
 */
export const MochyArtistPage: React.FC<{ artistName: string; initialImage?: string }> = React.memo(
  ({ artistName, initialImage }) => {
    const { openArtist, openCollection } = useMochyStore(
      useShallow((s) => ({
        openArtist: s.openArtist,
        openCollection: s.openCollection,
      }))
    );

    const { isSpotifyConnected, activeMusicPlatform, setQueue } = usePlayerStore(
      useShallow((s) => ({
        isSpotifyConnected: s.isSpotifyConnected,
        activeMusicPlatform: s.activeMusicPlatform,
        setQueue: s.setQueue,
      }))
    );

    const { loadYouTubeTrack, playTrack } = useAudioPlayerActions();
    const { searchSpotifyTracks, playUri, playSpotifyAlbum } = useSpotifyPlayer();
    const isSpotifyMode = isSpotifyConnected && activeMusicPlatform === 'spotify';

    const [loading, setLoading] = useState(true);
    const [avatarUrl, setAvatarUrl] = useState(initialImage || '');
    const [topTracks, setTopTracks] = useState<Track[]>([]);
    const [albums, setAlbums] = useState<ArtistAlbum[]>([]);

    useEffect(() => {
      let alive = true;
      setLoading(true);
      const base = resolveBackendBaseUrl();
      void fetch(`${base}/api/music/artist?name=${encodeURIComponent(artistName)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!alive || !data) return;
          if (typeof data.imageUrl === 'string' && data.imageUrl) setAvatarUrl(data.imageUrl);
          else if (typeof data.avatar === 'string' && data.avatar) setAvatarUrl(data.avatar);

          const rawTracks: Array<Record<string, unknown>> = Array.isArray(data.topTracks)
            ? data.topTracks
            : Array.isArray(data.songs)
              ? data.songs
              : [];
          const mappedTracks: Track[] = rawTracks
            .map((t, idx): Track | null => {
              const title = String(t.title || t.name || '').trim();
              if (!title) return null;
              const ytId = typeof t.youtubeId === 'string' ? t.youtubeId : typeof t.videoId === 'string' ? t.videoId : undefined;
              const spUri = typeof t.spotifyUri === 'string' ? t.spotifyUri : undefined;
              return {
                id: String(t.id || spUri || ytId || `art-tr-${idx}`),
                youtubeId: ytId,
                spotifyUri: spUri,
                title,
                artist: String(t.artist || artistName),
                album: String(t.album || ''),
                duration: Number(t.duration) || 0,
                coverUrl: String(t.coverUrl || t.thumbnail || initialImage || ''),
                sourceType: spUri && isSpotifyMode ? 'spotify' : 'youtube',
                addedAt: Date.now(),
              };
            })
            .filter((x): x is Track => Boolean(x));
          setTopTracks(mappedTracks);

          const rawAlbums: Array<Record<string, unknown>> = Array.isArray(data.albums)
            ? data.albums
            : [];
          setAlbums(
            rawAlbums.map((a, idx) => ({
              id: String(a.id || `alb-${idx}`),
              title: String(a.title || a.name || 'Álbum'),
              year: typeof a.year === 'string' ? a.year : typeof a.releaseDate === 'string' ? a.releaseDate.slice(0, 4) : undefined,
              coverUrl: String(a.coverUrl || a.thumbnail || ''),
              spotifyUri: typeof a.uri === 'string' ? a.uri : undefined,
            }))
          );
        })
        .catch(() => undefined)
        .finally(() => {
          if (alive) setLoading(false);
        });
      return () => {
        alive = false;
      };
    }, [artistName, initialImage, isSpotifyMode]);

    const handlePlayTrack = async (tr: Track, shuffled = false) => {
      if (isSpotifyMode) {
        if (tr.spotifyUri) {
          void playUri(tr.spotifyUri, null, undefined, { track: tr });
          return;
        }
        const found = await searchSpotifyTracks(`${tr.title} ${artistName}`, 4);
        if (found[0]?.spotifyUri) {
          void playUri(found[0].spotifyUri, null, undefined, { track: found[0] });
          return;
        }
      }
      const list = shuffled ? [...topTracks].sort(() => Math.random() - 0.5) : topTracks;
      setQueue(list);
      if (tr.youtubeId) {
        void loadYouTubeTrack(tr.youtubeId, {
          title: tr.title,
          artist: tr.artist,
          thumbnail: tr.coverUrl,
        });
        return;
      }
      const ytId = await resolveYouTubeIdForTrack(tr.title, tr.artist);
      if (ytId) {
        void loadYouTubeTrack(ytId, {
          title: tr.title,
          artist: tr.artist,
          thumbnail: tr.coverUrl,
        });
        return;
      }
      playTrack(tr);
    };

    return (
      <div className="relative w-full min-h-full select-none pb-[36px]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[240px]"
          style={{
            background:
              'linear-gradient(180deg, rgba(var(--album-primary-rgb, 165, 198, 255), 0.16) 0%, transparent 100%)',
          }}
        />

        <div className="relative z-10 px-[24px] pt-[20px] space-y-[24px]">
          <button
            type="button"
            onClick={() => openArtist(null)}
            className="lg-surface h-[32px] px-[12px] rounded-[16px] hover:bg-[var(--lg-surface-hover)] inline-flex items-center gap-[6px] text-[13px] font-bold text-white cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-[13px] h-[13px]" />
            <span>Volver</span>
          </button>

          {/* Hero del Artista */}
          <div className="flex flex-col sm:flex-row items-start sm:items-end gap-[20px]">
            <div className="lg-surface w-[132px] h-[132px] sm:w-[152px] sm:h-[152px] rounded-full overflow-hidden shadow-[0_18px_40px_rgba(0,0,0,0.55)] shrink-0 flex items-center justify-center">
              {avatarUrl ? (
                <img
                  src={optimizeThumbnailUrl(avatarUrl, 320)}
                  alt={artistName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <UserRound className="w-12 h-12 text-white/35" />
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-[8px]">
              <p className="text-[11.5px] font-semibold uppercase tracking-wider text-white/50">
                Artista
              </p>
              <h1 className="text-[30px] sm:text-[36px] font-bold tracking-[-0.035em] text-white leading-[1.08] truncate">
                {artistName}
              </h1>
              {topTracks.length > 0 && (
                <div className="flex items-center gap-[8px] pt-[6px]">
                  <button
                    type="button"
                    onClick={() => void handlePlayTrack(topTracks[0], false)}
                    className="lg-play-pill h-[34px] px-[18px] rounded-full text-[13px] font-bold inline-flex items-center gap-[6px] cursor-pointer"
                  >
                    <Play className="w-[13px] h-[13px] fill-current" />
                    <span>Reproducir</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const pick = topTracks[Math.floor(Math.random() * topTracks.length)];
                      if (pick) void handlePlayTrack(pick, true);
                    }}
                    className="lg-surface h-[34px] px-[15px] rounded-full hover:bg-[var(--lg-surface-hover)] text-[13px] font-semibold text-white/88 inline-flex items-center gap-[6px] cursor-pointer transition-colors"
                  >
                    <Shuffle className="w-[13px] h-[13px]" />
                    <span>Aleatorio</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {loading ? (
            <div className="py-10 flex items-center gap-2 text-[13px] text-white/55">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Cargando discografía de {artistName}...</span>
            </div>
          ) : (
            <>
              {/* Top Canciones (`48px` filas Mochy) */}
              {topTracks.length > 0 && (
                <section className="space-y-[8px]">
                  <h2 className="text-[19px] font-bold tracking-[-0.015em] text-white">Populares</h2>
                  <div className="flex flex-col gap-[2px]">
                    {topTracks.slice(0, 10).map((tr, idx) => (
                      <div
                        key={tr.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => void handlePlayTrack(tr)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') void handlePlayTrack(tr);
                        }}
                        className="mochy-track-row group px-[8px] flex items-center gap-[10px] cursor-pointer"
                      >
                        <span className="w-[22px] font-mono text-[12px] tabular-nums text-right text-white/42 group-hover:text-white">
                          {idx + 1}
                        </span>
                        <div className="lg-surface w-[40px] h-[40px] rounded-[6px] overflow-hidden shrink-0 flex items-center justify-center">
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
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold text-white truncate">{tr.title}</p>
                          <p className="text-[11.5px] text-white/55 truncate">{tr.album || artistName}</p>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-white/42">
                          {fmtDur(tr.duration)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Álbumes (`138px` covers Mochy) */}
              {albums.length > 0 && (
                <section className="space-y-[10px]">
                  <h2 className="text-[19px] font-bold tracking-[-0.015em] text-white">Álbumes</h2>
                  <div className="flex gap-[16px] overflow-x-auto pb-[6px] liquid-glass-scrollbar">
                    {albums.map((alb) => (
                      <div
                        key={alb.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          if (alb.spotifyUri && isSpotifyMode) {
                            void playSpotifyAlbum(alb.spotifyUri);
                          } else {
                            openCollection({
                              kind: 'spotify-album',
                              id: alb.id,
                              title: alb.title,
                              coverUrl: alb.coverUrl,
                              uri: alb.spotifyUri,
                            });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            if (alb.spotifyUri && isSpotifyMode) void playSpotifyAlbum(alb.spotifyUri);
                          }
                        }}
                        className="group shrink-0 w-[138px] p-[6px] rounded-[12px] hover:bg-[var(--lg-surface-hover)] cursor-pointer transition-colors"
                      >
                        <div className="lg-surface w-[126px] h-[126px] rounded-[10px] overflow-hidden flex items-center justify-center">
                          {alb.coverUrl ? (
                            <img
                              src={optimizeThumbnailUrl(alb.coverUrl, 260)}
                              alt={alb.title}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Disc3 className="w-8 h-8 text-white/25" />
                          )}
                        </div>
                        <p className="text-[13px] font-semibold text-white truncate mt-[8px]">{alb.title}</p>
                        {alb.year && (
                          <p className="text-[11.5px] font-mono tabular-nums text-white/50 mt-[2px]">
                            {alb.year}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    );
  }
);

MochyArtistPage.displayName = 'MochyArtistPage';
export default MochyArtistPage;
