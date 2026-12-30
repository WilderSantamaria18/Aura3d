/**
 * Suscripción global del motor de audio al store del reproductor.
 * Se registra UNA sola vez por aplicación, se use el hook que se use.
 */
import { audioEngine, buildRefreshStreamUrl } from './audioEngine';
import { feedPlaybackClock } from './playbackClock';
import { usePlayerStore } from '../stores/playerStore';
import { fetchRelatedTracks } from './youtubeDiscovery';
import { isAbort } from '../utils/isAbort';
import { STREAM_START_TIMEOUT_MS, startWithTimeout } from './youtubeLoad';
import { resolveBackendBaseUrl } from './desktopBridge';
import { isVercelDeployment } from '../utils/backendCapabilities';
import { activeBlobUrl as activeBlobUrlRef } from './playbackBlob';
import { installCrossTabPlayback } from './crossTabPlayback';
import { installConnectivityNotice } from './connectivityNotice';
import { sleepTimerService } from './sleepTimerService';
import { installDesktopRuntimeSync } from './desktopRuntimeSync';
import { spotifyWebPlaybackService } from './spotifyWebPlaybackService';

// ── Global Singleton Subscription (Ensures exactly ONE listener) ───────────
export function ensureGlobalEngineSubscription() {
  if (typeof window === 'undefined') return;
  if ((window as unknown as { __aura_audio_subscribed?: boolean }).__aura_audio_subscribed) return;
  (window as unknown as { __aura_audio_subscribed?: boolean }).__aura_audio_subscribed = true;

  installCrossTabPlayback();
  installConnectivityNotice();
  installDesktopRuntimeSync();

  // Volumen: una sola suscripción global (antes cada instancia del hook tenía su propio efecto)
  const applyVolume = () => {
    const { volume, isMuted } = usePlayerStore.getState();
    const effective = isMuted ? 0 : volume;
    audioEngine.setVolume(effective);
    void spotifyWebPlaybackService.setVolume(effective);
  };
  applyVolume();
  usePlayerStore.subscribe((state, prev) => {
    if (state.volume !== prev.volume || state.isMuted !== prev.isMuted) applyVolume();
  });

  // Cronómetro de las entradas en vivo (mic / sistema): no tienen duración que reportar.
  // Un único temporizador global; con uno por instancia del hook el tiempo avanzaba doble.
  window.setInterval(() => {
    if (usePlayerStore.getState().isMicActive || audioEngine.isSystemCaptureActive()) {
      const s = usePlayerStore.getState();
      const nextTime = s.currentTime + 1;
      feedPlaybackClock(nextTime, true, true);
      s.setCurrentTime(nextTime);
    }
  }, 1000);

  audioEngine.onTimeUpdate((currentTime, duration) => {
    // Aislamiento estricto: mientras Spotify nativo (no puente) está activo, <audio> local nunca pisa reloj ni barra
    const st = usePlayerStore.getState();
    if (st.activeMusicPlatform === 'spotify' && !st.isSpotifyYouTubeFallback) return;
    const direct = audioEngine.getDirectMediaTime();
    feedPlaybackClock(currentTime, direct.active ? direct.playing : false, true);
    usePlayerStore.setState({
      currentTime,
      duration: duration || st.duration || 0,
    });
  });

  audioEngine.onStateChange((isPlaying) => {
    // Aislamiento estricto: releaseSources() al pasar a Spotify nativo jamás debe voltear `isPlaying` de Spotify
    const st = usePlayerStore.getState();
    if (st.activeMusicPlatform === 'spotify' && !st.isSpotifyYouTubeFallback) return;
    usePlayerStore.setState((state) => ({
      isPlaying,
      hasStarted: isPlaying ? true : state.hasStarted,
      isAudioUnlocked: isPlaying ? true : state.isAudioUnlocked,
      // Los estados transitorios del pipeline de YouTube no se pisan desde el motor nativo.
      playbackStatus:
        isPlaying
          ? 'playing'
          : ['error', 'unavailable', 'searching', 'retrying', 'loading'].includes(state.playbackStatus)
            ? state.playbackStatus
            : 'idle',
    }));
  });

  audioEngine.onEnded(async () => {
    const state = usePlayerStore.getState();

    // 0. Sleep Timer "Al final de esta canción": detiene limpiamente sin crossfade ni salto
    if (sleepTimerService.consumeEndOfTrack()) return;

    // 0.5. Aislamiento estricto: en Spotify nativo no avanza la cola local;
    // en puente Spotify → YT Music sí notifica para avanzar a la siguiente pista de Spotify.
    if (state.activeMusicPlatform === 'spotify') {
      if (!state.isSpotifyYouTubeFallback) return;
      if (state.repeatMode === 'one' && state.currentTrack) {
        audioEngine.seek(0);
        await audioEngine.play();
        usePlayerStore.setState({ isPlaying: true, currentTime: 0 });
        return;
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('aura:spotify-bridge-ended'));
      }
      return;
    }

    // 1. Repeat ONE: replay current track from start
    if (state.repeatMode === 'one' && state.currentTrack) {
      audioEngine.seek(0);
      await audioEngine.play();
      usePlayerStore.setState({ isPlaying: true, currentTime: 0 });
      return;
    }

    // 2. Queue navigation: advance to next song in queue
    let next = state.nextTrack();

    // 1. Auto-alimentación continua de cola infinita (solo en YouTube; nunca mezclar en Spotify)
    const upcomingCount = state.queue.length - (state.queueIndex + 1);
    const vid = state.currentTrack?.youtubeId || (state.currentTrack?.id?.startsWith('yt_') ? state.currentTrack.id.replace(/^yt_/, '') : '');
    if (state.isInfiniteRadioActive && upcomingCount < 5 && state.currentTrack) {
      fetchRelatedTracks(
        vid,
        state.currentTrack.title,
        state.currentTrack.artist,
        state.currentTrack.duration
      )
        .then((more) => {
          if (more && more.length > 0) {
            const latest = usePlayerStore.getState();
            if (latest.activeMusicPlatform !== 'youtube') return;
            const currentQ = latest.queue.filter((t) => t.sourceType !== 'spotify');
            const existingIds = new Set(currentQ.map((t) => t.id || t.youtubeId));
            const fresh = more.filter((t) => !existingIds.has(t.id || t.youtubeId));
            if (fresh.length > 0) {
              latest.setPlatformSessionQueue('youtube', [...currentQ, ...fresh]);
            }
          }
        })
        .catch(() => {});
    }

    // 2. Si la cola llegó al final y no hay siguiente, buscar canciones similares de inmediato (solo YouTube)
    if (!next && state.isInfiniteRadioActive && state.currentTrack) {
      try {
        const related = await fetchRelatedTracks(
          vid,
          state.currentTrack.title,
          state.currentTrack.artist,
          state.currentTrack.duration
        );
        if (related && related.length > 0) {
          const currentQ = state.queue;
          const existingIds = new Set(currentQ.map((t) => t.id || t.youtubeId));
          const fresh = related.filter((t) => !existingIds.has(t.id || t.youtubeId));
          const toAdd = fresh.length > 0 ? fresh : related;
          const nextTrackItem = toAdd[0];
          const newQueue = [...currentQ, ...toAdd];
          usePlayerStore.setState({
            queue: newQueue,
            queueIndex: currentQ.length,
            currentTrack: nextTrackItem,
          });
          next = nextTrackItem;
        }
      } catch (err) {
        console.warn('[useAudioPlayer] Autoplay infinite queue replenishment error:', err);
      }
    }

    if (!next && state.queue.length > 0) {
      // Loop back to the start of the playlist
      const first = state.queue[0];
      usePlayerStore.setState({ queueIndex: 0, currentTrack: first });
      next = first;
    }

    if (next) {
      if (state.isHarmonicSyncActive) {
        void audioEngine.harmonicCrossfade(2.5);
      } else if (state.isCrossfadeActive) {
        void audioEngine.crossfade(state.crossfadeDuration || 2);
      }

      try {
        // Aislamiento estricto: las pistas de Spotify se gestionan exclusivamente vía Spotify Connect / SDK
        if (next.sourceType === 'spotify') {
          return;
        }

        if (next.isIframePlayback || next.youtubeId || next.sourceType === 'youtube') {
          const nextVid =
            next.youtubeId || (next.id?.startsWith('yt_') ? next.id.replace(/^yt_/, '') : '');
          if (nextVid && !isVercelDeployment()) {
            const streamUrl = `${resolveBackendBaseUrl()}/api/youtube/stream?v=${encodeURIComponent(nextVid)}`;
            try {
              audioEngine.setIframeMode(false);
              try {
                await startWithTimeout(() => audioEngine.loadTrack(streamUrl, true, { silentError: true }), STREAM_START_TIMEOUT_MS, () =>
                  audioEngine.releaseSources()
                );
              } catch (firstErr) {
                if (isAbort(firstErr)) return;
                await startWithTimeout(
                  () => audioEngine.loadTrack(buildRefreshStreamUrl(streamUrl), true, { silentError: true }),
                  STREAM_START_TIMEOUT_MS,
                  () => audioEngine.releaseSources()
                );
              }
              const realDur = audioEngine.getDuration() || next.duration || 180;
              usePlayerStore.setState({
                currentTrack: {
                  ...next,
                  youtubeId: nextVid,
                  isIframePlayback: false,
                  url: streamUrl,
                  duration: realDur,
                },
                isPlaying: true,
                currentTime: 0,
                duration: realDur,
              });
              return;
            } catch (loadErr) {
              if (isAbort(loadErr)) return;
            }
          }
          audioEngine.releaseSources();
          const iframeTrack = { ...next, youtubeId: nextVid || next.youtubeId, isIframePlayback: true, url: undefined };
          usePlayerStore.setState({
            currentTrack: iframeTrack,
            isPlaying: true,
            currentTime: 0,
            duration: iframeTrack.duration || 180,
          });
        } else {
          const streamUrl = next.url || '';
          if (streamUrl) {
            try {
              await startWithTimeout(() => audioEngine.loadTrack(streamUrl, true), STREAM_START_TIMEOUT_MS, () =>
                audioEngine.releaseSources()
              );
            } catch (loadErr) {
              if (isAbort(loadErr)) return;
              next.isIframePlayback = true;
            }
          } else if (next.file) {
            if (activeBlobUrlRef.current) URL.revokeObjectURL(activeBlobUrlRef.current);
            activeBlobUrlRef.current = URL.createObjectURL(next.file);
            await audioEngine.loadFile(next.file, activeBlobUrlRef.current);
          }
          usePlayerStore.setState({
            currentTrack: next,
            isPlaying: true,
            currentTime: 0,
            duration: next.isIframePlayback ? (next.duration || 180) : (audioEngine.getDuration() || next.duration || 0),
          });
        }
      } catch (err) {
        if (isAbort(err)) return;
        console.error('[useAudioPlayer] onEnded next track error:', err);
      }
    } else if (state.currentTrack) {
      // Replay current track from beginning if queue only had 1 song
      audioEngine.seek(0);
      await audioEngine.play();
      usePlayerStore.setState({ isPlaying: true, currentTime: 0 });
    }
  });
}
