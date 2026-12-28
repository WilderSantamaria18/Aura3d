import React, { useState } from 'react';
import { ListMusic, X } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { spotifyFetch } from '../../hooks/useSpotifyPlayer';

const COVER_SWATCHES = [
  { id: 'obsidian', bg: 'linear-gradient(135deg, #27272a 0%, #09090b 100%)' },
  { id: 'ocean', bg: 'linear-gradient(135deg, #1d4ed8 0%, #0f172a 100%)' },
  { id: 'emerald', bg: 'linear-gradient(135deg, #059669 0%, #064e3b 100%)' },
  { id: 'amber', bg: 'linear-gradient(135deg, #d97706 0%, #451a03 100%)' },
  { id: 'crimson', bg: 'linear-gradient(135deg, #be123c 0%, #4c0519 100%)' },
];

interface MochyPlaylistFormModalProps {
  onClose: () => void;
  onCreated?: () => void;
}

/**
 * MochyPlaylistFormModal — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/playlist_form.rs`:
 *  - Permite crear playlists locales o directamente en Spotify (si Spotify está conectado)
 *    con vista previa de portada, nombre y descripción opcional.
 */
export const MochyPlaylistFormModal: React.FC<MochyPlaylistFormModalProps> = React.memo(
  ({ onClose, onCreated }) => {
    const isSpotifyConnected = usePlayerStore((s) => s.isSpotifyConnected);
    const activeMusicPlatform = usePlayerStore((s) => s.activeMusicPlatform);
    const createPlaylist = usePlayerStore((s) => s.createPlaylist);

    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [swatchId, setSwatchId] = useState(COVER_SWATCHES[0].id);
    const [target, setTarget] = useState<'local' | 'spotify'>(
      isSpotifyConnected && activeMusicPlatform === 'spotify' ? 'spotify' : 'local'
    );
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const activeSwatch = COVER_SWATCHES.find((s) => s.id === swatchId) || COVER_SWATCHES[0];

    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = name.trim();
      if (!trimmed || submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        if (target === 'spotify' && isSpotifyConnected) {
          const r = await spotifyFetch('/playlists', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: trimmed, description: description.trim() }),
          });
          if (!r.ok) {
            setError('No se pudo crear la playlist en Spotify.');
            return;
          }
        } else {
          createPlaylist(trimmed);
        }
        onCreated?.();
        onClose();
      } catch {
        setError('Error creando la playlist.');
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Nueva playlist"
        onClick={onClose}
        className="fixed inset-0 z-[85] bg-black/60 backdrop-blur-[8px] flex items-center justify-center p-4 select-none"
      >
        <form
          onSubmit={(e) => void handleSubmit(e)}
          onClick={(e) => e.stopPropagation()}
          className="lg-fp-sheet w-full max-w-[400px] rounded-[22px] p-[18px] text-white space-y-[16px]"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-bold text-white">Nueva playlist</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="w-[30px] h-[30px] rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Portada previa + selector de tono */}
          <div className="flex items-center gap-[14px]">
            <div
              className="w-[76px] h-[76px] rounded-[14px] border border-white/[0.12] flex items-center justify-center shrink-0"
              style={{ background: activeSwatch.bg }}
            >
              <ListMusic className="w-7 h-7 text-white/80" />
            </div>
            <div className="space-y-[8px]">
              <p className="text-[12px] font-semibold text-white/60">Estilo de portada</p>
              <div className="flex items-center gap-[7px]">
                {COVER_SWATCHES.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => setSwatchId(sw.id)}
                    aria-label={sw.id}
                    className={`w-[22px] h-[22px] rounded-full cursor-pointer transition-transform ${
                      swatchId === sw.id ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
                    }`}
                    style={{ background: sw.bg }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-[10px]">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre de la playlist"
              maxLength={80}
              autoFocus
              className="w-full h-[40px] px-[14px] rounded-[12px] bg-white/[0.07] border border-white/[0.1] outline-none focus:border-white/30 text-[13.5px] text-white placeholder:text-white/40"
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descripción opcional..."
              rows={2}
              maxLength={200}
              className="w-full p-[12px] rounded-[12px] bg-white/[0.07] border border-white/[0.1] outline-none focus:border-white/30 text-[13px] text-white placeholder:text-white/40 resize-none"
            />
          </div>

          {isSpotifyConnected && (
            <div className="p-[4px] rounded-[12px] bg-white/[0.06] grid grid-cols-2 gap-[4px]">
              <button
                type="button"
                onClick={() => setTarget('spotify')}
                className={`h-[30px] rounded-[9px] text-[12px] font-bold cursor-pointer transition-colors ${
                  target === 'spotify' ? 'bg-white text-black' : 'text-white/70 hover:text-white'
                }`}
              >
                En Spotify
              </button>
              <button
                type="button"
                onClick={() => setTarget('local')}
                className={`h-[30px] rounded-[9px] text-[12px] font-bold cursor-pointer transition-colors ${
                  target === 'local' ? 'bg-white text-black' : 'text-white/70 hover:text-white'
                }`}
              >
                Local en Auralis
              </button>
            </div>
          )}

          {error && <p className="text-[12px] text-rose-400">{error}</p>}

          <div className="flex items-center justify-end gap-[8px] pt-[2px]">
            <button
              type="button"
              onClick={onClose}
              className="h-[36px] px-[14px] rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-[12.5px] font-semibold text-white cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!name.trim() || submitting}
              className="lg-play-pill h-[36px] px-[18px] rounded-full text-[12.5px] font-bold cursor-pointer disabled:opacity-40"
            >
              {submitting ? 'Creando...' : 'Crear playlist'}
            </button>
          </div>
        </form>
      </div>
    );
  }
);

MochyPlaylistFormModal.displayName = 'MochyPlaylistFormModal';
export default MochyPlaylistFormModal;
