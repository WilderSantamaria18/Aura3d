import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { motion, AnimatePresence, type PanInfo } from 'framer-motion';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  X,
  AlignLeft,
  Sparkles,
  Disc3,
  Radio,
  Film,
  ListMusic,
  ChevronDown,
  Eye,
  EyeOff,
} from 'lucide-react';
import { AudioEngine } from '../../services/audioEngine';
import { IOS_SPRING } from '../../motion/iosSprings';
import { CoverFlowKawarpBackdrop } from './CoverFlowKawarpBackdrop';
import { PerimeterGasContourLayer } from '../Effects/PerimeterGasContourLayer';
import { GlobalYouTubePlayer } from './GlobalYouTubePlayer';
import { IOSSegmentedControl, type IOSSegmentOption } from '../UI/IOSSegmentedControl';
import type { SpotifyPlaylistSummary } from '../../hooks/useSpotifyPlayer';

export interface CoverFlowLyricLine {
  time: number;
  text: string;
}

export interface CoverFlowItem {
  id: string;
  title: string;
  artist: string;
  subtitle?: string;
  coverUrl?: string;
  accent: string;
  secondary: string;
  sourceType?: 'local' | 'spotify' | 'youtube' | 'radio' | string;
  spotifyUri?: string;
  youtubeId?: string;
  videoUrl?: string;
  /** Estrofas opcionales (usadas en demos sin archivo .lrc) */
  demoLyrics?: string[];
}

export interface CoverFlowSourceInfo {
  isSpotifyActive: boolean;
  isSpotifyConnected: boolean;
  onConnectSpotify?: () => void;
  playlists?: SpotifyPlaylistSummary[];
  activePlaylistId?: string | null;
  activePlaylistName?: string | null;
  onSelectPlaylist?: (playlistId: string | null) => void;
}

interface CoverFlowCarouselProps {
  items: CoverFlowItem[];
  activeId?: string | null;
  isPlaying?: boolean;
  onSelectCenter?: (item: CoverFlowItem, index: number) => void;
  onPlayItem?: (item: CoverFlowItem, index: number) => void;
  onSkipNext?: () => void;
  onSkipPrev?: () => void;
  /** Progreso en segundos (usado en el deck minimalista del modo overlay) */
  currentTime?: number;
  duration?: number;
  onSeekTime?: (time: number) => void;
  /** Estado de detección Spotify y selector de playlist */
  sourceInfo?: CoverFlowSourceInfo;
  /** 'overlay' = Visualizador completo fullscreen en el estudio; 'embedded' = Escaparate interactivo en Landing */
  variant?: 'overlay' | 'embedded';
  /** En modo embedded, omite el fondo Kawarp interno cuando el padre ya pinta su propio fondo Kawarp a pantalla completa */
  transparentBg?: boolean;
  onClose?: () => void;
  /** Letras reales sincronizadas (desde useLyrics en el estudio) */
  lyricsLines?: CoverFlowLyricLine[];
  activeLyricIndex?: number;
  onSeekLyric?: (time: number) => void;
  /** Proveedor externo de FFT / pulso musical (Spotify o Landing demo) */
  getSignal?: () => { bass: number; mids: number; treble: number; energy: number; raw?: Uint8Array };
}

type CoverFlowViewMode = 'flow' | 'lyrics' | 'video';

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function buildEditorialCoverUri(item: CoverFlowItem, index: number): string {
  const angle = (index * 53 + 25) % 360;
  const cx1 = 26 + ((index * 19) % 44);
  const cy1 = 24 + ((index * 23) % 42);
  const cx2 = 76 - ((index * 17) % 38);
  const cy2 = 74 - ((index * 13) % 36);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1" gradientTransform="rotate(${angle} 0.5 0.5)">
        <stop offset="0%" stop-color="${item.secondary}"/>
        <stop offset="55%" stop-color="#0a0d16"/>
        <stop offset="100%" stop-color="${item.accent}"/>
      </linearGradient>
      <radialGradient id="orb1" cx="${cx1}%" cy="${cy1}%" r="58%">
        <stop offset="0%" stop-color="${item.accent}" stop-opacity="0.95"/>
        <stop offset="55%" stop-color="${item.secondary}" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#05070e" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="orb2" cx="${cx2}%" cy="${cy2}%" r="50%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.42"/>
        <stop offset="42%" stop-color="${item.accent}" stop-opacity="0.35"/>
        <stop offset="100%" stop-color="#05070e" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="600" height="600" fill="url(#bg)"/>
    <circle cx="${cx1 * 6}" cy="${cy1 * 6}" r="300" fill="url(#orb1)"/>
    <circle cx="${cx2 * 6}" cy="${cy2 * 6}" r="260" fill="url(#orb2)"/>
    <circle cx="300" cy="300" r="196" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1.5"/>
    <circle cx="300" cy="300" r="118" fill="none" stroke="rgba(255,255,255,0.26)" stroke-width="1.5"/>
    <line x1="72" y1="300" x2="528" y2="300" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Espectro minimalista líquido (onda simétrica de filamentos finos) integrado en Cover Flow.
 */
const MinimalFlowSpectrum: React.FC<{
  active: boolean;
  accent: string;
  getSignal?: () => { bass: number; mids: number; treble: number; energy: number; raw?: Uint8Array };
}> = React.memo(({ active, accent, getSignal }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ active, accent, getSignal });
  propsRef.current = { active, accent, getSignal };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const BAR_COUNT = 48;
    const heights = new Float32Array(BAR_COUNT);
    let rafId = 0;
    let isRunning = false;
    let w = 0;
    let h = 0;

    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth || 320;
      h = canvas.clientHeight || 34;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();

    const drawStatic = () => {
      ctx.clearRect(0, 0, w, h);
      const cy = h / 2;
      const gap = w / BAR_COUNT;
      const bw = Math.max(1.5, gap * 0.42);
      for (let i = 0; i < BAR_COUNT; i++) {
        const edgeFade = Math.sin((i / (BAR_COUNT - 1)) * Math.PI);
        const bh = 2 + edgeFade * 3.5;
        const x = i * gap + (gap - bw) * 0.5;
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(x, cy - bh / 2, bw, bh, bw / 2);
        } else {
          ctx.rect(x, cy - bh / 2, bw, bh);
        }
        ctx.fill();
      }
    };

    const loop = (now: number) => {
      if (!propsRef.current.active || document.hidden) {
        isRunning = false;
        drawStatic();
        return;
      }

      const sig = propsRef.current.getSignal
        ? propsRef.current.getSignal()
        : (() => {
          const f = AudioEngine.getInstance().getFrequencyData();
          return { bass: f.bass, mids: f.mids, treble: f.highs, energy: f.average, raw: f.raw };
        })();

      ctx.clearRect(0, 0, w, h);
      const gap = w / BAR_COUNT;
      const bw = Math.max(1.8, gap * 0.44);
      const t = now * 0.004;
      const cy = h / 2;

      for (let i = 0; i < BAR_COUNT; i++) {
        const norm = i / (BAR_COUNT - 1);
        const sym = Math.abs(norm - 0.5) * 2;
        const edgeFade = Math.pow(Math.sin(norm * Math.PI), 0.75);
        let target = 0.08;

        if (sig.raw && sig.raw.length > 0) {
          const binIdx = Math.min(sig.raw.length - 1, Math.floor(sym * sig.raw.length * 0.55));
          target = sig.raw[binIdx] / 255;
        } else {
          const wave = 0.5 + 0.5 * Math.sin(t + i * 0.42);
          target = (sig.bass * (1 - sym) + sig.mids * 0.55 + sig.treble * sym) * (0.45 + wave * 0.55);
        }

        const shaped = Math.min(1, Math.max(0.08, target * edgeFade * 1.15));
        heights[i] += (shaped - heights[i]) * 0.24;

        const bh = Math.max(2.5, heights[i] * (h - 4));
        const x = i * gap + (gap - bw) * 0.5;
        const y = cy - bh / 2;

        ctx.fillStyle = heights[i] > 0.46 ? propsRef.current.accent : 'rgba(255,255,255,0.88)';
        ctx.globalAlpha = 0.28 + heights[i] * 0.72;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(x, y, bw, bh, bw / 2);
        } else {
          ctx.rect(x, y, bw, bh);
        }
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      rafId = requestAnimationFrame(loop);
    };

    const start = () => {
      if (isRunning || document.hidden) return;
      isRunning = true;
      rafId = requestAnimationFrame(loop);
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(canvas);
    drawStatic();
    if (active) start();

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [active]);

  return <canvas ref={canvasRef} aria-hidden="true" className="w-[230px] sm:w-[320px] h-8 block" />;
});

/**
 * Reproductor nativo HD sincronizado para archivos de video locales dentro de Cover Flow
 */
const NativeCoverVideo: React.FC<{
  src: string;
  isPlaying: boolean;
  currentTime: number;
}> = ({ src, isPlaying, currentTime }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (isPlaying) void v.play().catch(() => undefined);
    else v.pause();
  }, [isPlaying, src]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(currentTime)) return;
    if (Math.abs(v.currentTime - currentTime) > 0.6) {
      v.currentTime = currentTime;
    }
  }, [currentTime]);

  return (
    <video
      ref={videoRef}
      src={src}
      muted
      playsInline
      loop
      className="w-full h-full object-cover rounded-[24px]"
    />
  );
};

/**
 * CoverFlowCarousel — Visualizador Minimalista 3D con:
 *  - Playlists y cola en vivo de Spotify
 *  - Gases difuminados perimetrales contorneando la pantalla al ritmo de la música
 *  - Video HD integrado (YouTube singleton o video local)
 *  - Letras cinéticas responsivas en zona segura sobre video o en columna lateral
 */
export const CoverFlowCarousel: React.FC<CoverFlowCarouselProps> = ({
  items,
  activeId,
  isPlaying = false,
  onSelectCenter,
  onPlayItem,
  onSkipNext,
  onSkipPrev,
  currentTime = 0,
  duration = 0,
  onSeekTime,
  sourceInfo,
  variant = 'embedded',
  transparentBg = false,
  onClose,
  lyricsLines,
  activeLyricIndex = -1,
  onSeekLyric,
  getSignal,
}) => {
  const initialIndex = useMemo(() => {
    if (!activeId) return Math.min(1, Math.max(0, items.length - 1));
    const idx = items.findIndex((it) => it.id === activeId);
    return idx >= 0 ? idx : 0;
  }, [items, activeId]);

  const [centerIndex, setCenterIndex] = useState(initialIndex);
  const [viewMode, setViewMode] = useState<CoverFlowViewMode>(variant === 'overlay' ? 'lyrics' : 'flow');
  const [showVideoLyrics, setShowVideoLyrics] = useState(true);
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const [demoLineIdx, setDemoLineIdx] = useState(0);
  const wheelLockRef = useRef(0);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const vinylRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!activeId) return;
    const idx = items.findIndex((it) => it.id === activeId);
    if (idx >= 0) setCenterIndex(idx);
  }, [activeId, items]);

  const resolvedCovers = useMemo(
    () => items.map((it, idx) => it.coverUrl || buildEditorialCoverUri(it, idx)),
    [items]
  );

  const clampIndex = useCallback(
    (next: number) => Math.max(0, Math.min(items.length - 1, next)),
    [items.length]
  );

  const goTo = useCallback(
    (next: number) => {
      const clamped = clampIndex(next);
      setCenterIndex(clamped);
      setDemoLineIdx(0);
      const item = items[clamped];
      if (item) onSelectCenter?.(item, clamped);
    },
    [clampIndex, items, onSelectCenter]
  );

  const centeredItem = items[centerIndex] || items[0];
  const centeredCoverUri = resolvedCovers[centerIndex] || resolvedCovers[0];
  const isCurrentActive = centeredItem ? centeredItem.id === activeId : false;

  const hasYouTubeVideo = Boolean(
    isCurrentActive &&
      (centeredItem?.youtubeId || centeredItem?.sourceType === 'youtube' || centeredItem?.id?.startsWith('yt_'))
  );
  const hasNativeVideo = Boolean(isCurrentActive && centeredItem?.videoUrl);
  const hasVideo = hasYouTubeVideo || hasNativeVideo;

  // Si la pista activa ya no tiene video y estábamos en modo video, volver suavemente a Letras
  useEffect(() => {
    if (viewMode === 'video' && !hasVideo) {
      setViewMode('lyrics');
    }
  }, [viewMode, hasVideo]);

  const showLyricsSplit = viewMode === 'lyrics';
  const showVideoStage = variant === 'overlay' && viewMode === 'video' && hasVideo;

  // Pulso orgánico de la funda y giro físico del vinilo (GPU-only, Pause-on-Idle)
  useEffect(() => {
    if (!isPlaying || !isCurrentActive || showVideoStage) {
      if (haloRef.current) {
        haloRef.current.style.transform = 'scale(1)';
        haloRef.current.style.opacity = '0.28';
      }
      return;
    }

    let rafId = 0;
    let angle = 0;
    let smoothEnergy = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const sig = getSignal
        ? getSignal()
        : (() => {
          const f = AudioEngine.getInstance().getFrequencyData();
          return { bass: f.bass, mids: f.mids, treble: f.highs, energy: f.average };
        })();

      const energy = Math.min(1, sig.bass * 0.65 + sig.energy * 0.45);
      smoothEnergy += (energy - smoothEnergy) * 0.16;

      if (haloRef.current) {
        const s = 1 + smoothEnergy * 0.14;
        haloRef.current.style.transform = `scale(${s.toFixed(3)})`;
        haloRef.current.style.opacity = (0.3 + smoothEnergy * 0.45).toFixed(3);
      }

      if (vinylRef.current) {
        angle = (angle + dt * (28 + smoothEnergy * 24)) % 360;
        vinylRef.current.style.transform = `translate3d(26%, 0, -24px) rotate(${angle.toFixed(1)}deg)`;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, isCurrentActive, showVideoStage, getSignal]);

  const fallbackDemoLines = useMemo(() => {
    if (centeredItem?.demoLyrics?.length) return centeredItem.demoLyrics;
    return [
      centeredItem?.title || 'Aura3D Studio',
      'Frecuencia convertida en luz',
      'Cada pulso respira en el espacio',
      'Escucha sin distracciones',
    ];
  }, [centeredItem]);

  useEffect(() => {
    if (!isPlaying || (lyricsLines && lyricsLines.length > 0)) return;
    const timer = window.setInterval(() => {
      setDemoLineIdx((prev) => (prev + 1) % fallbackDemoLines.length);
    }, 3400);
    return () => window.clearInterval(timer);
  }, [isPlaying, lyricsLines, fallbackDemoLines.length]);

  useEffect(() => {
    if (!showLyricsSplit || !activeLyricRef.current) return;
    activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeLyricIndex, demoLineIdx, showLyricsSplit]);

  useEffect(() => {
    if (variant !== 'overlay') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (playlistMenuOpen) setPlaylistMenuOpen(false);
        else onClose?.();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (sourceInfo?.isSpotifyActive && centerIndex >= items.length - 1 && onSkipNext) {
          onSkipNext();
        } else {
          goTo(centerIndex + 1);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (sourceInfo?.isSpotifyActive && centerIndex <= 0 && onSkipPrev) {
          onSkipPrev();
        } else {
          goTo(centerIndex - 1);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const item = items[centerIndex];
        if (item) onPlayItem?.(item, centerIndex);
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        if (viewMode === 'video') setShowVideoLyrics((v) => !v);
        else setViewMode((m) => (m === 'lyrics' ? 'flow' : 'lyrics'));
      } else if ((e.key === 'v' || e.key === 'V') && hasVideo) {
        e.preventDefault();
        setViewMode((m) => (m === 'video' ? 'lyrics' : 'video'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    variant,
    centerIndex,
    goTo,
    items,
    onPlayItem,
    onClose,
    sourceInfo?.isSpotifyActive,
    onSkipNext,
    onSkipPrev,
    playlistMenuOpen,
    viewMode,
    hasVideo,
  ]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (showVideoStage) return;
      const now = performance.now();
      if (now - wheelLockRef.current < 150) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) < 12) return;
      wheelLockRef.current = now;
      goTo(centerIndex + (delta > 0 ? 1 : -1));
    },
    [centerIndex, goTo, showVideoStage]
  );

  const handleDragEnd = useCallback(
    (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (info.offset.x < -36 || info.velocity.x < -220) {
        goTo(centerIndex + 1);
      } else if (info.offset.x > 36 || info.velocity.x > 220) {
        goTo(centerIndex - 1);
      }
    },
    [centerIndex, goTo]
  );

  const viewOptions: IOSSegmentOption<CoverFlowViewMode>[] = useMemo(() => {
    const opts: IOSSegmentOption<CoverFlowViewMode>[] = [
      { id: 'flow', label: 'Flow', icon: Sparkles },
      { id: 'lyrics', label: 'Letras', icon: AlignLeft },
    ];
    if (hasVideo) {
      opts.push({ id: 'video', label: 'Video HD', icon: Film });
    }
    return opts;
  }, [hasVideo]);

  if (!centeredItem) return null;

  const hasRealLyrics = Boolean(lyricsLines && lyricsLines.length > 0 && isCurrentActive);
  const displayLyrics: CoverFlowLyricLine[] = hasRealLyrics
    ? lyricsLines!
    : fallbackDemoLines.map((text, idx) => ({ time: idx * 3, text }));
  const effectiveLyricIndex = hasRealLyrics ? Math.max(0, activeLyricIndex) : demoLineIdx;
  const activeLineText = displayLyrics[effectiveLyricIndex]?.text || centeredItem.title;
  const nextLineText =
    effectiveLyricIndex + 1 < displayLyrics.length ? displayLyrics[effectiveLyricIndex + 1]?.text : null;

  const isOverlay = variant === 'overlay';
  const coverSpreadBase = isOverlay && !showLyricsSplit ? 184 : 140;
  const coverSpreadStep = isOverlay && !showLyricsSplit ? 92 : 74;
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  const handlePrevTransport = () => {
    if (sourceInfo?.isSpotifyActive && onSkipPrev) {
      onSkipPrev();
    } else if (centerIndex > 0) {
      const targetIdx = centerIndex - 1;
      goTo(targetIdx);
      const prevItem = items[targetIdx];
      if (prevItem) onPlayItem?.(prevItem, targetIdx);
    } else if (onSkipPrev) {
      onSkipPrev();
    }
  };

  const handleNextTransport = () => {
    if (sourceInfo?.isSpotifyActive && onSkipNext) {
      onSkipNext();
    } else if (centerIndex < items.length - 1) {
      const targetIdx = centerIndex + 1;
      goTo(targetIdx);
      const nextItem = items[targetIdx];
      if (nextItem) onPlayItem?.(nextItem, targetIdx);
    } else if (onSkipNext) {
      onSkipNext();
    }
  };

  const carouselStage = (
    <div className="relative flex flex-col items-center justify-center w-full">
      <motion.div
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.18}
        onDragEnd={handleDragEnd}
        className={`relative w-full flex items-center justify-center overflow-visible cursor-grab active:cursor-grabbing ${isOverlay && !showLyricsSplit ? 'h-[290px] sm:h-[360px]' : 'h-[250px] sm:h-[300px]'
          }`}
        style={{ perspective: 1350 }}
      >
        {items.map((item, idx) => {
          const offset = idx - centerIndex;
          const abs = Math.abs(offset);
          if (abs > 3) return null;

          const isCenter = offset === 0;
          const x = isCenter ? 0 : Math.sign(offset) * (coverSpreadBase + (abs - 1) * coverSpreadStep);
          const rotateY = isCenter ? 0 : offset > 0 ? -46 : 46;
          const scale = isCenter ? 1 : Math.max(0.66, 0.82 - (abs - 1) * 0.08);
          const opacity = isCenter ? 1 : Math.max(0.24, 0.72 - (abs - 1) * 0.24);
          const zIndex = 30 - abs * 5;
          const imgSrc = resolvedCovers[idx];
          const itemHasVideo = Boolean(
            item.youtubeId || item.videoUrl || item.sourceType === 'youtube' || item.id.startsWith('yt_')
          );

          return (
            <motion.button
              key={item.id}
              type="button"
              onClick={() => {
                if (isCenter) onPlayItem?.(item, idx);
                else goTo(idx);
              }}
              initial={false}
              animate={{ x, rotateY, scale, opacity }}
              transition={IOS_SPRING.snappy}
              style={{ zIndex, transformStyle: 'preserve-3d' }}
              aria-label={isCenter ? `Reproducir ${item.title}` : `Centrar ${item.title}`}
              className={`absolute rounded-[24px] focus:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer group ${isOverlay && !showLyricsSplit
                ? 'w-[215px] h-[215px] sm:w-[272px] sm:h-[272px]'
                : 'w-[184px] h-[184px] sm:w-[224px] sm:h-[224px]'
                }`}
            >
              {isCenter && (
                <div
                  ref={haloRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-4 rounded-[34px] transition-opacity duration-500"
                  style={{
                    background: `radial-gradient(circle, ${item.accent}55 0%, transparent 68%)`,
                    opacity: isPlaying && isCurrentActive ? 0.42 : 0.18,
                    willChange: 'transform, opacity',
                  }}
                />
              )}

              {isCenter && (
                <div
                  ref={vinylRef}
                  aria-hidden="true"
                  className={`pointer-events-none hidden sm:flex absolute inset-[5%] rounded-full items-center justify-center transition-[transform,opacity] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] ${isPlaying && isCurrentActive ? 'opacity-95' : 'opacity-0'
                    }`}
                  style={{
                    transform: isPlaying && isCurrentActive ? 'translate3d(26%, 0, -24px)' : 'translate3d(0%, 0, -24px)',
                    background:
                      'repeating-radial-gradient(circle at center, #0e1015 0px, #0e1015 2px, #171a22 2.5px, #0c0e13 4px)',
                    boxShadow: '0 18px 42px rgba(0,0,0,0.75), inset 0 0 0 1px rgba(255,255,255,0.12)',
                    willChange: 'transform',
                  }}
                >
                  <div
                    className="w-[34%] h-[34%] rounded-full border border-white/25 overflow-hidden relative flex items-center justify-center"
                    style={{ background: item.accent }}
                  >
                    <img src={imgSrc} alt="" draggable={false} className="w-full h-full object-cover opacity-85" />
                    <span className="absolute w-3 h-3 rounded-full bg-[#06080d] border border-white/30" />
                  </div>
                </div>
              )}

              <div
                className="relative w-full h-full rounded-[24px] overflow-hidden border shadow-[0_28px_68px_-14px_rgba(0,0,0,0.88)]"
                style={{
                  borderColor: isCenter ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.12)',
                }}
              >
                <img
                  src={imgSrc}
                  alt={item.title}
                  draggable={false}
                  className="w-full h-full object-cover select-none pointer-events-none"
                />

                {!item.coverUrl && (
                  <div className="absolute inset-0 p-5 flex flex-col justify-between text-left pointer-events-none">
                    <span className="font-mono text-[10px] tracking-[0.16em] uppercase text-white/75">
                      {item.subtitle || 'AURA3D'}
                    </span>
                    <div>
                      <div className="font-aesthetic text-[22px] sm:text-[26px] leading-[0.98] text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.65)]">
                        {item.title}
                      </div>
                      <div className="font-editorial-serif italic text-[15px] text-white/80 mt-0.5">
                        {item.artist}
                      </div>
                    </div>
                  </div>
                )}

                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(150deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.02) 40%, rgba(0,0,0,0.28) 100%)',
                  }}
                />

                {/* Insignia de fuente: Spotify o Video HD */}
                {isCenter && item.sourceType === 'spotify' && (
                  <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/60 border border-white/15 flex items-center gap-1.5 text-[10px] font-semibold text-white">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954]" />
                    <span>Spotify</span>
                  </div>
                )}
                {isCenter && itemHasVideo && (
                  <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/60 border border-white/20 flex items-center gap-1 text-[10px] font-mono font-semibold text-white">
                    <Film className="w-3 h-3" />
                    <span>HD</span>
                  </div>
                )}

                {isCenter && !isOverlay && (
                  <div className="absolute bottom-3.5 right-3.5 w-11 h-11 rounded-full bg-white text-[#05080f] flex items-center justify-center shadow-[0_10px_28px_rgba(0,0,0,0.55)] transition-transform duration-200 group-hover:scale-105 group-active:scale-95">
                    {isCurrentActive && isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current translate-x-0.5" />
                    )}
                  </div>
                )}
              </div>

              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-0 right-0 top-[calc(100%+7px)] h-[54px] rounded-[24px] overflow-hidden opacity-24"
                style={{
                  transform: 'scaleY(-1)',
                  maskImage: 'linear-gradient(to top, rgba(0,0,0,0.75), transparent 82%)',
                  WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.75), transparent 82%)',
                }}
              >
                <img src={imgSrc} alt="" draggable={false} className="w-full h-full object-cover" />
              </div>
            </motion.button>
          );
        })}
      </motion.div>

      {/* Metadatos Editoriales en Negrita + Espectro Líquido */}
      <div className="relative z-20 mt-3 flex flex-col items-center text-center px-4 max-w-[660px] w-full">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={centeredItem.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={IOS_SPRING.snappy}
            className="w-full"
          >
            <h3 className="font-aesthetic text-[24px] sm:text-[32px] leading-[1.06] text-white tracking-[-0.035em] drop-shadow-[0_6px_24px_rgba(0,0,0,0.65)] truncate">
              {centeredItem.title}
            </h3>
            <p className="font-editorial-serif italic text-[18px] sm:text-[21px] text-white/75 mt-1 truncate">
              {centeredItem.artist}
            </p>
          </motion.div>
        </AnimatePresence>

        {/* Línea cinética única cuando está en modo Pure Flow o Embedded */}
        {(!isOverlay || !showLyricsSplit) && (
          <div className="mt-3 min-h-[32px] flex items-center justify-center">
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={`solo-lyric-${effectiveLyricIndex}-${activeLineText}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={IOS_SPRING.snappy}
                className="font-aesthetic text-[16px] sm:text-[20px] text-white/90 tracking-[-0.02em] drop-shadow-[0_4px_18px_rgba(0,0,0,0.7)]"
              >
                {activeLineText}
              </motion.p>
            </AnimatePresence>
          </div>
        )}

        <div className="mt-3">
          <MinimalFlowSpectrum
            active={isPlaying && isCurrentActive}
            accent={centeredItem.accent}
            getSignal={getSignal}
          />
        </div>
      </div>
    </div>
  );

  // Columna de letras sincronizadas en modo Split
  const lyricsColumn = (
    <div className="relative z-20 flex flex-col justify-center h-[280px] lg:h-[480px] w-full max-w-[520px] mx-auto px-4 sm:px-6 overflow-hidden">
      <div
        className="h-full overflow-y-auto scrollbar-none py-20 flex flex-col gap-5"
        style={{
          maskImage: 'linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%)',
        }}
      >
        {displayLyrics.map((line, i) => {
          const isActive = i === effectiveLyricIndex;
          const isPast = i < effectiveLyricIndex;
          return (
            <button
              key={`${i}-${line.text}`}
              ref={isActive ? activeLyricRef : undefined}
              type="button"
              onClick={() => {
                if (hasRealLyrics && onSeekLyric) onSeekLyric(line.time);
                else setDemoLineIdx(i);
              }}
              className={`text-left cursor-pointer transition-[opacity,transform,color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] origin-left ${isActive
                ? 'font-aesthetic text-[26px] sm:text-[34px] leading-[1.12] text-white scale-[1.02] opacity-100 drop-shadow-[0_6px_24px_rgba(0,0,0,0.65)]'
                : isPast
                  ? 'font-aesthetic text-[20px] sm:text-[24px] leading-[1.18] text-white/30 hover:text-white/60 scale-100'
                  : 'font-aesthetic text-[20px] sm:text-[24px] leading-[1.18] text-white/46 hover:text-white/75 scale-100'
                }`}
            >
              {line.text}
            </button>
          );
        })}
      </div>
    </div>
  );

  // MODO EMBEDDED (Landing)
  if (!isOverlay) {
    if (transparentBg) {
      return (
        <div
          onWheel={handleWheel}
          className="relative w-full select-none flex flex-col justify-center"
        >
          {carouselStage}
        </div>
      );
    }

    return (
      <div
        onWheel={handleWheel}
        className="relative w-full rounded-[26px] overflow-hidden select-none min-h-[470px] sm:min-h-[520px] flex flex-col justify-center py-8"
      >
        <CoverFlowKawarpBackdrop
          coverUrl={centeredCoverUri}
          coverKey={centeredItem.id}
          primaryColor={centeredItem.accent}
          secondaryColor={centeredItem.secondary}
          isPlaying={isPlaying}
          getSignal={getSignal}
        />
        <div className="relative z-10 w-full">{carouselStage}</div>
      </div>
    );
  }

  // MODO OVERLAY: Visualizador Completo Fullscreen con Gases Difuminados + Spotify Playlists + Video HD + Letras en Zona Segura
  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        onWheel={handleWheel}
        role="dialog"
        aria-modal="true"
        aria-label="Cover Flow Visualizer"
        className="fixed inset-0 z-[55] flex flex-col justify-between overflow-hidden select-none pointer-events-auto"
      >
        {/* Fondo Kawarp líquido fundiendo la portada del álbum seleccionado */}
        <CoverFlowKawarpBackdrop
          coverUrl={centeredCoverUri}
          coverKey={centeredItem.id}
          primaryColor={centeredItem.accent}
          secondaryColor={centeredItem.secondary}
          isPlaying={isPlaying}
          getSignal={getSignal}
        />

        {/* Gases difuminados contorneando los 4 bordes de la pantalla cuando se detecta música */}
        <PerimeterGasContourLayer
          active={isPlaying}
          primaryColor={centeredItem.accent}
          secondaryColor={centeredItem.secondary}
          accentColor="#ffffff"
          intensity={showVideoStage ? 0.92 : 1.05}
          zIndexClass="z-[15]"
          getSignal={getSignal}
        />

        {/* Barra superior iOS Liquid Minimalista + Selector de Playlist de Spotify */}
        <div className="relative z-[65] flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-8 pt-4 sm:pt-6">
          <div className="flex items-center gap-2 min-w-0">
            <div className="ios-glass-chrome rounded-full px-3.5 py-1.5 flex items-center gap-2.5 min-w-0">
              <Disc3 className="w-4 h-4 text-white/90 shrink-0" />
              <span className="font-aesthetic text-[14.5px] tracking-[-0.02em] text-white whitespace-nowrap">
                Cover Flow
              </span>
              <span className="text-white/25 hidden sm:inline">·</span>
              {sourceInfo?.isSpotifyActive ? (
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#1DB954] whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954]" />
                  Spotify en vivo
                </span>
              ) : sourceInfo?.isSpotifyConnected ? (
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-white/75 whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954]" />
                  Spotify conectado
                </span>
              ) : sourceInfo?.onConnectSpotify ? (
                <button
                  type="button"
                  onClick={sourceInfo.onConnectSpotify}
                  className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-white/80 hover:text-[#1DB954] transition-colors cursor-pointer whitespace-nowrap"
                  title="Conectar Spotify para sincronizar tus playlists y portada en vivo"
                >
                  <Radio className="w-3.5 h-3.5 text-[#1DB954]" />
                  <span className="hidden sm:inline">Conectar Spotify</span>
                </button>
              ) : (
                <span className="font-mono text-[11px] text-white/55 tabular-nums">
                  {String(centerIndex + 1).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
                </span>
              )}
            </div>

            {/* Selector de Playlist de Spotify en vivo */}
            {sourceInfo?.isSpotifyConnected && sourceInfo.playlists && sourceInfo.playlists.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setPlaylistMenuOpen((v) => !v)}
                  className={`h-9 px-3.5 rounded-full flex items-center gap-1.5 text-[12px] font-semibold transition-colors cursor-pointer ios-press ${
                    playlistMenuOpen
                      ? 'bg-white text-[#05080f]'
                      : 'ios-glass-chrome text-white/85 hover:text-white'
                  }`}
                >
                  <ListMusic className="w-3.5 h-3.5 shrink-0" />
                  <span className="max-w-[120px] sm:max-w-[170px] truncate">
                    {sourceInfo.activePlaylistName || 'Cola Spotify'}
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${playlistMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {playlistMenuOpen && (
                  <div className="absolute left-0 top-full mt-2 w-[270px] max-h-[320px] overflow-y-auto custom-scrollbar ios-glass-sheet rounded-[22px] p-2.5 z-[75] flex flex-col gap-1 text-white">
                    <button
                      type="button"
                      onClick={() => {
                        sourceInfo.onSelectPlaylist?.(null);
                        setPlaylistMenuOpen(false);
                      }}
                      className={`w-full px-3 py-2 rounded-xl text-left text-[12px] font-semibold flex items-center justify-between cursor-pointer transition-colors ${
                        !sourceInfo.activePlaylistId
                          ? 'bg-white text-[#05080f]'
                          : 'hover:bg-white/[0.08] text-white/85'
                      }`}
                    >
                      <span>Cola en vivo de Spotify</span>
                      <span className="text-[10px] font-mono opacity-65">AUTO</span>
                    </button>

                    <div className="h-px bg-white/[0.08] my-1" />

                    {sourceInfo.playlists.map((pl) => {
                      const selected = sourceInfo.activePlaylistId === pl.id;
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => {
                            sourceInfo.onSelectPlaylist?.(pl.id);
                            setPlaylistMenuOpen(false);
                          }}
                          className={`w-full px-2.5 py-2 rounded-xl text-left flex items-center gap-2.5 cursor-pointer transition-colors ${
                            selected ? 'bg-white text-[#05080f]' : 'hover:bg-white/[0.08] text-white/85'
                          }`}
                        >
                          {pl.coverUrl ? (
                            <img src={pl.coverUrl} alt="" className="w-7 h-7 rounded-lg object-cover shrink-0" />
                          ) : (
                            <div className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                              <ListMusic className="w-3.5 h-3.5" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-[12px] font-semibold truncate leading-tight">{pl.name}</div>
                            <div className={`text-[10.5px] font-mono ${selected ? 'text-[#05080f]/65' : 'text-white/50'}`}>
                              {pl.total} canciones
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Controles derechos: Flow / Letras / Video HD + Salir */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="ios-glass-chrome rounded-full p-1">
              <IOSSegmentedControl
                options={viewOptions}
                value={viewMode}
                onChange={setViewMode}
                layoutId="coverflow-view-mode"
                ariaLabel="Modo de vista Cover Flow"
                className={`!bg-transparent !border-0 !p-0 !shadow-none ${
                  hasVideo ? 'w-[244px] sm:w-[276px]' : 'w-[164px] sm:w-[190px]'
                }`}
              />
            </div>

            {showVideoStage && (
              <button
                type="button"
                onClick={() => setShowVideoLyrics((v) => !v)}
                aria-pressed={showVideoLyrics}
                className={`h-10 px-3 rounded-full flex items-center gap-1.5 text-[12px] font-semibold cursor-pointer ios-press ${
                  showVideoLyrics
                    ? 'bg-white text-[#05080f]'
                    : 'ios-glass-chrome text-white/80 hover:text-white'
                }`}
                title="Mostrar u ocultar letras sobre el video (L)"
              >
                {showVideoLyrics ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">Letras</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Salir de Cover Flow"
              className="w-10 h-10 rounded-full ios-glass-chrome flex items-center justify-center text-white/85 hover:text-white cursor-pointer ios-press"
              title="Salir (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Escenario principal: Video HD con Letras Responsivas OR Pure Flow / Split Letras */}
        {showVideoStage ? (
          <div className="relative z-20 flex-1 min-h-0 w-full max-w-[1220px] mx-auto px-4 sm:px-8 py-3 flex items-center justify-center">
            <div className="relative w-full max-h-full aspect-video rounded-[26px] overflow-hidden border border-white/[0.18] shadow-[0_32px_90px_-16px_rgba(0,0,0,0.92)] bg-black">
              {hasYouTubeVideo ? (
                <GlobalYouTubePlayer
                  showVideoInPlayer={true}
                  interactive={true}
                  className="w-full h-full"
                  borderRadius="24px"
                  zIndex={58}
                />
              ) : hasNativeVideo && centeredItem.videoUrl ? (
                <NativeCoverVideo
                  src={centeredItem.videoUrl}
                  isPlaying={isPlaying}
                  currentTime={currentTime}
                />
              ) : null}
            </div>

            {/* Zona segura responsiva para Letras superpuestas sobre Video HD (tercio inferior, nunca tapa el centro) */}
            {showVideoLyrics && (
              <div
                aria-live="polite"
                className="pointer-events-none fixed left-4 right-4 sm:left-10 sm:right-auto bottom-[118px] sm:bottom-[128px] sm:max-w-[580px] z-[64] flex flex-col items-center sm:items-start text-center sm:text-left"
              >
                <div className="px-4 sm:px-5 py-2.5 sm:py-3 rounded-[22px] bg-black/55 border border-white/[0.14] shadow-[0_14px_40px_rgba(0,0,0,0.75)] max-w-full">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.p
                      key={`video-lyric-${effectiveLyricIndex}-${activeLineText}`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={IOS_SPRING.snappy}
                      className="font-aesthetic text-[19px] sm:text-[26px] leading-[1.15] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]"
                    >
                      {activeLineText}
                    </motion.p>
                  </AnimatePresence>
                  {nextLineText && (
                    <p className="font-editorial-serif italic text-[14px] sm:text-[17px] text-white/62 mt-1 truncate">
                      {nextLineText}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div
            className={`relative z-20 flex-1 min-h-0 w-full max-w-[1400px] mx-auto px-4 sm:px-8 flex items-center justify-center ${
              showLyricsSplit ? 'grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-8' : ''
            }`}
          >
            <div className={showLyricsSplit ? 'lg:col-span-7 flex items-center justify-center' : 'w-full'}>
              {carouselStage}
            </div>
            {showLyricsSplit && <div className="lg:col-span-5">{lyricsColumn}</div>}
          </div>
        )}

        {/* Deck de Transporte Minimalista iOS Liquid Glass */}
        <div className="relative z-[65] pb-5 sm:pb-7 px-4 flex flex-col items-center gap-2">
          <div className="ios-glass-chrome rounded-full px-4 sm:px-5 py-2.5 w-full max-w-[460px] flex flex-col gap-2">
            {duration > 0 && (
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[10.5px] tabular-nums text-white/55 w-9 text-right">
                  {formatClock(currentTime)}
                </span>
                <button
                  type="button"
                  aria-label="Posición de reproducción"
                  onClick={(e) => {
                    if (!onSeekTime || duration <= 0) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                    onSeekTime(pct * duration);
                  }}
                  className="relative flex-1 h-4 flex items-center cursor-pointer group"
                >
                  <span className="w-full h-[3px] rounded-full bg-white/18 overflow-hidden block">
                    <span
                      className="block h-full rounded-full bg-white transition-[width] duration-150"
                      style={{ width: `${progressPct}%` }}
                    />
                  </span>
                </button>
                <span className="font-mono text-[10.5px] tabular-nums text-white/55 w-9">
                  {formatClock(duration)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-[10.5px] tabular-nums text-white/50 min-w-[54px]">
                {String(centerIndex + 1).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
              </span>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handlePrevTransport}
                  aria-label="Canción anterior"
                  className="w-10 h-10 rounded-full ios-glass-tile flex items-center justify-center text-white/80 hover:text-white cursor-pointer ios-press"
                >
                  <SkipBack className="w-4 h-4 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={() => onPlayItem?.(centeredItem, centerIndex)}
                  aria-label={isCurrentActive && isPlaying ? 'Pausar' : 'Reproducir'}
                  className="w-11 h-11 rounded-full bg-white text-[#05080f] flex items-center justify-center shadow-[0_8px_22px_rgba(0,0,0,0.45)] cursor-pointer ios-press"
                >
                  {isCurrentActive && isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current translate-x-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleNextTransport}
                  aria-label="Siguiente canción"
                  className="w-10 h-10 rounded-full ios-glass-tile flex items-center justify-center text-white/80 hover:text-white cursor-pointer ios-press"
                >
                  <SkipForward className="w-4 h-4 fill-current" />
                </button>
              </div>

              <span className="font-mono text-[10px] text-white/50 text-right min-w-[54px] truncate">
                {showVideoStage ? 'HD VIDEO' : centeredItem.subtitle || (sourceInfo?.isSpotifyActive ? 'SPOTIFY' : 'FLOW')}
              </span>
            </div>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};

export default CoverFlowCarousel;
