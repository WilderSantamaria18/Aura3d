/**
 * desktopBridge — Puente tipado y seguro entre React y el shell de escritorio Electron
 * (`window.auraDesktop` expuesto vía `electron/preload.cjs` con contextIsolation).
 *
 * En navegador/PWA todas las llamadas degradan limpiamente a no-ops seguros para que
 * la misma base de código corra 100 % igual en Web y Desktop.
 */

export type DesktopUpdateChannel = 'stable' | 'beta';

export type LibrespotStatus = 'running' | 'stopped' | 'missing-binary';

export interface LibrespotState {
  status: LibrespotStatus;
  deviceName: string;
  binaryPath: string;
  pid: number | null;
  restartAttempts: number;
  lastError: string | null;
}

export interface LibrespotBridge {
  getStatus: () => Promise<LibrespotState>;
  restart: () => Promise<LibrespotState>;
  onStatusChange: (cb: (state: LibrespotState) => void) => () => void;
}

export type MiniIslandPreset = 'island' | 'compact' | 'editorial' | 'minimal' | 'caustic';
export type MiniIslandPosition = 'top-center' | 'bottom-center' | 'bottom-right';

export interface MiniIslandConfig {
  enabled: boolean;
  preset: MiniIslandPreset;
  position: MiniIslandPosition;
}

export interface DesktopUpdateEvent {
  type: 'checking' | 'available' | 'not-available' | 'progress' | 'downloaded' | 'error';
  version?: string;
  notes?: string;
  sizeBytes?: number;
  downloadUrl?: string;
  assetName?: string;
  alternateDownloadUrl?: string | null;
  alternateAssetLabel?: string | null;
  percent?: number;
  bytesPerSecond?: number;
  message?: string;
}

export interface DesktopLocalTrack {
  path: string;
  fileUrl: string;
  title: string;
  artist: string;
  album?: string;
  format: string;
  sizeBytes: number;
  lrcText?: string;
}

export interface AuraDesktopApi {
  isDesktop: true;
  platform: 'win32' | 'darwin' | 'linux' | string;
  appVersion: string;
  backendUrl: string;
  windowControls: {
    minimize: () => void;
    toggleMaximize: () => void;
    close: () => void;
    isMaximized: () => Promise<boolean>;
    onMaximizedChange?: (cb: (maximized: boolean) => void) => () => void;
    setZoom?: (action: 'in' | 'out' | 'reset' | number) => Promise<number>;
    getZoom?: () => Promise<number>;
    onVisibilityChange: (cb: (visible: boolean) => void) => () => void;
  };
  updater: {
    check: (channel?: DesktopUpdateChannel) => Promise<void>;
    download: () => Promise<void>;
    quitAndInstall: () => Promise<void>;
    setChannel: (channel: DesktopUpdateChannel) => Promise<void>;
    onEvent: (cb: (ev: DesktopUpdateEvent) => void) => () => void;
    getUninstallInfo?: () => Promise<{
      canUninstall: boolean;
      isPackaged: boolean;
      platform: string;
      method: 'nsis' | 'windows-settings' | 'appimage' | 'deb' | 'manual';
      uninstallerPath?: string;
      hint?: string;
    }>;
    uninstallApp?: () => Promise<{
      ok: boolean;
      cancelled?: boolean;
      method?: string;
      hint?: string;
      error?: string;
    }>;
  };
  media: {
    onCommand: (
      cb: (cmd: 'play-pause' | 'next' | 'previous' | 'stop' | `seek:${string}`) => void
    ) => () => void;
    updatePlaybackState: (state: {
      isPlaying: boolean;
      title?: string;
      artist?: string;
      album?: string;
      coverUrl?: string;
      currentTime?: number;
      duration?: number;
      primaryColor?: string;
      secondaryColor?: string;
      accentColor?: string;
      glowColor?: string;
      activeLyric?: string;
    }) => void;
  };
  localLibrary: {
    pickFolders: () => Promise<string[]>;
    scanFolders: (folders: string[]) => Promise<DesktopLocalTrack[]>;
  };
  discord: {
    setEnabled: (enabled: boolean) => Promise<void>;
  };
  deepLinks: {
    onOpenUrl: (cb: (url: string) => void) => () => void;
    onOpenFiles: (cb: (paths: string[]) => void) => () => void;
  };
  auth?: {
    openExternal: (url: string) => Promise<boolean>;
    signInYouTube?: () => Promise<{
      ok: boolean;
      cookie?: string;
      visitorData?: string;
      dataSyncId?: string;
      user?: { name: string; picture: string };
      cancelled?: boolean;
      error?: string;
    }>;
    clearYouTubeCookies?: () => Promise<boolean>;
  };
  vault?: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<boolean>;
    delete: (key: string) => Promise<boolean>;
  };
  miniIsland?: {
    setConfig: (config: MiniIslandConfig) => void;
    preview: (config: MiniIslandConfig) => void;
  };
  cover?: {
    fetchDataUrl: (url: string) => Promise<string | null>;
  };
  librespot?: LibrespotBridge;
  diagnostics?: {
    getWidevineStatus?: () => Promise<{ available: boolean; components?: unknown; error?: string }>;
    getMemoryStats?: () => Promise<{
      totalMb: number;
      rendererMb: number;
      gpuMb: number;
      mainMb: number;
      processCount: number;
    }>;
    trimMemory?: () => Promise<{ ok: boolean; error?: string }>;
    clearAppCache?: () => Promise<{ ok: boolean; freedBytes: number; error?: string }>;
    hardReload?: () => Promise<{ ok: boolean; error?: string }>;
  };
}

declare global {
  interface Window {
    auraDesktop?: AuraDesktopApi;
    electronAPI?: {
      isDesktop: true;
      platform: string;
      librespot?: LibrespotBridge;
      getLibrespotStatus?: () => Promise<LibrespotState>;
      restartLibrespot?: () => Promise<LibrespotState>;
      onLibrespotStatusChange?: (cb: (state: LibrespotState) => void) => () => void;
      clearAppCache?: () => Promise<{ ok: boolean; freedBytes: number; error?: string }>;
      hardReload?: () => Promise<{ ok: boolean; error?: string }>;
    };
  }
}

export function getLibrespotBridge(): LibrespotBridge | null {
  if (typeof window === 'undefined') return null;
  if (window.electronAPI?.librespot) return window.electronAPI.librespot;
  if (window.auraDesktop?.librespot) return window.auraDesktop.librespot;
  return null;
}

export function getDesktopApi(): AuraDesktopApi | null {
  if (typeof window === 'undefined') return null;
  return window.auraDesktop && window.auraDesktop.isDesktop ? window.auraDesktop : null;
}

export function isDesktopApp(): boolean {
  return getDesktopApi() !== null;
}

/** True en Electron Windows/Linux donde la ventana es frameless y requiere la cápsula de controles. */
export function hasFramelessWindowControls(): boolean {
  const desktop = getDesktopApi();
  return Boolean(desktop && desktop.platform !== 'darwin');
}

export function getAppVersion(): string {
  const desktop = getDesktopApi();
  if (desktop?.appVersion) return desktop.appVersion;
  return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
}

export function getAppBuildDate(): string {
  return typeof __BUILD_DATE__ !== 'undefined' ? __BUILD_DATE__ : '';
}

/** Resuelve la URL del backend (puerto dinámico en Desktop, env o localhost:4000 en Web). */
export function resolveBackendBaseUrl(): string {
  const desktop = getDesktopApi();
  if (desktop?.backendUrl) return desktop.backendUrl;
  const fromEnv = import.meta.env?.VITE_BACKEND_URL as string | undefined;
  if (fromEnv) return fromEnv;
  if (typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`;
  }
  return 'http://localhost:4000';
}
