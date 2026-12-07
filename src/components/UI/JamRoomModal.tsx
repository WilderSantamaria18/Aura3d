import React, { useEffect, useState } from 'react';
import { Users, X, Copy, Check, LogOut, Radio, Link2 } from 'lucide-react';
import { jamRoomService } from '../../services/jamRoomService';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { setPendingYouTubeStartSeek } from '../Player/GlobalYouTubePlayer';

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
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-5 bg-black/55 backdrop-blur-sm pointer-events-auto select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Sala de Escucha Compartida (Jam)"
    >
      <div className="w-full max-w-[440px] ios-glass-chrome liquify-refract rounded-t-[28px] sm:rounded-[28px] p-5 space-y-4 shadow-[0_32px_80px_rgba(0,0,0,0.85)] border border-white/[0.16]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-white/[0.08] border border-white/[0.12] flex items-center justify-center text-cyan-300">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-aesthetic text-base text-white leading-tight">Sala Jam en Vivo</h2>
              <p className="text-[11px] text-white/55">Escucha sincronizada en tiempo real</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.07] border border-white/[0.12] text-white/75 hover:text-white flex items-center justify-center cursor-pointer"
            aria-label="Cerrar sala Jam"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {snap.code ? (
          <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.10] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                {snap.isHost ? 'Eres el Anfitrión' : 'Conectado a la Sala'}
              </span>
              <span className="text-[11px] font-mono text-white/65">
                {snap.membersCount} {snap.membersCount === 1 ? 'oyente' : 'oyentes'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-2xl bg-black/35 border border-white/[0.10] px-4 py-3">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-white/45">Código de Sala</p>
                <p className="text-xl font-mono font-bold tracking-[0.22em] text-white">{snap.code}</p>
              </div>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="h-9 px-3.5 rounded-full ios-pill-active text-[#05080f] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copiado' : 'Copiar link'}</span>
              </button>
            </div>

            <p className="text-[11px] text-white/55 flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 shrink-0 text-cyan-300" />
              Cualquier cambio de canción, pausa o posición del anfitrión se sincroniza automáticamente.
            </p>

            <button
              type="button"
              onClick={() => jamRoomService.leaveRoom()}
              className="w-full h-9 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Salir de la sala
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreate()}
              className="w-full h-11 rounded-full ios-pill-active text-[#05080f] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Radio className="w-4 h-4" />
              <span>Crear nueva Sala Jam</span>
            </button>

            <div className="flex items-center gap-2 text-[10px] font-mono uppercase text-white/35">
              <div className="flex-1 h-px bg-white/10" />
              <span>o únete con código</span>
              <div className="flex-1 h-px bg-white/10" />
            </div>

            <form onSubmit={(e) => void handleJoin(e)} className="flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Ej. A7K9P2"
                maxLength={8}
                className="flex-1 h-10 rounded-full bg-white/[0.06] border border-white/[0.12] px-4 text-xs font-mono tracking-widest uppercase text-white placeholder:text-white/35 focus:outline-none focus:border-white/35"
              />
              <button
                type="submit"
                disabled={busy || !joinCode.trim()}
                className="h-10 px-5 rounded-full bg-white/[0.12] hover:bg-white/[0.20] border border-white/[0.16] text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
              >
                Unirse
              </button>
            </form>

            {snap.error && (
              <p className="text-[11px] text-rose-300 text-center">{snap.error}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default JamRoomModal;
