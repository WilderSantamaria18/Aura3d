import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AudioEngine } from '../../services/audioEngine';

export interface CoverFlowKawarpBackdropProps {
  /** URL de la portada del álbum centrado (se funde y difumina en 2 capas líquidas) */
  coverUrl?: string;
  /** Identificador único del álbum para crossfade suave */
  coverKey: string;
  /** Color dominante de la portada */
  primaryColor: string;
  /** Color secundario de la portada */
  secondaryColor: string;
  /** Si el audio está sonando; cuando es false aplica Pause-on-Idle real */
  isPlaying: boolean;
  /** Señal externa opcional (para el sintetizador demo del Landing) */
  getSignal?: () => { bass: number; mids: number; energy: number };
}

/**
 * CoverFlowKawarpBackdrop — Fondo Kawarp Líquido derivado directamente de la portada del álbum
 *
 * Combina la imagen real de la portada centrada del carrusel en dos capas contrarrotantes
 * fuertemente difuminadas y saturadas + malla cromática armónica, animadas con deriva
 * Lissajous y pulso de graves vía `transform` directo (0 re-renders por frame, Pause-on-Idle).
 */
export const CoverFlowKawarpBackdrop: React.FC<CoverFlowKawarpBackdropProps> = React.memo(({
  coverUrl,
  coverKey,
  primaryColor,
  secondaryColor,
  isPlaying,
  getSignal,
}) => {
  const layerARef = useRef<HTMLDivElement>(null);
  const layerBRef = useRef<HTMLDivElement>(null);
  const orbRef = useRef<HTMLDivElement>(null);

  const stateRef = useRef({ isPlaying, getSignal });
  useEffect(() => {
    stateRef.current = { isPlaying, getSignal };
  }, [isPlaying, getSignal]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let rafId = 0;
    let isRunning = false;
    let phase = 0;
    let smoothBass = 0;
    let smoothMids = 0;
    let lastTime = performance.now();
    let lastPaint = 0;

    const loop = (now: number) => {
      rafId = 0;
      if (document.hidden) {
        isRunning = false;
        return;
      }

      // Throttling suave a ~30 FPS para el fondo líquido ambiental: ahorra ~50% de fill-rate GPU
      if (now - lastPaint < 32) {
        rafId = requestAnimationFrame(loop);
        return;
      }
      lastPaint = now;

      const dt = Math.min(0.06, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const cur = stateRef.current;
      let targetBass = 0;
      let targetMids = 0;
      if (cur.isPlaying) {
        if (cur.getSignal) {
          const sig = cur.getSignal();
          targetBass = sig.bass;
          targetMids = sig.mids;
        } else {
          const freq = AudioEngine.getInstance().getFrequencyData();
          targetBass = freq.bass || 0;
          targetMids = freq.mids || 0;
        }
      }

      smoothBass += (targetBass - smoothBass) * Math.min(1, dt * (cur.isPlaying ? 8 : 4));
      smoothMids += (targetMids - smoothMids) * Math.min(1, dt * (cur.isPlaying ? 6 : 4));

      if (cur.isPlaying) {
        phase += dt * (0.34 + smoothBass * 0.55);
      }

      const scaleA = 1.38 + Math.sin(phase * 0.7) * 0.08 + smoothBass * 0.12;
      const rotA = Math.sin(phase * 0.35) * 14;
      const txA = Math.cos(phase * 0.45) * 4.5;
      const tyA = Math.sin(phase * 0.38) * 4.5;

      const scaleB = 1.48 + Math.cos(phase * 0.6) * 0.1 + smoothMids * 0.1;
      const rotB = -Math.cos(phase * 0.28) * 18;
      const txB = -Math.sin(phase * 0.42) * 5;
      const tyB = Math.cos(phase * 0.36) * 5;

      if (layerARef.current) {
        layerARef.current.style.transform = `translate3d(${txA.toFixed(2)}%, ${tyA.toFixed(2)}%, 0) scale(${scaleA.toFixed(4)}) rotate(${rotA.toFixed(2)}deg)`;
      }
      if (layerBRef.current) {
        layerBRef.current.style.transform = `translate3d(${txB.toFixed(2)}%, ${tyB.toFixed(2)}%, 0) scale(${scaleB.toFixed(4)}) rotate(${rotB.toFixed(2)}deg)`;
      }
      if (orbRef.current) {
        const orbScale = 1.05 + smoothBass * 0.18;
        orbRef.current.style.transform = `translate3d(${(txA * 0.8).toFixed(2)}%, ${(tyB * 0.8).toFixed(2)}%, 0) scale(${orbScale.toFixed(4)})`;
      }

      // Pause-on-Idle estricto
      if (!cur.isPlaying && smoothBass < 0.004 && smoothMids < 0.004) {
        isRunning = false;
        return;
      }

      rafId = requestAnimationFrame(loop);
    };

    const start = () => {
      if (isRunning || document.hidden) return;
      isRunning = true;
      lastTime = performance.now();
      rafId = requestAnimationFrame(loop);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        isRunning = false;
      } else if (stateRef.current.isPlaying) {
        start();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    if (isPlaying) start();

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isPlaying, coverKey]);

  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 overflow-hidden pointer-events-none select-none bg-[#05060b]"
    >
      {/* Crossfade suave entre portadas al girar el carrusel */}
      <AnimatePresence mode="sync">
        <motion.div
          key={coverKey}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
          className="absolute inset-0"
        >
          {/* Capa 1: Portada real líquida en deriva principal (blur optimizado GPU) */}
          <div
            ref={layerARef}
            className="absolute inset-[-14%] will-change-transform"
            style={{
              transform: 'scale(1.32)',
              filter: 'blur(36px) saturate(175%) brightness(0.86)',
            }}
          >
            {coverUrl ? (
              <img
                src={coverUrl}
                alt=""
                decoding="async"
                className="w-full h-full object-cover"
              />
            ) : (
              <div
                className="w-full h-full"
                style={{
                  background: `radial-gradient(circle at 28% 30%, ${primaryColor} 0%, transparent 58%),
                               radial-gradient(circle at 74% 68%, ${secondaryColor} 0%, transparent 62%),
                               radial-gradient(circle at 60% 25%, ${primaryColor}bb 0%, #060811 76%)`,
                }}
              />
            )}
          </div>

          {/* Capa 2: Contrarrotación especular de la portada (sin mix-blend-screen costoso) */}
          <div
            ref={layerBRef}
            className="absolute inset-[-16%] opacity-45 will-change-transform"
            style={{
              transform: 'scale(1.4) rotate(-12deg)',
              filter: 'blur(42px) saturate(195%) brightness(0.76)',
            }}
          >
            {coverUrl ? (
              <img
                src={coverUrl}
                alt=""
                decoding="async"
                className="w-full h-full object-cover scale-x-[-1]"
              />
            ) : (
              <div
                className="w-full h-full"
                style={{
                  background: `radial-gradient(circle at 72% 28%, ${primaryColor}cc 0%, transparent 55%),
                               radial-gradient(circle at 24% 74%, ${secondaryColor}dd 0%, transparent 60%)`,
                }}
              />
            )}
          </div>

          {/* Capa 3: Pulso cromático volumétrico central */}
          <div
            ref={orbRef}
            className="absolute inset-0 opacity-55 will-change-transform"
            style={{
              background: `radial-gradient(ellipse 68% 58% at 50% 44%, ${primaryColor}40 0%, ${secondaryColor}26 42%, transparent 74%)`,
            }}
          />
        </motion.div>
      </AnimatePresence>

      {/* Velo especular superior sutil (luz cenital iOS 26 Liquid Glass) */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 72% 30% at 50% 0%, rgba(255, 255, 255, 0.06) 0%, transparent 72%)',
        }}
      />

      {/* Viñeta de contraste cinematográfica para legibilidad impecable sin apagar el color del álbum */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 88% 80% at 50% 46%, rgba(5, 7, 13, 0.16) 0%, rgba(4, 6, 12, 0.56) 66%, rgba(3, 5, 10, 0.84) 100%)',
        }}
      />
    </div>
  );
});

CoverFlowKawarpBackdrop.displayName = 'CoverFlowKawarpBackdrop';
export default CoverFlowKawarpBackdrop;
