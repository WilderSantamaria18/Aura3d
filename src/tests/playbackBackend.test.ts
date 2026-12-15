import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = function () {
    return new Proxy({}, { get: () => () => undefined, set: () => true });
  };
});

import {
  localAudioBackend,
  spotifySdkBackend,
  youtubeIframeBackend,
  youtubeStreamBackend,
} from '../services/playback/backends';
import { playbackController } from '../services/playback/playbackController';
import type { PlaybackEnv } from '../services/playback/types';
import { usePlayerStore } from '../stores/playerStore';
import type { Track } from '../types/audio';

const ytTrack: Track = {
  id: 'yt_dQw4w9WgXcQ',
  youtubeId: 'dQw4w9WgXcQ',
  title: 'Test YT Song',
  artist: 'Test Artist',
  duration: 212,
  sourceType: 'youtube',
  addedAt: 1,
};

const spTrackWithYt: Track = {
  id: 'spotify:track:abc123',
  spotifyUri: 'spotify:track:abc123',
  youtubeId: 'dQw4w9WgXcQ',
  title: 'Spotify Track',
  artist: 'Spotify Artist',
  duration: 200,
  sourceType: 'spotify',
  addedAt: 1,
};

const localTrack: Track = {
  id: 'local_1',
  title: 'Local Track',
  artist: 'Local',
  duration: 180,
  url: 'blob:http://localhost/123',
  sourceType: 'local',
  addedAt: 1,
};

describe('PlaybackBackend & PlaybackController — máquina de estados única', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      activeMusicPlatform: 'youtube',
      activePlaybackBackend: null,
      isSpotifyYouTubeFallback: false,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
    });
  });

  it('canPlay respeta estrictamente el entorno (Electron con/sin Widevine, Vercel, móvil, Premium)', () => {
    const electronNoDrm: PlaybackEnv = {
      isElectron: true,
      isVercel: false,
      isMobile: false,
      hasWidevineDrm: false,
      isSpotifyPremium: true,
      hasNativeStreamBackend: true,
    };
    const electronCastlabsDrm: PlaybackEnv = {
      isElectron: true,
      isVercel: false,
      isMobile: false,
      hasWidevineDrm: true,
      isSpotifyPremium: true,
      hasNativeStreamBackend: true,
    };
    const vercelMobile: PlaybackEnv = {
      isElectron: false,
      isVercel: true,
      isMobile: true,
      hasWidevineDrm: false,
      isSpotifyPremium: true,
      hasNativeStreamBackend: false,
    };
    const desktopWebPremiumDrm: PlaybackEnv = {
      isElectron: false,
      isVercel: true,
      isMobile: false,
      hasWidevineDrm: true,
      isSpotifyPremium: true,
      hasNativeStreamBackend: false,
    };

    // spotify-sdk habilitado en Desktop Web y Electron Castlabs ECS cuando hay Widevine + Premium
    expect(spotifySdkBackend.canPlay(spTrackWithYt, electronNoDrm)).toBe(false);
    expect(spotifySdkBackend.canPlay(spTrackWithYt, electronCastlabsDrm)).toBe(true);
    expect(spotifySdkBackend.canPlay(spTrackWithYt, vercelMobile)).toBe(false);
    expect(spotifySdkBackend.canPlay(spTrackWithYt, desktopWebPremiumDrm)).toBe(true);

    // youtube-stream solo en Electron con backend nativo (nunca en Vercel)
    expect(youtubeStreamBackend.canPlay(ytTrack, electronNoDrm)).toBe(true);
    expect(youtubeStreamBackend.canPlay(ytTrack, vercelMobile)).toBe(false);
    expect(youtubeStreamBackend.canPlay(ytTrack, desktopWebPremiumDrm)).toBe(false);

    // youtube-iframe funciona en Electron y Vercel
    expect(youtubeIframeBackend.canPlay(ytTrack, electronNoDrm)).toBe(true);
    expect(youtubeIframeBackend.canPlay(ytTrack, vercelMobile)).toBe(true);

    // local funciona con archivos/blobs
    expect(localAudioBackend.canPlay(localTrack, electronNoDrm)).toBe(true);
  });

  it('aislamiento estricto Spotify ↔ YouTube: una pista de Spotify sin Widevine jamás hace fallback a YouTube', async () => {
    const vercelFreeEnv: PlaybackEnv = {
      isElectron: false,
      isVercel: true,
      isMobile: false,
      hasWidevineDrm: false,
      isSpotifyPremium: false,
      hasNativeStreamBackend: false,
    };

    expect(playbackController.resolveBackendChain(spTrackWithYt, vercelFreeEnv)).toEqual([]);

    const result = await playbackController.loadWithFallback(spTrackWithYt, {
      env: vercelFreeEnv,
      startAt: 12,
    });

    expect(result).toBeNull();
    expect(usePlayerStore.getState().isSpotifyYouTubeFallback).toBe(false);
  });

  it('actualiza estado y avanza cola únicamente ante eventos confirmados del backend activo', () => {
    playbackController.attachBackend('youtube-iframe', false);
    const endedSpy = vi.fn();
    const unsub = playbackController.onEnded(endedSpy);

    playbackController.reportEvent('youtube-iframe', { type: 'state', status: 'playing' });
    expect(usePlayerStore.getState().isPlaying).toBe(true);

    playbackController.reportEvent('youtube-iframe', { type: 'time', currentTime: 42.5, duration: 212 });
    expect(usePlayerStore.getState().currentTime).toBe(42.5);
    expect(usePlayerStore.getState().duration).toBe(212);

    // Eventos de un backend NO activo son ignorados
    playbackController.reportEvent('local', { type: 'state', status: 'paused' });
    expect(usePlayerStore.getState().isPlaying).toBe(true);

    // Evento `ended` dispara el manejador una sola vez (deduplicado)
    playbackController.reportEvent('youtube-iframe', { type: 'ended', trackId: ytTrack.id });
    playbackController.reportEvent('youtube-iframe', { type: 'ended', trackId: ytTrack.id });
    expect(endedSpy).toHaveBeenCalledTimes(1);

    unsub();
  });
});
