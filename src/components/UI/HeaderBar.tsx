import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { IOS_SPRING } from '../../motion/iosSprings';
import { IOSControlCenter } from './IOSControlCenter';
import {
  AlignLeft,
  ListMusic,
  Maximize,
  Minimize,
  Disc3,
  Mic,
  Sparkles,
  Grid,
  ChevronDown,
  Layers,
  Radio,
  Droplets,
  Tv,
  SlidersHorizontal,
  Image,
  Palette,
} from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore, getStudioMood } from '../../stores/aestheticStore';
import { useWallpaperStore } from '../../stores/wallpaperStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { SoundscapesHub } from './SoundscapesHub';
import { RADIO_STATIONS } from '../../config/radioStations';
import { pictureInPictureService } from '../../services/pictureInPictureService';
import { useShallow } from 'zustand/react/shallow';

const VISUALIZERS = [
  { id: 'blob', name: 'Rainbow Void', shortName: 'Void', icon: Sparkles, desc: 'Núcleo líquido orgánico reactivo' },
  { id: 'synthwave', name: 'Synthwave 3D', shortName: 'Synthwave', icon: Grid, desc: 'Horizonte Outrun con sol y rejilla' },
  { id: 'liquid_glass', name: 'Cristal Líquido', shortName: 'Cristal', icon: Droplets, desc: 'Escenario Liquid Glass para Spotify y YouTube' },
] as const;

export const HeaderBar: React.FC = () => {
  const { isCoverFlowOpen, setCoverFlowOpen, studioMood } = useAestheticStore(
    useShallow((s) => ({
      isCoverFlowOpen: s.isCoverFlowOpen,
      setCoverFlowOpen: s.setCoverFlowOpen,
      studioMood: s.studioMood,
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
      isBlobPanelOpen: s.isBlobPanelOpen,
      setBlobPanelOpen: s.setBlobPanelOpen,
    }))
  );

  const { toggleMicrophone, playRadioStation } = useAudioPlayerActions();
  const { connectSpotify, disconnectSpotify } = useSpotifyPlayer();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPipActive, setIsPipActive] = useState(false);

  type HeaderMenuType = 'visualizers' | 'soundscapes' | 'sources' | 'control_center' | null;
  const [activeMenu, setActiveMenu] = useState<HeaderMenuType>(null);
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
  const activeVizSettings = visualizerMode === 'blob' ? isBlobPanelOpen : isVisualizerSettingsOpen;
  const activeStageId = isCoverFlowOpen ? 'coverflow' : visualizerMode;
  const hasActiveSource = isSpotifyConnected || isMicActive || isPipActive;

  // Estilo unificado de botones Liquify + Editorial iOS Liquid Glass
  // Cuando el texto está oculto en un breakpoint, el botón mantiene forma circular w-9 h-9 en lugar de un óvalo vacío.
  const navPillClass = (active: boolean, expandAt: 'always' | 'min440' | 'sm' | 'md' | 'xl' | '2xl' = 'always') => {
    const sizeByBreakpoint =
      expandAt === 'always'
        ? 'h-9 px-3 sm:px-3.5'
        : expandAt === 'min440'
          ? 'w-9 h-9 min-[440px]:w-auto min-[440px]:px-3.5'
          : expandAt === 'sm'
            ? 'w-9 h-9 sm:w-auto sm:px-3.5'
            : expandAt === 'md'
              ? 'w-9 h-9 md:w-auto md:px-3.5'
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
      className="w-full px-2 sm:px-5 lg:px-7 pt-2 sm:pt-3 pointer-events-none select-none font-sans"
    >
      <div className="w-full flex items-center justify-between gap-1.5 sm:gap-2">
        {/* ── 1. IZQUIERDA: Marca + Música + Letras ── */}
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

          <nav className="flex items-center gap-0.5 sm:gap-1" aria-label="Música y letras">
            <button
              type="button"
              onClick={() => {
                const next = !isSidebarOpen;
                setSidebarOpen(next);
                if (next) setMiniPlayerOpen(false);
              }}
              aria-pressed={isSidebarOpen}
              aria-label="Abrir biblioteca de música (B)"
              title="Biblioteca, cola, favoritos y radios (B)"
              className={`${navPillClass(isSidebarOpen, 'min440')} relative`}
            >
              <ListMusic className="w-4 h-4 shrink-0" />
              <span className="hidden min-[440px]:inline">Música</span>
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

            <button
              type="button"
              onClick={() => {
                const next = !isLyricsOpen;
                setLyricsOpen(next);
                if (next) {
                  setActiveMenu(null);
                  if (isBlobPanelOpen) setBlobPanelOpen(false);
                }
              }}
              aria-pressed={isLyricsOpen}
              aria-label="Abrir panel de letras"
              title="Letras sincronizadas"
              className={navPillClass(isLyricsOpen, 'md')}
            >
              <AlignLeft className="w-4 h-4 shrink-0" />
              <span className="hidden md:inline">Letras</span>
            </button>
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

        {/* ── 3. DERECHA: Personalizar · Fondos · Fuentes · Estilo/Ajustes · Pantalla ── */}
        <div className="ios-glass-chrome rounded-full flex items-center p-0.5 sm:p-1 gap-0.5 sm:gap-1 pointer-events-auto shrink-0">
          {/* Personalizar visualizador activo */}
          <button
            type="button"
            onClick={() => {
              if (isCoverFlowOpen) setCoverFlowOpen(false);
              if (visualizerMode === 'blob') {
                const next = !isBlobPanelOpen;
                setBlobPanelOpen(next);
                if (next) {
                  setActiveMenu(null);
                  if (isLyricsOpen) setLyricsOpen(false);
                }
              } else {
                setActiveMenu(null);
                toggleVisualizerSettings();
              }
            }}
            aria-pressed={activeVizSettings}
            aria-label="Personalizar visualizador actual"
            title="Abrir personalización del visualizador actual"
            className={navPillClass(activeVizSettings, 'xl')}
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" />
            <span className="hidden xl:inline">Personalizar</span>
          </button>

          {/* Fondos 4K y Atmósfera */}
          <button
            type="button"
            onClick={() => useWallpaperStore.getState().togglePanel()}
            aria-label="Abrir fondos de pantalla (W)"
            title="Fondos de pantalla 4K y atmósferas (W)"
            className={navPillClass(false, '2xl')}
          >
            <Image className="w-4 h-4 shrink-0" />
            <span className="hidden 2xl:inline">Fondos</span>
          </button>

          {/* Ambientes acústicos (desktop) */}
          <div className="hidden xl:block">
            <SoundscapesHub
              isOpen={activeMenu === 'soundscapes'}
              onToggle={() => handleToggleMenu('soundscapes')}
              onClose={() => setActiveMenu(null)}
            />
          </div>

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
                  <button
                    type="button"
                    onClick={() => {
                      if (isSpotifyConnected) disconnectSpotify();
                      else connectSpotify();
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
                          Detecta tu música y portada en vivo
                        </div>
                      </div>
                    </div>
                    {isSpotifyConnected && <span className="w-2 h-2 rounded-full bg-[#1DB954]" />}
                  </button>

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
                        <div className="text-[12.5px] font-semibold">Micrófono en vivo</div>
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
                        <div className="text-[12.5px] font-semibold">Radio Synthwave 24/7</div>
                        <div className="text-[11px] text-white/50">Emisión continua sin cortes</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/10 font-semibold">LIVE</span>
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
    </header>
  );
};

export default HeaderBar;
