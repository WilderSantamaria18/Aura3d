import { useEffect, useCallback, useRef } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { useAestheticStore } from '../stores/aestheticStore';
import { useRecorderStore } from '../store/recorderStore';
import { useAudioPlayerActions } from './useAudioPlayer';
import { isSpotifyActiveSource } from '../utils/spotifyRouting';
import { useSpotifyActions } from './useSpotifyPlayer';
import { infiniteRadioService } from '../services/infiniteRadioService';
import { positionClock } from '../services/playbackClock';
import { appUpdaterService } from '../services/appUpdaterService';
import { glassAppearanceService } from '../services/glassAppearanceService';
import { openLinerSettingsModal } from '../services/linerNavigationEvents';
import { useMochyStore } from '../components/Mochy/mochyStore';

export const useKeyboardShortcuts = () => {
  // Sin suscripción al store: el estado se lee bajo demanda al pulsar la tecla (0 re-renders).
  const {
    togglePlayPause: engineTogglePlayPause,
    seek: engineSeek,
    playNext: engineNext,
    playPrevious: enginePrev,
  } = useAudioPlayerActions();
  const {
    togglePlayPause: spotifyTogglePlayPause,
    seek: spotifySeek,
    playNext: spotifyNext,
    playPrevious: spotifyPrev,
    setSpotifyShuffle,
    setSpotifyRepeat,
    toggleSpotifySaved,
  } = useSpotifyActions();

  const lastNonLyricsModeRef = useRef<'blob' | 'liquid_glass'>('blob');

  const dispatchActionImpl = useCallback(
    (action: string, payload?: number) => {
      const state = usePlayerStore.getState();
      const {
        visualizerMode,
        setVisualizerMode,
        isEqualizerOpen,
        setEqualizerOpen,
        setLyricsOpen,
        isSidebarOpen,
        setSidebarOpen,
        setShortcutsModalOpen,
        toggleShortcutsModal,
        setCommandPaletteOpen,
        isLucid,
        setIsLucid,
        autoMode,
        setAutoMode,
        toggleMute,
        toggleShuffle,
        repeatMode,
        setRepeatMode,
        currentTrack,
        toggleFavorite,
        toggleMiniPlayer,
        currentTime,
        duration,
        setCurrentTime,
      } = state;
      const spotifyActive = isSpotifyActiveSource(state);

      const seekToSec = (targetSec: number) => {
        const clamped = Math.max(0, Math.min(duration || 300, targetSec));
        if (spotifyActive) {
          void spotifySeek(Math.round(clamped * 1000));
        } else {
          engineSeek(clamped);
          setCurrentTime(clamped);
        }
      };

      const liveCurrentTime = () => {
        const clockSec = positionClock.nowSeconds();
        return Number.isFinite(clockSec) && clockSec > 0 ? clockSec : currentTime;
      };

      switch (action) {
        case 'TOGGLE_PLAY':
          if (spotifyActive) void spotifyTogglePlayPause();
          else engineTogglePlayPause();
          break;

        case 'NEXT_TRACK':
          if (spotifyActive) void spotifyNext();
          else engineNext();
          break;

        case 'PREV_TRACK':
          if (spotifyActive) void spotifyPrev();
          else enginePrev();
          break;

        case 'SEEK_FORWARD':
          seekToSec(liveCurrentTime() + (payload ?? 5));
          break;

        case 'SEEK_BACKWARD':
          seekToSec(liveCurrentTime() - (payload ?? 5));
          break;

        case 'SEEK_PERCENT':
          if (typeof payload === 'number' && duration > 0) {
            seekToSec(duration * payload);
          }
          break;

        case 'VOLUME_UP': {
          const currentVol = state.volume;
          const newVol = Math.max(0, Math.min(1, Math.round((currentVol + 0.05) * 100) / 100));
          state.setVolume(newVol);
          break;
        }

        case 'VOLUME_DOWN': {
          const currentVol = state.volume;
          const newVol = Math.max(0, Math.min(1, Math.round((currentVol - 0.05) * 100) / 100));
          state.setVolume(newVol);
          break;
        }

        case 'TOGGLE_MUTE':
          toggleMute();
          break;

        case 'TOGGLE_SHUFFLE': {
          const nextShuffled = state.shuffleMode !== 'smart';
          toggleShuffle();
          if (spotifyActive) {
            void setSpotifyShuffle(nextShuffled);
          }
          break;
        }

        case 'CYCLE_REPEAT': {
          const nextMode: 'off' | 'all' | 'one' =
            repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
          setRepeatMode(nextMode);
          if (spotifyActive) {
            void setSpotifyRepeat(nextMode);
          }
          break;
        }

        case 'TOGGLE_FAVORITE':
          if (currentTrack) {
            toggleFavorite(currentTrack);
            if (spotifyActive && currentTrack.spotifyUri) {
              void toggleSpotifySaved(currentTrack.spotifyUri);
            }
          }
          break;

        case 'START_RADIO':
          if (currentTrack) {
            void infiniteRadioService.startRadioFromTrack(currentTrack);
          }
          break;

        case 'CYCLE_VISUALIZER': {
          const modes = ['blob', 'liquid_glass'] as const;
          const currentIdx = modes.indexOf(visualizerMode as (typeof modes)[number]);
          const nextMode = modes[(currentIdx + 1) % modes.length];
          lastNonLyricsModeRef.current = nextMode;
          setVisualizerMode(nextMode);
          break;
        }

        case 'CYCLE_VOID_SHAPE': {
          const curated = ['fractal', 'wave', 'spectrum', 'geometry'] as const;
          const curIdx = curated.indexOf(state.blobShape as (typeof curated)[number]);
          const nextIdx = (curIdx + 1) % curated.length;
          state.setBlobShape(curated[nextIdx]);
          break;
        }

        case 'TOGGLE_FULLSCREEN':
          if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen?.().catch(() => {});
          } else {
            document.exitFullscreen?.().catch(() => {});
          }
          break;

        case 'TOGGLE_LYRICS':
          state.setLyricsOpen(!state.isLyricsOpen);
          break;

        case 'OPEN_COMMAND_PALETTE':
          setCommandPaletteOpen(true);
          break;

        case 'TOGGLE_SEARCH':
          toggleMiniPlayer();
          break;

        case 'TOGGLE_SIDEBAR':
          setSidebarOpen(!isSidebarOpen);
          break;

        case 'TOGGLE_COVER_FLOW': {
          const aes = useAestheticStore.getState();
          aes.setCoverFlowOpen(!aes.isCoverFlowOpen);
          break;
        }

        case 'OPEN_HELP':
          toggleShortcutsModal();
          break;

        case 'OPEN_SETTINGS':
          if (glassAppearanceService.get().uiStyle === 'liner') {
            openLinerSettingsModal();
          } else {
            const mochy = useMochyStore.getState();
            mochy.setSettingsOpen(!mochy.settingsOpen);
          }
          break;

        case 'TOGGLE_AIR_INSTRUMENTS': {
          const next = !state.isAirInstrumentsActive;
          state.setAirInstrumentsActive(next);
          if (next && !state.vrMode) {
            state.setVrTrackingMode('hands');
            state.setVrMode(true);
          }
          break;
        }

        case 'CLOSE_MODAL':
          setShortcutsModalOpen(false);
          useRecorderStore.getState().closeModal();
          setEqualizerOpen(false);
          setCommandPaletteOpen(false);
          setLyricsOpen(false);
          state.setVisualizerSettingsOpen?.(false);
          state.setBlobPanelOpen?.(false);
          state.setAdminModalOpen?.(false);
          state.setSidebarOpen?.(false);
          state.setVideoTheaterOpen?.(false);
          state.setMiniPlayerOpen?.(false);
          useAestheticStore.getState().setCoverFlowOpen(false);
          appUpdaterService.closeSheet();
          if (state.blobSettings?.isUiHidden) {
            state.updateBlobSettings({ isUiHidden: false });
          }
          break;

        case 'TOGGLE_THEATER':
          state.toggleVideoTheater();
          break;

        case 'TOGGLE_ZEN_MODE':
          state.toggleZenMode();
          break;

        case 'TOGGLE_UI_HIDDEN':
          state.updateBlobSettings({ isUiHidden: !state.blobSettings?.isUiHidden });
          break;

        case 'OPEN_RECORDER':
          useRecorderStore.getState().openModal('record');
          break;

        case 'OPEN_CARD_EDITOR':
          useRecorderStore.getState().openModal('cards');
          break;

        case 'TOGGLE_EQUALIZER':
          setEqualizerOpen(!isEqualizerOpen);
          break;

        case 'TOGGLE_AI_MODE':
          setAutoMode(!autoMode);
          break;

        case 'TOGGLE_LUCID':
          setIsLucid(!isLucid);
          break;

        default:
          break;
      }
    },
    [
      spotifyTogglePlayPause,
      engineTogglePlayPause,
      spotifyNext,
      engineNext,
      spotifyPrev,
      enginePrev,
      spotifySeek,
      engineSeek,
      setSpotifyShuffle,
      setSpotifyRepeat,
      toggleSpotifySaved,
    ]
  );

  const dispatchActionRef = useRef(dispatchActionImpl);
  useEffect(() => {
    dispatchActionRef.current = dispatchActionImpl;
  }, [dispatchActionImpl]);

  const dispatchAction = useCallback((action: string, payload?: number) => {
    dispatchActionRef.current(action, payload);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          Boolean(target.closest?.('[contenteditable="true"]')));

      // 1. Escape: cierra siempre el modal/panel activo incluso desde un input
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isInput) target.blur();
        dispatchAction('CLOSE_MODAL');
        return;
      }

      // 2. Guardia estricta para inputs de texto
      if (isInput) return;

      const isCmdOrCtrl = e.metaKey || e.ctrlKey;
      const lowerKey = e.key.toLowerCase();

      // 3. Combinaciones con Cmd / Ctrl
      if (isCmdOrCtrl) {
        if (lowerKey === 'k') {
          e.preventDefault();
          dispatchAction('OPEN_COMMAND_PALETTE');
          return;
        }
        if (e.key === ',') {
          e.preventDefault();
          dispatchAction('OPEN_SETTINGS');
          return;
        }
        if (e.shiftKey && lowerKey === 'c') {
          e.preventDefault();
          dispatchAction('OPEN_CARD_EDITOR');
          return;
        }
        if (e.shiftKey && lowerKey === 'a') {
          e.preventDefault();
          dispatchAction('TOGGLE_AI_MODE');
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          dispatchAction('NEXT_TRACK');
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          dispatchAction('PREV_TRACK');
          return;
        }
        return;
      }

      // 4. Ayuda (?) y Espacio (Play/Pause)
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        dispatchAction('OPEN_HELP');
        return;
      }

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        dispatchAction('TOGGLE_PLAY');
        return;
      }

      // 5. Flechas con Shift (Siguiente/Anterior pista) y sin Shift (Adelantar/Retroceder/Volumen)
      if (!e.altKey) {
        if (e.shiftKey && e.key === 'ArrowRight') {
          e.preventDefault();
          dispatchAction('NEXT_TRACK');
          return;
        }
        if (e.shiftKey && e.key === 'ArrowLeft') {
          e.preventDefault();
          dispatchAction('PREV_TRACK');
          return;
        }
        if (e.shiftKey && lowerKey === 'r') {
          e.preventDefault();
          dispatchAction('CYCLE_REPEAT');
          return;
        }
        if (!e.shiftKey) {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            dispatchAction('SEEK_FORWARD', 5);
            return;
          }
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            dispatchAction('SEEK_BACKWARD', 5);
            return;
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            dispatchAction('VOLUME_UP');
            return;
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            dispatchAction('VOLUME_DOWN');
            return;
          }
        }
      }

      // 6. Teclas numéricas 0–9 para saltar al 0%–90% de la pista (estilo YouTube)
      if (!e.altKey && !e.shiftKey && /^[0-9]$/.test(e.key)) {
        e.preventDefault();
        dispatchAction('SEEK_PERCENT', Number(e.key) / 10);
        return;
      }

      // 7. Atajos de una sola tecla sin modificadores
      if (!e.altKey && !e.shiftKey) {
        switch (lowerKey) {
          case 'k':
            e.preventDefault();
            dispatchAction('TOGGLE_PLAY');
            break;
          case 'n':
            e.preventDefault();
            dispatchAction('NEXT_TRACK');
            break;
          case 'p':
            e.preventDefault();
            dispatchAction('PREV_TRACK');
            break;
          case 'j':
            e.preventDefault();
            dispatchAction('SEEK_BACKWARD', 10);
            break;
          case ';':
          case '.':
            e.preventDefault();
            dispatchAction('SEEK_FORWARD', 10);
            break;
          case 's':
            e.preventDefault();
            dispatchAction('TOGGLE_SHUFFLE');
            break;
          case 'o':
            e.preventDefault();
            dispatchAction('CYCLE_REPEAT');
            break;
          case 'a':
            e.preventDefault();
            dispatchAction('TOGGLE_FAVORITE');
            break;
          case 'g':
            e.preventDefault();
            dispatchAction('START_RADIO');
            break;
          case '/':
            e.preventDefault();
            dispatchAction('TOGGLE_SEARCH');
            break;
          case 'q':
          case 'b':
            e.preventDefault();
            dispatchAction('TOGGLE_SIDEBAR');
            break;
          case 'c':
            e.preventDefault();
            dispatchAction('TOGGLE_COVER_FLOW');
            break;
          case 'h':
            e.preventDefault();
            dispatchAction('TOGGLE_UI_HIDDEN');
            break;
          case 'i':
            e.preventDefault();
            dispatchAction('TOGGLE_AIR_INSTRUMENTS');
            break;
          case 'v':
            e.preventDefault();
            dispatchAction('CYCLE_VISUALIZER');
            break;
          case 'w':
            e.preventDefault();
            dispatchAction('CYCLE_VOID_SHAPE');
            break;
          case 'f':
            e.preventDefault();
            dispatchAction('TOGGLE_FULLSCREEN');
            break;
          case 'l':
            e.preventDefault();
            dispatchAction('TOGGLE_LYRICS');
            break;
          case 'm':
            e.preventDefault();
            dispatchAction('TOGGLE_MUTE');
            break;
          case 'r':
            e.preventDefault();
            dispatchAction('OPEN_RECORDER');
            break;
          case 'e':
            e.preventDefault();
            dispatchAction('TOGGLE_EQUALIZER');
            break;
          case 'u':
            e.preventDefault();
            dispatchAction('TOGGLE_LUCID');
            break;
          case 't':
            e.preventDefault();
            dispatchAction('TOGGLE_THEATER');
            break;
          case 'z':
            e.preventDefault();
            dispatchAction('TOGGLE_ZEN_MODE');
            break;
          default:
            break;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    (window as Window & { __auraShortcutsReady?: boolean }).__auraShortcutsReady = true;
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      (window as Window & { __auraShortcutsReady?: boolean }).__auraShortcutsReady = false;
    };
  }, [dispatchAction]);
};
