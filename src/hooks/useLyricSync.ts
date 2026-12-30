/**
 * useLyricSync — sincronía línea/palabra a 60 fps sin re-renderizar por fotograma.
 *
 * Solo el ÍNDICE de línea y de palabra son estado de React (cambian unas pocas veces por
 * segundo). El progreso continuo (barra de línea, subrayado de palabra) se escribe como
 * variables CSS `--line-progress` y `--word-progress` en los contenedores indicados.
 */
import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { EnhancedLyricLine } from '../types/lyrics';
import { getLiveIframeMediaTime, getPlaybackTime } from '../services/playbackClock';
import { subscribeLyricsReset } from '../services/lyrics/lyricsSyncBus';
import { audioEngine } from '../services/audioEngine';
import { lyricsOutputDelayService } from '../services/lyricsOutputDelayService';
import { usePlayerStore } from '../stores/playerStore';

export function findActiveLine(
  lines: ReadonlyArray<{ time: number }>,
  t: number,
  hintIndex?: number
): number {
  const len = lines.length;
  if (len === 0) return -1;

  // Fast-path O(1) para reproducción secuencial (99% de los ticks)
  if (typeof hintIndex === 'number' && hintIndex >= 0 && hintIndex < len) {
    const cur = lines[hintIndex].time;
    const next = hintIndex + 1 < len ? lines[hintIndex + 1].time : Infinity;
    if (t >= cur && t < next) return hintIndex;
    if (hintIndex + 1 < len) {
      const nextNext = hintIndex + 2 < len ? lines[hintIndex + 2].time : Infinity;
      if (t >= next && t < nextNext) return hintIndex + 1;
    }
  }

  let lo = 0;
  let hi = len - 1;
  let result = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid].time <= t) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return result;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Compensación fina de adelanto perceptual (s). En 0.0s respeta el timestamp exacto del LRC
 * para audio local y YouTube (antes +0.2s adelantaba innecesariamente cada verso).
 */
export const LYRIC_LEAD_S = 0;

/**
 * Compensación de latencia de salida de Spotify Connect (s).
 * Tras compensar la mitad del RTT en servidor y cliente, solo resta un pequeño margen de buffer
 * de salida de audio (~0.2s). Un valor grande (como 1.4s) atrasaba visiblemente las letras.
 */
export const SPOTIFY_SYNC_COMPENSATION_S = 0.1;

/** Tiempo efectivo de letra: lee directamente `currentTime` real del `<audio>` activo en rAF */
export function getLyricTime(): number {
  const state = usePlayerStore.getState();
  const deviceOffset = lyricsOutputDelayService.getOffsetForDevice();
  const offset = (state.lyricsOffset || 0) + deviceOffset;
  const sourceType = state.currentTrack?.sourceType;
  const isSpotifySource =
    !state.isSpotifyYouTubeFallback &&
    (sourceType === 'spotify' ||
      Boolean(state.currentTrack?.spotifyUri) ||
      (state.activeMusicPlatform === 'spotify' && state.isSpotifyConnected) ||
      (state.isSpotifyConnected && !state.currentTrack));

  // Lectura directa del elemento <audio> / AudioBuffer / YouTube IFrame activo en rAF
  if (!isSpotifySource) {
    const direct = audioEngine.getDirectMediaTime() as {
      active: boolean;
      playing: boolean;
      time: number;
      sourceKind?: 'buffer' | 'media' | 'none';
    };
    if (direct.active) {
      // Solo restar outputLatency en WebAudio AudioBuffer; HTMLMediaElement.currentTime ya
      // refleja el instante audible real (restar aquí duplicaba el retraso en YouTube/audio nativo).
      const comp =
        direct.playing && direct.sourceKind === 'buffer' ? -audioEngine.getOutputLatency() : 0;
      return Math.max(0, direct.time + offset + LYRIC_LEAD_S + comp);
    }
    if (
      (sourceType === 'youtube' ||
        Boolean(state.isSpotifyYouTubeFallback) ||
        Boolean(state.currentTrack?.youtubeId)) &&
      Boolean(state.currentTrack?.isIframePlayback)
    ) {
      const liveYt = getLiveIframeMediaTime();
      if (liveYt.active) {
        return Math.max(0, liveYt.time + offset + LYRIC_LEAD_S);
      }
    }
  }

  const isYouTubeSource =
    sourceType === 'youtube' ||
    Boolean(state.isSpotifyYouTubeFallback) ||
    Boolean(state.currentTrack?.youtubeId) ||
    Boolean(state.currentTrack?.isIframePlayback);

  let sourceCompensation = 0;
  if (isSpotifySource) {
    sourceCompensation =
      state.spotifyConnectMode === 'sdk'
        ? -audioEngine.getOutputLatency()
        : -SPOTIFY_SYNC_COMPENSATION_S;
  } else if (!isYouTubeSource) {
    sourceCompensation = -audioEngine.getOutputLatency();
  }

  return Math.max(0, getPlaybackTime() + offset + LYRIC_LEAD_S + sourceCompensation);
}

export function useLyricSync(
  lines: EnhancedLyricLine[],
  progressTargets: Array<RefObject<HTMLElement | null>>
): { activeLineIndex: number; activeWordIndex: number } {
  const [state, setState] = useState({ line: -1, word: -1 });

  useEffect(() => {
    const clearCssVars = () => {
      for (const ref of progressTargets) {
        const el = ref.current;
        if (el) {
          el.style.setProperty('--line-progress', '0');
          el.style.setProperty('--word-progress', '0');
        }
      }
    };

    const unsubReset = subscribeLyricsReset(() => {
      setState({ line: -1, word: -1 });
      clearCssVars();
    });

    if (!lines || lines.length === 0) {
      setState({ line: -1, word: -1 });
      clearCssVars();
      return () => unsubReset();
    }
    let raf = 0;
    let curLine = -2;
    let curWord = -2;

    const tick = () => {
      const t = getLyricTime();
      const li = findActiveLine(lines, t, curLine >= 0 ? curLine : undefined);
      let wi = -1;
      let lineProgress = 0;
      let wordProgress = 0;

      if (li >= 0) {
        const line = lines[li];
        const next = lines[li + 1];
        const duration = next ? Math.max(0.1, next.time - line.time) : 4.5;
        lineProgress = clamp01((t - line.time) / duration);

        const words = line.words;
        if (words && words.length > 0) {
          for (let i = 0; i < words.length; i++) {
            if (t >= words[i].startTime) wi = i;
            else break;
          }
          if (wi >= 0) {
            const w = words[wi];
            wordProgress = clamp01((t - w.startTime) / Math.max(0.05, w.endTime - w.startTime));
          }
        }
      }

      if (li !== curLine || wi !== curWord) {
        curLine = li;
        curWord = wi;
        setState({ line: li, word: wi });
      }

      const lp = lineProgress.toFixed(4);
      const wp = wordProgress.toFixed(4);
      for (const ref of progressTargets) {
        const el = ref.current;
        if (el) {
          el.style.setProperty('--line-progress', lp);
          el.style.setProperty('--word-progress', wp);
        }
      }
      raf = requestAnimationFrame(tick);
    };

    const unsubResync = audioEngine.onClockResync(() => {
      curLine = -2;
      curWord = -2;
    });
    const forceResync = () => {
      curLine = -2;
      curWord = -2;
      tick();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('aura:lyrics-offset-changed', forceResync);
      window.addEventListener('aura:playback-seek', forceResync);
      window.addEventListener('aura:youtube-seek', forceResync);
    }

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      unsubReset();
      unsubResync();
      if (typeof window !== 'undefined') {
        window.removeEventListener('aura:lyrics-offset-changed', forceResync);
        window.removeEventListener('aura:playback-seek', forceResync);
        window.removeEventListener('aura:youtube-seek', forceResync);
      }
    };
    // progressTargets son refs estables
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines]);

  return { activeLineIndex: state.line, activeWordIndex: state.word };
}

export default useLyricSync;
