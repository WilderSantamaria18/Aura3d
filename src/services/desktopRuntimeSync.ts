/**
 * desktopRuntimeSync — Conecta los eventos nativos de Electron (teclas multimedia globales,
 * bandeja del sistema, deep links) con Zustand/AudioEngine y reporta el estado actual de
 * reproducción hacia el System Tray y Discord Rich Presence.
 */

import { getDesktopApi } from './desktopBridge';
import { usePlayerStore } from '../stores/playerStore';
import { audioEngine } from './audioEngine';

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
}
