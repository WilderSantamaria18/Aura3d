import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bluetooth,
  Check,
  Columns2,
  Copy,
  Disc3,
  LayoutPanelLeft,
  Mic,
  MicOff,
  PenLine,
  Play,
  RefreshCw,
  Rows2,
  Type,
  Upload,
  Video,
  Volume2,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useLyrics } from '../../hooks/useLyrics';
import { useLyricSync } from '../../hooks/useLyricSync';
import { useLiquidLyricsEngine, type LiquidWordToken } from '../../hooks/useLiquidLyricsEngine';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import {
  MAX_EXTRAPOLATION_MS,
  positionClock,
  SPOTIFY_CONNECT_EXTRAPOLATION_MS,
  SPOTIFY_SDK_EXTRAPOLATION_MS,
} from '../../services/playbackClock';
import { usePlaybackClockStore } from '../../stores/playbackClockStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { romanizeLine, type RomanizeResult } from '../../services/romanizationService';
import { translateLyricLines } from '../../services/lyricsTranslationService';
import { lyricsOutputDelayService } from '../../services/lyricsOutputDelayService';
import { CoverFlowKawarpBackdrop } from '../Player/CoverFlowKawarpBackdrop';
import { HolographicAlbumSleeve } from '../Player/HolographicAlbumSleeve';
import { GlobalYouTubePlayer } from '../Player/GlobalYouTubePlayer';
import { useYouTubePillarbox } from '../../services/videoPillarboxService';
import { useVideoButtonReveal } from '../../services/videoButtonReveal';
import { glassAppearanceService } from '../../services/glassAppearanceService';
import { useResolvedArtwork } from '../../services/artworkResolverCache';
import { PlaceholderLines } from '../Lyrics/PlaceholderLines';
import { LyricsSyncEditorModal } from '../Lyrics/LyricsSyncEditorModal';
import { IOS_EASE } from '../../motion/iosSprings';
import type { EnhancedLyricLine } from '../../types/lyrics';

type StageFontId = 'editorial' | 'serif' | 'mono';
type VideoLayoutId = 'split' | 'stacked' | 'cinema';

const EMPTY_ENHANCED_LINES: EnhancedLyricLine[] = [];

const STAGE_FONTS: { id: StageFontId; label: string; className: string }[] = [
  { id: 'editorial', label: 'Editorial', className: 'll-font-editorial' },
  { id: 'serif', label: 'Poema', className: 'll-font-serif' },
  { id: 'mono', label: 'Mono', className: 'll-font-mono' },
];

const VIDEO_LAYOUTS: {
  id: VideoLayoutId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'split', label: 'Lado a lado', icon: Columns2 },
  { id: 'stacked', label: 'Arriba', icon: Rows2 },
];

const formatTimestamp = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
};

const scrollTweens = new WeakMap<HTMLElement, number>();
function cancelSmoothScroll(el: HTMLElement | null): void {
  if (!el) return;
  const prev = scrollTweens.get(el);
  if (prev) {
    cancelAnimationFrame(prev);
    scrollTweens.delete(el);
  }
}
function smoothScrollTo(el: HTMLElement, top: number, ms = 720): void {
  cancelSmoothScroll(el);
  const from = el.scrollTop;
  const dist = top - from;
  if (Math.abs(dist) < 1) return;
  const t0 = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / ms);
    const eased = p >= 1 ? 1 : 1 - Math.pow(2, -10 * p);
    el.scrollTop = from + dist * eased;
    if (p < 1) scrollTweens.set(el, requestAnimationFrame(step));
    else scrollTweens.delete(el);
  };
  scrollTweens.set(el, requestAnimationFrame(step));
}

function centeredScrollTop(container: HTMLElement, target: HTMLElement): number {
  const cr = container.getBoundingClientRect();
  const tr = target.getBoundingClientRect();
  return tr.top - cr.top + container.scrollTop - container.clientHeight / 2 + tr.height / 2;
}

/**
 * LiquidLyricsStageVisualizer — Visualizador Global de Letras Sincronizadas + Video 16:9 en sitio.
 *
 * Características:
 *  - Controles editoriales minimalistas ocultables para dejar solo video/portada + letras.
 *  - Un único toggle Portada ↔ Video con 3 disposiciones (Lado, Arriba, Grande).
 *  - Si el video está activo y la pista no tiene letras disponibles, el video se agranda
 *    automáticamente al centro en formato cinematográfico 16:9.
 */
export const LiquidLyricsStageVisualizer: React.FC<{ isActive?: boolean }> = ({ isActive = true }) => {
  const {
    currentTrack,
    isPlaying,
    isSpotifyConnected,
    vocalMode,
    toggleVocalMode,
    romanizationMode,
    setRomanizationMode,
    lyricsOffset,
    adjustLyricsOffset,
    setLyricsOffset,
    lyricsAutoScroll,
    isSidebarOpen,
    isVisualizerSettingsOpen,
    isMiniPlayerOpen,
    isZenMode,
    blobSettings,
    updateBlobSettings,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      isSpotifyConnected: s.isSpotifyConnected,
      vocalMode: s.vocalMode,
      toggleVocalMode: s.toggleVocalMode,
      romanizationMode: s.romanizationMode,
      setRomanizationMode: s.setRomanizationMode,
      lyricsOffset: s.lyricsOffset,
      adjustLyricsOffset: s.adjustLyricsOffset,
      setLyricsOffset: s.setLyricsOffset,
      lyricsAutoScroll: s.lyricsAutoScroll,
      isSidebarOpen: s.isSidebarOpen,
      isVisualizerSettingsOpen: s.isVisualizerSettingsOpen,
      isMiniPlayerOpen: s.isMiniPlayerOpen,
      isZenMode: s.isZenMode,
      blobSettings: s.blobSettings,
      updateBlobSettings: s.updateBlobSettings,
    }))
  );

  const {
    lyricsData,
    setLyricsData,
    loadLrcFile,
    isLoading,
    status: lyricsStatus,
    statusMessage: lyricsStatusMessage,
    hasCustomLyrics,
    customCredit,
    retry: retryLyrics,
  } = useLyrics();

  const { seek: engineSeek } = useAudioPlayerActions();
  const { seek: spotifySeek } = useSpotifyActions();
  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });
  const palette = useChameleonPalette();

  const scrollerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isSeekingRef = useRef(false);
  const isLayoutSettlingRef = useRef(false);
  const layoutSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [layoutSettleTick, setLayoutSettleTick] = useState(0);

  const [hoveredLineIndex, setHoveredLineIndex] = useState<number | null>(null);
  const [isUserScrolling, setIsUserScrolling] = useState(false);
  const [copiedLineIndex, setCopiedLineIndex] = useState<number | null>(null);
  const [showInlineVideo, setShowInlineVideo] = useState(false);
  const [videoLayout, setVideoLayout] = useState<VideoLayoutId>('split');
  const [activeControlMenu, setActiveControlMenu] = useState<'style' | 'sync' | null>(null);
  const [outputDeviceLabel, setOutputDeviceLabel] = useState<string>(() =>
    lyricsOutputDelayService.getActiveDeviceLabel()
  );

  useEffect(() => {
    const unsub = lyricsOutputDelayService.subscribe(() => {
      setOutputDeviceLabel(lyricsOutputDelayService.getActiveDeviceLabel());
    });
    const unsubDev = lyricsOutputDelayService.installDeviceChangeSync((offsetSec, label) => {
      setOutputDeviceLabel(label);
      if (offsetSec !== 0) {
        setLyricsOffset(offsetSec);
      }
    });
    return () => {
      unsub();
      unsubDev();
    };
  }, [setLyricsOffset]);
  const [isSyncEditorOpen, setIsSyncEditorOpen] = useState(false);

  const stageFont: StageFontId =
    blobSettings.lyricsStageFont === 'serif' || blobSettings.lyricsStageFont === 'mono'
      ? blobSettings.lyricsStageFont
      : 'editorial';
  const stageAlign = blobSettings.lyricsStageAlign === 'center' ? 'center' : 'left';
  const stageScale =
    typeof blobSettings.lyricsStageScale === 'number'
      ? Math.max(0.8, Math.min(1.35, blobSettings.lyricsStageScale))
      : 1.0;
  const stageBlur =
    typeof blobSettings.lyricsStageBlur === 'number'
      ? Math.max(0, Math.min(1.5, blobSettings.lyricsStageBlur))
      : 1.0;
  const showSleeve = blobSettings.lyricsStageShowSleeve !== false;
  const backdropMode: 'kawarp' | 'ambient' =
    blobSettings.lyricsBackdropMode === 'ambient' ? 'ambient' : 'kawarp';
  const stageTheme = blobSettings.lyricsStageTheme || 'apple_sing';
  const hasCustomAtmosphere = Boolean(
    blobSettings.backgroundAtmosphere && blobSettings.backgroundAtmosphere !== 'none'
  );

  const fontClass = STAGE_FONTS.find((f) => f.id === stageFont)?.className || 'll-font-editorial';

  const lyrics = lyricsData.lines;
  const isSyncedLyrics = Boolean(lyricsData.synced && lyrics.length > 0);
  const enhancedLines = lyrics as unknown as EnhancedLyricLine[];
  const syncedEnhancedLines = isSyncedLyrics ? enhancedLines : EMPTY_ENHANCED_LINES;
  const syncRoots = useMemo(() => [scrollerRef], []);
  const { activeLineIndex } = useLyricSync(syncedEnhancedLines, syncRoots);
  const liquidModel = useLiquidLyricsEngine(
    syncedEnhancedLines,
    activeLineIndex,
    isActive && isPlaying && isSyncedLyrics && !isCoverFlowOpen,
    syncRoots,
    'fullscreen'
  );
  const activeIndex = isSyncedLyrics && activeLineIndex >= 0 ? activeLineIndex : 0;

  const title = currentTrack?.title || 'Sin pista en reproducción';
  const artist = currentTrack?.artist || '';
  const resolvedArtwork = useResolvedArtwork(currentTrack);
  const coverUrl = resolvedArtwork.url;
  const activeColor = palette.primary || '#e2e8f0';
  const secondaryColor = palette.secondary || '#334155';
  const isVideoTrack = Boolean(
    currentTrack &&
      (currentTrack.sourceType === 'youtube' ||
        Boolean(currentTrack.youtubeId) ||
        currentTrack.id?.startsWith('yt_'))
  );
  const videoBtnReady = useVideoButtonReveal(currentTrack?.id, isVideoTrack);
  const isInlineVideoActive = isActive && showInlineVideo && isVideoTrack;
  const youtubeVideoId =
    currentTrack?.youtubeId ||
    (currentTrack?.id?.startsWith('yt_') ? currentTrack.id.replace(/^yt_/, '') : undefined);
  const pillarbox = useYouTubePillarbox(isInlineVideoActive && !isCoverFlowOpen ? youtubeVideoId : null);
  const [uncropOverrideId, setUncropOverrideId] = useState<string | null>(null);
  const isCroppedSquare = Boolean(
    pillarbox.isPillarboxed && youtubeVideoId && uncropOverrideId !== youtubeVideoId
  );

  useEffect(() => {
    if (!isInlineVideoActive) return;
    const t = window.setTimeout(() => {
      window.dispatchEvent(new Event('aura:sync-yt-slot'));
    }, 60);
    return () => window.clearTimeout(t);
  }, [isInlineVideoActive, isCroppedSquare, pillarbox.cropScaleX]);

  const noLyricsAvailable = !isLoading && lyrics.length === 0;
  // Si el video está activo y no hay letra disponible, el video se agranda automáticamente al centro
  const effectiveVideoLayout: VideoLayoutId =
    isInlineVideoActive && noLyricsAvailable ? 'cinema' : videoLayout;
  const isCinemaVideo = isInlineVideoActive && effectiveVideoLayout === 'cinema';
  const isStackedVideo = isInlineVideoActive && effectiveVideoLayout === 'stacked';
  const isCentered = stageAlign === 'center' || !showSleeve || isStackedVideo;

  // Cerrar submenú activo al hacer clic fuera de cualquier barra de controles o al presionar Escape
  const collapseControls = useCallback(() => {
    setActiveControlMenu(null);
  }, []);

  useEffect(() => {
    if (!activeControlMenu) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target || !target.closest('[data-lyrics-controls="true"]')) {
        setActiveControlMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveControlMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeControlMenu]);

  const handleToggleInlineVideo = useCallback((next?: boolean) => {
    setShowInlineVideo((prev) => (typeof next === 'boolean' ? next : !prev));
    setActiveControlMenu(null);
  }, []);

  // Resincronizar el portal de YouTube en varios puntos de la transición al cambiar layout o cerrar el editor
  useEffect(() => {
    if (!isInlineVideoActive) return;
    const syncNow = () => window.dispatchEvent(new Event('aura:sync-yt-slot'));
    const t1 = window.setTimeout(syncNow, 60);
    const t2 = window.setTimeout(syncNow, 240);
    const t3 = window.setTimeout(syncNow, 480);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [isInlineVideoActive, effectiveVideoLayout, showSleeve, isSyncEditorOpen, lyrics.length]);

  // Romanización / Furigana bajo demanda + Traducción 1 clic (doble línea tipo Square/Apple Music)
  const [romanizedMap, setRomanizedMap] = useState<Record<number, RomanizeResult>>({});
  const romanizedRequestedRef = useRef<Set<string>>(new Set());
  const [showTranslation, setShowTranslation] = useState<boolean>(() => {
    try {
      return localStorage.getItem('aura3d_lyrics_show_translation') === '1';
    } catch {
      return false;
    }
  });
  const [translatedLines, setTranslatedLines] = useState<string[]>([]);
  const [isTranslating, setIsTranslating] = useState(false);

  const toggleTranslation = useCallback(() => {
    setShowTranslation((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('aura3d_lyrics_show_translation', next ? '1' : '0');
      } catch {
        /* ignorar */
      }
      return next;
    });
  }, []);

  // Al cambiar de pista, reiniciar scroll, estados efímeros y caché de romanización para
  // evitar que el escenario quede desplazado o muestre restos de la canción anterior.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller) {
      cancelSmoothScroll(scroller);
      scroller.scrollTop = 0;
    }
    if (userScrollTimerRef.current) {
      clearTimeout(userScrollTimerRef.current);
      userScrollTimerRef.current = null;
    }
    isSeekingRef.current = false;
    setIsUserScrolling(false);
    setHoveredLineIndex(null);
    setCopiedLineIndex(null);
    setUncropOverrideId(null);
    romanizedRequestedRef.current.clear();
    setRomanizedMap({});
    setTranslatedLines([]);
  }, [currentTrack?.id]);

  useEffect(() => {
    if (!showTranslation || !lyrics.length) {
      setTranslatedLines([]);
      setIsTranslating(false);
      return;
    }
    const ctrl = new AbortController();
    const targetLang =
      (typeof navigator !== 'undefined' ? navigator.language?.slice(0, 2) : 'es') || 'es';
    setIsTranslating(true);
    void translateLyricLines(
      lyrics.map((l) => l.text || ''),
      targetLang,
      ctrl.signal
    )
      .then((out) => {
        if (!ctrl.signal.aborted) setTranslatedLines(out);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setTranslatedLines([]);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setIsTranslating(false);
      });
    return () => {
      ctrl.abort();
    };
  }, [showTranslation, lyrics]);

  useEffect(() => {
    if (romanizationMode === 'off' || !lyrics.length) return;
    let cancelled = false;
    const start = Math.max(0, activeIndex - 4);
    const end = Math.min(lyrics.length, activeIndex + 8);

    for (let i = start; i < end; i++) {
      const line = lyrics[i];
      const cacheKey = `${romanizationMode}:${i}:${line?.text ?? ''}`;
      if (!line?.text || romanizedRequestedRef.current.has(cacheKey)) continue;
      romanizedRequestedRef.current.add(cacheKey);

      romanizeLine(line.text, romanizationMode, 'auto').then((res) => {
        if (!cancelled && res) {
          setRomanizedMap((prev) => ({ ...prev, [i]: res }));
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [activeIndex, romanizationMode, lyrics]);

  // Estabilización de layout asentado (inspirado en Liner `useSettledLyricsLayout.ts`):
  // evita recalcular scrollTop en cada fotograma mientras el contenedor cambia de tamaño
  // (abrir sidebar, redimensionar ventana o alternar entre Liquid Glass y Liner Minimal).
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof ResizeObserver === 'undefined') return;
    let lastW = scroller.clientWidth;
    let lastH = scroller.clientHeight;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;
      isLayoutSettlingRef.current = true;
      cancelSmoothScroll(scroller);
      if (layoutSettleTimerRef.current) clearTimeout(layoutSettleTimerRef.current);
      layoutSettleTimerRef.current = setTimeout(() => {
        layoutSettleTimerRef.current = null;
        isLayoutSettlingRef.current = false;
        setLayoutSettleTick((t) => t + 1);
      }, 180);
    });
    ro.observe(scroller);
    return () => {
      ro.disconnect();
      if (layoutSettleTimerRef.current) {
        clearTimeout(layoutSettleTimerRef.current);
        layoutSettleTimerRef.current = null;
      }
      isLayoutSettlingRef.current = false;
    };
  }, []);

  // Auto-scroll suave exponencial hacia el verso activo (solo cuando las letras están sincronizadas)
  useEffect(() => {
    if (
      !isActive ||
      !isSyncedLyrics ||
      !lyricsAutoScroll ||
      isSeekingRef.current ||
      isUserScrolling ||
      isCinemaVideo ||
      isLayoutSettlingRef.current
    ) {
      return;
    }
    const scroller = scrollerRef.current;
    if (!scroller || lyrics.length === 0) return;
    const targetEl = scroller.querySelector<HTMLElement>(`[data-stage-line="${activeIndex}"]`);
    if (targetEl) {
      smoothScrollTo(scroller, centeredScrollTop(scroller, targetEl), 360);
    }
  }, [
    isActive,
    isSyncedLyrics,
    activeIndex,
    lyricsAutoScroll,
    isUserScrolling,
    lyrics.length,
    isCinemaVideo,
    isStackedVideo,
    layoutSettleTick,
  ]);

  useEffect(() => {
    return () => {
      if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
    };
  }, []);

  const handleManualScroll = useCallback(() => {
    setIsUserScrolling(true);
    if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
    userScrollTimerRef.current = setTimeout(() => {
      setIsUserScrolling(false);
    }, 4500);
  }, []);

  const handleResumeAutoScroll = useCallback(() => {
    if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
    setIsUserScrolling(false);
    const scroller = scrollerRef.current;
    if (!scroller || lyrics.length === 0) return;
    const targetEl = scroller.querySelector<HTMLElement>(`[data-stage-line="${activeIndex}"]`);
    if (targetEl) {
      smoothScrollTo(scroller, centeredScrollTop(scroller, targetEl), 520);
    }
  }, [activeIndex, lyrics.length]);

  const handleSeek = useCallback(
    (time: number, lineIdx?: number) => {
      const targetSec = Math.max(0, time - (lyricsOffset || 0));
      if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
      setIsUserScrolling(false);
      // Actualización optimista instantánea (0 ms) del reloj y store para respuesta inmediata de letras y barra
      const stNow = usePlayerStore.getState();
      const maxEx = spotifyActive
        ? stNow.spotifyConnectMode === 'sdk'
          ? SPOTIFY_SDK_EXTRAPOLATION_MS
          : SPOTIFY_CONNECT_EXTRAPOLATION_MS
        : MAX_EXTRAPOLATION_MS;
      positionClock.syncSeconds(targetSec, stNow.isPlaying, 1, undefined, maxEx);
      stNow.setCurrentTime(targetSec);
      usePlaybackClockStore.getState().setCurrentTime(targetSec);
      if (typeof lineIdx === 'number') {
        const scroller = scrollerRef.current;
        const targetEl = scroller?.querySelector<HTMLElement>(`[data-stage-line="${lineIdx}"]`);
        if (scroller && targetEl) {
          smoothScrollTo(scroller, centeredScrollTop(scroller, targetEl), 280);
        }
      }
      isSeekingRef.current = true;
      window.setTimeout(
        () => {
          isSeekingRef.current = false;
        },
        spotifyActive ? 540 : 320
      );
      if (spotifyActive) {
        spotifySeek(Math.round(targetSec * 1000));
      } else {
        engineSeek(targetSec);
      }
    },
    [spotifyActive, spotifySeek, engineSeek, lyricsOffset]
  );

  const handleCopyLine = useCallback((e: React.MouseEvent, text: string, idx: number) => {
    e.stopPropagation();
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedLineIndex(idx);
    window.setTimeout(() => {
      setCopiedLineIndex((cur) => (cur === idx ? null : cur));
    }, 1500);
  }, []);

  const cycleRomanization = useCallback(() => {
    const next = romanizationMode === 'off' ? 'romaji' : romanizationMode === 'romaji' ? 'furigana' : 'off';
    setRomanizationMode(next);
  }, [romanizationMode, setRomanizationMode]);

  const handleScaleStep = useCallback(
    (delta: number) => {
      const next = Math.round(Math.max(0.8, Math.min(1.35, stageScale + delta)) * 20) / 20;
      updateBlobSettings({ lyricsStageScale: next });
    },
    [stageScale, updateBlobSettings]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) loadLrcFile(file);
    e.target.value = '';
  };

  const renderLiquidWords = useCallback(
    (words: LiquidWordToken[], isActive: boolean, isPast: boolean) =>
      words.map((word, wi) => {
        const stateCls = isActive ? 'll-future' : isPast ? 'll-sung' : 'll-future';
        if (word.animateLetters) {
          return (
            <span key={wi} data-ll-word={wi} className={`ll-word ll-word--long ${stateCls}`}>
              {word.letters.map((ch, li) => (
                <span key={li} data-ll-letter={li} className="ll-letter">
                  {ch}
                </span>
              ))}
            </span>
          );
        }
        return (
          <span key={wi} data-ll-word={wi} className={`ll-word ${stateCls}`}>
            {word.text}
          </span>
        );
      }),
    []
  );

  const renderLiquidInterlude = useCallback(
    (interludeKey: string, centered: boolean) => (
      <div
        key={interludeKey}
        data-ll-interlude={interludeKey}
        aria-label="Interludio instrumental"
        className={`ll-interlude ${centered ? 'll-interlude--centered' : ''}`}
      >
        {[0, 1, 2].map((di) => (
          <span key={di} data-ll-dot={di} className="ll-interlude-dot ll-interlude-dot--lg" />
        ))}
      </div>
    ),
    []
  );

  const coverKey = currentTrack?.id || `${activeColor}-${secondaryColor}`;

  /** Barra de controles Liquid Glass de respuesta inmediata (1 clic, responsive y se oculta con la UI/panel) */
  const renderControlsBar = (belowVideo = false) => {
    if (blobSettings.isUiHidden || isZenMode) return null;
    return (
      <div
        data-lyrics-controls="true"
        className={`relative z-[62] w-full flex flex-col items-center pointer-events-auto ${
          belowVideo ? 'mt-2.5 sm:mt-3.5' : ''
        }`}
      >
        <div
          className={`w-fit max-w-full px-2 py-1.5 rounded-full ios-glass-chrome border border-white/[0.16] shadow-[0_12px_32px_-12px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.18)] flex items-center justify-center gap-1.5 transition-all duration-200 ${
            activeControlMenu ? 'opacity-100' : 'opacity-85 hover:opacity-100'
          }`}
        >
          {/* 1. Estilo de letra (Fuente, Tamaño, Romanización y Layout de video) */}
          <button
            type="button"
            onClick={() => setActiveControlMenu((m) => (m === 'style' ? null : 'style'))}
            aria-expanded={activeControlMenu === 'style'}
            title="Estilo de letra"
            aria-label="Estilo de letra"
            className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer ios-press transition-all duration-200 border ${
              activeControlMenu === 'style' || romanizationMode !== 'off'
                ? 'ios-pill-active border-white/30 shadow-[0_0_14px_rgba(255,255,255,0.22)]'
                : 'ios-glass-tile border-white/[0.10] text-white/85 hover:text-white hover:border-white/25'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
          </button>

          {/* 2. Sincronía y edición (Desfase, Editor, Importar .LRC) */}
          <button
            type="button"
            onClick={() => setActiveControlMenu((m) => (m === 'sync' ? null : 'sync'))}
            aria-expanded={activeControlMenu === 'sync'}
            title="Sincronizar y editar letra"
            aria-label="Sincronizar y editar letra"
            className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer ios-press transition-all duration-200 border ${
              activeControlMenu === 'sync' || lyricsOffset !== 0 || hasCustomLyrics
                ? 'ios-pill-active border-white/30 shadow-[0_0_14px_rgba(255,255,255,0.22)]'
                : 'ios-glass-tile border-white/[0.10] text-white/85 hover:text-white hover:border-white/25'
            }`}
          >
            <PenLine className="w-3.5 h-3.5" />
          </button>

          {/* 3. Modo Karaoke / Voz (1 clic: Normal → Karaoke → A Capela) */}
          <button
            type="button"
            onClick={() => {
              setActiveControlMenu(null);
              toggleVocalMode();
            }}
            title={
              vocalMode === 'karaoke'
                ? 'Modo Karaoke activo'
                : vocalMode === 'acappella'
                  ? 'Modo A Capela activo'
                  : 'Activar Karaoke'
            }
            aria-label="Modo Karaoke"
            aria-pressed={vocalMode !== 'off'}
            className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer ios-press transition-all duration-200 border ${
              vocalMode !== 'off'
                ? 'ios-pill-active border-white/30 shadow-[0_0_14px_rgba(255,255,255,0.22)]'
                : 'ios-glass-tile border-white/[0.10] text-white/85 hover:text-white hover:border-white/25'
            }`}
          >
            {vocalMode === 'karaoke' ? (
              <Mic className="w-3.5 h-3.5" />
            ) : vocalMode === 'acappella' ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <MicOff className="w-3.5 h-3.5" />
            )}
          </button>

          {/* 4. Video ↔ Portada (en pistas YouTube, aparece tras 4 s al iniciar cada canción) */}
          {isVideoTrack && (
            <button
              type="button"
              disabled={!videoBtnReady}
              onClick={() => {
                if (!videoBtnReady) return;
                handleToggleInlineVideo();
              }}
              aria-pressed={isInlineVideoActive}
              title={isInlineVideoActive ? 'Volver a portada' : 'Ver video'}
              aria-label={isInlineVideoActive ? 'Volver a portada' : 'Ver video'}
              className={`h-8 px-2.5 rounded-full flex items-center justify-center gap-1.5 text-[11px] font-semibold ios-press transition-all duration-500 border ${
                !videoBtnReady
                  ? 'opacity-0 pointer-events-none scale-95 border-transparent'
                  : isInlineVideoActive
                    ? 'opacity-100 scale-100 ios-pill-active border-white/30 shadow-[0_0_14px_rgba(255,255,255,0.22)] cursor-pointer'
                    : 'opacity-100 scale-100 ios-glass-tile border-white/[0.12] text-white/88 hover:text-white hover:border-white/25 cursor-pointer'
              }`}
            >
              {isInlineVideoActive ? (
                <>
                  <Disc3 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Portada</span>
                </>
              ) : (
                <>
                  <Video className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Vídeo</span>
                </>
              )}
            </button>
          )}

          <span aria-hidden="true" className="w-px h-4 bg-white/[0.14] mx-0.5" />

          {/* 5. Cambio rápido a interfaz Liner Minimal */}
          <button
            type="button"
            onClick={() => {
              setActiveControlMenu(null);
              glassAppearanceService.update({ uiStyle: 'liner' });
            }}
            title="Cambiar a interfaz Liner Minimal"
            aria-label="Cambiar a interfaz Liner Minimal"
            className="h-8 px-2.5 rounded-full flex items-center justify-center gap-1.5 text-[11px] font-semibold ios-glass-tile border border-white/[0.12] text-white/85 hover:text-white hover:bg-white/[0.14] hover:border-white/25 ios-press transition-all duration-200 cursor-pointer"
          >
            <LayoutPanelLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Liner</span>
          </button>
        </div>

        {/* Mini-popover Liquid Glass para Estilo o Sincronía (responsive, sin bloquear el video) */}
        <AnimatePresence>
          {activeControlMenu && (
            <motion.div
              key={`lyrics-popover-${activeControlMenu}`}
              initial={{ opacity: 0, y: belowVideo ? -4 : 6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: belowVideo ? -4 : 4, scale: 0.97 }}
              transition={{ duration: 0.14, ease: IOS_EASE.out }}
              className={`absolute left-1/2 -translate-x-1/2 z-[75] w-[min(88vw,276px)] max-h-[42dvh] overflow-y-auto ios-glass-sheet rounded-[22px] p-3.5 space-y-3 border border-white/[0.12] shadow-2xl ${
                belowVideo ? 'top-full mt-2' : 'bottom-full mb-2.5'
              }`}
            >
              {activeControlMenu === 'style' ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="font-aesthetic text-xs text-white">Estilo de letra</span>
                    <button
                      type="button"
                      onClick={collapseControls}
                      className="text-[10.5px] font-mono text-white/50 hover:text-white cursor-pointer"
                    >
                      Ocultar
                    </button>
                  </div>

                  {/* Tipografía */}
                  <div className="grid grid-cols-3 gap-1 p-0.5 rounded-full liquify-segment-track">
                    {STAGE_FONTS.map((f) => {
                      const active = stageFont === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => updateBlobSettings({ lyricsStageFont: f.id })}
                          className={`h-7 rounded-full text-[11px] transition-colors cursor-pointer ${
                            active
                              ? 'ios-pill-active font-semibold'
                              : 'text-white/65 hover:text-white font-medium'
                          }`}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Tamaño + Romanización */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.08]">
                    <div className="flex items-center gap-1 rounded-full liquify-segment-track p-0.5">
                      <button
                        type="button"
                        onClick={() => handleScaleStep(-0.1)}
                        aria-label="Reducir tamaño de letra"
                        className="w-7 h-7 rounded-full flex items-center justify-center text-white/75 hover:text-white font-mono text-[10.5px] font-bold hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        A−
                      </button>
                      <span className="px-1.5 text-[10.5px] font-mono tabular-nums text-white/75">
                        {Math.round(stageScale * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => handleScaleStep(0.1)}
                        aria-label="Aumentar tamaño de letra"
                        className="w-7 h-7 rounded-full flex items-center justify-center text-white/75 hover:text-white font-mono text-[10.5px] font-bold hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        A+
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={toggleTranslation}
                        className={`h-8 px-2.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                          showTranslation
                            ? 'ios-pill-active font-semibold'
                            : 'ios-glass-tile text-white/75 hover:text-white'
                        }`}
                        title="Traducir letras en doble línea"
                      >
                        {isTranslating ? 'Trad...' : showTranslation ? 'ES On' : 'Traducir'}
                      </button>
                      <button
                        type="button"
                        onClick={cycleRomanization}
                        className={`h-8 px-2.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                          romanizationMode !== 'off'
                            ? 'ios-pill-active font-semibold'
                            : 'ios-glass-tile text-white/75 hover:text-white'
                        }`}
                      >
                        {romanizationMode === 'off'
                          ? 'Aa Off'
                          : romanizationMode === 'romaji'
                            ? 'Romaji'
                            : 'Furigana'}
                      </button>
                    </div>
                  </div>

                  {/* Fondo: Portada Kawarp difuminada o Color ambiental dinámico */}
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.08]">
                    <span className="text-[11px] text-white/60">Fondo</span>
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-full liquify-segment-track">
                      {(
                        [
                          ['kawarp', 'Kawarp'],
                          ['ambient', 'Ambiental'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updateBlobSettings({ lyricsBackdropMode: id })}
                          className={`h-7 px-2.5 rounded-full text-[10.5px] transition-colors cursor-pointer ${
                            backdropMode === id
                              ? 'ios-pill-active font-semibold'
                              : 'text-white/65 hover:text-white font-medium'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Disposición de video cuando está activo con letras */}
                  {isInlineVideoActive && !noLyricsAvailable && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                      <span className="text-[11px] text-white/60">Video</span>
                      <div className="flex items-center gap-1 p-0.5 rounded-full liquify-segment-track">
                        {VIDEO_LAYOUTS.map((opt) => {
                          const Icon = opt.icon;
                          const active = effectiveVideoLayout === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setVideoLayout(opt.id)}
                              className={`h-7 px-2.5 rounded-full text-[10.5px] flex items-center gap-1 transition-colors cursor-pointer ${
                                active ? 'ios-pill-active font-semibold' : 'text-white/65 hover:text-white'
                              }`}
                            >
                              <Icon className="w-3 h-3" />
                              <span>{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="font-aesthetic text-xs text-white">Sincronía y letra</span>
                    <button
                      type="button"
                      onClick={collapseControls}
                      className="text-[10.5px] font-mono text-white/50 hover:text-white cursor-pointer"
                    >
                      Ocultar
                    </button>
                  </div>

                  {/* Ajuste fino de desfase */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-white/65">Desfase</span>
                    <div className="flex items-center rounded-full liquify-segment-track px-1 py-0.5 text-[11px] font-mono tabular-nums">
                      <button
                        type="button"
                        onClick={() => adjustLyricsOffset(-0.25)}
                        aria-label="Retrasar letra 0.25s"
                        className="w-6 h-6 rounded-full flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                      >
                        −
                      </button>
                      <button
                        type="button"
                        onClick={() => setLyricsOffset(0)}
                        className={`px-2 cursor-pointer ${
                          lyricsOffset !== 0 ? 'text-white font-semibold' : 'text-white/60'
                        }`}
                        title="Reiniciar desfase a 0.0s"
                      >
                        {lyricsOffset >= 0 ? `+${lyricsOffset.toFixed(1)}s` : `${lyricsOffset.toFixed(1)}s`}
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustLyricsOffset(0.25)}
                        aria-label="Adelantar letra 0.25s"
                        className="w-6 h-6 rounded-full flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* Retraso por salida de audio (Bluetooth / Altavoces) */}
                  <div className="space-y-1.5 pt-2 border-t border-white/[0.08]">
                    <div className="flex items-center justify-between gap-1.5 text-[10.5px]">
                      <span className="inline-flex items-center gap-1 text-white/65 truncate">
                        <Bluetooth className="w-3 h-3 text-sky-300/80 shrink-0" />
                        <span className="truncate">{outputDeviceLabel}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          lyricsOutputDelayService.saveOffsetForDevice(lyricsOffset);
                        }}
                        className="text-[10px] font-semibold text-white/70 hover:text-white underline underline-offset-2 cursor-pointer shrink-0"
                        title="Guardar el desfase actual para este dispositivo de audio"
                      >
                        Recordar
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const v = lyricsOutputDelayService.saveOffsetForDevice(0);
                          setLyricsOffset(v);
                        }}
                        className={`h-7 px-2 rounded-full text-[10.5px] font-medium cursor-pointer ios-press border ${
                          Math.abs(lyricsOffset) < 0.05
                            ? 'ios-pill-active border-transparent'
                            : 'ios-glass-tile text-white/75 hover:text-white border-white/[0.08]'
                        }`}
                      >
                        Altavoces (0.0s)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const v = lyricsOutputDelayService.saveOffsetForDevice(-0.25);
                          setLyricsOffset(v);
                        }}
                        className={`h-7 px-2 rounded-full text-[10.5px] font-medium cursor-pointer ios-press border ${
                          Math.abs(lyricsOffset + 0.25) < 0.05
                            ? 'ios-pill-active border-transparent'
                            : 'ios-glass-tile text-white/75 hover:text-white border-white/[0.08]'
                        }`}
                      >
                        Bluetooth (−0.25s)
                      </button>
                    </div>
                  </div>

                  {/* Editor + Importar .LRC */}
                  <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-white/[0.08]">
                    {currentTrack && (
                      <button
                        type="button"
                        onClick={() => {
                          collapseControls();
                          setIsSyncEditorOpen(true);
                        }}
                        className="h-8 px-2.5 rounded-full ios-glass-tile ios-press text-[11px] font-medium text-white/85 hover:text-white flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <PenLine className="w-3 h-3" />
                        <span>{hasCustomLyrics ? 'Editar' : 'Crear'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        collapseControls();
                        fileInputRef.current?.click();
                      }}
                      className={`h-8 px-2.5 rounded-full ios-glass-tile ios-press text-[11px] font-medium text-white/85 hover:text-white flex items-center justify-center gap-1.5 cursor-pointer ${
                        !currentTrack ? 'col-span-2' : ''
                      }`}
                    >
                      <Upload className="w-3 h-3" />
                      <span>Cargar .LRC</span>
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  /** Marco estable para el video: se recorta automáticamente a 1:1 HD si detecta bandas oscuras laterales */
  const renderVideoBezel = (maxWidthCss: string) => {
    return (
      <div
        key="inline-video-slot"
        className="relative group/video w-full bg-black/85 border border-white/15 rounded-[22px] sm:rounded-[26px] p-1.5 transition-[max-width] duration-300"
        style={{
          maxWidth: isCroppedSquare
            ? isCinemaVideo
              ? 'min(460px, calc(100dvh - 17rem), 86vw)'
              : isStackedVideo
                ? 'min(340px, calc(100dvh - 22rem), 76vw)'
                : 'min(400px, calc(100dvh - 18.5rem), 84vw)'
            : maxWidthCss,
          boxShadow: `0 22px 54px -16px rgba(0,0,0,0.82), 0 0 28px ${activeColor}22`,
        }}
      >
        <div
          className={`relative w-full ${
            isCroppedSquare ? 'aspect-square' : 'aspect-video'
          } rounded-[16px] sm:rounded-[20px] overflow-hidden bg-black`}
        >
          <GlobalYouTubePlayer
            showVideoInPlayer={!isCoverFlowOpen}
            interactive={false}
            className="w-full h-full"
            borderRadius="18px"
            zIndex={22}
            cropScaleX={isCroppedSquare ? pillarbox.cropScaleX : 1}
          />
        </div>
        {pillarbox.isPillarboxed && youtubeVideoId && (
          <div className="mt-1.5 px-2 pb-0.5 flex items-center gap-2.5">
            {isCroppedSquare && (
              <div
                role="slider"
                aria-label="Adelantar video"
                aria-valuemin={0}
                aria-valuemax={Math.round(usePlayerStore.getState().duration || currentTrack?.duration || 0)}
                aria-valuenow={Math.round(usePlayerStore.getState().currentTime || 0)}
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  const dur = usePlayerStore.getState().duration || currentTrack?.duration || 0;
                  if (!dur) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  engineSeek(ratio * dur);
                }}
                className="flex-1 h-4 flex items-center cursor-pointer"
                title="Haz clic para adelantar o retroceder el video"
              >
                <div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-white/85 transition-[width] duration-150"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.max(
                          0,
                          ((usePlayerStore.getState().currentTime || 0) /
                            Math.max(1, usePlayerStore.getState().duration || currentTrack?.duration || 1)) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() =>
                setUncropOverrideId((prev) => (prev === youtubeVideoId ? null : youtubeVideoId))
              }
              title={
                isCroppedSquare
                  ? 'Recorte automático 1:1 HD activo (sin bandas oscuras) — clic para ver 16:9'
                  : 'Mostrando 16:9 completo — clic para recortar bandas oscuras a 1:1 HD'
              }
              className="ml-auto h-6 px-2.5 rounded-full ios-glass-tile border border-white/15 text-[10px] font-mono tabular-nums font-semibold text-white/85 hover:text-white transition-colors cursor-pointer shrink-0"
            >
              {isCroppedSquare ? '1:1' : '16:9'}
            </button>
          </div>
        )}
      </div>
    );
  };

  /** Bloque de letras Liquid-Lyrics */
  const renderLyricsScroller = (compactStacked = false) => {
    const hasLines = lyrics.length > 0;
    const maskGradient = hasLines
      ? 'linear-gradient(to bottom, transparent 0%, black 14%, black 84%, transparent 100%)'
      : undefined;
    return (
    <div className="relative flex-1 min-w-0 w-full h-full min-h-0 flex flex-col overflow-hidden pointer-events-auto">
      <div
        ref={scrollerRef}
        onWheel={handleManualScroll}
        onTouchMove={handleManualScroll}
        role="list"
        aria-label="Visualizador global de letras sincronizadas"
        className={`ll-stage ${fontClass} pointer-events-auto flex-1 w-full h-full ${
          hasLines
            ? `overflow-y-auto ${
                compactStacked ? 'py-10 sm:py-14 space-y-4 sm:space-y-5' : 'py-24 sm:py-32 space-y-6 sm:space-y-8'
              }`
            : 'overflow-y-auto py-6 flex flex-col justify-center'
        } px-2 sm:px-6 lg:px-8 select-none custom-scrollbar ${
          isCentered ? 'text-center' : 'text-center md:text-left'
        }`}
        style={{
          '--ll-type-scale': compactStacked ? stageScale * 0.82 : stageScale,
          '--ll-accent-tint': `${activeColor}50`,
          maskImage: maskGradient,
          WebkitMaskImage: maskGradient,
        } as React.CSSProperties}
      >
        {lyrics.length === 0 ? (
          isLoading ? (
            <div className="w-full max-w-lg mx-auto py-10">
              <PlaceholderLines count={7} />
            </div>
          ) : (
            <div className="w-full flex flex-col items-center justify-center gap-4 text-white/60 py-6">
              {coverUrl ? (
                <div
                  className={`${
                    showSleeve ? 'md:hidden' : ''
                  } w-28 h-28 sm:w-32 sm:h-32 rounded-[22px] overflow-hidden border border-white/15 shadow-2xl shrink-0`}
                >
                  <img
                    src={coverUrl}
                    alt={title}
                    className="w-full h-full object-cover"
                    loading="eager"
                  />
                </div>
              ) : (
                <div className="w-16 h-16 rounded-3xl ios-glass-tile flex items-center justify-center">
                  <Disc3 className="w-7 h-7 text-white/80" />
                </div>
              )}
              {currentTrack && (
                <div className="text-center max-w-md px-4 space-y-0.5">
                  <p className="font-aesthetic text-xl sm:text-2xl font-bold text-white tracking-[-0.025em] line-clamp-2">
                    {title}
                  </p>
                  {artist && (
                    <p className="text-sm text-white/70 font-medium truncate">
                      {artist}
                    </p>
                  )}
                </div>
              )}
              <div className="text-center max-w-md px-4">
                <p className="font-aesthetic text-base sm:text-lg text-white/88 tracking-[-0.02em]">
                  {lyricsStatusMessage || 'Sin letras disponibles para esta pista'}
                </p>
                <p className="font-editorial-serif italic text-sm sm:text-base text-white/58 mt-1">
                  {lyricsStatus === 'temporarily_unavailable'
                    ? 'El proveedor de letras está ocupado; puedes reintentar en unos segundos.'
                    : 'Crea y sincroniza la letra al instante o importa un archivo .LRC.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 mt-1">
                {currentTrack && (
                  <button
                    type="button"
                    onClick={() => setIsSyncEditorOpen(true)}
                    className="px-4 py-2 rounded-full ios-pill-active text-xs font-semibold flex items-center gap-2 cursor-pointer ios-press"
                  >
                    <PenLine className="w-3.5 h-3.5" />
                    <span>Crear letra</span>
                  </button>
                )}
                {lyricsStatus === 'temporarily_unavailable' && retryLyrics && (
                  <button
                    type="button"
                    onClick={retryLyrics}
                    className="px-4 py-2 rounded-full ios-glass-tile ios-press text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reintentar</span>
                  </button>
                )}
                {isVideoTrack && !isInlineVideoActive && (
                  <button
                    type="button"
                    disabled={!videoBtnReady}
                    onClick={() => {
                      if (!videoBtnReady) return;
                      handleToggleInlineVideo(true);
                    }}
                    className={`px-4 py-2 rounded-full ios-glass-tile ios-press text-white text-xs font-semibold flex items-center gap-2 transition-all duration-500 ${
                      !videoBtnReady ? 'opacity-0 pointer-events-none scale-95' : 'opacity-100 scale-100 cursor-pointer'
                    }`}
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>Ver video</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 rounded-full ios-glass-tile ios-press text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-white/80" />
                  <span>Cargar .LRC</span>
                </button>
              </div>
            </div>
          )
        ) : (
          <>
            {liquidModel.interludes.has(-1) && renderLiquidInterlude('interlude-intro', isCentered)}

            {lyrics.map((line, index) => {
              const isActive = isSyncedLyrics && index === activeIndex && activeLineIndex >= 0;
              const isPast = isSyncedLyrics && activeLineIndex >= 0 && index < activeIndex;
              const isHovered = hoveredLineIndex === index;
              const distance = isSyncedLyrics
                ? activeLineIndex >= 0
                  ? Math.abs(index - activeIndex)
                  : Math.abs(index)
                : 0;
              const lineModel = isSyncedLyrics && distance <= 1 ? liquidModel.lineModels[index] : undefined;
              const hasLiquidWords = Boolean(
                isSyncedLyrics && distance <= 1 && lineModel && lineModel.words.length > 0
              );
              const afterInterlude = isSyncedLyrics ? liquidModel.interludes.get(index) : undefined;
              const computedBlur =
                !isSyncedLyrics || isActive || isHovered
                  ? 0
                  : distance > 5
                    ? Math.min(2.4, 2.4 * stageBlur)
                    : Math.min(3.0, distance * 0.85 * stageBlur);

              return (
                <React.Fragment key={`${index}-${line.time}`}>
                  <div
                    data-stage-line={index}
                    data-ll-line={index}
                    role="listitem"
                    tabIndex={0}
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => {
                      if (isSyncedLyrics) handleSeek(line.time, index);
                    }}
                    onMouseEnter={() => setHoveredLineIndex(index)}
                    onMouseLeave={() => setHoveredLineIndex(null)}
                    onKeyDown={(e) => {
                      if (isSyncedLyrics && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        handleSeek(line.time, index);
                      }
                    }}
                    className={`ll-line group relative ${isSyncedLyrics ? 'cursor-pointer' : ''} py-2.5 sm:py-3 px-4 sm:px-6 rounded-3xl ${
                      isCentered ? 'll-line--centered' : ''
                    } ${
                      !isSyncedLyrics
                        ? 'll-line--static'
                        : isActive
                          ? 'll-line--active'
                          : isPast
                            ? 'll-line--past'
                            : 'll-line--future'
                    } ${isHovered && !isActive ? 'bg-white/[0.045]' : ''}`}
                    style={{
                      '--ll-line-opacity': !isSyncedLyrics
                        ? 0.9
                        : isActive
                          ? 1
                          : isHovered
                            ? 0.92
                            : Math.max(0.18, 0.72 - distance * 0.15),
                      '--ll-line-blur': `${computedBlur.toFixed(2)}px`,
                      willChange: isSyncedLyrics && isActive ? 'opacity, transform' : 'auto',
                      contain: 'layout style',
                      contentVisibility: isSyncedLyrics && distance > 5 && !isHovered ? 'auto' : undefined,
                      containIntrinsicSize: isSyncedLyrics && distance > 5 && !isHovered ? '0 64px' : undefined,
                    } as React.CSSProperties}
                  >
                    {isHovered && (
                      <div
                        className={`absolute -top-2.5 flex items-center gap-1.5 z-10 ${
                          isCentered ? 'right-4' : 'right-4 md:right-auto md:left-6'
                        }`}
                      >
                        {!isActive && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full liquify-badge text-[10.5px] font-mono tabular-nums text-white/90 pointer-events-none">
                            <Play className="w-2.5 h-2.5 fill-current" />
                            <span>{formatTimestamp(line.time)}</span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => handleCopyLine(e, line.text, index)}
                          title={copiedLineIndex === index ? 'Verso copiado' : 'Copiar verso'}
                          aria-label="Copiar verso"
                          className="inline-flex items-center justify-center w-6 h-6 rounded-full liquify-badge text-white/80 hover:text-white cursor-pointer"
                        >
                          {copiedLineIndex === index ? (
                            <Check className="w-3 h-3 text-emerald-300" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    )}

                    {romanizationMode === 'furigana' && romanizedMap[index]?.furigana ? (
                      <h2 className="ll-verse--stage text-white">
                        <ruby>
                          {romanizedMap[index].furigana!.map((seg, si) => (
                            <React.Fragment key={si}>
                              {seg.kanji}
                              <rt className="text-xs sm:text-sm text-white/75 font-normal select-none mx-0.5">
                                {seg.reading}
                              </rt>
                            </React.Fragment>
                          ))}
                        </ruby>
                      </h2>
                    ) : hasLiquidWords && lineModel ? (
                      <h2 className="ll-verse--stage">
                        {renderLiquidWords(lineModel.words, isActive, isPast)}
                      </h2>
                    ) : (
                      <h2 className="ll-verse--stage text-white">{line.text}</h2>
                    )}

                    {(isActive || distance <= 2) &&
                      romanizationMode === 'romaji' &&
                      romanizedMap[index]?.romanized && (
                        <p
                          className={`font-editorial-serif italic tracking-normal mt-2 transition-opacity duration-300 ${
                            isCentered ? 'text-center' : 'text-center md:text-left'
                          } ${
                            isActive
                              ? 'text-lg sm:text-xl text-white/82'
                              : 'text-sm sm:text-base text-white/46'
                          }`}
                        >
                          {romanizedMap[index].romanized}
                        </p>
                      )}

                    {showTranslation &&
                      (isActive || distance <= 2) &&
                      translatedLines[index] &&
                      translatedLines[index].trim().toLowerCase() !== line.text.trim().toLowerCase() && (
                        <p
                          className={`font-sans tracking-normal mt-1.5 transition-opacity duration-300 ${
                            isCentered ? 'text-center' : 'text-center md:text-left'
                          } ${
                            isActive
                              ? 'text-base sm:text-lg text-white/75'
                              : 'text-xs sm:text-sm text-white/40'
                          }`}
                        >
                          {translatedLines[index]}
                        </p>
                      )}
                  </div>

                  {afterInterlude && renderLiquidInterlude(afterInterlude.key, isCentered)}
                </React.Fragment>
              );
            })}
            {customCredit && (
              <p
                className={`pt-4 text-xs font-editorial-serif italic text-white/40 ${
                  isCentered ? 'text-center' : 'text-center md:text-left px-6'
                }`}
              >
                Sincronizado por {customCredit}
              </p>
            )}
          </>
        )}
      </div>

      {/* Píldora flotante para volver al verso activo tras desplazamiento manual */}
      <AnimatePresence>
        {isUserScrolling && lyrics.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.24, ease: IOS_EASE.out }}
            className="absolute bottom-3 inset-x-0 z-30 flex justify-center pointer-events-none"
          >
            <button
              type="button"
              onClick={handleResumeAutoScroll}
              className="pointer-events-auto ios-glass-chrome px-4 py-1.5 rounded-full text-[11.5px] font-semibold text-white flex items-center gap-2 ios-press cursor-pointer"
            >
              <span>Volver al verso actual</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    );
  };

  return (
    <div className="fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-6 md:p-8 overflow-hidden select-none">
      <input
        ref={fileInputRef}
        type="file"
        accept=".lrc,.txt"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* ── Capa 0: Fondo Kawarp vivo, Obsidiana Cromo Líquido o Atmósfera del Preset ── */}
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        {hasCustomAtmosphere && !isInlineVideoActive ? (
          /* Dejar transparente para que AtmosphereBackground (z-[2]) sea totalmente visible */
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 85% 75% at 50% 45%, rgba(4,6,12,0.18) 0%, rgba(4,6,12,0.58) 100%)',
            }}
          />
        ) : stageTheme === 'obsidian_caustic' ? (
          /* Escena OLED #000000 con lóbulos difuminados de vidrio líquido cáustico en el lateral izquierdo */
          <div className="absolute inset-0 bg-black overflow-hidden">
            <div
              className="aura-ambient-mesh-blob-a absolute -left-24 top-[10%] w-[52vw] h-[52vw] max-w-[640px] max-h-[640px] rounded-[46%_54%_60%_40%/52%_44%_56%_48%]"
              style={{
                background:
                  'radial-gradient(circle at 42% 48%, #000000 0%, #020205 56%, rgba(251,146,60,0.82) 63%, rgba(34,211,238,0.82) 68%, rgba(139,92,246,0.58) 74%, transparent 82%)',
                filter: 'blur(26px) saturate(128%)',
              }}
            />
            <div
              className="aura-ambient-mesh-blob-b absolute -left-10 bottom-[-12%] w-[42vw] h-[42vw] max-w-[520px] max-h-[520px] rounded-[58%_42%_48%_52%/44%_58%_42%_56%]"
              style={{
                background:
                  'radial-gradient(circle at 48% 52%, #000000 0%, #020205 52%, rgba(244,63,94,0.62) 60%, rgba(255,255,255,0.42) 64%, rgba(56,189,248,0.72) 69%, transparent 79%)',
                filter: 'blur(22px) saturate(124%)',
              }}
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse 68% 66% at 62% 50%, rgba(0, 0, 0, 0.52) 0%, rgba(0, 0, 0, 0.88) 100%)',
              }}
            />
          </div>
        ) : stageTheme === 'obsidian_chrome' ? (
          /* Ambient Blurred Mesh sobre Negro Obsidiana (#05060A) derivado únicamente de la portada y plata líquida */
          <div className="absolute inset-0 bg-[#05060A] overflow-hidden">
            <div
              className="aura-ambient-mesh-blob-a absolute -top-24 -left-20 w-[52vw] h-[52vw] max-w-[680px] max-h-[680px] rounded-full"
              style={{
                background: `radial-gradient(circle, ${activeColor}55 0%, rgba(220, 228, 242, 0.16) 52%, transparent 74%)`,
                filter: 'blur(90px)',
              }}
            />
            <div
              className="aura-ambient-mesh-blob-b absolute top-1/4 -right-24 w-[46vw] h-[46vw] max-w-[600px] max-h-[600px] rounded-full"
              style={{
                background: `radial-gradient(circle, ${secondaryColor}52 0%, rgba(180, 192, 212, 0.12) 54%, transparent 76%)`,
                filter: 'blur(90px)',
              }}
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse 72% 66% at 54% 48%, rgba(5, 6, 10, 0.44) 0%, rgba(5, 6, 10, 0.82) 100%)',
              }}
            />
          </div>
        ) : stageTheme === 'editorial_magazine' ? (
          <div
            className="absolute inset-0 transition-[background] duration-700"
            style={{
              background: `radial-gradient(ellipse 68% 58% at 50% 42%, rgba(246,212,162,0.12) 0%, ${secondaryColor}22 46%, #050508 88%)`,
            }}
          />
        ) : stageTheme === 'master_console' ? (
          <div
            className="absolute inset-0 transition-[background] duration-700"
            style={{
              background: `radial-gradient(ellipse 64% 52% at 24% 50%, ${activeColor}18 0%, #07080d 72%)`,
            }}
          />
        ) : isInlineVideoActive || isCoverFlowOpen ? (
          /* Mientras el video o Cover Flow están activos, desmontamos Kawarp WebGL (0 competencia GPU) */
          <div
            className="absolute inset-0 transition-[background] duration-700"
            style={{
              background: `radial-gradient(ellipse 70% 60% at 32% 45%, ${activeColor}28 0%, ${secondaryColor}18 46%, #04060d 92%)`,
            }}
          />
        ) : (
          <CoverFlowKawarpBackdrop
            coverUrl={coverUrl}
            coverKey={coverKey}
            primaryColor={activeColor}
            secondaryColor={secondaryColor}
            isPlaying={isPlaying}
            mode={backdropMode}
          />
        )}
        {stageTheme === 'cinema_anamorphic' && (
          <>
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-14 sm:h-16 bg-gradient-to-b from-black via-black/90 to-transparent"
            />
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-16 sm:h-20 bg-gradient-to-t from-black via-black/90 to-transparent"
            />
          </>
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 85% 75% at 62% 48%, rgba(5, 8, 16, 0.36) 0%, rgba(4, 6, 13, 0.72) 68%, rgba(2, 3, 8, 0.88) 100%)',
          }}
        />
      </div>

      {/* ── Escenario Principal (respetando HeaderBar superior y LiquidPlaybackDock inferior) ── */}
      {isCinemaVideo ? (
        /* MODO CINE / AUTO-AMPLIADO SIN LETRA: Video amplio centrado + controles debajo con separación cómoda */
        <div className="relative z-20 flex-1 w-full max-w-[1440px] mx-auto pt-16 sm:pt-18 pb-32 sm:pb-36 flex flex-col items-center justify-center min-h-0 overflow-hidden">
          {renderVideoBezel('min(100%, calc((100dvh - 20rem) * 16 / 9), 1020px)')}
          {renderControlsBar(true)}
        </div>
      ) : isStackedVideo ? (
        /* MODO ARRIBA (VERTICAL): Video amplio arriba + controles debajo + letras centradas debajo */
        <div className="relative z-20 flex-1 w-full max-w-[1180px] mx-auto pt-16 sm:pt-18 pb-32 sm:pb-36 flex flex-col items-center justify-between gap-2 min-h-0 overflow-hidden">
          <div className="relative w-full flex flex-col items-center shrink-0">
            {renderVideoBezel('min(100%, calc((100dvh - 24rem) * 16 / 9), 720px)')}
            {renderControlsBar(true)}
          </div>
          {renderLyricsScroller(true)}
        </div>
      ) : (
        /* MODO LADO A LADO (POR DEFECTO): Portada 3D limpia o Video amplio a la izquierda + Letras a la derecha */
        <div className="relative z-20 flex-1 w-full max-w-[1480px] mx-auto pt-16 sm:pt-18 pb-28 sm:pb-32 flex flex-col md:flex-row items-center justify-center gap-4 md:gap-8 lg:gap-12 min-h-0 overflow-hidden">
          {/* Columna Izquierda (md+) */}
          <AnimatePresence initial={false}>
            {showSleeve && (
              <motion.aside
                key="lyrics-stage-sleeve"
                initial={{ opacity: 0, x: -24, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: -24, scale: 0.96 }}
                transition={{ duration: 0.42, ease: IOS_EASE.out }}
                className={`relative hidden md:flex flex-col items-center justify-center flex-shrink-0 select-none ${
                  isInlineVideoActive
                    ? 'w-[420px] lg:w-[540px] xl:w-[640px] 2xl:w-[720px]'
                    : 'w-[clamp(260px,28vw,390px)]'
                }`}
              >
                {isInlineVideoActive ? (
                  <div key="inline-video-wrap" className="relative w-full flex flex-col items-center">
                    {renderVideoBezel('min(100%, calc((100dvh - 20.5rem) * 16 / 9))')}
                    {renderControlsBar(true)}
                  </div>
                ) : (
                  <motion.div
                    key={coverKey}
                    initial={{ opacity: 0.72, y: 6, scale: 0.985 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.28, ease: IOS_EASE.out }}
                    className="w-full flex flex-col items-center gap-3.5"
                  >
                    <HolographicAlbumSleeve
                      coverUrl={coverUrl}
                      title={title}
                      artist={artist}
                      isPlaying={isPlaying}
                      accentColor={activeColor}
                      palette={palette}
                      isVideoTrack={isVideoTrack}
                      videoReady={videoBtnReady}
                      onShowVideo={() => handleToggleInlineVideo(true)}
                      size="stage"
                    />
                    {currentTrack && (
                      <div className="w-full max-w-[340px] text-center px-2 space-y-0.5">
                        <h2 className="font-aesthetic text-[18px] lg:text-[20px] font-bold text-white tracking-[-0.02em] leading-snug line-clamp-2">
                          {title}
                        </h2>
                        {artist && (
                          <p className="text-[13px] text-white/62 font-medium truncate">
                            {artist}
                          </p>
                        )}
                      </div>
                    )}
                    <div className="pt-0.5">{renderControlsBar(false)}</div>
                  </motion.div>
                )}
              </motion.aside>
            )}
          </AnimatePresence>

          {/* Barra compacta + Portada/Video opcional para móvil (< md) */}
          <div className="md:hidden relative w-full flex flex-col items-center gap-2 shrink-0">
            {isInlineVideoActive ? (
              <>
                {renderVideoBezel('min(100%, 540px)')}
                {renderControlsBar(true)}
              </>
            ) : (
              <div className="w-full max-w-md flex items-center justify-between gap-3 px-3 py-2 rounded-[20px] ios-glass-chrome">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {coverUrl && (
                    <img
                      src={coverUrl}
                      alt={title}
                      className="w-10 h-10 rounded-xl object-cover border border-white/15 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-aesthetic text-sm font-semibold text-white truncate leading-tight">
                      {title}
                    </p>
                    {artist && (
                      <p className="text-[11px] text-white/58 truncate">{artist}</p>
                    )}
                  </div>
                </div>
                <div className="shrink-0">{renderControlsBar(false)}</div>
              </div>
            )}
          </div>

          {/* Columna Derecha: Letras Líquidas */}
          {renderLyricsScroller(false)}
        </div>
      )}

      {/* Estudio de creación y sincronización manual de letras (Liquid-Lyrics CustomSync) */}
      <LyricsSyncEditorModal
        isOpen={isSyncEditorOpen}
        onClose={() => setIsSyncEditorOpen(false)}
        existingLyrics={lyricsData}
        onSaved={(savedLyrics) => {
          setLyricsData(savedLyrics);
          setIsUserScrolling(false);
        }}
      />
    </div>
  );
};

export default LiquidLyricsStageVisualizer;
