import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { motion, AnimatePresence, type PanInfo } from 'framer-motion';
import { Play, Pause, ChevronLeft, ChevronRight, X, AlignLeft, Sparkles } from 'lucide-react';
import { AudioEngine } from '../../services/audioEngine';
import { IOS_SPRING } from '../../motion/iosSprings';
import { CoverFlowKawarpBackdrop } from './CoverFlowKawarpBackdrop';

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
  /** Estrofas opcionales (usadas en demos sin archivo .lrc) */
  demoLyrics?: string[];
}

interface CoverFlowCarouselProps {
  items: CoverFlowItem[];
  activeId?: string | null;
  isPlaying?: boolean;
  onSelectCenter?: (item: CoverFlowItem, index: number) => void;
  onPlayItem?: (item: CoverFlowItem, index: number) => void;
  /** 'overlay' = Visualizador completo fullscreen en el estudio; 'embedded' = Escaparate interactivo en Landing */
  variant?: 'overlay' | 'embedded';
  /** En modo embedded, omite el fondo Kawarp interno cuando el padre ya pinta su propio fondo Kawarp a pantalla completa */
  transparentBg?: boolean;
  onClose?: () => void;
  /** Letras reales sincronizadas (desde useLyrics en el estudio) */
  lyricsLines?: CoverFlowLyricLine[];
  activeLyricIndex?: number;
  onSeekLyric?: (time: number) => void;
  /** Proveedor externo de FFT para modo Landing demo */
  getSignal?: () => { bass: number; mids: number; treble: number; energy: number; raw?: Uint8Array };
}

/**
 * Genera una textura editorial geométrica determinista (data URI SVG) cuando una pista
 * no trae fotografía de portada, para que tanto la carátula 3D como el fondo Kawarp
 * difuminado tengan profundidad y movimiento real de portada de disco.
 */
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
 * Espectro minimalista de líneas finas integrado en la base del Cover Flow.
 * Pause-on-Idle estricto: dibuja una línea serena en pausa y detiene el bucle RAF.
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

    const BAR_COUNT = 44;
    const heights = new Float32Array(BAR_COUNT);
    let rafId = 0;
    let isRunning = false;
    let w = 0;
    let h = 0;

    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth || 320;
      h = canvas.clientHeight || 36;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();

    const drawStatic = () => {
      ctx.clearRect(0, 0, w, h);
      const gap = 5;
      const bw = Math.max(2, (w - gap * (BAR_COUNT - 1)) / BAR_COUNT);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      for (let i = 0; i < BAR_COUNT; i++) {
        const x = i * (bw + gap);
        ctx.fillRect(x, h / 2 - 1, bw, 2);
      }
    };

    const loop = () => {
      rafId = 0;
      if (document.hidden) {
        isRunning = false;
        return;
      }

      const cur = propsRef.current;
      let raw: Uint8Array | undefined;
      let bass = 0;
      if (cur.active) {
        if (cur.getSignal) {
          const s = cur.getSignal();
          raw = s.raw;
          bass = s.bass;
        } else {
          const f = AudioEngine.getInstance().getFrequencyData();
          raw = f.raw;
          bass = f.bass || 0;
        }
      }

      let maxH = 0;
      for (let i = 0; i < BAR_COUNT; i++) {
        let target = 0;
        if (cur.active && raw && raw.length > 0) {
          // Simetría desde el centro hacia los extremos (estética minimalista de instrumento)
          const centerDist = Math.abs(i - (BAR_COUNT - 1) / 2) / ((BAR_COUNT - 1) / 2);
          const bin = Math.min(raw.length - 1, Math.floor(Math.pow(centerDist, 1.25) * raw.length * 0.55));
          target = (raw[bin] / 255) * 0.92 + bass * 0.14 * (1 - centerDist);
        }
        heights[i] += (target - heights[i]) * (target > heights[i] ? 0.36 : 0.14);
        if (heights[i] > maxH) maxH = heights[i];
      }

      if (!cur.active && maxH < 0.008) {
        drawStatic();
        isRunning = false;
        return;
      }

      ctx.clearRect(0, 0, w, h);
      const gap = 5;
      const bw = Math.max(2, (w - gap * (BAR_COUNT - 1)) / BAR_COUNT);
      for (let i = 0; i < BAR_COUNT; i++) {
        const x = i * (bw + gap);
        const bh = Math.max(2.5, heights[i] * (h - 4));
        const y = (h - bh) / 2;
        const alpha = 0.28 + heights[i] * 0.72;
        ctx.fillStyle = i % 3 === 0 ? cur.accent : `rgba(255,255,255,${alpha.toFixed(2)})`;
        ctx.globalAlpha = alpha;
        if (typeof ctx.roundRect === 'function') {
          ctx.beginPath();
          ctx.roundRect(x, y, bw, bh, bw / 2);
          ctx.fill();
        } else {
          ctx.fillRect(x, y, bw, bh);
        }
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

  return <canvas ref={canvasRef} aria-hidden="true" className="w-[240px] sm:w-[340px] h-8 block" />;
});

/**
 * CoverFlowCarousel — Visualizador Minimalista Completo 3D + Kawarp Líquido + Letras Aesthetic en Negrita
 */
export const CoverFlowCarousel: React.FC<CoverFlowCarouselProps> = ({
  items,
  activeId,
  isPlaying = false,
  onSelectCenter,
  onPlayItem,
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
  const [showLyricsSplit, setShowLyricsSplit] = useState(variant === 'overlay');
  const [demoLineIdx, setDemoLineIdx] = useState(0);
  const wheelLockRef = useRef(0);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);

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

  // Avance cadenciado para estrofas demo cuando no hay archivo .lrc real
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

  // Auto-scroll suave a la línea activa en modo Letras
  useEffect(() => {
    if (!showLyricsSplit || !activeLyricRef.current) return;
    activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeLyricIndex, demoLineIdx, showLyricsSplit]);

  // Navegación por teclado en pantalla completa
  useEffect(() => {
    if (variant !== 'overlay') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goTo(centerIndex + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goTo(centerIndex - 1);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const item = items[centerIndex];
        if (item) onPlayItem?.(item, centerIndex);
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        setShowLyricsSplit((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [variant, centerIndex, goTo, items, onPlayItem, onClose]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      const now = performance.now();
      if (now - wheelLockRef.current < 150) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) < 12) return;
      wheelLockRef.current = now;
      goTo(centerIndex + (delta > 0 ? 1 : -1));
    },
    [centerIndex, goTo]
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

  if (!centeredItem) return null;

  const hasRealLyrics = Boolean(lyricsLines && lyricsLines.length > 0 && isCurrentActive);
  const displayLyrics: CoverFlowLyricLine[] = hasRealLyrics
    ? lyricsLines!
    : fallbackDemoLines.map((text, idx) => ({ time: idx * 3, text }));
  const effectiveLyricIndex = hasRealLyrics ? Math.max(0, activeLyricIndex) : demoLineIdx;
  const activeLineText = displayLyrics[effectiveLyricIndex]?.text || centeredItem.title;

  const isOverlay = variant === 'overlay';
  const coverSpreadBase = isOverlay && !showLyricsSplit ? 176 : 136;
  const coverSpreadStep = isOverlay && !showLyricsSplit ? 90 : 72;

  const carouselStage = (
    <div className="relative flex flex-col items-center justify-center w-full">
      {/* Carrusel 3D táctil */}
      <motion.div
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.18}
        onDragEnd={handleDragEnd}
        className={`relative w-full flex items-center justify-center overflow-visible cursor-grab active:cursor-grabbing ${
          isOverlay && !showLyricsSplit ? 'h-[310px] sm:h-[380px]' : 'h-[265px] sm:h-[310px]'
        }`}
        style={{ perspective: 1300 }}
      >
        {items.map((item, idx) => {
          const offset = idx - centerIndex;
          const abs = Math.abs(offset);
          if (abs > 3) return null;

          const isCenter = offset === 0;
          const x = isCenter ? 0 : Math.sign(offset) * (coverSpreadBase + (abs - 1) * coverSpreadStep);
          const rotateY = isCenter ? 0 : offset > 0 ? -48 : 48;
          const scale = isCenter ? 1 : Math.max(0.66, 0.82 - (abs - 1) * 0.08);
          const opacity = isCenter ? 1 : Math.max(0.24, 0.72 - (abs - 1) * 0.24);
          const zIndex = 30 - abs * 5;
          const imgSrc = resolvedCovers[idx];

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
              className={`absolute rounded-[24px] focus:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer group ${
                isOverlay && !showLyricsSplit
                  ? 'w-[220px] h-[220px] sm:w-[276px] sm:h-[276px]'
                  : 'w-[186px] h-[186px] sm:w-[224px] sm:h-[224px]'
              }`}
            >
              {/* Portada principal */}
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

                {/* Tipografía editorial minimalista sobre portadas procedimentales (sin foto externa) */}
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

                {/* Brillo especular óptico */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(150deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.02) 40%, rgba(0,0,0,0.28) 100%)',
                  }}
                />

                {/* Botón táctil minimalista Play/Pause sobre la portada central */}
                {isCenter && (
                  <div className="absolute bottom-3.5 right-3.5 w-11 h-11 rounded-full bg-white text-[#05080f] flex items-center justify-center shadow-[0_10px_28px_rgba(0,0,0,0.55)] transition-transform duration-200 group-hover:scale-105 group-active:scale-95">
                    {isCurrentActive && isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current translate-x-0.5" />
                    )}
                  </div>
                )}
              </div>

              {/* Reflexión en suelo */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-0 right-0 top-[calc(100%+7px)] h-[58px] rounded-[24px] overflow-hidden opacity-24"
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

      {/* Tipografía Aesthetic en Negrita + Controles Minimalistas */}
      <div className="relative z-20 mt-4 flex flex-col items-center text-center px-4 max-w-[680px]">
        <div className="flex items-center gap-4 sm:gap-6">
          <button
            type="button"
            onClick={() => goTo(centerIndex - 1)}
            disabled={centerIndex === 0}
            aria-label="Portada anterior"
            className="w-10 h-10 rounded-full ios-glass-tile flex items-center justify-center text-white/80 hover:text-white disabled:opacity-25 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={centeredItem.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={IOS_SPRING.snappy}
              className="min-w-[200px] sm:min-w-[300px]"
            >
              <h3 className="font-aesthetic text-[26px] sm:text-[34px] leading-[1.04] text-white tracking-[-0.035em] drop-shadow-[0_6px_24px_rgba(0,0,0,0.65)]">
                {centeredItem.title}
              </h3>
              <p className="font-editorial-serif italic text-[19px] sm:text-[22px] text-white/75 mt-1">
                {centeredItem.artist}
              </p>
            </motion.div>
          </AnimatePresence>

          <button
            type="button"
            onClick={() => goTo(centerIndex + 1)}
            disabled={centerIndex === items.length - 1}
            aria-label="Siguiente portada"
            className="w-10 h-10 rounded-full ios-glass-tile flex items-center justify-center text-white/80 hover:text-white disabled:opacity-25 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Línea cinética en negrita cuando está en modo Pure Flow o Embedded */}
        {(!isOverlay || !showLyricsSplit) && (
          <div className="mt-4 min-h-[34px] flex items-center justify-center">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.p
                key={`solo-lyric-${effectiveLyricIndex}-${activeLineText}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={IOS_SPRING.snappy}
                className="font-aesthetic text-[17px] sm:text-[21px] text-white/92 tracking-[-0.025em] drop-shadow-[0_4px_18px_rgba(0,0,0,0.7)]"
              >
                {activeLineText}
              </motion.p>
            </AnimatePresence>
          </div>
        )}

        {/* Espectro minimalista reactivo integrado */}
        <div className="mt-4">
          <MinimalFlowSpectrum
            active={isPlaying && isCurrentActive}
            accent={centeredItem.accent}
            getSignal={getSignal}
          />
        </div>
      </div>
    </div>
  );

  // Panel de letras minimalistas en negrita (modo visualizador completo Split)
  const lyricsColumn = (
    <div className="relative z-20 flex flex-col justify-center h-[320px] lg:h-[520px] w-full max-w-[520px] mx-auto px-4 sm:px-6 overflow-hidden">
      <div
        className="h-full overflow-y-auto scrollbar-none py-24 flex flex-col gap-5"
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
              className={`text-left cursor-pointer transition-[opacity,transform,color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] origin-left ${
                isActive
                  ? 'font-aesthetic text-[28px] sm:text-[36px] leading-[1.12] text-white scale-[1.02] opacity-100 drop-shadow-[0_6px_24px_rgba(0,0,0,0.65)]'
                  : isPast
                  ? 'font-aesthetic text-[22px] sm:text-[26px] leading-[1.18] text-white/32 hover:text-white/60 scale-100'
                  : 'font-aesthetic text-[22px] sm:text-[26px] leading-[1.18] text-white/46 hover:text-white/75 scale-100'
              }`}
            >
              {line.text}
            </button>
          );
        })}
      </div>
    </div>
  );

  // MODO EMBEDDED (Landing interactivo con o sin fondo Kawarp propio)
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

  // MODO OVERLAY: Visualizador Completo Fullscreen Minimalista con Kawarp + Letras en Negrita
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

        {/* Barra superior ultra-minimalista */}
        <div className="relative z-20 flex items-center justify-between px-5 sm:px-8 pt-5 sm:pt-7">
          <div className="flex items-center gap-2.5">
            <span className="font-aesthetic text-[15px] tracking-[-0.02em] text-white/90">
              Aura3D Flow
            </span>
            <span className="font-mono text-[11px] text-white/55 tabular-nums">
              {String(centerIndex + 1).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowLyricsSplit((v) => !v)}
              aria-pressed={showLyricsSplit}
              className={`h-9 px-3.5 rounded-full ios-glass-chrome flex items-center gap-2 text-[12px] font-semibold cursor-pointer ios-press ${
                showLyricsSplit ? 'text-white border-white/30' : 'text-white/70 hover:text-white'
              }`}
              title="Alternar letras en pantalla (L)"
            >
              {showLyricsSplit ? <AlignLeft className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>{showLyricsSplit ? 'Letras' : 'Pure Flow'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar Cover Flow Visualizer"
              className="w-9 h-9 rounded-full ios-glass-chrome flex items-center justify-center text-white/80 hover:text-white cursor-pointer ios-press"
              title="Salir (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Escenario principal: Pure Flow o Split con Letras en Negrita */}
        <div
          className={`relative z-10 flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-8 flex items-center justify-center ${
            showLyricsSplit ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-8' : ''
          }`}
        >
          <div className={showLyricsSplit ? 'lg:col-span-7 flex items-center justify-center' : 'w-full'}>
            {carouselStage}
          </div>
          {showLyricsSplit && <div className="lg:col-span-5">{lyricsColumn}</div>}
        </div>

        {/* Pie minimalista con pistas de interacción */}
        <div className="relative z-20 pb-5 sm:pb-7 px-6 flex items-center justify-center gap-5 text-[11px] font-mono text-white/50">
          <span>Arrastra o usa ← →</span>
          <span className="opacity-40">·</span>
          <span>Espacio reproducir</span>
          <span className="opacity-40 hidden sm:inline">·</span>
          <span className="hidden sm:inline">L letras</span>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};

export default CoverFlowCarousel;
