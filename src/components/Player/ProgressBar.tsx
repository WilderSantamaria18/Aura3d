import React, { useRef, useCallback, useMemo, useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { usePlaybackLoop, formatClock } from '../../hooks/usePlaybackLoop';
import { positionClock } from '../../services/playbackClock';
import { waveformService, type WaveformData } from '../../services/waveformService';
import { offlineAudioCache, getOfflineCanonicalId } from '../../services/offlineAudioCache';
import { glassAppearanceService } from '../../services/glassAppearanceService';

const realWaveformCache = new Map<string, WaveformData>();
if (typeof window !== 'undefined') {
  window.addEventListener('aura:purge-memory-caches', () => {
    realWaveformCache.clear();
  });
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Garantiza contraste alto sobre el dock obsidiana oscuro elevando luminancia de colores oscuros de portada. */
function liftCoverColorForContrast(hex: string | undefined, fallback = '#e2e8f0'): string {
  const clean = (hex || '').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) return fallback;
  let r = (num >> 16) & 255;
  let g = (num >> 8) & 255;
  let b = num & 255;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (lum < 0.56) {
    const boost = Math.min(0.68, (0.64 - lum) * 1.18);
    r = Math.round(r + (255 - r) * boost);
    g = Math.round(g + (255 - g) * boost);
    b = Math.round(b + (255 - b) * boost);
  }
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Barra de progreso con onda.
 *
 * Rendimiento: la onda son dos canvas dibujados UNA vez (base tenue y capa activa); el avance
 * es un `clip-path` sobre la capa activa y un `transform` en el indicador, escritos por un bucle
 * fuera de React. Antes se re-renderizaban ~80 divs con transiciones cada 250 ms.
 */
export const ProgressBar: React.FC = React.memo(() => {
  const { isLucid, lucidPrimary, lucidThemePrimary, isSpotifyConnected, loopA, loopB, isLoopActive, currentTrack, isPlaying } =
    usePlayerStore(
      useShallow((s) => ({
        isLucid: s.isLucid,
        lucidPrimary: s.lucidPrimaryColor,
        lucidThemePrimary: s.lucidTheme.primary,
        isSpotifyConnected: s.isSpotifyConnected,
        loopA: s.loopA,
        loopB: s.loopB,
        isLoopActive: s.isLoopActive,
        currentTrack: s.currentTrack,
        isPlaying: s.isPlaying,
      }))
    );
  const duration = usePlayerStore((s) => s.duration);

  const { seek: engineSeek } = useAudioPlayerActions();
  const { seek: spotifySeek } = useSpotifyActions();
  const palette = useChameleonPalette();

  const barRef = useRef<HTMLDivElement>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const playedWrapRef = useRef<HTMLDivElement>(null);
  const playedCanvasRef = useRef<HTMLCanvasElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef<HTMLDivElement>(null);
  const hoverLabelRef = useRef<HTMLSpanElement>(null);
  const currentLabelRef = useRef<HTMLSpanElement>(null);
  const widthRef = useRef(0);
  const dragRef = useRef<{ active: boolean; time: number }>({ active: false, time: 0 });
  const seekLockUntilRef = useRef(0);
  const lastCommittedAtRef = useRef(0);
  const lastSecondRef = useRef(-1);
  const effectiveDuration = duration > 0 ? duration : currentTrack?.duration || 0;
  const durationRef = useRef(effectiveDuration);
  useEffect(() => {
    durationRef.current = effectiveDuration;
  }, [effectiveDuration]);

  const rawPrimary = isLucid ? lucidPrimary || lucidThemePrimary || palette.primary : palette.primary || '#ffffff';
  const rawSecondary = palette.accent || palette.secondary || rawPrimary;
  const activeColor = useMemo(() => liftCoverColorForContrast(rawPrimary, '#f8fafc'), [rawPrimary]);
  const accentContrastColor = useMemo(() => liftCoverColorForContrast(rawSecondary, '#ffffff'), [rawSecondary]);
  const [rainbowWave, setRainbowWave] = useState(
    () => glassAppearanceService.get().rainbowEdge && !glassAppearanceService.get().liteMode
  );
  useEffect(
    () =>
      glassAppearanceService.subscribe(() => {
        const g = glassAppearanceService.get();
        setRainbowWave(Boolean(g.rainbowEdge && !g.liteMode));
      }),
    []
  );

  const [realWaveform, setRealWaveform] = useState<{ trackId: string; data: WaveformData } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const id = currentTrack?.id;
    if (!id) {
      setRealWaveform(null);
      return;
    }
    const cached = realWaveformCache.get(id);
    if (cached) {
      setRealWaveform({ trackId: id, data: cached });
      return;
    }
    setRealWaveform(null);

    const decodeReal = async () => {
      try {
        let fileToDecode: File | null = currentTrack.file || null;
        if (!fileToDecode) {
          const offlineEntry = await offlineAudioCache.getTrackFile(getOfflineCanonicalId(currentTrack));
          if (offlineEntry?.file) fileToDecode = offlineEntry.file;
        }
        if (!fileToDecode || fileToDecode.size > 40 * 1024 * 1024 || cancelled) return;
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ab = await fileToDecode.arrayBuffer();
        if (cancelled) return;
        const ctx = new AudioCtx();
        try {
          const decoded = await ctx.decodeAudioData(ab.slice(0));
          if (cancelled) return;
          const realData = waveformService.generateFromAudioBuffer(decoded, 96);
          if (realWaveformCache.size >= 30) {
            const firstKey = realWaveformCache.keys().next().value;
            if (firstKey) realWaveformCache.delete(firstKey);
          }
          realWaveformCache.set(id, realData);
          setRealWaveform({ trackId: id, data: realData });
        } finally {
          void ctx.close().catch(() => undefined);
        }
      } catch {
        /* fallback transparente a onda determinista */
      }
    };
    void decodeReal();
    return () => {
      cancelled = true;
    };
  }, [currentTrack]);

  const waveformData = useMemo(() => {
    if (realWaveform && currentTrack?.id && realWaveform.trackId === currentTrack.id) {
      return realWaveform.data;
    }
    const trackKey = currentTrack ? `${currentTrack.id || currentTrack.title}_${currentTrack.artist}` : 'auralis_studio_default';
    return waveformService.generateDeterministic(trackKey, duration || 210, 96);
  }, [currentTrack, duration, realWaveform]);

  /* ── Dibujo de la onda (solo al cambiar pista, tamaño o color) ── */
  const drawWave = useCallback(() => {
    const base = baseCanvasRef.current;
    const played = playedCanvasRef.current;
    const host = barRef.current;
    if (!base || !played || !host) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (w === 0 || h === 0) return;
    widthRef.current = w;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const c of [base, played]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    }
    const peaks = waveformData.peaks;
    const n = peaks.length;
    const gap = Math.max(1, Math.round(w / n) * 0.28);
    const bw = Math.max(1.2, (w - gap * (n - 1)) / n);

    const paint = (canvas: HTMLCanvasElement, color: string | CanvasGradient, glow: boolean) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = color;
      if (glow) {
        ctx.shadowColor = activeColor;
        ctx.shadowBlur = rainbowWave ? 9 : 7;
      }
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const bh = Math.max(3, peaks[i] * (h - 2));
        const x = i * (bw + gap);
        const y = (h - bh) / 2;
        if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, bw, bh, Math.min(bw / 2, 2));
        else ctx.rect(x, y, bw, bh);
      }
      ctx.fill();
    };
    paint(base, 'rgba(255,255,255,0.16)', false);
    const playedCtx = played.getContext('2d');
    const coverGrad = playedCtx?.createLinearGradient(0, 0, w, 0);
    if (coverGrad) {
      coverGrad.addColorStop(0, activeColor);
      coverGrad.addColorStop(0.72, accentContrastColor);
      coverGrad.addColorStop(1, '#ffffff');
      paint(played, coverGrad, true);
    } else {
      paint(played, activeColor, true);
    }
  }, [waveformData, activeColor, accentContrastColor, rainbowWave]);

  useEffect(() => {
    drawWave();
    const host = barRef.current;
    if (!host || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(drawWave);
    ro.observe(host);
    return () => ro.disconnect();
  }, [drawWave]);

  /* ── Avance: escribe directo al DOM ── */
  const paintProgress = useCallback((time: number, dur: number) => {
    const w = widthRef.current || barRef.current?.clientWidth || 0;
    if (w > 0 && widthRef.current !== w) widthRef.current = w;
    const p = dur > 0 ? clamp01(time / dur) : 0;
    if (playedWrapRef.current) playedWrapRef.current.style.clipPath = `inset(0 ${(100 - p * 100).toFixed(3)}% 0 0)`;
    if (thumbRef.current) thumbRef.current.style.transform = `translate3d(${(p * w).toFixed(2)}px,-50%,0)`;
    const sec = Math.floor(time);
    if (sec !== lastSecondRef.current && currentLabelRef.current) {
      lastSecondRef.current = sec;
      currentLabelRef.current.textContent = formatClock(time);
    }
  }, []);

  usePlaybackLoop(
    (t, d) => {
      if (dragRef.current.active || performance.now() < seekLockUntilRef.current) return;
      paintProgress(t, d);
    },
    isPlaying,
    30
  );

  // Duración o pista nuevas con la reproducción en pausa: reflejarlas de inmediato
  useEffect(() => {
    lastSecondRef.current = -1;
  }, [currentTrack, duration]);

  /* ── Interacción ── */
  const posFromClientX = (clientX: number) => {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    widthRef.current = rect.width;
    return clamp01((clientX - rect.left) / rect.width);
  };

  const posFromEvent = (e: React.PointerEvent | React.MouseEvent) => posFromClientX(e.clientX);

  const getLiveDuration = () => {
    const st = usePlayerStore.getState();
    return durationRef.current || st.duration || st.currentTrack?.duration || 0;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    const dur = getLiveDuration();
    if (!dur) return;
    const t = posFromEvent(e) * dur;
    dragRef.current = { active: true, time: t };
    paintProgress(t, dur);
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* fallback sin pointer capture */
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const dur = getLiveDuration();
    if (!dur) return;
    if (dragRef.current.active) e.stopPropagation();
    const pos = posFromEvent(e);
    if (hoverRef.current) hoverRef.current.style.transform = `translate3d(${(pos * widthRef.current).toFixed(1)}px,0,0)`;
    if (hoverLabelRef.current) hoverLabelRef.current.textContent = formatClock(pos * dur);
    if (dragRef.current.active) {
      dragRef.current.time = pos * dur;
      paintProgress(dragRef.current.time, dur);
    }
  };

  const commitSeek = (time: number) => {
    const dur = getLiveDuration();
    const clamped = dur > 0 ? Math.max(0, Math.min(dur, time)) : Math.max(0, time);
    seekLockUntilRef.current = performance.now() + 360;
    lastCommittedAtRef.current = performance.now();
    positionClock.syncSeconds(clamped, usePlayerStore.getState().isPlaying);
    usePlayerStore.getState().setCurrentTime(clamped);
    paintProgress(clamped, dur);
    if (isSpotifyActiveSource({ isSpotifyConnected, currentTrack })) spotifySeek(Math.round(clamped * 1000));
    else engineSeek(clamped);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    e.stopPropagation();
    const dur = getLiveDuration();
    const t = dur > 0 ? posFromEvent(e) * dur : dragRef.current.time;
    dragRef.current.active = false;
    paintProgress(t, dur);
    commitSeek(t);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ya liberado */
    }
  };

  const handleFallbackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (performance.now() - lastCommittedAtRef.current < 160) return;
    const dur = getLiveDuration();
    if (!dur) return;
    const t = posFromEvent(e) * dur;
    commitSeek(t);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const dur = durationRef.current;
    if (!dur) return;
    const step = e.shiftKey ? 15 : 5;
    const cur = usePlayerStore.getState().currentTime;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      commitSeek(Math.min(dur, cur + step));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      commitSeek(Math.max(0, cur - step));
    }
  };

  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / Math.max(1, duration)) * 100))}%`;

  return (
    <div className="w-full flex items-center gap-2 select-none" style={{ color: activeColor }}>
      <span ref={currentLabelRef} className="w-9 text-right font-mono tabular-nums text-[10px] text-white/70 shrink-0">
        0:00
      </span>

      <div
        ref={barRef}
        role="slider"
        tabIndex={0}
        aria-label="Posición de reproducción"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuetext={currentTrack ? currentTrack.title : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={handleFallbackClick}
        onKeyDown={handleKeyDown}
        className="relative flex-1 h-6 group cursor-pointer touch-none outline-none focus-visible:ring-1 focus-visible:ring-white/40 rounded-md"
        title="Arrastra para buscar en la onda"
      >
        <canvas ref={baseCanvasRef} className="absolute inset-0 pointer-events-none opacity-90 group-hover:opacity-100" />
        <div ref={playedWrapRef} className="absolute inset-0 pointer-events-none" style={{ clipPath: 'inset(0 100% 0 0)' }}>
          <canvas ref={playedCanvasRef} />
        </div>

        {/* Bucle A–B */}
        {loopA !== null && loopB !== null && duration > 0 && (
          <div
            className={`absolute inset-y-0.5 rounded-md pointer-events-none ${
              isLoopActive ? 'bg-amber-400/20 border-x-2 border-amber-400' : 'bg-white/10 border-x border-white/30'
            }`}
            style={{ left: pct(loopA), width: pct(loopB - loopA) }}
          />
        )}

        {/* Marcadores de drop */}
        {waveformData.drops.map((drop, idx) => (
          <div
            key={idx}
            className="absolute top-0 bottom-0 flex flex-col items-center pointer-events-none z-10"
            style={{ left: `${drop.timePct}%` }}
          >
            <div className="w-1.5 h-1.5 rounded-full bg-amber-400" title={`${drop.label} a los ${formatClock(drop.timestampSec)}`} />
            <div className="w-px flex-1 bg-amber-400/30" />
            <span className="hidden group-hover:flex items-center gap-0.5 text-[7.5px] font-mono tabular-nums font-bold text-amber-300 ios-glass-chrome px-1.5 py-0.5 rounded-full absolute -top-5 -translate-x-1/2 whitespace-nowrap border border-amber-300/25">
              <Zap className="w-2 h-2 text-amber-300" />
              {drop.label}
            </span>
          </div>
        ))}

        {loopA !== null && duration > 0 && (
          <div className="absolute -top-3.5 -translate-x-1/2 pointer-events-none z-20" style={{ left: pct(loopA) }}>
            <span className="text-[8px] font-mono font-bold px-1 rounded bg-amber-500 text-black leading-none">A</span>
          </div>
        )}
        {loopB !== null && duration > 0 && (
          <div className="absolute -top-3.5 -translate-x-1/2 pointer-events-none z-20" style={{ left: pct(loopB) }}>
            <span className="text-[8px] font-mono font-bold px-1 rounded bg-amber-500 text-black leading-none">B</span>
          </div>
        )}

        {/* Línea y tiempo al pasar el cursor */}
        <div
          ref={hoverRef}
          className="absolute top-0 bottom-0 left-0 w-px bg-white/50 pointer-events-none z-20 opacity-0 group-hover:opacity-100 transition-opacity duration-150"
        >
          <span
            ref={hoverLabelRef}
            className="absolute -top-7 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full ios-glass-chrome text-[10.5px] font-mono font-semibold text-white tabular-nums whitespace-nowrap shadow-[0_8px_20px_rgba(0,0,0,0.45)]"
          >
            0:00
          </span>
        </div>

        {/* Indicador circular luminoso */}
        <div
          ref={thumbRef}
          className="absolute left-0 top-1/2 -ml-1.5 w-2.5 h-2.5 group-hover:w-3 group-hover:h-3 group-hover:-ml-1.5 rounded-full pointer-events-none z-20 transition-[width,height] duration-150"
          style={{
            backgroundColor: '#ffffff',
            boxShadow: `0 0 0 2px ${activeColor}, 0 0 12px ${activeColor}`,
            transform: 'translate3d(0,-50%,0)',
          }}
        />
      </div>

      <span className="w-9 text-left font-mono tabular-nums text-[10px] text-white/45 shrink-0">{formatClock(duration)}</span>
    </div>
  );
});

ProgressBar.displayName = 'ProgressBar';
