import React from 'react';
import { Check, Heart, ListPlus, MoreHorizontal, Trash2, Music, Loader2 } from 'lucide-react';
import type { Track } from '../../types/audio';
import { triggerVisualShockwave } from './VisualFeedbackRipple';
import { openTrackActionSheet } from '../../services/trackCreditsService';
import { episodeProgressService } from '../../services/episodeProgressService';
import { persistentContextCache } from '../../services/persistentContextCache';
import { getFallbackCoverUrl, optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';

interface TrackItemProps {
  track: Track;
  isActive: boolean;
  isPlaying?: boolean;
  isFavorite?: boolean;
  isLoading?: boolean;
  onPlay: () => void;
  onToggleFavorite?: (track: Track) => void;
  onPlayNext?: (track: Track) => void;
  onRemove?: () => void;
}

export function formatDuration(seconds: number): string {
  if (!seconds || isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const TrackItem: React.FC<TrackItemProps> = React.memo(({
  track,
  isActive,
  isPlaying = false,
  isFavorite = false,
  isLoading = false,
  onPlay,
  onToggleFavorite,
  onPlayNext,
  onRemove,
}) => {
  // Infer format from file/name/source if not explicitly set
  const detectedFormat =
    track.format ||
    (track.file?.name
      ? track.file.name.split('.').pop()?.toUpperCase()
      : track.url?.startsWith('blob:')
      ? 'LOCAL'
      : track.sourceType === 'radio'
      ? 'RADIO'
      : 'FLAC');

  const resumeRatio =
    !isActive && episodeProgressService.isLongTrack(track.duration)
      ? episodeProgressService.getProgressRatio(track.id)
      : 0;
  const inSavedPlaylist = persistentContextCache.isTrackInAnyPlaylist(track);

  return (
    <div
      data-active={isActive ? 'true' : undefined}
      className={`track-item-glass liner-song-card cv-track-row aura-track-row p-3 flex items-center gap-3.5 min-h-[68px] group relative cursor-pointer active:scale-[0.99] select-none ${
        isActive ? 'is-active' : ''
      }`}
      onClick={() => {
        if (!isLoading) onPlay();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        openTrackActionSheet(track);
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (!isLoading) onPlay();
        }
      }}
      aria-label={`Reproducir ${track.title} de ${track.artist}`}
      aria-busy={isLoading}
    >
      {/* Cover / Mini Visualizer */}
      <div
        className={`relative w-12 h-12 rounded-xl overflow-hidden flex-shrink-0 bg-white/[0.06] border transition-[border-color,transform] duration-150 flex items-center justify-center ${
          isActive
            ? 'border-white/55 shadow-[var(--liquify-shadow-soft)]'
            : 'border-white/15 group-hover:border-white/30 shadow-[0_6px_14px_-6px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.28)]'
        }`}
      >
        {track.coverUrl || track.youtubeId ? (
          <img
            src={
              track.coverUrl
                ? optimizeThumbnailUrl(track.coverUrl, 120)
                : `https://i.ytimg.com/vi/${track.youtubeId}/mqdefault.jpg`
            }
            alt={track.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
            loading="lazy"
            decoding="async"
            onError={(e) => {
              const img = e.currentTarget;
              const fallback = getFallbackCoverUrl(img.src, track.youtubeId);
              if (fallback && img.dataset.fallbackApplied !== fallback) {
                img.dataset.fallbackApplied = fallback;
                img.src = fallback;
              } else {
                img.style.display = 'none';
              }
            }}
          />
        ) : (
          <Music className={`w-4 h-4 ${isActive ? 'text-white' : 'text-white/40'}`} />
        )}

        {/* Mini 3-bar jumping VU meter if active */}
        {isLoading ? (
          <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
            <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none text-white/85" aria-hidden="true" />
          </div>
        ) : isActive && (
          <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
            <div className="flex items-end gap-[3px] h-4 w-4 justify-center" aria-label={isPlaying ? 'Reproduciendo' : 'En pausa'}>
              <div
                className={`w-[3px] rounded-full ${isPlaying ? 'eq-bar-1' : 'h-[30%]'}`}
                style={{ backgroundColor: 'var(--chameleon-primary, #ffffff)' }}
              />
              <div
                className={`w-[3px] rounded-full ${isPlaying ? 'eq-bar-2' : 'h-[65%]'}`}
                style={{ backgroundColor: 'var(--chameleon-primary, #ffffff)' }}
              />
              <div
                className={`w-[3px] rounded-full ${isPlaying ? 'eq-bar-3' : 'h-[25%]'}`}
                style={{ backgroundColor: 'var(--chameleon-primary, #ffffff)' }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Main Track Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span
            className={`liner-song-title text-[14px] font-aesthetic font-semibold truncate tracking-tight transition-colors ${
              isActive ? 'text-white' : 'text-white/95 group-hover:text-white'
            }`}
          >
            {track.title}
          </span>

          {track.explicit && (
            <span
              className="inline-flex items-center justify-center w-4 h-4 rounded-[4px] bg-white/[0.14] border border-white/[0.2] text-[9px] font-mono font-bold text-white/80 shrink-0"
              title="Contenido explícito"
              aria-label="Explícito"
            >
              E
            </span>
          )}

          {inSavedPlaylist && (
            <span
              className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-white/[0.12] text-white/80 shrink-0"
              title="Ya está en una de tus playlists"
              aria-label="En tus playlists"
            >
              <Check className="w-2.5 h-2.5" />
            </span>
          )}

          {/* Audio Format Chip */}
          <span
            className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full border transition-colors flex-shrink-0 ${
              isActive
                ? 'bg-white text-[#05080f] border-white font-bold'
                : 'liquify-badge text-white/75'
            }`}
          >
            {detectedFormat}
          </span>
        </div>

        <div className="flex items-center gap-1.5 mt-1 text-white/60 text-[12px] truncate font-medium">
          <span className="truncate max-w-[160px] sm:max-w-[210px]">{track.artist}</span>
          <span className="text-white/20">•</span>
          <span className="font-mono text-[11px] text-white/50 tabular-nums">
            {formatDuration(track.duration)}
          </span>
        </div>

        {resumeRatio > 0 && (
          <div
            className="mt-1.5 h-[3px] w-full max-w-[140px] rounded-full bg-white/[0.1] overflow-hidden"
            title={`Progreso guardado: ${Math.round(resumeRatio * 100)}%`}
          >
            <div
              className="h-full rounded-full bg-white/80"
              style={{ width: `${Math.max(4, Math.round(resumeRatio * 100))}%` }}
            />
          </div>
        )}
      </div>

      {/* Quick Action Buttons (always softly visible on touch/mobile, full on hover) */}
      <div
        className="flex items-center gap-1 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex-shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Instant Heart Toggle */}
        {onToggleFavorite && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              triggerVisualShockwave({
                x: rect.left + rect.width / 2,
                y: rect.top + rect.height / 2,
                color: isFavorite ? '#94a3b8' : '#f43f5e',
              });
              onToggleFavorite(track);
            }}
            className="p-2 rounded-full hover:bg-white/15 text-white/60 hover:text-white transition-[transform,color,background-color] duration-150 cursor-pointer btn-spring ios-press"
            title={isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
            aria-label={isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
          >
            <Heart
              className={`w-4 h-4 transition-[transform,color] duration-150 ${
                isFavorite ? 'fill-rose-500 text-rose-500 scale-110' : 'text-white/40 hover:text-rose-400'
              }`}
            />
          </button>
        )}

        {/* Play Next in Queue */}
        {onPlayNext && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              triggerVisualShockwave({
                x: rect.left + rect.width / 2,
                y: rect.top + rect.height / 2,
                color: '#ffffff',
              });
              onPlayNext(track);
            }}
            className="p-2 rounded-full hover:bg-white/15 text-white/60 hover:text-white transition-all cursor-pointer btn-spring"
            title="Reproducir a continuación"
            aria-label="Reproducir a continuación"
          >
            <ListPlus className="w-4 h-4" />
          </button>
        )}

        {/* Menú unificado de pista (Reproducir siguiente, Radio, Créditos, Video/Audio, Offline) */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openTrackActionSheet(track);
          }}
          className="p-2 rounded-full hover:bg-white/15 text-white/60 hover:text-white transition-colors cursor-pointer"
          title="Más opciones de pista"
          aria-label={`Más opciones para ${track.title}`}
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>

        {/* Remove from Queue / Playlist */}
        {onRemove && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            className="p-2 rounded-full hover:bg-rose-500/20 text-white/60 hover:text-rose-400 transition-colors cursor-pointer active:scale-90"
            title="Eliminar pista"
            aria-label="Eliminar pista"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
});

TrackItem.displayName = 'TrackItem';

export default TrackItem;
