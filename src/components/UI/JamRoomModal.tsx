import React, { useEffect, useState } from 'react';
import { Users, Copy, Check, LogOut, Radio, Link2 } from 'lucide-react';
import { jamRoomService } from '../../services/jamRoomService';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { setPendingYouTubeStartSeek } from '../Player/GlobalYouTubePlayer';
import { StudioModal } from './studio/StudioModal';
import { StudioButton } from './studio/StudioButton';

interface JamRoomModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const JamRoomModal: React.FC<JamRoomModalProps> = ({ isOpen, onClose }) => {
  const [snap, setSnap] = useState(() => jamRoomService.getSnapshot());
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const { loadYouTubeTrack } = useAudioPlayerActions();

  useEffect(() => {
    return jamRoomService.subscribe(() => setSnap(jamRoomService.getSnapshot()));
  }, []);

  // Escuchar cargas remotas enviadas por el host de la sala Jam
  useEffect(() => {
    const onJamLoad = (e: Event) => {
      const detail = (e as CustomEvent<{
        youtubeId: string;
        title?: string;
        artist?: string;
        thumbnail?: string;
        startSec?: number;
      }>).detail;
      if (!detail?.youtubeId) return;
      if (typeof detail.startSec === 'number' && detail.startSec > 1) {
        setPendingYouTubeStartSeek(detail.youtubeId, detail.startSec);
      }
      void loadYouTubeTrack(detail.youtubeId, {
        title: detail.title,
        artist: detail.artist,
        thumbnail: detail.thumbnail,
      });
    };
    window.addEventListener('aura:jam-load-youtube', onJamLoad);
    return () => window.removeEventListener('aura:jam-load-youtube', onJamLoad);
  }, [loadYouTubeTrack]);

  // Auto-unirse si la URL trae ?jam=CODIGO
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlCode = params.get('jam');
    if (urlCode && !jamRoomService.getSnapshot().code) {
      void jamRoomService.joinRoom(urlCode);
    }
  }, []);

  if (!isOpen) return null;

  const inviteUrl =
    snap.code && typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?jam=${snap.code}`
      : '';

  const handleCopyInvite = () => {
    if (!inviteUrl) return;
    void navigator.clipboard?.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleCreate = async () => {
    setBusy(true);
    await jamRoomService.createRoom();
    setBusy(false);
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setBusy(true);
    await jamRoomService.joinRoom(joinCode);
    setBusy(false);
  };

  return (
    <StudioModal
      isOpen={isOpen}
      onClose={onClose}
      title="Sala Jam en Vivo"
      subtitle="Escucha sincronizada en tiempo real con amigos"
      icon={<Users className="w-4 h-4" />}
      maxWidth="sm"
    >
      {snap.code ? (
        <div className="space-y-4 text-white">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-2 font-semibold text-white">
              <span className="w-2 h-2 rounded-full bg-[#34c759] animate-pulse" />
              {snap.isHost ? 'Eres el Anfitrión' : 'Conectado a la Sala'}
            </span>
            <span className="font-mono tabular-nums text-white/60">
              {snap.membersCount} {snap.membersCount === 1 ? 'oyente' : 'oyentes'}
            </span>
          </div>

          <div className="liquify-card rounded-[20px] p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-white/50">
                Código de Sala
              </p>
              <p className="text-2xl font-mono font-bold tabular-nums tracking-[0.22em] text-white mt-0.5">
                {snap.code}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyInvite}
              className="h-9 px-3.5 rounded-full ios-pill-active text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copiado' : 'Copiar link'}</span>
            </button>
          </div>

          <p className="font-editorial-serif italic text-[13px] text-white/60 flex items-center gap-2 leading-snug">
            <Link2 className="w-3.5 h-3.5 shrink-0 text-white/75" />
            Cada cambio de canción, pausa o posición del anfitrión se sincroniza automáticamente.
          </p>

          <div className="flex justify-end pt-2 border-t border-white/[0.08]">
            <StudioButton
              variant="ghost"
              size="sm"
              onClick={() => jamRoomService.leaveRoom()}
              icon={<LogOut className="w-3.5 h-3.5" />}
            >
              Salir de la sala
            </StudioButton>
          </div>
        </div>
      ) : (
        <div className="space-y-4 text-white">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCreate()}
            className="w-full h-11 rounded-full ios-pill-active text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Radio className="w-4 h-4" />
            <span>Crear nueva Sala Jam</span>
          </button>

          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-white/40">
            <div className="flex-1 h-px bg-white/[0.08]" />
            <span>o únete con código</span>
            <div className="flex-1 h-px bg-white/[0.08]" />
          </div>

          <form onSubmit={(e) => void handleJoin(e)} className="flex gap-2">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="Ej. A7K9P2"
              maxLength={8}
              className="flex-1 h-10 rounded-full bg-white/[0.05] border border-white/[0.12] px-4 text-xs font-mono tracking-widest uppercase text-white placeholder:text-white/35 focus:outline-none focus:border-white/35"
            />
            <button
              type="submit"
              disabled={busy || !joinCode.trim()}
              className="h-10 px-5 rounded-full ios-glass-tile text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
            >
              Unirse
            </button>
          </form>

          {snap.error && (
            <p className="text-[11px] text-rose-300 text-center">{snap.error}</p>
          )}
        </div>
      )}
    </StudioModal>
  );
};

export default JamRoomModal;
