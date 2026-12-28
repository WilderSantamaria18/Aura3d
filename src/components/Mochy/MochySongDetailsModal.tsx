import React, { useState } from 'react';
import {
  Check,
  Copy,
  Disc3,
  Download,
  Heart,
  ListMusic,
  ListPlus,
  Music,
  UserRound,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import { offlineAudioCache } from '../../services/offlineAudioCache';
import type { Track } from '../../types/audio';

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '—';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function resolveShareUrl(track: Track): string {
  if (track.spotifyUri?.startsWith('spotify:track:')) {
    return `https://open.spotify.com/track/${track.spotifyUri.split(':')[2]}`;
  }
  if (track.youtubeId) {
    return `https://music.youtube.com/watch?v=${track.youtubeId}`;
  }
  return '';
}

/**
 * MochySongDetailsModal — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/song_details.rs`:
 *  - Portada grande, metadatos completos (título, artista navegable, álbum, duración, fuente),
 *    copiar enlace, añadir a cola, añadir a playlist local y guardar en caché offline.
 */
export const MochySongDetailsModal: React.FC<{ track: Track; onClose: () => void }> = React.memo(
  ({ track, onClose }) => {
    const { openArtist, setFullPlayerOpen } = useMochyStore(
      useShallow((s) => ({
        openArtist: s.openArtist,
        setFullPlayerOpen: s.setFullPlayerOpen,
      }))
    );

    const { favorites, playlists, toggleFavorite, addToQueue, addToPlaylist } = usePlayerStore(
      useShallow((s) => ({
        favorites: s.favorites,
        playlists: s.playlists,
        toggleFavorite: s.toggleFavorite,
        addToQueue: s.addToQueue,
        addToPlaylist: s.addToPlaylist,
      }))
    );

    const [copied, setCopied] = useState(false);
    const [showPlPicker, setShowPlPicker] = useState(false);
    const [addedPlId, setAddedPlId] = useState<string | null>(null);
    const [offlineState, setOfflineState] = useState<'idle' | 'saving' | 'saved'>('idle');

    const isFav = favorites.some((f) => f.id === track.id);
    const shareUrl = resolveShareUrl(track);
    const sourceLabel =
      track.sourceType === 'spotify'
        ? 'Spotify'
        : track.sourceType === 'youtube'
          ? 'YouTube Music'
          : 'Archivo local';

    const handleCopyLink = () => {
      if (!shareUrl || typeof navigator === 'undefined' || !navigator.clipboard) return;
      void navigator.clipboard.writeText(shareUrl).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      });
    };

    const handleSaveOffline = async () => {
      if (offlineState !== 'idle') return;
      setOfflineState('saving');
      try {
        if (track.file) {
          await offlineAudioCache.saveTrackFile(track, track.file);
        } else if (track.youtubeId) {
          await offlineAudioCache.cacheTracksBatch([track], { ignoreWifiCheck: true });
        } else if (track.url && /^https?:|^blob:/.test(track.url)) {
          const resp = await fetch(track.url);
          if (resp.ok) {
            const blob = await resp.blob();
            const file = new File([blob], `${track.title || 'audio'}.mp3`, {
              type: blob.type || 'audio/mpeg',
            });
            await offlineAudioCache.saveTrackFile(track, file);
          }
        }
        setOfflineState('saved');
      } catch {
        setOfflineState('idle');
      }
    };

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Detalles de la canción"
        onClick={onClose}
        className="fixed inset-0 z-[85] bg-black/60 backdrop-blur-[8px] flex items-center justify-center p-4 select-none"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="lg-fp-sheet w-full max-w-[420px] rounded-[22px] p-[18px] text-white space-y-[16px]"
        >
          {/* Cabecera */}
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-white">Detalles de la canción</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="w-[30px] h-[30px] rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Portada + info */}
          <div className="flex items-center gap-[14px]">
            <div className="lg-surface w-[84px] h-[84px] rounded-[12px] overflow-hidden shrink-0 flex items-center justify-center">
              {track.coverUrl ? (
                <img
                  src={optimizeThumbnailUrl(track.coverUrl, 240)}
                  alt={track.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Music className="w-7 h-7 text-white/35" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-[4px]">
              <p className="text-[16px] font-bold text-white line-clamp-2 leading-tight">{track.title}</p>
              <button
                type="button"
                onClick={() => {
                  setFullPlayerOpen(false);
                  openArtist({ name: track.artist.split(',')[0].trim(), imageUrl: track.coverUrl });
                  onClose();
                }}
                className="text-[13px] text-white/68 hover:text-white hover:underline truncate block cursor-pointer"
              >
                {track.artist}
              </button>
              <div className="flex items-center gap-[6px] pt-[2px]">
                <span className="px-[8px] py-[2px] rounded-full bg-white/[0.12] text-[10.5px] font-bold text-white/90">
                  {sourceLabel}
                </span>
                <span className="text-[11.5px] font-mono tabular-nums text-white/50">
                  {fmtDur(track.duration)}
                </span>
              </div>
            </div>
          </div>

          {/* Metadatos */}
          <div className="rounded-[14px] bg-white/[0.05] divide-y divide-white/[0.06] text-[12.5px]">
            {track.album && (
              <div className="px-[12px] py-[9px] flex items-center justify-between gap-3">
                <span className="text-white/48 flex items-center gap-1.5">
                  <Disc3 className="w-3.5 h-3.5" />
                  Álbum
                </span>
                <span className="text-white/90 font-medium truncate max-w-[230px]">{track.album}</span>
              </div>
            )}
            <div className="px-[12px] py-[9px] flex items-center justify-between gap-3">
              <span className="text-white/48 flex items-center gap-1.5">
                <UserRound className="w-3.5 h-3.5" />
                Artista
              </span>
              <span className="text-white/90 font-medium truncate max-w-[230px]">{track.artist}</span>
            </div>
          </div>

          {/* Acciones rápidas */}
          <div className="grid grid-cols-2 gap-[8px]">
            <button
              type="button"
              onClick={() => toggleFavorite(track)}
              className="h-[38px] px-[12px] rounded-[12px] bg-white/[0.07] hover:bg-white/[0.13] flex items-center justify-center gap-[7px] text-[12.5px] font-semibold text-white cursor-pointer transition-colors"
            >
              <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current text-white' : 'text-white/75'}`} />
              <span>{isFav ? 'En favoritos' : 'Me gusta'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                addToQueue(track);
                onClose();
              }}
              className="h-[38px] px-[12px] rounded-[12px] bg-white/[0.07] hover:bg-white/[0.13] flex items-center justify-center gap-[7px] text-[12.5px] font-semibold text-white cursor-pointer transition-colors"
            >
              <ListPlus className="w-3.5 h-3.5 text-white/75" />
              <span>Añadir a cola</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPlPicker((v) => !v)}
              className="h-[38px] px-[12px] rounded-[12px] bg-white/[0.07] hover:bg-white/[0.13] flex items-center justify-center gap-[7px] text-[12.5px] font-semibold text-white cursor-pointer transition-colors"
            >
              <ListMusic className="w-3.5 h-3.5 text-white/75" />
              <span>A playlist</span>
            </button>

            {shareUrl ? (
              <button
                type="button"
                onClick={handleCopyLink}
                className="h-[38px] px-[12px] rounded-[12px] bg-white/[0.07] hover:bg-white/[0.13] flex items-center justify-center gap-[7px] text-[12.5px] font-semibold text-white cursor-pointer transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#1DB954]" /> : <Copy className="w-3.5 h-3.5 text-white/75" />}
                <span>{copied ? 'Copiado' : 'Copiar enlace'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSaveOffline()}
                className="h-[38px] px-[12px] rounded-[12px] bg-white/[0.07] hover:bg-white/[0.13] flex items-center justify-center gap-[7px] text-[12.5px] font-semibold text-white cursor-pointer transition-colors"
              >
                {offlineState === 'saved' ? (
                  <Check className="w-3.5 h-3.5 text-[#1DB954]" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-white/75" />
                )}
                <span>{offlineState === 'saved' ? 'Guardado' : 'Offline'}</span>
              </button>
            )}
          </div>

          {/* Selector rápido de playlists locales */}
          {showPlPicker && (
            <div className="rounded-[14px] bg-white/[0.05] p-[8px] max-h-[150px] overflow-y-auto space-y-[4px]">
              {playlists.length === 0 ? (
                <p className="text-[12px] text-white/48 text-center py-2">
                  Crea una playlist primero en Biblioteca.
                </p>
              ) : (
                playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      addToPlaylist(pl.id, track);
                      setAddedPlId(pl.id);
                      window.setTimeout(() => setAddedPlId(null), 1400);
                    }}
                    className="w-full h-[34px] px-[10px] rounded-[9px] hover:bg-white/[0.09] flex items-center justify-between text-[12.5px] text-white cursor-pointer"
                  >
                    <span className="truncate">{pl.name}</span>
                    {addedPlId === pl.id && <Check className="w-3.5 h-3.5 text-[#1DB954] shrink-0" />}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);

MochySongDetailsModal.displayName = 'MochySongDetailsModal';
export default MochySongDetailsModal;
