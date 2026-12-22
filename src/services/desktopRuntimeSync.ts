/**
 * desktopRuntimeSync — Conecta los eventos nativos de Electron (teclas multimedia globales,
 * bandeja del sistema, minibarra flotante superior, zoom y deep links) con Zustand/AudioEngine
 * y reporta el estado actual de reproducción hacia el Tray, barra de tareas y Discord RPC.
 */

import { getDesktopApi, resolveBackendBaseUrl } from './desktopBridge';
import { usePlayerStore } from '../stores/playerStore';
import { usePlaybackClockStore } from '../stores/playbackClockStore';
import { youtubeAuthService } from './youtubeAuthService';
import { miniIslandService } from './miniIslandService';
import { getActiveLyric, subscribeActiveLyric } from './lyrics/lyricsSyncBus';
import { getLatestChameleonColors, subscribeChameleonColors } from '../hooks/useChameleonPalette';
import { upgradeCoverUrl } from '../utils/coverUrlUpgrade';

let installed = false;

export function installDesktopRuntimeSync(): void {
  if (installed || typeof window === 'undefined') return;
  const api = getDesktopApi();
  if (!api) return;
  installed = true;

  // Sincronizar preset de minibarra flotante guardado al arrancar Desktop
  miniIslandService.get();

  // 1. Escuchar comandos globales del sistema (teclas multimedia / Tray / Barra de tareas / Minibarra superior)
  // Se delegan mediante evento al hook `useMediaSession` que tiene las acciones reales de YouTube, Local y Spotify.
  api.media.onCommand((cmd) => {
    window.dispatchEvent(new CustomEvent('aura:desktop-media-command', { detail: cmd }));
  });

  // 2. Reportar cambios de pista, play/pause, paleta cromática de portada, verso activo y progreso
  // hacia Tray, Taskbar, Isla Dinámica Electron y Discord RPC
  let lastProgressPushAt = 0;
  const resolveMiniCoverUrl = (track: ReturnType<typeof usePlayerStore.getState>['currentTrack']): string | undefined => {
    if (!track) return undefined;
    const upgraded = upgradeCoverUrl(track.coverUrl, 480);
    if (upgraded) return upgraded;
    const ytId =
      track.youtubeId ||
      (track.id && track.id.startsWith('yt_') ? track.id.slice(3) : undefined);
    if (ytId) return `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
    return track.coverUrl || undefined;
  };

  const pushState = () => {
    const st = usePlayerStore.getState();
    const clock = usePlaybackClockStore.getState();
    const colors = getLatestChameleonColors();
    lastProgressPushAt = Date.now();
    api.media.updatePlaybackState({
      isPlaying: st.isPlaying,
      title: st.currentTrack?.title,
      artist: st.currentTrack?.artist,
      album: st.currentTrack?.album,
      coverUrl: resolveMiniCoverUrl(st.currentTrack),
      currentTime: clock.currentTime || st.currentTime,
      duration: clock.duration || st.duration || st.currentTrack?.duration || 0,
      primaryColor: colors.primary,
      secondaryColor: colors.secondary,
      accentColor: colors.accent,
      glowColor: colors.glow,
      activeLyric: getActiveLyric(),
    });
  };
  pushState();

  subscribeChameleonColors(() => {
    pushState();
  });

  subscribeActiveLyric(() => {
    pushState();
  });

  usePlaybackClockStore.subscribe((clock, prevClock) => {
    if (
      Math.floor(clock.currentTime) !== Math.floor(prevClock.currentTime) &&
      Date.now() - lastProgressPushAt >= 1000
    ) {
      pushState();
    }
  });

  usePlayerStore.subscribe((state, prev) => {
    const metaChanged =
      state.isPlaying !== prev.isPlaying ||
      state.currentTrack?.id !== prev.currentTrack?.id ||
      state.currentTrack?.title !== prev.currentTrack?.title ||
      state.currentTrack?.coverUrl !== prev.currentTrack?.coverUrl ||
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
