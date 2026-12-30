import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  createPortal
} from 'react-dom';
import {
  User,
  CheckCircle2,
  Headphones,
  ListMusic,
  LogOut,
  Music,
  Pencil,
  Settings,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { resolveYouTubeAvatarUrl, youtubeAuthService } from '../../services/youtubeAuthService';
import {
  getProfileAvatarInitial,
  PROFILE_UPDATED_EVENT,
  resolveProfileDisplayName,
} from '../../utils/profileAvatar';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import { pinnedPlaylistService } from '../../services/pinnedAndSearchHistoryService';
import { openAccountConnectModal } from '../UI/AccountOnboardingModal';
import {
  OPEN_LINER_PROFILE_EVENT,
  openLinerProfileModal,
  openLinerSettingsModal,
} from '../../services/linerNavigationEvents';
import { openLinerArtistPage } from './LinerArtistPage';
import type { Track } from '../../types/audio';

export { OPEN_LINER_PROFILE_EVENT, openLinerProfileModal };

const CUSTOM_NAME_KEY = 'aura3d_liner_display_name';

const YouTubeIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

const SpotifyIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.503 17.31c-.216.353-.676.464-1.028.248-2.815-1.72-6.36-2.11-10.534-1.156-.403.092-.806-.16-.898-.563-.092-.403.16-.806.563-.898 4.568-1.044 8.487-.594 11.65 1.339.353.216.464.676.247 1.03zm1.468-3.266c-.272.442-.85.581-1.292.309-3.222-1.98-8.134-2.554-11.946-1.397-.497.151-1.022-.13-1.173-.627-.151-.497.13-1.022.627-1.173 4.354-1.322 9.766-.681 13.475 1.596.442.272.581.85.309 1.292zm.126-3.401c-3.864-2.295-10.238-2.506-13.927-1.386-.593.18-1.22-.155-1.4-.748-.18-.593.155-1.22.748-1.4 4.234-1.285 11.275-1.037 15.724 1.605.533.317.708 1.006.391 1.539-.316.533-1.005.708-1.536.39z" />
  </svg>
);

interface LinerProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * LinerProfileModal — Port 1:1 de la Captura 4 (Perfil de Liner Desktop):
 * Cabecera con avatar + edición + estado YouTube/Spotify, Top tracks (Mes) + minutos,
 * Top artists (Mes) con burbujas circulares, Pinned playlists y tarjeta Sonando ahora.
 */
export const LinerProfileModal: React.FC<LinerProfileModalProps> = ({ isOpen, onClose }) => {
  const [busyYt, setBusyYt] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [ytImgFailed, setYtImgFailed] = useState(false);
  const [customName, setCustomName] = useState(() => {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(CUSTOM_NAME_KEY) || '' : '';
    } catch {
      return '';
    }
  });
  const [draftName, setDraftName] = useState('');

  const ytStatus = useSyncExternalStore(
    (cb) => youtubeAuthService.subscribe(cb),
    () => youtubeAuthService.getCachedStatus(),
    () => youtubeAuthService.getCachedStatus()
  );

  const pinnedIds = useSyncExternalStore(
    (cb) => pinnedPlaylistService.subscribe(cb),
    () => pinnedPlaylistService.getPinnedIds(),
    () => pinnedPlaylistService.getPinnedIds()
  );

  const { isSpotifyConnected, activeMusicPlatform, currentTrack, isPlaying, playlists, userProfile } = usePlayerStore(
    useShallow((s) => ({
      isSpotifyConnected: s.isSpotifyConnected,
      activeMusicPlatform: s.activeMusicPlatform,
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      playlists: s.playlists,
      userProfile: s.userProfile,
    }))
  );

  const setCollectionOpen = useAestheticStore((s) => s.setCollectionOpen);
  const setSpotifyHubOpen = useAestheticStore((s) => s.setSpotifyHubOpen);
  const { connectSpotify, disconnectSpotify, playUri, spotifyProfileName, spotifyProfileImage } =
    useSpotifyPlayer({ subscribeCatalog: true });
  const { loadYouTubeTrack, playTrack } = useAudioPlayerActions();

  useEffect(() => {
    if (!isOpen) return;
    void youtubeAuthService.getStatus(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const { topTracks, topArtists, totalMinutes } = useMemo(() => {
    if (!isOpen) return { topTracks: [], topArtists: [], totalMinutes: 0 };
    const entries = playbackHistoryService.getAll();
    const trackCounts = new Map<string, { track: Track; count: number }>();
    const artistCounts = new Map<string, { name: string; coverUrl?: string; count: number }>();
    let totalSec = 0;

    for (const entry of entries) {
      const t = entry.track;
      totalSec += t.duration && t.duration > 0 ? t.duration : 180;
      const existing = trackCounts.get(t.id);
      if (existing) existing.count += 1;
      else trackCounts.set(t.id, { track: t, count: 1 });

      const artistName = (t.artist || '').split(/,|&|\bfeat\.?\b/i)[0]?.trim();
      if (artistName && artistName !== 'YouTube') {
        const key = artistName.toLowerCase();
        const aEx = artistCounts.get(key);
        if (aEx) aEx.count += 1;
        else artistCounts.set(key, { name: artistName, coverUrl: t.coverUrl, count: 1 });
      }
    }

    const sortedTracks = Array.from(trackCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map((x) => x.track);

    const sortedArtists = Array.from(artistCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);

    return {
      topTracks: sortedTracks,
      topArtists: sortedArtists,
      totalMinutes: Math.max(0, Math.round(totalSec / 60)),
    };
  }, [isOpen]);

  const pinnedPlaylists = useMemo(
    () => playlists.filter((p) => pinnedIds.includes(p.id)).slice(0, 4),
    [playlists, pinnedIds]
  );



  const isYtConnected = Boolean(ytStatus.connected);
  const anyConnected = isYtConnected || isSpotifyConnected;
  const ytRealName =
    ytStatus.user?.name && !/^cuenta youtube( music)?$/i.test(ytStatus.user.name.trim())
      ? ytStatus.user.name.trim()
      : '';
  const spRealName = spotifyProfileName?.trim() || '';
  const preferredAccountName =
    activeMusicPlatform === 'spotify'
      ? spRealName || ytRealName || ytStatus.user?.name || ''
      : ytRealName || spRealName || ytStatus.user?.name || '';
  const profileNameInput = {
    customName: customName.trim(),
    displayName: !userProfile?.isGuest ? userProfile?.username : null,
    accountName: preferredAccountName,
    fallbackEmail: userProfile?.email || null,
  };
  const displayName =
    resolveProfileDisplayName(profileNameInput) ||
    (isSpotifyConnected ? 'Spotify' : 'Invitado');
  const avatarInitial = getProfileAvatarInitial(profileNameInput);
  const handleSlug = `@${displayName.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'auralis'}`;
  const ytAvatar = resolveYouTubeAvatarUrl(ytStatus.user?.picture);
  const avatarPhoto =
    activeMusicPlatform === 'spotify'
      ? spotifyProfileImage || ytAvatar || ''
      : ytAvatar || spotifyProfileImage || '';

  // forceRefreshLinerYtProfile: resetear flags de error al cambiar URL y enriquecer perfil al abrir
  useEffect(() => {
    setHeroImgFailed(false);
  }, [avatarPhoto]);

  useEffect(() => {
    setYtImgFailed(false);
  }, [ytAvatar]);

  useEffect(() => {
    if (!isOpen) return;
    if (isYtConnected && (!ytRealName || !ytStatus.user?.picture)) {
      void youtubeAuthService.getStatus(true).catch(() => undefined);
    }
  }, [isOpen, isYtConnected, ytRealName, ytStatus.user?.picture]);

  if (!isOpen || typeof document === 'undefined') return null;
  const handlePlayFromProfile = (t: Track) => {
    onClose();
    if (t.spotifyUri && isSpotifyConnected) void playUri(t.spotifyUri, null, undefined, { track: t });
    else if (t.youtubeId) {
      void loadYouTubeTrack(t.youtubeId, {
        title: t.title,
        artist: t.artist,
        thumbnail: t.coverUrl,
      });
    } else {
      playTrack(t);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 pointer-events-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Perfil de usuario Liner"
    >
      <div
        className="liner-modal-enter liner-chrome-surface w-[min(780px,95vw)] max-h-[88dvh] rounded-[20px] bg-[#111111] border border-white/[0.08] shadow-[0_32px_90px_-16px_rgba(0,0,0,0.92)] flex flex-col overflow-hidden text-white select-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera estilo Captura 4 */}
        <div className="p-6 pb-4 flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06]">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative w-[56px] h-[56px] rounded-[14px] bg-[#1b1b1b] border border-white/[0.08] flex items-center justify-center shrink-0">
              {avatarPhoto && !heroImgFailed ? (
                <img
                  src={avatarPhoto}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full rounded-[14px] object-cover"
                />
              ) : avatarInitial ? (
                <span className="text-[22px] font-[700] text-white/90 uppercase">
                  {avatarInitial}
                </span>
              ) : (
                <User className="w-6 h-6 text-white/55" />
              )}
              <span
                className={`absolute -right-1 -bottom-1 w-3.5 h-3.5 rounded-full border-2 border-[#111111] ${anyConnected ? 'bg-[#4ade80]' : 'bg-white/30'
                  }`}
              />
            </div>

            <div className="min-w-0">
              {editingName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cleaned = draftName.trim();
                    setCustomName(cleaned);
                    try {
                      if (cleaned) localStorage.setItem(CUSTOM_NAME_KEY, cleaned);
                      else localStorage.removeItem(CUSTOM_NAME_KEY);
                      window.dispatchEvent(new CustomEvent(PROFILE_UPDATED_EVENT));
                    } catch {
                      /* noop */
                    }
                    setEditingName(false);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="Tu nombre"
                    autoFocus
                    className="h-[32px] px-2.5 rounded-[8px] bg-[#1c1c1c] border border-white/15 text-[14px] text-white outline-none"
                  />
                  <button
                    type="submit"
                    className="h-[32px] px-3 rounded-[8px] text-[12px] font-[600] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                      color: 'var(--liner-btn-primary-text, #10140d)',
                    }}
                  >
                    Guardar
                  </button>
                </form>
              ) : (
                <>
                  <h2 className="m-0 text-[24px] font-[700] tracking-tight text-white truncate leading-tight">
                    {displayName}
                  </h2>
                  <p className="m-0 mt-0.5 text-[12.5px] text-white/45 truncate">{handleSlug}</p>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDraftName(displayName);
                setEditingName((v) => !v);
              }}
              className="h-[34px] px-3 rounded-[9px] bg-white/[0.08] hover:bg-white/[0.14] text-[12.5px] font-[500] text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Editar perfil</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                openLinerSettingsModal();
              }}
              aria-label="Abrir Ajustes"
              className="w-[34px] h-[34px] rounded-[9px] bg-white/[0.08] hover:bg-white/[0.14] flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar perfil"
              className="w-[34px] h-[34px] rounded-[9px] hover:bg-white/[0.08] flex items-center justify-center text-white/55 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Contenido scrollable */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5">
          {/* Cuentas conectadas (YouTube + Spotify) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-[12px] bg-[#181818] p-3 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-[8px] bg-[#ff4d4d]/15 flex items-center justify-center shrink-0 overflow-hidden">
                  {isYtConnected && ytAvatar && !ytImgFailed ? (
                    <img
                      src={ytAvatar}
                      alt={ytRealName || ytStatus.user?.name || 'YouTube'}
                      referrerPolicy="no-referrer"
                      onError={() => setYtImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <YouTubeIcon className="w-4 h-4 text-[#ff4d4d]" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-[500] text-white flex items-center gap-1">
                    <span>YouTube</span>
                    {isYtConnected && <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80]" />}
                  </div>
                  <div className="text-[11.5px] text-white/45 truncate">
                    {isYtConnected ? ytRealName || ytStatus.user?.name || 'Conectado' : 'Sin conectar'}
                  </div>
                </div>
              </div>
              {isYtConnected ? (
                <button
                  type="button"
                  disabled={busyYt}
                  onClick={async () => {
                    setBusyYt(true);
                    try {
                      await youtubeAuthService.logout();
                    } finally {
                      setBusyYt(false);
                    }
                  }}
                  className="h-[28px] px-2.5 rounded-[7px] bg-white/[0.08] hover:bg-white/[0.15] text-[11.5px] text-white/80 inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Salir</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openAccountConnectModal();
                  }}
                  className="h-[28px] px-2.5 rounded-[7px] text-[11.5px] font-[600] cursor-pointer shrink-0"
                  style={{
                    backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                    color: 'var(--liner-btn-primary-text, #10140d)',
                  }}
                >
                  Conectar
                </button>
              )}
            </div>

            <div className="rounded-[12px] bg-[#181818] p-3 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-[8px] bg-[#1DB954]/15 flex items-center justify-center shrink-0 overflow-hidden">
                  {isSpotifyConnected && spotifyProfileImage ? (
                    <img
                      src={spotifyProfileImage}
                      alt={spRealName || 'Spotify'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <SpotifyIcon className="w-4 h-4 text-[#1DB954]" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-[500] text-white flex items-center gap-1">
                    <span>Spotify</span>
                    {isSpotifyConnected && <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80]" />}
                  </div>
                  <div className="text-[11.5px] text-white/45 truncate">
                    {isSpotifyConnected ? spRealName || 'Conectado' : 'Sin conectar'}
                  </div>
                </div>
              </div>
              {isSpotifyConnected ? (
                <button
                  type="button"
                  onClick={() => void disconnectSpotify()}
                  className="h-[28px] px-2.5 rounded-[7px] bg-white/[0.08] hover:bg-white/[0.15] text-[11.5px] text-white/80 inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Salir</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void connectSpotify();
                  }}
                  className="h-[28px] px-2.5 rounded-[7px] text-[11.5px] font-[600] cursor-pointer shrink-0"
                  style={{
                    backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                    color: 'var(--liner-btn-primary-text, #10140d)',
                  }}
                >
                  Conectar
                </button>
              )}
            </div>
          </div>

          {/* Módulos 2 columnas estilo Captura 4 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Izquierda: Top tracks (Mes) + Minutos */}
            <div className="rounded-[14px] bg-[#181818] p-4 flex flex-col gap-3">
              <div className="flex items-baseline justify-between">
                <div className="flex items-baseline gap-2">
                  <span className="text-[15px] font-[600] text-white">Top tracks</span>
                  <span className="text-[12px] text-white/40">Mes</span>
                </div>
                <span className="text-[13px] font-mono text-white/75">{totalMinutes} Min</span>
              </div>

              {topTracks.length === 0 ? (
                <div className="py-8 text-center text-[12.5px] text-white/40">
                  Reproduce música para generar tu ranking mensual.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {topTracks.map((t, idx) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handlePlayFromProfile(t)}
                      className="w-full flex items-center gap-2.5 p-1.5 rounded-[8px] hover:bg-white/[0.07] text-left cursor-pointer transition-colors"
                    >
                      <span className="w-4 text-[12px] font-mono text-white/40 text-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="w-9 h-9 rounded-[6px] overflow-hidden bg-[#101010] shrink-0 flex items-center justify-center">
                        {t.coverUrl ? (
                          <img src={t.coverUrl} alt={t.title} className="w-full h-full object-cover" />
                        ) : (
                          <Music className="w-3.5 h-3.5 text-white/30" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-[500] text-white truncate">{t.title}</div>
                        <div className="text-[11.5px] text-white/45 truncate">{t.artist}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Derecha: Top artists + Pinned playlists + Sonando ahora */}
            <div className="flex flex-col gap-4">
              {/* Top artists (Mes) con burbujas circulares estilo Captura 4 */}
              <div className="relative rounded-[14px] bg-[#181818] p-4 overflow-hidden min-h-[154px]">
                <div className="relative z-10 flex items-baseline gap-2 mb-3">
                  <span className="text-[15px] font-[600] text-white">Top artists</span>
                  <span className="text-[12px] text-white/40">Mes</span>
                </div>

                {topArtists.length === 0 ? (
                  <div className="py-4 text-[12.5px] text-white/40">Sin artistas suficientes aún.</div>
                ) : (
                  <>
                    {/* Burbujas circulares decorativas a la derecha */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute right-2 top-2 flex items-center -space-x-4 opacity-80"
                    >
                      {topArtists.slice(0, 3).map((a) => (
                        <div
                          key={a.name}
                          className="w-[64px] h-[64px] rounded-full overflow-hidden bg-[#101010] border-2 border-[#181818]"
                        >
                          {a.coverUrl && (
                            <img src={a.coverUrl} alt="" className="w-full h-full object-cover" />
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Chips numerados clickeables */}
                    <div className="relative z-10 flex flex-wrap gap-1.5 max-w-[78%]">
                      {topArtists.map((a, idx) => (
                        <button
                          key={a.name}
                          type="button"
                          onClick={() => {
                            onClose();
                            openLinerArtistPage(a.name, a.coverUrl);
                          }}
                          className="h-[30px] pl-1.5 pr-2.5 rounded-full bg-[#242424]/95 hover:bg-[#303030] border border-white/[0.08] inline-flex items-center gap-1.5 text-[12px] text-white cursor-pointer transition-colors"
                        >
                          <span className="text-[11px] font-mono text-white/45">{idx + 1}</span>
                          {a.coverUrl && (
                            <img
                              src={a.coverUrl}
                              alt={a.name}
                              className="w-5 h-5 rounded-full object-cover"
                            />
                          )}
                          <span className="truncate max-w-[110px]">{a.name}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {/* Pinned playlists estilo Captura 4 */}
              <div className="rounded-[14px] bg-[#181818] p-4 space-y-2.5">
                <div className="text-[14px] font-[600] text-white">Pinned playlists</div>
                {pinnedPlaylists.length === 0 ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-[8px] bg-white/[0.06] flex items-center justify-center shrink-0">
                        <ListMusic className="w-4 h-4 text-white/45" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-[500] text-white">Sin playlists fijadas</div>
                        <div className="text-[11px] text-white/45 truncate">
                          Fija hasta 4 playlists desde tu biblioteca
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        setSpotifyHubOpen(false);
                        setCollectionOpen(true);
                      }}
                      className="h-[30px] px-3 rounded-[8px] text-[12px] font-[600] cursor-pointer shrink-0"
                      style={{
                        backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                        color: 'var(--liner-btn-primary-text, #10140d)',
                      }}
                    >
                      Pin playlists
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {pinnedPlaylists.map((pl) => (
                      <div
                        key={pl.id}
                        className="rounded-[8px] bg-white/[0.05] px-2.5 py-2 text-[12.5px] text-white/85 truncate"
                      >
                        {pl.name}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Tarjeta Sonando ahora / No suena nada (Captura 4) */}
              <div className="rounded-[12px] bg-[#181818] px-3.5 py-2.5 flex items-center gap-2.5 text-[12.5px] text-white/60">
                <Headphones
                  className="w-4 h-4 shrink-0"
                  style={
                    isPlaying ? { color: 'var(--liner-accent-brand, #dcf4ca)' } : undefined
                  }
                />
                <span className="truncate">
                  {currentTrack
                    ? `${isPlaying ? 'Sonando: ' : 'En pausa: '}${currentTrack.title} — ${currentTrack.artist}`
                    : 'No suena nada'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default LinerProfileModal;
