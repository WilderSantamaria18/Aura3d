import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  Headphones,
  Sliders,
  Radio,
  Tv,
  Clock,
  Sparkles,
  Zap,
  Grid,
  Mountain,
  Music,
  Maximize,
  Minimize,
  Waves,
  X,
  Keyboard,
  Compass,
  Gauge,
  Disc3,
  Bookmark,
  Shuffle,
  Repeat,
  Volume2,
  VolumeX,
  Mic,
  Image,
  Activity,
  Layers,
  AlignCenter,
  ScanLine,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useWallpaperStore } from '../../stores/wallpaperStore';
import { IOS_SPRING } from '../../motion/iosSprings';
import { AudioEngine } from '../../services/audioEngine';
import { pictureInPictureService } from '../../services/pictureInPictureService';
import { soundscapeEngine } from '../../services/soundscapeEngine';
import { EmptyState } from '../Common/EmptyState';
import { useShallow } from 'zustand/react/shallow';

interface CommandItem {
  id: string;
  title: string;
  category: 'DSP & Audio' | 'Herramientas' | 'Visualizadores' | 'Ambientes Lo-Fi' | 'Control';
  icon: React.ElementType;
  shortcut?: string;
  action: () => void;
  badge?: string;
}

export const UniversalCommandPalette: React.FC = () => {
  const {
    isCommandPaletteOpen,
    setCommandPaletteOpen,
    is8DAudioActive,
    toggle8DAudio,
    isUnderwaterActive,
    toggleUnderwater,
    dspSpeedMode,
    setDspSpeedMode,
    binauralMode,
    setBinauralMode,
    masteringPreset,
    setMasteringPreset,
    isRetroCrtActive,
    toggleRetroCrt,
    showAudioRibbons,
    toggleAudioRibbons,
    visualizerMode,
    setVisualizerMode,
    setEqualizerOpen,
    setSidebarOpen,
    toggleShuffle,
    isShuffled,
    repeatMode,
    setRepeatMode,
    isMuted,
    volume,
    setVolume,
    setSessionStatsOpen,
    setLoopPointA,
    setLoopPointB,
    clearLoop,
    isLoopActive,
    toggleHarmonicSync,
    isHarmonicSyncActive,
    toggleInfiniteRadio,
    isInfiniteRadioActive,
    vocalMode,
    setVocalMode,
    setStoryCardOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      isCommandPaletteOpen: s.isCommandPaletteOpen,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      is8DAudioActive: s.is8DAudioActive,
      toggle8DAudio: s.toggle8DAudio,
      isUnderwaterActive: s.isUnderwaterActive,
      toggleUnderwater: s.toggleUnderwater,
      dspSpeedMode: s.dspSpeedMode,
      setDspSpeedMode: s.setDspSpeedMode,
      binauralMode: s.binauralMode,
      setBinauralMode: s.setBinauralMode,
      masteringPreset: s.masteringPreset,
      setMasteringPreset: s.setMasteringPreset,
      isRetroCrtActive: s.isRetroCrtActive,
      toggleRetroCrt: s.toggleRetroCrt,
      showAudioRibbons: s.showAudioRibbons,
      toggleAudioRibbons: s.toggleAudioRibbons,
      visualizerMode: s.visualizerMode,
      setVisualizerMode: s.setVisualizerMode,
      setEqualizerOpen: s.setEqualizerOpen,
      setSidebarOpen: s.setSidebarOpen,
      toggleShuffle: s.toggleShuffle,
      isShuffled: s.isShuffled,
      repeatMode: s.repeatMode,
      setRepeatMode: s.setRepeatMode,
      isMuted: s.isMuted,
      volume: s.volume,
      setVolume: s.setVolume,
      setSessionStatsOpen: s.setSessionStatsOpen,
      setLoopPointA: s.setLoopPointA,
      setLoopPointB: s.setLoopPointB,
      clearLoop: s.clearLoop,
      isLoopActive: s.isLoopActive,
      toggleHarmonicSync: s.toggleHarmonicSync,
      isHarmonicSyncActive: s.isHarmonicSyncActive,
      toggleInfiniteRadio: s.toggleInfiniteRadio,
      isInfiniteRadioActive: s.isInfiniteRadioActive,
      vocalMode: s.vocalMode,
      setVocalMode: s.setVocalMode,
      setStoryCardOpen: s.setStoryCardOpen,
    }))
  );

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isCommandPaletteOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isCommandPaletteOpen]);

  const commands: CommandItem[] = useMemo(() => [
    // DSP & Audio
    {
      id: 'dsp_underwater',
      title: 'Modo Club Sumergido (Filtro Low-Pass 450Hz)',
      category: 'DSP & Audio',
      icon: Waves,
      action: () => toggleUnderwater(),
      badge: isUnderwaterActive ? 'Activo' : 'Inactivo',
    },
    {
      id: 'dsp_8d',
      title: 'Audio Espacial 8D Orbital',
      category: 'DSP & Audio',
      icon: Radio,
      action: () => toggle8DAudio(),
      badge: is8DAudioActive ? 'Activo' : 'Inactivo',
    },
    {
      id: 'dsp_karaoke',
      title: 'Modo Karaoke / Pista Instrumental (Atenuar voz central)',
      category: 'DSP & Audio',
      icon: Mic,
      action: () => setVocalMode(vocalMode === 'karaoke' ? 'off' : 'karaoke'),
      badge: vocalMode === 'karaoke' ? 'Activo' : '',
    },
    {
      id: 'dsp_acappella',
      title: 'Modo A Capela (Aislar voz humana)',
      category: 'DSP & Audio',
      icon: Mic,
      action: () => setVocalMode(vocalMode === 'acappella' ? 'off' : 'acappella'),
      badge: vocalMode === 'acappella' ? 'Activo' : '',
    },
    {
      id: 'dsp_slowed',
      title: 'Velocidad Slowed + Cavern Reverb (0.85x)',
      category: 'DSP & Audio',
      icon: Headphones,
      action: () => setDspSpeedMode(dspSpeedMode === 'slowed' ? 'normal' : 'slowed'),
      badge: dspSpeedMode === 'slowed' ? 'Activo' : '',
    },
    {
      id: 'dsp_nightcore',
      title: 'Velocidad Nightcore / Fast Up-tempo (1.20x)',
      category: 'DSP & Audio',
      icon: Zap,
      action: () => setDspSpeedMode(dspSpeedMode === 'nightcore' ? 'normal' : 'nightcore'),
      badge: dspSpeedMode === 'nightcore' ? 'Activo' : '',
    },
    {
      id: 'dsp_mastering_club',
      title: 'Mastering Limiter: Punchy Club',
      category: 'DSP & Audio',
      icon: Gauge,
      action: () => setMasteringPreset('punchy_club'),
      badge: masteringPreset === 'punchy_club' ? 'Activo' : '',
    },
    {
      id: 'dsp_mastering_tape',
      title: 'Mastering Limiter: Warm Tape Glue',
      category: 'DSP & Audio',
      icon: Gauge,
      action: () => setMasteringPreset('warm_tape'),
      badge: masteringPreset === 'warm_tape' ? 'Activo' : '',
    },
    {
      id: 'dsp_harmonic_sync',
      title: 'Mezcla Armónica DJ Automática (BPM & Camelot Beat-Sync)',
      category: 'DSP & Audio',
      icon: Disc3,
      action: () => toggleHarmonicSync(),
      badge: isHarmonicSyncActive ? 'Activo' : 'Inactivo',
    },
    {
      id: 'dj_loop_a',
      title: 'DJ Looper: Fijar Punto de Inicio [A]',
      category: 'Control',
      icon: Bookmark,
      action: () => setLoopPointA(),
    },
    {
      id: 'dj_loop_b',
      title: 'DJ Looper: Fijar Punto de Fin [B] y Activar Bucle',
      category: 'Control',
      icon: Bookmark,
      action: () => setLoopPointB(),
    },
    {
      id: 'dj_loop_clear',
      title: 'DJ Looper: Limpiar / Salir del Bucle A-B',
      category: 'Control',
      icon: Bookmark,
      action: () => clearLoop(),
      badge: isLoopActive ? 'Bucle Activo' : '',
    },
    {
      id: 'dj_tape_stop',
      title: 'Freno de Vinilo Analógico (Tape Stop)',
      category: 'Control',
      icon: Disc3,
      action: () => AudioEngine.getInstance().triggerTapeStop(0.85),
    },
    {
      id: 'dj_scratch',
      title: 'Scratch Táctil DJ en Vivo',
      category: 'Control',
      icon: Disc3,
      action: () => AudioEngine.getInstance().triggerDjScratch(),
    },

    // Herramientas & Paneles
    {
      id: 'tool_wallpapers_studio',
      title: 'Aura Wallpaper & Atmosphere Studio (Fondos 4K y Shaders)',
      category: 'Herramientas',
      icon: Image,
      shortcut: 'W',
      action: () => {
        useWallpaperStore.getState().setPanelOpen(true);
        useWallpaperStore.getState().setActiveTab('gallery');
      },
      badge: '4K HDR',
    },
    {
      id: 'tool_wallpapers_upload',
      title: 'Subir Mi Propia Imagen / Foto de Fondo',
      category: 'Herramientas',
      icon: Image,
      action: () => {
        useWallpaperStore.getState().setPanelOpen(true);
        useWallpaperStore.getState().setActiveTab('upload');
      },
    },
    {
      id: 'tool_wallpapers_ai',
      title: 'Generar Fondo con IA (Minimalista, Ghibli, Synthwave)',
      category: 'Herramientas',
      icon: Image,
      action: () => {
        useWallpaperStore.getState().setPanelOpen(true);
        useWallpaperStore.getState().setActiveTab('generate');
      },
      badge: 'IA',
    },
    {
      id: 'tool_wallpapers_atmospheres',
      title: 'Efectos Atmosféricos (Lluvia, Estrellas, Atardecer, Ondas)',
      category: 'Herramientas',
      icon: Image,
      action: () => {
        useWallpaperStore.getState().setPanelOpen(true);
        useWallpaperStore.getState().setActiveTab('atmosphere');
      },
    },
    {
      id: 'tool_wallpapers_clear',
      title: 'Quitar Fondo / Restablecer Fondo Predeterminado',
      category: 'Herramientas',
      icon: Image,
      action: () => {
        useWallpaperStore.getState().clearWallpaper();
      },
    },
    {
      id: 'tool_lucid_wallpaper_sync',
      title: 'Combinar Colores Lúcidos con Fondo de Pantalla (Armonía Neón)',
      category: 'Herramientas',
      icon: Sparkles,
      action: () => {
        usePlayerStore.getState().combineWithWallpaper();
      },
      badge: 'Neón 4K',
    },
    {
      id: 'tool_eq',
      title: 'Abrir Ecualizador Paramétrico FabFilter Pro-Q',
      category: 'Herramientas',
      icon: Sliders,
      action: () => setEqualizerOpen(true),
    },
    {
      id: 'tool_stats',
      title: 'Ver Estadísticas de Escucha & Concentración',
      category: 'Herramientas',
      icon: Clock,
      action: () => setSessionStatsOpen(true),
    },
    {
      id: 'tool_pip',
      title: 'Ventana Flotante Picture-in-Picture (PiP)',
      category: 'Herramientas',
      icon: Tv,
      action: () => pictureInPictureService.togglePictureInPicture(),
    },
    {
      id: 'tool_library',
      title: 'Abrir Biblioteca Musical & Playlists',
      category: 'Herramientas',
      icon: Music,
      action: () => setSidebarOpen(true),
    },
    {
      id: 'tool_story_card',
      title: 'Crear Tarjeta Estética para Historias 9:16 (Instagram / TikTok)',
      category: 'Herramientas',
      icon: Sparkles,
      action: () => setStoryCardOpen(true),
    },
    {
      id: 'tool_infinite_radio',
      title: 'Radio Infinita / Smart Flow (Autoplay Armónico)',
      category: 'Herramientas',
      icon: Radio,
      action: () => toggleInfiniteRadio(),
      badge: isInfiniteRadioActive ? 'Activo' : 'Inactivo',
    },

    // Ambientes Lo-Fi
    {
      id: 'amb_cosmic',
      title: 'Alternar Cosmic 432 Hz Drone (Binaural Theta)',
      category: 'Ambientes Lo-Fi',
      icon: Waves,
      action: () => soundscapeEngine.toggleChannel('cosmic'),
    },
    {
      id: 'amb_vinyl',
      title: 'Alternar Vintage Vinyl Crackle (33 RPM)',
      category: 'Ambientes Lo-Fi',
      icon: Waves,
      action: () => soundscapeEngine.toggleChannel('vinyl'),
    },
    {
      id: 'amb_thunder',
      title: 'Alternar Thunderstorm & Wind (Tormenta)',
      category: 'Ambientes Lo-Fi',
      icon: Waves,
      action: () => soundscapeEngine.toggleChannel('thunder'),
    },
    {
      id: 'amb_forest',
      title: 'Alternar Forest Night (Brisa y Grillos)',
      category: 'Ambientes Lo-Fi',
      icon: Waves,
      action: () => soundscapeEngine.toggleChannel('forest'),
    },
    {
      id: 'amb_rain',
      title: 'Alternar Lluvia Suave en Ventana',
      category: 'Ambientes Lo-Fi',
      icon: Waves,
      action: () => soundscapeEngine.toggleChannel('rain'),
    },
    {
      id: 'amb_fire',
      title: 'Alternar Crepitar de Fogata Analógica',
      category: 'Ambientes Lo-Fi',
      icon: Waves,
      action: () => soundscapeEngine.toggleChannel('fire'),
    },
    {
      id: 'amb_cafe',
      title: 'Alternar Cafetería Nocturna',
      category: 'Ambientes Lo-Fi',
      icon: Waves,
      action: () => soundscapeEngine.toggleChannel('cafe'),
    },
    {
      id: 'amb_ocean',
      title: 'Alternar Olas del Mar Nocturnas',
      category: 'Ambientes Lo-Fi',
      icon: Waves,
      action: () => soundscapeEngine.toggleChannel('ocean'),
    },
    {
      id: 'amb_stop_all',
      title: 'Detener Todos los Ambientes Acústicos',
      category: 'Ambientes Lo-Fi',
      icon: Waves,
      action: () => soundscapeEngine.stopAll(),
    },

    // Visualizadores & Experiencia iOS / iBaila
    {
      id: 'aesthetic_coverflow',
      title: 'Abrir Cover Flow 3D de Carátulas (Atajo: C)',
      category: 'Visualizadores',
      icon: Layers,
      badge: '3D',
      action: () => useAestheticStore.getState().toggleCoverFlow(),
    },
    {
      id: 'aesthetic_edgelight',
      title: 'Cambiar Modo Edge Lighting 25 Nodos (Perímetro / Órbita / Pulso / Off)',
      category: 'Visualizadores',
      icon: ScanLine,
      badge: useAestheticStore.getState().edgeLightMode.toUpperCase(),
      action: () => useAestheticStore.getState().cycleEdgeLightMode(),
    },
    {
      id: 'aesthetic_living_art',
      title: 'Alternar Portada Viva en Movimiento (Living Album Backdrop)',
      category: 'Visualizadores',
      icon: Image,
      badge: useAestheticStore.getState().livingAlbumBackdrop ? 'ON' : undefined,
      action: () => useAestheticStore.getState().toggleLivingAlbumBackdrop(),
    },
    {
      id: 'aesthetic_lyrics_strip',
      title: 'Alternar Franja Flotante Cinética de Letras (Lyrics Strip)',
      category: 'Visualizadores',
      icon: AlignCenter,
      badge: useAestheticStore.getState().floatingLyricsStrip ? 'ON' : undefined,
      action: () => useAestheticStore.getState().toggleFloatingLyricsStrip(),
    },
    {
      id: 'viz_blob',
      title: 'Visualizador: Rainbow Void (2D Shaders)',
      category: 'Visualizadores',
      icon: Sparkles,
      action: () => setVisualizerMode('blob'),
      badge: visualizerMode === 'blob' ? 'Activo' : '',
    },
    {
      id: 'viz_synthwave',
      title: 'Visualizador: Synthwave 3D (Carretera Neón)',
      category: 'Visualizadores',
      icon: Grid,
      action: () => setVisualizerMode('synthwave'),
      badge: visualizerMode === 'synthwave' ? 'Activo' : '',
    },
    {
      id: 'viz_terrain',
      title: 'Visualizador: Terreno 3D Cyberpunk',
      category: 'Visualizadores',
      icon: Mountain,
      action: () => setVisualizerMode('terrain'),
      badge: visualizerMode === 'terrain' ? 'Activo' : '',
    },
    {
      id: 'filter_crt',
      title: 'Filtro Analógico: Scanlines CRT & Grano de Película',
      category: 'Visualizadores',
      icon: Tv,
      action: () => toggleRetroCrt(),
      badge: isRetroCrtActive ? 'Activo' : '',
    },
    {
      id: 'filter_ribbons',
      title: 'Cintas de Luz Fluidas (Audio Ribbons)',
      category: 'Visualizadores',
      icon: Sparkles,
      action: () => toggleAudioRibbons(),
      badge: showAudioRibbons ? 'Activo' : '',
    },
  ], [
    isUnderwaterActive,
    is8DAudioActive,
    dspSpeedMode,
    masteringPreset,
    isHarmonicSyncActive,
    isLoopActive,
    isInfiniteRadioActive,
    visualizerMode,
    isRetroCrtActive,
    showAudioRibbons,
    toggleUnderwater,
    toggle8DAudio,
    setDspSpeedMode,
    setMasteringPreset,
    toggleHarmonicSync,
    setLoopPointA,
    setLoopPointB,
    clearLoop,
    setEqualizerOpen,
    setSessionStatsOpen,
    setSidebarOpen,
    toggleInfiniteRadio,
    setVisualizerMode,
    toggleRetroCrt,
    toggleAudioRibbons,
  ]);

  const filtered = useMemo(() => {
    if (!query.trim()) return commands;
    const q = query.toLowerCase();
    return commands.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % Math.max(1, filtered.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filtered.length) % Math.max(1, filtered.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[selectedIndex]) {
        filtered[selectedIndex].action();
        setCommandPaletteOpen(false);
      }
    } else if (e.key === 'Escape') {
      setCommandPaletteOpen(false);
    }
  };

  useEffect(() => {
    if (listRef.current && filtered[selectedIndex]) {
      const activeEl = listRef.current.children[selectedIndex] as HTMLElement;
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex, filtered]);

  if (!isCommandPaletteOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[8vh] sm:pt-[12vh] px-3 sm:px-4 bg-black/55"
      onClick={() => setCommandPaletteOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Paleta universal de comandos Aura3D"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: -12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={IOS_SPRING.snappy}
        className="ios-glass-sheet rounded-[24px] w-full max-w-xl overflow-hidden flex flex-col font-sans text-sm z-10"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Spotlight Search Input Bar */}
        <div className="flex items-center gap-3 px-4 py-4 border-b border-white/[0.09] bg-white/[0.02]">
          <Search className="w-4 h-4 text-cyan-400 flex-shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-haspopup="listbox"
            aria-controls="command-palette-list"
            aria-autocomplete="list"
            aria-activedescendant={filtered[selectedIndex] ? `cmd-item-${filtered[selectedIndex].id}` : undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar comando, Cover Flow, Edge Light, DSP o escena..."
            className="flex-1 bg-transparent text-white placeholder-white/55 focus:outline-none text-[14px] font-medium tracking-tight"
            aria-label="Buscar comando o herramienta"
          />
          <kbd className="px-2 py-0.5 rounded-[7px] bg-white/[0.08] text-[11px] font-mono text-white/75 border border-white/15">
            ESC
          </kbd>
        </div>

        {/* Command Items List */}
        <div
          ref={listRef}
          id="command-palette-list"
          role="listbox"
          aria-label="Comandos disponibles"
          className="max-h-[380px] overflow-y-auto scrollbar-thin p-2 flex flex-col gap-1"
        >
          {filtered.length === 0 ? (
            <div className="py-4">
              <EmptyState
                icon={Search}
                title="Sin resultados"
                description={`No se encontraron herramientas o comandos que coincidan con "${query}".`}
              />
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon as React.ComponentType<{ className?: string }>;
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  id={`cmd-item-${item.id}`}
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    item.action();
                    setCommandPaletteOpen(false);
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`w-full min-h-[46px] flex items-center justify-between px-3 py-2 rounded-[14px] text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-white/[0.12] text-white border border-white/[0.18]'
                      : 'text-white/80 hover:bg-white/[0.06] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-[10px] flex items-center justify-center transition-colors flex-shrink-0 ${
                        isSelected ? 'bg-cyan-500/20 text-cyan-300' : 'bg-white/[0.07] text-white/70'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="truncate text-[13px] font-medium text-white">{item.title}</span>
                      <span className="text-[11px] text-white/55 tracking-wide font-mono">
                        {item.category}
                      </span>
                    </div>
                  </div>

                  {item.badge && (
                    <span className="text-[11px] font-mono font-semibold px-2.5 py-0.5 rounded-full bg-cyan-500/18 text-cyan-200 border border-cyan-400/30 flex-shrink-0 ml-2">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hint */}
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-white/[0.08] bg-white/[0.02] text-[11px] text-white/60 font-mono">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-white/10 text-white/90 rounded-[5px] border border-white/15">↑</kbd>
              <kbd className="px-1.5 py-0.5 bg-white/10 text-white/90 rounded-[5px] border border-white/15">↓</kbd> navegar
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-white/10 text-white/90 rounded-[5px] border border-white/15">↵</kbd> ejecutar
            </span>
          </div>
          <span className="tracking-wider uppercase text-[11px] text-white/55 font-medium">
            Aura3D Spotlight
          </span>
        </div>
      </motion.div>
    </div>
  );
};

export default UniversalCommandPalette;
