/**
 * desktopRuntimeSync — Conecta los eventos nativos de Electron (teclas multimedia globales,
 * bandeja del sistema, minibarra flotante superior, zoom y deep links) con Zustand/AudioEngine
 * y reporta el estado actual de reproducción hacia el Tray, barra de tareas y Discord RPC.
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

  // 1. Escuchar comandos globales del sistema (teclas multimedia / Tray / minibarra superior)
  api.media.onCommand((cmd) => {
    const st = usePlayerStore.getState();
    if (cmd.startsWith('seek:')) {
      const sec = Number(cmd.slice(5));
      if (Number.isFinite(sec) && sec >= 0) {
        if (st.currentTrack?.isIframePlayback) {
          window.dispatchEvent(new CustomEvent('aura:youtube-seek', { detail: { seconds: sec } }));
        } else {
          audioEngine.seek(sec);
        }
        st.setCurrentTime(sec);
      }
      return;
    }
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

  // 2. Reportar cambios de pista, play/pause y progreso hacia Tray, Taskbar, Minibarra superior y Discord RPC
  let lastProgressPushAt = 0;
  const pushState = () => {
    const st = usePlayerStore.getState();
    lastProgressPushAt = Date.now();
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
    const metaChanged =
      state.isPlaying !== prev.isPlaying ||
      state.currentTrack?.id !== prev.currentTrack?.id ||
      state.currentTrack?.title !== prev.currentTrack?.title ||
      state.duration !== prev.duration;
    if (metaChanged) {
      pushState();
      return;
    }
    if (state.currentTime !== prev.currentTime && Date.now() - lastProgressPushAt >= 1000) {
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
      const base = resolveBackendBaseUrl();
      void (async () => {
        let token =
          provider === 'spotify'
            ? localStorage.getItem('auralis_jwt_token') ||
              localStorage.getItem('auralis_admin_jwt_token') ||
              localStorage.getItem('aura3d_auth_token') ||
              ''
            : localStorage.getItem('aura3d_auth_token') ||
              localStorage.getItem('auralis_jwt_token') ||
              '';
        if (!token) {
          const sRes = await fetch(`${base}/api/auth/session`, { method: 'POST' }).catch(() => null);
          const sData = sRes?.ok ? ((await sRes.json().catch(() => ({}))) as { token?: string }) : null;
          if (sData?.token) {
            token = sData.token;
            localStorage.setItem(provider === 'spotify' ? 'auralis_jwt_token' : 'aura3d_auth_token', token);
          }
        }
        const res = await fetch(`${base}/api/auth/oauth-complete`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ provider, code, state }),
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          usePlayerStore
            .getState()
            .setAudioError(errBody?.error || `No se pudo completar la vinculación con ${provider}.`);
          return;
        }
        if (provider === 'youtube') {
          youtubeAuthService.clearMemoryCache();
        }
        window.dispatchEvent(new CustomEvent('aura:oauth-completed', { detail: { provider } }));
      })();
    } catch {
      /* ignorar deep link malformado */
    }
  });

  // 4. Zoom fluido con Ctrl/Cmd + Rueda del ratón (persistido por Electron)
  let lastWheelZoomAt = 0;
  window.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !api.windowControls.setZoom) return;
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheelZoomAt < 70) return;
      lastWheelZoomAt = now;
      void api.windowControls.setZoom(e.deltaY < 0 ? 'in' : 'out');
    },
    { passive: false }
  );
}
