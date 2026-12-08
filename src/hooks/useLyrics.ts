import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import type { EnhancedLyricsData, EnhancedLyricLine } from '../types/lyrics';
import { lyricsPipeline, type LyricsStatus } from '../services/lyrics/lyricsPipeline';
import { fetchYouTubeCaptions } from '../services/lyrics/youtubeCaptions';
import { CUSTOM_SYNC_EVENT, getCustomSyncForTrack } from '../services/lyrics/customSync';
import { extractEmbeddedLyricsFromFile } from '../services/lyrics/localAudioLyrics';
import { normalizeMusicMetadata, type NormalizedMusicMetadata } from '../utils/musicMetadata';
import { parseEnhancedLRC, plainTextToLines } from '../services/lyrics/lyricsParsing';
import { usePlayerStore } from '../stores/playerStore';
import { findActiveLine, getLyricTime } from './useLyricSync';
import { isAbort } from '../utils/isAbort';

const EMPTY_LYRICS: EnhancedLyricsData = { synced: false, lines: [], source: 'none', isWordSynced: false };

/** Cadencia del cálculo de línea activa. 60 ms (≈ 4 fotogramas) mantiene la letra pegada a la
 *  música sin un bucle de 60 fps: setState solo ocurre cuando cambia el índice. */
const ACTIVE_LINE_INTERVAL_MS = 60;

export interface UseLyricsResult {
  lyricsData: EnhancedLyricsData;
  status: LyricsStatus;
  statusMessage: string | null;
  isLoading: boolean;
  activeLineIndex: number;
  activeLine: EnhancedLyricLine | null;
  /** Metadatos ya normalizados (título limpio y artista fiable). */
  metadata: NormalizedMusicMetadata | null;
  /** `true` si la pista está usando una letra creada/sincronizada manualmente. */
  hasCustomLyrics: boolean;
  /** Crédito opcional («Sincronizado por…») si la letra es personalizada. */
  customCredit: string | null;
  loadLrcFile: (file: File) => void;
  setLyricsData: (data: EnhancedLyricsData) => void;
  /** Vuelve a consultar ignorando la caché (y el estado negativo). */
  retry: () => void;
}

export const useLyrics = (): UseLyricsResult => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const [lyricsData, setLyricsData] = useState<EnhancedLyricsData>(EMPTY_LYRICS);
  const [status, setStatus] = useState<LyricsStatus>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [hasCustomLyrics, setHasCustomLyrics] = useState(false);
  const [customCredit, setCustomCredit] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [customSyncVersion, setCustomSyncVersion] = useState(0);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onCustomSyncChanged = () => setCustomSyncVersion((v) => v + 1);
    window.addEventListener(CUSTOM_SYNC_EVENT, onCustomSyncChanged);
    return () => window.removeEventListener(CUSTOM_SYNC_EVENT, onCustomSyncChanged);
  }, []);

  // Metadatos normalizados: título sin decoradores de YouTube y artista fiable.
  // La clave se calcula sobre los datos normalizados, de modo que el parche de
  // metadatos del vídeo (título/artista del servidor) NO repite la búsqueda.
  const metadata = useMemo(() => {
    if (!currentTrack) return null;
    return normalizeMusicMetadata({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album,
      duration: currentTrack.duration,
      uploader: currentTrack.uploader,
    });
  }, [
    currentTrack?.title,
    currentTrack?.artist,
    currentTrack?.album,
    currentTrack?.duration,
    currentTrack?.uploader,
  ]);

  const lrcContent = currentTrack?.lrcContent;
  const youtubeVideoId =
    currentTrack?.youtubeId ||
    (currentTrack?.id?.startsWith('yt_') ? currentTrack.id.replace(/^yt_/, '') : undefined);
  const lookupKey = metadata
    ? `${metadata.cacheKey}::${lrcContent ? 'lrc' : 'api'}::${youtubeVideoId || ''}`
    : '';

  useEffect(() => {
    if (!currentTrack || !metadata) {
      setLyricsData(EMPTY_LYRICS);
      setStatus('idle');
      setStatusMessage(null);
      setHasCustomLyrics(false);
      setCustomCredit(null);
      return;
    }

    // 0. Letra personalizada creada/sincronizada por el usuario en Aura3D (prioridad máxima)
    const customSync = getCustomSyncForTrack(currentTrack, metadata);
    if (customSync && customSync.lyrics.lines.length > 0) {
      setLyricsData(customSync.lyrics);
      setStatus('loaded');
      setStatusMessage(null);
      setHasCustomLyrics(true);
      setCustomCredit(customSync.credit ?? null);
      return;
    }

    setHasCustomLyrics(false);
    setCustomCredit(null);

    // 1. Letra propia de la pista (LRC incrustado): no hay red ni estados de carga.
    if (lrcContent) {
      setLyricsData(parseEnhancedLRC(lrcContent));
      setStatus('loaded');
      setStatusMessage(null);
      return;
    }

    if (!metadata.title) {
      setLyricsData(EMPTY_LYRICS);
      setStatus('idle');
      setStatusMessage(null);
      return;
    }

    // Radios en vivo, pistas demo procedurales y captura en directo no tienen letra en API:
    // omitir evita 404 innecesarios en consola.
    if (
      currentTrack.sourceType === 'radio' ||
      currentTrack.sourceType === 'demo' ||
      currentTrack.sourceType === 'mic' ||
      currentTrack.sourceType === 'system'
    ) {
      setLyricsData(EMPTY_LYRICS);
      setStatus('idle');
      setStatusMessage(null);
      return;
    }

    // 2. Caché en memoria: la misma canción no vuelve a consultar LRCLIB en la sesión.
    const cached = lyricsPipeline.cached(metadata);
    if (cached && reloadToken === 0) {
      setLyricsData(cached);
      setStatus('loaded');
      setStatusMessage(null);
      return;
    }

    const controller = new AbortController();
    const requestId = ++requestIdRef.current;
    const isStale = () => controller.signal.aborted || requestId !== requestIdRef.current;

    setStatus('loading');
    setStatusMessage(null);

    lyricsPipeline
      .lookup(metadata, { signal: controller.signal, force: reloadToken > 0 })
      .then(async (result) => {
        if (isStale()) return; // respuesta de una canción anterior: se descarta

        // Mejora estilo Lelonio/Square: consultar lossless.wtf para letras palabra-por-palabra
        if (
          (result.status !== 'loaded' || !result.data.isWordSynced) &&
          metadata.title
        ) {
          try {
            const backendUrl =
              (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
              (typeof window !== 'undefined'
                ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
                : 'http://localhost:4000');
            const llParams = new URLSearchParams({
              artist: metadata.artist || '',
              title: metadata.title,
            });
            if (metadata.durationTrusted && metadata.duration && metadata.duration > 10) {
              llParams.set('duration', String(Math.round(metadata.duration)));
            }
            if (metadata.album) {
              llParams.set('album', metadata.album);
            }
            if (currentTrack?.spotifyUri?.startsWith('spotify:track:')) {
              llParams.set('spotifyId', currentTrack.spotifyUri.split(':')[2] || '');
            }
            const llRes = await fetch(
              `${backendUrl}/api/lyrics/lossless?${llParams.toString()}`,
              { signal: controller.signal }
            );
            if (llRes.ok && !isStale()) {
              const llData = (await llRes.json()) as { syncedLyrics?: string | null };
              if (llData?.syncedLyrics) {
                const parsed = parseEnhancedLRC(llData.syncedLyrics);
                const lastLineTime = parsed.lines[parsed.lines.length - 1]?.time ?? 0;
                const durationCompatible =
                  !metadata.durationTrusted ||
                  !metadata.duration ||
                  metadata.duration <= 30 ||
                  lastLineTime <= metadata.duration + 45;
                if (
                  parsed.lines.length > 0 &&
                  durationCompatible &&
                  (parsed.isWordSynced || !result.data.synced || result.status !== 'loaded')
                ) {
                  setLyricsData(parsed);
                  setStatus('loaded');
                  setStatusMessage(null);
                  return;
                }
              }
            }
          } catch {
            /* continuar con LRCLIB / YouTube captions */
          }
        }

        // Respaldo de letras embebidas en tags locales (ID3 USLT, FLAC/OGG Vorbis, M4A ©lyr)
        if (
          currentTrack.file &&
          (result.status !== 'loaded' || !result.data.synced)
        ) {
          const embeddedRaw = await extractEmbeddedLyricsFromFile(currentTrack.file);
          if (isStale()) return;
          if (embeddedRaw) {
            const hasTimestamps = /\[\d{1,2}:\d{2}/.test(embeddedRaw);
            const parsedEmbedded = hasTimestamps
              ? parseEnhancedLRC(embeddedRaw)
              : plainTextToLines(embeddedRaw);
            if (parsedEmbedded.lines.length > 0) {
              setLyricsData(parsedEmbedded);
              setStatus('loaded');
              setStatusMessage(null);
              return;
            }
          }
        }

        // Respaldo directo de subtítulos sincronizados de YouTube si LRCLIB/Lyrics.ovh no
        // encontraron letra (o solo devolvieron texto plano sin sincronizar).
        if (
          youtubeVideoId &&
          (result.status !== 'loaded' || !result.data.synced)
        ) {
          const ytCaptions = await fetchYouTubeCaptions(youtubeVideoId, {
            signal: controller.signal,
            force: reloadToken > 0,
          });
          if (isStale()) return;
          if (ytCaptions && ytCaptions.lines.length > 0) {
            setLyricsData(ytCaptions);
            setStatus('loaded');
            setStatusMessage(null);
            return;
          }
        }

        setLyricsData(result.data);
        setStatus(result.status);
        setStatusMessage(result.message ?? null);
      })
      .catch((error: unknown) => {
        if (isAbort(error) || isStale()) return; // cancelada por cambio de canción
        setLyricsData(EMPTY_LYRICS);
        setStatus('error');
        setStatusMessage('No se pudo consultar el servicio de letras.');
      });

    return () => {
      controller.abort();
    };
  }, [lookupKey, reloadToken, customSyncVersion]); // eslint-disable-line react-hooks/exhaustive-deps -- `lookupKey` resume track+metadatos

  const retry = useCallback(() => {
    // `reloadToken > 0` fuerza la consulta en el efecto (ignora caché positiva y negativa).
    setReloadToken((token) => token + 1);
  }, []);

  // Línea activa: sólo se recalcula unas pocas veces por segundo y sólo si hay letra.
  const [activeLineIndex, setActiveLineIndex] = useState(-1);
  useEffect(() => {
    const lines = lyricsData.lines;
    if (!lines || lines.length === 0) {
      setActiveLineIndex(-1);
      return;
    }
    let last = -2;
    const tick = () => {
      const idx = findActiveLine(lines, getLyricTime());
      if (idx !== last) {
        last = idx;
        setActiveLineIndex(idx);
      }
    };
    tick();
    const timer = window.setInterval(tick, ACTIVE_LINE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [lyricsData.lines]);

  const activeLine: EnhancedLyricLine | null = useMemo(() => {
    if (activeLineIndex >= 0 && activeLineIndex < lyricsData.lines.length) {
      return lyricsData.lines[activeLineIndex];
    }
    return null;
  }, [activeLineIndex, lyricsData.lines]);

  const loadLrcFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      if (text) {
        setLyricsData(parseEnhancedLRC(text));
        setStatus('loaded');
        setStatusMessage(null);
      }
    };
    reader.readAsText(file);
  }, []);

  return {
    lyricsData,
    status,
    statusMessage,
    isLoading: status === 'loading',
    activeLineIndex,
    activeLine,
    metadata,
    hasCustomLyrics,
    customCredit,
    loadLrcFile,
    setLyricsData,
    retry,
  };
};

export default useLyrics;
