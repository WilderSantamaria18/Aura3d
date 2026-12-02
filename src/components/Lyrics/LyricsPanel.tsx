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
  Sparkles,
  Video,
  Activity,
  RefreshCw,
  Copy,
  Check,
} from 'lucide-react';
import Lenis from 'lenis';
import { usePlayerStore } from '../../stores/playerStore';
import type { LyricsPosition, LyricsSize } from './LyricsOverlay';
import type { LyricLine, EnhancedLyricLine } from '../../types/lyrics';
import { useLyricSync } from '../../hooks/useLyricSync';
import { FullscreenControls } from './FullscreenControls';
import { LyricsSettingsModal } from './LyricsSettingsModal';
import { PlaceholderLines } from './PlaceholderLines';
import { romanizeLine, type RomanizeResult } from '../../services/romanizationService';
import { HolographicAlbumSleeve } from '../Player/HolographicAlbumSleeve';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { camelotWheelService } from '../../services/camelotWheelService';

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
  const setVideoTheaterOpen = usePlayerStore((s) => s.setVideoTheaterOpen);
  const palette = useChameleonPalette();
  const harmonics = useMemo(() => camelotWheelService.getTrackHarmonics(currentTrack), [currentTrack]);
  const isVideoTrack = Boolean(
    currentTrack &&
    (currentTrack.sourceType === 'youtube' ||
      Boolean(currentTrack.youtubeId) ||
      currentTrack.id?.startsWith('yt_'))
  );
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

  // ── Word-by-word sync ──────────────────────────────────────────────────────
  const enhancedLines = lyrics as unknown as EnhancedLyricLine[];
  // Sincronía a 60 fps sin re-renderizar por fotograma: solo cambian los índices de línea y
  // palabra; el progreso continuo va por variables CSS (--line-progress / --word-progress).
  const { activeLineIndex, activeWordIndex } = useLyricSync(enhancedLines, [fullscreenContainerRef, contentRef]);

  const activeIndex = activeLineIndex >= 0 ? activeLineIndex : 0;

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
    setIsUserScrolling(false);
    isSeekingRef.current = true;
    setTimeout(() => {
      isSeekingRef.current = false;
    }, 500);
    if (onSeek) onSeek(time);
  };

  // ── Romanization & Furigana Cache ────────────────────────────────────────
  const [romanizedMap, setRomanizedMap] = useState<Record<number, RomanizeResult>>({});
  const romanizedRequestedRef = useRef<Set<string>>(new Set());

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
          {/* Left: Track Information Glass Capsule */}
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center flex-shrink-0 shadow-lg border transition-all overflow-hidden"
              style={{
                backgroundColor: `${activeColor}20`,
                borderColor: `${activeColor}40`,
                boxShadow: `0 8px 24px ${activeColor}30`,
              }}
            >
              {coverUrl ? (
                <img src={coverUrl} alt={title} className="w-full h-full object-cover" />
              ) : (
                <Mic className="w-5 h-5" style={{ color: activeColor }} />
              )}
              {isPlaying && (
                <div className="absolute inset-0 bg-black/20 backdrop-blur-[1px] flex items-center justify-center">
                  <span className="w-2 h-2 rounded-full animate-ping" style={{ backgroundColor: activeColor }} />
                </div>
              )}
            </div>
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base md:text-lg font-bold text-white tracking-tight truncate max-w-[180px] sm:max-w-xs md:max-w-md drop-shadow">
                  {title}
                </h2>
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold uppercase border flex items-center gap-1.5 flex-shrink-0"
                  style={{
                    backgroundColor: `${activeColor}15`,
                    borderColor: `${activeColor}35`,
                    color: activeColor,
                  }}
                >
                  <span className="w-1.5 h-1.5 rounded-full status-dot-pulse" style={{ backgroundColor: activeColor }} />
                  {isPlaying ? 'En vivo' : 'Pausado'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <p className="font-editorial-serif italic text-[16px] text-white/72 truncate">
                  {artist}
                </p>
                <span className="text-white/25 text-xs hidden sm:inline">·</span>
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono text-cyan-300/85 tabular-nums">
                  <Sparkles className="w-2.5 h-2.5" />
                  {harmonics.camelotKey} · {Math.round(harmonics.bpm)} BPM
                </span>
              </div>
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
              <span className="px-2 font-mono text-[11px] text-cyan-300 font-bold">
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
          {/* Left Column: Holographic 3D Album Sleeve & Audio Stage Card (md+) */}
          <div className="hidden md:flex flex-col items-center justify-center w-[300px] lg:w-[380px] xl:w-[440px] flex-shrink-0 select-none">
            <HolographicAlbumSleeve
              coverUrl={coverUrl || currentTrack?.coverUrl}
              title={title}
              artist={artist}
              isPlaying={isPlaying}
              accentColor={activeColor}
              palette={palette}
              isVideoTrack={isVideoTrack}
              onShowVideo={() => setVideoTheaterOpen(true)}
              size="large"
            />

            {/* Ambient floor glow / reflection */}
            <div
              className="w-52 h-4 rounded-full blur-2xl opacity-40 mx-auto -mt-2 mb-2 pointer-events-none"
              style={{ background: activeColor }}
            />

            {/* Track Info & Pro Harmonics Stage Pill */}
            <div className="w-full mt-3 text-left px-2">
              <h3 className="text-xl lg:text-2xl font-black text-white tracking-tight truncate drop-shadow-md">
                {title}
              </h3>
              <p className="text-sm lg:text-base text-white/60 font-medium truncate mt-0.5">
                {artist}
              </p>
              {currentTrack?.album && (
                <p className="text-xs text-white/40 truncate mt-0.5 font-mono">
                  {currentTrack.album}
                </p>
              )}

              {/* Dynamic Badges: Camelot Key + Hi-Res (sin blurs anidados ni pulse innecesario) */}
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <div
                  className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-semibold ios-glass-tile text-white/90"
                  title="Clave Armónica Camelot & BPM"
                >
                  <Sparkles className="w-3 h-3" style={{ color: activeColor }} />
                  <span>{harmonics.camelotKey} · {Math.round(harmonics.bpm)} BPM</span>
                </div>

                <span className="px-2.5 py-1 rounded-full text-[10.5px] font-mono text-white/55 ios-glass-tile">
                  Spatial Hi-Res
                </span>
              </div>

              {/* Video Theater Trigger if track has video */}
              {isVideoTrack && (
                <button
                  type="button"
                  onClick={() => setVideoTheaterOpen(true)}
                  className="mt-3 w-full py-2.5 px-3 rounded-2xl ios-glass-tile ios-press text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Video className="w-4 h-4 text-cyan-400" />
                  <span>Ver Video Musical</span>
                </button>
              )}
            </div>
          </div>

          {/* Compact Top Header for Mobile/Small Screens (< md) */}
          <div className="md:hidden w-full flex items-center justify-between px-3 py-2 rounded-2xl bg-white/[0.06] border border-white/10 backdrop-blur-xl flex-shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              {coverUrl && (
                <img
                  src={coverUrl}
                  alt={title}
                  className="w-10 h-10 rounded-xl object-cover shadow-md border border-white/15"
                />
              )}
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-bold text-white truncate">{title}</span>
                <span className="text-[10px] text-white/50 truncate">{artist}</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <span
                className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border"
                style={{
                  backgroundColor: `${activeColor}15`,
                  borderColor: `${activeColor}30`,
                  color: activeColor,
                }}
              >
                {harmonics.camelotKey} • {Math.round(harmonics.bpm)} BPM
              </span>
            </div>
          </div>

          {/* Right Column: Immersive Apple Music Lyrics Scroller */}
          <div
            ref={fullscreenContainerRef}
            role="list"
            aria-label="Letras en pantalla completa"
            className="flex-1 w-full h-full overflow-y-auto py-24 sm:py-28 px-3 sm:px-8 space-y-7 select-none custom-scrollbar text-center md:text-left"
            style={{
              maskImage: 'linear-gradient(to bottom, transparent 0%, black 10%, black 88%, transparent 100%)',
              WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 10%, black 88%, transparent 100%)',
            }}
          >
            {lyrics.length === 0 ? (
              isLoading ? (
                <div className="w-full max-w-lg mx-auto py-12">
                  <PlaceholderLines count={6} />
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-4 text-white/50 py-20">
                  <div
                    className="w-16 h-16 rounded-3xl flex items-center justify-center border shadow-xl"
                    style={{
                      backgroundColor: `${activeColor}15`,
                      borderColor: `${activeColor}35`,
                      boxShadow: `0 12px 35px ${activeColor}25`,
                    }}
                  >
                    <Disc3 className="w-8 h-8 animate-spin text-cyan-400" style={{ animationDuration: '8s' }} />
                  </div>
                  <div className="text-center">
                    <p className="text-xl font-bold text-white">
                      {lyricsStatusMessage || 'Sin letras sincronizadas disponibles'}
                    </p>
                    <p className="text-xs text-white/40 mt-1 max-w-sm">
                      {lyricsStatus === 'temporarily_unavailable'
                        ? 'El servicio de letras está saturado: puedes reintentar en unos segundos.'
                        : 'Puedes cargar un archivo .LRC sincronizado o buscarlo automáticamente.'}
                    </p>
                  </div>
                  {lyricsStatus === 'temporarily_unavailable' && onRetryLyrics && (
                    <button
                      onClick={onRetryLyrics}
                      className="mt-2 px-5 py-2.5 rounded-full bg-cyan-400/15 hover:bg-cyan-400/25 text-white text-xs font-mono transition-all flex items-center gap-2 border border-cyan-300/30 shadow-lg active:scale-95 backdrop-blur-xl"
                    >
                      <RefreshCw className="w-4 h-4 text-cyan-300" />
                      <span>Reintentar búsqueda</span>
                    </button>
                  )}
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-2 px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-mono transition-all flex items-center gap-2 border border-white/20 shadow-lg active:scale-95 backdrop-blur-xl"
                  >
                    <Upload className="w-4 h-4 text-cyan-400" />
                    <span>Cargar archivo .LRC</span>
                  </button>
                </div>
              )
            ) : (
              <>
                {/* Intro instrumental badge before first verse */}
                {activeLineIndex < 0 && (
                  <div className="flex items-center justify-center md:justify-start gap-2.5 py-6 font-mono text-sm">
                    <div
                      className="px-4 py-2 rounded-2xl flex items-center gap-2 border backdrop-blur-xl animate-pulse"
                      style={{
                        backgroundColor: `${activeColor}15`,
                        borderColor: `${activeColor}35`,
                        color: activeColor,
                      }}
                    >
                      <Activity className="w-4 h-4" />
                      <span>♪ Introducción Instrumental ♪</span>
                    </div>
                  </div>
                )}

                {lyrics.map((line, index) => {
                  const isActive = index === activeIndex && activeLineIndex >= 0;
                  const isJustPassed = activeLineIndex > 0 && index === activeIndex - 1;
                  const isHovered = hoveredLineIndex === index;
                  const distance = activeLineIndex >= 0 ? Math.abs(index - activeIndex) : Math.abs(index);
                  const eLine = enhancedLines[index];
                  const hasWords = eLine?.words && eLine.words.length > 0;

                  return (
                    <div
                      key={index}
                      data-fullscreen-line={index}
                      role="listitem"
                      aria-current={isActive ? 'true' : undefined}
                      onClick={() => handleLineSeek(line.time)}
                      onMouseEnter={() => setHoveredLineIndex(index)}
                      onMouseLeave={() => setHoveredLineIndex(null)}
                      className={`group relative cursor-pointer transition-transform transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] py-4 px-5 sm:px-6 rounded-3xl ${isActive
                        ? 'scale-[1.03] -translate-y-1 liquify-card liquify-lyric-active'
                        : isJustPassed
                          ? 'liquify-lyric-past'
                          : isHovered
                            ? 'scale-[1.015] bg-white/[0.04]'
                            : ''
                        }`}
                      style={{
                        opacity: isActive ? 1 : isHovered ? 0.95 : Math.max(0.18, 0.72 - distance * 0.15),
                        filter: isActive || isHovered || distance > 2 ? 'none' : `blur(${Math.min(2.4, distance * 1.1)}px)`,
                        transformOrigin: 'left center',
                        boxShadow: isActive ? `0 20px 50px rgba(0,0,0,0.45), 0 0 36px ${activeColor}28` : undefined,
                      }}
                    >
                      {/* Timestamp seek badge on hover */}
                      {isHovered && !isActive && (
                        <div className="absolute -top-2 right-4 md:right-auto md:-left-2 md:-top-3 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full liquify-badge text-[11px] font-mono text-white/90 animate-fadeIn z-10 pointer-events-none">
                          <Play className="w-2.5 h-2.5 fill-current" />
                          <span>{formatTimestamp(line.time)}</span>
                        </div>
                      )}

                      {isActive && hasWords ? (
                        // Word-by-word Glassify / Apple Music Sing liquid-ink sweep (Pure GPU, 0 layout reflow)
                        <div className="flex flex-wrap items-baseline justify-center md:justify-start gap-x-3 gap-y-2">
                          {eLine.words!.map((word, wi) => {
                            const isPast = wi < activeWordIndex;
                            const isCurrent = wi === activeWordIndex;
                            const isNext = wi === activeWordIndex + 1;
                            const stateClass = isCurrent
                              ? 'glassify-word--current'
                              : isPast
                                ? 'glassify-word--past'
                                : isNext
                                  ? 'glassify-word--next'
                                  : 'glassify-word--upcoming';
                            return (
                              <span
                                key={wi}
                                className={`glassify-word text-3xl sm:text-5xl md:text-6xl lg:text-7xl font-extrabold tracking-tight ${stateClass}`}
                                style={
                                  isCurrent
                                    ? ({ '--word-glow': `${activeColor}88` } as React.CSSProperties)
                                    : undefined
                                }
                              >
                                {word.text}
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        // Line-level verse in Cinema Mode
                        <h2
                          className={`text-2xl sm:text-4xl md:text-5xl lg:text-6xl font-extrabold leading-tight tracking-tight transition-all duration-300 ${isActive ? '' : 'text-white/60 group-hover:text-white'
                            }`}
                          style={
                            isActive
                              ? {
                                backgroundImage: `linear-gradient(105deg, #ffffff 0%, #ffffff 30%, color-mix(in srgb, ${activeColor} 65%, white) 65%, color-mix(in srgb, ${secondaryColor} 55%, white) 100%)`,
                                WebkitBackgroundClip: 'text',
                                backgroundClip: 'text',
                                WebkitTextFillColor: 'transparent',
                                color: 'transparent',
                                filter: `drop-shadow(0 0 26px ${activeColor}99) drop-shadow(0 0 50px ${secondaryColor}55)`,
                              }
                              : undefined
                          }
                        >
                          {romanizationMode === 'furigana' && romanizedMap[index]?.furigana ? (
                            <ruby>
                              {romanizedMap[index].furigana!.map((seg, si) => (
                                <React.Fragment key={si}>
                                  {seg.kanji}
                                  <rt className="text-xs sm:text-sm text-white/75 font-normal select-none mx-0.5">{seg.reading}</rt>
                                </React.Fragment>
                              ))}
                            </ruby>
                          ) : (
                            line.text
                          )}
                        </h2>
                      )}

                      {/* Romaji / Hangul / Cyrillic Romanization Subtitle (active & adjacent lines) */}
                      {(isActive || distance <= 2) && romanizationMode === 'romaji' && romanizedMap[index]?.romanized && (
                        <p className={`text-center md:text-left font-editorial-serif italic tracking-normal mt-1.5 transition-opacity duration-300 ${isActive ? 'text-base sm:text-xl text-white/80' : 'text-sm sm:text-base text-white/45'}`}>
                          {romanizedMap[index].romanized}
                        </p>
                      )}

                      {/* Active line progress bar in Cinema mode (GPU scaleX, 0 layout reflow) */}
                      {isActive && (
                        <div className="w-48 sm:w-72 mx-auto md:mx-0 h-1 rounded-full bg-white/10 overflow-hidden mt-4">
                          <div
                            className="h-full w-full rounded-full origin-left"
                            style={{
                              transform: 'scaleX(var(--line-progress, 0))',
                              background: `linear-gradient(to right, ${activeColor}, ${secondaryColor})`,
                              boxShadow: `0 0 12px ${activeColor}`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </div>

        {/* Bottom visionOS Specs & Status Bar */}
        <div className="w-full max-w-7xl mx-auto flex items-center justify-between text-white/60 font-mono text-xs border-t border-white/10 pt-4 z-20 px-2 sm:px-4">
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${isPlaying ? 'animate-pulse' : 'opacity-40'}`}
              style={{ backgroundColor: activeColor }}
            />
            <span className="text-white/80 font-medium">
              {isPlaying ? 'Sincronizado' : 'En pausa'}
            </span>
            <span className="text-white/30">•</span>
            <span className="text-white/50">{lyrics.length} versos</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-white/70 hover:text-white transition-colors border border-white/10 text-[11px] backdrop-blur-md"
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
            {/* Left: Track Information */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-2xl ios-glass-tile flex items-center justify-center text-white/90 shrink-0">
                <Disc3 className="w-4 h-4" />
              </div>

              <div className="flex flex-col min-w-0">
                <span className="font-aesthetic text-[14px] text-white leading-tight truncate">
                  {title}
                </span>
                <span className="font-editorial-serif italic text-[13px] text-white/60 leading-tight truncate">
                  {artist}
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
            <div className="w-full px-3 py-1.5 liquify-card rounded-xl flex items-center justify-between text-[10.5px] font-mono text-purple-200">
              <span className="flex items-center gap-1.5 font-medium">
                <Volume2 className="w-3 h-3 text-purple-300" />
                <span>Modo Acapella • Solo Voz Aislada</span>
              </span>
              <button
                type="button"
                onClick={toggleVocalMode}
                className="text-[10px] text-purple-300/80 hover:text-white underline cursor-pointer"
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
                  <span className="text-[10px] font-mono text-white/40">Archivo de Letras</span>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white/80 hover:text-white text-[11px] font-medium border border-white/15 transition-colors shadow-sm"
                  >
                    <Upload className="w-3 h-3 text-cyan-400" />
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
          <div ref={contentRef} className="pt-20 pb-32 space-y-4 min-h-full">
            {lyrics.length === 0 ? (
              isLoading ? (
                <div className="py-8">
                  <PlaceholderLines count={8} />
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-white/50">
                  <AlignLeft className="w-10 h-10 mb-3 opacity-30 animate-pulse text-cyan-400" />
                  <p className="text-sm font-semibold text-white/80 mb-1">
                    {lyricsStatusMessage || 'Sin letras sincronizadas disponibles'}
                  </p>
                  <p className="text-xs text-white/40 max-w-xs mb-4">
                    {lyricsStatus === 'temporarily_unavailable'
                      ? 'El servicio de letras está saturado: puedes reintentar en unos segundos.'
                      : 'Reproduce una pista con soporte de sincronización o importa un archivo .LRC.'}
                  </p>
                  {lyricsStatus === 'temporarily_unavailable' && onRetryLyrics && (
                    <button
                      onClick={onRetryLyrics}
                      className="mb-2 px-4 py-1.5 rounded-full bg-cyan-400/15 hover:bg-cyan-400/25 text-white text-xs font-medium transition-colors flex items-center gap-1.5 border border-cyan-300/30 shadow-sm"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-cyan-300" />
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
                {/* Apple Music Sing style instrumental intro dots (• • •) */}
                {activeLineIndex < 0 && (
                  <div className="flex items-center justify-center gap-2.5 py-5 text-white/75" aria-label="Introducción instrumental">
                    {[0, 1, 2].map((dot) => (
                      <span
                        key={dot}
                        className={`w-2 h-2 rounded-full transition-opacity ${isPlaying ? 'animate-pulse' : 'opacity-40'}`}
                        style={{
                          backgroundColor: activeColor,
                          animationDelay: `${dot * 220}ms`,
                          boxShadow: `0 0 10px ${activeColor}99`,
                        }}
                      />
                    ))}
                  </div>
                )}
                {lyrics.map((line, index) => {
                  const isActive = index === activeIndex && activeLineIndex >= 0;
                  const isPast = activeLineIndex >= 0 && index < activeIndex;
                  const isIntro = activeLineIndex < 0;
                  const isHovered = hoveredLineIndex === index;
                  const distance = activeLineIndex >= 0 ? Math.abs(index - activeIndex) : Math.min(3, index);
                  const eLine = enhancedLines[index];
                  const hasWords = eLine?.words && eLine.words.length > 0;
                  const lineStyle = getLineStyle(distance, isActive, isIntro);

                  // Responsive font size classes
                  const baseSizeClass =
                    fontSizeOffset === -2
                      ? 'text-xs py-1.5 px-3'
                      : fontSizeOffset === -1
                        ? 'text-xs sm:text-sm py-2 px-3'
                        : fontSizeOffset === 1
                          ? 'text-base sm:text-lg py-3 px-3.5'
                          : fontSizeOffset >= 2
                            ? 'text-lg sm:text-xl py-3.5 px-4'
                            : 'text-sm sm:text-base py-2.5 px-3';

                  return (
                    <div
                      key={index}
                      data-line-index={index}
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
                      className={`liquify-lyric-line group relative rounded-2xl cursor-pointer ${baseSizeClass} ${
                        isActive
                          ? 'liquify-lyric-line--active'
                          : isPast
                            ? 'liquify-lyric-line--past'
                            : ''
                      } ${isHovered && !isActive ? 'bg-white/[0.06]' : ''}`}
                      style={{
                        '--lyric-opacity': isHovered ? 0.96 : lineStyle.opacity,
                        '--lyric-blur': `${isActive || isHovered ? 0 : lineStyle.blur}px`,
                        transformOrigin: 'left center',
                        willChange: distance <= 2 || isHovered ? 'filter, opacity, transform' : 'auto',
                      } as React.CSSProperties}
                    >
                      {/* Active line: Liquify optical glass highlight */}
                      {isActive && (
                        <div className="absolute inset-0 rounded-2xl liquify-card pointer-events-none" />
                      )}

                      {/* Left Accent Beacon */}
                      {isActive && (
                        <div
                          className="absolute left-1.5 top-1/2 -translate-y-1/2 w-1 h-5 rounded-full"
                          style={{
                            backgroundColor: activeColor,
                            boxShadow: `0 0 10px ${activeColor}, 0 0 20px ${activeColor}50`,
                          }}
                        />
                      )}

                      {/* Timestamp seek badge on hover (Docked mode) */}
                      {isHovered && !isActive && (
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full liquify-badge text-[10px] font-mono text-white/90 opacity-95 pointer-events-none">
                          <Play className="w-2.5 h-2.5 fill-current" />
                          <span>{formatTimestamp(line.time)}</span>
                        </span>
                      )}

                      <div className={`flex flex-col gap-1 ${isActive ? 'pl-2' : ''}`}>
                        {/* Word-by-word or full line text */}
                        <div className="flex items-baseline justify-between gap-3">
                          {isActive && hasWords ? (
                            // ── Word-by-word Glassify liquid-ink sweep (Docked, pure GPU) ──
                            <p
                              className="leading-snug flex-1 text-white tracking-tight"
                              style={{ fontWeight: lineStyle.fontWeight }}
                            >
                              {eLine!.words!.map((word, wi) => {
                                const isPast = wi < activeWordIndex;
                                const isCurrent = wi === activeWordIndex;
                                const isNext = wi === activeWordIndex + 1;
                                const stateClass = isCurrent
                                  ? 'glassify-word--current'
                                  : isPast
                                    ? 'glassify-word--past'
                                    : isNext
                                      ? 'glassify-word--next'
                                      : 'glassify-word--upcoming';
                                return (
                                  <span
                                    key={wi}
                                    className={`glassify-word mr-[0.25em] ${stateClass}`}
                                    style={
                                      isCurrent
                                        ? ({ '--word-glow': `${activeColor}77` } as React.CSSProperties)
                                        : undefined
                                    }
                                  >
                                    {word.text}
                                  </span>
                                );
                              })}
                            </p>
                          ) : (
                            // ── Line-level render ──
                            <div className="flex-1">
                              {romanizationMode === 'furigana' && romanizedMap[index]?.furigana ? (
                                <p
                                  className={`transition-[color,text-shadow] duration-300 leading-snug ${isActive
                                    ? 'text-white tracking-tight lyrics-active-glow'
                                    : 'text-white group-hover:text-white'
                                    }`}
                                  style={{
                                    fontWeight: lineStyle.fontWeight,
                                    textShadow: isActive ? lineStyle.textShadow : 'none',
                                    ['--accent-color' as string]: activeColor,
                                    ['--accent-color-dim' as string]: `${activeColor}66`,
                                  }}
                                >
                                  <ruby>
                                    {romanizedMap[index].furigana!.map((seg, si) => (
                                      <React.Fragment key={si}>
                                        {seg.kanji}
                                        <rt className="text-[10px] text-white/75 font-normal select-none mx-0.5">{seg.reading}</rt>
                                      </React.Fragment>
                                    ))}
                                  </ruby>
                                </p>
                              ) : (
                                <p
                                  className={`transition-[color,text-shadow] duration-300 leading-snug ${isActive
                                    ? 'text-white tracking-tight lyrics-active-glow'
                                    : 'text-white group-hover:text-white'
                                    }`}
                                  style={{
                                    fontWeight: lineStyle.fontWeight,
                                    textShadow: isActive ? lineStyle.textShadow : 'none',
                                    ['--accent-color' as string]: activeColor,
                                    ['--accent-color-dim' as string]: `${activeColor}66`,
                                  }}
                                >
                                  {line.text}
                                </p>
                              )}
                              {romanizationMode === 'romaji' && romanizedMap[index]?.romanized && (
                                <span className="text-[13px] font-editorial-serif italic text-white/75 tracking-normal block mt-0.5">
                                  {romanizedMap[index].romanized}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Copy verse + Timestamp */}
                          <div className="flex items-center gap-1.5 flex-shrink-0">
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
                                ? 'text-white/90 font-semibold'
                                : 'text-white/40 opacity-0 group-hover:opacity-100'
                                }`}
                            >
                              {formatTimestamp(line.time)}
                            </span>
                          </div>
                        </div>

                        {/* Active line: full-width progress bar (GPU scaleX, 0 layout reflow) */}
                        {isActive && (
                          <div className="w-full h-[2px] rounded-full bg-white/10 overflow-hidden mt-1">
                            <div
                              className="h-full w-full rounded-full origin-left"
                              style={{
                                transform: 'scaleX(var(--line-progress, 0))',
                                background: `linear-gradient(to right, ${activeColor}, ${secondaryColor})`,
                                boxShadow: `0 0 8px ${activeColor}`,
                              }}
                            />
                          </div>
                        )}

                        {/* Puente instrumental intermedio (> 6.5 s hasta el siguiente verso) */}
                        {isActive &&
                          index + 1 < lyrics.length &&
                          lyrics[index + 1].time - line.time > 6.5 && (
                            <div
                              className="flex items-center gap-1.5 pt-2"
                              aria-label="Puente instrumental"
                            >
                              {[0, 1, 2].map((dot) => (
                                <span
                                  key={dot}
                                  className={`w-1.5 h-1.5 rounded-full ${isPlaying ? 'animate-pulse' : 'opacity-35'}`}
                                  style={{
                                    backgroundColor: activeColor,
                                    animationDelay: `${dot * 240}ms`,
                                  }}
                                />
                              ))}
                            </div>
                          )}
                      </div>
                    </div>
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
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${isPlaying ? 'animate-pulse' : 'opacity-40'}`}
              style={{
                backgroundColor: isPlaying ? activeColor : '#ffffff',
                boxShadow: isPlaying ? `0 0 6px ${activeColor}` : 'none',
              }}
            />
            <span className="text-white/75 truncate">{lyrics.length} versos</span>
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
