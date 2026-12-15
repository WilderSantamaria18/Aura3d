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
  RefreshCw,
  Loader2,
  Check,
  Music2,
} from 'lucide-react';
import { AudioEngine } from '../../services/audioEngine';
import { positionClock } from '../../services/playbackClock';
import { usePlaybackLoop } from '../../hooks/usePlaybackLoop';
import { IOS_SPRING, IOS_EASE, iosPopoverVariants } from '../../motion/iosSprings';
import { CoverFlowKawarpBackdrop } from './CoverFlowKawarpBackdrop';
import { GlobalYouTubePlayer } from './GlobalYouTubePlayer';
import { useYouTubePillarbox } from '../../services/videoPillarboxService';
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
  activeMusicPlatform?: 'youtube' | 'spotify';
  isSpotifyYouTubeFallback?: boolean;
  onConnectSpotify?: () => void;
  playlists?: SpotifyPlaylistSummary[];
  activePlaylistId?: string | null;
  activePlaylistName?: string | null;
  isLoadingPlaylists?: boolean;
  isLoadingPlaylistTracks?: boolean;
  onSelectPlaylist?: (playlistId: string | null) => void;
  onRefreshPlaylists?: () => void;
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
  useEffect(() => {
    propsRef.current = { active, accent, getSignal };
  }, [active, accent, getSignal]);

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
          return { bass: f.bass, mids: f.mids, treble: f.highs, energy: f.energy, raw: f.raw };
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
 * Barra de progreso aislada para Cover Flow: lee de PositionClock vía usePlaybackLoop
 * escribiendo directamente en el DOM (0 re-renders de React por tick en la escena 3D y la cola).
 */
const CoverFlowTimelineBar: React.FC<{
  duration: number;
  isPlaying: boolean;
  controlledCurrentTime?: number;
  onSeekTime?: (time: number) => void;
}> = React.memo(({ duration, isPlaying, controlledCurrentTime, onSeekTime }) => {
  const timeLabelRef = useRef<HTMLSpanElement | null>(null);
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const lastSecRef = useRef(-1);

  const paint = useCallback(
    (t: number, d: number) => {
      const safeDur = d > 0 ? d : duration;
      const pct = safeDur > 0 ? Math.min(100, Math.max(0, (t / safeDur) * 100)) : 0;
      if (fillRef.current) {
        fillRef.current.style.width = `${pct.toFixed(2)}%`;
      }
      const sec = Math.floor(Math.max(0, t));
      if (sec !== lastSecRef.current && timeLabelRef.current) {
        lastSecRef.current = sec;
        timeLabelRef.current.textContent = formatClock(t);
      }
    },
    [duration]
  );

  usePlaybackLoop(
    (t, d) => {
      if (typeof controlledCurrentTime === 'number') return;
      paint(t, d || duration);
    },
    isPlaying && typeof controlledCurrentTime !== 'number',
    20
  );

  useEffect(() => {
    if (typeof controlledCurrentTime === 'number') {
      paint(controlledCurrentTime, duration);
    }
  }, [controlledCurrentTime, duration, paint]);

  if (duration <= 0) return null;

  return (
    <div className="flex items-center gap-2.5">
      <span
        ref={timeLabelRef}
        className="font-mono text-[10.5px] tabular-nums text-white/60 w-9 text-right"
      >
        {formatClock(typeof controlledCurrentTime === 'number' ? controlledCurrentTime : positionClock.nowSeconds())}
      </span>
      <button
        type="button"
        aria-label="Posición de reproducción"
        onClick={(e) => {
          if (!onSeekTime || duration <= 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
          const target = pct * duration;
          paint(target, duration);
          onSeekTime(target);
        }}
        className="relative flex-1 h-4 flex items-center cursor-pointer group"
      >
        <span className="w-full h-[3.5px] rounded-full bg-white/18 overflow-hidden block">
          <span
            ref={fillRef}
            className="block h-full rounded-full bg-white"
            style={{ width: '0%' }}
          />
        </span>
      </button>
      <span className="font-mono text-[10.5px] tabular-nums text-white/60 w-9">
        {formatClock(duration)}
      </span>
    </div>
  );
});

/**
 * Reproductor nativo HD sincronizado para archivos de video locales dentro de Cover Flow
 */
const NativeCoverVideo: React.FC<{
  src: string;
  isPlaying: boolean;
  currentTime?: number;
}> = ({ src, isPlaying, currentTime }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (isPlaying) void v.play().catch(() => undefined);
    else v.pause();
  }, [isPlaying, src]);

  useEffect(() => {
    const syncVideo = () => {
      const v = videoRef.current;
      const target = typeof currentTime === 'number' ? currentTime : positionClock.nowSeconds();
      if (!v || !Number.isFinite(target)) return;
      if (Math.abs(v.currentTime - target) > 0.6) {
        v.currentTime = target;
      }
    };
    syncVideo();
    if (typeof currentTime === 'number') return;
    const timer = window.setInterval(syncVideo, 500);
    return () => window.clearInterval(timer);
  }, [currentTime, isPlaying, src]);

  return (
    <video
      ref={videoRef}
      src={src}
      muted
      playsInline
      loop
      className="w-full h-full object-cover"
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
  currentTime,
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
    const idx = items.findIndex((it) => it.id === activeId || it.spotifyUri === activeId);
    return idx >= 0 ? idx : 0;
  }, [items, activeId]);

  const [manualIndex, setManualIndex] = useState<number | null>(null);
  const [navDir, setNavDir] = useState<1 | -1>(1);
  const lastActiveIdRef = useRef<string | null | undefined>(activeId);
  const lastCenterIdxRef = useRef<number>(initialIndex);
  const lastPlaylistIdRef = useRef<string | null | undefined>(sourceInfo?.activePlaylistId);

  // Sincronización limpia en efecto (sin setState durante render) cuando cambia la canción activa o la playlist
  useEffect(() => {
    const playlistChanged = lastPlaylistIdRef.current !== sourceInfo?.activePlaylistId;
    const activeChanged = lastActiveIdRef.current !== activeId;

    if (playlistChanged) {
      lastPlaylistIdRef.current = sourceInfo?.activePlaylistId;
      const matchIdx = activeId
        ? items.findIndex((it) => it.id === activeId || it.spotifyUri === activeId)
        : -1;
      const nextIdx = matchIdx >= 0 ? matchIdx : 0;
      setManualIndex(matchIdx >= 0 ? null : 0);
      setNavDir(1);
      lastCenterIdxRef.current = nextIdx;
    }

    if (activeChanged) {
      lastActiveIdRef.current = activeId;
      const nextIdx = activeId
        ? items.findIndex((it) => it.id === activeId || it.spotifyUri === activeId)
        : -1;
      const resolvedNext = nextIdx >= 0 ? nextIdx : 0;
      if (resolvedNext !== lastCenterIdxRef.current) {
        setNavDir(resolvedNext > lastCenterIdxRef.current ? 1 : -1);
        lastCenterIdxRef.current = resolvedNext;
      }
      setManualIndex(null);
    }
  }, [activeId, sourceInfo?.activePlaylistId, items]);

  const centerIndex = useMemo(() => {
    if (items.length === 0) return 0;
    if (manualIndex !== null) {
      return Math.max(0, Math.min(items.length - 1, manualIndex));
    }
    return Math.max(0, Math.min(items.length - 1, initialIndex));
  }, [manualIndex, initialIndex, items.length]);

  const [viewMode, setViewMode] = useState<CoverFlowViewMode>(variant === 'overlay' ? 'lyrics' : 'flow');
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const [playlistDrawerOpen, setPlaylistDrawerOpen] = useState(false);
  const [failedCovers, setFailedCovers] = useState<Record<string, true>>({});
  const [demoLineIdx, setDemoLineIdx] = useState(0);
  const wheelLockRef = useRef(0);
  const lyricsScrollerRef = useRef<HTMLDivElement | null>(null);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const haloSecondaryRef = useRef<HTMLDivElement | null>(null);
  const vinylSpinRef = useRef<HTMLDivElement | null>(null);
  const coverPulseRef = useRef<HTMLDivElement | null>(null);
  const coverSheenRef = useRef<HTMLDivElement | null>(null);
  const vinylAngleRef = useRef(0);
  const vinylVelocityRef = useRef(0);

  const resolvedCovers = useMemo(
    () =>
      items.map((it, idx) =>
        it.coverUrl && !failedCovers[it.coverUrl] ? it.coverUrl : buildEditorialCoverUri(it, idx)
      ),
    [items, failedCovers]
  );

  const handleCoverError = useCallback((url?: string) => {
    if (!url || url.startsWith('data:')) return;
    setFailedCovers((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  const clampIndex = useCallback(
    (next: number) => Math.max(0, Math.min(items.length - 1, next)),
    [items.length]
  );

  const goTo = useCallback(
    (next: number) => {
      const clamped = clampIndex(next);
      if (clamped !== centerIndex) {
        setNavDir(clamped > centerIndex ? 1 : -1);
        lastCenterIdxRef.current = clamped;
      }
      setManualIndex(clamped);
      setDemoLineIdx(0);
      const item = items[clamped];
      if (item) onSelectCenter?.(item, clamped);
    },
    [clampIndex, centerIndex, items, onSelectCenter]
  );

  const centeredItem = items[centerIndex] || items[0];
  const centeredCoverUri = resolvedCovers[centerIndex] || resolvedCovers[0];
  // `activeId` llega como clave canónica (spotifyUri || id): la pista de Spotify en curso puede tener un
  // `id` interno distinto al de la cola, así que se compara también por URI.
  const isCurrentActive = centeredItem
    ? Boolean(activeId) && (centeredItem.id === activeId || centeredItem.spotifyUri === activeId)
    : false;

  const hasYouTubeVideo = Boolean(
    isCurrentActive &&
    (centeredItem?.youtubeId || centeredItem?.sourceType === 'youtube' || centeredItem?.id?.startsWith('yt_'))
  );
  const hasNativeVideo = Boolean(isCurrentActive && centeredItem?.videoUrl);
  const hasVideo = hasYouTubeVideo || hasNativeVideo;

  const centeredYtId =
    centeredItem?.youtubeId ||
    (centeredItem?.id?.startsWith('yt_') ? centeredItem.id.replace(/^yt_/, '') : undefined);
  const effectiveViewMode: CoverFlowViewMode = viewMode === 'video' && !hasVideo ? 'lyrics' : viewMode;
  const showLyricsSplit = effectiveViewMode === 'lyrics';
  const showVideoStage = variant === 'overlay' && effectiveViewMode === 'video' && hasVideo;
  const pillarbox = useYouTubePillarbox(showVideoStage && hasYouTubeVideo ? centeredYtId : null);
  const [uncropCoverFlowId, setUncropCoverFlowId] = useState<string | null>(null);
  const isCroppedSquare = Boolean(
    pillarbox.isPillarboxed && centeredYtId && uncropCoverFlowId !== centeredYtId
  );

  useEffect(() => {
    if (!showVideoStage) return;
    const t = window.setTimeout(() => {
      window.dispatchEvent(new Event('aura:sync-yt-slot'));
    }, 60);
    return () => window.clearTimeout(t);
  }, [showVideoStage, isCroppedSquare, pillarbox.cropScaleX]);

  // Pulso orgánico de doble aura + giro continuo del vinilo con inercia real al pausar (GPU-only)
  useEffect(() => {
    if (showVideoStage) return;
    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const shouldSpin = isPlaying && isCurrentActive;
    if (!shouldSpin && vinylVelocityRef.current < 0.8) {
      if (haloRef.current) {
        haloRef.current.style.transform = 'scale(1)';
        haloRef.current.style.opacity = '0.26';
      }
      if (haloSecondaryRef.current) {
        haloSecondaryRef.current.style.transform = 'scale(1) rotate(0deg)';
        haloSecondaryRef.current.style.opacity = '0.16';
      }
      if (coverPulseRef.current && !coverPulseRef.current.dataset.tilting) {
        coverPulseRef.current.style.transform = 'perspective(900px) scale(1)';
      }
      return;
    }

    let rafId = 0;
    let smoothEnergy = 0;
    let smoothMids = 0;
    let phase = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      let targetEnergy = 0;
      let targetMids = 0;
      if (shouldSpin) {
        const sig = getSignal
          ? getSignal()
          : (() => {
              const f = AudioEngine.getInstance().getFrequencyData();
              return { bass: f.bass, mids: f.mids, treble: f.highs, energy: f.energy };
            })();
        targetEnergy = Math.min(1, sig.bass * 0.65 + sig.energy * 0.45);
        targetMids = Math.min(1, sig.mids * 0.75 + sig.treble * 0.35);
      }

      smoothEnergy += (targetEnergy - smoothEnergy) * Math.min(1, dt * (shouldSpin ? 9.5 : 5.5));
      smoothMids += (targetMids - smoothMids) * Math.min(1, dt * (shouldSpin ? 7.5 : 4.5));
      phase += dt * (0.9 + smoothMids * 1.4);

      // Inercia física real del plato de vinilo: acelera con suavidad y frena progresivamente
      const targetVelocity = shouldSpin ? 42 + smoothEnergy * 34 : 0;
      vinylVelocityRef.current += (targetVelocity - vinylVelocityRef.current) * Math.min(1, dt * (shouldSpin ? 4.2 : 3.2));

      if (haloRef.current) {
        const s = 1 + smoothEnergy * 0.16;
        const tx = Math.cos(phase * 0.7) * (2 + smoothEnergy * 5);
        const ty = Math.sin(phase * 0.6) * (2 + smoothEnergy * 4);
        haloRef.current.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${s.toFixed(3)})`;
        haloRef.current.style.opacity = (0.28 + smoothEnergy * 0.48).toFixed(3);
      }

      if (haloSecondaryRef.current) {
        const s2 = 1.04 + smoothMids * 0.18;
        const rot = Math.sin(phase * 0.45) * 14;
        haloSecondaryRef.current.style.transform = `scale(${s2.toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;
        haloSecondaryRef.current.style.opacity = (0.16 + smoothMids * 0.34).toFixed(3);
      }

      if (coverPulseRef.current && !coverPulseRef.current.dataset.tilting) {
        const cs = 1 + smoothEnergy * 0.03;
        const microTilt = Math.sin(phase * 0.5) * smoothEnergy * 1.1;
        coverPulseRef.current.style.transform = `perspective(900px) rotateZ(${microTilt.toFixed(2)}deg) scale(${cs.toFixed(4)})`;
      }

      if (vinylSpinRef.current && vinylVelocityRef.current > 0.25) {
        vinylAngleRef.current = (vinylAngleRef.current + dt * vinylVelocityRef.current) % 36000;
        vinylSpinRef.current.style.transform = `rotate(${vinylAngleRef.current.toFixed(2)}deg)`;
      }

      // Pause-on-Idle una vez disipada la inercia
      if (!shouldSpin && vinylVelocityRef.current < 0.4 && smoothEnergy < 0.005) {
        vinylVelocityRef.current = 0;
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, isCurrentActive, showVideoStage, getSignal, centeredItem?.id]);

  const handleCenterPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const card = coverPulseRef.current;
    if (!card) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    card.dataset.tilting = '1';
    card.style.transform = `perspective(900px) rotateY(${(nx * 9).toFixed(2)}deg) rotateX(${(-ny * 9).toFixed(2)}deg) scale(1.025)`;
    if (coverSheenRef.current) {
      const gx = (50 + nx * 34).toFixed(1);
      const gy = (28 + ny * 32).toFixed(1);
      coverSheenRef.current.style.background = `radial-gradient(circle 125% at ${gx}% ${gy}%, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.05) 38%, rgba(0,0,0,0.22) 100%)`;
    }
  }, []);

  const handleCenterPointerLeave = useCallback(() => {
    const card = coverPulseRef.current;
    if (card) {
      delete card.dataset.tilting;
      card.style.transform = 'perspective(900px) scale(1)';
    }
    if (coverSheenRef.current) {
      coverSheenRef.current.style.background =
        'linear-gradient(150deg, rgba(255,255,255,0.20) 0%, rgba(255,255,255,0.02) 38%, rgba(0,0,0,0.24) 100%)';
    }
  }, []);

  const fallbackDemoLines = useMemo(() => {
    if (centeredItem?.demoLyrics?.length) return centeredItem.demoLyrics;
    return [
      centeredItem?.title || '',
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

  // Auto-centrado contenido dentro del scroller de letras (nunca mueve el viewport exterior)
  useEffect(() => {
    if (!showLyricsSplit) return;
    const scroller = lyricsScrollerRef.current;
    const activeEl = activeLyricRef.current;
    if (!scroller || !activeEl) return;
    const targetTop =
      activeEl.offsetTop - scroller.clientHeight * 0.42 + activeEl.offsetHeight * 0.5;
    scroller.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, [activeLyricIndex, demoLineIdx, showLyricsSplit, centeredItem?.id]);

  useEffect(() => {
    if (variant !== 'overlay') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (playlistDrawerOpen) setPlaylistDrawerOpen(false);
        else if (playlistMenuOpen) setPlaylistMenuOpen(false);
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
        if (viewMode !== 'video') {
          setViewMode((m) => (m === 'lyrics' ? 'flow' : 'lyrics'));
        }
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
    playlistDrawerOpen,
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
  const effectiveLyricIndex = hasRealLyrics ? activeLyricIndex : demoLineIdx;
  const activeLineText = displayLyrics[effectiveLyricIndex]?.text || centeredItem.title;

  const isOverlay = variant === 'overlay';
  const coverSpreadBase = isOverlay && !showLyricsSplit ? 184 : 140;
  const coverSpreadStep = isOverlay && !showLyricsSplit ? 92 : 74;
  // Progreso delegado a CoverFlowTimelineBar para evitar re-renders por segundo en el carrusel 3D y la cola

  const handlePrevTransport = () => {
    setNavDir(-1);
    const hasSelectedPlaylist = Boolean(sourceInfo?.activePlaylistId);
    if ((hasSelectedPlaylist || manualIndex !== null || !sourceInfo?.isSpotifyActive) && centerIndex > 0) {
      const targetIdx = centerIndex - 1;
      goTo(targetIdx);
      const prevItem = items[targetIdx];
      if (prevItem) onPlayItem?.(prevItem, targetIdx);
    } else if (sourceInfo?.isSpotifyActive && onSkipPrev) {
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
    setNavDir(1);
    const hasSelectedPlaylist = Boolean(sourceInfo?.activePlaylistId);
    if ((hasSelectedPlaylist || manualIndex !== null || !sourceInfo?.isSpotifyActive) && centerIndex < items.length - 1) {
      const targetIdx = centerIndex + 1;
      goTo(targetIdx);
      const nextItem = items[targetIdx];
      if (nextItem) onPlayItem?.(nextItem, targetIdx);
    } else if (sourceInfo?.isSpotifyActive && onSkipNext) {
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

  const nextQueuedItem = centerIndex + 1 < items.length ? items[centerIndex + 1] : null;
  const nextQueuedCover = centerIndex + 1 < resolvedCovers.length ? resolvedCovers[centerIndex + 1] : null;
  const wingEdgeX = coverSpreadBase + coverSpreadStep * 3;
  const visibleEntries = items
    .map((item, idx) => ({ item, idx, offset: idx - centerIndex }))
    .filter(({ offset }) => Math.abs(offset) <= 3);

  const carouselStage = (
    <div className="relative flex flex-col items-center justify-center w-full">
      <motion.div
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragSnapToOrigin
        dragElastic={0.12}
        onDragEnd={handleDragEnd}
        onWheel={handleWheel}
        className={`relative w-full flex items-center justify-center overflow-visible cursor-grab active:cursor-grabbing ${isOverlay && !showLyricsSplit ? 'h-[268px] sm:h-[360px]' : 'h-[232px] sm:h-[304px]'
          }`}
        style={{ perspective: 1400 }}
      >
        <AnimatePresence initial={false} custom={navDir}>
          {visibleEntries.map(({ item, idx, offset }) => {
            const abs = Math.abs(offset);
            const isCenter = offset === 0;
            const x = isCenter ? 0 : Math.sign(offset) * (coverSpreadBase + (abs - 1) * coverSpreadStep);
            const y = isCenter ? -6 : 6 + (abs - 1) * 5;
            const rotateY = isCenter ? 0 : offset > 0 ? -42 - (abs - 1) * 4 : 42 + (abs - 1) * 4;
            const scale = isCenter ? 1 : Math.max(0.66, 0.83 - (abs - 1) * 0.08);
            const opacity = isCenter ? 1 : Math.max(0.26, 0.76 - (abs - 1) * 0.24);
            const zIndex = 30 - abs * 5;
            const imgSrc = resolvedCovers[idx];
            const itemHasVideo = Boolean(
              item.youtubeId || item.videoUrl || item.sourceType === 'youtube' || item.id.startsWith('yt_')
            );
            const isSingleSwap = items.length === 1;
            const enterExitVariants = {
              enter: (dir: number) =>
                isSingleSwap
                  ? { x: dir * 130, y: 8, rotateY: dir > 0 ? -38 : 38, scale: 0.86, opacity: 0 }
                  : { x: dir * wingEdgeX, y: 14, rotateY: dir > 0 ? -54 : 54, scale: 0.56, opacity: 0 },
              exit: (dir: number) =>
                isSingleSwap
                  ? { x: -dir * 130, y: 8, rotateY: dir > 0 ? 38 : -38, scale: 0.86, opacity: 0 }
                  : { x: -dir * wingEdgeX, y: 14, rotateY: dir > 0 ? 54 : -54, scale: 0.56, opacity: 0 },
            };

            return (
              <motion.button
                key={item.id}
                type="button"
                custom={navDir}
                variants={enterExitVariants}
                initial="enter"
                animate={{ x, y, rotateY, scale, opacity }}
                exit="exit"
                whileHover={
                  isCenter
                    ? undefined
                    : {
                        y: y - 8,
                        rotateY: offset > 0 ? rotateY + 12 : rotateY - 12,
                        scale: scale * 1.055,
                        opacity: Math.min(1, opacity + 0.2),
                      }
                }
                whileTap={{ scale: scale * 0.965 }}
                onClick={() => {
                  if (isCenter) onPlayItem?.(item, idx);
                  else goTo(idx);
                }}
                transition={{
                  x: { type: 'spring', stiffness: 310, damping: 30, mass: 0.86 },
                  y: { type: 'spring', stiffness: 310, damping: 30, mass: 0.86 },
                  rotateY: { type: 'spring', stiffness: 270, damping: 27, mass: 0.88 },
                  scale: { type: 'spring', stiffness: 310, damping: 30, mass: 0.86 },
                  opacity: { duration: 0.26, ease: IOS_EASE.out },
                }}
                style={{ zIndex, transformStyle: 'preserve-3d', willChange: 'transform, opacity' }}
                aria-label={isCenter ? `Reproducir ${item.title}` : `Centrar ${item.title}`}
                className={`absolute rounded-[25px] focus:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer group ${isOverlay && !showLyricsSplit
                  ? 'w-[206px] h-[206px] sm:w-[274px] sm:h-[274px]'
                  : 'w-[178px] h-[178px] sm:w-[230px] sm:h-[230px]'
                  }`}
              >
                {/* Doble aura cromática respiratoria (primaria + secundaria desfasada) */}
                <div
                  ref={isCenter ? haloSecondaryRef : undefined}
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-8 rounded-[44px] transition-opacity duration-500"
                  style={{
                    background: `radial-gradient(ellipse at 35% 30%, ${item.secondary}66 0%, transparent 66%)`,
                    opacity: isCenter ? (isPlaying && isCurrentActive ? 0.36 : 0.14) : 0,
                    willChange: 'transform, opacity',
                  }}
                />
                <div
                  ref={isCenter ? haloRef : undefined}
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-5 rounded-[36px] transition-opacity duration-500"
                  style={{
                    background: `radial-gradient(circle, ${item.accent}58 0%, transparent 68%)`,
                    opacity: isCenter ? (isPlaying && isCurrentActive ? 0.48 : 0.18) : 0,
                    willChange: 'transform, opacity',
                  }}
                />

                {/* Vinilo físico: emergencia orgánica con muelle iOS + giro con inercia real */}
                <motion.div
                  aria-hidden="true"
                  className="pointer-events-none flex absolute inset-[5%]"
                  initial={false}
                  animate={{
                    opacity: isCenter && isPlaying && isCurrentActive ? 0.96 : 0,
                    x: isCenter && isPlaying && isCurrentActive ? '25%' : '0%',
                    scale: isCenter && isPlaying && isCurrentActive ? 1 : 0.92,
                  }}
                  transition={IOS_SPRING.gentle}
                  style={{ willChange: 'transform, opacity' }}
                >
                  <div
                    ref={isCenter ? vinylSpinRef : undefined}
                    className="w-full h-full rounded-full flex items-center justify-center"
                    style={{
                      background:
                        'repeating-radial-gradient(circle at center, #0e1015 0px, #0e1015 2px, #171a22 2.5px, #0c0e13 4px)',
                      boxShadow: '0 18px 42px rgba(0,0,0,0.75), inset 0 0 0 1px rgba(255,255,255,0.12)',
                      willChange: 'transform',
                    }}
                  >
                    {/* Brillo anisótropo giratorio del vinilo */}
                    <div
                      className="absolute inset-0 rounded-full opacity-50"
                      style={{
                        background:
                          'conic-gradient(from 35deg, rgba(255,255,255,0.24) 0deg, transparent 50deg, transparent 150deg, rgba(255,255,255,0.22) 195deg, transparent 245deg, rgba(255,255,255,0.20) 360deg)',
                      }}
                    />
                    <div
                      className="w-[34%] h-[34%] rounded-full border border-white/25 overflow-hidden relative flex items-center justify-center"
                      style={{ background: item.accent }}
                    >
                      <img
                        src={imgSrc}
                        alt=""
                        draggable={false}
                        onError={() => handleCoverError(item.coverUrl)}
                        className="w-full h-full object-cover opacity-85"
                      />
                      <span className="absolute w-3 h-3 rounded-full bg-[#06080d] border border-white/30" />
                    </div>
                  </div>
                </motion.div>

                {/* Carátula Black iOS Chrome con inclinación 3D al puntero + pulso musical + barrido cromático */}
                <div
                  ref={isCenter ? coverPulseRef : undefined}
                  onPointerMove={isCenter ? handleCenterPointerMove : undefined}
                  onPointerLeave={isCenter ? handleCenterPointerLeave : undefined}
                  className={`relative w-full h-full rounded-[25px] overflow-hidden shadow-[0_30px_72px_-16px_rgba(0,0,0,0.90)] transition-transform duration-200 ease-out ${
                    isCenter ? 'aura-cover-chrome' : ''
                  }`}
                  style={{
                    boxShadow: isCenter
                      ? '0 30px 72px -16px rgba(0,0,0,0.90), var(--liquify-shadow)'
                      : '0 22px 48px -14px rgba(0,0,0,0.78), inset 0 1px 1px rgba(255,255,255,0.22)',
                    willChange: 'transform',
                  }}
                >
                  <img
                    src={imgSrc}
                    alt={item.title}
                    draggable={false}
                    decoding="async"
                    onError={() => handleCoverError(item.coverUrl)}
                    className="w-full h-full object-cover select-none pointer-events-none"
                  />

                  {(!item.coverUrl || failedCovers[item.coverUrl]) && (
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

                  {/* Barrido especular de cromo líquido al centrar una nueva carátula */}
                  {isCenter && (
                    <motion.div
                      key={`sweep-${item.id}`}
                      aria-hidden="true"
                      initial={{ x: navDir > 0 ? '-135%' : '135%', opacity: 0.85 }}
                      animate={{ x: navDir > 0 ? '135%' : '-135%', opacity: 0 }}
                      transition={{ duration: 0.68, ease: IOS_EASE.out }}
                      className="pointer-events-none absolute inset-y-0 -inset-x-6 skew-x-[-20deg]"
                      style={{
                        background:
                          'linear-gradient(90deg, transparent 0%, rgba(77,166,255,0.22) 30%, rgba(255,255,255,0.44) 48%, rgba(255,122,217,0.20) 64%, transparent 100%)',
                      }}
                    />
                  )}

                  {/* Bisel especular dinámico Liquify sobre la portada */}
                  <div
                    ref={isCenter ? coverSheenRef : undefined}
                    aria-hidden="true"
                    className="absolute inset-0 pointer-events-none rounded-[25px] transition-[background] duration-200"
                    style={{
                      background:
                        'linear-gradient(150deg, rgba(255,255,255,0.20) 0%, rgba(255,255,255,0.02) 38%, rgba(0,0,0,0.24) 100%)',
                      boxShadow: 'var(--liquify-shadow)',
                    }}
                  />

                  {/* Solo insignia discreta de Video HD si el track posee video */}
                  {isCenter && itemHasVideo && (
                    <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full liquify-badge flex items-center gap-1 text-[10px] font-mono font-semibold text-white">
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

                {/* Reflejo sutil estilo espejo líquido */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 right-0 top-[calc(100%+7px)] h-[52px] rounded-[25px] overflow-hidden opacity-[0.22]"
                  style={{
                    transform: 'scaleY(-1)',
                    filter: 'blur(1.5px)',
                    maskImage: 'linear-gradient(to top, rgba(0,0,0,0.72), transparent 80%)',
                    WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.72), transparent 80%)',
                  }}
                >
                  <img
                    src={imgSrc}
                    alt=""
                    draggable={false}
                    onError={() => handleCoverError(item.coverUrl)}
                    className="w-full h-full object-cover"
                  />
                </div>
              </motion.button>
            );
          })}
        </AnimatePresence>
      </motion.div>

      {/* Metadatos Editoriales con stagger direccional de 2 tiempos + Espectro Líquido */}
      <div className="relative z-20 mt-3 flex flex-col items-center text-center px-4 max-w-[660px] w-full">
        <AnimatePresence mode="wait" initial={false} custom={navDir}>
          <motion.div
            key={centeredItem.id}
            custom={navDir}
            initial="enter"
            animate="center"
            exit="exit"
            variants={{
              enter: {},
              center: { transition: { staggerChildren: 0.045 } },
              exit: {},
            }}
            className="w-full"
          >
            <motion.h3
              custom={navDir}
              variants={{
                enter: (dir: number) => ({ opacity: 0, x: dir * 22, y: 4 }),
                center: { opacity: 1, x: 0, y: 0, transition: { duration: 0.28, ease: IOS_EASE.out } },
                exit: (dir: number) => ({ opacity: 0, x: -dir * 16, y: -3, transition: { duration: 0.18, ease: IOS_EASE.out } }),
              }}
              className="font-aesthetic text-[24px] sm:text-[32px] leading-[1.06] text-white tracking-[-0.035em] drop-shadow-[0_6px_24px_rgba(0,0,0,0.65)] truncate"
            >
              {centeredItem.title}
            </motion.h3>
            <motion.p
              custom={navDir}
              variants={{
                enter: (dir: number) => ({ opacity: 0, x: dir * 16, y: 5 }),
                center: { opacity: 1, x: 0, y: 0, transition: { duration: 0.3, ease: IOS_EASE.out } },
                exit: (dir: number) => ({ opacity: 0, x: -dir * 12, y: -2, transition: { duration: 0.16, ease: IOS_EASE.out } }),
              }}
              className="font-editorial-serif italic text-[18px] sm:text-[21px] text-white/78 mt-1 truncate"
            >
              {centeredItem.artist}
            </motion.p>
          </motion.div>
        </AnimatePresence>

        {/* Línea cinética única cuando está en modo Pure Flow o Embedded */}
        {(!isOverlay || !showLyricsSplit) && (
          <div className="mt-3 min-h-[34px] flex items-center justify-center">
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={`solo-lyric-${effectiveLyricIndex}-${activeLineText}`}
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.96 }}
                transition={{ duration: 0.34, ease: [0.2, 0.8, 0.2, 1] }}
                className="font-aesthetic text-[17px] sm:text-[21px] text-white/92 tracking-[-0.025em] drop-shadow-[0_4px_20px_rgba(0,0,0,0.7)]"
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

  // Columna de letras sincronizadas inspirada en Liquify (tarjeta óptica transparente + blur progresivo + grow/shrink)
  const lyricsColumn = (
    <div
      onWheel={(e) => e.stopPropagation()}
      className="relative z-20 flex flex-col justify-center h-[290px] lg:h-[500px] w-full max-w-[540px] mx-auto px-3 sm:px-5"
    >
      <div className="liquify-lyrics-card relative h-full w-full rounded-[26px] overflow-hidden">
        <div
          ref={lyricsScrollerRef}
          className="h-full overflow-y-auto scrollbar-none px-6 sm:px-8 py-24 flex flex-col gap-6"
          style={{
            maskImage: 'linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%)',
          }}
        >
          {displayLyrics.map((line, i) => {
            const isActive = i === effectiveLyricIndex;
            const isPast = i < effectiveLyricIndex;
            const dist = Math.abs(i - effectiveLyricIndex);
            const blurPx = isActive ? 0 : dist === 1 ? 0.5 : dist === 2 ? 1.2 : 2.1;
            const restOpacity = isActive ? 1 : isPast ? Math.max(0.18, 0.44 - dist * 0.08) : Math.max(0.24, 0.62 - dist * 0.1);
            return (
              <button
                key={`${centeredItem.id}-${i}-${line.text}`}
                ref={isActive ? activeLyricRef : undefined}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (hasRealLyrics && onSeekLyric) {
                    const targetTime = Math.max(0, Number(line.time) || 0);
                    onSeekLyric(targetTime);
                  } else {
                    setDemoLineIdx(i);
                  }
                }}
                style={{
                  '--lyric-blur': `${blurPx}px`,
                  '--lyric-opacity': restOpacity,
                } as React.CSSProperties}
                className={`liquify-lyric-line text-left lg:text-left cursor-pointer origin-left ${
                  isActive
                    ? 'liquify-lyric-line--active font-aesthetic text-[25px] sm:text-[32px] leading-[1.12] tracking-[-0.03em] text-white'
                    : isPast
                      ? 'liquify-lyric-line--past font-aesthetic text-[19px] sm:text-[23px] leading-[1.22] tracking-[-0.02em] text-white/75'
                      : 'font-aesthetic text-[19px] sm:text-[23px] leading-[1.22] tracking-[-0.02em] text-white/85'
                }`}
              >
                {line.text}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  // MODO EMBEDDED (Landing)
  if (!isOverlay) {
    if (transparentBg) {
      return (
        <div
          className="relative w-full select-none flex flex-col justify-center"
        >
          {carouselStage}
        </div>
      );
    }

    return (
      <div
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
      <motion.div
        initial={{ opacity: 0, scale: 0.985 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.985 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        role="dialog"
        aria-modal="true"
        aria-label="Cover Flow Visualizer"
        className="fixed inset-0 z-[70] flex flex-col justify-between overflow-hidden select-none pointer-events-auto"
      >
        {/* Fondo Kawarp líquido + gases: desmontados mientras el video HD está activo para mantener 60 FPS fluidos */}
        {showVideoStage ? (
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `radial-gradient(ellipse 80% 70% at 50% 42%, ${centeredItem.secondary}cc 0%, #05070e 76%)`,
            }}
          />
        ) : (
          <CoverFlowKawarpBackdrop
            coverUrl={centeredCoverUri}
            coverKey={centeredItem.id}
            primaryColor={centeredItem.accent}
            secondaryColor={centeredItem.secondary}
            isPlaying={isPlaying}
            getSignal={getSignal}
          />
        )}

        {/* Barra superior iOS Liquid Minimalista + Playlists de Spotify + Lista desplegable */}
        <div className="relative z-[65] flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-8 pt-4 sm:pt-6">
          <div className="flex items-center gap-2 min-w-0">
            <div className="relative aura-chrome-pill ios-glass-chrome rounded-full px-3.5 py-1.5 flex items-center gap-2.5 min-w-0">
              <Disc3 className="w-4 h-4 text-white/90 shrink-0" />
              <span className="font-aesthetic text-[14.5px] tracking-[-0.02em] text-white whitespace-nowrap">
                Cover Flow
              </span>
              <span className="text-white/25 hidden sm:inline">·</span>
              {sourceInfo?.activeMusicPlatform !== 'youtube' && !sourceInfo?.isSpotifyConnected && sourceInfo?.onConnectSpotify ? (
                <button
                  type="button"
                  onClick={sourceInfo.onConnectSpotify}
                  className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-white/80 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  title="Conectar Spotify para sincronizar tus playlists y portadas"
                >
                  <Radio className="w-3.5 h-3.5 text-white/80" />
                  <span className="hidden sm:inline">Conectar Spotify</span>
                </button>
              ) : (
                <span className="font-mono text-[11px] text-white/55 tabular-nums whitespace-nowrap">
                  {String(centerIndex + 1).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
                </span>
              )}
            </div>

            {/* Selector de Playlists de Spotify (visible únicamente cuando la fuente activa es Spotify) */}
            {sourceInfo?.isSpotifyConnected && sourceInfo?.activeMusicPlatform !== 'youtube' && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    const next = !playlistMenuOpen;
                    setPlaylistMenuOpen(next);
                    if (next && (!sourceInfo.playlists || sourceInfo.playlists.length === 0)) {
                      sourceInfo.onRefreshPlaylists?.();
                    }
                  }}
                  aria-expanded={playlistMenuOpen}
                  className={`h-9 px-3.5 rounded-full flex items-center gap-1.5 text-[12px] font-semibold transition-colors cursor-pointer ios-press ${playlistMenuOpen
                    ? 'bg-white text-[#05080f]'
                    : 'ios-glass-chrome text-white/85 hover:text-white'
                    }`}
                >
                  {sourceInfo.isLoadingPlaylistTracks ? (
                    <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                  ) : (
                    <ListMusic className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="max-w-[120px] sm:max-w-[175px] truncate">
                    {sourceInfo.activePlaylistName || 'Playlists'}
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${playlistMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                <AnimatePresence>
                  {playlistMenuOpen && (
                    <motion.div
                      variants={iosPopoverVariants}
                      initial="initial"
                      animate="animate"
                      exit="exit"
                      className="absolute left-0 top-full mt-2 w-[280px] max-h-[340px] overflow-y-auto custom-scrollbar ios-glass-sheet rounded-[22px] p-2.5 z-[75] flex flex-col gap-1 text-white"
                    >
                      <div className="flex items-center justify-between px-2 py-1">
                        <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/50">
                          Listas de Spotify
                        </span>
                        {sourceInfo.onRefreshPlaylists && (
                          <button
                            type="button"
                            onClick={sourceInfo.onRefreshPlaylists}
                            aria-label="Actualizar playlists"
                            title="Actualizar playlists"
                            className="w-6 h-6 rounded-full hover:bg-white/[0.1] flex items-center justify-center text-white/65 hover:text-white cursor-pointer"
                          >
                            <RefreshCw className={`w-3 h-3 ${sourceInfo.isLoadingPlaylists ? 'animate-spin' : ''}`} />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          sourceInfo.onSelectPlaylist?.(null);
                          setPlaylistMenuOpen(false);
                        }}
                        className={`w-full px-3 py-2 rounded-xl text-left text-[12px] font-semibold flex items-center justify-between cursor-pointer transition-colors ${!sourceInfo.activePlaylistId
                          ? 'bg-white text-[#05080f]'
                          : 'hover:bg-white/[0.08] text-white/85'
                          }`}
                      >
                        <span>Cola actual</span>
                        {!sourceInfo.activePlaylistId ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <span className="text-[10px] font-mono opacity-60">AUTO</span>
                        )}
                      </button>

                      <div className="h-px bg-white/[0.08] my-1" />

                      {sourceInfo.isLoadingPlaylists && (!sourceInfo.playlists || sourceInfo.playlists.length === 0) ? (
                        <div className="py-5 text-center text-[11.5px] text-white/55 flex items-center justify-center gap-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Cargando playlists…</span>
                        </div>
                      ) : !sourceInfo.playlists || sourceInfo.playlists.length === 0 ? (
                        <div className="py-4 px-2 text-center text-[11.5px] text-white/55">
                          No se encontraron playlists. Pulsa actualizar para reintentar.
                        </div>
                      ) : (
                        sourceInfo.playlists.map((pl) => {
                          const selected = sourceInfo.activePlaylistId === pl.id;
                          return (
                            <button
                              key={pl.id}
                              type="button"
                              onClick={() => {
                                sourceInfo.onSelectPlaylist?.(pl.id);
                                setPlaylistMenuOpen(false);
                              }}
                              className={`w-full px-2.5 py-2 rounded-xl text-left flex items-center gap-2.5 cursor-pointer transition-colors ${selected ? 'bg-white text-[#05080f]' : 'hover:bg-white/[0.08] text-white/85'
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
                                <div className={`text-[10.5px] font-mono tabular-nums ${selected ? 'text-[#05080f]/65' : 'text-white/50'}`}>
                                  {pl.total} canciones
                                </div>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* Botón para abrir la lista completa de canciones del Cover Flow */}
            <button
              type="button"
              onClick={() => {
                setPlaylistMenuOpen(false);
                setPlaylistDrawerOpen((v) => !v);
              }}
              aria-pressed={playlistDrawerOpen}
              aria-label="Ver lista de reproducción"
              title="Ver lista de canciones"
              className={`h-9 px-3 rounded-full flex items-center gap-1.5 text-[12px] font-semibold transition-colors cursor-pointer ios-press ${
                playlistDrawerOpen ? 'bg-white text-[#05080f]' : 'ios-glass-chrome text-white/85 hover:text-white'
              }`}
            >
              <Music2 className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Lista</span>
              <span
                className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-full ${
                  playlistDrawerOpen ? 'bg-[#05080f]/12 text-[#05080f]' : 'bg-white/12 text-white/80'
                }`}
              >
                {items.length}
              </span>
            </button>
          </div>

          {/* Controles derechos: Flow / Letras / Video HD + Salir */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
            <div className="ios-glass-chrome rounded-full p-1">
              <IOSSegmentedControl
                options={viewOptions}
                value={effectiveViewMode}
                onChange={setViewMode}
                layoutId="coverflow-view-mode"
                ariaLabel="Modo de vista Cover Flow"
                className={`!bg-transparent !border-0 !p-0 !shadow-none ${hasVideo ? 'w-auto sm:w-[276px]' : 'w-auto sm:w-[190px]'
                  }`}
              />
            </div>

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

        {/* Escenario principal: Video HD 16:9 Responsivo en marco Liquid Glass OR Pure Flow / Split Letras */}
        {showVideoStage ? (
          <motion.div
            key="coverflow-video-stage"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.16, ease: IOS_EASE.out }}
            onAnimationComplete={() => {
              window.dispatchEvent(new Event('aura:sync-yt-slot'));
            }}
            className="relative z-20 flex-1 min-h-0 w-full max-w-[1280px] mx-auto px-3 sm:px-8 py-2 sm:py-3 flex flex-col items-center justify-center gap-3 sm:gap-4"
          >
            {/* Marco cinematográfico ligero sin backdrop-filter ni scale animado para mantener 60 FPS en el decodificador de video */}
            <div
              className="relative group/cfvideo w-full bg-black/90 border border-white/15 rounded-[22px] sm:rounded-[28px] p-1.5 sm:p-2"
              style={{
                maxWidth: isCroppedSquare
                  ? 'min(100%, calc(100dvh - 18.5rem), 500px)'
                  : 'min(100%, calc((100dvh - 18.5rem) * 16 / 9), 980px)',
                boxShadow: `0 28px 70px -20px rgba(0,0,0,0.88), 0 0 36px ${centeredItem.accent}24`,
              }}
            >
              <div
                className={`relative w-full ${
                  isCroppedSquare ? 'aspect-square' : 'aspect-video'
                } rounded-[16px] sm:rounded-[22px] overflow-hidden bg-black`}
              >
                {hasYouTubeVideo ? (
                  <GlobalYouTubePlayer
                    showVideoInPlayer={true}
                    interactive={!playlistMenuOpen && !playlistDrawerOpen}
                    className="w-full h-full"
                    borderRadius="20px"
                    zIndex={playlistMenuOpen || playlistDrawerOpen ? 72 : 82}
                    cropScaleX={isCroppedSquare ? pillarbox.cropScaleX : 1}
                  />
                ) : hasNativeVideo && centeredItem.videoUrl ? (
                  <NativeCoverVideo
                    src={centeredItem.videoUrl}
                    isPlaying={isPlaying}
                    currentTime={currentTime}
                  />
                ) : null}
              </div>
              {pillarbox.isPillarboxed && centeredYtId && (
                <div className="mt-1.5 px-2 pb-0.5 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      setUncropCoverFlowId((prev) => (prev === centeredYtId ? null : centeredYtId))
                    }
                    title={
                      isCroppedSquare
                        ? 'Recorte automático 1:1 HD activo — clic para ver 16:9'
                        : 'Mostrando 16:9 — clic para recortar bandas oscuras a 1:1 HD'
                    }
                    className="h-6 px-2.5 rounded-full ios-glass-tile border border-white/15 text-[10px] font-mono tabular-nums font-semibold text-white/85 hover:text-white transition-colors cursor-pointer"
                  >
                    {isCroppedSquare ? '1:1 HD' : '16:9'}
                  </button>
                </div>
              )}
            </div>

            {/* En modo video dentro de Cover Flow no mostramos letras: solo la identidad limpia del tema */}
            <div className="w-full max-w-[780px] px-2 text-center min-h-[40px] flex flex-col items-center justify-center">
              <div className="w-full flex flex-col items-center gap-0.5 min-w-0">
                <h3 className="font-aesthetic text-[16px] sm:text-[19px] font-bold text-white tracking-[-0.025em] truncate max-w-full">
                  {centeredItem.title}
                </h3>
                <p className="font-editorial-serif italic text-[14px] sm:text-[16px] text-white/65 truncate max-w-full">
                  {centeredItem.artist}
                </p>
              </div>
            </div>
          </motion.div>
        ) : (
          <div
            className={`relative z-20 flex-1 min-h-0 w-full max-w-[1400px] mx-auto px-4 sm:px-8 flex items-center justify-center ${showLyricsSplit ? 'grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-8' : ''
              }`}
          >
            <div className={showLyricsSplit ? 'lg:col-span-7 flex items-center justify-center' : 'w-full'}>
              {carouselStage}
            </div>
            {showLyricsSplit && <div className="lg:col-span-5">{lyricsColumn}</div>}
          </div>
        )}

        {/* Deck de Transporte Minimalista iOS Liquid Glass + Tarjeta Liquify "A continuación" */}
        <div className="relative z-[65] pb-5 sm:pb-7 px-4 sm:px-8 flex items-end justify-center gap-3">
          <div className="glassify-surface rounded-[26px] px-4 sm:px-5 py-2.5 w-full max-w-[460px] flex flex-col gap-2">
            <CoverFlowTimelineBar
              duration={duration}
              isPlaying={isPlaying}
              controlledCurrentTime={currentTime}
              onSeekTime={onSeekTime}
            />

            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-[10.5px] tabular-nums text-white/55 min-w-[54px]">
                {String(centerIndex + 1).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
              </span>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handlePrevTransport}
                  aria-label="Canción anterior"
                  className="w-10 h-10 rounded-full ios-glass-tile flex items-center justify-center text-white/85 hover:text-white cursor-pointer ios-press"
                >
                  <SkipBack className="w-4 h-4 fill-current" />
                </button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={() => onPlayItem?.(centeredItem, centerIndex)}
                  aria-label={isCurrentActive && isPlaying ? 'Pausar' : 'Reproducir'}
                  className="w-11 h-11 rounded-full bg-white text-[#05080f] flex items-center justify-center shadow-[0_10px_24px_-6px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.9)] cursor-pointer"
                >
                  <AnimatePresence mode="popLayout" initial={false}>
                    {isCurrentActive && isPlaying ? (
                      <motion.span
                        key="pause"
                        initial={{ opacity: 0, scale: 0.7, rotate: -20 }}
                        animate={{ opacity: 1, scale: 1, rotate: 0 }}
                        exit={{ opacity: 0, scale: 0.7, rotate: 20 }}
                        transition={{ duration: 0.16, ease: IOS_EASE.out }}
                        className="flex items-center justify-center"
                      >
                        <Pause className="w-4 h-4 fill-current" />
                      </motion.span>
                    ) : (
                      <motion.span
                        key="play"
                        initial={{ opacity: 0, scale: 0.7, rotate: 20 }}
                        animate={{ opacity: 1, scale: 1, rotate: 0 }}
                        exit={{ opacity: 0, scale: 0.7, rotate: -20 }}
                        transition={{ duration: 0.16, ease: IOS_EASE.out }}
                        className="flex items-center justify-center"
                      >
                        <Play className="w-4 h-4 fill-current translate-x-0.5" />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>

                <button
                  type="button"
                  onClick={handleNextTransport}
                  aria-label="Siguiente canción"
                  className="w-10 h-10 rounded-full ios-glass-tile flex items-center justify-center text-white/85 hover:text-white cursor-pointer ios-press"
                >
                  <SkipForward className="w-4 h-4 fill-current" />
                </button>
              </div>

              <span className="font-mono text-[10px] text-white/55 text-right min-w-[54px] truncate inline-flex items-center justify-end gap-1.5">
                {sourceInfo?.isSpotifyYouTubeFallback && (
                  <span
                    className="px-1.5 py-[1px] rounded-full border border-white/[0.14] bg-white/[0.06] text-[8.5px] font-semibold tracking-wider text-white/75"
                    title="Reproduciendo equivalencia de audio vía YouTube (cuenta Free o entorno sin DRM Spotify)"
                  >
                    VIA YT
                  </span>
                )}
                <span className="truncate">
                  {showVideoStage ? 'HD VIDEO' : centeredItem.subtitle || 'FLOW'}
                </span>
              </span>
            </div>
          </div>

          {/* Tarjeta flotante "A continuación" inspirada en Liquify Next Song Card */}
          <AnimatePresence mode="wait" initial={false}>
            {nextQueuedItem && nextQueuedCover && (
              <motion.button
                key={nextQueuedItem.id}
                type="button"
                initial={{ opacity: 0, y: 12, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.95 }}
                transition={IOS_SPRING.island}
                whileHover={{ y: -2, scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleNextTransport}
                title={`Siguiente: ${nextQueuedItem.title} — ${nextQueuedItem.artist}`}
                className="hidden xl:flex items-center gap-2.5 h-[62px] max-w-[238px] px-2.5 rounded-[20px] glassify-surface ios-press cursor-pointer text-left shrink-0 group"
              >
                <div
                  className="relative w-11 h-11 rounded-[12px] overflow-hidden shrink-0 transition-transform duration-200 group-hover:scale-105"
                  style={{ perspective: 420, boxShadow: 'var(--liquify-shadow)' }}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.img
                      key={nextQueuedItem.id}
                      src={nextQueuedCover}
                      alt=""
                      draggable={false}
                      initial={{ rotateY: -80, opacity: 0.45 }}
                      animate={{ rotateY: 0, opacity: 1 }}
                      exit={{ rotateY: 80, opacity: 0.45 }}
                      transition={IOS_SPRING.snappy}
                      className="w-full h-full object-cover"
                    />
                  </AnimatePresence>
                </div>
                <div className="min-w-0 flex-1 pr-1">
                  <div className="text-[10px] font-mono uppercase tracking-[0.08em] text-white/50 leading-none">
                    Siguiente
                  </div>
                  <div className="font-aesthetic text-[13px] text-white truncate leading-tight mt-1">
                    {nextQueuedItem.title}
                  </div>
                  <div className="font-editorial-serif italic text-[12.5px] text-white/65 truncate leading-tight">
                    {nextQueuedItem.artist}
                  </div>
                </div>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
        {/* Drawer deslizable iOS Liquid Glass: Lista de Reproducción / Cola de Spotify */}
        <AnimatePresence>
          {playlistDrawerOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                onClick={() => setPlaylistDrawerOpen(false)}
                className="fixed inset-0 bg-black/40 z-[72]"
                aria-hidden="true"
              />
              <motion.aside
                initial={{ x: '-104%', opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: '-104%', opacity: 0 }}
                transition={IOS_SPRING.sheet}
                aria-label="Lista de reproducción"
                className="fixed left-3 sm:left-5 top-[72px] sm:top-[84px] bottom-[102px] w-[min(340px,calc(100vw-24px))] ios-glass-sheet rounded-[26px] z-[76] flex flex-col overflow-hidden text-white"
              >
                <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-white/45">
                      {sourceInfo?.activePlaylistName ? 'Playlist' : 'Cola de reproducción'}
                    </div>
                    <h4 className="font-aesthetic text-[15px] text-white truncate">
                      {sourceInfo?.activePlaylistName || 'Lista actual'}
                    </h4>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {sourceInfo?.isSpotifyConnected && sourceInfo.onRefreshPlaylists && (
                      <button
                        type="button"
                        onClick={sourceInfo.onRefreshPlaylists}
                        aria-label="Refrescar lista"
                        className="w-8 h-8 rounded-full hover:bg-white/[0.1] flex items-center justify-center text-white/65 hover:text-white cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${sourceInfo.isLoadingPlaylistTracks ? 'animate-spin' : ''}`} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPlaylistDrawerOpen(false)}
                      aria-label="Cerrar lista"
                      className="w-8 h-8 rounded-full hover:bg-white/[0.1] flex items-center justify-center text-white/70 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-1">
                  {sourceInfo?.isLoadingPlaylistTracks ? (
                    <div className="py-12 flex flex-col items-center justify-center gap-2 text-white/55 text-[12px]">
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>Cargando canciones…</span>
                    </div>
                  ) : items.length === 0 ? (
                    <div className="py-12 px-4 text-center text-[12px] text-white/55">
                      No hay canciones disponibles todavía.
                    </div>
                  ) : (
                    items.map((trackItem, idx) => {
                      const isRowActive = Boolean(activeId) && (trackItem.id === activeId || trackItem.spotifyUri === activeId);
                      const isRowCentered = idx === centerIndex;
                      const thumb = resolvedCovers[idx];
                      return (
                        <motion.button
                          key={trackItem.id}
                          type="button"
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{
                            duration: 0.22,
                            delay: Math.min(idx * 0.018, 0.18),
                            ease: IOS_EASE.out,
                          }}
                          onClick={() => {
                            goTo(idx);
                            onPlayItem?.(trackItem, idx);
                          }}
                          className={`w-full px-2.5 py-2 rounded-2xl flex items-center gap-2.5 text-left transition-colors cursor-pointer ios-press ${
                            isRowActive
                              ? 'bg-white text-[#05080f]'
                              : isRowCentered
                                ? 'bg-white/[0.14] text-white'
                                : 'hover:bg-white/[0.08] text-white/85'
                          }`}
                        >
                          <div className="relative w-10 h-10 rounded-xl overflow-hidden shrink-0 bg-white/10">
                            <img
                              src={thumb}
                              alt=""
                              draggable={false}
                              referrerPolicy="no-referrer"
                              onError={() => handleCoverError(trackItem.coverUrl)}
                              className="w-full h-full object-cover"
                            />
                            {isRowActive && isPlaying && (
                              <div className="absolute inset-0 bg-black/45 flex items-center justify-center gap-[2px]">
                                <span className="w-[2.5px] h-2.5 rounded-full bg-white animate-pulse" />
                                <span className="w-[2.5px] h-4 rounded-full bg-white animate-pulse [animation-delay:120ms]" />
                                <span className="w-[2.5px] h-2 rounded-full bg-white animate-pulse [animation-delay:240ms]" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-semibold truncate leading-tight">
                              {trackItem.title}
                            </div>
                            <div
                              className={`text-[11px] truncate mt-0.5 ${
                                isRowActive ? 'text-[#05080f]/65' : 'text-white/55'
                              }`}
                            >
                              {trackItem.artist}
                            </div>
                          </div>
                          <span
                            className={`text-[10px] font-mono tabular-nums shrink-0 ${
                              isRowActive ? 'text-[#05080f]/55' : 'text-white/35'
                            }`}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                        </motion.button>
                      );
                    })
                  )}
                </div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>
      </motion.div>
  );
};

export default CoverFlowCarousel;
