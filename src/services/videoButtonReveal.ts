import { useEffect, useState } from 'react';

const REVEAL_DELAY_MS = 4000;
const trackFirstSeenAt = new Map<string, number>();

/**
 * useVideoButtonReveal — Temporizador persistente a nivel de módulo (compartido entre Liner y Liquid Glass).
 * Al iniciar una canción de YouTube por primera vez, mantiene el botón Vídeo desvanecido por 4 s (sin loader)
 * y luego lo hace aparecer suavemente. Cambiar de pestaña, minimizar o cambiar de vista NUNCA reinicia los 4 s.
 */
export function useVideoButtonReveal(trackId: string | undefined, isYouTubeTrack: boolean): boolean {
  const computeReady = (id: string | undefined, yt: boolean): boolean => {
    if (!id || !yt) return true;
    const seen = trackFirstSeenAt.get(id);
    if (seen === undefined) return false;
    return Date.now() - seen >= REVEAL_DELAY_MS;
  };

  const [ready, setReady] = useState<boolean>(() => computeReady(trackId, isYouTubeTrack));

  useEffect(() => {
    if (!trackId || !isYouTubeTrack) {
      setReady(true);
      return;
    }

    let startedAt = trackFirstSeenAt.get(trackId);
    if (startedAt === undefined) {
      startedAt = Date.now();
      if (trackFirstSeenAt.size >= 120) {
        const oldest = trackFirstSeenAt.keys().next().value;
        if (oldest) trackFirstSeenAt.delete(oldest);
      }
      trackFirstSeenAt.set(trackId, startedAt);
    }

    const remaining = REVEAL_DELAY_MS - (Date.now() - startedAt);
    if (remaining <= 0) {
      setReady(true);
      return;
    }

    setReady(false);
    const timer = window.setTimeout(() => {
      setReady(true);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [trackId, isYouTubeTrack]);

  return ready;
}
