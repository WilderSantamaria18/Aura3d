import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Disc3,
  Loader2,
  Music,
  Play,
  Shuffle,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { spotifyFetch, useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { youtubeAuthService, type YouTubePlaylistSummary } from '../../services/youtubeAuthService';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';
import { resolveYouTubeIdForTrack } from '../../services/linerRadioService';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import type { Track } from '../../types/audio';

interface HomeShelfItem {
  id: string;
  title: string;
  subtitle: string;
  coverUrl?: string;
  round?: boolean;
  onActivate: () => void;
}

interface HeroSlide {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  coverUrl?: string;
  onPlay: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}

interface ChartsCache {
  at: number;
  tracks: Track[];
}

let ytChartsCache: ChartsCache | null = null;
let spHomeArtistsCache: { at: number; artists: Array<{ id: string; name: string; imageUrl?: string }> } | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener('aura:purge-memory-caches', () => {
    ytChartsCache = null;
    spHomeArtistsCache = null;
  });
}

function greetingText(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Buenos días';
  if (h < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Cabecera exacta de estantería Mochy (`shelves.rs`: 11px label + 19px bold + chevron 15px) */
const ShelfHeader: React.FC<{
  title: string;
  label?: string;
  onMore?: () => void;
}> = ({ title, label, onMore }) => (
  <div className="px-[24px] mb-[8px]">
    <div
      role={onMore ? 'button' : undefined}
      tabIndex={onMore ? 0 : undefined}
      onClick={onMore}
      onKeyDown={(e) => {
        if (onMore && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onMore();
        }
      }}
      className={`inline-flex items-center gap-[6px] py-[4px] px-[10px] -ml-[10px] rounded-[10px] transition-colors ${
        onMore ? 'hover:bg-[var(--lg-surface-hover)] cursor-pointer group' : ''
      }`}
    >
      <div className="min-w-0">
        {label && (
          <p className="text-[11px] font-semibold text-white/42 leading-tight">{label}</p>
        )}
        <h2 className="text-[19px] font-bold tracking-[-0.015em] text-white/90 group-hover:text-white leading-[1.2]">
          {title}
        </h2>
      </div>
      {onMore && (
        <ChevronRight className="w-[15px] h-[15px] text-white/55 group-hover:text-white shrink-0" />
      )}
    </div>
  </div>
);

/** Kind::Collections — Tarjeta alta exacta de `shelves.rs` (`COLLECTION_W: 168px`, `COLLECTION_H: 206px`) */
const CollectionCard: React.FC<{ item: HomeShelfItem }> = React.memo(({ item }) => {
  const [failed, setFailed] = useState(false);
  const src = item.coverUrl ? optimizeThumbnailUrl(item.coverUrl, 320) : '';
  useEffect(() => setFailed(false), [src]);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={item.onActivate}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          item.onActivate();
        }
      }}
      className="lg-surface group relative shrink-0 w-[168px] h-[206px] rounded-[12px] overflow-hidden active:scale-[0.97] transition-[transform,border-color] duration-150 hover:border-[var(--lg-border-strong)] cursor-pointer select-none"
    >
      {src && !failed ? (
        <img
          src={src}
          alt={item.title}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setFailed(true)}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center">
          <Disc3 className="w-9 h-9 text-white/25" />
        </div>
      )}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/28 to-transparent"
      />
      <div className="absolute inset-x-0 bottom-0 p-[12px] flex items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-white truncate leading-tight">{item.title}</p>
          <p className="text-[11.5px] text-white/65 truncate mt-[2px] leading-tight">{item.subtitle}</p>
        </div>
        <span className="w-[32px] h-[32px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-[transform,opacity] duration-150 shrink-0 shadow-md">
          <Play className="w-[13px] h-[13px] fill-current translate-x-[0.5px]" />
        </span>
      </div>
    </div>
  );
});
CollectionCard.displayName = 'CollectionCard';

/** Kind::Covers — Tarjeta compacta exacta de `shelves.rs` (`COVER_CARD: 138px`, `COVER_PAD: 6px`, `COVER_ART: 126px`) */
const CoverCard: React.FC<{ item: HomeShelfItem }> = React.memo(({ item }) => {
  const [failed, setFailed] = useState(false);
  const src = item.coverUrl ? optimizeThumbnailUrl(item.coverUrl, 260) : '';
  useEffect(() => setFailed(false), [src]);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={item.onActivate}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          item.onActivate();
        }
      }}
      className="group shrink-0 w-[138px] p-[6px] rounded-[12px] hover:bg-[var(--lg-surface-hover)] active:scale-[0.97] transition-[transform,background-color] duration-150 cursor-pointer select-none"
    >
      <div
        className={`lg-surface relative w-[126px] h-[126px] overflow-hidden flex items-center justify-center ${
          item.round ? 'rounded-full' : 'rounded-[10px]'
        }`}
      >
        {src && !failed ? (
          <img
            src={src}
            alt={item.title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => setFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : item.round ? (
          <UserRound className="w-8 h-8 text-white/30" />
        ) : (
          <Disc3 className="w-8 h-8 text-white/25" />
        )}
        {!item.round && (
          <span className="absolute right-[8px] bottom-[8px] w-[32px] h-[32px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-[transform,opacity] duration-150 shadow-md">
            <Play className="w-[13px] h-[13px] fill-current translate-x-[0.5px]" />
          </span>
        )}
      </div>
      <div className={`mt-[8px] min-w-0 ${item.round ? 'text-center' : ''}`}>
        <p className="text-[13px] font-semibold text-white truncate leading-snug">{item.title}</p>
        <p className="text-[11.5px] text-white/55 truncate leading-snug mt-[2px]">{item.subtitle}</p>
      </div>
    </div>
  );
});
CoverCard.displayName = 'CoverCard';

/** Kind::Videos — Tarjeta 16:9 exacta de `shelves.rs` (`VIDEO_W: 240px`, `VIDEO_H: 135px`) */
const VideoCard: React.FC<{ track: Track; onPlay: () => void }> = React.memo(({ track, onPlay }) => {
  const thumb = track.youtubeId
    ? `https://i.ytimg.com/vi/${track.youtubeId}/mqdefault.jpg`
    : track.coverUrl
      ? optimizeThumbnailUrl(track.coverUrl, 360)
      : '';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onPlay}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPlay();
        }
      }}
      className="group shrink-0 w-[240px] flex flex-col gap-[8px] active:scale-[0.98] transition-transform duration-150 cursor-pointer select-none"
    >
      <div className="lg-surface relative w-[240px] h-[135px] rounded-[10px] overflow-hidden flex items-center justify-center">
        {thumb ? (
          <img
            src={thumb}
            alt={track.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
          />
        ) : (
          <Music className="w-8 h-8 text-white/25" />
        )}
        <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
          <span className="w-[38px] h-[38px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center shadow-lg">
            <Play className="w-[15px] h-[15px] fill-current translate-x-[0.5px]" />
          </span>
        </span>
      </div>
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-white truncate leading-tight">{track.title}</p>
        <p className="text-[11.5px] text-white/55 truncate mt-[2px] leading-tight">{track.artist}</p>
      </div>
    </div>
  );
});
VideoCard.displayName = 'VideoCard';

/**
 * MochyHomePage — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/pages/home.rs` + `hero.rs` + `shelves.rs`.
 */
export const MochyHomePage: React.FC = React.memo(() => {
  const { setTab, openCollection, openArtist } = useMochyStore(
    useShallow((s) => ({
      setTab: s.setTab,
      openCollection: s.openCollection,
      openArtist: s.openArtist,
    }))
  );

  const { activeMusicPlatform, isSpotifyConnected, currentTrack, queue } = usePlayerStore(
    useShallow((s) => ({
      activeMusicPlatform: s.activeMusicPlatform,
      isSpotifyConnected: s.isSpotifyConnected,
      currentTrack: s.currentTrack,
      queue: s.queue,
    }))
  );

  const { loadYouTubeTrack, loadYouTubePlaylist, playTrack } = useAudioPlayerActions();
  const {
    spotifyPlaylists,
    spotifyAlbums,
    spotifyRecentTracks,
    isLoadingSpotifyPlaylists,
    playUri,
    playSpotifyAlbum,
    playSpotifyDJ,
  } = useSpotifyPlayer();

  const isSpotifyMode = isSpotifyConnected && activeMusicPlatform === 'spotify';
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylistSummary[]>([]);
  const [chartTracks, setChartTracks] = useState<Track[]>(() => ytChartsCache?.tracks || []);
  const [spArtists, setSpArtists] = useState<Array<{ id: string; name: string; imageUrl?: string }>>(
    () => spHomeArtistsCache?.artists || []
  );
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [heroIdx, setHeroIdx] = useState(0);

  // Cargar feed real del entorno activo (con caché 0 ms en memoria)
  useEffect(() => {
    let alive = true;
    if (isSpotifyMode) {
      if (!spHomeArtistsCache || Date.now() - spHomeArtistsCache.at > 90_000) {
        void spotifyFetch('/home-feed')
          .then((r) => (r.ok ? r.json() : null))
          .then((json) => {
            if (!alive || !json) return;
            const rawArtists: Array<{ id?: string; name?: string; imageUrl?: string }> =
              Array.isArray(json.topArtists) ? json.topArtists : [];
            const mapped = rawArtists
              .filter((a) => a?.name)
              .map((a, idx) => ({ id: a.id || `art-${idx}`, name: a.name!, imageUrl: a.imageUrl }));
            spHomeArtistsCache = { at: Date.now(), artists: mapped };
            setSpArtists(mapped);
          })
          .catch(() => undefined);
      }
      return () => {
        alive = false;
      };
    }

    void youtubeAuthService
      .getPlaylists()
      .then((list) => {
        if (alive) setYtPlaylists(list);
      })
      .catch(() => undefined);

    if (!ytChartsCache || Date.now() - ytChartsCache.at > 180_000) {
      setLoadingFeed(true);
      const baseUrl = resolveBackendBaseUrl();
      void fetch(`${baseUrl}/api/music/charts?country=us&limit=18`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!alive || !data) return;
          const items: Array<Record<string, unknown>> = Array.isArray(data.tracks)
            ? data.tracks
            : Array.isArray(data.items)
              ? data.items
              : [];
          const mapped: Track[] = items
            .map((raw, i): Track | null => {
              const title = String(raw.title || raw.name || '').trim();
              if (!title) return null;
              const artist = String(raw.artist || raw.artistName || 'Artista').trim();
              const ytId = typeof raw.youtubeId === 'string' ? raw.youtubeId : undefined;
              return {
                id: String(raw.id || ytId || `chart-${i}`),
                youtubeId: ytId,
                title,
                artist,
                album: typeof raw.album === 'string' ? raw.album : '',
                duration: Number(raw.duration) || 0,
                coverUrl: String(raw.coverUrl || raw.thumbnail || raw.artworkUrl || ''),
                sourceType: 'youtube',
                addedAt: Date.now(),
              };
            })
            .filter((t): t is Track => Boolean(t));
          ytChartsCache = { at: Date.now(), tracks: mapped };
          setChartTracks(mapped);
        })
        .catch(() => undefined)
        .finally(() => {
          if (alive) setLoadingFeed(false);
        });
    }
    return () => {
      alive = false;
    };
  }, [isSpotifyMode]);

  const handlePlayTrack = async (tr: Track) => {
    if (tr.spotifyUri && isSpotifyConnected) {
      void playUri(tr.spotifyUri, null, undefined, { track: tr });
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
    if (tr.sourceType === 'youtube') {
      const resolvedId = await resolveYouTubeIdForTrack(tr.title, tr.artist);
      if (resolvedId) {
        void loadYouTubeTrack(resolvedId, {
          title: tr.title,
          artist: tr.artist,
          thumbnail: tr.coverUrl,
        });
        return;
      }
    }
    playTrack(tr);
  };

  // Selección rápida (3 filas × columnas de 48px)
  const quickTracks = useMemo<Track[]>(() => {
    const history = playbackHistoryService
      .getAll()
      .map((e) => e.track)
      .filter((t) => (isSpotifyMode ? t.sourceType === 'spotify' : t.sourceType !== 'spotify'));
    const pool = isSpotifyMode
      ? [...spotifyRecentTracks, ...history, ...queue.filter((t) => t.sourceType === 'spotify')]
      : [...history, ...chartTracks, ...queue.filter((t) => t.sourceType !== 'spotify')];
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const t of pool) {
      const key = t.spotifyUri || t.youtubeId || `${t.title}|${t.artist}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(t);
      if (out.length >= 15) break;
    }
    return out;
  }, [isSpotifyMode, spotifyRecentTracks, chartTracks, queue]);

  const trackColumns = useMemo(() => {
    const cols: Track[][] = [];
    for (let i = 0; i < quickTracks.length; i += 3) {
      cols.push(quickTracks.slice(i, i + 3));
    }
    return cols;
  }, [quickTracks]);

  const videoTracks = useMemo(
    () => (isSpotifyMode ? [] : quickTracks.filter((t) => Boolean(t.youtubeId)).slice(0, 10)),
    [isSpotifyMode, quickTracks]
  );

  const playlistItems = useMemo<HomeShelfItem[]>(() => {
    if (isSpotifyMode) {
      return spotifyPlaylists.map((p) => ({
        id: p.id,
        title: p.name,
        subtitle: `${p.total} pistas`,
        coverUrl: p.coverUrl,
        onActivate: () =>
          openCollection({
            kind: 'spotify-playlist',
            id: p.id,
            title: p.name,
            coverUrl: p.coverUrl,
            uri: p.uri,
          }),
      }));
    }
    return ytPlaylists.map((p) => ({
      id: p.id,
      title: p.title,
      subtitle: `${p.total || 0} pistas`,
      coverUrl: p.coverUrl,
      onActivate: () => {
        void loadYouTubePlaylist(p.id, p.title);
      },
    }));
  }, [isSpotifyMode, spotifyPlaylists, ytPlaylists, openCollection, loadYouTubePlaylist]);

  const albumItems = useMemo<HomeShelfItem[]>(() => {
    if (!isSpotifyMode) return [];
    return spotifyAlbums.map((a) => ({
      id: a.id,
      title: a.name,
      subtitle: a.artist,
      coverUrl: a.coverUrl,
      onActivate: () => void playSpotifyAlbum(a.uri),
    }));
  }, [isSpotifyMode, spotifyAlbums, playSpotifyAlbum]);

  const artistItems = useMemo<HomeShelfItem[]>(() => {
    if (isSpotifyMode && spArtists.length > 0) {
      return spArtists.slice(0, 14).map((a) => ({
        id: a.id,
        title: a.name,
        subtitle: 'Artista',
        coverUrl: a.imageUrl,
        round: true,
        onActivate: () => openArtist({ name: a.name, imageUrl: a.imageUrl }),
      }));
    }
    const seen = new Set<string>();
    const out: HomeShelfItem[] = [];
    for (const tr of quickTracks) {
      const name = tr.artist.split(',')[0]?.trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push({
        id: `artist-${name}`,
        title: name,
        subtitle: 'Artista',
        coverUrl: tr.coverUrl,
        round: true,
        onActivate: () => openArtist({ name, imageUrl: tr.coverUrl }),
      });
      if (out.length >= 12) break;
    }
    return out;
  }, [isSpotifyMode, spArtists, quickTracks, openArtist]);

  // Hero slides (Greeting + Featured track + Gacha Surprise pick — exacto hero.rs)
  const heroSlides = useMemo<HeroSlide[]>(() => {
    const slides: HeroSlide[] = [
      {
        id: 'greeting',
        eyebrow: isSpotifyMode ? 'Spotify Connect · Aura Studio' : 'YouTube Music · Estudio',
        title: greetingText(),
        subtitle: currentTrack
          ? `Escuchando ahora: ${currentTrack.title} — ${currentTrack.artist}`
          : 'Tu música, tus listas y tus artistas listos en un clic.',
        coverUrl: currentTrack?.coverUrl || quickTracks[0]?.coverUrl || playlistItems[0]?.coverUrl,
        onPlay: () => {
          if (isSpotifyMode) void playSpotifyDJ();
          else if (quickTracks[0]) void handlePlayTrack(quickTracks[0]);
          else setTab('search');
        },
        secondaryLabel: 'Buscar',
        onSecondary: () => setTab('search'),
      },
    ];

    if (quickTracks.length > 1) {
      slides.push({
        id: 'gacha-surprise',
        eyebrow: 'Sorpresa · Selección aleatoria',
        title: '¿Qué suena ahora?',
        subtitle: 'Lanza una pista sorpresa de tu rotación reciente y listas guardadas.',
        coverUrl: quickTracks[1]?.coverUrl || quickTracks[0]?.coverUrl,
        onPlay: () => {
          const pick = quickTracks[Math.floor(Math.random() * quickTracks.length)];
          if (pick) void handlePlayTrack(pick);
        },
        secondaryLabel: 'Biblioteca',
        onSecondary: () => setTab('library'),
      });
    }

    if (playlistItems[0]) {
      slides.push({
        id: `hero-pl-${playlistItems[0].id}`,
        eyebrow: 'Destacado de tu biblioteca',
        title: playlistItems[0].title,
        subtitle: playlistItems[0].subtitle,
        coverUrl: playlistItems[0].coverUrl,
        onPlay: playlistItems[0].onActivate,
      });
    }
    return slides;
  }, [isSpotifyMode, currentTrack, quickTracks, playlistItems, playSpotifyDJ, setTab]);

  const activeSlide = heroSlides[heroIdx % heroSlides.length] || heroSlides[0];

  // Auto-turn suave del hero cada 7s (`AUTO_TURN_SECS` de hero.rs)
  useEffect(() => {
    if (heroSlides.length <= 1) return;
    const t = window.setInterval(() => {
      setHeroIdx((i) => (i + 1) % heroSlides.length);
    }, 7000);
    return () => window.clearInterval(t);
  }, [heroSlides.length]);

  return (
    <div className="w-full min-h-full pb-[32px] select-none">
      {/* 1. Frameless Full-Bleed Ambient Hero Banner (`hero.rs`) */}
      <section className="relative px-[24px] pt-[24px] pb-[32px] overflow-hidden">
        {activeSlide.coverUrl && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-6 -top-6 h-[290px] opacity-42 blur-[42px] scale-110 transition-all duration-700"
            style={{
              backgroundImage: `url(${optimizeThumbnailUrl(activeSlide.coverUrl, 240)})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              WebkitMaskImage:
                'linear-gradient(to bottom, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.42) 58%, transparent 100%)',
              maskImage:
                'linear-gradient(to bottom, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.42) 58%, transparent 100%)',
            }}
          />
        )}
        {/* Sutil contraste superior que se funde sin borde duro sobre el cristal */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/22 via-black/8 to-transparent"
        />

        <div className="relative z-10 flex items-end justify-between gap-6 min-h-[156px]">
          <div className="flex items-center gap-[20px] min-w-0 flex-1">
            {activeSlide.coverUrl && (
              <div className="lg-surface hidden sm:flex w-[112px] h-[112px] rounded-[12px] overflow-hidden shadow-[0_18px_40px_rgba(0,0,0,0.58)] shrink-0">
                <img
                  src={optimizeThumbnailUrl(activeSlide.coverUrl, 240)}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <p className="text-[11.5px] font-semibold text-white/60 mb-[4px]">
                {activeSlide.eyebrow}
              </p>
              <h1 className="text-[28px] sm:text-[34px] font-bold tracking-[-0.035em] text-white leading-[1.1] truncate">
                {activeSlide.title}
              </h1>
              <p className="text-[13.5px] text-white/68 mt-[6px] truncate max-w-[54ch]">
                {activeSlide.subtitle}
              </p>

              <div className="flex items-center gap-[8px] mt-[14px]">
                <button
                  type="button"
                  onClick={activeSlide.onPlay}
                  className="lg-play-pill h-[34px] px-[16px] rounded-full text-[13px] font-bold inline-flex items-center gap-[6px] active:scale-[0.96] transition-[transform,background-color] duration-150 cursor-pointer"
                >
                  {activeSlide.id === 'gacha-surprise' ? (
                    <Shuffle className="w-[14px] h-[14px]" />
                  ) : (
                    <Play className="w-[14px] h-[14px] fill-current" />
                  )}
                  <span>{activeSlide.id === 'gacha-surprise' ? 'Sorpréndeme' : 'Reproducir'}</span>
                </button>
                {activeSlide.secondaryLabel && activeSlide.onSecondary && (
                  <button
                    type="button"
                    onClick={activeSlide.onSecondary}
                    className="lg-surface h-[34px] px-[14px] rounded-full hover:bg-[var(--lg-surface-hover)] text-[13px] font-semibold text-white/88 hover:text-white active:scale-[0.96] transition-[transform,background-color] duration-150 cursor-pointer"
                  >
                    {activeSlide.secondaryLabel}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Controles de slide del hero */}
          {heroSlides.length > 1 && (
            <div className="flex items-center gap-[6px] shrink-0">
              <button
                type="button"
                onClick={() => setHeroIdx((i) => (i - 1 + heroSlides.length) % heroSlides.length)}
                aria-label="Anterior destacado"
                className="lg-surface w-[28px] h-[28px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] flex items-center justify-center text-white/68 hover:text-white cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-[15px] h-[15px]" />
              </button>
              <div className="flex items-center gap-[5px] px-[4px]">
                {heroSlides.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setHeroIdx(idx)}
                    aria-label={`Destacado ${idx + 1}`}
                    className={`h-[5px] rounded-full transition-all cursor-pointer ${
                      idx === heroIdx % heroSlides.length
                        ? 'w-[18px] bg-white'
                        : 'w-[5px] bg-white/30 hover:bg-white/55'
                    }`}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => setHeroIdx((i) => (i + 1) % heroSlides.length)}
                aria-label="Siguiente destacado"
                className="lg-surface w-[28px] h-[28px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] flex items-center justify-center text-white/68 hover:text-white cursor-pointer transition-colors"
              >
                <ChevronRight className="w-[15px] h-[15px]" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 2. Estanterías Mochy-Desktop (`shelves.rs`) */}
      <div className="space-y-[24px]">
        {/* Shelf 1: Kind::Tracks — Cuadrícula de 3 filas (`TRACK_ROW: 48px`, `gap: 6px`) */}
        <section>
          <ShelfHeader title="Selección rápida" label="Para empezar ahora" />
          {loadingFeed && trackColumns.length === 0 ? (
            <div className="px-[24px] py-6 flex items-center gap-2 text-[13px] text-white/55">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Cargando canciones...</span>
            </div>
          ) : trackColumns.length === 0 ? (
            <div className="px-[24px] py-4 flex items-center gap-2 text-[13px] text-white/45">
              <Sparkles className="w-4 h-4" />
              <span>Busca o reproduce una canción para poblar tu inicio.</span>
            </div>
          ) : (
            <div className="flex gap-[16px] overflow-x-auto px-[24px] pb-[6px] liquid-glass-scrollbar">
              {trackColumns.map((col, colIdx) => (
                <div key={colIdx} className="shrink-0 w-[290px] sm:w-[316px] flex flex-col gap-[6px]">
                  {col.map((tr) => {
                    const dur = fmtDur(tr.duration);
                    return (
                      <div
                        key={tr.spotifyUri || tr.youtubeId || tr.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => void handlePlayTrack(tr)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            void handlePlayTrack(tr);
                          }
                        }}
                        className="group h-[48px] px-[6px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] active:scale-[0.98] flex items-center gap-[10px] transition-[transform,background-color] duration-150 cursor-pointer"
                      >
                        <div className="lg-surface relative w-[40px] h-[40px] rounded-[6px] overflow-hidden shrink-0 flex items-center justify-center">
                          {tr.coverUrl ? (
                            <img
                              src={optimizeThumbnailUrl(tr.coverUrl, 120)}
                              alt={tr.title}
                              loading="lazy"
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
                          <p className="text-[11.5px] text-white/55 truncate mt-[2px] leading-tight">
                            {tr.artist}
                          </p>
                        </div>
                        {dur && (
                          <span className="font-mono text-[11px] tabular-nums text-white/42 pr-[4px] shrink-0">
                            {dur}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Shelf 2: Kind::Collections — Tarjetas altas `168 × 206 px` */}
        <section>
          <ShelfHeader
            title="Tus Playlists"
            label={isSpotifyMode ? 'Spotify' : 'YouTube Music'}
            onMore={() => setTab('library')}
          />
          {isSpotifyMode && isLoadingSpotifyPlaylists && playlistItems.length === 0 ? (
            <div className="px-[24px] py-6 flex items-center gap-2 text-[13px] text-white/55">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Sincronizando playlists...</span>
            </div>
          ) : playlistItems.length === 0 ? (
            <p className="px-[24px] text-[13px] text-white/45">Aún no hay playlists en esta cuenta.</p>
          ) : (
            <div className="flex gap-[16px] overflow-x-auto px-[24px] pb-[6px] liquid-glass-scrollbar">
              {playlistItems.map((item) => (
                <CollectionCard key={item.id} item={item} />
              ))}
            </div>
          )}
        </section>

        {/* Shelf 3: Kind::Videos — Tarjetas 16:9 `240 × 135 px` (YouTube Music) */}
        {videoTracks.length > 0 && (
          <section>
            <ShelfHeader title="Vídeos musicales" label="YouTube HD" />
            <div className="flex gap-[16px] overflow-x-auto px-[24px] pb-[6px] liquid-glass-scrollbar">
              {videoTracks.map((tr) => (
                <VideoCard key={tr.youtubeId || tr.id} track={tr} onPlay={() => void handlePlayTrack(tr)} />
              ))}
            </div>
          </section>
        )}

        {/* Shelf 4: Kind::Covers — Álbumes `138 px` (Spotify) */}
        {albumItems.length > 0 && (
          <section>
            <ShelfHeader title="Álbumes guardados" onMore={() => setTab('library')} />
            <div className="flex gap-[16px] overflow-x-auto px-[24px] pb-[6px] liquid-glass-scrollbar">
              {albumItems.map((item) => (
                <CoverCard key={item.id} item={item} />
              ))}
            </div>
          </section>
        )}

        {/* Shelf 5: Kind::Covers (round) — Artistas `138 px` circulares */}
        {artistItems.length > 0 && (
          <section>
            <ShelfHeader title="Artistas" label="Escuchados por ti" />
            <div className="flex gap-[16px] overflow-x-auto px-[24px] pb-[6px] liquid-glass-scrollbar">
              {artistItems.map((item) => (
                <CoverCard key={item.id} item={item} />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
});

MochyHomePage.displayName = 'MochyHomePage';
export default MochyHomePage;
