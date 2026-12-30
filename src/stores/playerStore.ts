import { create } from 'zustand';
import { usePlaybackClockStore } from './playbackClockStore';
import type {
  Track,
  Playlist,
  VisualizerShape,
  ReverbPreset,
  MasteringLimiterPreset,
  VocalMode,
  RomanizationMode,
} from '../types/audio';
import { LUCID_THEMES, PROFESSIONAL_PALETTES, createLucidTheme } from '../types/audio';
import { StorageService, DEFAULT_BLOB_SETTINGS } from '../services/storageService';
import { glassAppearanceService } from '../services/glassAppearanceService';
import { DEFAULT_EQ_BANDS, audioEngine } from '../services/audioEngine';
import { effectiveTier } from '../utils/adaptiveQuality';
import {
  createTrackFromYouTubeCandidate,
  replaceResolvedFavorite,
  resolveSavedTrackCandidate,
} from '../utils/savedTrackPlayback';
import { camelotWheelService } from '../services/camelotWheelService';
import { offlineAudioCache } from '../services/offlineAudioCache';
import { buildSessionSnapshotFromState, sessionRestoreService } from '../services/sessionRestoreService';
import { positionClock } from '../services/playbackClock';

import type {
  PlayerState,
  DjCrossfadeCurve,
  MusicPlatform,
  ActivePlaybackSource,
  PlatformSession,
} from './playerStore.types';
import { DEFAULT_KAWARP_SETTINGS, DEFAULT_LENIS_SETTINGS } from './playerStore.types';

// Se reexportan desde aquí: el resto de la app ya importa estos nombres de playerStore
export * from './playerStore.types';

let lastNextTrackTimestamp = 0;
let lastPrevTrackTimestamp = 0;
let preShuffleQueueBackup: Track[] | null = null;

// Cola de la sesión anterior (solo pistas reproducibles tras recargar: YouTube y radio)
const restoredQueue = StorageService.getQueue();

const isSpotifyTrack = (track?: Track | null): boolean => track?.sourceType === 'spotify';

const getPlatformForTrack = (track?: Track | null): MusicPlatform =>
  isSpotifyTrack(track) ? 'spotify' : 'youtube';

const getSourceForTrack = (track?: Track | null): ActivePlaybackSource => {
  if (!track) return 'youtube';
  if (track.sourceType === 'spotify') return 'spotify';
  if (track.sourceType === 'local' || track.file) return 'local';
  return 'youtube';
};

const filterQueueForPlatform = (tracks: Track[], platform: MusicPlatform): Track[] =>
  tracks.filter((t) => (platform === 'spotify' ? isSpotifyTrack(t) : !isSpotifyTrack(t)));

const buildSessionSnapshot = (
  tracks: Track[],
  queueIndex: number,
  currentTrack: Track | null,
  platform: MusicPlatform
): PlatformSession => {
  const pureQueue = filterQueueForPlatform(tracks, platform);
  const pureCurrent =
    currentTrack && getPlatformForTrack(currentTrack) === platform ? currentTrack : null;
  let safeIndex = 0;
  if (pureQueue.length > 0) {
    if (pureCurrent) {
      const idx = pureQueue.findIndex(
        (t) =>
          t.id === pureCurrent.id ||
          (Boolean(pureCurrent.spotifyUri) && t.spotifyUri === pureCurrent.spotifyUri)
      );
      safeIndex = idx >= 0 ? idx : Math.min(Math.max(0, queueIndex), pureQueue.length - 1);
    } else {
      safeIndex = Math.min(Math.max(0, queueIndex), pureQueue.length - 1);
    }
  }
  return {
    queue: pureQueue,
    queueIndex: safeIndex,
    currentTrack: pureCurrent,
  };
};

const initialYoutubeQueue = filterQueueForPlatform(restoredQueue.tracks, 'youtube');
const initialYoutubeIndex =
  initialYoutubeQueue.length > 0
    ? Math.min(Math.max(0, restoredQueue.index), initialYoutubeQueue.length - 1)
    : 0;

import { lyricsOutputDelayService } from '../services/lyricsOutputDelayService';

function getSavedLyricsOffset(trackId?: string): number {
  if (trackId) {
    try {
      const val = localStorage.getItem(`aura3d_lyrics_offset_${trackId}`);
      if (val !== null) return parseFloat(val) || 0;
    } catch {
      /* ignorar */
    }
  }
  return lyricsOutputDelayService.getOffsetForDevice();
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  analyser: null,
  audioContext: null,
  userInteracting: false,

  hasStarted: false,
  isTransitioning: false,
  isSpotifyConnected: false,
  audioError: null,
  spotifyBpm: 124,
  spotifyEnergy: 0.85,
  spotifyDanceability: 0.75,
  spotifySyncTimestamp: 0,
  spotifyProgressMs: 0,

  isLucid: false,
  lucidPrimaryColor: StorageService.getLucidPrimaryColor(),
  lucidSecondaryColor: StorageService.getLucidSecondaryColor(),
  customLucidThemes: StorageService.getCustomLucidThemes(),
  lucidTheme: (() => {
    const p = StorageService.getLucidPrimaryColor();
    const s = StorageService.getLucidSecondaryColor();
    const matched = LUCID_THEMES.find((t) => t.primary.toLowerCase() === p.toLowerCase());
    return matched || createLucidTheme(p, s, 'Personalizado', 'custom');
  })(),

  // VR Gesture Mode & Full Body Dance Pose
  vrMode: false,
  vrTrackingMode: 'body',
  handLandmarks: null,
  handGesture: null,
  handRotation: { x: 0, y: 0 },
  handSensitivity: 1.0,
  poseLandmarks: null,
  poseVelocity: 0,
  rightHandPos: null,
  leftHandPos: null,
  headPos: null,

  // 3D Air Virtual Instruments & Spatial Camera Studio
  isCameraStudioOpen: false,
  isAirInstrumentsActive: false,
  airInstrumentType: 'synth',
  airSynthScale: 'pentatonic_minor',
  lastTriggeredNote: null,
  multiHandLandmarks: null,

  currentPaletteIndex: 0,

  activeMusicPlatform: 'youtube' as MusicPlatform,
  activeSource: 'youtube' as ActivePlaybackSource,
  youtubeSession: {
    queue: initialYoutubeQueue,
    queueIndex: initialYoutubeIndex,
    currentTrack: null,
  },
  spotifySession: {
    queue: [],
    queueIndex: 0,
    currentTrack: null,
  },
  currentTrack: null,
  queue: initialYoutubeQueue,
  queueIndex: initialYoutubeIndex,
  favorites: StorageService.getFavorites(),
  playlists: StorageService.getPlaylists(),
  isPlaylistsHydrated: false,

  isPlaying: false,
  playbackStatus: 'idle',
  playbackMessage: null,
  activePlaybackBackend: null,
  isSpotifyYouTubeFallback: false,
  playbackGen: 0,
  spotifyConnectMode: 'idle',
  spotifyActiveDeviceId: null,
  spotifyActiveDeviceName: null,
  spotifyFallbackReason: null,
  currentTime: 0,
  duration: 0,
  volume: StorageService.getVolume(),
  isMuted: false,
  previousVolume: 0.85,
  isAudioUnlocked: false,
  repeatMode: 'off',
  isShuffled: false,
  shuffleMode: 'off',
  shuffleHistory: [],
  crossfadeDuration: 3,
  isCrossfadeActive: true,
  djCrossfadeCurve: 'bass_swap' as DjCrossfadeCurve,
  isBeatmatchEnabled: true,
  isBassSwapEnabled: true,
  isDjModalOpen: false,
  manualCrossfader: 0,
  isDjTransitioning: false,

  is8DAudioActive: false,
  eightDSpeed: 0.18,
  reverbPreset: 'off' as ReverbPreset,
  isRgbGlitchActive: false,
  sleepTimerMinutes: 0,
  sleepTimerRemainingSec: 0,
  threeBandEQ: { bass: 0, mids: 0, treble: 0 },

  // Retro CRT & Ribbons & Audio DSP
  isRetroCrtActive: false,
  showAudioRibbons: true,
  isLyrics3DActive: true,
  isUnderwaterActive: false,
  dspSpeedMode: 'normal',
  binauralMode: 'off',
  masteringPreset: 'off' as MasteringLimiterPreset,
  isLoudnessNormalizationActive: false,
  vocalMode: 'off',
  isStoryCardOpen: false,

  // DJ Looper A-B & Cues
  loopA: null,
  loopB: null,
  isLoopActive: false,
  cuePoints: [0, 0, 0],

  // Harmonic Sync & Infinite Radio
  isHarmonicSyncActive: true,
  isInfiniteRadioActive: true,
  useHistoryForQueueRecommendations: StorageService.getUseHistoryForQueueRecommendations(),

  // Panels
  isCommandPaletteOpen: false,
  isSessionStatsOpen: false,

  visualizerMode: StorageService.getVisualizerMode(),
  visualizerShape: StorageService.getSphereShape(),
  waveEffectMode: StorageService.getSphereWaveMode(),
  waveEffectIntensity: StorageService.getSphereWaveIntensity(),
  bassBoomThreshold: StorageService.getSphereBassBoomThreshold(),
  bassBoomIntensity: StorageService.getSphereBassBoomIntensity(),

  // Sphere 3D Isolated Config
  sphereShape: StorageService.getSphereShape(),
  sphereWaveMode: StorageService.getSphereWaveMode(),
  sphereWaveIntensity: StorageService.getSphereWaveIntensity(),
  sphereBassBoomThreshold: StorageService.getSphereBassBoomThreshold(),
  sphereBassBoomIntensity: StorageService.getSphereBassBoomIntensity(),

  // Blob 2D Isolated Config
  blobShape: StorageService.getBlobShape(),
  blobWaveMode: StorageService.getBlobWaveMode(),
  blobWaveIntensity: StorageService.getBlobWaveIntensity(),
  blobBassBoomThreshold: StorageService.getBlobBassBoomThreshold(),
  blobBassBoomIntensity: StorageService.getBlobBassBoomIntensity(),
  blobScale: 0.5,
  autoMode: false,
  dynamicColor: '#00f2fe',
  baseColorHue: 180,
  autoSensitivity: 1.0,
  autoPalette: {
    primary: '#00f2fe',
    secondary: '#00f2fe',
    tertiary: '#00f2fe',
    accent: '#00f2fe',
    glow: 'rgba(0, 242, 254, 0.6)',
    bg: 'radial-gradient(circle at 30% 30%, rgba(0, 242, 254, 0.2) 0%, #03050c 80%, #000000 100%)',
  },
  autoFeedbackToast: false,
  autoNotification: null,
  cameraPreset: 'front',
  isMicActive: false,
  showFrequencyBars: false,
  sphereOpacity: 0.9,
  sphereScale: StorageService.getSphereScale() || 1.0,
  rainbowScale: 0.5,
  linkScales: false,
  sphereRadius: StorageService.getSphereScale() || 1.0,
  musicSensitivity: StorageService.getMusicSensitivity(),
  audioSpeed: StorageService.getMusicSensitivity(),

  blobSettings: StorageService.getBlobSettings(),
  isBlobPanelOpen: false,
  isVisualizerSettingsOpen: false,

  isEqualizerOpen: false,
  isLyricsOpen: false,
  isImmersiveMode: false,
  isSidebarOpen: false,
  isKaraokeFullscreen: false,
  isNowPlayingExpanded: true,
  isMiniPlayerOpen: false,
  isVideoTheaterOpen: false,
  isAudioIntelligenceHudOpen: false,
  audioIntelligenceHudView: 'multi',
  isZenMode: false,

  // ─── Lyrics Evolution V2 Initial State ───
  lyricsPanelState: 'expanded',
  isLyricsFullscreen: false,
  romanizationMode: (() => {
    try {
      return (localStorage.getItem('aura3d_romanization_mode') as RomanizationMode) || 'off';
    } catch {
      return 'off';
    }
  })(),
  kawarpSettings: (() => {
    try {
      const saved = localStorage.getItem('aura3d_kawarp_settings');
      return saved ? { ...DEFAULT_KAWARP_SETTINGS, ...JSON.parse(saved) } : DEFAULT_KAWARP_SETTINGS;
    } catch {
      return DEFAULT_KAWARP_SETTINGS;
    }
  })(),
  lenisSettings: (() => {
    try {
      const saved = localStorage.getItem('aura3d_lenis_settings');
      return saved ? { ...DEFAULT_LENIS_SETTINGS, ...JSON.parse(saved) } : DEFAULT_LENIS_SETTINGS;
    } catch {
      return DEFAULT_LENIS_SETTINGS;
    }
  })(),
  dominantColors: null,
  lyricsHideDelay: (() => {
    try {
      const saved = localStorage.getItem('aura3d_lyrics_hide_delay');
      return saved ? parseInt(saved, 10) || 3000 : 3000;
    } catch {
      return 3000;
    }
  })(),
  lyricsAutoScroll: (() => {
    try {
      const saved = localStorage.getItem('aura3d_lyrics_auto_scroll');
      return saved !== null ? saved === 'true' : true;
    } catch {
      return true;
    }
  })(),
  lyricsOffset: 0,

  // Studio Capture & Framing Suite
  isCaptureStudioOpen: false,
  captureAspectRatio: '16:9',
  isFramingGuideActive: false,
  captureQuality: '1080p',
  captureSourceMode: 'direct_canvas',

  eqBands: StorageService.getEqBands() || DEFAULT_EQ_BANDS,

  // Gamification & Real-Time Stats
  intensityScore: 0,
  sessionHighScore: StorageService.getHighScore(),
  totalListeningTime: StorageService.getTotalListeningTime(),
  sessionDuration: 0,
  detectedGenre: 'Detectando...',
  genreConfidence: 0.85,
  isAdminModalOpen: false,
  isProfileModalOpen: false,
  isSysReqModalOpen: false,
  performanceTier: 'high',
  autoQuality: StorageService.getAutoQuality(),
  autoTierCap: 'high',
  effectiveTier: 'high', // Rendimiento siempre en Alto al iniciar; ajustable en vivo durante la sesión
  mouseEffectsEnabled: StorageService.getMouseEffectsEnabled(),
  userProfile: {
    id: 'usr_guest',
    username: 'Invitado',
    role: 'guest',
    isGuest: true,
    genres: ['Electrónica / EDM'],
  },
  isShortcutsModalOpen: false,
  isPresetsModalOpen: false,
  setPresetsModalOpen: (isPresetsModalOpen) => set({ isPresetsModalOpen }),
  togglePresetsModal: () => set((state) => ({ isPresetsModalOpen: !state.isPresetsModalOpen })),
  bpm: 0,
  isBeatPulse: false,
  isUiIdle: false,
  setIsUiIdle: (isUiIdle) => set({ isUiIdle }),

  setProfileModalOpen: (isProfileModalOpen) => set({ isProfileModalOpen }),
  toggleProfileModal: () => set((state) => ({ isProfileModalOpen: !state.isProfileModalOpen })),
  setSysReqModalOpen: (isSysReqModalOpen) => set({ isSysReqModalOpen }),
  toggleSysReqModal: () => set((state) => ({ isSysReqModalOpen: !state.isSysReqModalOpen })),
  // Si el usuario elige un nivel a mano, el tope automático se reinicia: su decisión manda y, si el
  // equipo sigue sin dar abasto, el modo automático volverá a bajarlo por sí solo.
  setPerformanceTier: (performanceTier) => {
    StorageService.savePerformanceTier(performanceTier);
    const mappedProfile =
      performanceTier === 'eco' ? 'performance' : performanceTier === 'medium' ? 'balanced' : 'quality';
    if (glassAppearanceService.get().profile !== mappedProfile) {
      glassAppearanceService.setProfile(mappedProfile);
    }
    set((state) => ({
      performanceTier,
      autoTierCap: 'high',
      effectiveTier: effectiveTier(performanceTier, 'high', state.autoQuality),
    }));
  },
  cyclePerformanceTier: () => {
    const current = get().performanceTier;
    const next: 'high' | 'medium' | 'eco' =
      current === 'high' ? 'medium' : current === 'medium' ? 'eco' : 'high';
    StorageService.savePerformanceTier(next);
    const mappedProfile =
      next === 'eco' ? 'performance' : next === 'medium' ? 'balanced' : 'quality';
    if (glassAppearanceService.get().profile !== mappedProfile) {
      glassAppearanceService.setProfile(mappedProfile);
    }
    set((state) => ({
      performanceTier: next,
      autoTierCap: 'high',
      effectiveTier: effectiveTier(next, 'high', state.autoQuality),
    }));
  },
  setAutoQuality: (autoQuality) => {
    StorageService.saveAutoQuality(autoQuality);
    // Al activar o desactivar se parte de cero: sin tope automático heredado
    set((state) => ({
      autoQuality,
      autoTierCap: 'high',
      effectiveTier: effectiveTier(state.performanceTier, 'high', autoQuality),
    }));
  },
  setAutoTierCap: (autoTierCap) =>
    set((state) => ({
      autoTierCap,
      effectiveTier: effectiveTier(state.performanceTier, autoTierCap, state.autoQuality),
    })),
  setMouseEffectsEnabled: (mouseEffectsEnabled) => {
    StorageService.saveMouseEffectsEnabled(mouseEffectsEnabled);
    set({ mouseEffectsEnabled });
  },
  toggleMouseEffects: () => {
    const next = !get().mouseEffectsEnabled;
    StorageService.saveMouseEffectsEnabled(next);
    set({ mouseEffectsEnabled: next });
  },
  setUserProfile: (userProfile) => set({ userProfile }),

  setHasStarted: (hasStarted) => set({ hasStarted }),
  setIsTransitioning: (isTransitioning) => set({ isTransitioning }),
  setIsLucid: (isLucid) => set({ isLucid }),
  toggleLucidMode: () => set((state) => ({ isLucid: !state.isLucid })),

  setLucidTheme: (lucidTheme) => {
    StorageService.saveLucidPrimaryColor(lucidTheme.primary);
    StorageService.saveLucidSecondaryColor(lucidTheme.secondary);
    set({
      lucidTheme,
      lucidPrimaryColor: lucidTheme.primary,
      lucidSecondaryColor: lucidTheme.secondary,
      isLucid: true,
    });
  },
  setLucidPrimaryColor: (color) => {
    StorageService.saveLucidPrimaryColor(color);
    set((state) => {
      const updatedTheme = createLucidTheme(
        color,
        state.lucidSecondaryColor,
        'Personalizado',
        'custom'
      );
      return {
        lucidPrimaryColor: color,
        lucidTheme: updatedTheme,
        isLucid: true,
      };
    });
  },
  setLucidSecondaryColor: (color) => {
    StorageService.saveLucidSecondaryColor(color);
    set((state) => {
      const updatedTheme = createLucidTheme(
        state.lucidPrimaryColor,
        color,
        'Personalizado',
        'custom'
      );
      return {
        lucidSecondaryColor: color,
        lucidTheme: updatedTheme,
        isLucid: true,
      };
    });
  },
  cycleLucidTheme: () => {
    const { lucidTheme } = get();
    const currentIndex = LUCID_THEMES.findIndex((t) => t.id === lucidTheme.id);
    const nextIndex = (currentIndex + 1) % LUCID_THEMES.length;
    const nextTheme = LUCID_THEMES[nextIndex];
    StorageService.saveLucidPrimaryColor(nextTheme.primary);
    StorageService.saveLucidSecondaryColor(nextTheme.secondary);
    set({
      lucidTheme: nextTheme,
      lucidPrimaryColor: nextTheme.primary,
      lucidSecondaryColor: nextTheme.secondary,
      isLucid: true,
    });
  },
  saveCustomLucidTheme: (name?: string, primary?: string, secondary?: string) => {
    const { lucidPrimaryColor, lucidSecondaryColor, customLucidThemes } = get();
    const p = primary || lucidPrimaryColor;
    const s = secondary || lucidSecondaryColor;
    const themeName = name?.trim() || `Mi Tema ${customLucidThemes.length + 1}`;
    const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newTheme = createLucidTheme(p, s, themeName, id);
    const updated = [newTheme, ...customLucidThemes.filter((t) => t.id !== id)];
    StorageService.saveCustomLucidThemes(updated);
    set({
      customLucidThemes: updated,
      lucidTheme: newTheme,
      lucidPrimaryColor: p,
      lucidSecondaryColor: s,
      isLucid: true,
    });
    StorageService.saveLucidPrimaryColor(p);
    StorageService.saveLucidSecondaryColor(s);
    return newTheme;
  },
  deleteCustomLucidTheme: (id: string) => {
    const { customLucidThemes, lucidTheme } = get();
    const updated = customLucidThemes.filter((t) => t.id !== id);
    StorageService.saveCustomLucidThemes(updated);
    if (lucidTheme.id === id) {
      const fallback = LUCID_THEMES[0];
      set({
        customLucidThemes: updated,
        lucidTheme: fallback,
        lucidPrimaryColor: fallback.primary,
        lucidSecondaryColor: fallback.secondary,
      });
      StorageService.saveLucidPrimaryColor(fallback.primary);
      StorageService.saveLucidSecondaryColor(fallback.secondary);
    } else {
      set({ customLucidThemes: updated });
    }
  },
  setVrMode: (vrMode) => set({ vrMode }),
  toggleVrMode: () => set((state) => ({ vrMode: !state.vrMode })),
  setVrTrackingMode: (vrTrackingMode) => set({ vrTrackingMode }),
  setHandLandmarks: (handLandmarks) => set({ handLandmarks }),
  setHandGesture: (handGesture) => set({ handGesture }),
  setHandRotation: (handRotation) => set({ handRotation }),
  setHandSensitivity: (handSensitivity) => set({ handSensitivity }),
  setPoseLandmarks: (poseLandmarks) => set({ poseLandmarks }),
  setPoseVelocity: (poseVelocity) => set({ poseVelocity }),
  setPoseKeypoints: (data: { rightHand?: { x: number; y: number; z: number }; leftHand?: { x: number; y: number; z: number }; head?: { x: number; y: number; z: number }; velocity?: number }) =>
    set((state) => ({
      rightHandPos: data.rightHand !== undefined ? data.rightHand : state.rightHandPos,
      leftHandPos: data.leftHand !== undefined ? data.leftHand : state.leftHandPos,
      headPos: data.head !== undefined ? data.head : state.headPos,
      poseVelocity: data.velocity !== undefined ? data.velocity : state.poseVelocity,
    })),

  setCameraStudioOpen: (isCameraStudioOpen) => set({ isCameraStudioOpen }),
  toggleCameraStudio: () => set((state) => ({ isCameraStudioOpen: !state.isCameraStudioOpen })),
  setAirInstrumentsActive: (isAirInstrumentsActive) => set({ isAirInstrumentsActive }),
  toggleAirInstruments: () => set((state) => ({ isAirInstrumentsActive: !state.isAirInstrumentsActive })),
  setAirInstrumentType: (airInstrumentType) => set({ airInstrumentType }),
  setAirSynthScale: (airSynthScale) => set({ airSynthScale }),
  setLastTriggeredNote: (lastTriggeredNote) => set({ lastTriggeredNote }),
  setMultiHandLandmarks: (multiHandLandmarks) => set({ multiHandLandmarks }),

  setCurrentPaletteIndex: (currentPaletteIndex) => set({ currentPaletteIndex }),
  cyclePalette: () => {
    const { currentPaletteIndex } = get();
    const next = (currentPaletteIndex + 1) % PROFESSIONAL_PALETTES.length;
    set({ currentPaletteIndex: next });
  },

  setVisualizerMode: (visualizerMode) => {
    const raw = visualizerMode as string;
    const safeMode =
      raw === 'liquid_glass' || raw === 'terrain' || raw === 'lyrics_stage' || raw === 'synthwave'
        ? 'liquid_glass'
        : 'blob';
    StorageService.saveVisualizerMode(safeMode);
    const state = get();
    const activeShape = safeMode === 'blob' ? state.blobShape : state.sphereShape;
    const activeWaveMode = safeMode === 'blob' ? state.blobWaveMode : state.sphereWaveMode;
    const activeWaveIntensity = safeMode === 'blob' ? state.blobWaveIntensity : state.sphereWaveIntensity;
    const activeBoomThreshold = safeMode === 'blob' ? state.blobBassBoomThreshold : state.sphereBassBoomThreshold;
    const activeBoomIntensity = safeMode === 'blob' ? state.blobBassBoomIntensity : state.sphereBassBoomIntensity;
    set({
      visualizerMode: safeMode,
      visualizerShape: activeShape as VisualizerShape,
      waveEffectMode: activeWaveMode,
      waveEffectIntensity: activeWaveIntensity,
      bassBoomThreshold: activeBoomThreshold,
      bassBoomIntensity: activeBoomIntensity,
    });
  },

  setVisualizerShape: (visualizerShape) => {
    const { visualizerMode } = get();
    if (visualizerMode === 'blob') {
      StorageService.saveBlobShape(visualizerShape);
      set({ blobShape: visualizerShape, visualizerShape });
    } else {
      StorageService.saveSphereShape(visualizerShape);
      set({ sphereShape: visualizerShape, visualizerShape });
    }
  },

  setWaveEffectMode: (waveEffectMode) => {
    const { visualizerMode } = get();
    if (visualizerMode === 'blob') {
      StorageService.saveBlobWaveMode(waveEffectMode);
      set({ blobWaveMode: waveEffectMode, waveEffectMode });
    } else {
      StorageService.saveSphereWaveMode(waveEffectMode);
      set({ sphereWaveMode: waveEffectMode, waveEffectMode });
    }
  },

  setWaveEffectIntensity: (waveEffectIntensity) => {
    const { visualizerMode } = get();
    if (visualizerMode === 'blob') {
      StorageService.saveBlobWaveIntensity(waveEffectIntensity);
      set({ blobWaveIntensity: waveEffectIntensity, waveEffectIntensity });
    } else {
      StorageService.saveSphereWaveIntensity(waveEffectIntensity);
      set({ sphereWaveIntensity: waveEffectIntensity, waveEffectIntensity });
    }
  },

  setBassBoomThreshold: (bassBoomThreshold) => {
    const { visualizerMode } = get();
    if (visualizerMode === 'blob') {
      StorageService.saveBlobBassBoomThreshold(bassBoomThreshold);
      set({ blobBassBoomThreshold: bassBoomThreshold, bassBoomThreshold });
    } else {
      StorageService.saveSphereBassBoomThreshold(bassBoomThreshold);
      set({ sphereBassBoomThreshold: bassBoomThreshold, bassBoomThreshold });
    }
  },

  setBassBoomIntensity: (bassBoomIntensity) => {
    const { visualizerMode } = get();
    if (visualizerMode === 'blob') {
      StorageService.saveBlobBassBoomIntensity(bassBoomIntensity);
      set({ blobBassBoomIntensity: bassBoomIntensity, bassBoomIntensity });
    } else {
      StorageService.saveSphereBassBoomIntensity(bassBoomIntensity);
      set({ sphereBassBoomIntensity: bassBoomIntensity, bassBoomIntensity });
    }
  },

  setSphereShape: (sphereShape) => {
    StorageService.saveSphereShape(sphereShape);
    set((state) => ({
      sphereShape,
      visualizerShape: (state.visualizerMode as string) === 'sphere' ? sphereShape : state.visualizerShape,
    }));
  },
  setSphereWaveMode: (sphereWaveMode) => {
    StorageService.saveSphereWaveMode(sphereWaveMode);
    set((state) => ({
      sphereWaveMode,
      waveEffectMode: (state.visualizerMode as string) === 'sphere' ? sphereWaveMode : state.waveEffectMode,
    }));
  },
  setSphereWaveIntensity: (sphereWaveIntensity) => {
    StorageService.saveSphereWaveIntensity(sphereWaveIntensity);
    set((state) => ({
      sphereWaveIntensity,
      waveEffectIntensity: (state.visualizerMode as string) === 'sphere' ? sphereWaveIntensity : state.waveEffectIntensity,
    }));
  },
  setSphereBassBoomThreshold: (sphereBassBoomThreshold) => {
    StorageService.saveSphereBassBoomThreshold(sphereBassBoomThreshold);
    set((state) => ({
      sphereBassBoomThreshold,
      bassBoomThreshold: (state.visualizerMode as string) === 'sphere' ? sphereBassBoomThreshold : state.bassBoomThreshold,
    }));
  },
  setSphereBassBoomIntensity: (sphereBassBoomIntensity) => {
    StorageService.saveSphereBassBoomIntensity(sphereBassBoomIntensity);
    set((state) => ({
      sphereBassBoomIntensity,
      bassBoomIntensity: (state.visualizerMode as string) === 'sphere' ? sphereBassBoomIntensity : state.bassBoomIntensity,
    }));
  },

  setBlobShape: (blobShape) => {
    StorageService.saveBlobShape(blobShape);
    set((state) => ({
      blobShape,
      visualizerShape: state.visualizerMode === 'blob' ? (blobShape as VisualizerShape) : state.visualizerShape,
    }));
  },
  setBlobWaveMode: (blobWaveMode) => {
    StorageService.saveBlobWaveMode(blobWaveMode);
    set((state) => ({
      blobWaveMode,
      waveEffectMode: state.visualizerMode === 'blob' ? blobWaveMode : state.waveEffectMode,
    }));
  },
  setBlobWaveIntensity: (blobWaveIntensity) => {
    StorageService.saveBlobWaveIntensity(blobWaveIntensity);
    set((state) => ({
      blobWaveIntensity,
      waveEffectIntensity: state.visualizerMode === 'blob' ? blobWaveIntensity : state.waveEffectIntensity,
    }));
  },
  setBlobBassBoomThreshold: (blobBassBoomThreshold) => {
    StorageService.saveBlobBassBoomThreshold(blobBassBoomThreshold);
    set((state) => ({
      blobBassBoomThreshold,
      bassBoomThreshold: state.visualizerMode === 'blob' ? blobBassBoomThreshold : state.bassBoomThreshold,
    }));
  },
  setBlobBassBoomIntensity: (blobBassBoomIntensity) => {
    StorageService.saveBlobBassBoomIntensity(blobBassBoomIntensity);
    set((state) => ({
      blobBassBoomIntensity,
      bassBoomIntensity: state.visualizerMode === 'blob' ? blobBassBoomIntensity : state.bassBoomIntensity,
    }));
  },
  setBlobScale: (_blobScale) => {
    // Rainbow Void scale strictly locked to 0.5x
    StorageService.saveRainbowScale(0.5);
    set({ blobScale: 0.5, rainbowScale: 0.5 });
  },
  setAutoMode: (autoMode) =>
    set((state) => ({
      autoMode,
      autoFeedbackToast: autoMode,
      autoNotification: autoMode
        ? {
            message: 'Modo Inteligente ACTIVADO: Color dinámico fluido',
            type: 'info',
            id: Date.now(),
            color: state.dynamicColor,
          }
        : null,
    })),
  toggleAutoMode: () =>
    set((state) => {
      const nextMode = !state.autoMode;
      return {
        autoMode: nextMode,
        autoFeedbackToast: nextMode,
        autoNotification: nextMode
          ? {
              message: 'Modo Inteligente ACTIVADO: Color dinámico fluido',
              type: 'info',
              id: Date.now(),
              color: state.dynamicColor,
            }
          : null,
      };
    }),
  setDynamicColor: (dynamicColor) =>
    set({
      dynamicColor,
      autoPalette: {
        primary: dynamicColor,
        secondary: dynamicColor,
        tertiary: dynamicColor,
        accent: dynamicColor,
        glow: `${dynamicColor}66`,
        bg: `radial-gradient(circle at 30% 30%, ${dynamicColor}25 0%, #03050c 80%, #000000 100%)`,
      },
    }),
  setBaseColorHue: (baseColorHue) => set({ baseColorHue: ((baseColorHue % 360) + 360) % 360 }),
  setAutoNotification: (autoNotification) => set({ autoNotification }),
  setAutoSensitivity: (autoSensitivity) => set({ autoSensitivity: Math.min(2.5, Math.max(0.1, autoSensitivity)) }),
  setAutoPalette: (autoPalette) =>
    set({
      autoPalette: {
        ...autoPalette,
        accent: autoPalette.accent || autoPalette.tertiary || '#39FF14',
      },
    }),
  updateAutoPalette: (fftData) => {
    if (!get().autoMode || !fftData || fftData.length === 0) return;

    let maxVal = 0;
    let maxIdx = 0;
    for (let i = 0; i < fftData.length; i++) {
      if (fftData[i] > maxVal) {
        maxVal = fftData[i];
        maxIdx = i;
      }
    }

    const sens = get().autoSensitivity || 1.0;
    const hue = ((maxIdx / Math.max(1, fftData.length)) * 0.85 + 0.15) * sens;
    const baseHueDeg = (hue * 360) % 360;

    const primary = `hsl(${baseHueDeg.toFixed(0)}, 95%, 55%)`;
    const glow = `hsla(${baseHueDeg.toFixed(0)}, 100%, 60%, 0.6)`;
    const bg = `radial-gradient(circle at 30% 30%, hsla(${baseHueDeg.toFixed(0)}, 75%, 15%, 0.95), #03050c)`;

    set({
      dynamicColor: primary,
      autoPalette: {
        primary,
        secondary: primary,
        tertiary: primary,
        accent: primary,
        glow,
        bg,
      },
    });
  },
  setAutoFeedbackToast: (autoFeedbackToast) => set({ autoFeedbackToast }),
  setIsMicActive: (isMicActive) => set({ isMicActive }),
  setShowFrequencyBars: (showFrequencyBars) => set({ showFrequencyBars }),
  setSphereOpacity: (sphereOpacity) => set({ sphereOpacity }),
  setSphereScale: (scale) => {
    const clamped = Math.min(2.5, Math.max(0.5, scale));
    StorageService.saveSphereScale(clamped);
    const { linkScales } = get();
    if (linkScales) {
      StorageService.saveRainbowScale(clamped);
      set({ sphereScale: clamped, sphereRadius: clamped, rainbowScale: clamped });
    } else {
      set({ sphereScale: clamped, sphereRadius: clamped });
    }
  },
  setRainbowScale: (scale) => {
    const { visualizerMode } = get();
    if (visualizerMode === 'blob') {
      StorageService.saveRainbowScale(0.5);
      set({ rainbowScale: 0.5, blobScale: 0.5 });
      return;
    }
    const clamped = Math.min(2.5, Math.max(0.5, scale));
    StorageService.saveRainbowScale(clamped);
    const { linkScales } = get();
    if (linkScales) {
      StorageService.saveSphereScale(clamped);
      set({ rainbowScale: clamped, sphereScale: clamped, sphereRadius: clamped });
    } else {
      set({ rainbowScale: clamped });
    }
  },
  setLinkScales: (linkScales) => {
    StorageService.saveLinkScales(linkScales);
    if (linkScales) {
      const { sphereScale } = get();
      StorageService.saveRainbowScale(sphereScale);
      set({ linkScales, rainbowScale: sphereScale });
    } else {
      set({ linkScales });
    }
  },
  setSphereRadius: (radius) => {
    get().setSphereScale(radius);
  },
  setMusicSensitivity: (sensitivity) => {
    const clamped = Math.min(2.0, Math.max(0.30, sensitivity));
    StorageService.saveMusicSensitivity(clamped);
    set({ musicSensitivity: clamped, audioSpeed: clamped });
  },
  setAudioSpeed: (speed) => {
    const clamped = Math.min(2.0, Math.max(0.30, speed));
    StorageService.saveMusicSensitivity(clamped);
    set({ audioSpeed: clamped, musicSensitivity: clamped });
  },

  setBlobSettings: (blobSettings) => {
    StorageService.saveBlobSettings(blobSettings);
    set({ blobSettings });
  },

  updateBlobSettings: (partial) => {
    const updated = { ...get().blobSettings, ...partial };
    StorageService.saveBlobSettings(updated);
    set({ blobSettings: updated });
  },

  resetBlobSettings: () => {
    StorageService.saveBlobSettings(DEFAULT_BLOB_SETTINGS);
    set({ blobSettings: DEFAULT_BLOB_SETTINGS });
  },

  setBlobPanelOpen: (isBlobPanelOpen) => set({ isBlobPanelOpen }),
  setVisualizerSettingsOpen: (isVisualizerSettingsOpen) => set({ isVisualizerSettingsOpen }),
  toggleVisualizerSettings: () => set((state) => ({ isVisualizerSettingsOpen: !state.isVisualizerSettingsOpen })),

  setAudioUnlocked: (unlocked) => set({ isAudioUnlocked: unlocked }),

  nextPlaybackGen: () => {
    const next = get().playbackGen + 1;
    set({ playbackGen: next });
    return next;
  },

  isPlaybackGenCurrent: (gen) => get().playbackGen === gen,

  setSpotifyConnectStatus: (patch) =>
    set((state) => {
      const nextMode = patch.mode !== undefined ? patch.mode : state.spotifyConnectMode;
      const nextDeviceId = patch.deviceId !== undefined ? patch.deviceId : state.spotifyActiveDeviceId;
      const nextDeviceName = patch.deviceName !== undefined ? patch.deviceName : state.spotifyActiveDeviceName;
      const nextFallbackReason =
        patch.fallbackReason !== undefined ? patch.fallbackReason : state.spotifyFallbackReason;
      if (
        nextMode === state.spotifyConnectMode &&
        nextDeviceId === state.spotifyActiveDeviceId &&
        nextDeviceName === state.spotifyActiveDeviceName &&
        nextFallbackReason === state.spotifyFallbackReason
      ) {
        return state;
      }
      return {
        spotifyConnectMode: nextMode,
        spotifyActiveDeviceId: nextDeviceId,
        spotifyActiveDeviceName: nextDeviceName,
        spotifyFallbackReason: nextFallbackReason,
      };
    }),

  /**
   * Exclusión mutua estricta: detiene y limpia de forma síncrona TODOS los motores de audio
   * distintos de `activeBackendId` (`youtube-iframe`, `youtube-stream`, `spotify-sdk`, `local`)
   * antes de cargar o iniciar una pista nueva para eliminar cualquier superposición de audio.
   */
  stopAllExcept: (activeBackendId) => {
    // 1. Detener YouTube IFrame si no es el backend activo
    if (activeBackendId !== 'youtube-iframe' && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aura:youtube-stop'));
    }

    // 2. Detener y liberar Web Audio / <audio> local / youtube-stream si no son el backend activo
    if (activeBackendId !== 'youtube-stream' && activeBackendId !== 'local') {
      try {
        audioEngine.releaseSources();
        audioEngine.setIframeMode(activeBackendId === 'youtube-iframe');
      } catch {
        /* ignorar en entornos sin audio */
      }
    }

    // 3. Detener Spotify Web Playback SDK y Spotify Connect si no es el backend activo
    if (activeBackendId !== 'spotify-sdk' && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aura:spotify-stop'));
    }

    // 4. Desconectar suscripciones de tiempo del motor saliente en PlaybackController
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('aura:playback-detach', { detail: { keep: activeBackendId } })
      );
    }

    if (activeBackendId === null) {
      positionClock.syncSeconds(0, false);
      set({ activePlaybackBackend: null, isPlaying: false });
    }
  },

  switchMusicPlatform: (platform, options) => {
    const state = get();
    if (state.activeMusicPlatform === platform) return;

    // Invalidar cualquier carga en vuelo y detener por completo todos los motores salientes
    const nextGen = state.playbackGen + 1;
    set({ playbackGen: nextGen });
    const keepBackend = options?.keepBackend ?? null;
    get().stopAllExcept(keepBackend);

    const outgoing = state.activeMusicPlatform;
    const outgoingSnap = buildSessionSnapshot(
      state.queue,
      state.queueIndex,
      state.currentTrack,
      outgoing
    );
    const incomingRaw = platform === 'spotify' ? state.spotifySession : state.youtubeSession;
    const incomingSnap = buildSessionSnapshot(
      incomingRaw.queue,
      incomingRaw.queueIndex,
      incomingRaw.currentTrack,
      platform
    );

    set({
      activeMusicPlatform: platform,
      activeSource: incomingSnap.currentTrack ? getSourceForTrack(incomingSnap.currentTrack) : platform,
      youtubeSession: outgoing === 'youtube' ? outgoingSnap : incomingSnap,
      spotifySession: outgoing === 'spotify' ? outgoingSnap : incomingSnap,
      queue: incomingSnap.queue,
      queueIndex: incomingSnap.queueIndex,
      currentTrack: incomingSnap.currentTrack,
      isPlaying: false,
      playbackStatus: 'idle',
      playbackMessage: null,
      activePlaybackBackend: null,
      isSpotifyYouTubeFallback: false,
      currentTime: 0,
      duration: incomingSnap.currentTrack?.duration || 0,
      lyricsOffset: getSavedLyricsOffset(incomingSnap.currentTrack?.id),
    });
  },

  setPlatformSessionQueue: (platform, tracks, queueIndex) => {
    set((state) => {
      const pure = filterQueueForPlatform(tracks, platform);
      const currentSnap = platform === 'spotify' ? state.spotifySession : state.youtubeSession;
      const baseIndex = state.activeMusicPlatform === platform ? state.queueIndex : currentSnap.queueIndex;
      const requestedIndex = queueIndex !== undefined ? queueIndex : baseIndex;
      const safeIndex =
        pure.length > 0 ? Math.min(Math.max(0, requestedIndex), pure.length - 1) : 0;
      const nextSnap: PlatformSession = {
        queue: pure,
        queueIndex: safeIndex,
        currentTrack: currentSnap.currentTrack,
      };

      if (state.activeMusicPlatform === platform) {
        return {
          queue: pure,
          queueIndex: safeIndex,
          ...(platform === 'spotify'
            ? { spotifySession: { ...nextSnap, currentTrack: state.currentTrack } }
            : { youtubeSession: { ...nextSnap, currentTrack: state.currentTrack } }),
        };
      }

      return platform === 'spotify'
        ? { spotifySession: nextSnap }
        : { youtubeSession: nextSnap };
    });
  },

  setCurrentTrack: (track) => {
    if (!track) {
      set({ currentTrack: null, lyricsOffset: 0 });
      return;
    }
    const targetPlatform = getPlatformForTrack(track);
    if (get().activeMusicPlatform !== targetPlatform) {
      get().switchMusicPlatform(targetPlatform);
    }
    set((state) => {
      const snap = buildSessionSnapshot(state.queue, state.queueIndex, track, targetPlatform);
      return {
        currentTrack: track,
        activeSource: getSourceForTrack(track),
        lyricsOffset: getSavedLyricsOffset(track.id),
        ...(targetPlatform === 'spotify'
          ? { spotifySession: snap }
          : { youtubeSession: snap }),
      };
    });
  },

  playTrack: (track) => {
    const targetPlatform = getPlatformForTrack(track);
    if (get().activeMusicPlatform !== targetPlatform) {
      get().switchMusicPlatform(targetPlatform);
    }
    const { queue, autoMode, baseColorHue } = get();
    const pureQueue = filterQueueForPlatform(queue, targetPlatform);
    if (autoMode) {
      const nextHue = (baseColorHue + 60) % 360;
      set({
        baseColorHue: nextHue,
        autoNotification: {
          message: `Nuevo color base: ${Math.round(nextHue)}°`,
          type: 'success',
          id: Date.now(),
        },
        autoFeedbackToast: true,
      });
    }
    const offset = getSavedLyricsOffset(track?.id);
    const existingIndex = pureQueue.findIndex(
      (t) => t.id === track.id || (Boolean(track.spotifyUri) && t.spotifyUri === track.spotifyUri)
    );
    const nextQueue = existingIndex >= 0 ? pureQueue : [track, ...pureQueue];
    const nextIndex = existingIndex >= 0 ? existingIndex : 0;
    const snap: PlatformSession = { queue: nextQueue, queueIndex: nextIndex, currentTrack: track };
    set({
      queue: nextQueue,
      queueIndex: nextIndex,
      currentTrack: track,
      isPlaying: true,
      hasStarted: true,
      lyricsOffset: offset,
      ...(targetPlatform === 'spotify' ? { spotifySession: snap } : { youtubeSession: snap }),
    });
  },

  setQueue: (tracks, startIndex = 0) => {
    const state = get();
    const anchor = tracks[startIndex] || tracks[0] || null;
    const targetPlatform: MusicPlatform = anchor
      ? getPlatformForTrack(anchor)
      : state.activeMusicPlatform;

    if (targetPlatform !== state.activeMusicPlatform) {
      get().switchMusicPlatform(targetPlatform);
    }

    const pureTracks = filterQueueForPlatform(tracks, targetPlatform);
    let safeIndex = 0;
    if (pureTracks.length > 0) {
      if (anchor && getPlatformForTrack(anchor) === targetPlatform) {
        const idx = pureTracks.findIndex(
          (t) =>
            t.id === anchor.id ||
            (Boolean(anchor.spotifyUri) && t.spotifyUri === anchor.spotifyUri)
        );
        safeIndex = idx >= 0 ? idx : Math.min(Math.max(0, startIndex), pureTracks.length - 1);
      } else {
        safeIndex = Math.min(Math.max(0, startIndex), pureTracks.length - 1);
      }
    }
    const current = pureTracks[safeIndex] || null;
    const snap: PlatformSession = {
      queue: pureTracks,
      queueIndex: safeIndex,
      currentTrack: current,
    };
    set({
      queue: pureTracks,
      queueIndex: safeIndex,
      currentTrack: current,
      lyricsOffset: getSavedLyricsOffset(current?.id),
      ...(targetPlatform === 'spotify' ? { spotifySession: snap } : { youtubeSession: snap }),
    });
  },

  addToQueue: (track) => {
    const state = get();
    const trackPlatform = getPlatformForTrack(track);
    if (trackPlatform === state.activeMusicPlatform) {
      const queue = [...filterQueueForPlatform(state.queue, trackPlatform), track];
      const snap = buildSessionSnapshot(queue, state.queueIndex, state.currentTrack, trackPlatform);
      set({
        queue,
        ...(trackPlatform === 'spotify' ? { spotifySession: snap } : { youtubeSession: snap }),
      });
      return;
    }

    // Plataforma inactiva: guardar únicamente en la sesión aislada de su propia plataforma sin mezclar la cola activa
    const targetSession =
      trackPlatform === 'spotify' ? state.spotifySession : state.youtubeSession;
    const nextSession: PlatformSession = {
      ...targetSession,
      queue: [...filterQueueForPlatform(targetSession.queue, trackPlatform), track],
    };
    set(
      trackPlatform === 'spotify'
        ? { spotifySession: nextSession }
        : { youtubeSession: nextSession }
    );
  },

  playNext: (track) => {
    const state = get();
    const trackPlatform = getPlatformForTrack(track);

    if (trackPlatform !== state.activeMusicPlatform) {
      const targetSession =
        trackPlatform === 'spotify' ? state.spotifySession : state.youtubeSession;
      const pure = filterQueueForPlatform(targetSession.queue, trackPlatform);
      const filtered = pure.filter((t, i) => i <= targetSession.queueIndex || t.id !== track.id);
      const insertIdx = Math.min(targetSession.queueIndex + 1, filtered.length);
      const nextSession: PlatformSession = {
        ...targetSession,
        queue: [...filtered.slice(0, insertIdx), track, ...filtered.slice(insertIdx)],
      };
      set(
        trackPlatform === 'spotify'
          ? { spotifySession: nextSession }
          : { youtubeSession: nextSession }
      );
      return;
    }

    const pureQueue = filterQueueForPlatform(state.queue, trackPlatform);
    if (pureQueue.length === 0) {
      const snap: PlatformSession = { queue: [track], queueIndex: 0, currentTrack: track };
      set({
        queue: [track],
        queueIndex: 0,
        currentTrack: track,
        isPlaying: true,
        hasStarted: true,
        ...(trackPlatform === 'spotify' ? { spotifySession: snap } : { youtubeSession: snap }),
      });
      return;
    }
    // Remove duplicates ahead in queue to avoid repetition
    const filteredQueue = pureQueue.filter((t, i) => i <= state.queueIndex || t.id !== track.id);
    const insertIndex = Math.min(state.queueIndex + 1, filteredQueue.length);
    const newQueue = [
      ...filteredQueue.slice(0, insertIndex),
      track,
      ...filteredQueue.slice(insertIndex),
    ];
    const snap = buildSessionSnapshot(newQueue, state.queueIndex, state.currentTrack, trackPlatform);
    set({
      queue: newQueue,
      ...(trackPlatform === 'spotify' ? { spotifySession: snap } : { youtubeSession: snap }),
    });
  },

  clearQueue: () => {
    const { currentTrack, activeMusicPlatform } = get();
    const nextQueue = currentTrack ? [currentTrack] : [];
    const snap = buildSessionSnapshot(nextQueue, 0, currentTrack, activeMusicPlatform);
    set({
      queue: nextQueue,
      queueIndex: 0,
      ...(activeMusicPlatform === 'spotify' ? { spotifySession: snap } : { youtubeSession: snap }),
    });
  },

  removeFromQueue: (index) => {
    const { queue, queueIndex, currentTrack, activeMusicPlatform } = get();
    const newQueue = queue.filter((_, i) => i !== index);
    let newIndex = queueIndex;
    if (index < queueIndex) {
      newIndex = Math.max(0, queueIndex - 1);
    }
    const snap = buildSessionSnapshot(newQueue, newIndex, currentTrack, activeMusicPlatform);
    set({
      queue: newQueue,
      queueIndex: newIndex,
      ...(activeMusicPlatform === 'spotify' ? { spotifySession: snap } : { youtubeSession: snap }),
    });
  },

  reorderQueue: (fromIndex: number, toIndex: number) => {
    const { queue, queueIndex, currentTrack, activeMusicPlatform } = get();
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= queue.length ||
      toIndex >= queue.length
    ) {
      return;
    }
    const item = queue[fromIndex];
    const newQueue = [...queue];
    newQueue.splice(fromIndex, 1);
    newQueue.splice(toIndex, 0, item);

    let newIndex = queueIndex;
    if (queueIndex === fromIndex) {
      newIndex = toIndex;
    } else if (fromIndex < queueIndex && toIndex >= queueIndex) {
      newIndex = queueIndex - 1;
    } else if (fromIndex > queueIndex && toIndex <= queueIndex) {
      newIndex = queueIndex + 1;
    }

    const snap = buildSessionSnapshot(newQueue, newIndex, currentTrack, activeMusicPlatform);
    set({
      queue: newQueue,
      queueIndex: newIndex,
      ...(activeMusicPlatform === 'spotify' ? { spotifySession: snap } : { youtubeSession: snap }),
    });
  },

  smartDjSortQueue: () => {
    const { queue, queueIndex, currentTrack, activeMusicPlatform } = get();
    if (queue.length <= 1) return;
    const sorted = camelotWheelService.sortQueueHarmonically(queue, queueIndex);
    const current = queue[queueIndex];
    let newIndex = queueIndex;
    if (current) {
      const idx = sorted.findIndex((t) => t.id === current.id);
      if (idx !== -1) newIndex = idx;
    }
    const snap = buildSessionSnapshot(sorted, newIndex, currentTrack, activeMusicPlatform);
    set({
      queue: sorted,
      queueIndex: newIndex,
      ...(activeMusicPlatform === 'spotify' ? { spotifySession: snap } : { youtubeSession: snap }),
    });
  },

  nextTrack: () => {
    const {
      queue,
      queueIndex,
      currentTrack,
      activeMusicPlatform,
      repeatMode,
      isShuffled,
      autoMode,
      baseColorHue,
    } = get();
    if (queue.length === 0) return null;

    // Deduplicate rapid onEnded calls or dual-hook listeners (< 250ms interval)
    const now = Date.now();
    if (now - lastNextTrackTimestamp < 250) {
      return queue[queueIndex] || null;
    }
    lastNextTrackTimestamp = now;

    // Garantizar que el índice de partida coincide con la pista realmente activa
    let effectiveIndex = queueIndex;
    if (
      currentTrack &&
      (effectiveIndex < 0 ||
        effectiveIndex >= queue.length ||
        queue[effectiveIndex]?.id !== currentTrack.id)
    ) {
      const matched = queue.findIndex(
        (t) =>
          t.id === currentTrack.id ||
          (Boolean(currentTrack.youtubeId) &&
            (t.youtubeId === currentTrack.youtubeId || t.id === `yt_${currentTrack.youtubeId}`))
      );
      if (matched >= 0) effectiveIndex = matched;
    }

    if (autoMode) {
      const nextHue = (baseColorHue + 60) % 360;
      set({
        baseColorHue: nextHue,
        autoNotification: {
          message: `Nuevo color base: ${Math.round(nextHue)}°`,
          type: 'success',
          id: Date.now(),
        },
        autoFeedbackToast: true,
      });
    }

    if (repeatMode === 'one') {
      return queue[effectiveIndex];
    }

    const { shuffleHistory } = get();
    let nextIndex = effectiveIndex + 1;
    // La cola restante (`queue.slice(curIdx + 1)`) ya fue barajada determinísticamente por `setShuffleMode`
    // (patrón 1:1 de Liner): avanzar secuencialmente garantiza que «A continuación» coincida 100 % con lo que suena.
    if (isShuffled && queue.length > 1) {
      set({ shuffleHistory: [...shuffleHistory, effectiveIndex] });
    }
    if (nextIndex >= queue.length) {
      if (repeatMode === 'all') {
        nextIndex = 0;
      } else {
        return null;
      }
    }

    const next = queue[nextIndex];
    const snap = buildSessionSnapshot(queue, nextIndex, next, activeMusicPlatform);
    set({
      currentTrack: next,
      queueIndex: nextIndex,
      lyricsOffset: getSavedLyricsOffset(next?.id),
      ...(activeMusicPlatform === 'spotify' ? { spotifySession: snap } : { youtubeSession: snap }),
    });
    return next;
  },

  previousTrack: () => {
    const { queue, queueIndex, currentTime, autoMode, baseColorHue, isShuffled, shuffleHistory } = get();
    if (queue.length === 0) return null;

    // Deduplicate rapid prev calls (< 250ms interval)
    const now = Date.now();
    if (now - lastPrevTrackTimestamp < 250) {
      return queue[queueIndex] || null;
    }
    lastPrevTrackTimestamp = now;

    if (autoMode) {
      const nextHue = (baseColorHue + 300) % 360;
      set({
        baseColorHue: nextHue,
        autoNotification: {
          message: `Nuevo color base: ${Math.round(nextHue)}°`,
          type: 'success',
          id: Date.now(),
        },
        autoFeedbackToast: true,
      });
    }

    if (currentTime > 3) {
      return queue[queueIndex];
    }

    let prevIndex = queueIndex > 0 ? queueIndex - 1 : queue.length - 1;
    if (isShuffled && shuffleHistory.length > 0) {
      const newHistory = [...shuffleHistory];
      const popped = newHistory.pop()!;
      set({ shuffleHistory: newHistory });
      prevIndex = popped;
    }

    const prev = queue[prevIndex];
    const { activeMusicPlatform } = get();
    const snap = buildSessionSnapshot(queue, prevIndex, prev, activeMusicPlatform);
    set({
      currentTrack: prev,
      queueIndex: prevIndex,
      lyricsOffset: getSavedLyricsOffset(prev?.id),
      ...(activeMusicPlatform === 'spotify' ? { spotifySession: snap } : { youtubeSession: snap }),
    });
    return prev;
  },

  setIsPlaying: (isPlaying) =>
    set((state) => (state.isPlaying === isPlaying ? state : { isPlaying })),

  setPlaybackStatus: (playbackStatus, playbackMessage = null) =>
    set((state) =>
      state.playbackStatus === playbackStatus && state.playbackMessage === playbackMessage
        ? state
        : { playbackStatus, playbackMessage }
    ),

  togglePlay: () => set((state) => ({ isPlaying: !state.isPlaying })),

  setCurrentTime: (currentTime) => {
    const safe = Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : 0;
    usePlaybackClockStore.getState().setCurrentTime(safe);
    set((state) => (state.currentTime === safe ? state : { currentTime: safe }));
  },

  setDuration: (duration) => {
    const safe = Number.isFinite(duration) && duration >= 0 ? duration : 0;
    usePlaybackClockStore.getState().setDuration(safe);
    set((state) => (state.duration === safe ? state : { duration: safe }));
  },

  setVolume: (volume) => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.85));
    const prev = get();
    if (prev.volume === clamped && prev.isMuted === (clamped === 0)) return;
    StorageService.saveVolume(clamped);
    set({ volume: clamped, isMuted: clamped === 0 });
  },

  toggleMute: () => {
    const { isMuted, volume, previousVolume } = get();
    if (isMuted) {
      const restoreVol = previousVolume > 0 ? previousVolume : 0.85;
      StorageService.saveVolume(restoreVol);
      set({ isMuted: false, volume: restoreVol });
    } else {
      set({ isMuted: true, previousVolume: volume, volume: 0 });
    }
  },

  toggleFavorite: (track) => {
    const { favorites } = get();
    const isFav = favorites.some(
      (t) => t.id === track.id || (Boolean(track.youtubeId) && t.youtubeId === track.youtubeId)
    );
    let updatedFavorites: Track[];

    if (isFav) {
      updatedFavorites = favorites.filter(
        (t) => t.id !== track.id && (!track.youtubeId || t.youtubeId !== track.youtubeId)
      );
    } else {
      updatedFavorites = [...favorites, { ...track, isFavorite: true }];
    }

    StorageService.saveFavorites(updatedFavorites);
    set({ favorites: updatedFavorites });

    if (!isFav) {
      void offlineAudioCache.autoCacheFavoriteIfEnabled(track).catch(() => undefined);
    }

    const shouldResolveInBackground =
      !isFav &&
      !track.youtubeId &&
      !track.id.startsWith('yt_') &&
      ['local', 'spotify', 'demo'].includes(track.sourceType);

    if (shouldResolveInBackground) {
      void resolveSavedTrackCandidate(track)
        .then((candidate) => {
          const state = get();
          const isStillFavorite = state.favorites.some((favorite) => favorite.id === track.id);
          if (!isStillFavorite) return;

          const resolved = createTrackFromYouTubeCandidate(candidate, track);
          const favorites = replaceResolvedFavorite(state.favorites, track, resolved);
          StorageService.saveFavorites(favorites);
          set({
            favorites,
            autoNotification: {
              message: `Favorito vinculado con YouTube: ${resolved.title}`,
              type: 'success',
              id: Date.now(),
            },
          });
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === 'AbortError') return;
          console.warn('[playerStore] No se pudo vincular el favorito con YouTube:', error);
        });
    }
  },

  hydratePlaylists: async () => {
    const persisted = await StorageService.hydratePlaylistsAsync();
    const current = get().playlists;
    if (persisted.length === 0 && current.length === 0) {
      set({ isPlaylistsHydrated: true });
      return;
    }
    const merged = new Map<string, Playlist>();
    for (const pl of persisted) {
      if (pl && pl.id) merged.set(pl.id, pl);
    }
    for (const pl of current) {
      if (pl && pl.id) merged.set(pl.id, pl);
    }
    const result = Array.from(merged.values());
    if (result.length !== current.length) {
      StorageService.savePlaylists(result);
    }
    set({ playlists: result, isPlaylistsHydrated: true });
  },

  createPlaylist: (name) => {
    const { playlists } = get();
    const id = 'pl_' + Date.now();
    StorageService.unmarkPlaylistDeleted(id);
    const newPlaylist: Playlist = {
      id,
      name,
      tracks: [],
      createdAt: Date.now(),
    };
    const updated = [...playlists, newPlaylist];
    StorageService.savePlaylists(updated);
    set({ playlists: updated });
  },

  savePlaylist: (name, tracks) => {
    const { playlists } = get();
    const cleanName = String(name || 'Playlist').trim() || 'Playlist';
    const existing = playlists.find((pl) => pl.name.toLowerCase() === cleanName.toLowerCase());
    const id = existing ? existing.id : 'pl_' + Date.now();
    StorageService.unmarkPlaylistDeleted(id);
    const mergedTracksMap = new Map<string, Track>();
    for (const tr of existing?.tracks || []) {
      if (tr && tr.id) mergedTracksMap.set(tr.id, tr);
    }
    for (const tr of tracks || []) {
      if (tr && tr.id) mergedTracksMap.set(tr.id, tr);
    }
    const saved: Playlist = {
      id,
      name: cleanName,
      tracks: Array.from(mergedTracksMap.values()),
      createdAt: existing?.createdAt || Date.now(),
    };
    const updated = existing
      ? playlists.map((pl) => (pl.id === existing.id ? saved : pl))
      : [...playlists, saved];
    StorageService.savePlaylists(updated);
    set({ playlists: updated });
    return saved;
  },

  deletePlaylist: (playlistId) => {
    const { playlists } = get();
    StorageService.markPlaylistDeleted(playlistId);
    const updated = playlists.filter((pl) => pl.id !== playlistId);
    StorageService.savePlaylists(updated);
    set({ playlists: updated });
  },

  addToPlaylist: (playlistId, track) => {
    const { playlists } = get();
    const updated = playlists.map((pl) => {
      if (pl.id === playlistId) {
        return {
          ...pl,
          tracks: [...pl.tracks.filter((t) => t.id !== track.id), track],
        };
      }
      return pl;
    });
    StorageService.savePlaylists(updated);
    set({ playlists: updated });
  },

  removeFromPlaylist: (playlistId, trackId) => {
    const { playlists } = get();
    const updated = playlists.map((pl) => {
      if (pl.id === playlistId) {
        return {
          ...pl,
          tracks: pl.tracks.filter((t) => t.id !== trackId),
        };
      }
      return pl;
    });
    StorageService.savePlaylists(updated);
    set({ playlists: updated });
  },

  setEqualizerOpen: (isOpen) => set({ isEqualizerOpen: isOpen }),
  setAudioIntelligenceHudOpen: (isOpen) => set({ isAudioIntelligenceHudOpen: isOpen }),
  toggleAudioIntelligenceHud: () =>
    set((s) => ({ isAudioIntelligenceHudOpen: !s.isAudioIntelligenceHudOpen })),
  setAudioIntelligenceHudView: (view) => set({ audioIntelligenceHudView: view }),
  setLyricsOpen: (isOpen) => set({ isLyricsOpen: isOpen, lyricsPanelState: isOpen ? 'expanded' : 'hidden' }),
  setLyricsPanelState: (state) => set({ lyricsPanelState: state, isLyricsOpen: state !== 'hidden' }),
  setLyricsFullscreen: (v) => set({ isLyricsFullscreen: v, isKaraokeFullscreen: v }),
  setKaraokeFullscreen: (isFullscreen) => set({ isKaraokeFullscreen: isFullscreen, isLyricsFullscreen: isFullscreen }),
  toggleKaraokeFullscreen: () => set((s) => ({ isKaraokeFullscreen: !s.isKaraokeFullscreen, isLyricsFullscreen: !s.isKaraokeFullscreen })),
  setRomanizationMode: (m) => {
    try { localStorage.setItem('aura3d_romanization_mode', m); } catch {}
    set({ romanizationMode: m });
  },
  updateKawarpSettings: (s) => {
    set((prev) => {
      const next = { ...prev.kawarpSettings, ...s };
      try { localStorage.setItem('aura3d_kawarp_settings', JSON.stringify(next)); } catch {}
      return { kawarpSettings: next };
    });
  },
  updateLenisSettings: (s) => {
    set((prev) => {
      const next = { ...prev.lenisSettings, ...s };
      try { localStorage.setItem('aura3d_lenis_settings', JSON.stringify(next)); } catch {}
      return { lenisSettings: next };
    });
  },
  setDominantColors: (c) => set({ dominantColors: c }),
  setLyricsHideDelay: (ms) => {
    try { localStorage.setItem('aura3d_lyrics_hide_delay', String(ms)); } catch {}
    set({ lyricsHideDelay: ms });
  },
  setLyricsAutoScroll: (v) => {
    try { localStorage.setItem('aura3d_lyrics_auto_scroll', String(v)); } catch {}
    set({ lyricsAutoScroll: v });
  },
  setLyricsOffset: (offset) => {
    const clamped = Math.round(Math.max(-10, Math.min(10, offset)) * 100) / 100;
    const track = get().currentTrack;
    if (track?.id) {
      try { localStorage.setItem(`aura3d_lyrics_offset_${track.id}`, String(clamped)); } catch {}
    }
    set({ lyricsOffset: clamped });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aura:lyrics-offset-changed', { detail: { offset: clamped } }));
    }
  },
  adjustLyricsOffset: (delta) => {
    const current = get().lyricsOffset || 0;
    get().setLyricsOffset(current + delta);
  },
  setImmersiveMode: (isImmersive) => set({ isImmersiveMode: isImmersive }),
  setSidebarOpen: (isOpen) => set({ isSidebarOpen: isOpen }),
  setNowPlayingExpanded: (isExpanded) => set({ isNowPlayingExpanded: isExpanded }),
  setMiniPlayerOpen: (isOpen) => set({ isMiniPlayerOpen: isOpen }),
  toggleMiniPlayer: () => set((s) => ({ isMiniPlayerOpen: !s.isMiniPlayerOpen })),
  setVideoTheaterOpen: (isOpen) => set({ isVideoTheaterOpen: isOpen }),
  toggleVideoTheater: () => set((s) => ({ isVideoTheaterOpen: !s.isVideoTheaterOpen })),
  setIsZenMode: (isZen) => set({ isZenMode: isZen }),
  toggleZenMode: () => set((s) => ({ isZenMode: !s.isZenMode })),

  // Studio Capture & Framing Actions
  setCaptureStudioOpen: (isOpen) => set({ isCaptureStudioOpen: isOpen }),
  toggleCaptureStudio: () => set((s) => ({ isCaptureStudioOpen: !s.isCaptureStudioOpen })),
  setCaptureAspectRatio: (captureAspectRatio) => set({ captureAspectRatio }),
  setFramingGuideActive: (isFramingGuideActive) => set({ isFramingGuideActive }),
  toggleFramingGuide: () => set((s) => ({ isFramingGuideActive: !s.isFramingGuideActive })),
  setCaptureQuality: (captureQuality) => set({ captureQuality }),
  setCaptureSourceMode: (captureSourceMode) => set({ captureSourceMode }),

  setEqBandGain: (bandId, gain) => {
    const { eqBands } = get();
    const updated = eqBands.map((b) => (b.id === bandId ? { ...b, gain } : b));
    StorageService.saveEqBands(updated);
    set({ eqBands: updated });
  },

  setRepeatMode: (repeatMode) => set({ repeatMode }),
  setShuffleMode: (shuffleMode) =>
    set((state) => {
      if (shuffleMode === state.shuffleMode) return state;
      const wasOff = state.shuffleMode === 'off';
      const goingOff = shuffleMode === 'off';
      const resolvedCurIdx = state.currentTrack
        ? state.queue.findIndex(
            (t) =>
              t.id === state.currentTrack?.id ||
              (state.currentTrack?.youtubeId && t.youtubeId === state.currentTrack.youtubeId)
          )
        : -1;
      const curIdx = resolvedCurIdx >= 0 ? resolvedCurIdx : Math.max(0, state.queueIndex);
      if (wasOff && !goingOff && state.queue.length > curIdx + 1) {
        preShuffleQueueBackup = [...state.queue];
        const head = state.queue.slice(0, curIdx + 1);
        const tail = [...state.queue.slice(curIdx + 1)];
        for (let i = tail.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [tail[i], tail[j]] = [tail[j], tail[i]];
        }
        return {
          shuffleMode,
          isShuffled: true,
          queue: [...head, ...tail],
          queueIndex: curIdx,
        };
      }
      if (goingOff && preShuffleQueueBackup && preShuffleQueueBackup.length > 0) {
        const presentIds = new Set(state.queue.map((t) => t.id));
        const restored = preShuffleQueueBackup.filter((t) => presentIds.has(t.id));
        const restoredIds = new Set(restored.map((t) => t.id));
        const extras = state.queue.filter((t) => !restoredIds.has(t.id));
        const finalQueue = [...restored, ...extras];
        preShuffleQueueBackup = null;
        const nextCurIdx = state.currentTrack
          ? Math.max(0, finalQueue.findIndex((t) => t.id === state.currentTrack?.id))
          : 0;
        return {
          shuffleMode: 'off',
          isShuffled: false,
          queue: finalQueue,
          queueIndex: nextCurIdx,
        };
      }
      return {
        shuffleMode,
        isShuffled: shuffleMode !== 'off',
      };
    }),
  toggleShuffle: () => {
    const cur = get().shuffleMode;
    const nextMode: 'off' | 'on' | 'smart' = cur === 'off' ? 'on' : cur === 'on' ? 'smart' : 'off';
    get().setShuffleMode(nextMode);
  },
  interleaveSmartPicks: (picks) => {
    const { queue, queueIndex } = get();
    if (!picks || picks.length === 0) return 0;
    const seenIds = new Set(queue.map((t) => t.id));
    const seenYt = new Set(queue.map((t) => t.youtubeId).filter(Boolean));
    const fresh = picks
      .filter((p) => !seenIds.has(p.id) && (!p.youtubeId || !seenYt.has(p.youtubeId)))
      .slice(0, 3);
    if (fresh.length === 0) return 0;

    const head = queue.slice(0, queueIndex + 1);
    const tail = [...queue.slice(queueIndex + 1)];
    const mergedTail: Track[] = [];
    let pickIdx = 0;
    if (tail.length === 0) {
      mergedTail.push(...fresh);
    } else {
      for (let i = 0; i < tail.length; i++) {
        mergedTail.push(tail[i]);
        if ((i + 1) % 2 === 0 && pickIdx < fresh.length) {
          mergedTail.push(fresh[pickIdx++]);
        }
      }
      while (pickIdx < fresh.length) {
        mergedTail.push(fresh[pickIdx++]);
      }
    }
    set({ queue: [...head, ...mergedTail] });
    return fresh.length;
  },
  setCrossfadeDuration: (crossfadeDuration) => set({ crossfadeDuration }),
  toggleCrossfade: () => set((state) => ({ isCrossfadeActive: !state.isCrossfadeActive })),
  setDjCrossfadeCurve: (djCrossfadeCurve) => set({ djCrossfadeCurve }),
  toggleBeatmatch: () => set((state) => ({ isBeatmatchEnabled: !state.isBeatmatchEnabled })),
  toggleBassSwap: () => set((state) => ({ isBassSwapEnabled: !state.isBassSwapEnabled })),
  setDjModalOpen: (isDjModalOpen) => set({ isDjModalOpen }),
  toggleDjModal: () => set((state) => ({ isDjModalOpen: !state.isDjModalOpen })),
  setManualCrossfader: (manualCrossfader) => set({ manualCrossfader }),
  setIsDjTransitioning: (isDjTransitioning) => set({ isDjTransitioning }),

  toggle8DAudio: () => {
    const next = !get().is8DAudioActive;
    set({ is8DAudioActive: next });
    audioEngine.set8DMode(next, get().eightDSpeed);
  },
  set8DSpeed: (eightDSpeed) => {
    set({ eightDSpeed });
    audioEngine.set8DSpeed(eightDSpeed);
  },
  setReverbPreset: (reverbPreset) => {
    set({ reverbPreset });
    audioEngine.setReverbPreset(reverbPreset);
  },
  toggleRgbGlitch: () => set((state) => ({ isRgbGlitchActive: !state.isRgbGlitchActive })),

  setSleepTimer: (minutes) => {
    set({
      sleepTimerMinutes: minutes,
      sleepTimerRemainingSec: minutes * 60,
    });
  },
  decrementSleepTimer: () => {
    const { sleepTimerRemainingSec, volume } = get();
    if (sleepTimerRemainingSec <= 0) return;
    const next = sleepTimerRemainingSec - 1;
    // Exponential gentle fade-out during final 30 seconds
    if (next === 30) {
      audioEngine.fadeMasterVolume(0, 30);
    }
    if (next <= 0) {
      set({ sleepTimerMinutes: 0, sleepTimerRemainingSec: 0, isPlaying: false });
      audioEngine.pause();
      // Restore master volume level for next user playback
      audioEngine.setVolume(volume);
    } else {
      set({ sleepTimerRemainingSec: next });
    }
  },

  // Retro CRT & Film Grain Actions
  toggleRetroCrt: () => set((state) => ({ isRetroCrtActive: !state.isRetroCrtActive })),
  setRetroCrt: (isRetroCrtActive) => set({ isRetroCrtActive }),

  // 3D Audio Ribbons Actions
  toggleAudioRibbons: () => set((state) => ({ showAudioRibbons: !state.showAudioRibbons })),
  setShowAudioRibbons: (showAudioRibbons) => set({ showAudioRibbons }),

  // 3D Floating Lyrics Actions
  toggleLyrics3D: () => set((state) => ({ isLyrics3DActive: !state.isLyrics3DActive })),
  setLyrics3DActive: (isLyrics3DActive) => set({ isLyrics3DActive }),

  // Audio DSP: Underwater Club Action
  toggleUnderwater: () => {
    const next = !get().isUnderwaterActive;
    set({ isUnderwaterActive: next });
    audioEngine.setUnderwaterMode(next);
  },

  // Audio DSP: Speed & Pitch Shift
  setDspSpeedMode: (dspSpeedMode) => {
    set({ dspSpeedMode });
    audioEngine.applyDspProfile(dspSpeedMode);
  },

  // Audio DSP: Binaural Beats & 432Hz
  setBinauralMode: (binauralMode) => {
    set({ binauralMode });
    if (binauralMode === 'off') {
      audioEngine.stopBinauralBeats();
    } else {
      audioEngine.startBinauralBeats(binauralMode, 0.08);
    }
  },

  setThreeBandGain: (band, gain) => {
    const current = { ...get().threeBandEQ, [band]: gain };
    set({ threeBandEQ: current });
    audioEngine.setThreeBandEQ(current.bass, current.mids, current.treble);
  },

  setIntensityScore: (intensityScore) => set({ intensityScore }),
  setSessionHighScore: (sessionHighScore) => {
    StorageService.saveHighScore(sessionHighScore);
    set({ sessionHighScore });
  },
  setTotalListeningTime: (totalListeningTime) => {
    StorageService.saveTotalListeningTime(totalListeningTime);
    set({ totalListeningTime });
  },
  setSessionDuration: (sessionDuration) => set({ sessionDuration }),
  setDetectedGenre: (detectedGenre, genreConfidence = 0.85) => set({ detectedGenre, genreConfidence }),
  setAdminModalOpen: (isAdminModalOpen) => set({ isAdminModalOpen }),
  toggleAdminModal: () => set((state) => ({ isAdminModalOpen: !state.isAdminModalOpen })),
  setShortcutsModalOpen: (isShortcutsModalOpen) => set({ isShortcutsModalOpen }),
  toggleShortcutsModal: () => set((state) => ({ isShortcutsModalOpen: !state.isShortcutsModalOpen })),
  setBpm: (bpm) => set({ bpm }),
  triggerBeatPulse: () => set({ isBeatPulse: true }),
  resetBeatPulse: () => set({ isBeatPulse: false }),
  setAnalyser: (analyser: AnalyserNode | null, audioContext?: AudioContext | null) => set((state) => ({
    analyser,
    audioContext: audioContext !== undefined ? audioContext : state.audioContext,
  })),
  setUserInteracting: (userInteracting) => set({ userInteracting }),
  setSpotifyConnected: (connected) => set({ isSpotifyConnected: connected }),
  setAudioError: (audioError) =>
    set((state) => (state.audioError === audioError ? state : { audioError })),
  updateFromSpotify: (data) => {
    set((state) => {
      const prevSpotifyTrack =
        state.activeMusicPlatform === 'spotify'
          ? state.currentTrack
          : state.spotifySession.currentTrack;

      const isSameTrack = prevSpotifyTrack?.spotifyUri === data.spotifyUri;
      const reportedBpm = Number(data.bpm ?? data.tempo);
      const fallbackBpm = isSameTrack
        ? prevSpotifyTrack?.bpm || state.spotifyBpm || 124
        : 124;
      const bpm = Number.isFinite(reportedBpm) && reportedBpm >= 40 && reportedBpm <= 240
        ? Math.round(reportedBpm)
        : fallbackBpm;

      const track: Track = isSameTrack && prevSpotifyTrack
        ? {
            ...prevSpotifyTrack,
            title: data.title || prevSpotifyTrack.title,
            artist: data.artist || prevSpotifyTrack.artist,
            album: data.album || prevSpotifyTrack.album,
            duration: data.duration || prevSpotifyTrack.duration,
            coverUrl: data.coverUrl || prevSpotifyTrack.coverUrl,
            spotifyUri: data.spotifyUri,
            bpm,
          }
        : {
            id: 'spotify_' + (data.spotifyUri ? data.spotifyUri.replace(/[^a-zA-Z0-9]/g, '_') : Date.now()),
            title: data.title || 'Pista de Spotify',
            artist: data.artist || 'Spotify Artist',
            album: data.album || '',
            duration: data.duration || 0,
            sourceType: 'spotify',
            coverUrl: data.coverUrl || '',
            spotifyUri: data.spotifyUri,
            bpm,
            addedAt: Date.now(),
          };

      // Aislamiento estricto YouTube ↔ Spotify:
      // Si el usuario está en la plataforma YouTube, el sondeo de Spotify NUNCA pisa
      // currentTrack, queue, isPlaying ni el reloj de YouTube (solo actualiza la sesión de Spotify).
      if (state.activeMusicPlatform !== 'spotify') {
        if (state.spotifySession.currentTrack?.spotifyUri === track.spotifyUri && state.isSpotifyConnected) {
          return state;
        }
        return {
          isSpotifyConnected: true,
          spotifySession: {
            ...state.spotifySession,
            currentTrack: track,
          },
        };
      }

      const prevTrack = state.currentTrack;
      // Otra fuente activa (micrófono o archivo local reproduciéndose): no pisar.
      const otherSourceActive =
        !!prevTrack && prevTrack.sourceType !== 'spotify' && (state.isPlaying || state.isMicActive);
      if (otherSourceActive) return state;

      const rawProgressMs = data.progressMs !== undefined ? data.progressMs : data.currentTime * 1000;
      const energy = data.energy !== undefined ? data.energy : (state.spotifyEnergy || 0.85);
      const danceability = data.danceability !== undefined ? data.danceability : (state.spotifyDanceability || 0.75);
      const nextDuration = data.duration || state.duration;
      usePlaybackClockStore.getState().syncClock(data.currentTime, nextDuration);

      return {
        currentTrack: track,
        spotifySession: {
          ...state.spotifySession,
          currentTrack: track,
        },
        currentTime: data.currentTime,
        duration: nextDuration,
        isPlaying: data.isPlaying,
        isSpotifyConnected: true,
        bpm,
        spotifyBpm: bpm,
        spotifyEnergy: energy,
        spotifyDanceability: danceability,
        spotifySyncTimestamp: performance.now(),
        spotifyProgressMs: rawProgressMs,
        ...(isSameTrack ? {} : { lyricsOffset: getSavedLyricsOffset(track.id) }),
      };
    });
  },

  setCameraPreset: (preset) => set({ cameraPreset: preset }),

  // Mastering Limiter & Smart Loudness Normalizer Actions
  setMasteringPreset: (masteringPreset) => {
    audioEngine.setMasteringPreset(masteringPreset);
    set({
      masteringPreset,
      isLoudnessNormalizationActive: masteringPreset === 'smart_loudness',
    });
  },
  toggleLoudnessNormalization: () => {
    const next = !get().isLoudnessNormalizationActive;
    const preset: MasteringLimiterPreset = next ? 'smart_loudness' : 'off';
    audioEngine.setMasteringPreset(preset);
    set({
      isLoudnessNormalizationActive: next,
      masteringPreset: preset,
    });
  },

  // Vocal Remover & Karaoke Actions
  setVocalMode: (vocalMode) => {
    audioEngine.setVocalMode(vocalMode);
    set({ vocalMode });
  },
  toggleVocalMode: () => {
    const curr = get().vocalMode;
    const next: VocalMode = curr === 'off' ? 'karaoke' : curr === 'karaoke' ? 'acappella' : 'off';
    audioEngine.setVocalMode(next);
    set({ vocalMode: next });
  },

  setStoryCardOpen: (isStoryCardOpen) => set({ isStoryCardOpen }),

  // DJ Looper Actions
  setLoopPointA: () =>
    set((state) => {
      const a = state.currentTime;
      const b = state.loopB;
      const isActive = b !== null && b > a;
      audioEngine.setLoopPoints(a, b, isActive);
      return { loopA: a, isLoopActive: isActive };
    }),

  setLoopPointB: () =>
    set((state) => {
      const a = state.loopA;
      const b = state.currentTime;
      const isActive = a !== null && b > a;
      audioEngine.setLoopPoints(a, b, isActive);
      return { loopB: b, isLoopActive: isActive };
    }),

  clearLoop: () => {
    audioEngine.clearLoop();
    set({ loopA: null, loopB: null, isLoopActive: false });
  },

  setCuePoint: (index) =>
    set((state) => {
      const cues = [...state.cuePoints];
      cues[index] = state.currentTime;
      return { cuePoints: cues };
    }),

  jumpToCuePoint: (index) => {
    const point = get().cuePoints[index] || 0;
    audioEngine.seek(point);
    set({ currentTime: point });
  },

  toggleHarmonicSync: () => set((state) => ({ isHarmonicSyncActive: !state.isHarmonicSyncActive })),
  toggleInfiniteRadio: () => set((state) => ({ isInfiniteRadioActive: !state.isInfiniteRadioActive })),
  setUseHistoryForQueueRecommendations: (enabled) => {
    StorageService.saveUseHistoryForQueueRecommendations(enabled);
    set({ useHistoryForQueueRecommendations: enabled });
  },
  setCommandPaletteOpen: (isCommandPaletteOpen) => set({ isCommandPaletteOpen }),
  setSessionStatsOpen: (isSessionStatsOpen) => set({ isSessionStatsOpen }),
}));

// Expose store globally for QA console tests
if (typeof window !== 'undefined') {
  (window as unknown as { __ZUSTAND_STORE__: typeof usePlayerStore }).__ZUSTAND_STORE__ = usePlayerStore;
  const persistSessionSnapshot = () => {
    const st = usePlayerStore.getState();
    const snap = buildSessionSnapshotFromState({
      activeMusicPlatform: st.activeMusicPlatform,
      currentTrack: st.currentTrack,
      currentTime: st.currentTime,
      duration: st.duration,
      volume: st.volume,
    });
    if (snap) sessionRestoreService.save(snap);
  };
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', persistSessionSnapshot);
    window.addEventListener('beforeunload', persistSessionSnapshot);
  }
}

if (typeof window !== 'undefined') {
  void usePlayerStore.getState().hydratePlaylists();
}

// Persistencia de la cola: siempre guarda únicamente la sesión de YouTube/Radio para no perderla al cambiar a Spotify
let queueSaveTimer: ReturnType<typeof setTimeout> | undefined;
usePlayerStore.subscribe((state, prev) => {
  const ytQueueChanged =
    state.activeMusicPlatform === 'youtube'
      ? state.queue !== prev.queue || state.queueIndex !== prev.queueIndex
      : state.youtubeSession.queue !== prev.youtubeSession.queue ||
        state.youtubeSession.queueIndex !== prev.youtubeSession.queueIndex;
  if (!ytQueueChanged) return;
  const tracksToSave =
    state.activeMusicPlatform === 'youtube' ? state.queue : state.youtubeSession.queue;
  const indexToSave =
    state.activeMusicPlatform === 'youtube' ? state.queueIndex : state.youtubeSession.queueIndex;
  clearTimeout(queueSaveTimer);
  queueSaveTimer = setTimeout(() => StorageService.saveQueue(tracksToSave, indexToSave), 500);
});
