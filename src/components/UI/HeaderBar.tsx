import React, { Suspense, lazy, useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { IOS_SPRING } from '../../motion/iosSprings';
import { IOSControlCenter } from './IOSControlCenter';
import { triggerPlatformSwitch } from './PlatformSwitchOverlay';
import {
  AlignLeft,
  ListMusic,
  Maximize,
  Minimize,
  Disc3,
  Mic,
  Sparkles,
  ChevronDown,
  Layers,
  Radio,
  Droplets,
  Tv,
  SlidersHorizontal,
  Palette,
  Users,
  FolderHeart,
} from 'lucide-react';
import { jamRoomService } from '../../services/jamRoomService';

const JamRoomModal = lazy(() =>
  import('./JamRoomModal').then((m) => ({ default: m.JamRoomModal }))
);
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore, getStudioMood } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { youtubeAuthService, type YouTubeAuthStatus } from '../../services/youtubeAuthService';
import { RADIO_STATIONS } from '../../config/radioStations';
import { pictureInPictureService } from '../../services/pictureInPictureService';
import { useShallow } from 'zustand/react/shallow';

const VISUALIZERS = [
  { id: 'blob', name: 'Rainbow Void', shortName: 'Void', icon: Sparkles, desc: 'Núcleo líquido orgánico reactivo' },
  { id: 'lyrics_stage', name: 'Letras Líquidas', shortName: 'Letras', icon: AlignLeft, desc: 'Escenario editorial de letras sincronizadas' },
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
    toggleVisualizerSettings,
    isVisualizerSettingsOpen,
    isMicActive,
    isLyricsOpen,
    setLyricsOpen,
    isSidebarOpen,
    setSidebarOpen,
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
      toggleVisualizerSettings: s.toggleVisualizerSettings,
      isVisualizerSettingsOpen: s.isVisualizerSettingsOpen,
      isMicActive: s.isMicActive,
      isLyricsOpen: s.isLyricsOpen,
      setLyricsOpen: s.setLyricsOpen,
      isSidebarOpen: s.isSidebarOpen,
      setSidebarOpen: s.setSidebarOpen,
      setMiniPlayerOpen: s.setMiniPlayerOpen,
      queue: s.queue,
      isSpotifyConnected: s.isSpotifyConnected,
      activeMusicPlatform: s.activeMusicPlatform,
      isBlobPanelOpen: s.isBlobPanelOpen,
      setBlobPanelOpen: s.setBlobPanelOpen,
    }))
  );

  const { toggleMicrophone, playRadioStation } = useAudioPlayerActions();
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
  const canCustomizeStage = !isCoverFlowOpen && visualizerMode !== 'blob';
  const activeVizSettings = canCustomizeStage && isVisualizerSettingsOpen;
  const activeStageId = isCoverFlowOpen ? 'coverflow' : visualizerMode;
  const hasActiveSource = isSpotifyConnected || isMicActive || isPipActive;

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
    return `${sizeByBreakpoint} rounded-full flex items-center justify-center gap-1.5 text-[12.5px] font-semibold tracking-[-0.012em] transition-all cursor-pointer ios-press whitespace-nowrap shrink-0 ${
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
        <div className="ios-glass-chrome rounded-full flex items-center p-0.5 sm:p-1 gap-0.5 sm:gap-1 pointer-events-auto shrink-0">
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
              aria-label="Abrir Mi Colección (Recientes, Favoritos, Listas y Radio)"
              title="Mi Colección: Recientes, Favoritos, Mis Listas Offline y Radio 24/7"
              className={navPillClass(isCollectionOpen, 'md')}
            >
              <FolderHeart className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">Colección</span>
            </button>

            {/* Catálogo: Álbumes (carrusel), Playlists Spotify, Artistas, Novedades y Moods */}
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
              aria-label="Abrir catálogo de Álbumes y Playlists"
              title="Álbumes en carrusel, Playlists y Buscador de Artistas"
              className={navPillClass(isSpotifyHubOpen, 'md')}
            >
              <Disc3 className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">Catálogo</span>
            </button>

            {/* Sala Jam en tiempo real (Watch / Listen Together) */}
            <button
              type="button"
              onClick={() => {
                setIsJamOpen(true);
                setActiveMenu(null);
              }}
              aria-pressed={Boolean(jamSnap.code)}
              aria-label="Abrir sala de escucha compartida Jam"
              title={jamSnap.code ? `En Sala Jam ${jamSnap.code} (${jamSnap.membersCount})` : 'Crear o unirse a una Sala Jam'}
              className={`${navPillClass(Boolean(jamSnap.code), 'lg')} relative`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">{jamSnap.code ? `Jam · ${jamSnap.membersCount}` : 'Jam'}</span>
              {jamSnap.code && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              )}
            </button>

            {/* Botón dedicado de Cambio de Servicio (Spotify ↔ YouTube) con transición auténtica */}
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
              className="h-8 px-2.5 sm:px-3 rounded-full ios-glass-tile ios-press flex items-center gap-1.5 text-[12px] font-semibold text-white/88 hover:text-white cursor-pointer shrink-0 transition-all"
            >
              {activeMusicPlatform === 'youtube' ? (
                <>
                  <svg className="w-3.5 h-3.5 fill-[#1DB954] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.498 17.306c-.215.353-.675.466-1.028.25-2.816-1.721-6.36-2.11-10.536-1.157-.403.093-.807-.156-.9-.558-.093-.402.156-.806.558-.9 4.576-1.045 8.492-.6 11.656 1.336.353.216.465.676.25 1.029zm1.467-3.26c-.27.441-.85.578-1.29.308-3.224-1.982-8.139-2.555-11.952-1.398-.496.15-1.026-.134-1.176-.63-.15-.496.134-1.026.63-1.176 4.359-1.323 9.774-.688 13.48 1.589.442.27.579.85.308 1.288zm.135-3.398c-3.864-2.295-10.24-2.508-13.93-1.387-.594.18-1.222-.16-1.402-.754-.18-.594.16-1.222.754-1.402 4.24-1.287 11.28-1.037 15.718 1.597.534.316.708 1.009.392 1.543-.316.534-1.01.708-1.543.392z" />
                  </svg>
                  <span className="hidden xl:inline">Spotify</span>
                </>
              ) : (
                <>
                  <svg className="w-3.5 h-3.5 fill-rose-500 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                  </svg>
                  <span className="hidden xl:inline">YouTube</span>
                </>
              )}
            </button>

            {/* Botón independiente AI DJ (exclusivo en modo Spotify Premium) */}
            {activeMusicPlatform === 'spotify' && isSpotifyConnected && isSpotifyPremium && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => handleToggleMenu('dj')}
                  aria-expanded={activeMenu === 'dj'}
                  aria-label="Cabina Spotify AI DJ (Premium)"
                  title="Spotify AI DJ (Fabi / X · Exclusivo Premium)"
                  className={`${navPillClass(
                    activeMenu === 'dj' || spotifyContextUri === 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq',
                    'sm'
                  )} relative`}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">DJ</span>
                  {spotifyContextUri === 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq' && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954] shrink-0" />
                  )}
                </button>

                {activeMenu === 'dj' && (
                  <div
                    role="dialog"
                    aria-label="Cabina Spotify AI DJ"
                    className="fixed inset-x-3 top-16 max-w-[310px] sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-2.5 sm:w-[304px] ios-glass-sheet rounded-[24px] p-3.5 z-50 text-white"
                  >
                    <div className="spotify-mix-monograph rounded-[18px] p-3.5 space-y-3 relative overflow-hidden">
                      <div className="relative z-10 flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[9.5px] font-mono tracking-[0.14em] uppercase text-white/60">
                            SPOTIFY PREMIUM · AI DJ
                          </p>
                          <h4 className="font-aesthetic text-[16px] text-white leading-tight">
                            DJ Fabi / X
                          </h4>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-bold border ${
                            spotifyContextUri === 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq'
                              ? 'bg-[#1DB954]/20 border-[#1DB954]/50 text-[#1DB954]'
                              : 'bg-white/10 border-white/20 text-white/80'
                          }`}
                        >
                          {spotifyContextUri === 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq' ? 'EN VIVO' : 'LISTO'}
                        </span>
                      </div>
                      <p className="relative z-10 text-[11.5px] text-white/70 leading-relaxed">
                        Mezclas y selección aleatoria inteligente de Spotify sin salir de tu visualizador activo.
                      </p>
                      <div className="relative z-10 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void playSpotifyDJ();
                            setActiveMenu(null);
                          }}
                          className="flex-1 h-9 rounded-full bg-white text-[#05080f] text-xs font-bold cursor-pointer hover:bg-white/90 active:scale-95 transition-all"
                        >
                          {spotifyContextUri === 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq'
                            ? 'Reiniciar DJ'
                            : 'Iniciar DJ'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void nextSpotify()}
                          className="h-9 px-3 rounded-full bg-white/12 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold cursor-pointer active:scale-95 transition-all"
                        >
                          Siguiente
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </nav>
        </div>

        {/* ── 2. CENTRO: Selector Segmentado iOS de Visualizadores ── */}
        <div className="ios-glass-chrome rounded-full flex items-center p-0.5 sm:p-1 pointer-events-auto min-w-0">
          {/* Desktop (lg+): 4 modos con píldora editorial blanca deslizante */}
          <div
            className="hidden lg:flex items-center p-0.5 rounded-full liquify-segment-track"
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

          {/* Mobile & Tablet (< lg): Botón selector con menú claro */}
          <div className="relative lg:hidden">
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
                className="fixed inset-x-3 top-16 max-w-[320px] mx-auto sm:mx-0 sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-2.5 sm:w-80 ios-glass-sheet rounded-[24px] p-3.5 z-50 flex flex-col gap-2 text-white"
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

        {/* ── 3. DERECHA: Personalizar · Fuentes · Estilo · Pantalla ── */}
        <div className="ios-glass-chrome rounded-full flex items-center p-0.5 sm:p-1 gap-0.5 sm:gap-1 pointer-events-auto shrink-0">
          {/* Personalizar visualizador activo (solo en modos con panel activo: Letras / Cristal) */}
          {canCustomizeStage && (
            <button
              type="button"
              onClick={() => {
                setActiveMenu(null);
                toggleVisualizerSettings();
              }}
              aria-pressed={activeVizSettings}
              aria-label="Personalizar visualizador actual"
              title="Abrir personalización del visualizador actual"
              className={navPillClass(activeVizSettings, 'xl')}
            >
              <SlidersHorizontal className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline">Personalizar</span>
            </button>
          )}

          {/* Fuentes de audio: Spotify, Micrófono, Radio, PiP */}
          <div className="relative">
            <button
              type="button"
              onClick={() => handleToggleMenu('sources')}
              aria-haspopup="menu"
              aria-expanded={activeMenu === 'sources'}
              aria-label="Fuentes de audio"
              title="Conectar Spotify, Micrófono, Radio 24/7 o Ventana Flotante"
              className={`${navPillClass(activeMenu === 'sources', 'md')} relative`}
            >
              <Radio className="w-4 h-4 shrink-0" />
              <span className="hidden md:inline">{isSpotifyConnected ? 'Spotify' : 'Fuentes'}</span>
              {hasActiveSource && (
                <span className="w-1.5 h-1.5 rounded-full bg-[#34c759] shrink-0 max-md:absolute max-md:top-1.5 max-md:right-1.5" />
              )}
            </button>

            {activeMenu === 'sources' && (
              <div
                role="menu"
                aria-label="Fuentes de audio"
                className="fixed inset-x-3 top-16 max-w-[320px] ml-auto sm:mx-0 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2.5 sm:w-80 ios-glass-sheet rounded-[24px] p-3.5 z-50 flex flex-col gap-2 text-white"
              >
                <div className="px-1 pb-2 border-b border-white/[0.08]">
                  <div className="font-aesthetic text-[15px] text-white leading-tight">Fuentes de Audio</div>
                  <div className="font-editorial-serif italic text-[13px] text-white/55">Elige desde dónde suena tu música</div>
                </div>

                <div className="flex flex-col gap-1.5">
                  {activeMusicPlatform === 'spotify' && isSpotifyConnected && (
                    <button
                      type="button"
                      onClick={() => {
                        disconnectSpotify();
                        triggerPlatformSwitch('youtube');
                        setActiveMenu(null);
                      }}
                      className="flex items-center justify-between p-2.5 min-h-[46px] rounded-2xl border transition-colors cursor-pointer text-left bg-white text-[#05080f] border-white"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-[#1DB954]/20 text-[#1DB954] flex items-center justify-center shrink-0">
                          <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.498 17.306c-.215.353-.675.466-1.028.25-2.816-1.721-6.36-2.11-10.536-1.157-.403.093-.807-.156-.9-.558-.093-.402.156-.806.558-.9 4.576-1.045 8.492-.6 11.656 1.336.353.216.465.676.25 1.029zm1.467-3.26c-.27.441-.85.578-1.29.308-3.224-1.982-8.139-2.555-11.952-1.398-.496.15-1.026-.134-1.176-.63-.15-.496.134-1.026.63-1.176 4.359-1.323 9.774-.688 13.48 1.589.442.27.579.85.308 1.288zm.135-3.398c-3.864-2.295-10.24-2.508-13.93-1.387-.594.18-1.222-.16-1.402-.754-.18-.594.16-1.222.754-1.402 4.24-1.287 11.28-1.037 15.718 1.597.534.316.708 1.009.392 1.543-.316.534-1.01.708-1.543.392z" />
                          </svg>
                        </div>
                        <div>
                          <div className="text-[12.5px] font-semibold">Spotify Conectado</div>
                          <div className="text-[11px] text-[#05080f]/65">
                            Pulsa para desconectar Spotify
                          </div>
                        </div>
                      </div>
                      <span className="w-2 h-2 rounded-full bg-[#1DB954]" />
                    </button>
                  )}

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
                    <div className="flex items-center gap-2.5">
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
                        <div className={`text-[11px] ${ytAuth.connected ? 'text-[#05080f]/65' : 'text-white/50'}`}>
                          Sincroniza tus playlists y Me gusta gratis
                        </div>
                      </div>
                    </div>
                    {ytAuth.connected && <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />}
                  </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      toggleMicrophone();
                      setActiveMenu(null);
                    }}
                    className={`flex items-center justify-between p-2.5 min-h-[46px] rounded-2xl border transition-colors cursor-pointer text-left ${
                      isMicActive
                        ? 'bg-white text-[#05080f] border-white'
                        : 'ios-glass-tile text-white/85 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0">
                        <Mic className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-[12.5px] font-semibold">Micrófono</div>
                        <div className={`text-[11px] ${isMicActive ? 'text-[#05080f]/65' : 'text-white/50'}`}>
                          Reacciona a tu voz o ambiente
                        </div>
                      </div>
                    </div>
                    {isMicActive && <span className="w-2 h-2 rounded-full bg-[#34c759]" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const synthwaveStation = RADIO_STATIONS.find((s) => s.id === 'radio_vaporwaves') || RADIO_STATIONS[2];
                      if (synthwaveStation) playRadioStation(synthwaveStation);
                      setActiveMenu(null);
                    }}
                    className="flex items-center justify-between p-2.5 min-h-[46px] rounded-2xl ios-glass-tile text-white/85 hover:text-white transition-colors cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0">
                        <Radio className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-[12.5px] font-semibold">Radio 24/7</div>
                        <div className="text-[11px] text-white/50">Emisión continua sin cortes</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/10 font-semibold">24/7</span>
                  </button>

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

          {/* Estilo y Ajustes (Centro de Control iOS unificado) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => handleToggleMenu('control_center')}
              aria-haspopup="dialog"
              aria-expanded={activeMenu === 'control_center'}
              aria-label="Estilo y ajustes del estudio"
              title="Estilo de color, Edge Light, Portada Viva, Audio 8D y Rendimiento"
              className={navPillClass(activeMenu === 'control_center', 'sm')}
            >
              <Palette className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Estilo</span>
            </button>

            <IOSControlCenter
              isOpen={activeMenu === 'control_center'}
              onClose={() => setActiveMenu(null)}
              isFullscreen={isFullscreen}
              onToggleFullscreen={toggleFullscreen}
            />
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
