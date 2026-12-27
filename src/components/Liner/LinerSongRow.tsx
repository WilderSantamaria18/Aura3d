import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Copy,
  Heart,
  ListPlus,
  MoreVertical,
  Music,
  Play,
  Radio,
  Trash2,
} from 'lucide-react';
import type { Track } from '../../types/audio';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import { resolveSpotifyCover } from '../../hooks/useSpotifyPlayer';

function formatTrackDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export interface LinerSongRowProps {
  track: Track;
  isActive?: boolean;
  isPlaying?: boolean;
  isFavorite?: boolean;
  compact?: boolean;
  allowRemove?: boolean;
  onPlay: () => void;
  onToggleFavorite?: () => void;
  onStartMix?: () => void;
  onAddToQueue?: () => void;
  onRemove?: () => void;
}

/**
 * LinerSongRow — Port 1:1 de `tryliner/desktop/src/features/player/ui/SongCard.tsx`
 * + `DropdownMenu` portaleado en `document.body` (clic en `...` o clic derecho).
 */
export const LinerSongRow: React.FC<LinerSongRowProps> = React.memo(
  ({
    track,
    isActive = false,
    isPlaying = false,
    isFavorite = false,
    compact = false,
    allowRemove = false,
    onPlay,
    onToggleFavorite,
    onStartMix,
    onAddToQueue,
    onRemove,
  }) => {
    const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
    const [imgFailed, setImgFailed] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);

    const resolvedCover =
      track.coverUrl ||
      (track.sourceType === 'spotify' ? resolveSpotifyCover(track) : '');

    const thumb = resolvedCover
      ? optimizeThumbnailUrl(resolvedCover, 120)
      : track.youtubeId
        ? `https://i.ytimg.com/vi/${track.youtubeId}/mqdefault.jpg`
        : '';

    useEffect(() => {
      setImgFailed(false);
    }, [thumb]);

    useEffect(() => {
      if (!menuPos) return;
      const close = () => setMenuPos(null);
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') close();
      };
      const onDown = (e: MouseEvent) => {
        if (menuRef.current && !menuRef.current.contains(e.target as Node)) close();
      };
      window.addEventListener('keydown', onKey);
      window.addEventListener('mousedown', onDown);
      window.addEventListener('scroll', close, true);
      return () => {
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('mousedown', onDown);
        window.removeEventListener('scroll', close, true);
      };
    }, [menuPos]);

    const openMenuAt = (x: number, y: number) => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
      const clampedX = Math.min(Math.max(8, x), vw - 220);
      const clampedY = Math.min(Math.max(8, y), vh - 240);
      setMenuPos({ x: clampedX, y: clampedY });
    };

    const imgClass = compact ? 'w-[40px] h-[40px]' : 'w-[48px] h-[48px]';
    const gapClass = compact ? 'gap-[12px]' : 'gap-[14px]';
    const padClass = compact ? 'p-[6px]' : 'p-[8px]';

    return (
      <>
        <div
          role="button"
          tabIndex={0}
          onClick={onPlay}
          onContextMenu={(e) => {
            e.preventDefault();
            openMenuAt(e.clientX, e.clientY);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onPlay();
            }
          }}
          className={`group w-full flex items-center justify-between ${gapClass} ${padClass} rounded-[8px] cursor-pointer transition-colors duration-150 ease-out select-none ${
            isActive ? 'bg-white/[0.10]' : 'hover:bg-white/[0.07]'
          }`}
        >
          <div className={`flex items-center ${gapClass} min-w-0 flex-1`}>
            <div
              className={`relative ${imgClass} rounded-[6px] overflow-hidden bg-[#141414] shrink-0 flex items-center justify-center`}
            >
              {thumb && !imgFailed ? (
                <img
                  src={thumb}
                  alt={track.title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  onError={() => setImgFailed(true)}
                  className={`w-full h-full object-cover transition-all ${
                    isActive ? 'brightness-75' : 'group-hover:brightness-75'
                  }`}
                />
              ) : (
                <Music className="w-4 h-4 text-white/35" />
              )}

              {/* Ecualizador animado 3 barras en pista activa o icono Play al hacer hover */}
              {isActive && isPlaying ? (
                <span className="absolute inset-0 flex items-end justify-center gap-[2.5px] pb-[11px] bg-black/35">
                  <span className="liner-eq-bar liner-eq-bar-1" />
                  <span className="liner-eq-bar liner-eq-bar-2" />
                  <span className="liner-eq-bar liner-eq-bar-3" />
                </span>
              ) : (
                <span className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/25">
                  <Play className="w-4 h-4 text-white fill-white translate-x-[0.5px]" />
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div
                className={`${compact ? 'text-[13.5px]' : 'text-[14.5px]'} font-[500] leading-tight truncate`}
                style={isActive ? { color: 'var(--liner-accent-brand, #dcf4ca)' } : { color: '#ffffff' }}
              >
                {track.title}
              </div>
              <div className="text-[12px] text-white/45 leading-tight mt-[3px] truncate">
                {track.artist}
              </div>
            </div>
          </div>

          <div
            className="flex items-center gap-1.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            {isActive && isPlaying && (
              <span
                className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-[600] tracking-tight"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--liner-accent-brand, #dcf4ca) 15%, transparent)',
                  color: 'var(--liner-accent-brand, #dcf4ca)',
                }}
              >
                <span className="inline-flex items-end gap-[2px] h-[11px]">
                  <span className="liner-eq-bar liner-eq-bar-1" />
                  <span className="liner-eq-bar liner-eq-bar-2" />
                  <span className="liner-eq-bar liner-eq-bar-3" />
                </span>
                <span>Reproduciendo</span>
              </span>
            )}
            {onToggleFavorite && (
              <button
                type="button"
                onClick={onToggleFavorite}
                aria-label={isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                className={`w-[28px] h-[28px] rounded-[6px] inline-flex items-center justify-center hover:bg-white/[0.10] cursor-pointer transition-opacity ${
                  isFavorite
                    ? 'opacity-100 text-[var(--liner-accent-brand,#dcf4ca)]'
                    : 'opacity-0 group-hover:opacity-100 text-white/55 hover:text-white'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current' : ''}`} />
              </button>
            )}

            <span className="text-[11.5px] font-mono tabular-nums text-white/35 w-9 text-right group-hover:hidden">
              {formatTrackDuration(track.duration)}
            </span>

            <button
              type="button"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                openMenuAt(rect.right - 208, rect.bottom + 6);
              }}
              aria-label="Más opciones"
              className="hidden group-hover:inline-flex w-[28px] h-[28px] rounded-[6px] items-center justify-center text-white/60 hover:text-white hover:bg-white/[0.10] cursor-pointer"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Menú contextual 1:1 de Liner (`DropdownMenu`) portaleado en document.body */}
        {menuPos &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={menuRef}
              role="menu"
              style={{ left: menuPos.x, top: menuPos.y }}
              className="liner-modal-enter fixed z-[160] w-[212px] rounded-[12px] bg-[#1a1a1a]/95 backdrop-blur-xl border border-white/[0.10] p-[5px] shadow-[0_20px_50px_-10px_rgba(0,0,0,0.85)] text-white select-none pointer-events-auto"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuPos(null);
                  onPlay();
                }}
                className="w-full h-[32px] px-2.5 rounded-[7px] flex items-center gap-2.5 text-[12.5px] text-white/90 hover:bg-white/[0.10] cursor-pointer text-left"
              >
                <Play className="w-3.5 h-3.5 text-white/65" />
                <span>Reproducir ahora</span>
              </button>

              {onStartMix && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuPos(null);
                    onStartMix();
                  }}
                  className="w-full h-[32px] px-2.5 rounded-[7px] flex items-center gap-2.5 text-[12.5px] text-white/90 hover:bg-white/[0.10] cursor-pointer text-left"
                >
                  <Radio
                    className="w-3.5 h-3.5"
                    style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
                  />
                  <span>Iniciar Mix similar</span>
                </button>
              )}

              {onAddToQueue && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuPos(null);
                    onAddToQueue();
                  }}
                  className="w-full h-[32px] px-2.5 rounded-[7px] flex items-center gap-2.5 text-[12.5px] text-white/90 hover:bg-white/[0.10] cursor-pointer text-left"
                >
                  <ListPlus className="w-3.5 h-3.5 text-white/65" />
                  <span>Añadir a la cola</span>
                </button>
              )}

              {onToggleFavorite && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuPos(null);
                    onToggleFavorite();
                  }}
                  className="w-full h-[32px] px-2.5 rounded-[7px] flex items-center gap-2.5 text-[12.5px] text-white/90 hover:bg-white/[0.10] cursor-pointer text-left"
                >
                  <Heart
                    className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current' : 'text-white/65'}`}
                    style={isFavorite ? { color: 'var(--liner-accent-brand, #dcf4ca)' } : undefined}
                  />
                  <span>{isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuPos(null);
                  void navigator.clipboard?.writeText(`${track.title} — ${track.artist}`);
                }}
                className="w-full h-[32px] px-2.5 rounded-[7px] flex items-center gap-2.5 text-[12.5px] text-white/90 hover:bg-white/[0.10] cursor-pointer text-left"
              >
                <Copy className="w-3.5 h-3.5 text-white/65" />
                <span>Copiar título</span>
              </button>

              {allowRemove && onRemove && (
                <>
                  <div className="my-1 border-t border-white/[0.08]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuPos(null);
                      onRemove();
                    }}
                    className="w-full h-[32px] px-2.5 rounded-[7px] flex items-center gap-2.5 text-[12.5px] text-[#ff7b7b] hover:bg-[#ff4d4d]/15 cursor-pointer text-left"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Quitar de la cola</span>
                  </button>
                </>
              )}
            </div>,
            document.body
          )}
      </>
    );
  }
);

LinerSongRow.displayName = 'LinerSongRow';
export default LinerSongRow;
