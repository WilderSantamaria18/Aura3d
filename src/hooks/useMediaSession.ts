import { useEffect, useRef } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { usePlaybackClockStore } from '../stores/playbackClockStore';
import { positionClock } from '../services/playbackClock';
import { useAudioPlayerActions } from './useAudioPlayer';
import { useSpotifyPlayer } from './useSpotifyPlayer';
import { isSpotifyActiveSource } from '../utils/spotifyRouting';
import { mediaSessionInfo, mediaSessionKey, mediaSessionPosition } from '../utils/mediaSessionMeta';

const SEEK_STEP_S = 10;

// Micro WAV sub-audible (0.5 s, 48 kHz mono 16-bit, onda senoidal de 18 Hz a ~-42 dBFS):
// Inaudible para el oído humano pero por encima del umbral de energía de Chromium AudioStreamMonitor
// (-50 dBFS), de modo que Windows 10/11 SMTC siempre detecte "Aura3D Studio" y muestre la canción
// en el panel de volumen, pantalla de bloqueo y controles Bluetooth en TODAS las fuentes.
let cachedSmtcCarrierUrl: string | null = null;
function getSilentWavDataUrl(): string {
  if (cachedSmtcCarrierUrl) return cachedSmtcCarrierUrl;
  const sampleRate = 48000;
  const sampleCount = 24000; // 0.5 s
  const dataBytes = sampleCount * 2; // 16-bit PCM
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  // 18 Hz a amplitud 260/32767 (~-42 dBFS): completamente inaudible, pasa AudioStreamMonitor
  const freq = 18;
  const amp = 260;
  for (let i = 0; i < sampleCount; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * freq * i) / sampleRate) * amp);
    view.setInt16(44 + i * 2, sample, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  cachedSmtcCarrierUrl = `data:audio/wav;base64,${btoa(bin)}`;
  return cachedSmtcCarrierUrl;
}

/**
 * Integra el reproductor con el sistema operativo (Media Session API): teclas multimedia,
 * auriculares Bluetooth, pantalla de bloqueo y centro de medios del navegador.
 * No se suscribe al estado con selectores: no provoca renders.
 */
export const useMediaSession = () => {
  const actions = useAudioPlayerActions();
  const spotify = useSpotifyPlayer();

  // Los manejadores se registran una vez y leen siempre las acciones vigentes desde el ref
  const live = useRef({ actions, spotify });
  useEffect(() => {
    live.current = { actions, spotify };
  });

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;

    const route = () => {
      const { actions: a, spotify: sp } = live.current;
      return isSpotifyActiveSource(usePlayerStore.getState()) ? { sp, a: null } : { sp: null, a };
    };

    const seekTo = (seconds: number) => {
      const { sp, a } = route();
      if (sp) void sp.seek(Math.round(seconds * 1000));
      else a?.seek(seconds);
    };

    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => { const { sp, a } = route(); if (sp) void sp.play(); else void a?.play(); }],
      ['pause', () => { const { sp, a } = route(); if (sp) void sp.pause(); else a?.pause(); }],
      ['stop', () => { const { sp, a } = route(); if (sp) void sp.pause(); else a?.pause(); }],
      ['nexttrack', () => { const { sp, a } = route(); if (sp) void sp.next(); else void a?.playNext(); }],
      ['previoustrack', () => { const { sp, a } = route(); if (sp) void sp.previous(); else void a?.playPrevious(); }],
      ['seekto', (d) => { if (typeof d.seekTime === 'number') seekTo(d.seekTime); }],
      ['seekforward', (d) => seekTo(usePlayerStore.getState().currentTime + (d.seekOffset ?? SEEK_STEP_S))],
      ['seekbackward', (d) => seekTo(Math.max(0, usePlayerStore.getState().currentTime - (d.seekOffset ?? SEEK_STEP_S)))],
    ];
    for (const [action, handler] of handlers) {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        /* acción no soportada por este navegador */
      }
    }

    let lastKey = '';
    let lastPositionAt = 0;
    let keepAliveAudio: HTMLAudioElement | null = null;

    const syncSmtcKeepAlive = (shouldRun: boolean) => {
      if (typeof Audio === 'undefined') return;
      if (shouldRun) {
        if (!keepAliveAudio) {
          try {
            keepAliveAudio = new Audio(getSilentWavDataUrl());
            keepAliveAudio.loop = true;
            keepAliveAudio.volume = 0.08;
          } catch {
            keepAliveAudio = null;
          }
        }
        if (keepAliveAudio && keepAliveAudio.paused) {
          void keepAliveAudio.play().catch(() => undefined);
        }
      } else if (keepAliveAudio && !keepAliveAudio.paused) {
        try {
          keepAliveAudio.pause();
        } catch {
          /* ignorar */
        }
      }
    };

    // Comandos provenientes de la Minibarra flotante superior, Bandeja del sistema y Barra de tareas de Windows
    const handleDesktopMediaCommand = (ev: Event) => {
      const cmd = (ev as CustomEvent<string>).detail;
      if (typeof cmd !== 'string') return;
      const { sp, a } = route();
      const st = usePlayerStore.getState();

      if (cmd.startsWith('seek:')) {
        const sec = Number(cmd.slice(5));
        if (Number.isFinite(sec) && sec >= 0) {
          seekTo(sec);
        }
        return;
      }
      if (cmd === 'play-pause') {
        if (sp) {
          void sp.togglePlayPause();
        } else if (st.isPlaying) {
          a?.pause();
        } else {
          void a?.play();
        }
      } else if (cmd === 'next') {
        if (sp) void sp.next();
        else void a?.playNext();
      } else if (cmd === 'previous' || cmd === 'prev') {
        // Más de 3 s de reproducción: volver al inicio de la canción (comportamiento estándar)
        const liveSec = Math.max(
          positionClock.nowSeconds(),
          usePlaybackClockStore.getState().currentTime || 0,
          st.currentTime || 0
        );
        if (liveSec > 3) {
          seekTo(0);
          return;
        }
        if (sp) void sp.previous();
        else void a?.playPrevious();
      } else if (cmd === 'stop') {
        if (sp) void sp.pause();
        else a?.pause();
      }
    };
    window.addEventListener('aura:desktop-media-command', handleDesktopMediaCommand);

    const apply = () => {
      const { currentTrack, isPlaying, currentTime, duration, activePlaybackBackend } =
        usePlayerStore.getState();

      // Mantener activo el carrier sub-audible SOLO cuando no hay audio HTML5/SDK nativo directo
      // (p. ej. YouTube IFrame o Spotify Connect en teléfono) para que Windows SMTC muestre la canción
      // sin reproducir un segundo <audio> innecesario sobre el Web Playback SDK de Spotify.
      const needsSmtcBridge = Boolean(
        isPlaying && currentTrack && activePlaybackBackend !== 'spotify-sdk'
      );
      syncSmtcKeepAlive(needsSmtcBridge);

      const key = mediaSessionKey(currentTrack);
      if (key !== lastKey) {
        lastKey = key;
        const info = mediaSessionInfo(currentTrack);
        try {
          ms.metadata = info ? new MediaMetadata(info) : null;
        } catch {
          /* MediaMetadata rechazó la portada: se deja sin metadatos antes que romper */
        }
      }

      ms.playbackState = !currentTrack ? 'none' : isPlaying ? 'playing' : 'paused';

      // La posición se refresca como mucho una vez por segundo
      const now = performance.now();
      if (now - lastPositionAt >= 1000) {
        lastPositionAt = now;
        const pos = mediaSessionPosition(duration || currentTrack?.duration || 0, currentTime);
        if (pos) {
          try {
            ms.setPositionState(pos);
          } catch {
            /* valores fuera de rango durante un cambio de pista */
          }
        }
      }
    };

    apply();
    const unsubscribe = usePlayerStore.subscribe((state, prev) => {
      // El store cambia decenas de veces por segundo (bpm, pulso, intensidad…): solo importan estos campos
      if (
        state.currentTrack === prev.currentTrack &&
        state.isPlaying === prev.isPlaying &&
        state.currentTime === prev.currentTime &&
        state.duration === prev.duration
      ) {
        return;
      }
      apply();
    });

    return () => {
      unsubscribe();
      window.removeEventListener('aura:desktop-media-command', handleDesktopMediaCommand);
      syncSmtcKeepAlive(false);
      keepAliveAudio = null;
      for (const [action] of handlers) {
        try {
          ms.setActionHandler(action, null);
        } catch {
          /* ignorar */
        }
      }
      ms.metadata = null;
      ms.playbackState = 'none';
    };
  }, []);
};
