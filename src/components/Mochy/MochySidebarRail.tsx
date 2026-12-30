import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Download,
  Folder,
  Heart,
  Home,
  Layers,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Sparkles,
  User,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore, type MochyTab } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { glassAppearanceService } from '../../services/glassAppearanceService';
import {
  resolveYouTubeAvatarUrl,
  youtubeAuthService,
  type YouTubeAuthStatus,
  type YouTubePlaylistSummary,
} from '../../services/youtubeAuthService';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';

const NAV_ITEMS: ReadonlyArray<{ id: MochyTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'search', label: 'Buscar', icon: Search },
  { id: 'library', label: 'Biblioteca', icon: Library },
  { id: 'downloads', label: 'Descargas', icon: Download },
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
    animationsEnabled,
    setTab,
    toggleSidebar,
    setSettingsOpen,
    setPlaylistFormOpen,
    openCollection,
  } = useMochyStore(
    useShallow((s) => ({
      tab: s.tab,
      sidebarExpanded: s.sidebarExpanded,
      settingsOpen: s.settingsOpen,
      collectionRoute: s.collectionRoute,
      animationsEnabled: s.animationsEnabled,
      setTab: s.setTab,
      toggleSidebar: s.toggleSidebar,
      setSettingsOpen: s.setSettingsOpen,
      setPlaylistFormOpen: s.setPlaylistFormOpen,
      openCollection: s.openCollection,
    }))
  );

  const {
    playlists,
    activeMusicPlatform,
    isSpotifyConnected,
    switchMusicPlatform,
    setProfileModalOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      playlists: s.playlists,
      activeMusicPlatform: s.activeMusicPlatform,
      isSpotifyConnected: s.isSpotifyConnected,
      switchMusicPlatform: s.switchMusicPlatform,
      setProfileModalOpen: s.setProfileModalOpen,
    }))
  );

  const { spotifyPlaylists, spotifyProfileName, spotifyProfileImage } = useSpotifyPlayer();
  const [ytStatus, setYtStatus] = useState<YouTubeAuthStatus>(() => youtubeAuthService.getCachedStatus());
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylistSummary[]>(() =>
    youtubeAuthService.getCachedPlaylists()
  );
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    void youtubeAuthService.hydrateCachedPlaylists();
    void youtubeAuthService.getStatus().then(setYtStatus).catch(() => undefined);
    const unsub = youtubeAuthService.subscribe(() => setYtStatus(youtubeAuthService.getCachedStatus()));
    const unsubPl = youtubeAuthService.subscribePlaylists((list) => setYtPlaylists(list));
    const onOauth = () => {
      void youtubeAuthService.getStatus(true).then(setYtStatus).catch(() => undefined);
      void youtubeAuthService.getPlaylists(true).catch(() => undefined);
    };
    window.addEventListener('aura:oauth-completed', onOauth);
    return () => {
      unsub();
      unsubPl();
      window.removeEventListener('aura:oauth-completed', onOauth);
    };
  }, []);

  const isSpotifyMode = activeMusicPlatform === 'spotify' && isSpotifyConnected;

  useEffect(() => {
    if (isSpotifyMode || !ytStatus.connected) return;
    void youtubeAuthService.getPlaylists(false).catch(() => undefined);
  }, [isSpotifyMode, ytStatus.connected]);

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
    : [
        ...ytPlaylists.map((p) => ({
          id: p.id,
          name: p.title,
          art: p.coverUrl || '',
          kind: 'youtube-playlist' as const,
          uri: undefined,
        })),
        ...playlists.map((p) => ({
          id: p.id,
          name: p.name,
          art: p.tracks[0]?.coverUrl || '',
          kind: 'local-playlist' as const,
          uri: undefined,
        })),
      ];

  const handleQuickNewPlaylist = () => {
    setPlaylistFormOpen(true);
  };

  const labelTransitionClass = animationsEnabled
    ? expanded
      ? 'opacity-100 translate-x-0 transition-[opacity,transform] duration-[190ms] delay-[60ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
      : 'opacity-0 -translate-x-[6px] pointer-events-none transition-[opacity,transform] duration-[110ms] ease-out'
    : expanded
      ? 'opacity-100'
      : 'opacity-0 pointer-events-none';

  const pillSpring = animationsEnabled
    ? { type: 'spring' as const, stiffness: 430, damping: 34, mass: 0.7 }
    : { duration: 0 };

  return (
    <aside
      aria-label="Navegación principal Mochy"
      style={{ width: expanded ? 'clamp(188px, 15.5vw, 224px)' : '60px' }}
      className={`lg-panel shrink-0 h-full rounded-[12px] pt-[12px] pb-[10px] px-[8px] flex flex-col overflow-hidden select-none ${
        animationsEnabled
          ? 'transition-[width] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
          : ''
      }`}
    >
      {/* 1. Cabecera: Logo + Botón colapsar (exacto rail.rs con anclaje sin saltos) */}
      <div
        className={`w-full shrink-0 flex ${
          expanded
            ? 'flex-row items-center justify-between'
            : 'flex-col items-center gap-[6px]'
        }`}
      >
        <div className="h-[32px] min-w-0 flex items-center gap-[9px] pl-[9px]">
          <img
            src="/brand-logo.png"
            alt="Auralis"
            width={26}
            height={26}
            decoding="async"
            draggable={false}
            className="w-[26px] h-[26px] rounded-[7px] object-cover shrink-0 transition-transform duration-200 hover:scale-[1.06]"
          />
          <span
            aria-hidden={!expanded}
            className={`text-[15px] font-bold tracking-[-0.015em] text-white whitespace-nowrap leading-none ${labelTransitionClass}`}
          >
            Auralis
          </span>
        </div>

        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={expanded ? 'Contraer barra lateral' : 'Expandir barra lateral'}
          title={expanded ? 'Contraer barra lateral' : 'Expandir barra lateral'}
          className="w-[32px] h-[32px] rounded-[8px] shrink-0 flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.92] transition-[transform,background-color,color] duration-150 cursor-pointer"
        >
          {expanded ? (
            <PanelLeftClose className="w-[16px] h-[16px]" />
          ) : (
            <PanelLeftOpen className="w-[16px] h-[16px]" />
          )}
        </button>
      </div>

      <div className="w-full h-px bg-[var(--lg-border)] my-[10px] shrink-0" />

      {/* 2. Navegación principal (Inicio, Buscar, Biblioteca, Local) con indicador activo deslizante */}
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
              className={`relative w-full h-[36px] rounded-[10px] flex items-center shrink-0 overflow-hidden active:scale-[0.94] transition-[transform,background-color,color] duration-150 cursor-pointer ${
                selected
                  ? 'text-white'
                  : 'text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)]'
              }`}
            >
              {selected && (
                <motion.span
                  layoutId="mochy-rail-active-pill"
                  transition={pillSpring}
                  aria-hidden="true"
                  className="lg-pill-active absolute inset-0 rounded-[10px] pointer-events-none"
                />
              )}
              <span className="relative z-10 w-[44px] h-[36px] flex items-center justify-center shrink-0">
                <Icon className="w-[17px] h-[17px]" />
              </span>
              <span
                aria-hidden={!expanded}
                className={`relative z-10 text-[13px] font-bold whitespace-nowrap pr-[10px] leading-none ${labelTransitionClass}`}
              >
                {label}
              </span>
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
          className={`relative w-full h-[42px] rounded-[10px] flex items-center shrink-0 overflow-hidden active:scale-[0.95] transition-[transform,background-color,color] duration-150 cursor-pointer ${
            collectionRoute?.kind === 'liked'
              ? 'text-white'
              : 'text-white/75 hover:text-white hover:bg-[var(--lg-surface-hover)]'
          }`}
        >
          {collectionRoute?.kind === 'liked' && (
            <motion.span
              layoutId="mochy-rail-collection-pill"
              transition={pillSpring}
              aria-hidden="true"
              className="lg-pill-active absolute inset-0 rounded-[10px] pointer-events-none"
            />
          )}
          <span className="relative z-10 w-[44px] h-[42px] flex items-center justify-center shrink-0">
            <span className="w-[34px] h-[34px] rounded-[8px] bg-gradient-to-br from-rose-500/80 to-fuchsia-600/75 flex items-center justify-center">
              <Heart className="w-[15px] h-[15px] text-white fill-white" />
            </span>
          </span>
          <span
            aria-hidden={!expanded}
            className={`relative z-10 text-[13px] font-semibold truncate pr-[10px] leading-tight ${labelTransitionClass}`}
          >
            Me gusta
          </span>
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
              className={`relative w-full h-[42px] rounded-[10px] flex items-center shrink-0 overflow-hidden active:scale-[0.95] transition-[transform,background-color,color] duration-150 cursor-pointer ${
                isOpen
                  ? 'text-white'
                  : 'text-white/72 hover:text-white hover:bg-[var(--lg-surface-hover)]'
              }`}
            >
              {isOpen && (
                <motion.span
                  layoutId="mochy-rail-collection-pill"
                  transition={pillSpring}
                  aria-hidden="true"
                  className="lg-pill-active absolute inset-0 rounded-[10px] pointer-events-none"
                />
              )}
              <span className="relative z-10 w-[44px] h-[42px] flex items-center justify-center shrink-0">
                <span className="lg-surface w-[34px] h-[34px] rounded-[8px] overflow-hidden flex items-center justify-center text-[12px] font-bold text-white/60">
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
              </span>
              <span
                aria-hidden={!expanded}
                className={`relative z-10 text-[13px] font-semibold truncate pr-[10px] leading-tight text-left ${labelTransitionClass}`}
              >
                {pl.name}
              </span>
            </button>
          );
        })}

        {/* Botón + Nueva playlist */}
        <button
          type="button"
          onClick={handleQuickNewPlaylist}
          title={!expanded ? 'Nueva playlist' : undefined}
          className="w-full h-[42px] rounded-[10px] flex items-center shrink-0 overflow-hidden text-white/60 hover:text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.95] transition-[transform,background-color,color] duration-150 cursor-pointer"
        >
          <span className="w-[44px] h-[42px] flex items-center justify-center shrink-0">
            <span className="lg-surface w-[34px] h-[34px] rounded-[8px] flex items-center justify-center">
              <Plus className="w-[15px] h-[15px]" />
            </span>
          </span>
          <span
            aria-hidden={!expanded}
            className={`text-[13px] font-semibold whitespace-nowrap pr-[10px] leading-tight ${labelTransitionClass}`}
          >
            Nueva playlist
          </span>
        </button>
      </div>

      <div className="w-full h-px bg-[var(--lg-border)] my-[10px] shrink-0" />

      {/* 4. Footer: 2 iconos de apariencia (Liquid Glass / Liner), fuente (Spotify / YouTube), Ajustes y Perfil */}
      <div className="w-full flex flex-col gap-[4px] shrink-0">
        {expanded ? (
          <>
            <div
              role="group"
              aria-label="Cambiar apariencia de interfaz"
              className="lg-surface grid grid-cols-2 gap-[4px] p-[3px] rounded-[10px] mb-[2px]"
            >
              <button
                type="button"
                aria-pressed="true"
                aria-label="Modo Liquid Glass"
                title="Liquid Glass (activo)"
                className="h-[28px] rounded-[7px] lg-pill-active text-white flex items-center justify-center gap-[5px] text-[11px] font-semibold cursor-default"
              >
                <Sparkles className="w-[13px] h-[13px] shrink-0" />
                <span>Mochy</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const st = useMochyStore.getState();
                  st.setSettingsOpen(false);
                  st.setFullPlayerOpen(false);
                  st.setPlaylistFormOpen(false);
                  st.setRemoteModalOpen(false);
                  glassAppearanceService.update({ uiStyle: 'liner' });
                }}
                aria-pressed="false"
                aria-label="Cambiar a Liner Minimal"
                title="Cambiar a Liner Minimal"
                className="h-[28px] rounded-[7px] text-white/60 hover:text-white hover:bg-white/[0.06] active:scale-[0.93] flex items-center justify-center gap-[5px] text-[11px] font-semibold transition-[transform,color,background-color] duration-150 cursor-pointer"
              >
                <Layers className="w-[13px] h-[13px] shrink-0" />
                <span>Liner</span>
              </button>
            </div>

            <div className="lg-surface grid grid-cols-2 gap-[4px] p-[3px] rounded-[10px] mb-[2px]">
              <button
                type="button"
                onClick={() => switchMusicPlatform('youtube')}
                className={`h-[26px] rounded-[7px] text-[11px] font-semibold active:scale-[0.95] transition-[transform,color,background-color] duration-150 cursor-pointer ${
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
                className={`h-[26px] rounded-[7px] text-[11px] font-semibold active:scale-[0.95] transition-[transform,color,background-color] duration-150 cursor-pointer ${
                  activeMusicPlatform === 'spotify'
                    ? 'lg-pill-active text-white'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                Spotify
              </button>
            </div>
          </>
        ) : (
          <>
            <div
              role="group"
              aria-label="Cambiar apariencia de interfaz"
              className="lg-surface flex flex-col gap-[3px] p-[3px] rounded-[10px] mb-[2px]"
            >
              <button
                type="button"
                aria-pressed="true"
                aria-label="Modo Liquid Glass"
                title="Liquid Glass (activo)"
                className="w-full h-[26px] rounded-[7px] lg-pill-active text-white flex items-center justify-center cursor-default"
              >
                <Sparkles className="w-[13.5px] h-[13.5px]" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const st = useMochyStore.getState();
                  st.setSettingsOpen(false);
                  st.setFullPlayerOpen(false);
                  st.setPlaylistFormOpen(false);
                  st.setRemoteModalOpen(false);
                  glassAppearanceService.update({ uiStyle: 'liner' });
                }}
                aria-pressed="false"
                aria-label="Cambiar a Liner Minimal"
                title="Cambiar a Liner Minimal"
                className="w-full h-[26px] rounded-[7px] text-white/60 hover:text-white hover:bg-white/[0.06] active:scale-[0.93] flex items-center justify-center transition-[transform,color,background-color] duration-150 cursor-pointer"
              >
                <Layers className="w-[13.5px] h-[13.5px]" />
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                switchMusicPlatform(activeMusicPlatform === 'spotify' ? 'youtube' : 'spotify')
              }
              title={`Entorno activo: ${activeMusicPlatform === 'spotify' ? 'Spotify' : 'YouTube'} (clic para cambiar)`}
              className="lg-surface w-full h-[32px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] active:scale-[0.93] flex items-center justify-center text-[10px] font-mono font-bold text-white/85 cursor-pointer mb-[2px] transition-[transform,background-color,color] duration-150"
            >
              {activeMusicPlatform === 'spotify' ? 'SP' : 'YT'}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setSettingsOpen(!settingsOpen)}
          aria-label="Abrir ajustes"
          title={!expanded ? 'Ajustes' : undefined}
          className={`w-full h-[36px] rounded-[10px] flex items-center shrink-0 overflow-hidden active:scale-[0.94] transition-[transform,background-color,color] duration-150 cursor-pointer ${
            settingsOpen
              ? 'lg-pill-active text-white'
              : 'text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)]'
          }`}
        >
          <span className="w-[44px] h-[36px] flex items-center justify-center shrink-0">
            <Settings className="w-[16px] h-[16px]" />
          </span>
          <span
            aria-hidden={!expanded}
            className={`text-[13px] font-semibold whitespace-nowrap pr-[10px] ${labelTransitionClass}`}
          >
            Ajustes
          </span>
        </button>

        <button
          type="button"
          onClick={() => setProfileModalOpen(true)}
          title={!expanded ? profileName : undefined}
          className="w-full h-[36px] rounded-[10px] flex items-center shrink-0 overflow-hidden text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.94] transition-[transform,background-color,color] duration-150 cursor-pointer"
        >
          <span className="w-[44px] h-[36px] flex items-center justify-center shrink-0">
            <span className="lg-surface w-[26px] h-[26px] rounded-full overflow-hidden flex items-center justify-center">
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
          </span>
          <span
            aria-hidden={!expanded}
            className={`text-[13px] font-semibold truncate pr-[10px] leading-none text-left ${labelTransitionClass}`}
          >
            {profileName}
          </span>
        </button>
      </div>
    </aside>
  );
});

MochySidebarRail.displayName = 'MochySidebarRail';
export default MochySidebarRail;
