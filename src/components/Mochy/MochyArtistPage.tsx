import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Disc3,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  Music,
  Play,
  Radio,
  Shuffle,
  UserRound,
  Video,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { spotifyFetch, useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';
import { fetchSimilarTracksForSeed, resolveYouTubeIdForTrack } from '../../services/linerRadioService';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import type { Track } from '../../types/audio';

interface ArtistRelease {
  kind: 'album' | 'single';
  id: string;
  browseId?: string;
  spotifyUri?: string;
  title: string;
  artist?: string;
  year?: string | null;
  subtitle?: string;
  explicit?: boolean;
  thumbnail?: string;
}

interface ArtistVideo {
  id: string;
  youtubeId: string;
  title: string;
  artist?: string;
  subtitle?: string;
  duration?: number;
  thumbnail?: string;
}

interface ArtistPlaylist {
  id: string;
  playlistId?: string;
  title: string;
  subtitle?: string;
  thumbnail?: string;
}

interface SimilarArtist {
  id: string;
  browseId?: string;
  spotifyUri?: string;
  title: string;
  subtitle?: string;
  thumbnail?: string;
}

interface ArtistFullData {
  source: 'spotify' | 'youtube';
  id: string;
  name: string;
  avatarUrl: string;
  bannerUrl: string;
  subscribers: string;
  monthlyListeners: string;
  description: string;
  latestRelease: ArtistRelease | null;
  topTracks: Track[];
  albums: ArtistRelease[];
  singles: ArtistRelease[];
  appearsOn: ArtistRelease[];
  videos: ArtistVideo[];
  playlists: ArtistPlaylist[];
  similarArtists: SimilarArtist[];
}

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function mapRawTrack(t: Record<string, unknown>, idx: number, artistName: string, fallbackImg: string, isSpotify: boolean): Track | null {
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
    explicit: Boolean(t.explicit),
    coverUrl: String(t.coverUrl || t.thumbnail || fallbackImg || ''),
    sourceType: spUri && isSpotify ? 'spotify' : 'youtube',
    addedAt: Date.now(),
  };
}

/**
 * MochyArtistPage — Réplica 1:1 completa de `ryukeicii/Mochy-Desktop/native/src/pages/artist.rs`:
 *  - Funciona de forma completa tanto en YouTube Music como en Spotify:
 *    Hero con banner y oyentes/seguidores, tarjetas bento lado a lado (`Acerca de` + `Último lanzamiento`),
 *    `Populares`, `Álbumes`, `Sencillos y EP`, `Vídeos`, `Aparece en / Playlists` y `Artistas similares`.
 */
export const MochyArtistPage: React.FC<{ artistName: string; initialImage?: string }> = React.memo(
  ({ artistName, initialImage }) => {
    const { openArtist, openCollection } = useMochyStore(
      useShallow((s) => ({
        openArtist: s.openArtist,
        openCollection: s.openCollection,
      }))
    );

    const { isSpotifyConnected, activeMusicPlatform, favorites, setQueue, addToQueue, toggleFavorite } =
      usePlayerStore(
        useShallow((s) => ({
          isSpotifyConnected: s.isSpotifyConnected,
          activeMusicPlatform: s.activeMusicPlatform,
          favorites: s.favorites,
          setQueue: s.setQueue,
          addToQueue: s.addToQueue,
          toggleFavorite: s.toggleFavorite,
        }))
      );

    const { loadYouTubeTrack, playTrack } = useAudioPlayerActions();
    const { searchSpotifyTracks, playUri } = useSpotifyPlayer();
    const isSpotifyMode = isSpotifyConnected && activeMusicPlatform === 'spotify';

    const [loading, setLoading] = useState(true);
    const [showAllTracks, setShowAllTracks] = useState(false);
    const [artistData, setArtistData] = useState<ArtistFullData | null>(null);

    useEffect(() => {
      let alive = true;
      setLoading(true);
      setShowAllTracks(false);
      const base = resolveBackendBaseUrl();

      const loadArtist = async () => {
        try {
          if (isSpotifyMode) {
            // Cargar perfil completo de Spotify + complementar bio y vídeos desde YouTube Music en paralelo
            const [spJson, ytJson] = await Promise.all([
              spotifyFetch(`/artist?name=${encodeURIComponent(artistName)}`)
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null),
              fetch(`${base}/api/mochy/artist?name=${encodeURIComponent(artistName)}`)
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null),
            ]);
            if (!alive) return;
            const primary = spJson || ytJson;
            if (!primary) {
              setArtistData(null);
              return;
            }
            const rawTop: Array<Record<string, unknown>> = Array.isArray(primary.topTracks) ? primary.topTracks : [];
            setArtistData({
              source: spJson ? 'spotify' : 'youtube',
              id: String(primary.id || artistName),
              name: String(primary.name || artistName),
              avatarUrl: String(primary.avatarUrl || ytJson?.avatarUrl || initialImage || ''),
              bannerUrl: String(ytJson?.bannerUrl || primary.bannerUrl || primary.avatarUrl || initialImage || ''),
              subscribers: String(primary.subscribers || ytJson?.subscribers || ''),
              monthlyListeners: String(primary.monthlyListeners || ytJson?.monthlyListeners || ''),
              description: String(primary.description || ytJson?.description || ''),
              latestRelease: primary.latestRelease || ytJson?.latestRelease || null,
              topTracks: rawTop
                .map((t, i) => mapRawTrack(t, i, artistName, initialImage || '', Boolean(spJson)))
                .filter((x): x is Track => Boolean(x)),
              albums: Array.isArray(primary.albums) ? primary.albums : [],
              singles: Array.isArray(primary.singles) ? primary.singles : [],
              appearsOn: Array.isArray(primary.appearsOn) ? primary.appearsOn : [],
              videos: Array.isArray(ytJson?.videos) ? ytJson.videos : [],
              playlists: Array.isArray(ytJson?.playlists) ? ytJson.playlists : [],
              similarArtists:
                Array.isArray(primary.similarArtists) && primary.similarArtists.length > 0
                  ? primary.similarArtists
                  : Array.isArray(ytJson?.similarArtists)
                    ? ytJson.similarArtists
                    : [],
            });
            return;
          }

          // Modo YouTube Music: InnerTube completo 1:1 Mochy
          const ytRes = await fetch(`${base}/api/mochy/artist?name=${encodeURIComponent(artistName)}`);
          const ytJson = ytRes.ok ? await ytRes.json() : null;
          if (!alive) return;
          if (!ytJson) {
            setArtistData(null);
            return;
          }
          const rawTop: Array<Record<string, unknown>> = Array.isArray(ytJson.topTracks) ? ytJson.topTracks : [];
          setArtistData({
            source: 'youtube',
            id: String(ytJson.id || artistName),
            name: String(ytJson.name || artistName),
            avatarUrl: String(ytJson.avatarUrl || initialImage || ''),
            bannerUrl: String(ytJson.bannerUrl || ytJson.avatarUrl || initialImage || ''),
            subscribers: String(ytJson.subscribers || ''),
            monthlyListeners: String(ytJson.monthlyListeners || ''),
            description: String(ytJson.description || ''),
            latestRelease: ytJson.latestRelease || null,
            topTracks: rawTop
              .map((t, i) => mapRawTrack(t, i, artistName, initialImage || '', false))
              .filter((x): x is Track => Boolean(x)),
            albums: Array.isArray(ytJson.albums) ? ytJson.albums : [],
            singles: Array.isArray(ytJson.singles) ? ytJson.singles : [],
            appearsOn: [],
            videos: Array.isArray(ytJson.videos) ? ytJson.videos : [],
            playlists: Array.isArray(ytJson.playlists) ? ytJson.playlists : [],
            similarArtists: Array.isArray(ytJson.similarArtists) ? ytJson.similarArtists : [],
          });
        } finally {
          if (alive) setLoading(false);
        }
      };

      void loadArtist();
      return () => {
        alive = false;
      };
    }, [artistName, initialImage, isSpotifyMode]);

    const topTracks = artistData?.topTracks || [];

    const handlePlayTrack = async (tr: Track, shuffled = false) => {
      if (isSpotifyMode) {
        if (tr.spotifyUri) {
          const uris = (shuffled ? [...topTracks].sort(() => Math.random() - 0.5) : topTracks)
            .map((x) => x.spotifyUri)
            .filter((u): u is string => Boolean(u));
          void playUri(tr.spotifyUri, null, uris.length > 0 ? uris : undefined, { track: tr, queueTracks: topTracks });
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

    const handleStartRadio = async () => {
      const seed = topTracks[0];
      if (!seed) return;
      if (isSpotifyMode && seed.spotifyUri) {
        void playUri(seed.spotifyUri, null, undefined, { track: seed });
        return;
      }
      const sim = await fetchSimilarTracksForSeed({
        youtubeId: seed.youtubeId,
        title: seed.title,
        artist: seed.artist,
      });
      if (sim.length > 0) {
        setQueue([seed, ...sim], 0);
        void handlePlayTrack(seed);
      } else {
        void handlePlayTrack(seed);
      }
    };

    const handleOpenRelease = (rel: ArtistRelease) => {
      if (rel.spotifyUri || (isSpotifyMode && !rel.browseId)) {
        openCollection({
          kind: 'spotify-album',
          id: rel.id,
          title: rel.title,
          coverUrl: rel.thumbnail,
          uri: rel.spotifyUri || `spotify:album:${rel.id}`,
        });
      } else {
        openCollection({
          kind: 'youtube-album',
          id: rel.browseId || rel.id,
          title: rel.title,
          artist: rel.artist || artistData?.name || artistName,
          coverUrl: rel.thumbnail,
        });
      }
    };

    const displayName = artistData?.name || artistName;
    const avatarUrl = artistData?.avatarUrl || initialImage || '';
    const bannerUrl = artistData?.bannerUrl || avatarUrl;
    const statsLine = [artistData?.subscribers, artistData?.monthlyListeners].filter(Boolean).join(' · ');
    const bioParagraph =
      artistData?.description
        ?.split('\n')
        .map((p) => p.trim())
        .find(Boolean) || `${displayName} en ${isSpotifyMode ? 'Spotify' : 'YouTube Music'}.`;

    const renderReleaseShelf = (title: string, items: ArtistRelease[]) => {
      if (items.length === 0) return null;
      return (
        <section className="space-y-[10px]">
          <h2 className="text-[19px] font-bold tracking-[-0.015em] text-white">{title}</h2>
          <div className="flex gap-[14px] overflow-x-auto pb-[6px] liquid-glass-scrollbar">
            {items.map((rel) => (
              <div
                key={`${title}-${rel.id}`}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenRelease(rel)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') handleOpenRelease(rel);
                }}
                className="group shrink-0 w-[144px] p-[6px] rounded-[12px] hover:bg-[var(--lg-surface-hover)] cursor-pointer transition-colors"
              >
                <div className="lg-surface w-[132px] h-[132px] rounded-[10px] overflow-hidden flex items-center justify-center">
                  {rel.thumbnail ? (
                    <img
                      src={optimizeThumbnailUrl(rel.thumbnail, 280)}
                      alt={rel.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  ) : (
                    <Disc3 className="w-8 h-8 text-white/25" />
                  )}
                </div>
                <p className="text-[13px] font-semibold text-white line-clamp-2 leading-snug mt-[8px]">
                  {rel.title}
                </p>
                <p className="text-[11.5px] text-white/50 truncate mt-[2px]">
                  {rel.subtitle || rel.year || (rel.kind === 'single' ? 'Sencillo' : 'Álbum')}
                </p>
              </div>
            ))}
          </div>
        </section>
      );
    };

    return (
      <div className="relative w-full min-h-full select-none pb-[40px] overflow-x-hidden">
        {/* Hero Banner estilo Mochy (`artist.rs`: 260px con fade suave al panel) */}
        <div className="relative w-full h-[256px] sm:h-[288px] overflow-hidden">
          {bannerUrl ? (
            <img
              src={optimizeThumbnailUrl(bannerUrl, 1200)}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-center scale-[1.04]"
            />
          ) : (
            <div className="w-full h-full bg-[#16161b]" />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(10,10,12,0.28) 0%, rgba(10,10,12,0.42) 48%, #0a0a0c 100%)',
            }}
          />

          {/* Botón Volver flotante */}
          <button
            type="button"
            onClick={() => openArtist(null)}
            className="lg-surface absolute top-[18px] left-[24px] z-20 h-[32px] px-[12px] rounded-full hover:bg-[var(--lg-surface-hover)] inline-flex items-center gap-[6px] text-[13px] font-bold text-white cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-[13px] h-[13px]" />
            <span>Volver</span>
          </button>

          {/* Avatar + Nombre + Oyentes + Acciones */}
          <div className="absolute inset-x-[24px] bottom-[18px] z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-[16px]">
            <div className="flex items-end gap-[16px] min-w-0">
              <div className="lg-surface w-[88px] h-[88px] rounded-full overflow-hidden border border-white/[0.14] shadow-[0_14px_32px_rgba(0,0,0,0.6)] shrink-0 flex items-center justify-center">
                {avatarUrl ? (
                  <img
                    src={optimizeThumbnailUrl(avatarUrl, 240)}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <UserRound className="w-8 h-8 text-white/35" />
                )}
              </div>
              <div className="min-w-0">
                <h1 className="text-[28px] sm:text-[36px] font-bold tracking-[-0.03em] text-white leading-[1.08] line-clamp-2">
                  {displayName}
                </h1>
                {statsLine && (
                  <p className="text-[13px] text-white/65 truncate mt-[4px]">{statsLine}</p>
                )}
              </div>
            </div>

            {topTracks.length > 0 && (
              <div className="flex items-center gap-[8px] shrink-0">
                <button
                  type="button"
                  onClick={() => void handlePlayTrack(topTracks[0], false)}
                  className="lg-play-pill h-[36px] px-[18px] rounded-full text-[13px] font-bold inline-flex items-center gap-[6px] cursor-pointer"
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
                  aria-label="Aleatorio"
                  title="Aleatorio"
                  className="lg-surface w-[36px] h-[36px] rounded-full hover:bg-[var(--lg-surface-hover)] flex items-center justify-center text-white cursor-pointer transition-colors"
                >
                  <Shuffle className="w-[14px] h-[14px]" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleStartRadio()}
                  aria-label="Radio del artista"
                  title="Radio del artista"
                  className="lg-surface w-[36px] h-[36px] rounded-full hover:bg-[var(--lg-surface-hover)] flex items-center justify-center text-white cursor-pointer transition-colors"
                >
                  <Radio className="w-[14px] h-[14px]" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Contenido principal */}
        <div className="relative z-10 px-[24px] pt-[14px] space-y-[26px]">
          {loading ? (
            <div className="py-12 flex items-center gap-2 text-[13.5px] text-white/55">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Cargando discografía completa de {artistName}...</span>
            </div>
          ) : !artistData ? (
            <p className="py-10 text-[13.5px] text-white/52">
              No se encontró información completa para «{artistName}».
            </p>
          ) : (
            <>
              {/* Tarjetas Bento lado a lado estilo Mochy: Acerca de + Último lanzamiento */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-[14px]">
                <div className="mochy-surface h-[136px] p-[18px] rounded-[14px] flex flex-col justify-between overflow-hidden">
                  <h2 className="text-[15.5px] font-bold text-white">Acerca de</h2>
                  <p className="text-[13px] text-white/62 leading-[1.45] line-clamp-3">{bioParagraph}</p>
                </div>

                {artistData.latestRelease ? (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => handleOpenRelease(artistData.latestRelease!)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') handleOpenRelease(artistData.latestRelease!);
                    }}
                    className="mochy-surface group h-[136px] p-[18px] rounded-[14px] flex flex-col justify-between cursor-pointer"
                  >
                    <h2 className="text-[15.5px] font-bold text-white">Último lanzamiento</h2>
                    <div className="flex items-center gap-[12px] min-w-0">
                      <div className="lg-surface w-[64px] h-[64px] rounded-[10px] overflow-hidden shrink-0 flex items-center justify-center">
                        {artistData.latestRelease.thumbnail ? (
                          <img
                            src={optimizeThumbnailUrl(artistData.latestRelease.thumbnail, 180)}
                            alt={artistData.latestRelease.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform"
                          />
                        ) : (
                          <Disc3 className="w-6 h-6 text-white/30" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-bold text-white truncate">{artistData.latestRelease.title}</p>
                        <p className="text-[12.5px] text-white/55 truncate mt-[2px]">
                          {artistData.latestRelease.subtitle ||
                            artistData.latestRelease.year ||
                            (artistData.latestRelease.kind === 'single' ? 'Sencillo' : 'Álbum')}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Canciones populares */}
              {topTracks.length > 0 && (
                <section className="space-y-[8px]">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[19px] font-bold tracking-[-0.015em] text-white">Canciones populares</h2>
                    {topTracks.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setShowAllTracks((v) => !v)}
                        className="text-[12.5px] font-bold text-white/58 hover:text-white cursor-pointer"
                      >
                        {showAllTracks ? 'Ver menos' : `Ver todas (${topTracks.length})`}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col gap-[2px]">
                    {(showAllTracks ? topTracks : topTracks.slice(0, 6)).map((tr, idx) => {
                      const isFav = favorites.some((f) => f.id === tr.id);
                      return (
                        <div
                          key={tr.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => void handlePlayTrack(tr)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') void handlePlayTrack(tr);
                          }}
                          className="mochy-track-row group h-[48px] px-[8px] rounded-[10px] flex items-center gap-[10px] cursor-pointer"
                        >
                          <span className="w-[22px] font-mono text-[12px] tabular-nums text-right text-white/42 group-hover:text-white">
                            {idx + 1}
                          </span>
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
                            <p className="text-[13.5px] font-semibold text-white truncate">{tr.title}</p>
                            <div className="flex items-center gap-[6px]">
                              {tr.explicit && (
                                <span className="w-[15px] h-[15px] rounded-[4px] bg-white/[0.14] text-[9.5px] font-bold text-white/70 flex items-center justify-center shrink-0">
                                  E
                                </span>
                              )}
                              <p className="text-[11.5px] text-white/55 truncate">{tr.album || displayName}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-[6px] shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                addToQueue(tr);
                              }}
                              aria-label="Añadir a la cola"
                              className="w-7 h-7 rounded-[7px] opacity-0 group-hover:opacity-100 hover:bg-white/[0.1] flex items-center justify-center text-white/60 hover:text-white cursor-pointer"
                            >
                              <ListPlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleFavorite(tr);
                              }}
                              aria-label="Favorito"
                              className={`w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer ${
                                isFav ? 'text-[#e4e4e7]' : 'text-white/40 opacity-0 group-hover:opacity-100 hover:text-white'
                              }`}
                            >
                              <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                            </button>
                            <span className="font-mono text-[11px] tabular-nums text-white/42 min-w-[34px] text-right">
                              {fmtDur(tr.duration)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Álbumes */}
              {renderReleaseShelf('Álbumes', artistData.albums)}

              {/* Sencillos y EP */}
              {renderReleaseShelf('Sencillos y EP', artistData.singles)}

              {/* Vídeos musicales (16:9 estilo Mochy) */}
              {artistData.videos.length > 0 && (
                <section className="space-y-[10px]">
                  <h2 className="text-[19px] font-bold tracking-[-0.015em] text-white">Vídeos</h2>
                  <div className="flex gap-[14px] overflow-x-auto pb-[6px] liquid-glass-scrollbar">
                    {artistData.videos.map((vid) => (
                      <div
                        key={`vid-${vid.id}`}
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          void loadYouTubeTrack(vid.youtubeId, {
                            title: vid.title,
                            artist: vid.artist || displayName,
                            thumbnail: vid.thumbnail,
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            void loadYouTubeTrack(vid.youtubeId, {
                              title: vid.title,
                              artist: vid.artist || displayName,
                              thumbnail: vid.thumbnail,
                            });
                          }
                        }}
                        className="group shrink-0 w-[224px] p-[6px] rounded-[12px] hover:bg-[var(--lg-surface-hover)] cursor-pointer transition-colors"
                      >
                        <div className="lg-surface relative aspect-video w-full rounded-[10px] overflow-hidden flex items-center justify-center">
                          {vid.thumbnail ? (
                            <img
                              src={optimizeThumbnailUrl(vid.thumbnail, 420)}
                              alt={vid.title}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                            />
                          ) : (
                            <Video className="w-7 h-7 text-white/25" />
                          )}
                          <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <span className="w-9 h-9 rounded-full bg-white/90 text-black flex items-center justify-center">
                              <Play className="w-4 h-4 fill-current translate-x-[1px]" />
                            </span>
                          </span>
                        </div>
                        <p className="text-[13px] font-semibold text-white line-clamp-2 leading-snug mt-[8px]">
                          {vid.title}
                        </p>
                        {vid.subtitle && (
                          <p className="text-[11.5px] text-white/50 truncate mt-[2px]">{vid.subtitle}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Aparece en (Spotify) */}
              {renderReleaseShelf('Aparece en', artistData.appearsOn)}

              {/* Playlists destacadas */}
              {artistData.playlists.length > 0 && (
                <section className="space-y-[10px]">
                  <h2 className="text-[19px] font-bold tracking-[-0.015em] text-white">Playlists destacadas</h2>
                  <div className="flex gap-[14px] overflow-x-auto pb-[6px] liquid-glass-scrollbar">
                    {artistData.playlists.map((pl) => (
                      <div
                        key={`pl-${pl.id}`}
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          openCollection({
                            kind: 'youtube-playlist',
                            id: pl.playlistId || pl.id,
                            title: pl.title,
                            coverUrl: pl.thumbnail,
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            openCollection({
                              kind: 'youtube-playlist',
                              id: pl.playlistId || pl.id,
                              title: pl.title,
                              coverUrl: pl.thumbnail,
                            });
                          }
                        }}
                        className="group shrink-0 w-[144px] p-[6px] rounded-[12px] hover:bg-[var(--lg-surface-hover)] cursor-pointer transition-colors"
                      >
                        <div className="lg-surface w-[132px] h-[132px] rounded-[10px] overflow-hidden flex items-center justify-center">
                          {pl.thumbnail ? (
                            <img
                              src={optimizeThumbnailUrl(pl.thumbnail, 280)}
                              alt={pl.title}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ListMusic className="w-7 h-7 text-white/25" />
                          )}
                        </div>
                        <p className="text-[13px] font-semibold text-white line-clamp-2 leading-snug mt-[8px]">
                          {pl.title}
                        </p>
                        {pl.subtitle && (
                          <p className="text-[11.5px] text-white/50 truncate mt-[2px]">{pl.subtitle}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Artistas similares (avatares circulares Mochy) */}
              {artistData.similarArtists.length > 0 && (
                <section className="space-y-[10px]">
                  <h2 className="text-[19px] font-bold tracking-[-0.015em] text-white">Artistas similares</h2>
                  <div className="flex gap-[14px] overflow-x-auto pb-[6px] liquid-glass-scrollbar">
                    {artistData.similarArtists.map((sim) => (
                      <div
                        key={`sim-${sim.id}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => openArtist({ name: sim.title, imageUrl: sim.thumbnail })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            openArtist({ name: sim.title, imageUrl: sim.thumbnail });
                          }
                        }}
                        className="group shrink-0 w-[126px] p-[6px] rounded-[12px] hover:bg-[var(--lg-surface-hover)] cursor-pointer transition-colors text-center"
                      >
                        <div className="lg-surface w-[114px] h-[114px] rounded-full overflow-hidden mx-auto flex items-center justify-center">
                          {sim.thumbnail ? (
                            <img
                              src={optimizeThumbnailUrl(sim.thumbnail, 240)}
                              alt={sim.title}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform"
                            />
                          ) : (
                            <UserRound className="w-8 h-8 text-white/30" />
                          )}
                        </div>
                        <p className="text-[13px] font-semibold text-white truncate mt-[8px]">{sim.title}</p>
                        {sim.subtitle && (
                          <p className="text-[11px] text-white/48 truncate mt-[2px]">{sim.subtitle}</p>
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
