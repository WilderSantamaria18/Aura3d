import React, { useCallback, useEffect } from 'react';
import { Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Repeat1, Heart, Disc3, Search, Layers } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { AudioEngine } from '../../services/audioEngine';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { VolumeControl } from './VolumeControl';
import { LiquifyCoverArt } from './LiquifyCoverArt';

/**
 * Controles de la cápsula inferior.
 * Rendimiento: selectores acotados (antes se suscribía al store entero y se re-renderizaba
 * con cualquier cambio) y estilos sin `backdrop-filter` propio por botón.
 */
export const Controls: React.FC = React.memo(() => {
  const {
    currentTrack,
    isPlaying,
    repeatMode,
    isShuffled,
    toggleShuffle,
    setRepeatMode,
    toggleFavorite,
    autoMode,
    autoPrimary,
    isLucid,
    lucidPrimary,
    isSpotifyConnected,
    isMiniPlayerOpen,
    toggleMiniPlayer,
    setSidebarOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      repeatMode: s.repeatMode,
      isShuffled: s.isShuffled,
      toggleShuffle: s.toggleShuffle,
      setRepeatMode: s.setRepeatMode,
      toggleFavorite: s.toggleFavorite,
      autoMode: s.autoMode,
      autoPrimary: s.autoPalette.primary,
      isLucid: s.isLucid,
      lucidPrimary: s.lucidTheme.primary,
      isSpotifyConnected: s.isSpotifyConnected,
      isMiniPlayerOpen: s.isMiniPlayerOpen,
      toggleMiniPlayer: s.toggleMiniPlayer,
      setSidebarOpen: s.setSidebarOpen,
    }))
  );
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });
  const palette = useChameleonPalette();
  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
  const toggleCoverFlow = useAestheticStore((s) => s.toggleCoverFlow);
  // Booleano: no depende de la identidad de la lista de favoritos
  const isFav = usePlayerStore((s) => (s.currentTrack ? s.favorites.some((t) => t.id === s.currentTrack!.id) : false));

  const { togglePlayPause: engineTogglePlayPause, playNext: enginePlayNext, playPrevious: enginePlayPrevious } = useAudioPlayerActions();
  const {
    togglePlayPause: spotifyTogglePlayPause,
    playNext: spotifyPlayNext,
    playPrevious: spotifyPlayPrevious,
    setSpotifyShuffle,
    setSpotifyRepeat,
    spotifySavedTrackIds,
    checkSpotifySaved,
    toggleSpotifySaved,
  } = useSpotifyPlayer();

  const spotifyCleanTrackId = currentTrack?.spotifyUri
    ? currentTrack.spotifyUri.replace(/^spotify:track:/, '').replace(/[^a-zA-Z0-9]/g, '')
    : '';

  useEffect(() => {
    if (spotifyActive && currentTrack?.spotifyUri) {
      void checkSpotifySaved(currentTrack.spotifyUri);
    }
  }, [spotifyActive, currentTrack?.spotifyUri, checkSpotifySaved]);

  const isHeartActive = spotifyActive && spotifyCleanTrackId
    ? Boolean(spotifySavedTrackIds[spotifyCleanTrackId] ?? isFav)
    : isFav;

  const handleToggleHeart = useCallback(() => {
    if (!currentTrack) return;
    toggleFavorite(currentTrack);
    if (spotifyActive && currentTrack.spotifyUri) {
      void toggleSpotifySaved(currentTrack.spotifyUri);
    }
  }, [currentTrack, toggleFavorite, spotifyActive, toggleSpotifySaved]);

  const handleToggleShuffle = useCallback(() => {
    const nextState = !isShuffled;
    toggleShuffle();
    if (spotifyActive) {
      void setSpotifyShuffle(nextState);
    }
  }, [isShuffled, toggleShuffle, spotifyActive, setSpotifyShuffle]);

  const handlePlayPause = useCallback(() => {
    if (spotifyActive) spotifyTogglePlayPause();
    else engineTogglePlayPause();
  }, [spotifyActive, spotifyTogglePlayPause, engineTogglePlayPause]);

  const handleNext = useCallback(() => {
    if (spotifyActive) spotifyPlayNext();
    else enginePlayNext();
  }, [spotifyActive, spotifyPlayNext, enginePlayNext]);

  const handlePrevious = useCallback(() => {
    if (spotifyActive) spotifyPlayPrevious();
    else enginePlayPrevious();
  }, [spotifyActive, spotifyPlayPrevious, enginePlayPrevious]);

  const cycleRepeat = useCallback(() => {
    const nextMode: 'off' | 'all' | 'one' =
      repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
    setRepeatMode(nextMode);
    if (spotifyActive) {
      void setSpotifyRepeat(nextMode);
    }
  }, [repeatMode, setRepeatMode, spotifyActive, setSpotifyRepeat]);

  const handleToggleMiniPlayer = useCallback(() => {
    if (!isMiniPlayerOpen) {
      setSidebarOpen(false);
    }
    toggleMiniPlayer();
  }, [isMiniPlayerOpen, setSidebarOpen, toggleMiniPlayer]);

  const handleVinylTapeStop = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      const engine = AudioEngine.getInstance();
      if (e.shiftKey) {
        engine.triggerDjScratch();
        return;
      }
      if (isPlaying) engine.triggerTapeStop(0.85);
      else engine.triggerTapeStart(0.55);
    },
    [isPlaying]
  );

  const playGlow = isLucid ? lucidPrimary : autoMode ? autoPrimary : palette.primary || '#ffffff';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 w-full select-none">
      {/* Pista actual */}
      <div className="flex items-center gap-2.5 min-w-0">
        <LiquifyCoverArt
          trackKey={currentTrack?.spotifyUri || currentTrack?.id || 'idle'}
          coverUrl={currentTrack?.coverUrl}
          alt={currentTrack?.title || 'Sin pista seleccionada'}
          isPlaying={isPlaying}
          allowVinyl={true}
          showTonearm={false}
          roundedClass="rounded-[12px]"
          className="w-10 h-10 dock-cover"
          iconSizeClass="w-4 h-4"
        />

        <div className="flex-1 min-w-0">
          <h4 className="font-aesthetic text-white text-[13.5px] sm:text-[14.5px] truncate leading-tight">
            {currentTrack ? currentTrack.title : 'Sin pista seleccionada'}
          </h4>
          <p className="font-editorial-serif italic text-white/70 text-[14px] truncate mt-0.5 leading-tight">
            {currentTrack ? currentTrack.artist : 'Aura3D Engine'}
          </p>
        </div>

        {currentTrack && (
          <button
            onClick={handleToggleHeart}
            className={`dock-btn w-8 h-8 flex-shrink-0 ${isHeartActive ? 'text-rose-400' : 'text-white/55 hover:text-white'}`}
            title={isHeartActive ? 'Quitar de favoritos' : 'Agregar a favoritos'}
            aria-label={isHeartActive ? 'Quitar de favoritos' : 'Agregar a favoritos'}
            aria-pressed={isHeartActive}
          >
            <Heart className={`w-3.5 h-3.5 ${isHeartActive ? 'fill-rose-400' : ''}`} />
          </button>
        )}

        {/* Móvil: volumen, Cover Flow y consola */}
        <div className="flex sm:hidden items-center gap-1 shrink-0">
          <VolumeControl />
          <button
            type="button"
            onClick={toggleCoverFlow}
            className={`dock-btn w-8 h-8 ${isCoverFlowOpen ? 'is-active' : 'text-white/60 hover:text-white'}`}
            aria-label="Cover Flow 3D"
            aria-pressed={isCoverFlowOpen}
          >
            <Layers className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleMiniPlayer}
            className={`dock-btn w-8 h-8 ${isMiniPlayerOpen ? 'is-active' : 'text-white/60 hover:text-white'}`}
            title={isMiniPlayerOpen ? 'Cerrar buscador de YouTube' : 'Buscar canciones en YouTube'}
            aria-label="Consola MiniPlayer"
            aria-pressed={isMiniPlayerOpen}
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Transporte */}
      <div className="flex items-center justify-center gap-1.5 sm:gap-2">
        <button
          onClick={handleToggleShuffle}
          className={`dock-btn w-8 h-8 ${isShuffled ? 'is-active' : 'text-white/60 hover:text-white'}`}
          title={isShuffled ? 'Desactivar Aleatorio (S)' : 'Activar Aleatorio (S)'}
          aria-label={isShuffled ? 'Desactivar modo aleatorio' : 'Activar modo aleatorio'}
          aria-pressed={isShuffled}
        >
          <Shuffle className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={handlePrevious}
          className="dock-btn w-9 h-9 text-white/85 hover:text-white"
          title="Canción Anterior (Shift+←)"
          aria-label="Canción anterior"
        >
          <SkipBack className="w-4 h-4 fill-current" />
        </button>

        <button
          type="button"
          onClick={handlePlayPause}
          className="dock-play w-11 h-11 rounded-full flex items-center justify-center flex-shrink-0 cursor-pointer"
          style={{ ['--dock-play-glow' as string]: `${playGlow}66` }}
          title={isPlaying ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'}
          aria-label={isPlaying ? 'Pausar reproducción' : 'Iniciar reproducción'}
        >
          {isPlaying ? <Pause className="w-4.5 h-4.5 fill-current text-[#05080f]" /> : <Play className="w-4.5 h-4.5 fill-current text-[#05080f] translate-x-0.5" />}
        </button>

        <button
          onClick={handleNext}
          className="dock-btn w-9 h-9 text-white/85 hover:text-white"
          title="Siguiente Canción (Shift+→)"
          aria-label="Siguiente canción"
        >
          <SkipForward className="w-4 h-4 fill-current" />
        </button>

        <button
          onClick={cycleRepeat}
          className={`dock-btn w-8 h-8 ${repeatMode !== 'off' ? 'is-active' : 'text-white/60 hover:text-white'}`}
          title={`Repetición: ${repeatMode} (R)`}
          aria-label={`Modo de repetición actual: ${repeatMode}. Clic para cambiar.`}
          aria-pressed={repeatMode !== 'off'}
        >
          {repeatMode === 'one' ? <Repeat1 className="w-3.5 h-3.5" /> : <Repeat className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Volumen, freno de vinilo y consola */}
      <div className="hidden sm:flex justify-end items-center gap-2">
        <button
          onClick={handleVinylTapeStop}
          onDoubleClick={(e) => {
            e.stopPropagation();
            AudioEngine.getInstance().triggerDjScratch();
          }}
          className={`dock-btn w-8 h-8 ${isPlaying ? 'text-amber-400' : 'text-white/55 hover:text-white'}`}
          title="Freno de Vinilo (Tape Stop) • Doble clic / Shift+Clic: Scratch DJ"
          aria-label="Freno de vinilo analógico"
        >
          <Disc3 className={`w-3.5 h-3.5 ${isPlaying ? 'animate-[spin_4s_linear_infinite]' : ''}`} />
        </button>
        <VolumeControl compact />
        <button
          onClick={toggleCoverFlow}
          className={`dock-btn w-8 h-8 ${isCoverFlowOpen ? 'is-active' : 'text-white/55 hover:text-white'}`}
          title="Cover Flow 3D (Atajo: C)"
          aria-label="Cover Flow 3D"
          aria-pressed={isCoverFlowOpen}
        >
          <Layers className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleToggleMiniPlayer}
          className={`dock-btn w-8 h-8 ${isMiniPlayerOpen ? 'is-active' : 'text-white/60 hover:text-white'}`}
          title={isMiniPlayerOpen ? 'Cerrar buscador de YouTube' : 'Buscar canciones en YouTube'}
          aria-label="Consola MiniPlayer"
          aria-pressed={isMiniPlayerOpen}
        >
          <Search className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});

Controls.displayName = 'Controls';
