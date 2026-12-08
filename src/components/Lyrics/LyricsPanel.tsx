/**
 * LyricsPanel — Apple Liquid Glass & visionOS Synchronized Karaoke Engine
 *
 * Designed with Apple Human Interface Guidelines & Liquid Glass Spec:
 *  - Spacious, uncluttered hierarchy with elegant component disposition
 *  - Consolidated glass settings drawer for typography, sizing, and dock presets
 *  - Apple Music Focus & Blur Falloff (Progressive Gaussian depth of field)
 *  - High-fidelity Active Hero Line with luminous neon glow & syllable wave progress
 *  - Fullscreen IMAX Spatial Karaoke Mode with atmospheric glowing aura orbs
 *  - Compact, single-row glass status footer
 */

import React, { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { LyricsLine } from '../../utils/parseLRC';
import {
  AlignLeft,
  X,
  Maximize2,
  Minimize2,
  Type,
  PanelLeft,
  PanelRight,
  Upload,
  Mic,
  MicOff,
  Disc3,
  Play,
  Settings,
  Timer,
  Volume2,
  Video,
  RefreshCw,
  Copy,
  Check,
} from 'lucide-react';
import Lenis from 'lenis';
import { usePlayerStore } from '../../stores/playerStore';
import type { LyricsPosition, LyricsSize } from './LyricsOverlay';
import type { LyricLine, EnhancedLyricLine } from '../../types/lyrics';
import { useLyricSync } from '../../hooks/useLyricSync';
import { useLiquidLyricsEngine, type LiquidWordToken } from '../../hooks/useLiquidLyricsEngine';
import { FullscreenControls } from './FullscreenControls';
import { LyricsSettingsModal } from './LyricsSettingsModal';
import { PlaceholderLines } from './PlaceholderLines';
import { romanizeLine, type RomanizeResult } from '../../services/romanizationService';
import { translateLyricLines } from '../../services/lyricsTranslationService';
import { HolographicAlbumSleeve } from '../Player/HolographicAlbumSleeve';
import { GlobalYouTubePlayer } from '../Player/GlobalYouTubePlayer';
import { useYouTubePillarbox } from '../../services/videoPillarboxService';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';

export type LyricsFontType = 'modern' | 'serif' | 'mono' | 'cursive' | 'display';

interface LyricsPanelProps {
  lyrics: (LyricsLine | LyricLine | EnhancedLyricLine)[];
  currentTime: number;
  isPlaying: boolean;
  title?: string;
  artist?: string;
  position?: LyricsPosition;
  size?: LyricsSize;
  isFullscreen?: boolean;
  onPositionChange?: (pos: LyricsPosition) => void;
  onSizeChange?: (size: LyricsSize) => void;
  onDragStart?: (e: React.MouseEvent) => void;
  onToggleFullscreen?: () => void;
  onToggleZenMode?: () => void;
  onSeek?: (time: number) => void;
  onClose?: () => void;
  onUploadLRC?: (file: File) => void;
  /** Optional: album cover URL for dynamic Kawarp accent color extraction */
  coverUrl?: string;
  /** Optional: override accent color (hex) instead of extracting from cover */
  accentColor?: string;
  /** Optional: override secondary accent color (hex) */
  secondaryAccentColor?: string;
  /** Optional: play/pause control for fullscreen pill */
  onPlayPause?: () => void;
  /** Optional: skip back for fullscreen pill */
  onSkipBack?: () => void;
  /** Optional: skip forward for fullscreen pill */
  onSkipForward?: () => void;
  /** Whether lyrics are currently loading from API */
  isLoading?: boolean;
  /** Estado explícito del pipeline de letras: not_found | temporarily_unavailable | error… */
  lyricsStatus?: string | null;
  /** Mensaje asociado al estado (para explicar por qué no hay letra). */
  lyricsStatusMessage?: string | null;
  /** Proveedor activo que entregó la letra (AMLL, BetterLyrics, KuGou, NetEase, LRCLIB, Local). */
  lyricsSource?: string | null;
  /** Proveedor preferido seleccionado por el usuario. */
  preferredProvider?: string;
  /** Cambia al siguiente proveedor de letras y recarga. */
  onCycleLyricsProvider?: () => void;
  /** Reintenta la búsqueda de letra (sólo se ofrece cuando el fallo es temporal). */
  onRetryLyrics?: () => void;
}

const FONT_OPTIONS: { id: LyricsFontType; label: string; shortLabel: string; fontFamily: string }[] = [
  { id: 'modern', label: 'Bricolage Aesthetic', shortLabel: 'Bold', fontFamily: "'Bricolage Grotesque', 'Syne', sans-serif" },
  { id: 'serif', label: 'Cormorant Editorial', shortLabel: 'Editorial', fontFamily: "'Cormorant Garamond', 'Playfair Display', Georgia, serif" },
  { id: 'mono', label: 'JetBrains Mono', shortLabel: 'Mono', fontFamily: "'JetBrains Mono', monospace" },
  { id: 'cursive', label: 'Caveat Cursive', shortLabel: 'Cursiva', fontFamily: "'Caveat', cursive" },
  { id: 'display', label: 'Orbitron Display', shortLabel: 'Orbitron', fontFamily: "'Orbitron', sans-serif" },
];

const formatTimestamp = (seconds: number): string => {
  if (!isFinite(seconds) || seconds < 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
};

/** Desplazamiento suave con caída exponencial; cancela el anterior si llega otra línea. */
const scrollTweens = new WeakMap<HTMLElement, number>();
function smoothScrollTo(el: HTMLElement, top: number, ms = 700): void {
  const prev = scrollTweens.get(el);
  if (prev) cancelAnimationFrame(prev);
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

/** scrollTop necesario para centrar `target` dentro de `container` */
function centeredScrollTop(container: HTMLElement, target: HTMLElement): number {
  const cr = container.getBoundingClientRect();
  const tr = target.getBoundingClientRect();
  return tr.top - cr.top + container.scrollTop - container.clientHeight / 2 + tr.height / 2;
}

export const LyricsPanel: React.FC<LyricsPanelProps> = ({
  lyrics,
  currentTime,
  isPlaying,
  title = 'Sin título',
  artist = 'Artista desconocido',
  position = 'dock-right',
  isFullscreen = false,
  onPositionChange,
  onDragStart,
  onToggleFullscreen,
  onToggleZenMode,
  onSeek,
  onClose,
  onUploadLRC,
  coverUrl,
  accentColor: accentColorProp,
  secondaryAccentColor: secondaryAccentColorProp,
  onPlayPause,
  onSkipBack,
  onSkipForward,
  isLoading = false,
  lyricsStatus = null,
  lyricsStatusMessage = null,
  lyricsSource = null,
  preferredProvider = 'auto',
  onCycleLyricsProvider,
  onRetryLyrics,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const fullscreenContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Theme colors and settings from playerStore
  const isLucid = usePlayerStore((s) => s.isLucid);
  const lucidTheme = usePlayerStore((s) => s.lucidTheme);
  const autoMode = usePlayerStore((s) => s.autoMode);
  const dynamicColor = usePlayerStore((s) => s.dynamicColor);
  const dominantColors = usePlayerStore((s) => s.dominantColors);

  const lenisSettings = usePlayerStore((s) => s.lenisSettings);
  const lyricsHideDelay = usePlayerStore((s) => s.lyricsHideDelay);
  const lyricsAutoScroll = usePlayerStore((s) => s.lyricsAutoScroll);
  const romanizationMode = usePlayerStore((s) => s.romanizationMode);
  const setRomanizationMode = usePlayerStore((s) => s.setRomanizationMode);
  const lyricsOffset = usePlayerStore((s) => s.lyricsOffset);
  const adjustLyricsOffset = usePlayerStore((s) => s.adjustLyricsOffset);
  const setLyricsOffset = usePlayerStore((s) => s.setLyricsOffset);
  const vocalMode = usePlayerStore((s) => s.vocalMode);
  const toggleVocalMode = usePlayerStore((s) => s.toggleVocalMode);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const palette = useChameleonPalette();
  const isVideoTrack = Boolean(
    currentTrack &&
    (currentTrack.sourceType === 'youtube' ||
      Boolean(currentTrack.youtubeId) ||
      currentTrack.id?.startsWith('yt_'))
  );
  const youtubeVideoId =
    currentTrack?.youtubeId ||
    (currentTrack?.id?.startsWith('yt_') ? currentTrack.id.replace(/^yt_/, '') : undefined);
  const pillarbox = useYouTubePillarbox(isVideoTrack ? youtubeVideoId : null);
  const [showInlineVideo, setShowInlineVideo] = useState(false);
  const isInlineVideoActive = showInlineVideo && isVideoTrack;
  const duration = usePlayerStore((s) => s.duration);
  const playerCurrentTime = usePlayerStore((s) => s.currentTime);

  const activeColor =
    accentColorProp ||
    (isLucid
      ? lucidTheme?.primary || '#00f0ff'
      : autoMode
        ? dominantColors?.primary || dynamicColor || '#00f0ff'
        : '#00f0ff');
  const secondaryColor =
    secondaryAccentColorProp ||
    (isLucid
      ? lucidTheme?.secondary || '#8c38ff'
      : autoMode
        ? dominantColors?.secondary || '#8c38ff'
        : '#8c38ff');

  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [hoveredLineIndex, setHoveredLineIndex] = useState<number | null>(null);
  const isSeekingRef = useRef(false);
  const lenisRef = useRef<Lenis | null>(null);

  // ── Fullscreen UI auto-hide (configurable delay + cursor hide) ───────────
  const [isFullscreenUiVisible, setIsFullscreenUiVisible] = useState(true);
  const isUiVisible = !isFullscreen || isFullscreenUiVisible;
  const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (!isFullscreen) {
      if (typeof document !== 'undefined') document.body.style.cursor = 'default';
      return;
    }
    const scheduleHide = () => {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = setTimeout(() => {
        setIsFullscreenUiVisible(false);
        if (typeof document !== 'undefined') document.body.style.cursor = 'none';
      }, lyricsHideDelay || 3000);
    };
    const showUi = () => {
      setIsFullscreenUiVisible(true);
      if (typeof document !== 'undefined') document.body.style.cursor = 'default';
      scheduleHide();
    };
    window.addEventListener('mousemove', showUi);
    scheduleHide();
    return () => {
      window.removeEventListener('mousemove', showUi);
      clearTimeout(hideTimeoutRef.current);
      if (typeof document !== 'undefined') document.body.style.cursor = 'default';
    };
  }, [isFullscreen, lyricsHideDelay]);

  // ── Liquid-Lyrics 60fps Engine (llenado líquido palabra/letra + interludios) ──
  const enhancedLines = lyrics as unknown as EnhancedLyricLine[];
  const syncRoots = useMemo(() => [fullscreenContainerRef, contentRef], []);
  const { activeLineIndex } = useLyricSync(enhancedLines, syncRoots);
  const liquidModel = useLiquidLyricsEngine(
    enhancedLines,
    activeLineIndex,
    isPlaying,
    syncRoots,
    isFullscreen ? 'fullscreen' : 'panel'
  );

  const activeIndex = activeLineIndex >= 0 ? activeLineIndex : 0;

  const renderLiquidWords = useCallback(
    (words: LiquidWordToken[], isActive: boolean, isPast: boolean, extraClass = '') =>
      words.map((word, wi) => {
        const stateCls = isActive ? 'll-future' : isPast ? 'll-sung' : 'll-future';
        if (word.animateLetters) {
          return (
            <span
              key={wi}
              data-ll-word={wi}
              className={`ll-word ll-word--long ${stateCls} ${extraClass}`}
            >
              {word.letters.map((ch, li) => (
                <span key={li} data-ll-letter={li} className="ll-letter">
                  {ch}
                </span>
              ))}
            </span>
          );
        }
        return (
          <span key={wi} data-ll-word={wi} className={`ll-word ${stateCls} ${extraClass}`}>
            {word.text}
          </span>
        );
      }),
    []
  );

  const renderLiquidInterlude = useCallback(
    (interludeKey: string, centered: boolean, large: boolean) => (
      <div
        key={interludeKey}
        data-ll-interlude={interludeKey}
        aria-label="Interludio instrumental"
        className={`ll-interlude ${centered ? 'll-interlude--centered' : ''}`}
      >
        {[0, 1, 2].map((di) => (
          <span
            key={di}
            data-ll-dot={di}
            className={`ll-interlude-dot ${large ? 'll-interlude-dot--lg' : ''}`}
          />
        ))}
      </div>
    ),
    []
  );

  // Font customization state with local persistence
  const [selectedFont, setSelectedFont] = useState<LyricsFontType>(() => {
    try {
      return (localStorage.getItem('aura3d_lyrics_font') as LyricsFontType) || 'modern';
    } catch {
      return 'modern';
    }
  });

  const [fontSizeOffset, setFontSizeOffset] = useState<number>(() => {
    try {
      return parseInt(localStorage.getItem('aura3d_lyrics_fontsize') || '0', 10);
    } catch {
      return 0;
    }
  });

  const handleFontChange = (font: LyricsFontType) => {
    setSelectedFont(font);
    try {
      localStorage.setItem('aura3d_lyrics_font', font);
    } catch { }
  };

  const handleFontSizeChange = (delta: number) => {
    setFontSizeOffset((prev) => {
      const next = Math.max(-2, Math.min(3, prev + delta));
      try {
        localStorage.setItem('aura3d_lyrics_fontsize', next.toString());
      } catch { }
      return next;
    });
  };

  const currentFontFamily = useMemo(() => {
    return FONT_OPTIONS.find((f) => f.id === selectedFont)?.fontFamily || "'Inter', sans-serif";
  }, [selectedFont]);

  // ── Lenis Smooth Scrolling Engine ─────────────────────────────────────────
  useEffect(() => {
    if (isFullscreen || !lenisSettings?.enabled || !containerRef.current) return;
    const scrollContent = contentRef.current || containerRef.current;
    const lenis = new Lenis({
      wrapper: containerRef.current,
      content: scrollContent,
      duration: lenisSettings.duration || 1.0,
      smoothWheel: lenisSettings.smoothWheel ?? true,
      wheelMultiplier: lenisSettings.wheelMultiplier || 1.0,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    });
    lenisRef.current = lenis;

    let rafId: number;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    };
    rafId = requestAnimationFrame(raf);

    // Initial resize to ensure limit is computed accurately
    lenis.resize();
    const resizeTimer = setTimeout(() => {
      lenis.resize();
    }, 80);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && scrollContent) {
      ro = new ResizeObserver(() => {
        lenis.resize();
      });
      ro.observe(scrollContent);
    }

    return () => {
      clearTimeout(resizeTimer);
      if (ro) ro.disconnect();
      cancelAnimationFrame(rafId);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [lenisSettings?.enabled, lenisSettings?.duration, lenisSettings?.smoothWheel, lenisSettings?.wheelMultiplier, lyrics.length, isFullscreen]);

  const [isUserScrolling, setIsUserScrolling] = useState(false);
  const userScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    if (containerRef.current && lyrics.length > 0) {
      const targetIdx = activeIndex >= 0 ? activeIndex : 0;
      const targetEl =
        (contentRef.current?.querySelector(`[data-line-index="${targetIdx}"]`) as HTMLElement) ||
        (containerRef.current.querySelector(`[data-line-index="${targetIdx}"]`) as HTMLElement);
      if (targetEl) {
        if (lenisRef.current) {
          lenisRef.current.scrollTo(targetEl, {
            offset: -containerRef.current.clientHeight / 2 + targetEl.clientHeight / 2,
            duration: 0.6,
            immediate: false,
          });
        } else {
          smoothScrollTo(containerRef.current, centeredScrollTop(containerRef.current, targetEl), 520);
        }
      }
    }
  }, [activeIndex, lyrics.length]);

  useEffect(() => {
    return () => {
      if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
    };
  }, []);

  const cycleRomanization = useCallback(() => {
    const next = romanizationMode === 'off' ? 'romaji' : romanizationMode === 'romaji' ? 'furigana' : 'off';
    setRomanizationMode(next);
  }, [romanizationMode, setRomanizationMode]);

  // Fluid Auto-scroll to center active line (respects manual user scroll)
  useEffect(() => {
    if (!lyricsAutoScroll || isSeekingRef.current || isUserScrolling) return;
    if (containerRef.current && lyrics.length > 0) {
      const targetIdx = activeIndex >= 0 ? activeIndex : 0;
      const targetEl =
        (contentRef.current?.querySelector(`[data-line-index="${targetIdx}"]`) as HTMLElement) ||
        (containerRef.current.querySelector(`[data-line-index="${targetIdx}"]`) as HTMLElement) ||
        (contentRef.current?.children[activeLineIndex < 0 ? 0 : targetIdx] as HTMLElement) ||
        (containerRef.current.children[targetIdx] as HTMLElement);

      if (targetEl) {
        if (lenisRef.current) {
          lenisRef.current.scrollTo(targetEl, {
            offset: -containerRef.current.clientHeight / 2 + targetEl.clientHeight / 2,
            duration: lenisSettings?.duration || 0.8,
            immediate: false,
          });
        } else {
          smoothScrollTo(containerRef.current, centeredScrollTop(containerRef.current, targetEl), 700);
        }
      }
    }
  }, [activeIndex, activeLineIndex, lyricsAutoScroll, isUserScrolling, lyrics.length, lenisSettings?.duration]);

  // Fluid Auto-scroll for Fullscreen Cinema Mode
  useEffect(() => {
    if (!lyricsAutoScroll || isSeekingRef.current) return;
    if (isFullscreen && fullscreenContainerRef.current && activeIndex >= 0) {
      const activeEl = fullscreenContainerRef.current.querySelector<HTMLElement>(`[data-fullscreen-line="${activeIndex}"]`);
      if (activeEl) {
        smoothScrollTo(fullscreenContainerRef.current, centeredScrollTop(fullscreenContainerRef.current, activeEl), 800);
      }
    }
  }, [activeIndex, lyricsAutoScroll, isFullscreen]);

  const [copiedLineIndex, setCopiedLineIndex] = useState<number | null>(null);
  const handleCopyLine = useCallback((e: React.MouseEvent, text: string, idx: number) => {
    e.stopPropagation();
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedLineIndex(idx);
    window.setTimeout(() => {
      setCopiedLineIndex((cur) => (cur === idx ? null : cur));
    }, 1500);
  }, []);

  const handleLineSeek = (time: number) => {
    const targetSec = Math.max(0, time - (lyricsOffset || 0));
    setIsUserScrolling(false);
    isSeekingRef.current = true;
    setTimeout(() => {
      isSeekingRef.current = false;
    }, 1200);
    if (onSeek) onSeek(targetSec);
  };

  // ── Romanization & Furigana Cache ────────────────────────────────────────
  const [romanizedMap, setRomanizedMap] = useState<Record<number, RomanizeResult>>({});
  const romanizedRequestedRef = useRef<Set<string>>(new Set());

  // ── Live Translation (estilo Lelonio/Square) ─────────────────────────────
  const [showTranslation, setShowTranslation] = useState<boolean>(false);
  const [translatedLines, setTranslatedLines] = useState<string[]>([]);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);

  useEffect(() => {
    if (!showTranslation || !lyrics.length) {
      setTranslatedLines([]);
      setIsTranslating(false);
      return;
    }
    const ctrl = new AbortController();
    setIsTranslating(true);
    const texts = lyrics.map((l) => l.text || '');
    translateLyricLines(texts, 'es', ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setTranslatedLines(res);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setIsTranslating(false);
      });
    return () => ctrl.abort();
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




  // ── Exact Blur Falloff style calculation per specification ──────────────
  const getLineStyle = useCallback(
    (distance: number, isActive: boolean, isIntro: boolean) => {
      // Si la canción está en intro instrumental antes de empezar las letras
      if (isIntro) {
        return {
          opacity: 0.75,
          blur: 0,
          scale: 1.0,
          translateY: 0,
          fontWeight: 600,
          color: '#FFFFFF',
          textShadow: 'none',
        };
      }
      // Línea activa
      if (isActive || distance === 0) {
        return {
          opacity: 1.0,
          blur: 0,
          scale: 1.03,
          translateY: -2,
          fontWeight: 600,
          color: '#FFFFFF',
          textShadow: `0 0 24px ${activeColor}, 0 0 48px ${activeColor}40`,
        };
      }
      // Líneas adyacentes (1-2)
      if (distance <= 2) {
        const factor = 1 - distance * 0.15;
        return {
          opacity: Math.max(0.55, 0.7 * factor),
          blur: 0.8 * distance,
          scale: 1.0 - distance * 0.01,
          translateY: 0,
          fontWeight: 600,
          color: '#FFFFFF',
          textShadow: 'none',
        };
      }
      // Líneas lejanas (> 2)
      return {
        opacity: 0.45,
        blur: 1.2,
        scale: 0.99,
        translateY: 0,
        fontWeight: 600,
        color: '#FFFFFF',
        textShadow: 'none',
      };
    },
    [activeColor]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onUploadLRC) {
      onUploadLRC(file);
    }
  };

  // ──────────────────────────────────────────────────────────────────────────
  // 1. APPLE MUSIC FULLSCREEN LIVE LYRICS (iOS / visionOS)
  // ──────────────────────────────────────────────────────────────────────────
  if (isFullscreen) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.98 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className="fixed inset-0 z-50 flex flex-col justify-between p-4 sm:p-6 md:p-8 overflow-hidden select-none"
        style={{
          fontFamily: currentFontFamily,
        }}
      >
        {/* Top Floating visionOS Navigation Bar — auto-hides after delay */}
        <div
          className="w-full max-w-7xl mx-auto flex items-center justify-between z-30 pt-1 pb-3 px-2 sm:px-4 transition-all duration-300"
          style={{ opacity: isUiVisible ? 1 : 0, pointerEvents: isUiVisible ? 'auto' : 'none' }}
        >
          {/* Left: Track Information (solo visible en móvil; en md+ vive una sola vez bajo la carátula) */}
          <div className="flex md:invisible items-center gap-3 min-w-0">
            <div
              className="relative w-10 h-10 rounded-2xl flex items-center justify-center flex-shrink-0 shadow-lg border transition-all overflow-hidden"
              style={{
                backgroundColor: `${activeColor}20`,
                borderColor: `${activeColor}40`,
              }}
            >
              {coverUrl ? (
                <img src={coverUrl} alt={title} className="w-full h-full object-cover" />
              ) : (
                <Mic className="w-5 h-5 text-white/80" />
              )}
            </div>
            <div className="flex flex-col min-w-0">
              <h2 className="font-aesthetic text-sm sm:text-base font-bold text-white tracking-[-0.025em] truncate max-w-[180px] sm:max-w-xs drop-shadow">
                {title}
              </h2>
              <p className="font-editorial-serif italic text-[15px] text-white/72 truncate">
                {artist}
              </p>
            </div>
          </div>

          {/* Right: iOS Control Cluster (sin blurs anidados) */}
          <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
            {/* Font switcher pills */}
            <div className="hidden lg:flex items-center gap-1 p-1 rounded-full bg-white/[0.06] border border-white/10">
              {FONT_OPTIONS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => handleFontChange(f.id)}
                  className={`px-3 py-1 rounded-full text-xs cursor-pointer transition-colors ${selectedFont === f.id
                    ? 'bg-white text-[#05080f] font-bold'
                    : 'text-white/60 hover:text-white'
                    }`}
                  style={{ fontFamily: f.fontFamily }}
                >
                  {f.shortLabel}
                </button>
              ))}
            </div>

            {/* Font Size Stepper */}
            <div className="hidden sm:flex items-center rounded-full bg-white/[0.06] p-0.5 border border-white/10">
              <button
                onClick={() => handleFontSizeChange(-1)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-white/70 hover:text-white font-mono text-xs font-bold hover:bg-white/10 transition-colors"
                title="Disminuir texto"
              >
                A-
              </button>
              <span className="px-2 font-mono text-[11px] text-white font-semibold tabular-nums">
                {fontSizeOffset === 0 ? 'Base' : `${fontSizeOffset > 0 ? '+' : ''}${fontSizeOffset}`}
              </span>
              <button
                onClick={() => handleFontSizeChange(1)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-white/70 hover:text-white font-mono text-xs font-bold hover:bg-white/10 transition-colors"
                title="Aumentar texto"
              >
                A+
              </button>
            </div>

            {/* Apple Music Sing Karaoke Mode Quick Pill (Fullscreen — sin blurs anidados ni bounce) */}
            <button
              type="button"
              onClick={toggleVocalMode}
              className={`h-9 px-3.5 rounded-full flex items-center gap-1.5 transition-colors text-[12px] font-semibold select-none cursor-pointer ios-press ${vocalMode === 'karaoke' || vocalMode === 'acappella'
                ? 'bg-white text-[#05080f] shadow-[0_6px_16px_-4px_rgba(0,0,0,0.45)]'
                : 'ios-glass-tile text-white/80 hover:text-white'
                }`}
              title="Modo Karaoke / Pista Instrumental (Atenuar voz)"
            >
              {vocalMode === 'karaoke' ? (
                <>
                  <Mic className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Karaoke activo</span>
                </>
              ) : vocalMode === 'acappella' ? (
                <>
                  <Volume2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Solo voz</span>
                </>
              ) : (
                <>
                  <MicOff className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Karaoke</span>
                </>
              )}
            </button>

            {/* Settings Modal Button */}
            <button
              type="button"
              onClick={() => setIsSettingsModalOpen(true)}
              className="w-9 h-9 rounded-full ios-glass-tile ios-press text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
              title="Ajustes de Letras"
              aria-label="Ajustes de Letras"
            >
              <Settings className="w-4 h-4" />
            </button>

            {/* Exit Fullscreen Button */}
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="w-9 h-9 rounded-full ios-glass-tile ios-press text-white/85 hover:text-white flex items-center justify-center cursor-pointer"
              title="Salir de pantalla completa"
              aria-label="Salir de pantalla completa"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Fullscreen Stage: Split View on md+, centered fluid stack on mobile */}
        <div className="flex-1 w-full max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-center gap-6 lg:gap-14 min-h-0 overflow-hidden z-20 my-auto">
          {/* Left Column: Holographic 3D Album Sleeve OR Inline 16:9 Video in-place (md+) */}
          <div
            className={`hidden md:flex flex-col items-center justify-center flex-shrink-0 select-none ${
              isInlineVideoActive
                ? 'w-[360px] lg:w-[460px] xl:w-[540px]'
                : 'w-[300px] lg:w-[380px] xl:w-[440px]'
            }`}
          >
            {isInlineVideoActive ? (
              <div
                className="w-full bg-black/85 border border-white/15 rounded-[24px] p-1.5 transition-[max-width] duration-300"
                style={{
                  maxWidth: pillarbox.isPillarboxed ? 'min(420px, 50dvh)' : undefined,
                  boxShadow: `0 22px 54px -16px rgba(0,0,0,0.82), 0 0 28px ${activeColor}22`,
                }}
              >
                <div
                  className={`relative w-full ${
                    pillarbox.isPillarboxed ? 'aspect-square' : 'aspect-video'
                  } rounded-[18px] overflow-hidden bg-black`}
                >
                  <GlobalYouTubePlayer
                    showVideoInPlayer={true}
                    interactive={!isSettingsModalOpen}
                    className="w-full h-full"
                    borderRadius="18px"
                    zIndex={isSettingsModalOpen ? 45 : 56}
                    cropScaleX={pillarbox.isPillarboxed ? pillarbox.cropScaleX : 1}
                  />
                </div>
              </div>
            ) : (
              <HolographicAlbumSleeve
                coverUrl={coverUrl || currentTrack?.coverUrl}
                title={title}
                artist={artist}
                isPlaying={isPlaying}
                accentColor={activeColor}
                palette={palette}
                isVideoTrack={isVideoTrack}
                onShowVideo={() => setShowInlineVideo(true)}
                size="large"
              />
            )}

            {/* Ambient floor glow / reflection */}
            <div
              className="w-52 h-4 rounded-full blur-2xl opacity-40 mx-auto mt-1 mb-2 pointer-events-none"
              style={{ background: activeColor }}
            />

            {/* Track Info & Inline Video Toggle */}
            <div className="w-full mt-2 text-left px-2">
              <h3 className="font-aesthetic text-2xl lg:text-[26px] font-bold text-white tracking-[-0.03em] leading-[1.12] truncate drop-shadow-md">
                {title}
              </h3>
              <p className="font-editorial-serif italic text-lg lg:text-xl text-white/74 truncate mt-0.5 leading-snug">
                {artist}
              </p>
              {currentTrack?.album && (
                <p className="text-[11px] text-white/46 truncate mt-1 font-mono uppercase tracking-[0.08em]">
                  {currentTrack.album}
                </p>
              )}

              {/* Toggle Video / Portada en sitio (sin abrir otro modal) */}
              {isVideoTrack && (
                <button
                  type="button"
                  onClick={() => setShowInlineVideo((prev) => !prev)}
                  aria-pressed={isInlineVideoActive}
                  className={`mt-3 w-full py-2.5 px-3 rounded-2xl ios-press text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    isInlineVideoActive ? 'ios-pill-active' : 'ios-glass-tile text-white'
                  }`}
                >
                  {isInlineVideoActive ? (
                    <>
                      <Disc3 className="w-4 h-4" />
                      <span>Volver a Portada</span>
                    </>
                  ) : (
                    <>
                      <Video className="w-4 h-4 text-white/85" />
                      <span>Ver Video</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Compact spacer on mobile (< md, el título ya aparece una vez en la barra superior) */}

          {/* Right Column: Immersive Apple Music Lyrics Scroller */}
          <div
            ref={fullscreenContainerRef}
            role="list"
            aria-label="Letras en pantalla completa"
            className={`ll-stage flex-1 w-full h-full overflow-y-auto py-24 sm:py-28 px-3 sm:px-8 space-y-6 sm:space-y-8 select-none custom-scrollbar text-center md:text-left ${
              selectedFont === 'serif'
                ? 'll-font-serif'
                : selectedFont === 'mono'
                  ? 'll-font-mono'
                  : selectedFont === 'modern'
                    ? 'll-font-editorial'
                    : ''
            }`}
            style={{
              '--ll-type-scale': 1 + fontSizeOffset * 0.1,
              '--ll-accent-tint': `${activeColor}48`,
              maskImage: 'linear-gradient(to bottom, transparent 0%, black 10%, black 88%, transparent 100%)',
              WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 10%, black 88%, transparent 100%)',
            } as React.CSSProperties}
          >
            {lyrics.length === 0 ? (
              isLoading ? (
                <div className="w-full max-w-lg mx-auto py-12">
                  <PlaceholderLines count={6} />
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-4 text-white/55 py-20">
                  <div className="w-16 h-16 rounded-3xl ios-glass-tile flex items-center justify-center">
                    <Disc3 className="w-7 h-7 text-white/75" />
                  </div>
                  <div className="text-center">
                    <p className="font-aesthetic text-xl text-white">
                      {lyricsStatusMessage || 'Sin letras sincronizadas disponibles'}
                    </p>
                    <p className="text-xs text-white/50 mt-1 max-w-sm">
                      {lyricsStatus === 'temporarily_unavailable'
                        ? 'El servicio de letras está saturado: puedes reintentar en unos segundos.'
                        : 'Puedes cargar un archivo .LRC sincronizado o esperar la detección automática.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                    {lyricsStatus === 'temporarily_unavailable' && onRetryLyrics && (
                      <button
                        type="button"
                        onClick={onRetryLyrics}
                        className="px-4 py-2 rounded-full ios-pill-active text-xs font-semibold flex items-center gap-2 cursor-pointer ios-press"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reintentar</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-4 py-2 rounded-full ios-glass-tile ios-press text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-white/80" />
                      <span>Cargar archivo .LRC</span>
                    </button>
                  </div>
                </div>
              )
            ) : (
              <>
                {/* Interludio instrumental de entrada estilo Liquid-Lyrics (3 gotas de vidrio) */}
                {liquidModel.interludes.has(-1) && renderLiquidInterlude('interlude-intro', true, true)}

                {lyrics.map((line, index) => {
                  const isActive = index === activeIndex && activeLineIndex >= 0;
                  const isPast = activeLineIndex >= 0 && index < activeIndex;
                  const isHovered = hoveredLineIndex === index;
                  const distance = activeLineIndex >= 0 ? Math.abs(index - activeIndex) : Math.abs(index);
                  const lineModel = liquidModel.lineModels[index];
                  const hasLiquidWords = Boolean(lineModel && lineModel.words.length > 0);
                  const afterInterlude = liquidModel.interludes.get(index);

                  return (
                    <React.Fragment key={index}>
                      <div
                        data-fullscreen-line={index}
                        data-ll-line={index}
                        role="listitem"
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => handleLineSeek(line.time)}
                        onMouseEnter={() => setHoveredLineIndex(index)}
                        onMouseLeave={() => setHoveredLineIndex(null)}
                        className={`ll-line ll-stage group relative cursor-pointer py-3.5 px-5 sm:px-6 rounded-3xl ${
                          isActive
                            ? 'll-line--active'
                            : isPast
                              ? 'll-line--past'
                              : 'll-line--future'
                        } ${isHovered && !isActive ? 'bg-white/[0.04]' : ''}`}
                        style={{
                          '--ll-line-opacity': isActive ? 1 : isHovered ? 0.92 : Math.max(0.18, 0.72 - distance * 0.15),
                          '--ll-line-blur': `${isActive || isHovered || distance > 2 ? 0 : Math.min(2.4, distance * 1.1)}px`,
                          '--ll-accent-tint': `${activeColor}48`,
                        } as React.CSSProperties}
                      >
                        {/* Timestamp seek badge on hover */}
                        {isHovered && !isActive && (
                          <div className="absolute -top-2 right-4 md:right-auto md:-left-2 md:-top-3 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full liquify-badge text-[11px] font-mono text-white/90 z-10 pointer-events-none">
                            <Play className="w-2.5 h-2.5 fill-current" />
                            <span>{formatTimestamp(line.time)}</span>
                          </div>
                        )}

                        {romanizationMode === 'furigana' && romanizedMap[index]?.furigana ? (
                          <h2 className="ll-verse--stage text-white">
                            <ruby>
                              {romanizedMap[index].furigana!.map((seg, si) => (
                                <React.Fragment key={si}>
                                  {seg.kanji}
                                  <rt className="text-xs sm:text-sm text-white/75 font-normal select-none mx-0.5">{seg.reading}</rt>
                                </React.Fragment>
                              ))}
                            </ruby>
                          </h2>
                        ) : hasLiquidWords ? (
                          <h2 className="ll-verse--stage">
                            {renderLiquidWords(lineModel.words, isActive, isPast)}
                          </h2>
                        ) : (
                          <h2 className="ll-verse--stage text-white">
                            {line.text}
                          </h2>
                        )}

                        {/* Romaji / Hangul / Cyrillic Romanization Subtitle (active & adjacent lines) */}
                        {(isActive || distance <= 2) && romanizationMode === 'romaji' && romanizedMap[index]?.romanized && (
                          <p className={`text-center md:text-left font-editorial-serif italic tracking-normal mt-1.5 transition-opacity duration-300 ${isActive ? 'text-base sm:text-xl text-white/80' : 'text-sm sm:text-base text-white/45'}`}>
                            {romanizedMap[index].romanized}
                          </p>
                        )}
                        {/* Live Translated Subtitle (estilo Square) */}
                        {showTranslation && translatedLines[index] && translatedLines[index].toLowerCase() !== (line.text || '').trim().toLowerCase() && (
                          <p className={`text-center md:text-left font-normal tracking-normal mt-1 transition-opacity duration-300 ${isActive ? 'text-sm sm:text-lg text-cyan-200/85' : 'text-xs sm:text-sm text-white/45'}`}>
                            {translatedLines[index]}
                          </p>
                        )}
                      </div>
                      {afterInterlude && renderLiquidInterlude(afterInterlude.key, false, true)}
                    </React.Fragment>
                  );
                })}
              </>
            )}
          </div>
        </div>

        {/* Bottom visionOS Status Bar */}
        <div className="w-full max-w-7xl mx-auto flex items-center justify-between text-white/60 font-mono text-xs border-t border-white/10 pt-4 z-20 px-2 sm:px-4">
          <div className="flex items-center gap-2">
            <span className="text-white/55 tabular-nums">{lyrics.length} versos</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full ios-glass-tile ios-press text-white/75 hover:text-white transition-colors text-[11px] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Importar .LRC</span>
            </button>
          </div>
        </div>

        {/* Floating Fullscreen Control Pill — auto-hides with UI */}
        <FullscreenControls
          isPlaying={isPlaying}
          isUiVisible={isUiVisible}
          activeColor={activeColor}
          secondaryColor={secondaryColor}
          onPlayPause={onPlayPause}
          onSkipBack={onSkipBack}
          onSkipForward={onSkipForward}
          onToggleFullscreen={onToggleFullscreen}
          currentTime={currentTime || playerCurrentTime}
          duration={duration}
          onSeek={onSeek}
          vocalMode={vocalMode}
          onToggleVocalMode={toggleVocalMode}
          lyricsOffset={lyricsOffset}
          onAdjustOffset={adjustLyricsOffset}
          title={title}
          artist={artist}
        />

        {/* Settings Modal */}
        <LyricsSettingsModal
          isOpen={isSettingsModalOpen}
          onClose={() => setIsSettingsModalOpen(false)}
          selectedFont={selectedFont}
          onFontChange={handleFontChange}
          fontSizeOffset={fontSizeOffset}
          onFontSizeChange={handleFontSizeChange}
          accentColor={activeColor}
        />
      </motion.div>
    );
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 2. VISIONOS LIQUID GLASS FLOATING LYRICS PANEL (Standard Mode)
  // ──────────────────────────────────────────────────────────────────────────
  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".lrc,.txt"
        onChange={handleFileChange}
        className="hidden"
      />

      <div
        className="w-full h-full rounded-[28px] liquify-lyrics-card flex flex-col relative overflow-hidden pointer-events-auto"
        style={{
          fontFamily: currentFontFamily,
        }}
      >
        {/* ── Window Chrome & Apple Drag Grabber (sin backdrop-blur anidado) ── */}
        <header className="relative z-20 px-4 pt-2 pb-2.5 flex flex-col gap-2 bg-white/[0.02] border-b border-white/[0.08]">
          {/* Centered iOS Grabber Pill */}
          <div
            className="w-full flex items-center justify-center py-0.5 cursor-grab active:cursor-grabbing group"
            onMouseDown={onDragStart}
            title="Arrastrar panel por la pantalla"
          >
            <div className="w-10 h-1 rounded-full bg-white/30 group-hover:bg-white/60 transition-colors" />
          </div>

          {/* Main Top Header Bar (Apple iOS Sheet Navigation) */}
          <div className="flex items-center justify-between gap-2.5">
            {/* Left: Sheet title (título/artista del tema vive en el dock inferior sin duplicarse) */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-2xl ios-glass-tile flex items-center justify-center text-white/90 shrink-0">
                <AlignLeft className="w-4 h-4" />
              </div>

              <div className="flex flex-col min-w-0">
                <span className="font-aesthetic text-[14.5px] text-white leading-tight truncate">
                  Letras
                </span>
              </div>
            </div>

            {/* Right: Clear iOS Action Buttons */}
            <div
              className="flex items-center gap-1 flex-shrink-0"
              onMouseDown={(e) => e.stopPropagation()}
            >
              {/* Karaoke Toggle */}
              <button
                type="button"
                onClick={toggleVocalMode}
                aria-pressed={vocalMode !== 'off'}
                aria-label="Modo Karaoke"
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ios-press ${vocalMode !== 'off'
                  ? 'bg-white text-[#05080f]'
                  : 'ios-glass-tile text-white/75 hover:text-white'
                  }`}
                title={
                  vocalMode === 'karaoke'
                    ? 'Karaoke activo (voz atenuada)'
                    : vocalMode === 'acappella'
                      ? 'Solo voz activo'
                      : 'Activar modo Karaoke'
                }
              >
                {vocalMode === 'karaoke' ? (
                  <Mic className="w-3.5 h-3.5" />
                ) : (
                  <MicOff className="w-3.5 h-3.5" />
                )}
              </button>

              {/* Tipografía & Posición */}
              <button
                type="button"
                onClick={() => setIsSettingsOpen(!isSettingsOpen)}
                aria-pressed={isSettingsOpen}
                aria-label="Tipografía y posición"
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ios-press ${isSettingsOpen
                  ? 'bg-white text-[#05080f]'
                  : 'ios-glass-tile text-white/75 hover:text-white'
                  }`}
                title="Tipografía, tamaño y posición"
              >
                <Type className="w-3.5 h-3.5" />
              </button>

              {/* Ajustes avanzados */}
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(true)}
                aria-label="Ajustes de letras"
                className="w-8 h-8 rounded-full ios-glass-tile ios-press text-white/75 hover:text-white flex items-center justify-center cursor-pointer"
                title="Ajustes de Letras"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>

              {/* Pantalla completa */}
              {onToggleFullscreen && (
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  aria-label="Pantalla completa"
                  className="w-8 h-8 rounded-full ios-glass-tile ios-press text-white/75 hover:text-white flex items-center justify-center cursor-pointer"
                  title="Pantalla completa"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Minimizar a píldora */}
              {onToggleZenMode && (
                <button
                  type="button"
                  onClick={onToggleZenMode}
                  aria-label="Minimizar letras"
                  className="w-8 h-8 rounded-full ios-glass-tile ios-press text-white/75 hover:text-white flex items-center justify-center cursor-pointer"
                  title="Minimizar a píldora"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Cerrar */}
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Cerrar letras"
                  className="w-8 h-8 rounded-full ios-glass-tile ios-press text-white/85 hover:text-white flex items-center justify-center cursor-pointer"
                  title="Cerrar letras"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Active Karaoke Vocal Mode Indicator Bar */}
          {vocalMode === 'karaoke' && (
            <div className="w-full px-3 py-1.5 liquify-card rounded-xl flex items-center justify-between text-[10.5px] font-mono text-white/90">
              <span className="flex items-center gap-1.5 font-medium">
                <Mic className="w-3 h-3 text-white" />
                <span>Modo Karaoke Activo • Voz Atenuada</span>
              </span>
              <button
                type="button"
                onClick={toggleVocalMode}
                className="text-[10px] text-white/75 hover:text-white underline cursor-pointer"
              >
                Normal
              </button>
            </div>
          )}
          {vocalMode === 'acappella' && (
            <div className="w-full px-3 py-1.5 liquify-card rounded-xl flex items-center justify-between text-[10.5px] font-medium text-white/90">
              <span className="flex items-center gap-1.5">
                <Volume2 className="w-3 h-3 text-white/80" />
                <span>Modo Acapella · Solo voz aislada</span>
              </span>
              <button
                type="button"
                onClick={toggleVocalMode}
                className="text-[10.5px] text-white/70 hover:text-white underline cursor-pointer"
              >
                Normal
              </button>
            </div>
          )}

          {/* ── Collapsible Settings & Typography Drawer (iOS Inset Style) ── */}
          <AnimatePresence>
            {isSettingsOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.25, ease: 'easeInOut' }}
                className="overflow-hidden pt-1.5 pb-0.5 border-t border-white/[0.08] space-y-2.5"
                onMouseDown={(e) => e.stopPropagation()}
              >
                {/* Section 1: Font Family Selector */}
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] font-mono text-white/40 uppercase tracking-wider">
                    Tipografía
                  </span>
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
                    {FONT_OPTIONS.map((f) => {
                      const isActive = selectedFont === f.id;
                      return (
                        <button
                          key={f.id}
                          onClick={() => handleFontChange(f.id)}
                          className={`px-2.5 py-1 rounded-full text-xs flex-shrink-0 transition-all cursor-pointer ${isActive
                            ? 'ios-pill-active'
                            : 'ios-glass-tile text-white/70 hover:text-white'
                            }`}
                          style={{ fontFamily: f.fontFamily }}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Section 2: Font Sizing & Window Position Presets */}
                <div className="grid grid-cols-2 gap-3 pt-1 border-t border-white/[0.06]">
                  {/* Font Size Stepper */}
                  <div className="flex flex-col gap-1">
                    <span className="text-[10px] font-mono text-white/50 uppercase tracking-wider">
                      Tamaño
                    </span>
                    <div className="flex items-center gap-1.5">
                      <div className="flex items-center rounded-full liquify-segment-track p-0.5">
                        <button
                          onClick={() => handleFontSizeChange(-1)}
                          className="w-7 h-6 rounded-full flex items-center justify-center text-white/75 hover:text-white font-mono text-xs font-bold hover:bg-white/10 transition-colors cursor-pointer"
                          title="Disminuir tamaño"
                        >
                          A-
                        </button>
                        <span className="px-2 font-mono text-[11px] text-white font-bold tabular-nums">
                          {fontSizeOffset === 0 ? 'Base' : `${fontSizeOffset > 0 ? '+' : ''}${fontSizeOffset}`}
                        </span>
                        <button
                          onClick={() => handleFontSizeChange(1)}
                          className="w-7 h-6 rounded-full flex items-center justify-center text-white/75 hover:text-white font-mono text-xs font-bold hover:bg-white/10 transition-colors cursor-pointer"
                          title="Aumentar tamaño"
                        >
                          A+
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Position Presets */}
                  {onPositionChange && (
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] font-mono text-white/50 uppercase tracking-wider">
                        Posición
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => onPositionChange('dock-right')}
                          className={`px-2 py-1 rounded-full text-[10px] font-mono transition-all flex items-center gap-1 cursor-pointer ${position === 'dock-right'
                            ? 'ios-pill-active'
                            : 'ios-glass-tile text-white/70 hover:text-white'
                            }`}
                          title="Dock Derecha"
                        >
                          <PanelRight className="w-3 h-3" />
                          <span>Der</span>
                        </button>
                        <button
                          onClick={() => onPositionChange('dock-left')}
                          className={`px-2 py-1 rounded-full text-[10px] font-mono transition-all flex items-center gap-1 cursor-pointer ${position === 'dock-left'
                            ? 'ios-pill-active'
                            : 'ios-glass-tile text-white/70 hover:text-white'
                            }`}
                          title="Dock Izquierda"
                        >
                          <PanelLeft className="w-3 h-3" />
                          <span>Izq</span>
                        </button>
                        <button
                          onClick={() => onPositionChange('center')}
                          className={`px-2 py-1 rounded-full text-[10px] font-mono transition-all flex items-center gap-1 cursor-pointer ${position === 'center'
                            ? 'ios-pill-active'
                            : 'ios-glass-tile text-white/70 hover:text-white'
                            }`}
                          title="Centro"
                        >
                          <AlignLeft className="w-3 h-3" />
                          <span>Centro</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Section: Sincronía & Micro-Offset temporal */}
                <div className="flex flex-col gap-1.5 pt-1 border-t border-white/[0.06]">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono text-white/50 uppercase tracking-wider flex items-center gap-1">
                      <Timer className="w-3 h-3 text-white/75" />
                      Sincronía (Offset)
                    </span>
                    <button
                      onClick={() => setLyricsOffset(0)}
                      className="font-mono text-[10px] hover:underline transition-colors"
                      style={{ color: lyricsOffset !== 0 ? activeColor : 'rgba(255,255,255,0.4)' }}
                      title="Clic para reiniciar a 0.0s"
                    >
                      {lyricsOffset > 0 ? `+${lyricsOffset.toFixed(1)}s` : lyricsOffset < 0 ? `${lyricsOffset.toFixed(1)}s` : '0.0s'}
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => adjustLyricsOffset(-0.5)}
                      className="flex-1 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-white/70 hover:text-white font-mono text-[10px] transition-colors"
                      title="Retrasar 0.5s"
                    >
                      -0.5s
                    </button>
                    <button
                      onClick={() => adjustLyricsOffset(-0.1)}
                      className="flex-1 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-white/70 hover:text-white font-mono text-[10px] transition-colors"
                      title="Retrasar 0.1s"
                    >
                      -0.1s
                    </button>
                    <button
                      onClick={() => setLyricsOffset(0)}
                      className="px-2 py-1 rounded-md bg-white/[0.12] hover:bg-white/[0.2] text-white font-mono text-[10px] font-bold transition-colors"
                      title="Reset 0.0s"
                    >
                      0.0
                    </button>
                    <button
                      onClick={() => adjustLyricsOffset(0.1)}
                      className="flex-1 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-white/70 hover:text-white font-mono text-[10px] transition-colors"
                      title="Adelantar 0.1s"
                    >
                      +0.1s
                    </button>
                    <button
                      onClick={() => adjustLyricsOffset(0.5)}
                      className="flex-1 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-white/70 hover:text-white font-mono text-[10px] transition-colors"
                      title="Adelantar 0.5s"
                    >
                      +0.5s
                    </button>
                  </div>
                </div>

                {/* Section 3: File Upload Option */}
                <div className="pt-1 border-t border-white/[0.06] flex items-center justify-between">
                  <span className="text-[11px] text-white/50">Archivo de Letras</span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-full ios-glass-tile ios-press text-white/85 hover:text-white text-[11px] font-medium cursor-pointer"
                  >
                    <Upload className="w-3 h-3 text-white/80" />
                    <span>Cargar .LRC</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        {/* ── Apple Music Focus & Blur Falloff Scrolling Body ── */}
        <div
          ref={containerRef}
          onWheel={handleManualScroll}
          onTouchMove={handleManualScroll}
          role="list"
          aria-label="Letras sincronizadas"
          className="flex-1 overflow-y-auto px-5 select-none custom-scrollbar lyrics-mask relative z-10"
        >
          <div
            ref={contentRef}
            className={`ll-stage pt-20 pb-32 space-y-3.5 min-h-full ${
              selectedFont === 'serif'
                ? 'll-font-serif'
                : selectedFont === 'mono'
                  ? 'll-font-mono'
                  : selectedFont === 'modern'
                    ? 'll-font-editorial'
                    : ''
            }`}
            style={{
              '--ll-type-scale': 1 + fontSizeOffset * 0.1,
              '--ll-accent-tint': `${activeColor}44`,
            } as React.CSSProperties}
          >
            {lyrics.length === 0 ? (
              isLoading ? (
                <div className="py-8">
                  <PlaceholderLines count={8} />
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-white/55">
                  <AlignLeft className="w-9 h-9 mb-3 text-white/35" />
                  <p className="font-aesthetic text-base text-white/90 mb-1">
                    {lyricsStatusMessage || 'Sin letras sincronizadas disponibles'}
                  </p>
                  <p className="text-xs text-white/45 max-w-xs mb-4">
                    {lyricsStatus === 'temporarily_unavailable'
                      ? 'El servicio de letras está saturado: puedes reintentar en unos segundos.'
                      : 'Reproduce una pista con soporte de sincronización o importa un archivo .LRC.'}
                  </p>
                  {lyricsStatus === 'temporarily_unavailable' && onRetryLyrics && (
                    <button
                      type="button"
                      onClick={onRetryLyrics}
                      className="mb-2 px-4 py-1.5 rounded-full ios-pill-active text-xs font-semibold flex items-center gap-1.5 cursor-pointer ios-press"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reintentar búsqueda
                    </button>
                  )}
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-1.5 rounded-full ios-glass-tile ios-press text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-white/80" />
                    Cargar archivo .LRC
                  </button>
                </div>
              )
            ) : (
              <>
                {/* Interludio instrumental de entrada estilo Liquid-Lyrics (3 gotas de vidrio) */}
                {liquidModel.interludes.has(-1) && renderLiquidInterlude('interlude-intro', false, false)}

                {lyrics.map((line, index) => {
                  const isActive = index === activeIndex && activeLineIndex >= 0;
                  const isPast = activeLineIndex >= 0 && index < activeIndex;
                  const isIntro = activeLineIndex < 0;
                  const isHovered = hoveredLineIndex === index;
                  const distance = activeLineIndex >= 0 ? Math.abs(index - activeIndex) : Math.min(3, index);
                  const lineModel = liquidModel.lineModels[index];
                  const hasLiquidWords = Boolean(lineModel && lineModel.words.length > 0);
                  const afterInterlude = liquidModel.interludes.get(index);
                  const lineStyle = getLineStyle(distance, isActive, isIntro);

                  // Escala tipográfica Liquid-Lyrics (expresiva y editorial)
                  const baseSizeClass =
                    fontSizeOffset === -2
                      ? 'text-[14px] py-1.5 px-3'
                      : fontSizeOffset === -1
                        ? 'text-[16px] py-2 px-3'
                        : fontSizeOffset === 1
                          ? 'text-[21px] sm:text-[23px] py-2.5 px-3.5'
                          : fontSizeOffset >= 2
                            ? 'text-[24px] sm:text-[27px] py-3 px-4'
                            : 'text-[18px] sm:text-[20px] py-2 px-3';

                  return (
                    <React.Fragment key={index}>
                      <div
                        data-line-index={index}
                        data-ll-line={index}
                        role="listitem"
                        tabIndex={0}
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => handleLineSeek(line.time)}
                        onMouseEnter={() => setHoveredLineIndex(index)}
                        onMouseLeave={() => setHoveredLineIndex(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleLineSeek(line.time);
                          }
                        }}
                        className={`ll-line group relative rounded-2xl ${baseSizeClass} ${
                          isActive
                            ? 'll-line--active'
                            : isPast
                              ? 'll-line--past'
                              : 'll-line--future'
                        } ${isHovered && !isActive ? 'bg-white/[0.06]' : ''}`}
                        style={{
                          '--ll-line-opacity': isHovered ? 0.95 : lineStyle.opacity,
                          '--ll-line-blur': `${isActive || isHovered ? 0 : lineStyle.blur}px`,
                          willChange: distance <= 2 || isHovered ? 'filter, opacity, transform' : 'auto',
                        } as React.CSSProperties}
                      >
                        {/* Timestamp seek badge on hover (Docked mode) */}
                        {isHovered && !isActive && (
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full liquify-badge text-[10px] font-mono text-white/90 opacity-95 pointer-events-none z-10">
                            <Play className="w-2.5 h-2.5 fill-current" />
                            <span>{formatTimestamp(line.time)}</span>
                          </span>
                        )}

                        <div className="flex flex-col gap-1">
                          <div className="flex items-baseline justify-between gap-2.5">
                            <div className="flex-1 min-w-0">
                              {romanizationMode === 'furigana' && romanizedMap[index]?.furigana ? (
                                <p className="ll-verse--panel text-white">
                                  <ruby>
                                    {romanizedMap[index].furigana!.map((seg, si) => (
                                      <React.Fragment key={si}>
                                        {seg.kanji}
                                        <rt className="text-[10px] text-white/75 font-normal select-none mx-0.5">{seg.reading}</rt>
                                      </React.Fragment>
                                    ))}
                                  </ruby>
                                </p>
                              ) : hasLiquidWords ? (
                                <p className="ll-verse--panel">
                                  {renderLiquidWords(lineModel.words, isActive, isPast)}
                                </p>
                              ) : (
                                <p className="ll-verse--panel text-white">
                                  {line.text}
                                </p>
                              )}
                              {romanizationMode === 'romaji' && romanizedMap[index]?.romanized && (
                                <span className="text-[13px] font-editorial-serif italic text-white/72 tracking-normal block mt-0.5">
                                  {romanizedMap[index].romanized}
                                </span>
                              )}
                              {showTranslation && translatedLines[index] && translatedLines[index].toLowerCase() !== (line.text || '').trim().toLowerCase() && (
                                <span className="text-[12px] text-cyan-200/80 tracking-normal block mt-0.5">
                                  {translatedLines[index]}
                                </span>
                              )}
                            </div>

                            {/* Copy verse + Timestamp */}
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <button
                                type="button"
                                onClick={(e) => handleCopyLine(e, line.text, index)}
                                className={`p-1 rounded-full transition-opacity cursor-pointer text-white/55 hover:text-white hover:bg-white/10 ${
                                  copiedLineIndex === index
                                    ? 'opacity-100 text-emerald-300'
                                    : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                                }`}
                                title={copiedLineIndex === index ? 'Verso copiado' : 'Copiar verso'}
                                aria-label="Copiar verso"
                              >
                                {copiedLineIndex === index ? (
                                  <Check className="w-3 h-3" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                              <span
                                className={`text-[10px] font-mono tabular-nums transition-opacity ${isActive
                                  ? 'text-white/70 font-semibold'
                                  : 'text-white/40 opacity-0 group-hover:opacity-100'
                                  }`}
                              >
                                {formatTimestamp(line.time)}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                      {afterInterlude && renderLiquidInterlude(afterInterlude.key, false, false)}
                    </React.Fragment>
                  );
                })}
              </>
            )}
          </div>

          {/* Floating pill to resume auto-scroll after manual exploration */}
          {isUserScrolling && lyrics.length > 0 && (
            <div className="sticky bottom-3 z-30 flex justify-center pointer-events-none">
              <button
                type="button"
                onClick={handleResumeAutoScroll}
                className="pointer-events-auto glassify-surface px-3.5 py-1.5 rounded-full text-[11px] font-medium text-white flex items-center gap-1.5 ios-press cursor-pointer"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                <span>Sincronizar con la música</span>
              </button>
            </div>
          )}
        </div>

        {/* ── Apple iOS Glass Bottom Status Footer (quick sync + romanization + .LRC) ── */}
        <footer className="relative z-20 px-3.5 sm:px-4 py-2 bg-white/[0.03] border-t border-white/[0.08] flex items-center justify-between gap-2 text-[11px] text-white/65 font-medium">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-white/65 font-mono tabular-nums truncate">{lyrics.length} versos</span>
            {onCycleLyricsProvider && (
              <button
                type="button"
                onClick={onCycleLyricsProvider}
                title={`Fuente de letra: ${lyricsSource || preferredProvider} — clic para probar otro proveedor`}
                className="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] text-[9.5px] font-mono uppercase tracking-wider text-white/75 hover:text-white transition-colors cursor-pointer shrink-0"
              >
                {preferredProvider === 'auto'
                  ? lyricsSource || 'AUTO'
                  : preferredProvider.toUpperCase()}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Quick sync stepper (-0.25s / reset / +0.25s) */}
            <div
              className="flex items-center rounded-full liquify-segment-track px-1 py-0.5 text-[10px] font-mono tabular-nums"
              title="Ajuste rápido de sincronización de letras"
            >
              <button
                type="button"
                onClick={() => adjustLyricsOffset(-0.25)}
                aria-label="Retrasar letra 0.25 segundos"
                className="px-1.5 py-0.5 text-white/65 hover:text-white cursor-pointer"
              >
                −
              </button>
              <button
                type="button"
                onClick={() => setLyricsOffset(0)}
                title="Restablecer desfase a 0.0s"
                className={`px-1 py-0.5 cursor-pointer ${lyricsOffset !== 0 ? 'text-white font-semibold' : 'text-white/55'}`}
              >
                {lyricsOffset >= 0 ? `+${lyricsOffset.toFixed(2)}s` : `${lyricsOffset.toFixed(2)}s`}
              </button>
              <button
                type="button"
                onClick={() => adjustLyricsOffset(0.25)}
                aria-label="Adelantar letra 0.25 segundos"
                className="px-1.5 py-0.5 text-white/65 hover:text-white cursor-pointer"
              >
                +
              </button>
            </div>

            {/* 1-click Live Translation toggle (estilo Square) */}
            <button
              type="button"
              onClick={() => setShowTranslation((prev) => !prev)}
              title={showTranslation ? 'Ocultar traducción al español' : 'Traducir letra al español debajo de cada línea'}
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold transition-colors cursor-pointer ios-press ${
                showTranslation
                  ? 'ios-pill-active'
                  : 'bg-white/[0.08] hover:bg-white/[0.16] text-white/70 hover:text-white border border-white/10'
              }`}
            >
              {isTranslating ? '...' : 'ES'}
            </button>

            {/* 1-click Romanization toggle */}
            <button
              type="button"
              onClick={cycleRomanization}
              title={`Romanización: ${romanizationMode === 'off' ? 'Desactivada' : romanizationMode === 'romaji' ? 'Romaji / Hangul' : 'Furigana'}`}
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold transition-colors cursor-pointer ios-press ${
                romanizationMode !== 'off'
                  ? 'ios-pill-active'
                  : 'bg-white/[0.08] hover:bg-white/[0.16] text-white/70 hover:text-white border border-white/10'
              }`}
            >
              Aa
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white/70 hover:text-white text-[10.5px] border border-white/10 transition-colors cursor-pointer ios-press"
              title="Cargar archivo de letras .LRC"
            >
              <Upload className="w-3 h-3" />
              <span>.LRC</span>
            </button>
          </div>
        </footer>
      </div>

      {/* Settings Modal */}
      <LyricsSettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        selectedFont={selectedFont}
        onFontChange={handleFontChange}
        fontSizeOffset={fontSizeOffset}
        onFontSizeChange={handleFontSizeChange}
        accentColor={activeColor}
      />
    </>
  );
};

export default LyricsPanel;
