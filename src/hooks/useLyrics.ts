import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import type { EnhancedLyricsData, EnhancedLyricLine } from '../types/lyrics';
import { lyricsPipeline, type LyricsStatus } from '../services/lyrics/lyricsPipeline';
import { fetchYouTubeCaptions } from '../services/lyrics/youtubeCaptions';
import { CUSTOM_SYNC_EVENT, getCustomSyncForTrack } from '../services/lyrics/customSync';
import { extractEmbeddedLyricsFromFile } from '../services/lyrics/localAudioLyrics';
import {
  getSavedLyricsProviderForTrack,
  saveLyricsProviderForTrack,
  probeAllLyricsSources,
  type LyricsSourceCandidate,
} from '../services/lyrics/lyricsSourceComparator';
import { normalizeMusicMetadata, type NormalizedMusicMetadata } from '../utils/musicMetadata';
import { parseEnhancedLRC, plainTextToLines } from '../services/lyrics/lyricsParsing';
import { usePlayerStore } from '../stores/playerStore';
import { resolveBackendBaseUrl } from '../services/desktopBridge';
import { findActiveLine, getLyricTime } from './useLyricSync';
import { publishActiveLyric, subscribeLyricsReset } from '../services/lyrics/lyricsSyncBus';
import { isAbort } from '../utils/isAbort';

const EMPTY_LYRICS: EnhancedLyricsData = { synced: false, lines: [], source: 'none', isWordSynced: false };

/** Caché en memoria compartida entre montajes (cambio de visualizador/preset) para TODOS los proveedores
 *  (AMLL, BetterLyrics, KuGou, NetEase, YouTube Captions, Local, LRCLIB). Evita pérdidas y recargas al cambiar escena. */
const RESOLVED_LYRICS_CACHE = new Map<string, { data: EnhancedLyricsData; source: string }>();
const MAX_RESOLVED_CACHE = 20;

if (typeof window !== 'undefined') {
  window.addEventListener('aura:purge-memory-caches', () => {
    RESOLVED_LYRICS_CACHE.clear();
  });
}

function writeResolvedLyricsCache(key: string, data: EnhancedLyricsData, source: string): void {
  if (!key || !data || data.lines.length === 0) return;
  if (RESOLVED_LYRICS_CACHE.has(key)) RESOLVED_LYRICS_CACHE.delete(key);
  RESOLVED_LYRICS_CACHE.set(key, { data, source });
  if (RESOLVED_LYRICS_CACHE.size > MAX_RESOLVED_CACHE) {
    const oldest = RESOLVED_LYRICS_CACHE.keys().next().value;
    if (oldest) RESOLVED_LYRICS_CACHE.delete(oldest);
  }
}

/**
 * Precarga silenciosamente las letras de la siguiente pista en la cola directo hacia
 * `RESOLVED_LYRICS_CACHE` para que al cambiar de canción aparezcan en 0 ms (técnica Square PagePrefetch).
 */
export async function prefetchLyricsIntoCache(
  track: {
    id?: string;
    title?: string;
    artist?: string;
    album?: string;
    duration?: number;
    uploader?: string;
    spotifyUri?: string;
    sourceType?: string;
    lrcContent?: string;
  } | null | undefined,
  signal?: AbortSignal
): Promise<boolean> {
  if (!track || !track.title || track.lrcContent) return false;
  if (
    track.sourceType === 'radio' ||
    track.sourceType === 'demo' ||
    track.sourceType === 'mic' ||
    track.sourceType === 'system'
  ) {
    return false;
  }
  const metadata = normalizeMusicMetadata({
    title: track.title,
    artist: track.artist || '',
    album: track.album,
    duration: track.duration,
    uploader: track.uploader,
  });
  if (!metadata.title) return false;
  const cacheKey = `${metadata.cacheKey}::auto`;
  if (RESOLVED_LYRICS_CACHE.has(cacheKey)) return true;

  try {
    const result = await lyricsPipeline.lookup(metadata, { signal });
    if (signal?.aborted) return false;
    if (result.status === 'loaded' && result.data.lines.length > 0) {
      writeResolvedLyricsCache(cacheKey, result.data, 'LRCLIB');
      return true;
    }
    const backendUrl = resolveBackendBaseUrl();
    const llParams = new URLSearchParams({
      artist: metadata.artist || '',
      title: metadata.title,
    });
    if (metadata.durationTrusted && metadata.duration && metadata.duration > 10) {
      llParams.set('duration', String(Math.round(metadata.duration)));
    }
    if (metadata.album) llParams.set('album', metadata.album);
    if (track.spotifyUri?.startsWith('spotify:track:')) {
      llParams.set('spotifyId', track.spotifyUri.split(':')[2] || '');
    }
    const llRes = await fetch(`${backendUrl}/api/lyrics/lossless?${llParams.toString()}`, { signal });
    if (!llRes.ok || signal?.aborted) return false;
    const llData = (await llRes.json()) as { syncedLyrics?: string | null; source?: string };
    if (llData?.syncedLyrics) {
      const parsed = parseEnhancedLRC(llData.syncedLyrics);
      if (parsed.lines.length > 0) {
        const srcLabel =
          llData.source === 'amll-ttml'
            ? 'AMLL'
            : llData.source === 'betterlyrics-ttml'
              ? 'BetterLyrics'
              : llData.source === 'lyricsplus'
                ? 'LyricsPlus'
                : llData.source === 'lyrica'
                  ? 'Lyrica'
                  : llData.source === 'kugou-krc'
                    ? 'KuGou'
                    : llData.source === 'netease-lrc'
                      ? 'NetEase'
                      : llData.source === 'lrclib'
                        ? 'LRCLIB'
                        : 'Lossless';
        writeResolvedLyricsCache(cacheKey, parsed, srcLabel);
        return true;
      }
    }
  } catch {
    /* precarga silenciosa: nunca interrumpe la reproducción */
  }
  return false;
}

export function hasResolvedLyricsInCache(cacheKey: string): boolean {
  return RESOLVED_LYRICS_CACHE.has(cacheKey);
}

/** Cadencia del cálculo de línea activa. 60 ms (≈ 4 fotogramas) mantiene la letra pegada a la
 *  música sin un bucle de 60 fps: setState solo ocurre cuando cambia el índice. */
const ACTIVE_LINE_INTERVAL_MS = 60;

export type LyricsProviderPreference =
  | 'auto'
  | 'betterlyrics'
  | 'unison'
  | 'lyricsplus'
  | 'simpmusic'
  | 'lrcred'
  | 'lrclib'
  | 'deezer'
  | 'netease'
  | 'qqmusic'
  | 'kugou';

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
  /** Etiqueta del proveedor que entregó la letra actual (AMLL, BetterLyrics, KuGou, NetEase, LRCLIB, Local). */
  lyricsSource: string | null;
  /** Proveedor preferido seleccionado por el usuario (por defecto `auto`). */
  preferredProvider: LyricsProviderPreference;
  /** Cambia al siguiente proveedor de letras y vuelve a consultar al instante. */
  cycleLyricsProvider: () => void;
  /** Consulta en paralelo todas las fuentes disponibles para comparar y elegir. */
  probeSources: () => Promise<LyricsSourceCandidate[]>;
  /** Aplica y recuerda una fuente elegida por el usuario para esta canción. */
  selectLyricsCandidate: (candidate: LyricsSourceCandidate) => void;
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
  const [lyricsSource, setLyricsSource] = useState<string | null>(null);
  const [preferredProvider, setPreferredProvider] = useState<LyricsProviderPreference>('auto');
  const [reloadToken, setReloadToken] = useState(0);
  const [customSyncVersion, setCustomSyncVersion] = useState(0);
  const [activeLineIndex, setActiveLineIndex] = useState(-1);
  const requestIdRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const activeTrackRef = useRef<{ id?: string; spotifyUri?: string }>({});
  activeTrackRef.current = {
    id: currentTrack?.id,
    spotifyUri: currentTrack?.spotifyUri,
  };

  // Reseteo síncrono inmediato cuando cualquier backend anuncia cambio de pista
  // (ej. `player_state_changed` de Spotify SDK o `playTrack` antes del `await`).
  // Ignora resets redundantes que apuntan a la MISMA canción que ya está cargada o en curso
  // para evitar que el polling de Spotify aborte la descarga de letras y la deje vacía.
  useEffect(() => {
    return subscribeLyricsReset((nextTrackId) => {
      if (nextTrackId) {
        const cur = activeTrackRef.current;
        const cleanNext = nextTrackId.replace(/^spotify:track:/, '');
        const cleanCurId = (cur.id || '').replace(/^spotify:track:/, '');
        const cleanCurUri = (cur.spotifyUri || '').replace(/^spotify:track:/, '');
        if (
          nextTrackId === cur.id ||
          nextTrackId === cur.spotifyUri ||
          (cleanNext && (cleanNext === cleanCurId || cleanNext === cleanCurUri))
        ) {
          return;
        }
      }
      requestIdRef.current += 1;
      if (activeAbortRef.current) {
        try {
          activeAbortRef.current.abort();
        } catch {
          /* ignorar */
        }
        activeAbortRef.current = null;
      }
      setLyricsData(EMPTY_LYRICS);
      setActiveLineIndex(-1);
      setStatus('idle');
      setStatusMessage(null);
      setLyricsSource(null);
    });
  }, []);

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
    ? `${currentTrack?.id || ''}::${metadata.cacheKey}::${lrcContent ? 'lrc' : 'api'}::${youtubeVideoId || ''}`
    : '';

  useEffect(() => {
    if (!currentTrack || !metadata) {
      setLyricsData(EMPTY_LYRICS);
      setStatus('idle');
      setStatusMessage(null);
      setHasCustomLyrics(false);
      setCustomCredit(null);
      setLyricsSource(null);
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
      setLyricsSource('Personalizada');
      return;
    }

    setHasCustomLyrics(false);
    setCustomCredit(null);

    // 1. Letra propia de la pista (LRC incrustado): no hay red ni estados de carga.
    if (lrcContent) {
      setLyricsData(parseEnhancedLRC(lrcContent));
      setStatus('loaded');
      setStatusMessage(null);
      setLyricsSource('Local');
      return;
    }

    if (!metadata.title) {
      setLyricsData(EMPTY_LYRICS);
      setStatus('idle');
      setStatusMessage(null);
      setLyricsSource(null);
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
      setLyricsSource(null);
      return;
    }

    // 2. Caché en memoria unificada (AMLL/BetterLyrics/NetEase/KuGou/YouTube/LRCLIB):
    // cambiar de visualizador o de preset de escena restaura la letra en 0 ms sin volver a consultar.
    const resolvedCacheKey = `${metadata.cacheKey}::${preferredProvider}`;
    if (reloadToken === 0) {
      const resolvedHit = RESOLVED_LYRICS_CACHE.get(resolvedCacheKey);
      if (resolvedHit && resolvedHit.data.lines.length > 0) {
        setLyricsData(resolvedHit.data);
        setStatus('loaded');
        setStatusMessage(null);
        setLyricsSource(resolvedHit.source);
        return;
      }
      if (preferredProvider === 'auto') {
        const cached = lyricsPipeline.cached(metadata);
        if (cached && cached.lines.length > 0) {
          // Solo cortar inmediatamente si ya es sílaba/palabra×palabra sincronizada;
          // si solo es línea×línea (LRCLIB), mostrarla al instante y continuar buscando
          // una versión sílaba×sílaba (AMLL / BetterLyrics / Unison / YouLyPlus / KuGou).
          setLyricsData(cached);
          setStatus('loaded');
          setStatusMessage(null);
          setLyricsSource('LRCLIB');
          if (cached.isWordSynced && cached.synced) {
            writeResolvedLyricsCache(resolvedCacheKey, cached, 'LRCLIB');
            return;
          }
        }
      }
    }

    const controller = new AbortController();
    activeAbortRef.current = controller;
    const expectedTrackId = currentTrack.id;
    const expectedSpotifyUri = currentTrack.spotifyUri;
    const requestId = ++requestIdRef.current;
    const isStale = () => {
      if (controller.signal.aborted || requestId !== requestIdRef.current) return true;
      const latestTrack = usePlayerStore.getState().currentTrack;
      if (!latestTrack) return true;
      if (latestTrack.id !== expectedTrackId && (!expectedSpotifyUri || latestTrack.spotifyUri !== expectedSpotifyUri)) {
        return true;
      }
      return false;
    };

    // Solo limpiar letras anteriores si no teníamos vista previa instantánea de esta misma pista
    const hadInstantPreview =
      reloadToken === 0 &&
      preferredProvider === 'auto' &&
      Boolean(lyricsPipeline.cached(metadata)?.lines?.length);
    if (!hadInstantPreview) {
      setLyricsData(EMPTY_LYRICS);
      setActiveLineIndex(-1);
      setLyricsSource(null);
      setStatus('loading');
      setStatusMessage(null);
    }

    // Lanzar LRCLIB y el motor multi-proveedor (AMLL / BetterLyrics / Unison / YouLyPlus / KuGou / NetEase / Deezer)
    // en paralelo para asignar automáticamente por prioridad estricta:
    //   1º Sílaba / Palabra × Palabra (`isWordSynced && synced`)
    //   2º Línea × Línea (`synced`)
    //   3º Texto plano (solo si no existe sincronizada)
    const shouldQueryBackend = preferredProvider !== 'lrclib' && Boolean(metadata.title);
    const backendLyricsPromise: Promise<{
      syncedLyrics?: string | null;
      plainLyrics?: string | null;
      source?: string;
    } | null> = shouldQueryBackend
      ? (async () => {
          try {
            const backendUrl = resolveBackendBaseUrl();
            const llParams = new URLSearchParams({
              artist: metadata.artist || '',
              title: metadata.title,
            });
            if (preferredProvider !== 'auto') {
              llParams.set('provider', preferredProvider);
            }
            if (metadata.durationTrusted && metadata.duration && metadata.duration > 10) {
              llParams.set('duration', String(Math.round(metadata.duration)));
            }
            if (metadata.album) {
              llParams.set('album', metadata.album);
            }
            if (currentTrack?.spotifyUri?.startsWith('spotify:track:')) {
              llParams.set('spotifyId', currentTrack.spotifyUri.split(':')[2] || '');
            }
            if (youtubeVideoId) {
              llParams.set('videoId', youtubeVideoId);
            }
            const llRes = await fetch(
              `${backendUrl}/api/lyrics/lossless?${llParams.toString()}`,
              { signal: controller.signal }
            );
            if (!llRes.ok) return null;
            return (await llRes.json()) as {
              syncedLyrics?: string | null;
              plainLyrics?: string | null;
              source?: string;
            };
          } catch {
            return null;
          }
        })()
      : Promise.resolve(null);

    Promise.all([
      lyricsPipeline.lookup(metadata, { signal: controller.signal, force: reloadToken > 0 }),
      backendLyricsPromise,
    ])
      .then(async ([result, llData]) => {
        if (isStale()) return; // respuesta de una canción anterior: se descarta

        // Prioridad estricta automática: Sílaba×Sílaba (word-synced) > Línea×Línea (synced) > Texto plano
        if (
          shouldQueryBackend &&
          llData &&
          (preferredProvider !== 'auto' || result.status !== 'loaded' || !result.data.isWordSynced)
        ) {
          try {
            if (llData.syncedLyrics) {
              const parsed = parseEnhancedLRC(llData.syncedLyrics);
              const lastLineTime = parsed.lines[parsed.lines.length - 1]?.time ?? 0;
              const durationCompatible =
                !metadata.durationTrusted ||
                !metadata.duration ||
                metadata.duration <= 30 ||
                lastLineTime <= metadata.duration + 45;
              const lrclibLineCount = result.status === 'loaded' ? result.data.lines.length : 0;
              const lineCountCompatible =
                preferredProvider !== 'auto' ||
                lrclibLineCount === 0 ||
                parsed.lines.length >= Math.max(4, Math.floor(lrclibLineCount * 0.55));
              if (
                parsed.lines.length > 0 &&
                durationCompatible &&
                lineCountCompatible &&
                (preferredProvider !== 'auto' ||
                  (parsed.isWordSynced && parsed.synced) ||
                  !result.data.synced ||
                  result.status !== 'loaded')
              ) {
                const srcLabel =
                  llData.source === 'amll-ttml'
                    ? 'AMLL'
                    : llData.source === 'betterlyrics-ttml'
                      ? 'BetterLyrics'
                      : llData.source === 'unison'
                        ? 'Unison'
                        : llData.source === 'lyricsplus'
                          ? 'YouLyPlus'
                          : llData.source === 'simpmusic'
                            ? 'SimpMusic'
                            : llData.source === 'lrcred'
                              ? 'LrcRed'
                              : llData.source === 'deezer'
                                ? 'Deezer'
                                : llData.source === 'qqmusic'
                                  ? 'QQMusic'
                                  : llData.source === 'lyrica'
                                    ? 'Lyrica'
                                    : llData.source === 'kugou-krc'
                                      ? 'KuGou'
                                      : llData.source === 'netease-lrc'
                                        ? 'NetEase'
                                        : llData.source === 'lrclib'
                                          ? 'LRCLIB'
                                          : 'Lossless';
                writeResolvedLyricsCache(resolvedCacheKey, parsed, srcLabel);
                setLyricsData(parsed);
                setStatus('loaded');
                setStatusMessage(null);
                setLyricsSource(srcLabel);
                return;
              }
            } else if (llData.plainLyrics && result.status !== 'loaded') {
              const plainParsed = plainTextToLines(llData.plainLyrics);
              if (plainParsed.lines.length > 0) {
                const srcLabel =
                  llData.source === 'lyrics-ovh'
                    ? 'Lyrics.ovh'
                    : llData.source === 'lrclib'
                      ? 'LRCLIB'
                      : 'Lossless';
                writeResolvedLyricsCache(resolvedCacheKey, plainParsed, srcLabel);
                setLyricsData(plainParsed);
                setStatus('loaded');
                setStatusMessage(null);
                setLyricsSource(srcLabel);
                return;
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
              writeResolvedLyricsCache(resolvedCacheKey, parsedEmbedded, 'Local');
              setLyricsData(parsedEmbedded);
              setStatus('loaded');
              setStatusMessage(null);
              setLyricsSource('Local');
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
            writeResolvedLyricsCache(resolvedCacheKey, ytCaptions, 'YouTube');
            setLyricsData(ytCaptions);
            setStatus('loaded');
            setStatusMessage(null);
            setLyricsSource('YouTube');
            return;
          }
        }

        if (result.status === 'loaded' && result.data.lines.length > 0) {
          writeResolvedLyricsCache(resolvedCacheKey, result.data, 'LRCLIB');
        }
        setLyricsData(result.data);
        setStatus(result.status);
        setStatusMessage(result.message ?? null);
        setLyricsSource(result.status === 'loaded' ? 'LRCLIB' : null);
      })
      .catch((error: unknown) => {
        if (isAbort(error) || isStale()) return; // cancelada por cambio de canción
        setLyricsData(EMPTY_LYRICS);
        setStatus('error');
        setStatusMessage('No se pudo consultar el servicio de letras.');
      });

    return () => {
      controller.abort();
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
    };
  }, [lookupKey, reloadToken, customSyncVersion, preferredProvider]); // eslint-disable-line react-hooks/exhaustive-deps -- `lookupKey` resume track+metadatos

  const cycleLyricsProvider = useCallback(() => {
    const order: LyricsProviderPreference[] = [
      'auto',
      'betterlyrics',
      'unison',
      'lyricsplus',
      'simpmusic',
      'lrcred',
      'lrclib',
      'deezer',
      'netease',
      'qqmusic',
      'kugou',
    ];
    setPreferredProvider((prev) => {
      const next = order[(order.indexOf(prev) + 1) % order.length];
      if (metadata?.cacheKey) saveLyricsProviderForTrack(metadata.cacheKey, next);
      return next;
    });
    setReloadToken((token) => token + 1);
  }, [metadata?.cacheKey]);

  // Recuperar preferencia de proveedor recordada por canción (estilo Square LyricsLibrary)
  useEffect(() => {
    if (!metadata?.cacheKey) return;
    const remembered = getSavedLyricsProviderForTrack(metadata.cacheKey);
    if (
      remembered === 'betterlyrics' ||
      remembered === 'unison' ||
      remembered === 'lyricsplus' ||
      remembered === 'simpmusic' ||
      remembered === 'lrcred' ||
      remembered === 'lrclib' ||
      remembered === 'deezer' ||
      remembered === 'netease' ||
      remembered === 'qqmusic' ||
      remembered === 'kugou'
    ) {
      setPreferredProvider(remembered);
    } else {
      setPreferredProvider('auto');
    }
  }, [metadata?.cacheKey]);

  const probeSources = useCallback(async (): Promise<LyricsSourceCandidate[]> => {
    if (!metadata) return [];
    const spotifyId =
      currentTrack?.spotifyUri?.startsWith('spotify:track:')
        ? currentTrack.spotifyUri.slice('spotify:track:'.length)
        : undefined;
    return probeAllLyricsSources({
      title: metadata.title || currentTrack?.title || '',
      artist: metadata.artist || currentTrack?.artist || '',
      album: metadata.album,
      duration: metadata.duration,
      spotifyId,
      videoId: youtubeVideoId,
    });
  }, [metadata, currentTrack?.spotifyUri, currentTrack?.title, currentTrack?.artist, youtubeVideoId]);

  const selectLyricsCandidate = useCallback(
    (candidate: LyricsSourceCandidate) => {
      setLyricsData(candidate.data);
      setLyricsSource(candidate.label);
      setStatus('loaded');
      setStatusMessage(null);
      if (metadata?.cacheKey) {
        saveLyricsProviderForTrack(metadata.cacheKey, candidate.provider);
      }
    },
    [metadata?.cacheKey]
  );

  const retry = useCallback(() => {
    // `reloadToken > 0` fuerza la consulta en el efecto (ignora caché positiva y negativa).
    setReloadToken((token) => token + 1);
  }, []);

  // Línea activa: sólo se recalcula unas pocas veces por segundo y sólo si hay letra.
  useEffect(() => {
    const lines = lyricsData.lines;
    if (!lines || lines.length === 0) {
      setActiveLineIndex(-1);
      return;
    }
    let last = -2;
    const tick = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const idx = findActiveLine(lines, getLyricTime(), last >= 0 ? last : undefined);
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

  // Publicar verso activo en bus ligero para la Isla Dinámica de Electron (sin re-renders extra)
  useEffect(() => {
    publishActiveLyric(activeLine?.text ?? '');
  }, [activeLine?.text]);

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
    lyricsSource,
    preferredProvider,
    cycleLyricsProvider,
    probeSources,
    selectLyricsCandidate,
    loadLrcFile,
    setLyricsData,
    retry,
  };
};

export default useLyrics;
