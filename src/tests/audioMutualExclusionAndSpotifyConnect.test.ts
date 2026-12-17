import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = function () {
    return new Proxy({}, { get: () => () => undefined, set: () => true });
  };
});

import { usePlayerStore } from '../stores/playerStore';
import {
  SPOTIFY_SDK_DEVICE_NAME,
  handleSdkStateSnapshot,
} from '../services/spotifyWebPlaybackService';
import { positionClock } from '../services/playbackClock';

describe('Exclusión mutua estricta (stopAllExcept + playbackGen)', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      activeMusicPlatform: 'youtube',
      activeSource: 'youtube',
      isPlaying: false,
      isSpotifyYouTubeFallback: false,
      spotifyConnectMode: 'idle',
      spotifyActiveDeviceId: null,
      spotifyActiveDeviceName: null,
      spotifyFallbackReason: null,
    });
  });

  it('stopAllExcept("spotify-sdk") detiene YouTube pero conserva Spotify SDK', () => {
    const events: string[] = [];
    const onYtStop = () => events.push('yt-stop');
    const onSpStop = () => events.push('sp-stop');
    const onDetach = () => events.push('detach');
    const fakeWindow = {
      dispatchEvent: (ev: Event) => {
        if (ev.type === 'aura:youtube-stop') onYtStop();
        if (ev.type === 'aura:spotify-stop') onSpStop();
        if (ev.type === 'aura:playback-detach') onDetach();
        return true;
      },
    };
    const origWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
    try {
      usePlayerStore.getState().stopAllExcept('spotify-sdk');
      expect(events).toContain('yt-stop');
      expect(events).not.toContain('sp-stop');
      expect(events).toContain('detach');
    } finally {
      Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true });
    }
  });

  it('stopAllExcept("youtube-iframe") detiene Spotify pero no detiene YouTube IFrame', () => {
    const events: string[] = [];
    const fakeWindow = {
      dispatchEvent: (ev: Event) => {
        events.push(ev.type);
        return true;
      },
    };
    const origWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
    try {
      usePlayerStore.getState().stopAllExcept('youtube-iframe');
      expect(events).toContain('aura:spotify-stop');
      expect(events).not.toContain('aura:youtube-stop');
      expect(events).toContain('aura:playback-detach');
    } finally {
      Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true });
    }
  });

  it('playbackGen invalida cargas anteriores y switchMusicPlatform aísla contexto y detiene motores', () => {
    const store = usePlayerStore.getState();
    const g1 = store.nextPlaybackGen();
    expect(usePlayerStore.getState().isPlaybackGenCurrent(g1)).toBe(true);

    const g2 = usePlayerStore.getState().nextPlaybackGen();
    expect(usePlayerStore.getState().isPlaybackGenCurrent(g1)).toBe(false);
    expect(usePlayerStore.getState().isPlaybackGenCurrent(g2)).toBe(true);

    const dispatched: string[] = [];
    const fakeWindow = {
      dispatchEvent: (ev: Event) => {
        dispatched.push(ev.type);
        return true;
      },
    };
    const origWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
    try {
      usePlayerStore.getState().switchMusicPlatform('spotify');
      expect(usePlayerStore.getState().activeMusicPlatform).toBe('spotify');
      expect(usePlayerStore.getState().activeSource).toBe('spotify');
      expect(usePlayerStore.getState().isPlaybackGenCurrent(g2)).toBe(false);
      expect(dispatched).toContain('aura:youtube-stop');
      expect(dispatched).toContain('aura:spotify-stop');
    } finally {
      Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true });
    }
  });
});

describe('Spotify Web Playback SDK ("Aura Studio") y handoff a otro dispositivo', () => {
  it('usa exactamente "Aura Studio" como nombre del dispositivo Spotify Connect', () => {
    expect(SPOTIFY_SDK_DEVICE_NAME).toBe('Aura Studio');
  });

  it('al recibir player_state_changed(null), pasa a modo remoto y corta audio local/reloj', () => {
    usePlayerStore.setState({
      activeMusicPlatform: 'spotify',
      isSpotifyYouTubeFallback: true,
      spotifyConnectMode: 'youtube-fallback',
    });
    positionClock.sync(12000, true);

    const ytStopSpy = vi.fn();
    const fakeWindow = {
      dispatchEvent: (ev: Event) => {
        if (ev.type === 'aura:youtube-stop') ytStopSpy();
        return true;
      },
    };
    const origWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
    try {
      handleSdkStateSnapshot(null, true);
      const st = usePlayerStore.getState();
      expect(st.spotifyConnectMode).toBe('remote');
      expect(st.isSpotifyYouTubeFallback).toBe(false);
      expect(ytStopSpy).toHaveBeenCalled();
      expect(positionClock.getAnchor().playing).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true });
    }
  });

  it('switchMusicPlatform("spotify", { keepBackend: "spotify-sdk" }) corta YouTube sin auto-pausar Spotify y el sondeo 250ms no dispara stopAllExcept repetido', () => {
    usePlayerStore.setState({
      activeMusicPlatform: 'youtube',
      activeSource: 'youtube',
      isPlaying: true,
    });

    const events: string[] = [];
    const fakeWindow = {
      dispatchEvent: (ev: Event) => {
        events.push(ev.type);
        return true;
      },
    };
    const origWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
    try {
      const playingSnap = {
        paused: false,
        loading: false,
        position: 5000,
        duration: 180000,
        track_window: {
          current_track: {
            id: 'trk1',
            uri: 'spotify:track:trk1',
            name: 'Cancion 1',
            duration_ms: 180000,
            artists: [{ name: 'Artista' }],
            album: { name: 'Album', images: [] },
          },
        },
      };

      // Primer evento de reproducción desde Spotify SDK estando en YouTube: cambia a Spotify y silencia YouTube sin enviar aura:spotify-stop
      handleSdkStateSnapshot(playingSnap, true);
      expect(usePlayerStore.getState().activeMusicPlatform).toBe('spotify');
      expect(events.filter((e) => e === 'aura:youtube-stop').length).toBe(1);
      expect(events).not.toContain('aura:spotify-stop');

      // Sondeos sucesivos de 250ms no deben repetir aura:youtube-stop ni disparar releaseSources 4 veces por segundo
      handleSdkStateSnapshot({ ...playingSnap, position: 5250 }, false);
      handleSdkStateSnapshot({ ...playingSnap, position: 5500 }, false);
      expect(events.filter((e) => e === 'aura:youtube-stop').length).toBe(1);
    } finally {
      Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true });
    }
  });

  it('cortacircuito anti-bucle: si el SDK salta >3 canciones en <2.5s al inicio (position < 1500ms), frena el bucle y marca error', () => {
    usePlayerStore.setState({
      activeMusicPlatform: 'spotify',
      activeSource: 'spotify',
      isPlaying: true,
      spotifyConnectMode: 'sdk',
      spotifyFallbackReason: null,
    });

    const fakeWindow = {
      dispatchEvent: () => true,
    };
    const origWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
    try {
      for (let i = 1; i <= 5; i += 1) {
        handleSdkStateSnapshot(
          {
            paused: false,
            loading: false,
            position: 120,
            duration: 180000,
            track_window: {
              current_track: {
                id: `loop-trk-${i}`,
                uri: `spotify:track:loop-trk-${i}`,
                name: `Loop Track ${i}`,
                duration_ms: 180000,
                artists: [{ name: 'Artista' }],
                album: { name: 'Album', images: [] },
              },
            },
          },
          true
        );
      }

      const st = usePlayerStore.getState();
      expect(st.isPlaying).toBe(false);
      expect(positionClock.getAnchor().playing).toBe(false);
      expect(st.spotifyFallbackReason).toMatch(/saltos rápidos|Widevine|Spotify/i);
    } finally {
      Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true });
    }
  });
});
