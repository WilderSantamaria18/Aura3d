import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import type { EnhancedLyricsData, EnhancedLyricLine } from '../types/lyrics';
import { lyricsPipeline, type LyricsStatus } from '../services/lyrics/lyricsPipeline';
import { fetchYouTubeCaptions } from '../services/lyrics/youtubeCaptions';
import { CUSTOM_SYNC_EVENT, getCustomSyncForTrack } from '../services/lyrics/customSync';
import { extractEmbeddedLyricsFromFile } from '../services/lyrics/localAudioLyrics';
import {
  ORDERED_LYRICS_PROVIDERS,
  getSavedLyricsProviderForTrack,
  saveLyricsProviderForTrack,
  probeAllLyricsSources,
  type ComparableLyricsProvider,
  type LyricsSourceCandidate,
} from '../services/lyrics/lyricsSourceComparator';
import { normalizeMusicMetadata, type NormalizedMusicMetadata } from '../utils/musicMetadata';
import { parseEnhancedLRC, plainTextToLines } from '../services/lyrics/lyricsParsing';
import { usePlayerStore } from '../stores/playerStore';
import { resolveBackendBaseUrl } from '../services/desktopBridge';
import { audioEngine } from '../services/audioEngine';
import { findActiveLine, getLyricTime } from './useLyricSync';
import { publishActiveLyric, subscribeLyricsReset } from '../services/lyrics/lyricsSyncBus';
import { isAbort } from '../utils/isAbort';
import { buildNormalizedSongKey, lyricsCacheStore } from '../services/lyrics/lyricsCacheStore';
import { raceLyricsProviders } from '../services/lyrics/lyricsRaceEngine';
import type { Track } from '../types/audio';

const EMPTY_LYRICS: EnhancedLyricsData = { synced: false, lines: [], source: 'none', isWordSynced: false };

/** Caché en memoria compartida entre montajes (cambio de visualizador/preset) para TODOS los proveedores
 *  (AMLL, BetterLyrics, KuGou, NetEase, YouTube Captions, Local, LRCLIB). Evita pérdidas y recargas al cambiar escena. */
const RESOLVED_LYRICS_CACHE = new Map<string, { data: EnhancedLyricsData; source: string }>();
const SYLLABLE_UPGRADE_TRIED = new Set<string>();
const MAX_RESOLVED_CACHE = 20;

if (typeof window !== 'undefined') {
  window.addEventListener('aura:purge-memory-caches', () => {
    RESOLVED_LYRICS_CACHE.clear();
    SYLLABLE_UPGRADE_TRIED.clear();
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
  const songKey = buildNormalizedSongKey(metadata.artist || track.artist, metadata.title || track.title);
  if (RESOLVED_LYRICS_CACHE.has(cacheKey)) return true;
  const existing = await lyricsCacheStore.getAsync(track.id, songKey);
  if (existing?.hit === 'positive') {
    writeResolvedLyricsCache(cacheKey, existing.entry.data, existing.entry.source);
    return true;
  }
  if (existing?.hit === 'negative') return false;

  try {
    const spotifyId = track.spotifyUri?.startsWith('spotify:track:')
      ? track.spotifyUri.split(':')[2] || ''
      : undefined;
    const raceResult = await raceLyricsProviders(
      {
        title: metadata.title,
        artist: metadata.artist,
        album: metadata.album,
        duration: metadata.durationTrusted ? metadata.duration : undefined,
        durationTrusted: metadata.durationTrusted,
        spotifyId,
        preferredProvider: 'auto',
        includeBackend: true,
      },
      { signal }
    );
    if (signal?.aborted) return false;
    if (raceResult.found && raceResult.winner) {
      writeResolvedLyricsCache(cacheKey, raceResult.winner.data, raceResult.winner.source);
      lyricsCacheStore.set(track.id, songKey, raceResult.winner.data, raceResult.winner.source);
      return true;
    }
    if (raceResult.allNotFound) {
      lyricsCacheStore.setNegative(track.id, songKey);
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

export type LyricsProviderPreference = 'auto' | ComparableLyricsProvider;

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
  /** Selecciona explícitamente un proveedor de letras y recarga. */
  selectProvider: (provider: LyricsProviderPreference) => void;
  /** Vuelve al modo Automático limpiando caché negativa y preferencia guardada. */
  resetToAutoProvider: () => void;
  /** Consulta en paralelo todas las fuentes disponibles para comparar y elegir. */
  probeSources: () => Promise<LyricsSourceCandidate[]>;
  /** Aplica y recuerda una fuente elegida por el usuario para esta canción. */
  selectLyricsCandidate: (candidate: LyricsSourceCandidate) => void;
  loadLrcFile: (file: File) => void;
  setLyricsData: (data: EnhancedLyricsData) => void;
  /** Vuelve a consultar ignorando la caché (y el estado negativo). */
  retry: () => void;
}

/**
 * Guard estricto contra condiciones de carrera: solo permite guardar letras
 * si la petición no fue cancelada y el ID coincide exactamente con la pista activa.
 */
export function canCommitLyricsForTrack(
  fetchedTrackId: string | undefined | null,
  currentTrackId: string | undefined | null,
  aborted: boolean
): boolean {
  if (aborted) return false;
  if (!fetchedTrackId || !currentTrackId) return false;
  return fetchedTrackId === currentTrackId;
}

/**
 * Precarga silenciosamente en segundo plano la letra de la siguiente pista de la cola (`queue[currentIndex + 1]`).
 * Al pasar a la siguiente canción, `lyricsCacheStore.getSync` devuelve la letra en 0 ms.
 */
export async function prefetchNextTrackLyrics(
  queue: ReadonlyArray<Track>,
  currentIndex: number,
  currentTrackId?: string | null,
  fetchImpl?: typeof fetch
): Promise<boolean> {
  if (!Array.isArray(queue) || queue.length === 0) return false;
  let idx = currentIndex;
  if (currentTrackId) {
    const found = queue.findIndex((t) => t.id === currentTrackId);
    if (found >= 0) idx = found;
  }
  const nextTrack = queue[idx + 1];
  if (!nextTrack || !nextTrack.title) return false;
  if (
    nextTrack.sourceType === 'radio' ||
    nextTrack.sourceType === 'demo' ||
    nextTrack.sourceType === 'mic' ||
    nextTrack.sourceType === 'system'
  ) {
    return false;
  }

  const nextMeta = normalizeMusicMetadata({
    title: nextTrack.title,
    artist: nextTrack.artist,
    album: nextTrack.album,
    duration: nextTrack.duration,
    uploader: nextTrack.uploader,
  });
  if (!nextMeta.title) return false;
  const songKey = buildNormalizedSongKey(nextMeta.artist || nextTrack.artist, nextMeta.title || nextTrack.title);

  const existing = await lyricsCacheStore.getAsync(nextTrack.id, songKey);
  if (existing) return false;

  const spotifyId = nextTrack.spotifyUri?.startsWith('spotify:track:')
    ? nextTrack.spotifyUri.split(':')[2] || ''
    : undefined;
  const videoId =
    nextTrack.youtubeId ||
    (nextTrack.id?.startsWith('yt_') ? nextTrack.id.replace(/^yt_/, '') : undefined);

  const result = await raceLyricsProviders(
    {
      title: nextMeta.title,
      artist: nextMeta.artist,
      album: nextMeta.album,
      duration: nextMeta.durationTrusted ? nextMeta.duration : undefined,
      durationTrusted: nextMeta.durationTrusted,
      spotifyId,
      videoId,
      preferredProvider: 'auto',
      includeBackend: !fetchImpl,
    },
    { fetchImpl }
  );
  if (result.found && result.winner) {
    lyricsCacheStore.set(nextTrack.id, songKey, result.winner.data, result.winner.source);
    return true;
  }
  if (result.allNotFound) {
    lyricsCacheStore.setNegative(nextTrack.id, songKey);
  }
  return false;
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

  // Limpieza inmediata y cancelación en vuelo al cambiar currentTrack.id (cero fugas de letras previas)
  useEffect(() => {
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
  }, [currentTrack?.id]);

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

    // 2. Caché de 2 niveles (Nivel 1 RAM 0ms + Nivel 2 IndexedDB cross-platform por cleanArtist::cleanTitle)
    const resolvedCacheKey = `${metadata.cacheKey}::${preferredProvider}`;
    const songKey = buildNormalizedSongKey(metadata.artist || currentTrack.artist, metadata.title || currentTrack.title);
    let instantLineSyncedShown = false;
    if (reloadToken === 0 && preferredProvider === 'auto') {
      const syncHit = lyricsCacheStore.getSync(currentTrack.id, songKey);
      if (syncHit?.hit === 'positive') {
        setLyricsData(syncHit.entry.data);
        setStatus('loaded');
        setStatusMessage(null);
        setLyricsSource(syncHit.entry.source);
        // Si ya es por sílaba/palabra, 0ms y cero red. Si solo es por línea, mostrar ya
        // e intentar upgrade silencioso a sílaba una vez en segundo plano.
        if (syncHit.entry.data.isWordSynced || SYLLABLE_UPGRADE_TRIED.has(songKey)) {
          return;
        }
        SYLLABLE_UPGRADE_TRIED.add(songKey);
        instantLineSyncedShown = true;
      }
      if (syncHit?.hit === 'negative') {
        setLyricsData(EMPTY_LYRICS);
        setStatus('not_found');
        setStatusMessage('Sin letra disponible para esta canción.');
        setLyricsSource(null);
        return;
      }
    }
    if (reloadToken === 0 && !instantLineSyncedShown) {
      const resolvedHit = RESOLVED_LYRICS_CACHE.get(resolvedCacheKey);
      if (resolvedHit && resolvedHit.data.lines.length > 0) {
        setLyricsData(resolvedHit.data);
        setStatus('loaded');
        setStatusMessage(null);
        setLyricsSource(resolvedHit.source);
        lyricsCacheStore.set(currentTrack.id, songKey, resolvedHit.data, resolvedHit.source);
        if (
          preferredProvider !== 'auto' ||
          resolvedHit.data.isWordSynced ||
          SYLLABLE_UPGRADE_TRIED.has(songKey)
        ) {
          return;
        }
        SYLLABLE_UPGRADE_TRIED.add(songKey);
        instantLineSyncedShown = true;
      }
      if (!instantLineSyncedShown && preferredProvider === 'auto') {
        const cached = lyricsPipeline.cached(metadata);
        if (cached && cached.lines.length > 0) {
          setLyricsData(cached);
          setStatus('loaded');
          setStatusMessage(null);
          setLyricsSource('LRCLIB');
          if (cached.isWordSynced && cached.synced) {
            writeResolvedLyricsCache(resolvedCacheKey, cached, 'LRCLIB');
            lyricsCacheStore.set(currentTrack.id, songKey, cached, 'LRCLIB');
            return;
          }
          instantLineSyncedShown = true;
        }
      }
    }

    const controller = new AbortController();
    activeAbortRef.current = controller;
    const expectedTrackId = currentTrack.id;
    const requestId = ++requestIdRef.current;
    const isStale = () => {
      if (requestId !== requestIdRef.current) return true;
      const latestTrack = usePlayerStore.getState().currentTrack;
      if (!canCommitLyricsForTrack(expectedTrackId, latestTrack?.id, controller.signal.aborted)) {
        return true;
      }
      return false;
    };

    const hadInstantPreview =
      instantLineSyncedShown ||
      (reloadToken === 0 &&
        preferredProvider === 'auto' &&
        Boolean(lyricsPipeline.cached(metadata)?.lines?.length));
    if (!hadInstantPreview) {
      setLyricsData(EMPTY_LYRICS);
      setActiveLineIndex(-1);
      setLyricsSource(null);
      setStatus('loading');
      setStatusMessage(null);
    }

    // Disparo inmediato (0 ms): revisar Nivel 2 IndexedDB y si no existe lanzar carrera paralela
    void (async () => {
      if (reloadToken === 0 && preferredProvider === 'auto' && !instantLineSyncedShown) {
        const idbHit = await lyricsCacheStore.getAsync(expectedTrackId, songKey);
        if (isStale()) return;
        if (idbHit?.hit === 'positive') {
          writeResolvedLyricsCache(resolvedCacheKey, idbHit.entry.data, idbHit.entry.source);
          setLyricsData(idbHit.entry.data);
          setStatus('loaded');
          setStatusMessage(null);
          setLyricsSource(idbHit.entry.source);
          if (idbHit.entry.data.isWordSynced || SYLLABLE_UPGRADE_TRIED.has(songKey)) {
            return;
          }
          SYLLABLE_UPGRADE_TRIED.add(songKey);
          instantLineSyncedShown = true;
        }
        if (idbHit?.hit === 'negative') {
          setLyricsData(EMPTY_LYRICS);
          setStatus('not_found');
          setStatusMessage('Sin letra disponible para esta canción.');
          setLyricsSource(null);
          return;
        }
      }

      const spotifyId = currentTrack?.spotifyUri?.startsWith('spotify:track:')
        ? currentTrack.spotifyUri.split(':')[2] || ''
        : undefined;

      let committedAny = instantLineSyncedShown;
      const raceResult = await raceLyricsProviders(
        {
          title: metadata.title,
          artist: metadata.artist,
          album: metadata.album,
          duration: metadata.durationTrusted ? metadata.duration : undefined,
          durationTrusted: metadata.durationTrusted,
          spotifyId,
          videoId: youtubeVideoId,
          preferredProvider,
          includeBackend: true,
          forceRefresh: reloadToken > 0,
        },
        {
          signal: controller.signal,
          onResult: (cand) => {
            if (isStale()) return;
            // En upgrade silencioso desde caché line-synced, solo reemplazar si llega sílaba/palabra
            if (instantLineSyncedShown && !cand.data.isWordSynced) return;
            committedAny = true;
            writeResolvedLyricsCache(resolvedCacheKey, cand.data, cand.source);
            lyricsCacheStore.set(expectedTrackId, songKey, cand.data, cand.source);
            setLyricsData(cand.data);
            setStatus('loaded');
            setStatusMessage(null);
            setLyricsSource(cand.source);
          },
        }
      );

      if (isStale()) return;
      if (instantLineSyncedShown) {
        if (raceResult.found && raceResult.winner?.data.isWordSynced) {
          writeResolvedLyricsCache(resolvedCacheKey, raceResult.winner.data, raceResult.winner.source);
          lyricsCacheStore.set(expectedTrackId, songKey, raceResult.winner.data, raceResult.winner.source);
          setLyricsData(raceResult.winner.data);
          setStatus('loaded');
          setStatusMessage(null);
          setLyricsSource(raceResult.winner.source);
        }
        return;
      }
      if (raceResult.found && raceResult.winner) {
        if (!committedAny) {
          writeResolvedLyricsCache(resolvedCacheKey, raceResult.winner.data, raceResult.winner.source);
          lyricsCacheStore.set(expectedTrackId, songKey, raceResult.winner.data, raceResult.winner.source);
          setLyricsData(raceResult.winner.data);
          setStatus('loaded');
          setStatusMessage(null);
          setLyricsSource(raceResult.winner.source);
        }
        return;
      }

      // Respaldo local (ID3/FLAC/M4A)
      if (currentTrack.file) {
        const embeddedRaw = await extractEmbeddedLyricsFromFile(currentTrack.file);
        if (isStale()) return;
        if (embeddedRaw) {
          const hasTimestamps = /\[\d{1,2}:\d{2}/.test(embeddedRaw);
          const parsedEmbedded = hasTimestamps
            ? parseEnhancedLRC(embeddedRaw)
            : plainTextToLines(embeddedRaw);
          if (parsedEmbedded.lines.length > 0) {
            writeResolvedLyricsCache(resolvedCacheKey, parsedEmbedded, 'Local');
            lyricsCacheStore.set(expectedTrackId, songKey, parsedEmbedded, 'Local');
            setLyricsData(parsedEmbedded);
            setStatus('loaded');
            setStatusMessage(null);
            setLyricsSource('Local');
            return;
          }
        }
      }

      // Respaldo subtítulos sincronizados de YouTube
      if (youtubeVideoId) {
        const ytCaptions = await fetchYouTubeCaptions(youtubeVideoId, {
          signal: controller.signal,
          force: reloadToken > 0,
        });
        if (isStale()) return;
        if (ytCaptions && ytCaptions.lines.length > 0) {
          writeResolvedLyricsCache(resolvedCacheKey, ytCaptions, 'YouTube');
          lyricsCacheStore.set(expectedTrackId, songKey, ytCaptions, 'YouTube');
          setLyricsData(ytCaptions);
          setStatus('loaded');
          setStatusMessage(null);
          setLyricsSource('YouTube');
          return;
        }
      }

      if (raceResult.allNotFound) {
        if (preferredProvider === 'auto') {
          lyricsCacheStore.setNegative(expectedTrackId, songKey);
        }
        setStatus('not_found');
        setStatusMessage('Sin letra disponible para esta canción.');
      } else {
        setStatus('temporarily_unavailable');
        setStatusMessage('El servicio de letras no responde ahora mismo.');
      }
      setLyricsData(EMPTY_LYRICS);
      setLyricsSource(null);
    })();

    return () => {
      controller.abort();
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
    };
  }, [lookupKey, reloadToken, customSyncVersion, preferredProvider]); // eslint-disable-line react-hooks/exhaustive-deps -- `lookupKey` resume track+metadatos

  // Prefetch automático de la siguiente canción en la cola (`queue[currentIndex + 1]`)
  useEffect(() => {
    if (status !== 'loaded' || !currentTrack?.id) return;
    const timer = window.setTimeout(() => {
      const st = usePlayerStore.getState();
      void prefetchNextTrackLyrics(st.queue, st.queueIndex, st.currentTrack?.id);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [status, currentTrack?.id]);

  const cycleLyricsProvider = useCallback(() => {
    const order: LyricsProviderPreference[] = [
      'auto',
      ...ORDERED_LYRICS_PROVIDERS.map((p) => p.id),
    ];
    setPreferredProvider((prev) => {
      const next = order[(order.indexOf(prev) + 1) % order.length];
      if (metadata?.cacheKey) saveLyricsProviderForTrack(metadata.cacheKey, next);
      return next;
    });
    setReloadToken((token) => token + 1);
  }, [metadata?.cacheKey]);

  const selectProvider = useCallback(
    (provider: LyricsProviderPreference) => {
      const songKey = metadata
        ? buildNormalizedSongKey(metadata.artist || currentTrack?.artist, metadata.title || currentTrack?.title)
        : '';
      lyricsCacheStore.clearNegative(currentTrack?.id, songKey);
      setPreferredProvider(provider);
      if (metadata?.cacheKey) saveLyricsProviderForTrack(metadata.cacheKey, provider);
      setReloadToken((token) => token + 1);
    },
    [metadata, currentTrack?.id, currentTrack?.artist, currentTrack?.title]
  );

  const resetToAutoProvider = useCallback(() => {
    const songKey = metadata
      ? buildNormalizedSongKey(metadata.artist || currentTrack?.artist, metadata.title || currentTrack?.title)
      : '';
    lyricsCacheStore.clearNegative(currentTrack?.id, songKey);
    if (metadata?.cacheKey) saveLyricsProviderForTrack(metadata.cacheKey, 'auto');
    setPreferredProvider('auto');
    setReloadToken((token) => token + 1);
  }, [metadata, currentTrack?.id, currentTrack?.artist, currentTrack?.title]);

  // Recuperar preferencia de proveedor recordada por canción (estilo Square LyricsLibrary)
  useEffect(() => {
    if (!metadata?.cacheKey) return;
    const remembered = getSavedLyricsProviderForTrack(metadata.cacheKey);
    const matched = ORDERED_LYRICS_PROVIDERS.find((p) => p.id === remembered);
    if (matched) {
      setPreferredProvider(matched.id);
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
      const songKey = metadata
        ? buildNormalizedSongKey(metadata.artist || currentTrack?.artist, metadata.title || currentTrack?.title)
        : '';
      lyricsCacheStore.clearNegative(currentTrack?.id, songKey);
      lyricsCacheStore.set(currentTrack?.id, songKey, candidate.data, candidate.label);
      if (metadata?.cacheKey) {
        writeResolvedLyricsCache(`${metadata.cacheKey}::${candidate.provider}`, candidate.data, candidate.label);
        writeResolvedLyricsCache(`${metadata.cacheKey}::auto`, candidate.data, candidate.label);
        saveLyricsProviderForTrack(metadata.cacheKey, candidate.provider);
      }
      setPreferredProvider(candidate.provider);
      setLyricsData(candidate.data);
      setLyricsSource(candidate.label);
      setStatus('loaded');
      setStatusMessage(null);
    },
    [metadata, currentTrack?.id, currentTrack?.artist, currentTrack?.title]
  );

  const retry = useCallback(() => {
    const songKey = metadata
      ? buildNormalizedSongKey(metadata.artist || currentTrack?.artist, metadata.title || currentTrack?.title)
      : '';
    lyricsCacheStore.clearNegative(currentTrack?.id, songKey);
    // `reloadToken > 0` fuerza la consulta en el efecto (ignora caché positiva y negativa).
    setReloadToken((token) => token + 1);
  }, [metadata, currentTrack?.id, currentTrack?.artist, currentTrack?.title]);

  // Línea activa: sólo se recalcula unas pocas veces por segundo y sólo si hay letra.
  useEffect(() => {
    const lines = lyricsData.lines;
    if (!lines || lines.length === 0) {
      setActiveLineIndex(-1);
      return;
    }
    let last = -2;
    let rafId = 0;
    const tick = () => {
      if (typeof document === 'undefined' || !document.hidden) {
        const idx = findActiveLine(lines, getLyricTime(), last >= 0 ? last : undefined);
        if (idx !== last) {
          last = idx;
          setActiveLineIndex(idx);
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    const resyncNow = () => {
      last = -2;
      const idx = findActiveLine(lines, getLyricTime());
      last = idx;
      setActiveLineIndex(idx);
    };
    const unsubResync = audioEngine.onClockResync(resyncNow);
    if (typeof window !== 'undefined') {
      window.addEventListener('aura:playback-seek', resyncNow);
      window.addEventListener('aura:youtube-seek', resyncNow);
      window.addEventListener('aura:lyrics-offset-changed', resyncNow);
    }
    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      unsubResync();
      if (typeof window !== 'undefined') {
        window.removeEventListener('aura:playback-seek', resyncNow);
        window.removeEventListener('aura:youtube-seek', resyncNow);
        window.removeEventListener('aura:lyrics-offset-changed', resyncNow);
      }
    };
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
    selectProvider,
    resetToAutoProvider,
    probeSources,
    selectLyricsCandidate,
    loadLrcFile,
    setLyricsData,
    retry,
  };
};

export default useLyrics;
