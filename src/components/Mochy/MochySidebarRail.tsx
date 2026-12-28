import React, { useEffect, useState } from 'react';
import {
  Folder,
  Heart,
  Home,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  User,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore, type MochyTab } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import {
  resolveYouTubeAvatarUrl,
  youtubeAuthService,
  type YouTubeAuthStatus,
} from '../../services/youtubeAuthService';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';

const NAV_ITEMS: ReadonlyArray<{ id: MochyTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'search', label: 'Buscar', icon: Search },
  { id: 'library', label: 'Biblioteca', icon: Library },
  { id: 'local', label: 'Local', icon: Folder },
];

/**
 * MochySidebarRail — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/rail.rs`
 * - Ancho exacto: 60px compacto ↔ 216px expandido (`RAIL_W_COMPACT` / `RAIL_W_EXPANDED`)
 * - Panel `#101012`, radio `12px`, borde `rgba(255,255,255,0.06)`, padding `12px 8px 10px 8px`
 * - Cabecera (logo + toggle) · Navegación (Inicio, Buscar, Biblioteca, Local) ·
 *   Lista scrollable de playlists (Me gusta + Playlists + Nueva) · Footer (Ajustes + Perfil)
 */
export const MochySidebarRail: React.FC = React.memo(() => {
  const {
    tab,
    sidebarExpanded: expanded,
    settingsOpen,
    collectionRoute,
    setTab,
    toggleSidebar,
    setSettingsOpen,
    openCollection,
  } = useMochyStore(
    useShallow((s) => ({
      tab: s.tab,
      sidebarExpanded: s.sidebarExpanded,
      settingsOpen: s.settingsOpen,
      collectionRoute: s.collectionRoute,
      setTab: s.setTab,
      toggleSidebar: s.toggleSidebar,
      setSettingsOpen: s.setSettingsOpen,
      openCollection: s.openCollection,
    }))
  );

  const {
    playlists,
    activeMusicPlatform,
    isSpotifyConnected,
    switchMusicPlatform,
    createPlaylist,
    setProfileModalOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      playlists: s.playlists,
      activeMusicPlatform: s.activeMusicPlatform,
      isSpotifyConnected: s.isSpotifyConnected,
      switchMusicPlatform: s.switchMusicPlatform,
      createPlaylist: s.createPlaylist,
      setProfileModalOpen: s.setProfileModalOpen,
    }))
  );

  const { spotifyPlaylists, spotifyProfileName, spotifyProfileImage } = useSpotifyPlayer();
  const [ytStatus, setYtStatus] = useState<YouTubeAuthStatus>(() => youtubeAuthService.getCachedStatus());
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    void youtubeAuthService.getStatus().then(setYtStatus).catch(() => undefined);
    return youtubeAuthService.subscribe(() => setYtStatus(youtubeAuthService.getCachedStatus()));
  }, []);

  const isSpotifyMode = activeMusicPlatform === 'spotify' && isSpotifyConnected;
  const profileName = isSpotifyMode
    ? spotifyProfileName || 'Spotify'
    : ytStatus.connected && ytStatus.user?.name
      ? ytStatus.user.name
      : 'Perfil';
  const profileAvatar = isSpotifyMode
    ? spotifyProfileImage || ''
    : ytStatus.connected
      ? resolveYouTubeAvatarUrl(ytStatus.user?.picture)
      : '';

  useEffect(() => {
    setAvatarFailed(false);
  }, [profileAvatar]);

  const railPlaylists = isSpotifyMode
    ? spotifyPlaylists.map((p) => ({
        id: p.id,
        name: p.name,
        art: p.coverUrl || '',
        kind: 'spotify-playlist' as const,
        uri: p.uri,
      }))
    : playlists.map((p) => ({
        id: p.id,
        name: p.name,
        art: p.tracks[0]?.coverUrl || '',
        kind: 'local-playlist' as const,
        uri: undefined,
      }));

  const handleQuickNewPlaylist = () => {
    const name = `Lista ${playlists.length + 1}`;
    createPlaylist(name);
    setTab('library');
  };

  return (
    <aside
      aria-label="Navegación principal Mochy"
      style={{ width: expanded ? 216 : 60 }}
      className="lg-panel shrink-0 h-full rounded-[12px] pt-[12px] pb-[10px] px-[8px] flex flex-col overflow-hidden transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] select-none"
    >
      {/* 1. Cabecera: Logo + Botón colapsar (exacto rail.rs) */}
      <div
        className={`w-full shrink-0 flex ${
          expanded ? 'flex-row items-center justify-between' : 'flex-col items-center gap-[6px]'
        }`}
      >
        <div
          className={`h-[32px] flex items-center justify-center gap-[9px] ${
            expanded ? 'px-[4px]' : 'px-0'
          }`}
        >
          <img
            src="/brand-logo.png"
            alt="Auralis"
            width={26}
            height={26}
            decoding="async"
            draggable={false}
            className="w-[26px] h-[26px] rounded-[7px] object-cover shrink-0"
          />
          {expanded && (
            <span className="text-[15px] font-bold tracking-[-0.015em] text-white truncate leading-none">
              Auralis
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={expanded ? 'Contraer barra lateral' : 'Expandir barra lateral'}
          title={expanded ? 'Contraer barra lateral' : 'Expandir barra lateral'}
          className="w-[32px] h-[32px] rounded-[8px] shrink-0 flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.94] transition-[transform,background-color,color] duration-150 cursor-pointer"
        >
          {expanded ? (
            <PanelLeftClose className="w-[16px] h-[16px]" />
          ) : (
            <PanelLeftOpen className="w-[16px] h-[16px]" />
          )}
        </button>
      </div>

      <div className="w-full h-px bg-[var(--lg-border)] my-[10px] shrink-0" />

      {/* 2. Navegación principal (Inicio, Buscar, Biblioteca, Local) */}
      <nav className="w-full flex flex-col gap-[4px] shrink-0" aria-label="Secciones">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const selected = tab === id && !collectionRoute;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-current={selected ? 'page' : undefined}
              title={!expanded ? label : undefined}
              className={`w-full h-[36px] rounded-[10px] flex items-center gap-[10px] shrink-0 active:scale-[0.96] transition-[transform,background-color,color] duration-150 cursor-pointer ${
                expanded ? 'px-[10px] justify-start' : 'px-0 justify-center'
              } ${
                selected
                  ? 'lg-pill-active text-white'
                  : 'text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)]'
              }`}
            >
              <span className="w-[20px] h-[20px] flex items-center justify-center shrink-0">
                <Icon className="w-[17px] h-[17px]" />
              </span>
              {expanded && (
                <span className="text-[13px] font-bold truncate leading-none">{label}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="w-full h-px bg-[var(--lg-border)] my-[10px] shrink-0" />

      {/* 3. Lista scrollable de Playlists (Me gusta + Playlists + Nueva) */}
      <div className="flex-1 min-h-0 w-full overflow-y-auto no-scrollbar flex flex-col gap-[4px] py-[2px]">
        {/* Me gusta */}
        <button
          type="button"
          onClick={() =>
            openCollection({ kind: 'liked', id: 'liked', title: 'Me gusta' })
          }
          title={!expanded ? 'Me gusta' : undefined}
          className={`w-full h-[42px] rounded-[10px] flex items-center gap-[10px] shrink-0 active:scale-[0.97] transition-[transform,background-color,color] duration-150 cursor-pointer ${
            expanded ? 'px-[5px] justify-start' : 'px-0 justify-center'
          } ${
            collectionRoute?.kind === 'liked'
              ? 'lg-pill-active text-white'
              : 'text-white/75 hover:text-white hover:bg-[var(--lg-surface-hover)]'
          }`}
        >
          <span className="w-[34px] h-[34px] rounded-[8px] shrink-0 bg-gradient-to-br from-rose-500/80 to-fuchsia-600/75 flex items-center justify-center">
            <Heart className="w-[15px] h-[15px] text-white fill-white" />
          </span>
          {expanded && (
            <span className="text-[13px] font-semibold truncate leading-tight">Me gusta</span>
          )}
        </button>

        {/* Playlists del entorno activo */}
        {railPlaylists.map((pl) => {
          const isOpen = collectionRoute?.id === pl.id;
          return (
            <button
              key={pl.id}
              type="button"
              onClick={() =>
                openCollection({
                  kind: pl.kind,
                  id: pl.id,
                  title: pl.name,
                  coverUrl: pl.art,
                  uri: pl.uri,
                })
              }
              title={!expanded ? pl.name : undefined}
              className={`w-full h-[42px] rounded-[10px] flex items-center gap-[10px] shrink-0 active:scale-[0.97] transition-[transform,background-color,color] duration-150 cursor-pointer ${
                expanded ? 'px-[5px] justify-start' : 'px-0 justify-center'
              } ${
                isOpen
                  ? 'lg-pill-active text-white'
                  : 'text-white/72 hover:text-white hover:bg-[var(--lg-surface-hover)]'
              }`}
            >
              <span className="lg-surface w-[34px] h-[34px] rounded-[8px] shrink-0 overflow-hidden flex items-center justify-center text-[12px] font-bold text-white/60">
                {pl.art ? (
                  <img
                    src={optimizeThumbnailUrl(pl.art, 80)}
                    alt={pl.name}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  pl.name.slice(0, 1).toUpperCase()
                )}
              </span>
              {expanded && (
                <span className="text-[13px] font-semibold truncate leading-tight text-left">
                  {pl.name}
                </span>
              )}
            </button>
          );
        })}

        {/* Botón + Nueva playlist */}
        <button
          type="button"
          onClick={handleQuickNewPlaylist}
          title={!expanded ? 'Nueva playlist' : undefined}
          className={`w-full h-[42px] rounded-[10px] flex items-center gap-[10px] shrink-0 text-white/60 hover:text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.97] transition-[transform,background-color,color] duration-150 cursor-pointer ${
            expanded ? 'px-[5px] justify-start' : 'px-0 justify-center'
          }`}
        >
          <span className="lg-surface w-[34px] h-[34px] rounded-[8px] shrink-0 flex items-center justify-center">
            <Plus className="w-[15px] h-[15px]" />
          </span>
          {expanded && (
            <span className="text-[13px] font-semibold truncate leading-tight">Nueva playlist</span>
          )}
        </button>
      </div>

      <div className="w-full h-px bg-[var(--lg-border)] my-[10px] shrink-0" />

      {/* 4. Footer: Selector de fuente (Spotify / YouTube), Ajustes y Perfil (exacto rail.rs) */}
      <div className="w-full flex flex-col gap-[4px] shrink-0">
        {expanded ? (
          <div className="lg-surface grid grid-cols-2 gap-[4px] p-[3px] rounded-[10px] mb-[2px]">
            <button
              type="button"
              onClick={() => switchMusicPlatform('youtube')}
              className={`h-[26px] rounded-[7px] text-[11px] font-semibold transition-colors cursor-pointer ${
                activeMusicPlatform === 'youtube'
                  ? 'lg-pill-active text-white'
                  : 'text-white/55 hover:text-white'
              }`}
            >
              YouTube
            </button>
            <button
              type="button"
              onClick={() => switchMusicPlatform('spotify')}
              className={`h-[26px] rounded-[7px] text-[11px] font-semibold transition-colors cursor-pointer ${
                activeMusicPlatform === 'spotify'
                  ? 'lg-pill-active text-white'
                  : 'text-white/55 hover:text-white'
              }`}
            >
              Spotify
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() =>
              switchMusicPlatform(activeMusicPlatform === 'spotify' ? 'youtube' : 'spotify')
            }
            title={`Entorno activo: ${activeMusicPlatform === 'spotify' ? 'Spotify' : 'YouTube'} (clic para cambiar)`}
            className="lg-surface w-full h-[32px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] flex items-center justify-center text-[10px] font-mono font-bold text-white/85 cursor-pointer mb-[2px] transition-colors"
          >
            {activeMusicPlatform === 'spotify' ? 'SP' : 'YT'}
          </button>
        )}

        <button
          type="button"
          onClick={() => setSettingsOpen(!settingsOpen)}
          title={!expanded ? 'Ajustes' : undefined}
          className={`w-full h-[36px] rounded-[10px] flex items-center gap-[10px] shrink-0 active:scale-[0.95] transition-[transform,background-color,color] duration-150 cursor-pointer ${
            expanded ? 'px-[10px] justify-start' : 'px-0 justify-center'
          } ${
            settingsOpen
              ? 'lg-pill-active text-white'
              : 'text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)]'
          }`}
        >
          <span className="w-[20px] h-[20px] flex items-center justify-center shrink-0">
            <Settings className="w-[16px] h-[16px]" />
          </span>
          {expanded && <span className="text-[13px] font-semibold truncate">Ajustes</span>}
        </button>

        <button
          type="button"
          onClick={() => setProfileModalOpen(true)}
          title={!expanded ? profileName : undefined}
          className={`w-full h-[36px] rounded-[10px] flex items-center gap-[10px] shrink-0 text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.95] transition-[transform,background-color,color] duration-150 cursor-pointer ${
            expanded ? 'px-[9px] justify-start' : 'px-0 justify-center'
          }`}
        >
          <span className="lg-surface w-[26px] h-[26px] rounded-full shrink-0 overflow-hidden flex items-center justify-center">
            {profileAvatar && !avatarFailed ? (
              <img
                src={profileAvatar}
                alt={profileName}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <User className="w-[13px] h-[13px] text-white" />
            )}
          </span>
          {expanded && (
            <span className="text-[13px] font-semibold truncate leading-none text-left">
              {profileName}
            </span>
          )}
        </button>
      </div>
    </aside>
  );
});

MochySidebarRail.displayName = 'MochySidebarRail';
export default MochySidebarRail;
