import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  Clock,
  Disc3,
  Droplet,
  FolderOpen,
  Heart,
  Home,
  ListMusic,
  Search,
  Settings,
  UserRound,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { glassAppearanceService } from '../../services/glassAppearanceService';
import { linerAccentService } from '../../services/linerAccentService';
import { pinnedPlaylistService } from '../../services/pinnedAndSearchHistoryService';
import {
  resolveYouTubeAvatarUrl,
  youtubeAuthService,
  type YouTubePlaylistSummary,
} from '../../services/youtubeAuthService';
import {
  getProfileAvatarInitial,
  PROFILE_UPDATED_EVENT,
  readStoredCustomDisplayName,
  resolveProfileDisplayName,
} from '../../utils/profileAvatar';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { openLinerSettingsModal, openLinerProfileModal } from '../../services/linerNavigationEvents';
import { openLinerCollection } from '../Liner/LinerCollectionView';

interface NavBtnProps {
  active?: boolean;
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}

const LinerNavButton: React.FC<NavBtnProps> = ({ active, label, onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    title={label}
    aria-label={label}
    aria-pressed={active}
    className={`group relative inline-flex h-[36px] w-[44px] items-center justify-center rounded-[9px] border-0 p-0 cursor-pointer active:scale-[0.96] transition-[background-color,transform] duration-150 ${active ? 'bg-white/[0.10]' : 'bg-transparent hover:bg-white/[0.06]'
      }`}
  >
    <span
      className={`relative z-10 text-white transition-opacity duration-150 ease-out flex items-center justify-center ${active ? 'opacity-100' : 'opacity-65 group-hover:opacity-95'
        }`}
    >
      {children}
    </span>
  </button>
);

/**
 * LinerSidebarRail — Port 1:1 limpio de `tryliner/desktop/src/widgets/sidebar/ui/Sidebar.tsx`.
 * Cero botones duplicados: solo Emblema, Inicio, Explorar, Buscar, Ajustes, tira de portadas 40×40px y Avatar con estado de sesión.
 */
export const LinerSidebarRail: React.FC = React.memo(() => {
  const uiStyle = useSyncExternalStore(
    (cb) => glassAppearanceService.subscribe(cb),
    () => glassAppearanceService.get().uiStyle,
    () => glassAppearanceService.get().uiStyle
  );

  const pinnedIds = useSyncExternalStore(
    (cb) => pinnedPlaylistService.subscribe(cb),
    () => pinnedPlaylistService.getPinnedIds(),
    () => pinnedPlaylistService.getPinnedIds()
  );

  const linerPrefs = useSyncExternalStore(
    (cb) => linerAccentService.subscribe(cb),
    () => linerAccentService.get(),
    () => linerAccentService.get()
  );

  const ytStatus = useSyncExternalStore(
    (cb) => youtubeAuthService.subscribe(cb),
    () => youtubeAuthService.getCachedStatus(),
    () => youtubeAuthService.getCachedStatus()
  );
  const { spotifyProfileName, spotifyProfileImage } = useSpotifyPlayer({ subscribeCatalog: true });

  const ytPlaylists = useSyncExternalStore(
    (cb) => youtubeAuthService.subscribePlaylists(cb),
    () => youtubeAuthService.getCachedPlaylists(),
    () => youtubeAuthService.getCachedPlaylists()
  );
  const [customDisplayName, setCustomDisplayName] = useState<string>(() =>
    readStoredCustomDisplayName()
  );

  useEffect(() => {
    void youtubeAuthService.hydrateCachedPlaylists();
    if (usePlayerStore.getState().activeMusicPlatform === 'youtube') {
      void youtubeAuthService.getStatus(false);
    }
    const onRefresh = () => {
      if (usePlayerStore.getState().activeMusicPlatform !== 'youtube') return;
      void youtubeAuthService.getStatus(true);
      if (youtubeAuthService.getCachedStatus()?.connected) {
        void youtubeAuthService.getPlaylists(true);
      }
    };
    const onProfileUpdated = () => setCustomDisplayName(readStoredCustomDisplayName());
    window.addEventListener('focus', onRefresh);
    window.addEventListener('aura:oauth-completed', onRefresh);
    window.addEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
    window.addEventListener('storage', onProfileUpdated);
    return () => {
      window.removeEventListener('focus', onRefresh);
      window.removeEventListener('aura:oauth-completed', onRefresh);
      window.removeEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
      window.removeEventListener('storage', onProfileUpdated);
    };
  }, []);

  useEffect(() => {
    if (!ytStatus?.connected) return;
    void youtubeAuthService.getPlaylists(false);
  }, [ytStatus?.connected]);

  const {
    isMiniPlayerOpen,
    setMiniPlayerOpen,
    favorites,
    playlists,
    isSpotifyConnected,
    activeMusicPlatform,
    switchMusicPlatform,
    userProfile,
  } = usePlayerStore(
    useShallow((s) => ({
      isMiniPlayerOpen: s.isMiniPlayerOpen,
      setMiniPlayerOpen: s.setMiniPlayerOpen,
      favorites: s.favorites,
      playlists: s.playlists,
      isSpotifyConnected: s.isSpotifyConnected,
      activeMusicPlatform: s.activeMusicPlatform,
      switchMusicPlatform: s.switchMusicPlatform,
      userProfile: s.userProfile,
    }))
  );

  const {
    isSpotifyHubOpen,
    setSpotifyHubOpen,
    isCollectionOpen,
    setCollectionOpen,
  } = useAestheticStore(
    useShallow((s) => ({
      isSpotifyHubOpen: s.isSpotifyHubOpen,
      setSpotifyHubOpen: s.setSpotifyHubOpen,
      isCollectionOpen: s.isCollectionOpen,
      setCollectionOpen: s.setCollectionOpen,
    }))
  );

  const railPlaylists = useMemo(() => {
    const entries: Array<{
      key: string;
      pinId: string;
      title: string;
      coverUrl?: string;
      count: number;
      ytPlaylist?: YouTubePlaylistSummary;
      localPlaylistId?: string;
    }> = [];

    for (const pl of ytPlaylists) {
      entries.push({
        key: `yt:${pl.id}`,
        pinId: `yt:${pl.id}`,
        title: pl.title,
        coverUrl: pl.coverUrl || undefined,
        count: pl.total,
        ytPlaylist: pl,
      });
    }

    for (const pl of playlists) {
      entries.push({
        key: `local:${pl.id}`,
        pinId: pl.id,
        title: pl.name,
        coverUrl: pl.tracks.find((t) => t.coverUrl)?.coverUrl,
        count: pl.tracks.length,
        localPlaylistId: pl.id,
      });
    }

    entries.sort((a, b) => {
      const aPin = pinnedIds.indexOf(a.pinId);
      const bPin = pinnedIds.indexOf(b.pinId);
      if (aPin !== -1 && bPin !== -1) return aPin - bPin;
      if (aPin !== -1) return -1;
      if (bPin !== -1) return 1;
      return 0;
    });

    return linerPrefs.pinnedOnlyPlaylists
      ? entries.filter((e) => pinnedIds.includes(e.pinId))
      : entries;
  }, [ytPlaylists, playlists, pinnedIds, linerPrefs.pinnedOnlyPlaylists]);

  if (uiStyle !== 'liner') return null;

  const anyConnected = Boolean(ytStatus?.connected || isSpotifyConnected);
  const ytAvatar = resolveYouTubeAvatarUrl(ytStatus?.user?.picture);
  const avatarPhoto =
    activeMusicPlatform === 'spotify'
      ? spotifyProfileImage || ytAvatar || ''
      : ytAvatar || spotifyProfileImage || '';
  const profileNameInput = {
    customName: customDisplayName,
    displayName: !userProfile?.isGuest ? userProfile?.username : null,
    accountName:
      activeMusicPlatform === 'spotify'
        ? spotifyProfileName || ytStatus?.user?.name || ''
        : ytStatus?.user?.name || spotifyProfileName || '',
    fallbackEmail: userProfile?.email || null,
  };
  const profileLabel = resolveProfileDisplayName(profileNameInput);
  const avatarInitial = getProfileAvatarInitial(profileNameInput);
  const sessionSummary = [
    ytStatus?.connected ? `YouTube: ${ytStatus?.user?.name || 'Conectado'}` : 'YouTube: Sin sesión',
    isSpotifyConnected ? `Spotify: ${spotifyProfileName || 'Conectado'}` : 'Spotify: Sin sesión',
  ].join(' · ');

  return (
    <aside
      aria-label="Barra lateral estilo Liner"
      className="liner-sidebar-rail flex fixed left-[6px] top-[6px] bottom-[6px] w-[56px] z-[66] flex-col items-center gap-[6px] pointer-events-auto select-none bg-transparent"
    >
      <div className="w-full min-h-0 flex-1 flex flex-col">
        <nav className="shrink-0 flex flex-col items-center gap-[8px] pt-[11px] pb-[12px]">
          {/* Emblema superior en color de acento Liner -> Inicio (HomePage Feed) */}
          <button
            type="button"
            onClick={() => {
              setCollectionOpen(false);
              setMiniPlayerOpen(false);
              setSpotifyHubOpen(true);
            }}
            aria-label="Inicio"
            title="Inicio — Mi Onda, Artistas y Playlists"
            className="mb-[8px] flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
          >
            <img
              src="/brand-logo.png"
              alt="Auralis"
              width={30}
              height={30}
              decoding="async"
              draggable={false}
              className="w-[30px] h-[30px] rounded-[8px] object-cover select-none"
            />
          </button>

          <LinerNavButton
            active={isSpotifyHubOpen && !isCollectionOpen && !isMiniPlayerOpen}
            label="Inicio (Mi Onda, Artistas, Playlists)"
            onClick={() => {
              setCollectionOpen(false);
              setMiniPlayerOpen(false);
              setSpotifyHubOpen(true);
            }}
          >
            <Home className="w-[21px] h-[21px]" strokeWidth={1.9} />
          </LinerNavButton>

          <LinerNavButton
            active={isMiniPlayerOpen}
            label="Buscar canciones"
            onClick={() => setMiniPlayerOpen(!isMiniPlayerOpen)}
          >
            <Search className="w-[21px] h-[21px]" strokeWidth={1.9} />
          </LinerNavButton>

          <LinerNavButton
            active={!isSpotifyHubOpen && !isCollectionOpen && !isMiniPlayerOpen}
            label="Reproduciendo ahora (Portada y Letras)"
            onClick={() => {
              setSpotifyHubOpen(false);
              setCollectionOpen(false);
              setMiniPlayerOpen(false);
            }}
          >
            <Disc3 className="w-[21px] h-[21px]" strokeWidth={1.9} />
          </LinerNavButton>

          <LinerNavButton label="Ajustes" onClick={() => openLinerSettingsModal()}>
            <Settings className="w-[20px] h-[20px]" strokeWidth={1.9} />
          </LinerNavButton>

          <LinerNavButton
            label="Cambiar a Liquid Glass"
            onClick={() => glassAppearanceService.update({ uiStyle: 'liquid_glass' })}
          >
            <Droplet className="w-[20px] h-[20px]" strokeWidth={1.9} />
          </LinerNavButton>
        </nav>

        {/* Tira scrollable de portadas 40×40px (Favoritos + Playlists) */}
        <div
          className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center gap-[6px] py-[4px]"
          style={{
            maskImage:
              'linear-gradient(to bottom, transparent, black 10px, black calc(100% - 10px), transparent)',
            WebkitMaskImage:
              'linear-gradient(to bottom, transparent, black 10px, black calc(100% - 10px), transparent)',
          }}
        >
          {/* Favoritos (degradado azul/violeta suave estilo Captura 1) */}
          <button
            type="button"
            onClick={() => openLinerCollection({ tab: 'favorites' })}
            title={`Favoritos (${favorites.length})`}
            aria-label="Abrir Favoritos"
            className="liner-tile-favorites group relative w-[40px] h-[40px] shrink-0 rounded-[9px] overflow-hidden flex items-center justify-center cursor-pointer transition-transform duration-150 active:scale-[0.95] bg-gradient-to-br from-[#2d3b66] via-[#212442] to-[#131526] hover:brightness-115"
            style={
              isCollectionOpen
                ? { boxShadow: '0 0 0 2px var(--liner-accent-brand-text, #dcf4ca)' }
                : undefined
            }
          >
            <Heart className="w-[18px] h-[18px] text-[#9bb8ff] fill-[#9bb8ff]" />
          </button>

          {/* Recientes (degradado ámbar/cobre suave estilo Captura 1) */}
          {linerPrefs.showRecentShortcut && (
            <button
              type="button"
              onClick={() => openLinerCollection({ tab: 'recent' })}
              title="Escuchado recientemente"
              aria-label="Escuchado recientemente"
              className="liner-tile-recent group relative w-[40px] h-[40px] shrink-0 rounded-[9px] overflow-hidden flex items-center justify-center cursor-pointer transition-transform duration-150 active:scale-[0.95] bg-gradient-to-br from-[#5c361d] via-[#3d2212] to-[#1f120a] hover:brightness-115"
            >
              <Clock className="w-[18px] h-[18px] text-[#ffb07a]" />
            </button>
          )}

          {/* Biblioteca / Playlists (degradado esmeralda/cian suave estilo Captura 1) */}
          {linerPrefs.showLocalShortcut && (
            <button
              type="button"
              onClick={() => openLinerCollection({ tab: 'playlists' })}
              title="Biblioteca y Playlists"
              aria-label="Biblioteca y Playlists"
              className="liner-tile-library group relative w-[40px] h-[40px] shrink-0 rounded-[9px] overflow-hidden flex items-center justify-center cursor-pointer transition-transform duration-150 active:scale-[0.95] bg-gradient-to-br from-[#1d4d4f] via-[#153338] to-[#0d1f24] hover:brightness-115"
            >
              <FolderOpen className="w-[18px] h-[18px] text-[#7ae0db]" />
            </button>
          )}

          {railPlaylists.slice(0, 12).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                if (item.ytPlaylist) {
                  openLinerCollection({ tab: 'playlists', ytPlaylist: item.ytPlaylist });
                } else if (item.localPlaylistId) {
                  openLinerCollection({ tab: 'playlists', localPlaylistId: item.localPlaylistId });
                }
              }}
              title={item.count > 0 ? `${item.title} (${item.count} pistas)` : item.title}
              aria-label={`Playlist ${item.title}`}
              className="group relative w-[40px] h-[40px] shrink-0 rounded-[8px] overflow-hidden bg-[#141414] flex items-center justify-center cursor-pointer transition-transform duration-150 active:scale-[0.95]"
            >
              {item.coverUrl ? (
                <img
                  src={item.coverUrl}
                  alt={item.title}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-all duration-200 group-hover:brightness-115"
                />
              ) : (
                <ListMusic className="w-[18px] h-[18px] text-white/35" />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Selector compacto YouTube / Spotify + Avatar cuadrado redondeado 40×40px */}
      <div className="mt-auto shrink-0 flex flex-col items-center gap-[6px] pb-[6px]">
        <div className="flex flex-col items-center gap-[4px] py-[4px] px-[4px] rounded-[11px] bg-white/[0.04] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => switchMusicPlatform('youtube')}
            title={
              ytStatus?.connected
                ? `YouTube conectado (${ytStatus.user?.name || 'Cuenta vinculada'})`
                : 'Cambiar a YouTube Music'
            }
            aria-label="Entorno YouTube Music"
            aria-pressed={activeMusicPlatform === 'youtube'}
            className={`relative w-[34px] h-[30px] rounded-[7px] flex items-center justify-center cursor-pointer transition-colors ${activeMusicPlatform === 'youtube'
              ? 'bg-white/[0.14] text-[#ff4d4d]'
              : 'text-white/45 hover:text-[#ff4d4d] hover:bg-white/[0.06]'
              }`}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="w-[15px] h-[15px]" aria-hidden="true">
              <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
            </svg>
            {ytStatus?.connected && (
              <span className="absolute right-[3px] bottom-[3px] w-[5px] h-[5px] rounded-full bg-[#4ade80]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => switchMusicPlatform('spotify')}
            title={isSpotifyConnected ? 'Spotify conectado' : 'Cambiar a Spotify'}
            aria-label="Entorno Spotify"
            aria-pressed={activeMusicPlatform === 'spotify'}
            className={`relative w-[34px] h-[30px] rounded-[7px] flex items-center justify-center cursor-pointer transition-colors ${activeMusicPlatform === 'spotify'
              ? 'bg-white/[0.14] text-[#1DB954]'
              : 'text-white/45 hover:text-[#1DB954] hover:bg-white/[0.06]'
              }`}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="w-[14px] h-[14px]" aria-hidden="true">
              <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.72 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
            </svg>
            {isSpotifyConnected && (
              <span className="absolute right-[3px] bottom-[3px] w-[5px] h-[5px] rounded-full bg-[#4ade80]" />
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => openLinerProfileModal()}
          title={sessionSummary}
          aria-label="Ver perfil y cuentas conectadas"
          className="relative w-[40px] h-[40px] rounded-[10px] bg-[#141414] hover:bg-[#1c1c1c] border border-white/[0.08] flex items-center justify-center text-white/85 hover:text-white cursor-pointer active:scale-[0.95] transition-all overflow-visible"
        >
          {avatarPhoto ? (
            <img
              src={avatarPhoto}
              alt={profileLabel || 'Cuenta'}
              className="w-full h-full rounded-[10px] object-cover"
              referrerPolicy="no-referrer"
            />
          ) : avatarInitial ? (
            <span className="text-[14px] font-[600] uppercase">
              {avatarInitial}
            </span>
          ) : (
            <UserRound className="w-[18px] h-[18px]" />
          )}
          <span
            className={`absolute -right-[1px] -bottom-[1px] w-[11px] h-[11px] rounded-full border-2 border-[var(--liner-bg-surface,#000000)] ${anyConnected ? 'bg-[#4ade80]' : 'bg-white/30'
              }`}
            aria-hidden="true"
          />
        </button>
      </div>
    </aside>
  );
});

LinerSidebarRail.displayName = 'LinerSidebarRail';
export default LinerSidebarRail;
