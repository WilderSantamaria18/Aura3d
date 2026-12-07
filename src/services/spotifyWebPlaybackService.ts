/**
 * spotifyWebPlaybackService — Dispositivo Spotify Connect integrado dentro de Auralis Studio
 * usando el oficial Spotify Web Playback SDK (`https://sdk.scdn.co/spotify-player.js`).
 *
 * Permite reproducir canciones de Spotify Premium directamente desde Auralis sin necesidad
 * de tener abierta la aplicación oficial de Spotify en escritorio o móvil.
 */

declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: {
      Player: new (options: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifySdkPlayer;
    };
  }
}

interface SpotifySdkPlayer {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  addListener: (event: string, cb: (payload: Record<string, unknown>) => void) => void;
  setVolume: (vol: number) => Promise<void>;
  activateElement?: () => Promise<void>;
}

const SDK_SRC = 'https://sdk.scdn.co/spotify-player.js';

let playerInstance: SpotifySdkPlayer | null = null;
let deviceId: string | null = null;
let isConnecting = false;
let sdkScriptLoaded = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => fn());
}

function loadSdkScript(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  if (window.Spotify?.Player) {
    sdkScriptLoaded = true;
    return Promise.resolve(true);
  }
  if (sdkScriptLoaded) return Promise.resolve(Boolean(window.Spotify?.Player));

  return new Promise((resolve) => {
    const prevReady = window.onSpotifyWebPlaybackSDKReady;
    const timeout = window.setTimeout(() => resolve(false), 8000);
    window.onSpotifyWebPlaybackSDKReady = () => {
      window.clearTimeout(timeout);
      sdkScriptLoaded = true;
      prevReady?.();
      resolve(true);
    };

    const existing = document.querySelector(`script[src="${SDK_SRC}"]`);
    if (!existing) {
      const script = document.createElement('script');
      script.src = SDK_SRC;
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        resolve(false);
      };
      document.head.appendChild(script);
    }
  });
}

export const spotifyWebPlaybackService = {
  getDeviceId(): string | null {
    return deviceId;
  },

  isReady(): boolean {
    return Boolean(deviceId);
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  async ensureConnected(fetchToken: () => Promise<string | null>): Promise<string | null> {
    if (deviceId) return deviceId;
    if (isConnecting) return null;
    isConnecting = true;

    try {
      const initialToken = await fetchToken();
      if (!initialToken) return null;

      const loaded = await loadSdkScript();
      if (!loaded || !window.Spotify?.Player) return null;

      if (playerInstance) {
        try {
          playerInstance.disconnect();
        } catch {
          /* ignorar */
        }
        playerInstance = null;
      }

      const player = new window.Spotify.Player({
        name: 'Auralis Studio',
        volume: 0.85,
        getOAuthToken: (cb) => {
          void fetchToken().then((t) => {
            if (t) cb(t);
          });
        },
      });

      const readyPromise = new Promise<string | null>((resolve) => {
        const timer = window.setTimeout(() => resolve(null), 7000);
        player.addListener('ready', (payload) => {
          window.clearTimeout(timer);
          deviceId = typeof payload?.device_id === 'string' ? payload.device_id : null;
          notify();
          resolve(deviceId);
        });
        player.addListener('not_ready', () => {
          deviceId = null;
          notify();
        });
        player.addListener('account_error', () => {
          window.clearTimeout(timer);
          deviceId = null;
          notify();
          resolve(null);
        });
        player.addListener('authentication_error', () => {
          window.clearTimeout(timer);
          deviceId = null;
          notify();
          resolve(null);
        });
      });

      playerInstance = player;
      const ok = await player.connect();
      if (!ok) return null;
      return await readyPromise;
    } catch {
      return null;
    } finally {
      isConnecting = false;
    }
  },

  activateAudioElement(): void {
    try {
      void playerInstance?.activateElement?.();
    } catch {
      /* ignorar */
    }
  },

  disconnect(): void {
    if (playerInstance) {
      try {
        playerInstance.disconnect();
      } catch {
        /* ignorar */
      }
      playerInstance = null;
    }
    deviceId = null;
    notify();
  },
};
