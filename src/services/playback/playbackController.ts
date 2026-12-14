import type { Track } from '../../types/audio';
import { usePlayerStore } from '../../stores/playerStore';
import {
  ALL_PLAYBACK_BACKENDS,
  extractYouTubeVideoId,
  youtubeIframeBackend,
} from './backends';
import {
  detectPlaybackEnv,
  type PlaybackBackend,
  type PlaybackBackendId,
  type PlaybackEnv,
  type PlaybackEvent,
} from './types';

type EndedHandler = (ctx: {
  backendId: PlaybackBackendId;
  trackId?: string;
  platform: 'youtube' | 'spotify';
}) => void | Promise<void>;

/**
 * PlaybackController — Máquina de estados única para todos los motores de reproducción.
 *
 * Responsabilidades:
 *  1. Seleccionar el `PlaybackBackend` óptimo mediante `canPlay(track, env)`.
 *  2. Hacer fallback automático y controlado (`spotify-sdk` / `youtube-stream` -> `youtube-iframe`)
 *     sin lanzar excepciones no capturadas ni trabar la cola.
 *  3. Actualizar `playerStore` únicamente ante eventos confirmados (`state`, `time`, `ended`, `error`).
 *  4. Eliminar eventos sueltos paralelos como `aura:spotify-local-ended`.
 */
class PlaybackController {
  private activeBackend: PlaybackBackend | null = null;
  private unsubscribers: Array<() => void> = [];
  private endedHandlers = new Set<EndedHandler>();
  private lastEndedKey = '';
  private lastEndedAt = 0;

  getActiveBackend(): PlaybackBackend | null {
    return this.activeBackend;
  }

  getActiveBackendId(): PlaybackBackendId | null {
    return this.activeBackend?.id ?? null;
  }

  /** Selecciona la cadena ordenada de backends válidos para una pista y entorno dados. */
  resolveBackendChain(track: Track, env: PlaybackEnv): PlaybackBackend[] {
    const order: PlaybackBackendId[] =
      track.sourceType === 'spotify'
        ? ['spotify-sdk', 'youtube-stream', 'youtube-iframe']
        : track.file || track.sourceType === 'local' || track.sourceType === 'radio'
          ? ['local']
          : ['youtube-stream', 'youtube-iframe', 'local'];

    return order
      .map((id) => ALL_PLAYBACK_BACKENDS[id])
      .filter((backend) => backend.canPlay(track, env));
  }

  /** Registra un manejador único para avanzar la cola cuando el backend activo confirma `ended`. */
  onEnded(handler: EndedHandler): () => void {
    this.endedHandlers.add(handler);
    return () => {
      this.endedHandlers.delete(handler);
    };
  }

  /** Desconecta la suscripción de tiempo/estado del backend saliente salvo que coincida con `keep`. */
  detachIfNot(keep: PlaybackBackendId | null): void {
    if (this.activeBackend && this.activeBackend.id !== keep) {
      this.detachListeners();
      this.activeBackend = null;
    }
  }

  /** Vincula un backend concreto como activo (útil cuando un componente ya montó el reproductor). */
  attachBackend(backendId: PlaybackBackendId, isSpotifyYouTubeFallback = false): void {
    const next = ALL_PLAYBACK_BACKENDS[backendId];
    if (!next) return;

    if (this.activeBackend?.id !== next.id) {
      this.detachListeners();
      this.activeBackend = next;
      this.unsubscribers = [
        next.on('state', (e) => this.handleEvent(next.id, e)),
        next.on('time', (e) => this.handleEvent(next.id, e)),
        next.on('ended', (e) => this.handleEvent(next.id, e)),
        next.on('error', (e) => this.handleEvent(next.id, e)),
      ];
    }

    usePlayerStore.setState({
      activePlaybackBackend: backendId,
      isSpotifyYouTubeFallback,
    });
  }

  /** Carga una pista pasando por la cadena de `canPlay` con fallback automático. */
  async loadWithFallback(
    track: Track,
    options?: { startAt?: number; env?: PlaybackEnv; isSpotifyPremium?: boolean }
  ): Promise<{ backendId: PlaybackBackendId; isSpotifyYouTubeFallback: boolean } | null> {
    const env =
      options?.env ?? (await detectPlaybackEnv({ isSpotifyPremium: options?.isSpotifyPremium }));
    const chain = this.resolveBackendChain(track, env);

    for (const backend of chain) {
      const isFallback =
        track.sourceType === 'spotify' &&
        (backend.id === 'youtube-iframe' || backend.id === 'youtube-stream');
      try {
        this.attachBackend(backend.id, isFallback);
        await backend.load(track, options?.startAt ?? 0);
        return { backendId: backend.id, isSpotifyYouTubeFallback: isFallback };
      } catch (err) {
        console.warn(`[PlaybackController] Backend ${backend.id} falló, probando siguiente:`, err);
        if (backend.id === 'youtube-stream' && extractYouTubeVideoId(track)) {
          usePlayerStore.getState().setAudioError(null);
        }
      }
    }

    // Último intento controlado con youtube-iframe si existe videoId
    if (youtubeIframeBackend.canPlay(track, env)) {
      const isFallback = track.sourceType === 'spotify';
      this.attachBackend('youtube-iframe', isFallback);
      await youtubeIframeBackend.load(track, options?.startAt ?? 0);
      return { backendId: 'youtube-iframe', isSpotifyYouTubeFallback: isFallback };
    }

    return null;
  }

  /** Permite que adaptadores nativos (GlobalYouTubePlayer / audioEngine) emitan eventos confirmados. */
  reportEvent(backendId: PlaybackBackendId, event: PlaybackEvent): void {
    ALL_PLAYBACK_BACKENDS[backendId]?.notifyEvent(event);
  }

  play(): void {
    this.activeBackend?.play();
  }

  pause(): void {
    this.activeBackend?.pause();
  }

  seek(sec: number): void {
    this.activeBackend?.seek(sec);
  }

  private detachListeners(): void {
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers = [];
  }

  private handleEvent(backendId: PlaybackBackendId, event: PlaybackEvent): void {
    if (this.activeBackend?.id !== backendId) return;

    if (event.type === 'state') {
      usePlayerStore.setState((st) => ({
        isPlaying: event.status === 'playing',
        playbackStatus:
          event.status === 'playing'
            ? 'playing'
            : event.status === 'loading'
              ? 'loading'
              : st.playbackStatus === 'error' || st.playbackStatus === 'unavailable'
                ? st.playbackStatus
                : 'idle',
      }));
      return;
    }

    if (event.type === 'time') {
      usePlayerStore.setState({
        currentTime: event.currentTime,
        duration: event.duration > 0 ? event.duration : usePlayerStore.getState().duration,
      });
      return;
    }

    if (event.type === 'ended') {
      // Deduplicar eventos `ended` repetidos (< 600ms para la misma pista)
      const now = Date.now();
      const key = `${backendId}:${event.trackId || usePlayerStore.getState().currentTrack?.id || ''}`;
      if (key === this.lastEndedKey && now - this.lastEndedAt < 600) return;
      this.lastEndedKey = key;
      this.lastEndedAt = now;

      const platform = usePlayerStore.getState().activeMusicPlatform;
      this.endedHandlers.forEach((handler) => {
        void handler({ backendId, trackId: event.trackId, platform });
      });
      return;
    }

    if (event.type === 'error' && !event.recoverable) {
      usePlayerStore.setState({
        isPlaying: false,
        playbackStatus: 'error',
        playbackMessage: event.message,
      });
    }
  }
}

export const playbackController = new PlaybackController();

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('aura:playback-detach', (ev) => {
    const keep = (ev as CustomEvent<{ keep?: PlaybackBackendId | null }>).detail?.keep ?? null;
    playbackController.detachIfNot(keep);
  });
}
