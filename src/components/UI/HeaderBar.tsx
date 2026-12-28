import React, { Suspense, lazy, useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { IOS_SPRING } from '../../motion/iosSprings';
const IOSControlCenter = lazy(() =>
  import('./IOSControlCenter').then((m) => ({ default: m.IOSControlCenter }))
);
import { triggerPlatformSwitch } from './PlatformSwitchOverlay';
import {
  Home,
  ListMusic,
  Maximize,
  Minimize,
  Disc3,
  Sparkles,
  ChevronDown,
  Layers,
  Radio,
  Droplets,
  Tv,
  Palette,
  Users,
  FolderHeart,
  Search,
} from 'lucide-react';
import { jamRoomService } from '../../services/jamRoomService';

const JamRoomModal = lazy(() =>
  import('./JamRoomModal').then((m) => ({ default: m.JamRoomModal }))
);
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore, getStudioMood } from '../../stores/aestheticStore';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { youtubeAuthService, type YouTubeAuthStatus } from '../../services/youtubeAuthService';
import { pictureInPictureService } from '../../services/pictureInPictureService';
import { useShallow } from 'zustand/react/shallow';

const VISUALIZERS = [
  { id: 'blob', name: 'Rainbow Void', shortName: 'Void', icon: Sparkles, desc: 'Núcleo líquido orgánico reactivo' },
  { id: 'liquid_glass', name: 'Cristal Líquido', shortName: 'Cristal', icon: Droplets, desc: 'Escenario Liquid Glass para Spotify y YouTube' },
] as const;

export const HeaderBar: React.FC = React.memo(() => {
  const [isJamOpen, setIsJamOpen] = useState(false);
  const [jamSnap, setJamSnap] = useState(() => jamRoomService.getSnapshot());
  useEffect(() => jamRoomService.subscribe(() => setJamSnap(jamRoomService.getSnapshot())), []);

  const {
    isCoverFlowOpen,
    setCoverFlowOpen,
    isSpotifyHubOpen,
    setSpotifyHubOpen,
    isCollectionOpen,
    setCollectionOpen,
    studioMood,
    setHeaderMenuOpen,
  } = useAestheticStore(
    useShallow((s) => ({
      isCoverFlowOpen: s.isCoverFlowOpen,
      setCoverFlowOpen: s.setCoverFlowOpen,
      isSpotifyHubOpen: s.isSpotifyHubOpen,
      setSpotifyHubOpen: s.setSpotifyHubOpen,
      isCollectionOpen: s.isCollectionOpen,
      setCollectionOpen: s.setCollectionOpen,
      studioMood: s.studioMood,
      setHeaderMenuOpen: s.setHeaderMenuOpen,
    }))
  );

  const {
    visualizerMode,
    setVisualizerMode,
    isVisualizerSettingsOpen,
    setVisualizerSettingsOpen,
    isLyricsOpen,
    setLyricsOpen,
    isSidebarOpen,
    setSidebarOpen,
    isMiniPlayerOpen,
    setMiniPlayerOpen,
    queue,
    isSpotifyConnected,
    activeMusicPlatform,
    isBlobPanelOpen,
    setBlobPanelOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      visualizerMode: s.visualizerMode,
      setVisualizerMode: s.setVisualizerMode,
      isVisualizerSettingsOpen: s.isVisualizerSettingsOpen,
      setVisualizerSettingsOpen: s.setVisualizerSettingsOpen,
      isLyricsOpen: s.isLyricsOpen,
      setLyricsOpen: s.setLyricsOpen,
      isSidebarOpen: s.isSidebarOpen,
      setSidebarOpen: s.setSidebarOpen,
      isMiniPlayerOpen: s.isMiniPlayerOpen,
      setMiniPlayerOpen: s.setMiniPlayerOpen,
      queue: s.queue,
      isSpotifyConnected: s.isSpotifyConnected,
      activeMusicPlatform: s.activeMusicPlatform,
      isBlobPanelOpen: s.isBlobPanelOpen,
      setBlobPanelOpen: s.setBlobPanelOpen,
    }))
  );

  const {
    connectSpotify,
    disconnectSpotify,
    isSpotifyPremium,
    spotifyContextUri,
    playSpotifyDJ,
    next: nextSpotify,
  } = useSpotifyPlayer();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPipActive, setIsPipActive] = useState(false);

  type HeaderMenuType = 'visualizers' | 'sources' | 'control_center' | 'dj' | null;
  const [activeMenu, setActiveMenu] = useState<HeaderMenuType>(null);

  useEffect(() => {
    setHeaderMenuOpen(activeMenu !== null);
    return () => setHeaderMenuOpen(false);
  }, [activeMenu, setHeaderMenuOpen]);
  const [ytAuth, setYtAuth] = useState<YouTubeAuthStatus>({
    configured: false,
    connected: false,
    user: null,
  });

  useEffect(() => {
    let active = true;
    void youtubeAuthService.getStatus().then((status) => {
      if (active) setYtAuth(status);
    });
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const ytErr = params.get('youtube_error');
      const ytOk = params.get('youtube');
      if (ytErr) {
        usePlayerStore
          .getState()
          .setAudioError(`No se pudo conectar YouTube (${ytErr}). Verifica Google Cloud Console.`);
        params.delete('youtube_error');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState({}, '', nextUrl);
      } else if (ytOk === 'connected') {
        params.delete('youtube');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState({}, '', nextUrl);
      }
    }
    return () => {
      active = false;
    };
  }, []);
  const menuRef = useRef<HTMLElement>(null);

  const handleToggleMenu = (menu: Exclude<HeaderMenuType, null>) => {
    setActiveMenu((prev) => (prev === menu ? null : menu));
    if (activeMenu !== menu) {
      if (isBlobPanelOpen) setBlobPanelOpen(false);
      if (isLyricsOpen) setLyricsOpen(false);
      if (isVisualizerSettingsOpen) setVisualizerSettingsOpen(false);
      if (isSidebarOpen) setSidebarOpen(false);
    }
  };

  useEffect(() => pictureInPictureService.subscribe(setIsPipActive), []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
      window.dispatchEvent(new Event('resize'));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenu(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
      setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
    } catch (err) {
      console.warn('Fullscreen error:', err);
    }
  };

  const activeMood = getStudioMood(studioMood);
  const activeStageId = isCoverFlowOpen ? 'coverflow' : visualizerMode;
  const hasActiveSource =
    (activeMusicPlatform === 'spotify' && isSpotifyConnected) ||
    (activeMusicPlatform === 'youtube' && ytAuth.connected) ||
    isPipActive;

  // Estilo unificado de botones Liquify + Editorial iOS Liquid Glass
  // Cuando el texto está oculto en un breakpoint, el botón mantiene forma circular w-9 h-9 en lugar de un óvalo vacío.
  const navPillClass = (active: boolean, expandAt: 'always' | 'min440' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' = 'always') => {
    const sizeByBreakpoint =
      expandAt === 'always'
        ? 'h-9 px-3 sm:px-3.5'
        : expandAt === 'min440'
          ? 'w-9 h-9 min-[440px]:w-auto min-[440px]:px-3.5'
          : expandAt === 'sm'
            ? 'w-9 h-9 sm:w-auto sm:px-3.5'
            : expandAt === 'md'
              ? 'w-9 h-9 md:w-auto md:px-3.5'
              : expandAt === 'lg'
                ? 'w-9 h-9 lg:w-auto lg:px-3.5'
                : expandAt === 'xl'
                  ? 'w-9 h-9 xl:w-auto xl:px-3.5'
                  : 'w-9 h-9 2xl:w-auto 2xl:px-3.5';
    return `${sizeByBreakpoint} rounded-full flex items-center justify-center gap-1.5 text-[12.5px] font-semibold tracking-[-0.012em] transition-[transform,opacity,background-color,border-color,color] duration-150 cursor-pointer ios-press whitespace-nowrap shrink-0 ${
      active
        ? 'ios-pill-active'
        : 'text-white/82 hover:text-white hover:bg-white/[0.11]'
    }`;
  };

  return (
    <header
      ref={menuRef}
      className="w-full px-2 sm:px-5 lg:px-7 pt-2 sm:pt-3 pointer-events-none select-none font-sans overflow-x-clip"
    >
      <div className="w-full flex items-center justify-between gap-1.5 sm:gap-2">
        {/* ── 1. IZQUIERDA: Marca + Música ── */}
        <div className="aura-header-left-nav relative aura-chrome-pill ios-glass-chrome rounded-full flex items-center p-0.5 sm:p-1 gap-0.5 sm:gap-1 pointer-events-auto shrink-0">
          <div className="flex items-center gap-2 pl-1 pr-1 sm:pl-1.5 sm:pr-1.5">
            <div className="w-8 h-8 rounded-full ios-glass-tile flex items-center justify-center shrink-0">
              <Disc3 className="w-4 h-4" style={{ color: activeMood.primary }} />
            </div>
            <span className="hidden sm:inline font-aesthetic text-[14.5px] tracking-[-0.03em] text-white">
              Auralis
            </span>
          </div>

          <div className="w-px h-5 bg-white/12 shrink-0 hidden sm:block" />

          <nav className="flex items-center gap-0.5 sm:gap-1" aria-label="Biblioteca de música">
            <button
              type="button"
              onClick={() => {
                const next = !isSidebarOpen;
                setSidebarOpen(next);
                if (next) {
                  setMiniPlayerOpen(false);
                  setCollectionOpen(false);
                  setSpotifyHubOpen(false);
                }
              }}
              aria-pressed={isSidebarOpen}
              aria-label="Abrir cola de reproducción (B)"
              title="Cola de reproducción (B)"
              className={`${navPillClass(isSidebarOpen, 'min440')} relative`}
            >
              <ListMusic className="w-4 h-4 shrink-0" />
              <span className="hidden min-[440px]:inline">Cola</span>
              {queue.length > 0 && (
                <span
                  className={`min-w-[16px] h-[16px] sm:min-w-[18px] sm:h-[18px] px-1 rounded-full text-[9.5px] sm:text-[10px] font-mono font-bold tabular-nums flex items-center justify-center leading-none max-[439px]:absolute max-[439px]:-top-0.5 max-[439px]:-right-0.5 ${
                    isSidebarOpen ? 'bg-[#05080f] text-white' : 'bg-white/20 text-white'
                  }`}
                >
                  {queue.length > 99 ? '99+' : queue.length}
                </span>
              )}
            </button>

            {/* Mi Colección: Recientes, Favoritos, Listas Offline y Radio 24/7 (apartado independiente) */}
            <button
              type="button"
              onClick={() => {
                const next = !isCollectionOpen;
                setCollectionOpen(next);
                if (next) {
                  setSidebarOpen(false);
                  setSpotifyHubOpen(false);
                  setMiniPlayerOpen(false);
                  setActiveMenu(null);
                }
              }}
              aria-pressed={isCollectionOpen}
              aria-label="Abrir Mi Colección (Recientes, Favoritos y Listas)"
              title="Mi Colección: Recientes, Favoritos y Mis Listas"
              className={navPillClass(isCollectionOpen, 'md')}
            >
              <FolderHeart className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">Colección</span>
            </button>

            {/* Inicio (Home con ícono de casita estilo Mochy-Desktop) */}
            <button
              type="button"
              onClick={() => {
                const next = !isSpotifyHubOpen;
                setSpotifyHubOpen(next);
                if (next) {
                  setCoverFlowOpen(false);
                  setSidebarOpen(false);
                  setCollectionOpen(false);
                  setMiniPlayerOpen(false);
                  setActiveMenu(null);
                }
              }}
              aria-pressed={isSpotifyHubOpen}
              aria-label="Abrir Inicio (Home)"
              title="Inicio — Selección rápida, Playlists y Álbumes"
              className={navPillClass(isSpotifyHubOpen, 'md')}
            >
              <Home className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">Inicio</span>
            </button>

            {/* Buscador Spotlight Pro */}
            <button
              type="button"
              onClick={() => {
                const next = !isMiniPlayerOpen;
                setMiniPlayerOpen(next);
                if (next) {
                  setSidebarOpen(false);
                  setCollectionOpen(false);
                  setSpotifyHubOpen(false);
                  setActiveMenu(null);
                }
              }}
              aria-pressed={isMiniPlayerOpen}
              aria-label="Abrir buscador Spotlight"
              title="Buscar canciones, artistas o letras"
              className={navPillClass(isMiniPlayerOpen, 'lg')}
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">Buscar</span>
            </button>
          </nav>
        </div>

        {/* ── 2. CENTRO: Selector Segmentado iOS de Visualizadores ── */}
        <div className="aura-header-center-vis relative aura-chrome-pill ios-glass-chrome rounded-full flex items-center p-0.5 sm:p-1 pointer-events-auto min-w-0">
          {/* Desktop amplio (xl+): 4 modos con píldora editorial blanca deslizante */}
          <div
            className="hidden xl:flex items-center p-0.5 rounded-full liquify-segment-track"
            role="tablist"
            aria-label="Visualizadores"
          >
            {[
              ...VISUALIZERS.map((v) => ({ id: v.id, label: v.shortName, fullLabel: v.name, icon: v.icon })),
              { id: 'coverflow' as const, label: 'Cover Flow', fullLabel: 'Cover Flow + Spotify (C)', icon: Layers },
            ].map((stage) => {
              const Icon = stage.icon;
              const isActive = activeStageId === stage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  title={stage.fullLabel}
                  onClick={() => {
                    if (stage.id === 'coverflow') {
                      setCoverFlowOpen(true);
                    } else {
                      setCoverFlowOpen(false);
                      setVisualizerMode(stage.id);
                    }
                  }}
                  className={`relative h-8 px-3.5 rounded-full flex items-center gap-1.5 text-[12.5px] tracking-[-0.015em] cursor-pointer transition-colors ${
                    isActive ? 'text-[#05080f] font-bold' : 'text-white/74 hover:text-white font-semibold'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="ios-viz-pill"
                      transition={IOS_SPRING.snappy}
                      className="absolute inset-0 rounded-full ios-pill-active"
                    />
                  )}
                  <Icon className="w-3.5 h-3.5 relative z-10 shrink-0" />
                  <span className="relative z-10 whitespace-nowrap">{stage.label}</span>
                </button>
              );
            })}
          </div>

          {/* Mobile, Tablet y Laptop compacto (< xl): Botón selector con menú claro */}
          <div className="relative xl:hidden">
            {(() => {
              const currentViz = VISUALIZERS.find((v) => v.id === visualizerMode) || VISUALIZERS[0];
              const VizIcon = isCoverFlowOpen ? Layers : currentViz.icon;
              const activeLabel = isCoverFlowOpen ? 'Cover Flow' : currentViz.shortName;
              return (
                <button
                  type="button"
                  onClick={() => handleToggleMenu('visualizers')}
                  aria-haspopup="menu"
                  aria-expanded={activeMenu === 'visualizers'}
                  aria-label="Cambiar visualizador"
                  className={navPillClass(activeMenu === 'visualizers')}
                >
                  <VizIcon className="w-4 h-4 shrink-0" />
                  <span>{activeLabel}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${activeMenu === 'visualizers' ? 'rotate-180' : ''}`} />
                </button>
              );
            })()}

            {activeMenu === 'visualizers' && (
              <div
                role="menu"
                aria-label="Seleccionar visualizador"
                className="absolute left-1/2 -translate-x-1/2 top-full mt-2.5 w-[min(calc(100vw-24px),320px)] max-h-[min(74dvh,calc(100dvh-196px))] overflow-y-auto liquid-glass-scrollbar ios-glass-sheet rounded-[24px] p-3.5 z-50 flex flex-col gap-2 text-white"
              >
                <div className="px-1 pb-2 border-b border-white/[0.08]">
                  <div className="font-aesthetic text-[15px] text-white leading-tight">Visualizadores</div>
                  <div className="font-editorial-serif italic text-[13px] text-white/55">Elige la escena musical</div>
                </div>
                <div className="flex flex-col gap-1.5">
                  {VISUALIZERS.map((viz) => {
                    const Icon = viz.icon;
                    const isActive = !isCoverFlowOpen && visualizerMode === viz.id;
                    return (
                      <button
                        key={viz.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setCoverFlowOpen(false);
                          setVisualizerMode(viz.id);
                          setActiveMenu(null);
                        }}
                        className={`flex items-center gap-2.5 p-2.5 min-h-[46px] rounded-2xl border transition-colors cursor-pointer text-left ${
                          isActive
                            ? 'bg-white text-[#05080f] border-white'
                            : 'ios-glass-tile text-white/85 hover:text-white'
                        }`}
                      >
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${isActive ? 'bg-[#05080f]/10' : 'bg-white/[0.08]'}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-[12.5px] leading-tight">{viz.name}</div>
                          <div className={`text-[11px] leading-tight mt-0.5 ${isActive ? 'text-[#05080f]/65' : 'text-white/50'}`}>
                            {viz.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setCoverFlowOpen(true);
                      setActiveMenu(null);
                    }}
                    className={`flex items-center gap-2.5 p-2.5 min-h-[46px] rounded-2xl border transition-colors cursor-pointer text-left ${
                      isCoverFlowOpen
                        ? 'bg-white text-[#05080f] border-white'
                        : 'ios-glass-tile text-white/85 hover:text-white'
                    }`}
                  >
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${isCoverFlowOpen ? 'bg-[#05080f]/10' : 'bg-white/[0.08]'}`}>
                      <Layers className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-[12.5px] leading-tight">Cover Flow</div>
                      <div className={`text-[11px] leading-tight mt-0.5 ${isCoverFlowOpen ? 'text-[#05080f]/65' : 'text-white/50'}`}>
                        Portadas 3D, Spotify y fondo Kawarp
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── 3. DERECHA: Servicio · Personalizar · Fuentes/Jam · Ajustes · Pantalla ── */}
        <div className="relative aura-chrome-pill ios-glass-chrome rounded-full flex items-center p-0.5 sm:p-1 gap-0.5 sm:gap-1 pointer-events-auto shrink-0">
          {/* Cambio rápido de servicio (Spotify ↔ YouTube) agrupado junto a Fuentes */}
          <button
            type="button"
            onClick={() => {
              setActiveMenu(null);
              if (activeMusicPlatform === 'youtube') {
                if (isSpotifyConnected) {
                  triggerPlatformSwitch('spotify');
                } else {
                  void connectSpotify();
                }
              } else {
                triggerPlatformSwitch('youtube');
              }
            }}
            aria-label={
              activeMusicPlatform === 'youtube'
                ? isSpotifyConnected
                  ? 'Cambiar al entorno de Spotify'
                  : 'Conectar y cambiar a Spotify'
                : 'Cambiar al entorno de YouTube'
            }
            title={
              activeMusicPlatform === 'youtube'
                ? isSpotifyConnected
                  ? 'Cambiar a Spotify'
                  : 'Conectar cuenta de Spotify'
                : 'Cambiar a YouTube'
            }
            className="h-8 px-2.5 sm:px-3 rounded-full ios-glass-tile ios-press flex items-center gap-1.5 text-[12px] font-semibold text-white/90 hover:text-white cursor-pointer shrink-0 transition-[transform,opacity,background-color,border-color,color] duration-150"
          >
            {activeMusicPlatform === 'youtube' ? (
              <>
                <svg className="w-3.5 h-3.5 fill-[#1DB954] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.498 17.306c-.215.353-.675.466-1.028.25-2.816-1.721-6.36-2.11-10.536-1.157-.403.093-.807-.156-.9-.558-.093-.402.156-.806.558-.9 4.576-1.045 8.492-.6 11.656 1.336.353.216.465.676.25 1.029zm1.467-3.26c-.27.441-.85.578-1.29.308-3.224-1.982-8.139-2.555-11.952-1.398-.496.15-1.026-.134-1.176-.63-.15-.496.134-1.026.63-1.176 4.359-1.323 9.774-.688 13.48 1.589.442.27.579.85.308 1.288zm.135-3.398c-3.864-2.295-10.24-2.508-13.93-1.387-.594.18-1.222-.16-1.402-.754-.18-.594.16-1.222.754-1.402 4.24-1.287 11.28-1.037 15.718 1.597.534.316.708 1.009.392 1.543-.316.534-1.01.708-1.543.392z" />
                </svg>
                <span className="hidden lg:inline">Spotify</span>
              </>
            ) : (
              <>
                <svg className="w-3.5 h-3.5 fill-rose-500 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                </svg>
                <span className="hidden lg:inline">YouTube</span>
              </>
            )}
          </button>

          {/* Fuentes y Sesiones contextuales según entorno activo (Spotify o YouTube) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => handleToggleMenu('sources')}
              aria-haspopup="menu"
              aria-expanded={activeMenu === 'sources'}
              aria-label="Fuentes y sesiones"
              title={
                activeMusicPlatform === 'spotify'
                  ? 'Cuenta Spotify, AI DJ, Sala Jam y Ventana Flotante'
                  : 'Cuenta YouTube, Sala Jam y Ventana Flotante'
              }
              className={`${navPillClass(activeMenu === 'sources', 'md')} relative`}
            >
              <Radio className="w-4 h-4 shrink-0" />
              <span className="hidden md:inline">Fuentes</span>
              {(hasActiveSource || Boolean(jamSnap.code)) && (
                <span className="w-1.5 h-1.5 rounded-full bg-[#34c759] shrink-0 max-md:absolute max-md:top-1.5 max-md:right-1.5" />
              )}
            </button>

            {activeMenu === 'sources' && (
              <div
                role="menu"
                aria-label="Fuentes y sesiones"
                className="absolute right-0 top-full mt-2.5 w-[min(calc(100vw-24px),340px)] max-h-[min(74dvh,calc(100dvh-196px))] overflow-y-auto liquid-glass-scrollbar ios-glass-sheet rounded-[24px] p-3.5 z-50 flex flex-col gap-2 text-white"
              >
                <div className="px-1 pb-2 border-b border-white/[0.08] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-aesthetic text-[15px] text-white leading-tight">
                      {activeMusicPlatform === 'spotify' ? 'Sesión Spotify' : 'Sesión YouTube'}
                    </div>
                    <div className="font-editorial-serif italic text-[13px] text-white/55 truncate">
                      {activeMusicPlatform === 'spotify'
                        ? 'Cuenta, AI DJ y escucha compartida'
                        : 'Cuenta de Google y escucha compartida'}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full shrink-0 ${
                      activeMusicPlatform === 'spotify'
                        ? 'bg-[#1DB954]/20 text-[#1DB954]'
                        : 'bg-rose-500/20 text-rose-400'
                    }`}
                  >
                    {activeMusicPlatform === 'spotify' ? 'Spotify' : 'YouTube'}
                  </span>
                </div>

                <div className="flex flex-col gap-1.5">
                  {/* Cuenta de Spotify (solo en entorno Spotify) */}
                  {activeMusicPlatform === 'spotify' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isSpotifyConnected) {
                          disconnectSpotify();
                          triggerPlatformSwitch('youtube');
                        } else {
                          void connectSpotify();
                        }
                        setActiveMenu(null);
                      }}
                      className={`flex items-center justify-between p-2.5 min-h-[46px] rounded-2xl border transition-colors cursor-pointer text-left ${
                        isSpotifyConnected
                          ? 'bg-white text-[#05080f] border-white'
                          : 'ios-glass-tile text-white/85 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-[#1DB954]/20 text-[#1DB954] flex items-center justify-center shrink-0">
                          <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.498 17.306c-.215.353-.675.466-1.028.25-2.816-1.721-6.36-2.11-10.536-1.157-.403.093-.807-.156-.9-.558-.093-.402.156-.806.558-.9 4.576-1.045 8.492-.6 11.656 1.336.353.216.465.676.25 1.029zm1.467-3.26c-.27.441-.85.578-1.29.308-3.224-1.982-8.139-2.555-11.952-1.398-.496.15-1.026-.134-1.176-.63-.15-.496.134-1.026.63-1.176 4.359-1.323 9.774-.688 13.48 1.589.442.27.579.85.308 1.288zm.135-3.398c-3.864-2.295-10.24-2.508-13.93-1.387-.594.18-1.222-.16-1.402-.754-.18-.594.16-1.222.754-1.402 4.24-1.287 11.28-1.037 15.718 1.597.534.316.708 1.009.392 1.543-.316.534-1.01.708-1.543.392z" />
                          </svg>
                        </div>
                        <div>
                          <div className="text-[12.5px] font-semibold">
                            {isSpotifyConnected ? 'Spotify Conectado' : 'Conectar Spotify'}
                          </div>
                          <div className={`text-[11px] ${isSpotifyConnected ? 'text-[#05080f]/65' : 'text-white/50'}`}>
                            {isSpotifyConnected ? 'Pulsa para desconectar Spotify' : 'Inicia sesión para tu biblioteca'}
                          </div>
                        </div>
                      </div>
                      {isSpotifyConnected && <span className="w-2 h-2 rounded-full bg-[#1DB954] shrink-0" />}
                    </button>
                  )}

                  {/* Cabina Spotify AI DJ (solo cuando Spotify Premium está activo) */}
                  {activeMusicPlatform === 'spotify' && isSpotifyConnected && isSpotifyPremium && (
                    <div className="liquify-card rounded-2xl p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-xl bg-[#1DB954]/20 text-[#1DB954] flex items-center justify-center shrink-0">
                            <Sparkles className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="text-[12.5px] font-semibold text-white">Spotify AI DJ (Fabi / X)</div>
                            <div className="text-[11px] text-white/50">Mezcla inteligente Premium</div>
                          </div>
                        </div>
                        <span className="text-[9.5px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#1DB954]/20 text-[#1DB954]">
                          {spotifyContextUri === 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq' ? 'EN VIVO' : 'LISTO'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            void playSpotifyDJ();
                            setActiveMenu(null);
                          }}
                          className="flex-1 h-8 rounded-full bg-white text-[#05080f] text-[11.5px] font-bold cursor-pointer hover:bg-white/90 active:scale-95 transition-[transform,opacity,background-color,border-color,color] duration-150"
                        >
                          {spotifyContextUri === 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq' ? 'Reiniciar DJ' : 'Iniciar DJ'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void nextSpotify()}
                          className="h-8 px-3 rounded-full ios-glass-tile text-white text-[11.5px] font-semibold cursor-pointer active:scale-95 transition-[transform,opacity,background-color,border-color,color] duration-150"
                        >
                          Siguiente
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Cuenta de YouTube (solo en entorno YouTube) */}
                  {activeMusicPlatform === 'youtube' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (ytAuth.connected) {
                          void youtubeAuthService.logout().then(() => {
                            setYtAuth((prev) => ({ ...prev, connected: false, user: null }));
                          });
                        } else {
                          void youtubeAuthService.connect().then((res) => {
                            if (!res.ok && res.error) {
                              usePlayerStore.getState().setAudioError(res.error);
                            }
                          });
                        }
                        setActiveMenu(null);
                      }}
                      className={`flex items-center justify-between p-2.5 min-h-[46px] rounded-2xl border transition-colors cursor-pointer text-left ${
                        ytAuth.connected
                          ? 'bg-white text-[#05080f] border-white'
                          : 'ios-glass-tile text-white/85 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-rose-500/20 text-rose-500 flex items-center justify-center shrink-0">
                          <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                          </svg>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-semibold truncate">
                            {ytAuth.connected
                              ? `YouTube · ${ytAuth.user?.name || 'Conectado'}`
                              : 'Conectar YouTube'}
                          </div>
                          <div className={`text-[11px] truncate ${ytAuth.connected ? 'text-[#05080f]/65' : 'text-white/50'}`}>
                            {ytAuth.connected ? 'Pulsa para cerrar sesión' : 'Sincroniza tus playlists y Me gusta'}
                          </div>
                        </div>
                      </div>
                      {ytAuth.connected && <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />}
                    </button>
                  )}

                  {/* Sala Jam en tiempo real */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsJamOpen(true);
                      setActiveMenu(null);
                    }}
                    className={`flex items-center justify-between p-2.5 min-h-[46px] rounded-2xl border transition-colors cursor-pointer text-left ${
                      jamSnap.code
                        ? 'bg-white text-[#05080f] border-white'
                        : 'ios-glass-tile text-white/85 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-[12.5px] font-semibold">
                          {jamSnap.code ? `Sala Jam · ${jamSnap.code}` : 'Sala Jam (Escuchar juntos)'}
                        </div>
                        <div className={`text-[11px] ${jamSnap.code ? 'text-[#05080f]/65' : 'text-white/50'}`}>
                          {jamSnap.code
                            ? `${jamSnap.membersCount} personas conectadas`
                            : 'Sincroniza música en tiempo real con amigos'}
                        </div>
                      </div>
                    </div>
                    {jamSnap.code && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />}
                  </button>

                  {/* Ventana flotante PiP */}
                  <button
                    type="button"
                    onClick={async () => {
                      await pictureInPictureService.togglePictureInPicture();
                      setActiveMenu(null);
                    }}
                    className={`flex items-center justify-between p-2.5 min-h-[46px] rounded-2xl border transition-colors cursor-pointer text-left ${
                      isPipActive
                        ? 'bg-white text-[#05080f] border-white'
                        : 'ios-glass-tile text-white/85 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0">
                        <Tv className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-[12.5px] font-semibold">Ventana Flotante (PiP)</div>
                        <div className={`text-[11px] ${isPipActive ? 'text-[#05080f]/65' : 'text-white/50'}`}>
                          Reproductor mini fuera de la pestaña
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/10 font-semibold">
                      {isPipActive ? 'ON' : 'POP'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Estilo y Personalización (Estilos Liquid Glass + Escena/Fondo del Visualizador + Ajustes) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => handleToggleMenu('control_center')}
              aria-haspopup="dialog"
              aria-expanded={activeMenu === 'control_center'}
              aria-label="Estilo y ajustes del estudio"
              title="Estilos Liquid Glass, presets de escena, fondo, Edge Light y ajustes"
              className={navPillClass(activeMenu === 'control_center' || isVisualizerSettingsOpen, 'sm')}
            >
              <Palette className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Estilos</span>
            </button>

            {activeMenu === 'control_center' && (
              <Suspense fallback={null}>
                <IOSControlCenter
                  isOpen={activeMenu === 'control_center'}
                  onClose={() => setActiveMenu(null)}
                  isFullscreen={isFullscreen}
                  onToggleFullscreen={toggleFullscreen}
                />
              </Suspense>
            )}
          </div>

          {/* Pantalla Completa (en móvil vive dentro de Estilo para mantener la barra limpia) */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="hidden sm:flex w-9 h-9 rounded-full items-center justify-center text-white/80 hover:text-white hover:bg-white/[0.09] transition-colors cursor-pointer ios-press shrink-0"
            title={isFullscreen ? 'Salir de pantalla completa (F)' : 'Pantalla completa (F)'}
            aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </div>
      </div>
      {isJamOpen && (
        <Suspense fallback={null}>
          <JamRoomModal isOpen={isJamOpen} onClose={() => setIsJamOpen(false)} />
        </Suspense>
      )}
    </header>
  );
});

HeaderBar.displayName = 'HeaderBar';

export default HeaderBar;
