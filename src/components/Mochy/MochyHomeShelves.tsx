import React, { useState } from 'react';
import { ChevronRight, Disc3, MoreHorizontal, Music, UserRound } from 'lucide-react';
import { MochyIcon } from './MochyIcons';
import { isLetterboxedYouTubeCover, optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import type { MochyCollectionRoute } from './mochyStore';
import type { Track } from '../../types/audio';

export type ShelfLook = 'auto' | 'covers' | 'tracks' | 'ranked' | 'videos' | 'collections';

export interface HomeFeedItem {
  kind: 'song' | 'video' | 'album' | 'playlist' | 'artist';
  id: string;
  title: string;
  subtitle?: string;
  artist?: string;
  author?: string;
  album?: string;
  year?: number | null;
  duration?: number;
  explicit?: boolean;
  isVideo?: boolean;
  isRadio?: boolean;
  musicVideoType?: string;
  thumbnail?: string;
  coverUrl?: string;
  browseId?: string;
  playlistId?: string;
  youtubeId?: string;
  spotifyUri?: string;
  sourceType?: 'youtube' | 'spotify' | 'local';
  onOpen?: () => void;
  onPlayDirect?: () => void;
}

export interface HomeShelfRow {
  key: string;
  title: string;
  label?: string;
  seedCoverUrl?: string;
  seedRound?: boolean;
  look: ShelfLook;
  moreBrowseId?: string | null;
  moreParams?: string | null;
  items: HomeFeedItem[];
}

const VIDEO_TYPES = new Set([
  'MUSIC_VIDEO_TYPE_OMV',
  'MUSIC_VIDEO_TYPE_UGC',
  'MUSIC_VIDEO_TYPE_OFFICIAL_SOURCE_MUSIC',
]);

const VIDEO_TITLE_TAGS = new Set([
  'official',
  'video',
  'mv',
  'm/v',
  'lyric',
  'lyrics',
  'audio',
  'visualizer',
  'visualiser',
  '4k',
  'hd',
  'uhd',
]);

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * Port 1:1 de `shelves.rs::video_title` — elimina tags `(Official Music Video)`, `[4K]`, `(Lyrics)`
 * preservando créditos como `(feat. ...)`.
 */
export function cleanVideoTitle(title: string): string {
  let out = '';
  let rest = String(title || '');
  while (rest.length > 0) {
    const parenIdx = rest.indexOf('(');
    const brackIdx = rest.indexOf('[');
    let start = -1;
    let closeChar = ')';
    if (parenIdx >= 0 && (brackIdx < 0 || parenIdx < brackIdx)) {
      start = parenIdx;
      closeChar = ')';
    } else if (brackIdx >= 0) {
      start = brackIdx;
      closeChar = ']';
    }
    if (start < 0) {
      out += rest;
      break;
    }
    const end = rest.indexOf(closeChar, start);
    if (end < 0) {
      out += rest;
      break;
    }
    out += rest.slice(0, start);
    const group = rest.slice(start, end + 1);
    const words = group
      .toLowerCase()
      .split(/[^a-z0-9/]+/)
      .filter(Boolean);
    const isTagged = words.some((w) => VIDEO_TITLE_TAGS.has(w));
    if (!isTagged) {
      out += group;
    }
    rest = rest.slice(end + 1);
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function isVideoFeedItem(item: HomeFeedItem): boolean {
  if (item.kind === 'video' || item.isVideo) return true;
  return Boolean(item.musicVideoType && VIDEO_TYPES.has(item.musicVideoType));
}

/**
 * Port 1:1 de `shelves.rs::resolve_kind` y `kind`.
 */
export function detectShelfLook(
  items: HomeFeedItem[],
  forcedLook: ShelfLook = 'auto'
): Exclude<ShelfLook, 'auto'> {
  if (forcedLook !== 'auto') return forcedLook;
  if (items.length === 0) return 'covers';

  const allSongsOrVideos = items.every((i) => i.kind === 'song' || i.kind === 'video');
  if (allSongsOrVideos) {
    if (items.every(isVideoFeedItem)) return 'videos';
    if (items.length >= 3) return 'tracks';
  }
  if (items.every((i) => i.kind === 'playlist')) {
    return 'collections';
  }
  return 'covers';
}

/**
 * Port 1:1 de `pages/mod.rs::opens` — garantiza rutas limpias sin prefijos `VL` ni `spotify:...`.
 */
export function buildCollectionRouteForItem(
  item: HomeFeedItem,
  isSpotifyContext = false
): MochyCollectionRoute | null {
  if (item.kind === 'album') {
    const cleanId = String(item.browseId || item.id || '')
      .replace(/^spotify:album:/i, '')
      .replace(/^VL/i, '')
      .trim();
    if (!cleanId) return null;
    if (isSpotifyContext || item.sourceType === 'spotify' || item.spotifyUri?.startsWith('spotify:album:')) {
      return {
        kind: 'spotify-album',
        id: cleanId,
        title: item.title,
        artist: item.artist,
        coverUrl: item.coverUrl || item.thumbnail,
        uri: item.spotifyUri || `spotify:album:${cleanId}`,
      };
    }
    return {
      kind: 'youtube-album',
      id: cleanId,
      title: item.title,
      artist: item.artist,
      coverUrl: item.coverUrl || item.thumbnail,
    };
  }

  if (item.kind === 'playlist') {
    const cleanId = String(item.playlistId || item.id || '')
      .replace(/^spotify:playlist:/i, '')
      .replace(/^VL/i, '')
      .trim();
    if (!cleanId) return null;
    if (isSpotifyContext || item.sourceType === 'spotify' || item.spotifyUri?.startsWith('spotify:playlist:')) {
      return {
        kind: 'spotify-playlist',
        id: cleanId,
        title: item.title,
        coverUrl: item.coverUrl || item.thumbnail,
        uri: item.spotifyUri || `spotify:playlist:${cleanId}`,
      };
    }
    return {
      kind: 'youtube-playlist',
      id: cleanId,
      title: item.title,
      coverUrl: item.coverUrl || item.thumbnail,
    };
  }

  return null;
}

export function feedItemToTrack(item: HomeFeedItem): Track {
  const ytId = item.youtubeId || (item.sourceType !== 'spotify' && !item.spotifyUri ? item.id : undefined);
  return {
    id: item.spotifyUri || (ytId ? `yt_${ytId.replace(/^yt_/, '')}` : item.id),
    youtubeId: ytId ? ytId.replace(/^yt_/, '') : undefined,
    spotifyUri: item.spotifyUri,
    title: item.title,
    artist: item.artist || item.subtitle || 'Artista',
    album: item.album || '',
    duration: Number(item.duration) || 0,
    coverUrl: item.coverUrl || item.thumbnail || '',
    sourceType: item.spotifyUri || item.sourceType === 'spotify' ? 'spotify' : 'youtube',
    addedAt: Date.now(),
  };
}

function dedupAndFilterItems(items: HomeFeedItem[], hideExplicit: boolean, max = 30): HomeFeedItem[] {
  const seen = new Set<string>();
  const out: HomeFeedItem[] = [];
  for (const it of items) {
    if (hideExplicit && it.explicit) continue;
    const key = `${it.kind}:${it.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(it);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Port 1:1 de `sections.rs::arrange` — ordena las filas propias, recomendaciones y estantes del feed.
 */
export function arrangeHomeRows(params: {
  recentlyPlayed?: HomeFeedItem[];
  mostPlayed?: HomeFeedItem[];
  history?: HomeFeedItem[];
  yourPlaylists?: HomeFeedItem[];
  recommendations?: HomeShelfRow[];
  liveShows?: HomeFeedItem[];
  musicVideos?: HomeFeedItem[];
  feedSections?: HomeShelfRow[];
  hideExplicit?: boolean;
  hiddenSections?: string[];
}): HomeShelfRow[] {
  const hideExplicit = Boolean(params.hideExplicit);
  const hidden = new Set(params.hiddenSections || []);
  const rows: HomeShelfRow[] = [];

  const pushIfAny = (
    key: string,
    title: string,
    look: ShelfLook,
    items: HomeFeedItem[] | undefined,
    label?: string,
    max = 20
  ) => {
    const clean = dedupAndFilterItems(items || [], hideExplicit, max);
    if (clean.length > 0) {
      rows.push({ key, title, label, look, items: clean });
    }
  };

  pushIfAny('recent', 'Escuchado recientemente', 'covers', params.recentlyPlayed, 'Tu actividad', 15);
  pushIfAny('most-played', 'Más escuchadas', 'ranked', params.mostPlayed, 'Top personal', 18);

  const recs = [...(params.recommendations || [])];
  if (recs.length > 0) rows.push(recs.shift()!);

  pushIfAny('history', 'Historial', 'tracks', params.history, 'Vuelve a escuchar', 15);
  if (recs.length > 0) rows.push(recs.shift()!);

  if (!hidden.has('videos')) {
    pushIfAny('live-shows', 'Presentaciones en vivo', 'videos', params.liveShows, 'En directo', 12);
  }
  if (recs.length > 0) rows.push(recs.shift()!);

  pushIfAny('your-playlists', 'Tus playlists', 'collections', params.yourPlaylists, 'Tu biblioteca', 24);
  while (recs.length > 0) rows.push(recs.shift()!);

  // Estantes del feed en vivo (YouTube Music FEmusic_home / Spotify home-feed)
  const feed = params.feedSections || [];
  for (const sec of feed) {
    const clean = dedupAndFilterItems(sec.items || [], hideExplicit, 24);
    if (clean.length === 0) continue;
    const lowerTitle = sec.title.toLowerCase();
    if (hidden.has('videos') && /video|vídeo|live|en vivo/.test(lowerTitle)) continue;
    rows.push({ ...sec, items: clean });
  }

  if (!hidden.has('videos')) {
    pushIfAny('music-videos', 'Vídeos musicales para ti', 'videos', params.musicVideos, 'YouTube HD', 12);
  }

  return rows;
}

// ── 5 Tarjetas Exactas de `shelves.rs` ────────────────────────────────────────────────────

/** Kind::Collections — `168 × 206 px`, `radius 12px`, portada completa, degradado inferior y chevron */
export const MochyCollectionCard: React.FC<{
  item: HomeFeedItem;
  onOpen: () => void;
  onPlayDirect?: () => void;
}> = React.memo(({ item, onOpen, onPlayDirect }) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const raw = item.coverUrl || item.thumbnail || '';
  const src = raw ? optimizeThumbnailUrl(raw, 340) : '';
  const failed = failedSrc === src;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      className="lg-surface group relative shrink-0 w-[168px] h-[206px] rounded-[12px] overflow-hidden border border-white/[0.06] active:scale-[0.97] transition-[transform,border-color] duration-150 hover:border-[var(--lg-border-strong)] cursor-pointer select-none"
    >
      {src && !failed ? (
        <img
          src={src}
          alt={item.title}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setFailedSrc(src)}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[#18181b]">
          <Disc3 className="w-9 h-9 text-white/25" />
        </div>
      )}

      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 pt-[48px] pb-[12px] px-[12px] flex items-end gap-[6px]"
        style={{
          background: 'linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.88) 100%)',
        }}
      >
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-bold text-white leading-[1.2] line-clamp-2">
            {item.title}
          </p>
          <p className="text-[11.5px] text-white/62 truncate mt-[2px]">
            {item.subtitle || item.author || 'Playlist'}
          </p>
        </div>
        <ChevronRight className="w-[14px] h-[14px] text-white/62 group-hover:text-white shrink-0 mb-[2px]" />
      </div>

      {onPlayDirect && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPlayDirect();
          }}
          aria-label={`Reproducir ${item.title}`}
          className="absolute right-[10px] top-[10px] w-[32px] h-[32px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-[transform,opacity] duration-150 shadow-md cursor-pointer"
        >
          <MochyIcon name="play" size={11} className="translate-x-[0.5px]" />
        </button>
      )}
    </div>
  );
});
MochyCollectionCard.displayName = 'MochyCollectionCard';

/** Kind::Covers — `138px`, pad `6px`, arte `126×126` (`radius 10px` o circular si es artista) */
export const MochyCoverCard: React.FC<{
  item: HomeFeedItem;
  onOpen: () => void;
  onPlayDirect?: () => void;
}> = React.memo(({ item, onOpen, onPlayDirect }) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const raw = item.coverUrl || item.thumbnail || '';
  const src = raw ? optimizeThumbnailUrl(raw, 260) : '';
  const failed = failedSrc === src;
  const isRound = item.kind === 'artist';
  const showPlayBtn = !isRound && Boolean(onPlayDirect || item.kind === 'song' || item.kind === 'album');

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      className="group shrink-0 w-[138px] p-[6px] rounded-[12px] hover:bg-[var(--lg-surface-hover)] active:scale-[0.97] transition-[transform,background-color] duration-150 cursor-pointer select-none"
    >
      <div
        className={`lg-surface relative w-[126px] h-[126px] overflow-hidden flex items-center justify-center ${
          isRound ? 'rounded-full' : 'rounded-[10px]'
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
            onError={() => setFailedSrc(src)}
            className="w-full h-full object-cover"
          />
        ) : isRound ? (
          <UserRound className="w-8 h-8 text-white/30" />
        ) : (
          <Disc3 className="w-8 h-8 text-white/25" />
        )}

        {showPlayBtn && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (onPlayDirect) onPlayDirect();
              else onOpen();
            }}
            aria-label={`Reproducir ${item.title}`}
            className="absolute right-[8px] bottom-[8px] w-[32px] h-[32px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-[transform,opacity] duration-150 shadow-md cursor-pointer"
          >
            <MochyIcon name="play" size={11} className="translate-x-[0.5px]" />
          </button>
        )}
      </div>

      <div className={`mt-[8px] min-w-0 ${isRound ? 'text-center' : ''}`}>
        <p className="text-[13px] font-semibold text-white truncate leading-snug">{item.title}</p>
        <p className="text-[11.5px] text-white/55 truncate leading-snug mt-[2px]">
          {item.subtitle || item.artist || item.author || (isRound ? 'Artista' : '')}
        </p>
      </div>
    </div>
  );
});
MochyCoverCard.displayName = 'MochyCoverCard';

/** Kind::Videos — `240 × 135 px`, `radius 12px`, `hq720.jpg`, degradado superior con título limpio */
export const MochyVideoCard: React.FC<{
  item: HomeFeedItem;
  onPlay: () => void;
}> = React.memo(({ item, onPlay }) => {
  const ytId = item.youtubeId || item.id;
  const primaryThumb =
    ytId && /^[a-zA-Z0-9_-]{11}$/.test(ytId)
      ? `https://i.ytimg.com/vi/${ytId}/hq720.jpg`
      : item.coverUrl || item.thumbnail || '';
  const fallbackThumb =
    ytId && /^[a-zA-Z0-9_-]{11}$/.test(ytId)
      ? `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`
      : '';
  const [src, setSrc] = useState(primaryThumb);

  const cleanTitle = cleanVideoTitle(item.title) || item.title;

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
      className="lg-surface group relative shrink-0 w-[240px] h-[135px] rounded-[12px] overflow-hidden border border-white/[0.06] active:scale-[0.97] transition-transform duration-150 cursor-pointer select-none"
    >
      {src ? (
        <img
          src={src}
          alt={cleanTitle}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            if (fallbackThumb && src !== fallbackThumb) setSrc(fallbackThumb);
          }}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[#18181b]">
          <Music className="w-8 h-8 text-white/25" />
        </div>
      )}

      {/* Degradado oscuro superior idéntico a `shelves.rs::video_card` */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[58%]"
        style={{
          background: 'linear-gradient(180deg, rgba(0,0,0,0.72) 0%, transparent 100%)',
        }}
      />

      <div className="absolute top-[11px] left-[13px] right-[13px] min-w-0">
        <p className="text-[13.5px] font-bold text-white leading-[1.2] line-clamp-2 drop-shadow-sm">
          {cleanTitle}
        </p>
        <p className="text-[11.5px] text-white/70 truncate mt-[2px]">
          {item.artist || item.subtitle || ''}
        </p>
      </div>
    </div>
  );
});
MochyVideoCard.displayName = 'MochyVideoCard';

/** Kind::Tracks / Kind::Ranked — columnas de 3 filas de `48px` con `40×40` `radius 8px` y menú `···` */
export const MochyTrackGrid: React.FC<{
  items: HomeFeedItem[];
  ranked?: boolean;
  onPlay: (item: HomeFeedItem) => void;
  onMore?: (item: HomeFeedItem) => void;
}> = React.memo(({ items, ranked = false, onPlay, onMore }) => {
  const columns: HomeFeedItem[][] = [];
  for (let i = 0; i < items.length; i += 3) {
    columns.push(items.slice(i, i + 3));
  }

  return (
    <>
      {columns.map((col, colIdx) => (
        <div
          key={`tcol-${colIdx}`}
          className="shrink-0 w-[290px] sm:w-[318px] flex flex-col gap-[6px]"
        >
          {col.map((it, rowIdx) => {
            const rank = colIdx * 3 + rowIdx + 1;
            const raw = it.coverUrl || it.thumbnail || '';
            const thumb = raw ? optimizeThumbnailUrl(raw, 100) : '';
            const dur = fmtDur(it.duration);

            return (
              <div
                key={`${it.kind}-${it.id}-${rank}`}
                role="button"
                tabIndex={0}
                onClick={() => onPlay(it)}
                onContextMenu={(e) => {
                  if (!onMore) return;
                  e.preventDefault();
                  onMore(it);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onPlay(it);
                  }
                }}
                className="group h-[48px] px-[6px] rounded-[10px] hover:bg-[var(--lg-surface-hover)] active:scale-[0.985] flex items-center gap-[10px] transition-[transform,background-color] duration-150 cursor-pointer"
              >
                {ranked && (
                  <span className="w-[26px] shrink-0 text-center text-[15.5px] font-bold tabular-nums text-white/58">
                    {rank}
                  </span>
                )}
                <div className="lg-surface relative w-[40px] h-[40px] rounded-[8px] overflow-hidden shrink-0 flex items-center justify-center">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={it.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-cover ${
                        isLetterboxedYouTubeCover(thumb) ? 'scale-[1.36]' : ''
                      }`}
                    />
                  ) : (
                    <Music className="w-4 h-4 text-white/35" />
                  )}
                  <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <MochyIcon name="play" size={11} className="text-white translate-x-[0.5px]" />
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium text-white truncate leading-tight">
                    {it.title}
                  </p>
                  <p className="text-[12px] text-white/56 truncate mt-[2px] leading-tight">
                    {it.artist || it.subtitle || ''}
                  </p>
                </div>
                {dur && (
                  <span className="font-mono text-[11px] tabular-nums text-white/42 shrink-0 group-hover:hidden">
                    {dur}
                  </span>
                )}
                {onMore && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMore(it);
                    }}
                    aria-label={`Más opciones para ${it.title}`}
                    className="hidden group-hover:flex w-[28px] h-[28px] rounded-[8px] items-center justify-center text-white/60 hover:text-white hover:bg-white/[0.12] cursor-pointer shrink-0"
                  >
                    <MoreHorizontal className="w-[14px] h-[14px]" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
});
MochyTrackGrid.displayName = 'MochyTrackGrid';

/** Skeleton exacto de `home.rs::skeleton_shelf` */
export const MochySkeletonShelf: React.FC<{ index?: number }> = React.memo(({ index = 0 }) => (
  <div
    className="px-[24px] py-[12px] space-y-[10px] animate-pulse"
    style={{ opacity: Math.max(0.25, 1 - index * 0.25) }}
  >
    <div className="h-[18px] w-[150px] rounded-[6px] bg-white/[0.07]" />
    <div className="flex gap-[16px] overflow-hidden">
      {Array.from({ length: 7 }).map((_, idx) => (
        <div key={idx} className="shrink-0 w-[138px] p-[6px] space-y-[8px]">
          <div className="w-[126px] h-[126px] rounded-[10px] bg-white/[0.06]" />
          <div className="h-[12px] w-[104px] rounded-[6px] bg-white/[0.06]" />
          <div className="h-[10px] w-[68px] rounded-[6px] bg-white/[0.04]" />
        </div>
      ))}
    </div>
  </div>
));
MochySkeletonShelf.displayName = 'MochySkeletonShelf';
