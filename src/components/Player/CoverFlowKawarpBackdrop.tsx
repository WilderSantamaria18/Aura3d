import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AudioEngine } from '../../services/audioEngine';
import { backgroundPowerService } from '../../services/backgroundPowerService';

export interface CoverFlowKawarpBackdropProps {
  /** URL de la portada del álbum centrado (se funde y difumina en 2 capas líquidas) */
  coverUrl?: string;
  /** Identificador único del álbum para crossfade suave */
  coverKey: string;
  /** Color dominante de la portada */
  primaryColor: string;
  /** Color secundario de la portada */
  secondaryColor: string;
  /** Si el audio está sonando; cuando es false aplica Pause-on-Idle tras completar la transición */
  isPlaying: boolean;
  /** Modo visual: 'kawarp' (portada difuminada animada) o 'ambient' (color ambiental reactivo a la portada, ~0% GPU) */
  mode?: 'kawarp' | 'ambient';
  /** Señal externa opcional (para el sintetizador demo del Landing) */
  getSignal?: () => { bass: number; mids: number; energy: number };
}

/**
 * CoverFlowKawarpBackdrop — Fondo Kawarp Líquido derivado directamente de la portada del álbum.
 *
 * Los contenedores transformados (`layerARef`, `layerBRef`, `orbRef`) permanecen montados
 * fuera de `AnimatePresence` para que los refs NUNCA se desconecten durante el crossfade
 * entre portadas, manteniendo la animación líquida fluida en cada cambio de pista.
 */
export const CoverFlowKawarpBackdrop: React.FC<CoverFlowKawarpBackdropProps> = React.memo(({
  coverUrl,
  coverKey,
  primaryColor,
  secondaryColor,
  isPlaying,
  mode = 'kawarp',
  getSignal,
}) => {
  const layerARef = useRef<HTMLDivElement>(null);
  const layerBRef = useRef<HTMLDivElement>(null);
  const orbRef = useRef<HTMLDivElement>(null);

  const stateRef = useRef({ isPlaying, getSignal });
  const phaseRef = useRef(0);
  const transitionBoostRef = useRef(0);

  useEffect(() => {
    stateRef.current = { isPlaying, getSignal };
  }, [isPlaying, getSignal]);

  // Impulso cinético breve cada vez que cambia la portada para que la transición cobre vida incluso en pausa
  useEffect(() => {
    transitionBoostRef.current = 1.0;
  }, [coverKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let rafId = 0;
    let isRunning = false;
    let smoothBass = 0;
    let smoothMids = 0;
    let lastTime = performance.now();
    let lastPaint = 0;

    const loop = (now: number) => {
      rafId = 0;
      if (document.hidden || backgroundPowerService.isSuspended()) {
        isRunning = false;
        return;
      }

      // ~30 FPS suaves para fondo ambiental líquido (equilibrio GPU + fluidez visual)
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

      transitionBoostRef.current = Math.max(0, transitionBoostRef.current - dt * 0.85);
      const boost = transitionBoostRef.current;

      smoothBass += (targetBass - smoothBass) * Math.min(1, dt * (cur.isPlaying ? 8 : 4));
      smoothMids += (targetMids - smoothMids) * Math.min(1, dt * (cur.isPlaying ? 6 : 4));

      if (cur.isPlaying || boost > 0.01) {
        phaseRef.current += dt * (0.38 + smoothBass * 0.58 + boost * 0.55);
      }

      const phase = phaseRef.current;

      const scaleA = 1.38 + Math.sin(phase * 0.7) * 0.08 + smoothBass * 0.12 + boost * 0.05;
      const rotA = Math.sin(phase * 0.35) * 14;
      const txA = Math.cos(phase * 0.45) * 4.5;
      const tyA = Math.sin(phase * 0.38) * 4.5;

      const scaleB = 1.48 + Math.cos(phase * 0.6) * 0.1 + smoothMids * 0.1 + boost * 0.04;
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
        const orbScale = 1.05 + smoothBass * 0.18 + boost * 0.06;
        orbRef.current.style.transform = `translate3d(${(txA * 0.8).toFixed(2)}%, ${(tyB * 0.8).toFixed(2)}%, 0) scale(${orbScale.toFixed(4)})`;
      }

      // Pause-on-Idle estricto una vez disipada la transición
      if (!cur.isPlaying && smoothBass < 0.004 && smoothMids < 0.004 && boost < 0.01) {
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
      } else if (stateRef.current.isPlaying || transitionBoostRef.current > 0.01) {
        start();
      }
    };

    const unsubPower = backgroundPowerService.subscribe(() => {
      if (backgroundPowerService.isSuspended()) {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        isRunning = false;
      } else if (stateRef.current.isPlaying || transitionBoostRef.current > 0.01) {
        start();
      }
    });

    document.addEventListener('visibilitychange', onVisibility);
    if (isPlaying || transitionBoostRef.current > 0.01) start();

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubPower();
    };
  }, [isPlaying, coverKey, mode]);

  const fallbackGradientA = `radial-gradient(circle at 28% 30%, ${primaryColor} 0%, transparent 58%), radial-gradient(circle at 74% 68%, ${secondaryColor} 0%, transparent 62%), radial-gradient(circle at 60% 25%, ${primaryColor}bb 0%, #060811 76%)`;
  const fallbackGradientB = `radial-gradient(circle at 72% 28%, ${primaryColor}cc 0%, transparent 55%), radial-gradient(circle at 24% 74%, ${secondaryColor}dd 0%, transparent 60%)`;

  if (mode === 'ambient') {
    return (
      <div
        aria-hidden="true"
        className="absolute inset-0 overflow-hidden pointer-events-none select-none bg-[#05070e]"
      >
        <div
          ref={layerARef}
          className="absolute inset-[-18%] will-change-transform transition-[background] duration-1000 ease-out"
          style={{
            background: `radial-gradient(circle at 26% 32%, ${primaryColor}cc 0%, transparent 56%), radial-gradient(circle at 76% 68%, ${secondaryColor}b8 0%, transparent 60%), linear-gradient(145deg, ${primaryColor}38 0%, #05070e 58%, ${secondaryColor}30 100%)`,
          }}
        />
        <div
          ref={layerBRef}
          className="absolute inset-[-18%] opacity-65 will-change-transform transition-[background] duration-1000 ease-out"
          style={{
            background: `radial-gradient(circle at 72% 28%, ${primaryColor}90 0%, transparent 52%), radial-gradient(circle at 28% 76%, ${secondaryColor}95 0%, transparent 56%)`,
          }}
        />
        <div
          ref={orbRef}
          className="absolute inset-0 opacity-60 will-change-transform transition-[background] duration-700"
          style={{
            background: `radial-gradient(ellipse 68% 58% at 50% 44%, ${primaryColor}48 0%, ${secondaryColor}26 42%, transparent 74%)`,
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 88% 80% at 50% 46%, rgba(5, 7, 13, 0.14) 0%, rgba(4, 6, 12, 0.52) 66%, rgba(3, 5, 10, 0.84) 100%)',
          }}
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 overflow-hidden pointer-events-none select-none bg-[#05060b]"
    >
      {/* Capa 1 persistente: Portada real líquida en deriva principal (refs estables) */}
      <div
        ref={layerARef}
        className="absolute inset-[-14%] will-change-transform"
        style={{
          transform: 'scale(1.32)',
          filter: 'blur(36px) saturate(175%) brightness(0.86)',
        }}
      >
        <AnimatePresence mode="sync">
          <motion.div
            key={`a-${coverKey}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0"
          >
            {coverUrl ? (
              <img src={coverUrl} alt="" decoding="async" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full" style={{ background: fallbackGradientA }} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Capa 2 persistente: Contrarrotación especular de la portada */}
      <div
        ref={layerBRef}
        className="absolute inset-[-16%] opacity-45 will-change-transform"
        style={{
          transform: 'scale(1.4) rotate(-12deg)',
          filter: 'blur(42px) saturate(195%) brightness(0.76)',
        }}
      >
        <AnimatePresence mode="sync">
          <motion.div
            key={`b-${coverKey}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0"
          >
            {coverUrl ? (
              <img src={coverUrl} alt="" decoding="async" className="w-full h-full object-cover scale-x-[-1]" />
            ) : (
              <div className="w-full h-full" style={{ background: fallbackGradientB }} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Capa 3 persistente: Pulso cromático volumétrico central */}
      <div
        ref={orbRef}
        className="absolute inset-0 opacity-55 will-change-transform transition-[background] duration-700"
        style={{
          background: `radial-gradient(ellipse 68% 58% at 50% 44%, ${primaryColor}40 0%, ${secondaryColor}26 42%, transparent 74%)`,
        }}
      />

      {/* Velo especular superior sutil (luz cenital iOS 26 Liquid Glass) */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 72% 30% at 50% 0%, rgba(255, 255, 255, 0.06) 0%, transparent 72%)',
        }}
      />

      {/* Viñeta de contraste cinematográfica */}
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
