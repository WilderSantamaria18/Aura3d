/**
 * useAudioPlayer — Central Audio Player Hook (Single Source of Truth)
 *
 * Enforces:
 *  1. Exactly ONE AudioContext and ONE <audio> element via AudioEngine singleton.
 *  2. Strict Web Audio DSP routing: Element -> Source -> Analyser -> Gain -> Destination.
 *  3. Clean node disconnection and stream teardown on track change.
 *  4. No duplicate iframe audio: YouTube streaming happens strictly via Web Audio API.
 *  5. Direct synchronization with Zustand usePlayerStore.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { audioEngine, buildRefreshStreamUrl } from '../services/audioEngine';
import { getCachedEmbeddableMirror } from '../services/youtubeEmbedMirror';
import { resolveYouTubeIdForTrack } from '../services/linerRadioService';
import { autoMixService } from '../services/autoMixService';
import { infiniteRadioService } from '../services/infiniteRadioService';
import { usePlayerStore } from '../stores/playerStore';
import { usePlaybackClockStore } from '../stores/playbackClockStore';
import { useAestheticStore } from '../stores/aestheticStore';
import type { Track } from '../types/audio';
import { hasNativeStreamBackend, isVercelDeployment } from '../utils/backendCapabilities';
import { StorageService } from '../services/storageService';
import type { RadioStation } from '../config/radioStations';
import {
  startSystemCapture as liveStartSystemCapture,
  startMicrophone as liveStartMicrophone,
  stopMicrophone as liveStopMicrophone,
} from '../services/liveInputs';
import {
  canPlaySavedTrackDirectly,
  confirmYouTubeCandidate,
  createTrackFromYouTubeCandidate,
  getCachedYouTubeCandidate,
  isYouTubeVideoUnplayable,
  markYouTubeVideoUnplayable,
  replaceResolvedFavorite,
  resolveSavedTrackCandidate,
  resolveSavedTrackCandidates,
  invalidateCachedYouTubeCandidate,
} from '../utils/savedTrackPlayback';

import { ensureGlobalEngineSubscription } from '../services/playbackSubscription';
import { extractEmbeddedLyricsFromFile, pairSidecarLrcFiles } from '../services/lyrics/localAudioLyrics';
import { feedPlaybackClock, positionClock } from '../services/playbackClock';
import { resetLyricsForTrack } from '../services/lyrics/lyricsSyncBus';
import { setPendingYouTubeStartSeek } from '../services/playback/youtubeSeekGuard';
import { promoteCurrentTrackToYouTubeIframeFallback } from '../components/Player/GlobalYouTubePlayer';
import { spotifyWebPlaybackService } from '../services/spotifyWebPlaybackService';
import { activeBlobUrl as activeBlobUrlRef } from '../services/playbackBlob';
import { fetchRelatedTracks, ytSearchCache, type YouTubeSearchResult } from '../services/youtubeDiscovery';
import { isAbort } from '../utils/isAbort';
import { STREAM_START_TIMEOUT_MS, buildYouTubeInfoPatch, fetchYouTubeInfo, startWithTimeout } from '../services/youtubeLoad';
import { resolveBackendBaseUrl } from '../services/desktopBridge';
import {
  setActiveYouTubeSession,
  getActiveYouTubeSession,
  awaitYouTubePlayback,
  type ActiveYouTubeSession,
} from '../services/youtubePlayerBridge';
import {
  YouTubeFallbackSession,
  YouTubePlaybackError,
  YT_ATTEMPT_TIMEOUT_MS,
  YT_MAX_ATTEMPTS,
  type YouTubeFallbackState,
} from '../services/youtubeFallback';

// Se siguen exportando desde aquí para no romper a quien ya los importa de este hook
export { fetchRelatedTracks };
export type { YouTubeSearchResult };

function extractYouTubeId(url?: string): string | undefined {
  if (!url) return undefined;
  const match = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/);
  return match ? match[1] : undefined;
}

// Estado de la reproducción activa, compartido por TODAS las instancias del hook.
// Antes vivía en refs por instancia y se limpiaba al desmontar: desmontar cualquier componente
// que usara el hook revocaba el blob de la canción en curso y abortaba búsquedas ajenas.
const savedTrackRequestRef: { current: AbortController | null } = { current: null };

const setError = (message: string | null) => usePlayerStore.getState().setAudioError(message);

/** Cada carga de YouTube lleva un número: si llega otra mientras tanto, la anterior se descarta */
let youtubeLoadSeq = 0;

/** Igual que `youtubeLoadSeq`, pero para cualquier pista: evita que una carga lenta pise a la nueva. */
let playTrackGeneration = 0;

/** Duración mostrada hasta conocer la real (el reproductor de YouTube la corrige al arrancar) */
const FALLBACK_YOUTUBE_DURATION = 210;

/** Presupuesto para una comprobación opcional: si tarda más, se sigue con el valor por defecto. */
const withTimeout = async <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/**
 * Arranca un stream propio con tiempo máximo. Si no empieza a sonar a tiempo se cancela la carga
 * pendiente (para que no suene a la vez que el reproductor de reserva) y se lanza un error: quien
 * llama usa entonces el reproductor oficial de YouTube en vez de dejar la interfaz esperando.
 */
const startStream = (url: string, silentError = false): Promise<void> =>
  startWithTimeout(
    () => audioEngine.loadTrack(url, true, silentError ? { silentError: true } : undefined),
    STREAM_START_TIMEOUT_MS,
    () => audioEngine.releaseSources()
  );

/**
 * Acciones de reproducción SIN suscribirse al estado del reproductor: el componente que lo usa
 * no se vuelve a renderizar cuando cambia la canción, la cola, el volumen, etc.
 * (Todo lo que necesita leer lo toma del store en el momento de actuar.)
 * Úsalo en componentes que solo disparan acciones (atajos, botones, landings).
 */
export const useAudioPlayerActions = () => {
  ensureGlobalEngineSubscription();

  // Error global (store): lo muestra App aunque la acción la haya lanzado otra pantalla
  const error = usePlayerStore((st) => st.audioError);
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<YouTubeSearchResult[]>([]);
  const [isCapturing, setIsCapturing] = useState<boolean>(() => audioEngine.isSystemCaptureActive());

  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Error listener from native audio pipeline ──────────────────────────────
  useEffect(() => {
    const unsub = audioEngine.onError((msg) => {
      const state = usePlayerStore.getState();
      const cur = state.currentTrack;
      const ytId =
        cur?.youtubeId ||
        (cur?.id?.startsWith('yt_') && cur.id.length > 3 ? cur.id.replace(/^yt_/, '') : '');
      // Si ya estamos en fallback IFrame, un error tardío (503 / NotSupportedError) del <audio>
      // nativo jamás debe matar la reproducción ni bloquear el evento ENDED del IFrame.
      if (cur && ytId && cur.isIframePlayback === true) {
        return;
      }
      // Si el stream nativo de YouTube agotó el reintento `?refresh=1` (código 4 / backend caído),
      // promover de forma unificada al YouTube IFrame Player evitando bucles y doble audio.
      if (cur && ytId && cur.isIframePlayback === false) {
        if (promoteCurrentTrackToYouTubeIframeFallback(ytId)) {
          return;
        }
      }
      setError(msg);
      usePlayerStore.setState({ isPlaying: false });
    });
    return unsub;
  }, []);

  // ── Captura de sistema cerrada desde el motor → reset del flag local ───────
  useEffect(() => {
    return audioEngine.onCaptureEnd((kind) => {
      if (kind === 'system') setIsCapturing(false);
    });
  }, []);

  // Store setters (referencias estables: no provocan renders)
  const setCurrentTrack = usePlayerStore((s) => s.setCurrentTrack);
  const setIsPlaying = usePlayerStore((s) => s.setIsPlaying);
  const setCurrentTime = usePlayerStore((s) => s.setCurrentTime);
  const setDuration = usePlayerStore((s) => s.setDuration);
  const setStoreVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const setRepeatMode = usePlayerStore((s) => s.setRepeatMode);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const setHasStarted = usePlayerStore((s) => s.setHasStarted);
  const setAudioUnlocked = usePlayerStore((s) => s.setAudioUnlocked);
  const setPlaybackStatus = usePlayerStore((s) => s.setPlaybackStatus);

  // ── 1. Transport Controls ───────────────────────────────────────────────────
  // (El volumen se sincroniza con el motor una sola vez, en ensureGlobalEngineSubscription)
  const unlockAudio = useCallback(async () => {
    await audioEngine.init();
    if (audioEngine.audioContext?.state === 'suspended') {
      await audioEngine.audioContext.resume();
    }
    setAudioUnlocked(true);
  }, [setAudioUnlocked]);

  const isYouTubeIframeTrack = (track: Track | null | undefined): boolean => {
    if (!track) return false;
    if (track.isIframePlayback === true) return true;
    const hasYouTubeId = Boolean(
      track.youtubeId || (track.id?.startsWith('yt_') && track.id.length > 3)
    );
    return Boolean(
      hasYouTubeId &&
      track.isIframePlayback !== false &&
      (!track.url || track.url.includes('youtube.com') || track.url.includes('youtu.be'))
    );
  };

  const play = useCallback(async () => {
    try {
      const st = usePlayerStore.getState();
      if (isYouTubeIframeTrack(st.currentTrack)) {
        void unlockAudio().catch(() => undefined);
        const videoId =
          st.currentTrack?.youtubeId ||
          (st.currentTrack?.id?.startsWith('yt_') ? st.currentTrack.id.replace(/^yt_/, '') : undefined);
        positionClock.syncSeconds(positionClock.nowSeconds(), true);
        setIsPlaying(true);
        setHasStarted(true);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('aura:youtube-play', { detail: { videoId } }));
        }
        return;
      }
      await unlockAudio();
      if (!st.currentTrack && st.queue.length > 0) {
        const first = st.queue[Math.max(0, st.queueIndex)] || st.queue[0];
        if (first) {
          usePlayerStore.setState({ currentTrack: first, hasStarted: true, isPlaying: true });
          if (isYouTubeIframeTrack(first)) {
            const vid = first.youtubeId || (first.id?.startsWith('yt_') ? first.id.replace(/^yt_/, '') : undefined);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('aura:youtube-play', { detail: { videoId: vid } }));
            }
          } else if (first.url) {
            await audioEngine.loadTrack(first.url, true);
          }
          return;
        }
      }
      await audioEngine.play();
      positionClock.syncSeconds(positionClock.nowSeconds(), true);
      setIsPlaying(true);
      setHasStarted(true);
    } catch (err) {
      console.warn('[useAudioPlayer] play error:', err);
    }
  }, [unlockAudio, setIsPlaying, setHasStarted]);

  const pause = useCallback(() => {
    const st = usePlayerStore.getState();
    positionClock.syncSeconds(positionClock.nowSeconds(), false);
    if (isYouTubeIframeTrack(st.currentTrack)) {
      setIsPlaying(false);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('aura:youtube-pause'));
      }
      return;
    }
    audioEngine.pause();
    setIsPlaying(false);
  }, [setIsPlaying]);

  const togglePlay = useCallback(async () => {
    if (usePlayerStore.getState().isPlaying) {
      pause();
    } else {
      await play();
    }
  }, [pause, play]);

  const seek = useCallback(
    (seconds: number) => {
      const state = usePlayerStore.getState();
      const maxDur = state.duration > 0 ? state.duration : Number.POSITIVE_INFINITY;
      const clamped = Math.max(0, Math.min(seconds, maxDur));
      const track = state.currentTrack;
      // Cualquier pista respaldada por YouTube IFrame (incluso si `isIframePlayback` viene `undefined`
      // desde favoritos/colas/mixes) debe enrutar el seek a `aura:youtube-seek`.
      const hasYouTubeId = Boolean(
        track?.youtubeId ||
        (track?.id?.startsWith('yt_') && track.id.length > 3)
      );
      const isDirectAudioActive = audioEngine.getDirectMediaTime().active;
      const isIframeTrack = Boolean(
        track &&
        (track.isIframePlayback === true ||
          (hasYouTubeId && !isDirectAudioActive && track.isIframePlayback !== false) ||
          (hasYouTubeId && !isDirectAudioActive && !audioEngine.getDuration()))
      );

      if (!isIframeTrack) {
        audioEngine.seek(clamped);
      }
      positionClock.syncSeconds(clamped, state.isPlaying);
      feedPlaybackClock(clamped, state.isPlaying, true);
      usePlaybackClockStore.getState().syncClock(clamped, state.duration || track?.duration || 0);
      setCurrentTime(clamped);
      if (typeof window !== 'undefined') {
        if (isIframeTrack) {
          window.dispatchEvent(new CustomEvent('aura:youtube-seek', { detail: { seconds: clamped } }));
        }
        window.dispatchEvent(new CustomEvent('aura:playback-seek', { detail: { seconds: clamped } }));
      }
    },
    [setCurrentTime]
  );

  const setVolume = useCallback(
    (newVolume: number) => {
      const clamped = Math.max(0, Math.min(1, newVolume));
      setStoreVolume(clamped);
      audioEngine.setVolume(usePlayerStore.getState().isMuted ? 0 : clamped);
    },
    [setStoreVolume]
  );

  const stop = useCallback(() => {
    audioEngine.stop();
    setIsPlaying(false);
    setCurrentTime(0);
  }, [setIsPlaying, setCurrentTime]);

  const playTrack = useCallback(
    async (track: Track, startAt = 0) => {
      // Token de generación global ("el último comando gana"): si mientras esta carga se pide otra
      // canción (desde buscador, Spotify o cola), esta se descarta en cada punto de espera.
      const generation = ++playTrackGeneration;
      const store0 = usePlayerStore.getState();
      const globalGen = store0.nextPlaybackGen();
      const safeStartAt = Math.max(0, Number.isFinite(startAt) ? startAt : 0);
      const assertCurrent = () => {
        if (
          generation !== playTrackGeneration ||
          !usePlayerStore.getState().isPlaybackGenCurrent(globalGen)
        ) {
          throw new DOMException('Carga reemplazada por otra canción', 'AbortError');
        }
      };
      try {
        const ytId =
          track.youtubeId ||
          (track.id?.startsWith('yt_') ? track.id.replace(/^yt_/, '') : undefined) ||
          (track.url ? extractYouTubeId(track.url) : undefined);

        const isYouTube =
          !track.file &&
          (track.sourceType === 'youtube' ||
            Boolean(ytId) ||
            (typeof track.url === 'string' &&
              (track.url.includes('youtube.com') || track.url.includes('youtu.be'))));

        const canUseNativeStream = false && !isVercelDeployment();
        const targetBackend =
          track.file || !isYouTube
            ? 'local'
            : canUseNativeStream
              ? 'youtube-stream'
              : 'youtube-iframe';
        // Aislar YouTube/Local/Radio de Spotify antes de tocar cola o estado
        if (track.sourceType !== 'spotify' && store0.activeMusicPlatform !== 'youtube') {
          store0.switchMusicPlatform('youtube');
          // switchMusicPlatform incrementó playbackGen: conservar el token de esta carga activa
          usePlayerStore.setState({ playbackGen: globalGen });
        }

        // Exclusión mutua estricta: detener TODOS los demás motores ANTES de cualquier await
        // (sin disparar `aura:youtube-stop` cuando el destino es `youtube-iframe`, porque eso
        // silenciaba/detenía el iframe justo antes de cargar la nueva pista).
        usePlayerStore.getState().stopAllExcept(targetBackend);
        resetLyricsForTrack(track.spotifyUri || track.id);
        positionClock.syncSeconds(safeStartAt, false);
        void spotifyWebPlaybackService.pause();
        setError(null);
        setPlaybackStatus('loading', `Preparando ${track.title}…`);
        await unlockAudio();
        assertCurrent();

        const state = usePlayerStore.getState();
        if (state.isPlaying && state.currentTrack && state.currentTrack.id !== track.id) {
          if (state.isHarmonicSyncActive) {
            void audioEngine.harmonicCrossfade(2.2);
          } else if (state.isCrossfadeActive) {
            void audioEngine.crossfade(state.crossfadeDuration || 1.8);
          }
        }

        if (track.file) {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('aura:youtube-stop'));
          }
          if (activeBlobUrlRef.current) {
            URL.revokeObjectURL(activeBlobUrlRef.current);
          }
          const blobUrl = URL.createObjectURL(track.file);
          activeBlobUrlRef.current = blobUrl;
          const loadedDuration = await audioEngine.loadFile(track.file, blobUrl);
          assertCurrent();
          if (safeStartAt > 0) audioEngine.seek(safeStartAt);
          setDuration(loadedDuration);
          setCurrentTrack({ ...track, url: blobUrl });
        } else if (isYouTube) {
          if (activeBlobUrlRef.current) {
            URL.revokeObjectURL(activeBlobUrlRef.current);
            activeBlobUrlRef.current = null;
          }
          let resolvedYtId = ytId || track.youtubeId || '';
          if (!resolvedYtId && track.title) {
            setPlaybackStatus('searching', `Buscando ${track.title} en YouTube…`);
            resolvedYtId = (await resolveYouTubeIdForTrack(track.artist || '', track.title)) || '';
            assertCurrent();
          }
          if (!resolvedYtId) {
            throw new Error(`No se encontró una versión reproducible en YouTube para "${track.title}".`);
          }
          // Si este vídeo ya fue rescatado antes por un espejo incrustable (p. ej. bloqueo LatinAutor/UMPG),
          // usar el espejo directamente en 0 ms sin volver a mostrar la pantalla de error de YouTube.
          const mirroredYtId = getCachedEmbeddableMirror(resolvedYtId) || resolvedYtId;
          let usedNativeStream = false;

          if (canUseNativeStream) {
            const streamUrl = `${resolveBackendBaseUrl()}/api/youtube/stream?v=${encodeURIComponent(mirroredYtId)}`;
            const nativeTrack: Track = {
              ...track,
              id: track.id?.startsWith('yt_') ? track.id : `yt_${resolvedYtId}`,
              sourceType: 'youtube',
              youtubeId: mirroredYtId,
              isIframePlayback: false,
              url: streamUrl,
              duration: track.duration || 210,
            };

            const curQ = usePlayerStore.getState().queue;
            if (curQ.some((q) => q.id === track.id && (!q.youtubeId || q.isIframePlayback !== false))) {
              const patchedQ = curQ.map((q) =>
                q.id === track.id
                  ? { ...q, id: nativeTrack.id, youtubeId: mirroredYtId, isIframePlayback: false, url: streamUrl }
                  : q
              );
              usePlayerStore.setState({ queue: patchedQ });
            }

            audioEngine.setIframeMode(false);
            setDuration(nativeTrack.duration || 210);
            setCurrentTime(safeStartAt);
            setCurrentTrack(nativeTrack);
            setIsPlaying(true);
            setHasStarted(true);
            positionClock.syncSeconds(safeStartAt, false);

            try {
              try {
                await startStream(streamUrl, true);
              } catch (firstErr) {
                if (isAbort(firstErr)) throw firstErr;
                assertCurrent();
                await startStream(buildRefreshStreamUrl(streamUrl), true);
              }
              assertCurrent();
              if (safeStartAt > 0) {
                audioEngine.seek(safeStartAt);
              }
              const realAudioDur = audioEngine.getDuration();
              if (realAudioDur && realAudioDur > 0) {
                setDuration(realAudioDur);
              }
              usedNativeStream = true;
            } catch (nativeErr) {
              if (isAbort(nativeErr)) throw nativeErr;
              assertCurrent();
              console.warn('[useAudioPlayer] playTrack stream nativo no disponible, cayendo a IFrame:', nativeErr);
            }
          }

          if (!usedNativeStream) {
            usePlayerStore.getState().stopAllExcept('youtube-iframe');
            const cleanTrack: Track = {
              ...track,
              id: track.id?.startsWith('yt_') ? track.id : `yt_${resolvedYtId}`,
              sourceType: 'youtube',
              youtubeId: mirroredYtId,
              isIframePlayback: true,
              url: undefined,
              duration: track.duration || 210,
            };

            const curQ = usePlayerStore.getState().queue;
            if (curQ.some((q) => q.id === track.id && !q.youtubeId)) {
              const patchedQ = curQ.map((q) =>
                q.id === track.id ? { ...q, id: cleanTrack.id, youtubeId: resolvedYtId, isIframePlayback: true } : q
              );
              usePlayerStore.setState({ queue: patchedQ });
            }

            audioEngine.releaseSources();
            audioEngine.setIframeMode(true);
            if (safeStartAt > 0 && cleanTrack.youtubeId) {
              setPendingYouTubeStartSeek(cleanTrack.youtubeId, safeStartAt);
            }
            setDuration(cleanTrack.duration || 210);
            setCurrentTrack(cleanTrack);
            positionClock.syncSeconds(safeStartAt, false);
          }


        } else if (track.url) {
          try {
            await audioEngine.loadTrack(track.url, true);
            assertCurrent();
            setDuration(audioEngine.getDuration() || track.duration || 0);
            setCurrentTrack(track);
          } catch (loadErr) {
            if (isAbort(loadErr)) return;
            audioEngine.releaseSources();
            setCurrentTrack(track);
          }
        } else {
          setCurrentTrack(track);
        }

        // Si mientras cargaba se pidió otra canción, esta ya no debe tocar la cola ni el estado.
        assertCurrent();

        // Sincronizar cola de reproducción automáticamente (estrictamente aislada en la plataforma activa)
        const latestStore = usePlayerStore.getState();
        const activeAfterLoad = latestStore.currentTrack || track;
        const resolvedIdAfter = activeAfterLoad.youtubeId || ytId;
        const currentQ = latestStore.queue.filter((t) => t.sourceType !== 'spotify');
        const qIdx = currentQ.findIndex(
          (t) =>
            t.id === track.id ||
            t.id === activeAfterLoad.id ||
            (Boolean(resolvedIdAfter) && (t.youtubeId === resolvedIdAfter || t.id === `yt_${resolvedIdAfter}`))
        );
        if (qIdx >= 0) {
          latestStore.setPlatformSessionQueue('youtube', currentQ, qIdx);
        } else if (currentQ.length > 0) {
          const curIndex = Math.min(latestStore.queueIndex, currentQ.length - 1);
          const updatedQ = [...currentQ.slice(0, curIndex + 1), activeAfterLoad, ...currentQ.slice(curIndex + 1)];
          latestStore.setPlatformSessionQueue('youtube', updatedQ, curIndex + 1);
        } else {
          latestStore.setPlatformSessionQueue('youtube', [activeAfterLoad], 0);
        }

        setCurrentTime(safeStartAt); // <-- cambia setCurrentTime(0); por esto
        setIsPlaying(true);
        setHasStarted(true);
        const activeTrack = usePlayerStore.getState().currentTrack;
        setPlaybackStatus(
          activeTrack?.isIframePlayback ? 'loading' : 'playing',
          activeTrack?.isIframePlayback
            ? `Conectando con YouTube: ${activeTrack.title}`
            : `Reproduciendo: ${activeTrack?.title || track.title}`
        );
      } catch (err: unknown) {
        if (isAbort(err)) return; // reemplazada por una fuente más nueva
        console.error('[useAudioPlayer] playTrack error:', err);
        const message = err instanceof Error ? err.message : 'Error al reproducir pista';
        setError(message);
        setIsPlaying(false);
        setPlaybackStatus('error', message);
        throw err;
      }
    },
    [unlockAudio, setDuration, setCurrentTrack, setCurrentTime, setIsPlaying, setHasStarted, setPlaybackStatus]
  );

  const playSavedTrack = useCallback(
    async (
      track: Track,
      options: { forceYouTubeSearch?: boolean; excludedIds?: string[] } = {}
    ): Promise<Track> => {
      savedTrackRequestRef.current?.abort();
      const controller = new AbortController();
      savedTrackRequestRef.current = controller;
      let didTimeout = false;
      let timeoutId: number | undefined;

      const queueFavoriteSequence = (playedTrack: Track) => {
        const state = usePlayerStore.getState();
        const favorites = state.favorites;
        const index = favorites.findIndex(
          (favorite) =>
            favorite.id === track.id ||
            favorite.id === playedTrack.id ||
            (Boolean(playedTrack.youtubeId) && favorite.youtubeId === playedTrack.youtubeId)
        );
        if (index < 0) return;
        const sequence = [...favorites.slice(index), ...favorites.slice(0, index)].filter(
          (t) => t.sourceType !== 'spotify'
        );
        const activeTrack = state.currentTrack || playedTrack;
        if (sequence.length > 0) {
          sequence[0] = activeTrack;
          usePlayerStore.getState().setQueue(sequence, 0);
        }
      };

      try {
        const directYoutubeId =
          track.youtubeId || (track.id.startsWith('yt_') ? track.id.replace(/^yt_/, '') : undefined);
        const directBlocked = Boolean(directYoutubeId && isYouTubeVideoUnplayable(directYoutubeId));
        if (canPlaySavedTrackDirectly(track) && !options.forceYouTubeSearch && !directBlocked) {
          await playTrack(track);
          if (savedTrackRequestRef.current !== controller) return track; // otra petición la reemplazó
          queueFavoriteSequence(track);
          return usePlayerStore.getState().currentTrack || track;
        }
        const mergedExcluded = [
          ...(options.excludedIds || []),
          ...(directBlocked && directYoutubeId ? [directYoutubeId] : []),
        ];

        setError(null);
        setPlaybackStatus('searching', `Buscando la mejor versión de ${track.title}…`);
        if (options.forceYouTubeSearch) invalidateCachedYouTubeCandidate(track);
        timeoutId = window.setTimeout(() => {
          didTimeout = true;
          controller.abort();
        }, 10000);
        const candidate = await resolveSavedTrackCandidate(track, {
          signal: controller.signal,
          excludedIds: mergedExcluded,
          forceRefresh: options.forceYouTubeSearch || directBlocked,
        });

        const resolvedTrack = createTrackFromYouTubeCandidate(candidate, track);
        await playTrack(resolvedTrack);
        if (savedTrackRequestRef.current !== controller) return resolvedTrack;
        setPlaybackStatus(
          usePlayerStore.getState().currentTrack?.isIframePlayback ? 'loading' : 'playing',
          `Versión encontrada en YouTube: ${resolvedTrack.title}`
        );

        // La caché de resolución sólo se escribe cuando el vídeo reproduce de verdad: un
        // candidato confirmado se reutiliza; uno roto no se guarda durante 90 días.
        if (resolvedTrack.youtubeId && resolvedTrack.isIframePlayback) {
          void awaitYouTubePlayback(resolvedTrack.youtubeId, YT_ATTEMPT_TIMEOUT_MS)
            .then(() => confirmYouTubeCandidate(track, candidate))
            .catch(() => undefined);
        } else if (resolvedTrack.youtubeId) {
          confirmYouTubeCandidate(track, candidate);
        }

        const currentFavorites = usePlayerStore.getState().favorites;
        const wasFavorite = currentFavorites.some(
          (favorite) =>
            favorite.id === track.id ||
            (Boolean(track.youtubeId) && favorite.youtubeId === track.youtubeId)
        );
        if (wasFavorite) {
          const updatedFavorites = replaceResolvedFavorite(currentFavorites, track, resolvedTrack);
          StorageService.saveFavorites(updatedFavorites);
          usePlayerStore.setState({ favorites: updatedFavorites });
        }
        queueFavoriteSequence(resolvedTrack);

        return resolvedTrack;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (didTimeout) {
            const message = 'La búsqueda tardó demasiado. Comprueba tu conexión e inténtalo otra vez.';
            setError(message);
            setPlaybackStatus('error', message);
          } else if (savedTrackRequestRef.current === controller) {
            setPlaybackStatus('idle', null);
          }
          throw err;
        }
        const message = err instanceof Error ? err.message : 'No se pudo buscar esta canción en YouTube.';
        setError(message);
        setPlaybackStatus('error', message);
        throw err;
      } finally {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
        if (savedTrackRequestRef.current === controller) savedTrackRequestRef.current = null;
      }
    },
    [playTrack, setPlaybackStatus]
  );

  /**
   * Reproduce una pista de YouTube con fallback automático entre candidatos.
   *
   * Sustituye al «intenta y ya veremos»: cada candidato tiene su propio presupuesto
   * (`PLAYER_TIMEOUT`), los que fallan quedan excluidos para el resto de la sesión y
   * nunca hay más de `YT_MAX_ATTEMPTS` intentos. Al agotarse, el estado es `unavailable`
   * (nunca «cargando» indefinidamente) y el usuario no tiene que volver a pulsar Play.
   */
  const playYouTubeWithFallback = useCallback(
    async (
      track: Track,
      options: { excludedIds?: string[]; forceSearch?: boolean } = {}
    ): Promise<Track | null> => {
      getActiveYouTubeSession()?.cancel();

      const attempt = { track: null as Track | null };
      let finished = false;

      const session = new YouTubeFallbackSession({
        maxAttempts: YT_MAX_ATTEMPTS,
        attemptTimeoutMs: YT_ATTEMPT_TIMEOUT_MS,
        onState: (state: YouTubeFallbackState) => {
          if (state.status === 'playing') return; // lo confirma el propio reproductor
          if (state.status === 'unavailable') {
            setError(state.message ?? null);
            setPlaybackStatus('unavailable', state.message ?? null);
            setIsPlaying(false);
            return;
          }
          if (state.status === 'searching' || state.status === 'loading' || state.status === 'retrying') {
            setPlaybackStatus(state.status, state.message ?? null);
          }
        },
        searchCandidates: ({ signal, excludedIds, attempt }) => {
          // Si ya hay un candidato confirmado y sigue siendo válido, no se gasta una búsqueda
          // en el primer intento: sólo si falla se buscan alternativas (intento 2).
          const cached = options.forceSearch ? undefined : getCachedYouTubeCandidate(track);
          const cachedUsable = Boolean(
            cached &&
            !excludedIds.includes(cached.id) &&
            !excludedIds.includes(`yt_${cached.id}`)
          );
          return resolveSavedTrackCandidates(track, {
            signal,
            excludedIds,
            forceRefresh: options.forceSearch,
            skipSearch: cachedUsable && attempt <= 1,
          });
        },
        playCandidate: async (candidate, context) => {
          const next = createTrackFromYouTubeCandidate(candidate, track);
          const videoId = next.youtubeId;
          if (!videoId) throw new Error('El candidato de YouTube no tiene identificador de vídeo.');

          // El oyente se registra ANTES de pedir el vídeo: así no se pierde el evento.
          const playing = awaitYouTubePlayback(videoId, context.timeoutMs, context.signal);

          audioEngine.releaseSources();
          setCurrentTime(0);
          setDuration(next.duration || FALLBACK_YOUTUBE_DURATION);
          setCurrentTrack(next);
          setIsPlaying(true);
          setHasStarted(true);

          try {
            await playing;
          } catch (err) {
            if (
              err instanceof YouTubePlaybackError &&
              (err.reason === 'NOT_EMBEDDABLE' || err.reason === 'VIDEO_UNAVAILABLE')
            ) {
              markYouTubeVideoUnplayable(videoId);
            }
            throw err;
          }
          attempt.track = next;
          // La caché sólo se escribe cuando el vídeo ha reproducido de verdad.
          confirmYouTubeCandidate(track, candidate);
        },
      });

      // Pre-excluir los vídeos que ya fallaron (antes se ignoraba `options.excludedIds`, causando reintentos repetidos)
      for (const excludedId of options.excludedIds || []) {
        session.exclude(excludedId);
      }
      if (track.youtubeId && isYouTubeVideoUnplayable(track.youtubeId)) {
        session.exclude(track.youtubeId);
      }

      const adapter: ActiveYouTubeSession = {
        trackId: track.id,
        get excludedIds() {
          return session.excludedIds;
        },
        get running() {
          return !finished;
        },
        cancel: () => session.cancel(),
      };

      setActiveYouTubeSession(adapter);
      try {
        const result = await session.run();
        if (result.outcome === 'playing') {
          const played = attempt.track;
          setPlaybackStatus('playing', `Reproduciendo: ${played?.title || track.title}`);
          setError(null);
          return played;
        }
        return null; // unavailable o cancelada: el estado ya está fijado
      } finally {
        finished = true;
        if (getActiveYouTubeSession() === adapter) setActiveYouTubeSession(null);
      }
    },
    [setCurrentTrack, setCurrentTime, setDuration, setIsPlaying, setHasStarted, setPlaybackStatus]
  );

  const playNext = useCallback(async () => {
    const state = usePlayerStore.getState();
    const autoMix = autoMixService.getState();
    if (autoMix.enabled) {
      audioEngine.harmonicCrossfade(Math.min(4.5, Math.max(1.5, autoMix.crossfadeSec * 0.5)));
    } else if (state.isHarmonicSyncActive) {
      audioEngine.harmonicCrossfade(2.5);
    } else if (state.isCrossfadeActive) {
      audioEngine.crossfade(state.crossfadeDuration || 2);
    }

    // Respetar siempre la pista visible como «Siguiente» (queueIndex + 1):
    // nunca reordenar la siguiente pista inmediata durante un Radio Mix ni al pulsar Siguiente.
    if (
      autoMix.enabled &&
      autoMix.harmonicOrder &&
      !state.isInfiniteRadioActive &&
      state.queue.length > state.queueIndex + 3
    ) {
      const bestIdx = autoMixService.pickBestNextIndex(state.queue, state.queueIndex + 1);
      if (bestIdx > state.queueIndex + 1 && bestIdx < state.queue.length) {
        const reordered = [...state.queue];
        const [picked] = reordered.splice(bestIdx, 1);
        reordered.splice(state.queueIndex + 2, 0, picked);
        usePlayerStore.setState({ queue: reordered });
      }
    }

    let next = usePlayerStore.getState().nextTrack();

    // Radio Infinita / Autoplay inteligente (YouTube y Local): expande la cola automáticamente
    if (infiniteRadioService.isEnabled() && (!next || state.queueIndex >= state.queue.length - 5)) {
      const current = next || state.currentTrack;
      if (current) {
        const seedId = current.youtubeId || current.id;
        fetchRelatedTracks(
          seedId,
          current.title,
          current.artist,
          current.duration
        )
          .then(async (newTracks) => {
            const resolved =
              newTracks && newTracks.length > 0
                ? newTracks
                : await infiniteRadioService.fetchNextTracks(current, usePlayerStore.getState().queue);
            if (resolved.length > 0) {
              const latest = usePlayerStore.getState();
              if (latest.activeMusicPlatform !== 'youtube') return;
              const currentQ = latest.queue.filter((t) => t.sourceType !== 'spotify');
              const existingIds = new Set(currentQ.flatMap((t) => [t.id, t.youtubeId].filter(Boolean)));
              const fresh = resolved.filter(
                (t) => !existingIds.has(t.id) && !(t.youtubeId && existingIds.has(t.youtubeId))
              );
              if (fresh.length > 0) {
                latest.setPlatformSessionQueue('youtube', [...currentQ, ...fresh], latest.queueIndex);
              }
            }
          })
          .catch((err) => console.warn('[playNext] Infinite Radio fetch failed', err));
      }
    }

    if (!next && state.queue.length > 0) {
      next = state.queue[0];
      usePlayerStore.setState({ queueIndex: 0, currentTrack: next });
    }
    if (next) {
      await playTrack(next);
    } else if (state.currentTrack) {
      await playTrack(state.currentTrack);
    }
  }, [playTrack]);

  const playPrevious = useCallback(async () => {
    // If more than 3 seconds in, restart current track
    const st = usePlayerStore.getState();
    const clockSec = positionClock.nowSeconds();
    const pbClockSec = usePlaybackClockStore.getState().currentTime;
    const engineSec = !isYouTubeIframeTrack(st.currentTrack) ? audioEngine.getCurrentTime() : 0;
    const livePosSec = Math.max(
      Number.isFinite(clockSec) ? clockSec : 0,
      Number.isFinite(pbClockSec) ? pbClockSec : 0,
      Number.isFinite(st.currentTime) ? st.currentTime : 0,
      Number.isFinite(engineSec) ? engineSec : 0
    );
    if (livePosSec > 3) {
      seek(0);
      return;
    }
    const prevTrackBefore = st.currentTrack;
    let prev = st.previousTrack();
    if (!prev && st.queue.length > 0) {
      prev = st.queue[st.queue.length - 1];
      usePlayerStore.setState({ queueIndex: st.queue.length - 1, currentTrack: prev });
    }
    if (prev && prevTrackBefore && prev.id === prevTrackBefore.id) {
      seek(0);
      return;
    }
    if (prev) {
      await playTrack(prev);
    } else {
      seek(0);
    }
  }, [seek, playTrack]);

  // ── 2. Local File Ingestion ─────────────────────────────────────────────────
  const loadAudioFile = useCallback(
    async (file: File, sidecarLrcFile?: File) => {
      const globalGen = usePlayerStore.getState().nextPlaybackGen();
      try {
        setError(null);
        if (usePlayerStore.getState().activeMusicPlatform !== 'youtube') {
          usePlayerStore.getState().switchMusicPlatform('youtube');
          usePlayerStore.setState({ playbackGen: globalGen });
        }
        usePlayerStore.getState().stopAllExcept('local');
        void spotifyWebPlaybackService.pause();
        await unlockAudio();
        if (!usePlayerStore.getState().isPlaybackGenCurrent(globalGen)) {
          throw new DOMException('Carga reemplazada por otra canción', 'AbortError');
        }

        const nameWithoutExt = file.name.replace(/\.[^/.]+$/, '');
        const parts = nameWithoutExt.split(' - ');
        const artist = parts.length > 1 ? parts[0].trim() : 'Archivo local';
        const title = parts.length > 1 ? parts[1].trim() : nameWithoutExt.trim();

        if (activeBlobUrlRef.current) {
          URL.revokeObjectURL(activeBlobUrlRef.current);
        }
        const blobUrl = URL.createObjectURL(file);
        activeBlobUrlRef.current = blobUrl;

        const [durationSecs, sidecarText, embeddedText] = await Promise.all([
          audioEngine.loadFile(file, blobUrl),
          sidecarLrcFile ? sidecarLrcFile.text().catch(() => null) : Promise.resolve(null),
          sidecarLrcFile ? Promise.resolve(null) : extractEmbeddedLyricsFromFile(file),
        ]);
        const localLrcContent = (sidecarText || embeddedText || undefined)?.trim() || undefined;

        setDuration(durationSecs);
        setCurrentTime(0);
        setIsPlaying(true);
        setHasStarted(true);

        const track: Track = {
          id: `local_${Date.now()}_${file.size}`,
          title,
          artist,
          duration: durationSecs,
          sourceType: 'local',
          url: blobUrl,
          file,
          ...(localLrcContent ? { lrcContent: localLrcContent } : {}),
          addedAt: Date.now(),
        };
        setCurrentTrack(track);
        return track;
      } catch (err: unknown) {
        if (isAbort(err)) throw err; // reemplazada por otra fuente: sin mensaje de error
        console.error('[useAudioPlayer] loadAudioFile error:', err);
        setError(err instanceof Error ? err.message : 'Error al cargar archivo local');
        throw err;
      }
    },
    [unlockAudio, setDuration, setCurrentTime, setIsPlaying, setHasStarted, setCurrentTrack]
  );

  const loadAudioFiles = useCallback(
    async (files: File[]) => {
      if (!files || files.length === 0) return;
      const { audioFiles } = pairSidecarLrcFiles(files);
      const list: Array<{ file: File; sidecarLrcFile?: File }> =
        audioFiles.length > 0 ? audioFiles : files.map((file) => ({ file }));
      await loadAudioFile(list[0].file, list[0].sidecarLrcFile);

      if (list.length > 1) {
        for (let i = 1; i < list.length; i++) {
          const { file, sidecarLrcFile } = list[i];
          const nameWithoutExt = file.name.replace(/\.[^/.]+$/, '');
          const parts = nameWithoutExt.split(' - ');
          const artist = parts.length > 1 ? parts[0].trim() : 'Archivo local';
          const title = parts.length > 1 ? parts[1].trim() : nameWithoutExt.trim();
          const blobUrl = URL.createObjectURL(file);
          const lrcContent = sidecarLrcFile
            ? (await sidecarLrcFile.text().catch(() => ''))?.trim() || undefined
            : undefined;

          const queuedTrack: Track = {
            id: `local_${Date.now()}_${i}`,
            title,
            artist,
            duration: 0,
            sourceType: 'local',
            url: blobUrl,
            file,
            ...(lrcContent ? { lrcContent } : {}),
            addedAt: Date.now() + i,
          };
          addToQueue(queuedTrack);
        }
      }
    },
    [loadAudioFile, addToQueue]
  );

  // ── 3. YouTube Stream Loading (Single Web Audio API routing) ─────────────────
  const loadYouTubeTrack = useCallback(
    async (videoId: string, fallbackInfo?: { title?: string; artist?: string; thumbnail?: string }) => {
      const seq = ++youtubeLoadSeq;
      const globalGen = usePlayerStore.getState().nextPlaybackGen();
      try {
        setError(null);
        if (usePlayerStore.getState().activeMusicPlatform !== 'youtube') {
          usePlayerStore.getState().switchMusicPlatform('youtube');
          usePlayerStore.setState({ playbackGen: globalGen });
        }
        // Exclusión mutua estricta: detener Spotify SDK/Connect, audio local y vídeo previo antes de cargar
        usePlayerStore.getState().stopAllExcept('youtube-iframe');
        void spotifyWebPlaybackService.pause();
        resetLyricsForTrack(`yt_${videoId}`);
        positionClock.syncSeconds(0, false);
        setPlaybackStatus('loading', 'Conectando con YouTube…');

        // El motor Web Audio se prepara EN SEGUNDO PLANO: el vídeo de YouTube no depende de él
        // (su audio sale del iframe). Esperarlo añadía cientos de milisegundos —o segundos— a
        // cada canción antes de que apareciera nada en pantalla.
        void unlockAudio().catch(() => undefined);

        // La canción se muestra YA con lo que se conoce (el resultado de la búsqueda trae título,
        // artista y portada). Los metadatos del servidor son un extra: se piden en segundo plano más
        // abajo. Antes se esperaban sin límite de tiempo (7 s medidos) y la interfaz se quedaba cargando.
        const title = fallbackInfo?.title || 'Canción de YouTube';
        const artist = fallbackInfo?.artist || 'YouTube Stream';
        const coverUrl = fallbackInfo?.thumbnail || `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;

        // Motor nativo directo estilo Mochy (0 IFrames, EQ real de 6 bandas, -150 MB RAM)
        // en Electron / backend local; en Vercel o si el stream falla, cae automáticamente al IFrame oficial.
        const effectiveVideoId = getCachedEmbeddableMirror(videoId) || videoId;
        const canUseNativeStream = false && !isVercelDeployment();

        if (canUseNativeStream) {
          usePlayerStore.getState().stopAllExcept('youtube-stream');
          const streamUrl = `${resolveBackendBaseUrl()}/api/youtube/stream?v=${encodeURIComponent(effectiveVideoId)}`;
          const nativeTrack: Track = {
            id: `yt_${videoId}`,
            title,
            artist,
            duration: FALLBACK_YOUTUBE_DURATION,
            sourceType: 'youtube',
            youtubeId: effectiveVideoId,
            isIframePlayback: false,
            url: streamUrl,
            coverUrl,
            addedAt: Date.now(),
          };
          audioEngine.setIframeMode(false);
          setDuration(FALLBACK_YOUTUBE_DURATION);
          setCurrentTime(0);
          setCurrentTrack(nativeTrack);
          setIsPlaying(true);
          setHasStarted(true);
          positionClock.syncSeconds(0, false);
          setPlaybackStatus('loading', `Conectando audio directo: ${nativeTrack.title}`);

          // Metadatos en segundo plano
          void fetchYouTubeInfo(videoId).then((info) => {
            if (!info || seq !== youtubeLoadSeq) return;
            const state = usePlayerStore.getState();
            const current = state.currentTrack;
            if (!current || current.id !== nativeTrack.id) return;
            const patch = buildYouTubeInfoPatch(info);
            if (Object.keys(patch).length === 0) return;
            usePlayerStore.setState({
              currentTrack: { ...current, ...patch },
              queue: state.queue.map((qItem) =>
                qItem.id === current.id || (Boolean(current.youtubeId) && qItem.youtubeId === current.youtubeId)
                  ? { ...qItem, ...patch }
                  : qItem
              ),
              ...(patch.duration && state.duration === FALLBACK_YOUTUBE_DURATION ? { duration: patch.duration } : {}),
            });
          });

          try {
            try {
              await startStream(streamUrl, true);
            } catch (firstErr) {
              if (isAbort(firstErr) || seq !== youtubeLoadSeq || !usePlayerStore.getState().isPlaybackGenCurrent(globalGen)) {
                throw firstErr;
              }
              // Reintentar 1 vez con ?refresh=1 (rotación de cliente InnerTube) antes de caer a IFrame
              await startStream(buildRefreshStreamUrl(streamUrl), true);
            }
            if (seq !== youtubeLoadSeq || !usePlayerStore.getState().isPlaybackGenCurrent(globalGen)) {
              throw new DOMException('Carga reemplazada por otra canción', 'AbortError');
            }
            const realAudioDur = audioEngine.getDuration();
            if (realAudioDur && realAudioDur > 0) {
              setDuration(realAudioDur);
            }
            setPlaybackStatus('playing', `Reproduciendo: ${nativeTrack.title}`);
            setError(null);
            return nativeTrack;
          } catch (nativeErr) {
            if (isAbort(nativeErr) || seq !== youtubeLoadSeq || !usePlayerStore.getState().isPlaybackGenCurrent(globalGen)) {
              throw nativeErr;
            }
            console.warn('[useAudioPlayer] Stream nativo no disponible, cayendo a IFrame oficial:', nativeErr);
          }
        }

        if (seq !== youtubeLoadSeq || !usePlayerStore.getState().isPlaybackGenCurrent(globalGen)) {
          throw new DOMException('Carga reemplazada por otra canción', 'AbortError');
        }

        usePlayerStore.getState().stopAllExcept('youtube-iframe');
        const realDur = FALLBACK_YOUTUBE_DURATION;
        setDuration(realDur);
        setCurrentTime(0);
        setIsPlaying(true);
        setHasStarted(true);
        positionClock.syncSeconds(0, true);

        const track: Track = {
          id: `yt_${videoId}`,
          title,
          artist,
          duration: realDur,
          sourceType: 'youtube',
          youtubeId: effectiveVideoId,
          isIframePlayback: true,
          url: undefined,
          coverUrl,
          addedAt: Date.now(),
        };

        audioEngine.releaseSources();
        audioEngine.setIframeMode(true);
        setCurrentTrack(track);
        // Asegurar que la pista en fallback IFrame esté sincronizada en la cola de YouTube
        // para que `nextTrack()` avance correctamente al dispararse `YT.PlayerState.ENDED`.
        {
          const stNow = usePlayerStore.getState();
          const ytQueue = stNow.queue.filter((t) => t.sourceType !== 'spotify');
          const matchIdx = ytQueue.findIndex(
            (q) =>
              q.id === track.id ||
              (Boolean(effectiveVideoId) &&
                (q.youtubeId === effectiveVideoId || q.id === `yt_${effectiveVideoId}`))
          );
          if (matchIdx >= 0) {
            const patchedQueue = ytQueue.map((q, idx) =>
              idx === matchIdx ? { ...q, ...track, isIframePlayback: true, url: undefined } : q
            );
            stNow.setPlatformSessionQueue('youtube', patchedQueue, matchIdx);
          } else {
            const updatedQueue = [...ytQueue, track];
            stNow.setPlatformSessionQueue('youtube', updatedQueue, updatedQueue.length - 1);
          }
        }
        setPlaybackStatus('loading', `Conectando con YouTube: ${track.title}`);

        // Metadatos en segundo plano: se aplican solo si la canción sigue siendo esta.
        // IMPORTANTE: el uploader del vídeo NO es el artista. Antes se sobrescribía
        // `artist` con el canal («LatinHype», «sweetblue.») y las letras se buscaban con
        // ese nombre. Ahora el canal se guarda aparte, en `uploader`.
        void fetchYouTubeInfo(videoId).then((info) => {
          if (!info || seq !== youtubeLoadSeq) return;
          const state = usePlayerStore.getState();
          const current = state.currentTrack;
          if (!current || current.id !== track.id) return;
          const patch = buildYouTubeInfoPatch(info);
          if (Object.keys(patch).length === 0) return;
          const updatedTrack = { ...current, ...patch };
          const updatedQueue = state.queue.map((qItem) =>
            qItem.id === current.id || (Boolean(current.youtubeId) && qItem.youtubeId === current.youtubeId)
              ? { ...qItem, ...patch }
              : qItem
          );
          usePlayerStore.setState({ currentTrack: updatedTrack, queue: updatedQueue });
          // Mientras el reproductor de YouTube no informe de la duración real, se usa la del servidor
          if (patch.duration && current.isIframePlayback && state.duration === FALLBACK_YOUTUBE_DURATION) {
            usePlayerStore.setState({ duration: patch.duration });
          }
        });

        return track;
      } catch (err: unknown) {
        if (isAbort(err)) throw err;
        console.error('[useAudioPlayer] loadYouTubeTrack error:', err);
        const message = err instanceof Error ? err.message : 'Error al conectar el stream de YouTube';
        setError(message);
        setPlaybackStatus('error', message);
        throw err;
      }
    },
    [unlockAudio, setDuration, setCurrentTime, setIsPlaying, setHasStarted, setCurrentTrack, setPlaybackStatus]
  );

  // ── 4. Debounced YouTube Search ─────────────────────────────────────────────
  const searchYouTube = useCallback((query: string, immediate = false, type: 'video' | 'playlist' = 'video') => {
    const q = query.trim();
    if (!q || q.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
    }

    const executeSearch = async () => {
      const cacheKey = `${type}_${q.toLowerCase()}`;
      if (ytSearchCache.has(cacheKey)) {
        setSearchResults(ytSearchCache.get(cacheKey)!);
        setIsSearching(false);
        return;
      }

      setIsSearching(true);
      setError(null);
      try {
        const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}&type=${type}`);
        if (res.ok) {
          const data = await res.json();
          const items: YouTubeSearchResult[] = data.results || [];
          ytSearchCache.set(cacheKey, items);
          setSearchResults(items);
        } else {
          setSearchResults([]);
        }
      } catch (err) {
        console.warn('[useAudioPlayer] YouTube search failed:', err);
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    };

    if (immediate) {
      executeSearch();
    } else {
      setIsSearching(true);
      searchDebounceRef.current = setTimeout(executeSearch, 300);
    }
  }, []);

  const loadYouTubePlaylist = useCallback(
    async (playlistId: string, fallbackTitle?: string, fallbackArtist?: string) => {
      try {
        setIsSearching(true);
        setError(null);
        const res = await fetch(`/api/youtube/playlist?id=${encodeURIComponent(playlistId)}`);
        if (res.ok) {
          const data = await res.json();
          const rawTracks = data.tracks || [];
          if (rawTracks.length > 0) {
            const artistName = fallbackArtist || data.artist || 'Artista';
            const albumName = fallbackTitle || data.title || 'Colección de Canciones';

            const formattedTracks: Track[] = rawTracks.map((t: any, idx: number) => {
              const vid = t.youtubeId || (t.id ? t.id.replace(/^yt_/, '') : '');
              return {
                id: `yt_${vid || idx}_${Date.now()}_${idx}`,
                title: t.title || `Pista ${idx + 1}`,
                artist: t.artist && t.artist !== 'Artista de YouTube' ? t.artist : artistName,
                album: albumName,
                duration: t.duration || 210,
                sourceType: 'youtube' as const,
                youtubeId: vid,
                thumbnail: t.thumbnail || t.coverUrl || `https://img.youtube.com/vi/${vid}/hqdefault.jpg`,
                coverUrl: t.coverUrl || t.thumbnail || `https://img.youtube.com/vi/${vid}/hqdefault.jpg`,
                isIframePlayback: true,
                addedAt: Date.now() + idx,
              };
            });

            // 1. Establecer la colección entera del artista en la cola ordenada de inicio a fin (en fila o cola)
            usePlayerStore.getState().setQueue(formattedTracks, 0);

            // 2. Iniciar la reproducción desde el primer tema de la lista
            await playTrack(formattedTracks[0]);
          } else {
            console.warn('[useAudioPlayer] La playlist no devolvió canciones disponibles');
          }
        }
      } catch (e) {
        console.warn('Error loading playlist:', e);
      } finally {
        setIsSearching(false);
      }
    },
    [playTrack]
  );

  // ── 5. Radio y entradas en vivo (mic / sistema) ─────────────────────────────
  const playRadioStation = useCallback(
    async (station: RadioStation) => {
      await playTrack({
        id: station.id,
        title: station.name,
        artist: `${station.genre} • Live Stream`,
        duration: 0,
        sourceType: 'radio',
        url: station.streamUrl,
        addedAt: Date.now(),
      });
    },
    [playTrack]
  );

  const startSystemCapture = useCallback(async () => {
    setError(null);
    const result = await liveStartSystemCapture();
    if (result.ok) {
      setIsCapturing(true);
    } else if (!result.cancelled) {
      setError(result.error);
    }
  }, []);

  const startMicrophoneCapture = useCallback(async () => {
    setError(null);
    const result = await liveStartMicrophone();
    if (!result.ok && !result.cancelled) setError(result.error);
  }, []);

  const toggleMicrophone = useCallback(async () => {
    if (usePlayerStore.getState().isMicActive) {
      liveStopMicrophone();
    } else {
      await startMicrophoneCapture();
    }
  }, [startMicrophoneCapture]);

  /** Detiene todo: reproducción, micrófono y captura de sistema */
  const stopCapture = useCallback(() => {
    audioEngine.stop();
    audioEngine.disableSystemCapture();
    audioEngine.disableMicrophone();
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [setIsPlaying, setCurrentTime, setDuration]);

  return {
    error,
    isSearching,
    searchResults,
    isCapturing: isCapturing || audioEngine.isSystemCaptureActive(),

    // Actions
    play,
    pause,
    togglePlay,
    togglePlayPause: togglePlay, // alias
    seek,
    seekTo: seek, // alias
    setVolume,
    toggleMute,
    playNext,
    playPrevious,
    toggleShuffle,
    setRepeatMode,
    stop,
    stopCapture,
    unlockAudio,
    loadAudioFile,
    loadAudioFiles,
    loadFile: loadAudioFile, // alias
    loadYouTubeTrack,
    searchYouTube,
    loadYouTubePlaylist,
    fetchRelatedTracks,
    playTrack,
    playSavedTrack,
    playYouTubeWithFallback,
    playRadioStation,
    startSystemCapture,
    startMicrophoneCapture,
    toggleMicrophone,
    addToQueue,
  };
};

/**
 * Acciones + estado del reproductor. Se suscribe a varias partes del store: úsalo solo en
 * componentes que muestran ese estado; para el resto, `useAudioPlayerActions`.
 */
export const useAudioPlayer = () => {
  const actions = useAudioPlayerActions();

  // ── Fine-grained Zustand selectors to avoid excessive re-renders ─────────────
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const isShuffled = usePlayerStore((s) => s.isShuffled);
  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const hasStarted = usePlayerStore((s) => s.hasStarted);
  const isAudioUnlocked = usePlayerStore((s) => s.isAudioUnlocked);
  const isMicActive = usePlayerStore((s) => s.isMicActive);

  return {
    currentTrack,
    isPlaying,
    duration,
    volume,
    isMuted,
    repeatMode,
    isShuffled,
    queue,
    queueIndex,
    hasStarted,
    isAudioUnlocked,
    isMicActive,
    ...actions,
  };
};

export default useAudioPlayer;
