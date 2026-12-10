/**
 * desktopRuntimeSync — Conecta los eventos nativos de Electron (teclas multimedia globales,
 * bandeja del sistema, deep links) con Zustand/AudioEngine y reporta el estado actual de
 * reproducción hacia el System Tray y Discord Rich Presence.
 */

import { getDesktopApi, resolveBackendBaseUrl } from './desktopBridge';
import { usePlayerStore } from '../stores/playerStore';
import { audioEngine } from './audioEngine';
import { youtubeAuthService } from './youtubeAuthService';

let installed = false;

export function installDesktopRuntimeSync(): void {
  if (installed || typeof window === 'undefined') return;
  const api = getDesktopApi();
  if (!api) return;
  installed = true;

  // 1. Escuchar comandos globales del sistema (teclas multimedia / menú del Tray)
  api.media.onCommand((cmd) => {
    const st = usePlayerStore.getState();
    if (cmd === 'play-pause') {
      if (st.currentTrack?.isIframePlayback) {
        st.togglePlay();
      } else if (st.isPlaying) {
        audioEngine.pause();
        st.setIsPlaying(false);
      } else {
        void audioEngine.play().catch(() => undefined);
        st.setIsPlaying(true);
      }
    } else if (cmd === 'next') {
      st.nextTrack();
    } else if (cmd === 'previous') {
      st.previousTrack();
    } else if (cmd === 'stop') {
      audioEngine.pause();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('aura:youtube-pause'));
      }
      st.setIsPlaying(false);
    }
  });

  // 2. Reportar cambios de pista / play-pause hacia Tray y Discord RPC
  const pushState = () => {
    const st = usePlayerStore.getState();
    api.media.updatePlaybackState({
      isPlaying: st.isPlaying,
      title: st.currentTrack?.title,
      artist: st.currentTrack?.artist,
      album: st.currentTrack?.album,
      coverUrl: st.currentTrack?.coverUrl,
      currentTime: st.currentTime,
      duration: st.duration,
    });
  };
  pushState();

  usePlayerStore.subscribe((state, prev) => {
    if (
      state.isPlaying !== prev.isPlaying ||
      state.currentTrack?.id !== prev.currentTrack?.id ||
      state.currentTrack?.title !== prev.currentTrack?.title
    ) {
      pushState();
    }
  });

  // 3. Recibir deep link `aura3d://auth?provider=youtube|spotify&code=...&state=...` desde Cloudflare Worker
  api.deepLinks.onOpenUrl((rawUrl) => {
    if (!rawUrl || !rawUrl.startsWith('aura3d://auth')) return;
    try {
      const parsed = new URL(rawUrl);
      const provider = parsed.searchParams.get('provider') || '';
      const code = parsed.searchParams.get('code') || '';
      const state = parsed.searchParams.get('state') || '';
      const error = parsed.searchParams.get('error') || '';
      if (error) {
        usePlayerStore.getState().setAudioError(`Error al conectar ${provider}: ${error}`);
        return;
      }
      if (!code || (provider !== 'youtube' && provider !== 'spotify')) return;
      const token = localStorage.getItem('aura3d_auth_token') || '';
      void fetch(`${resolveBackendBaseUrl()}/api/auth/oauth-complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ provider, code, state }),
      }).then((res) => {
        if (!res.ok) return;
        youtubeAuthService.clearMemoryCache();
        window.dispatchEvent(new CustomEvent('aura:oauth-completed', { detail: { provider } }));
      });
    } catch {
      /* ignorar deep link malformado */
    }
  });
}
