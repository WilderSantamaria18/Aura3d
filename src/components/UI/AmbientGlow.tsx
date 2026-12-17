import React, { useEffect, useRef } from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAIAudioEngine } from '../../hooks/useAIAudioEngine';
import { ambientDustEnabled } from '../../config/vizAtmosphere';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  color: string;
}

/**
 * AmbientGlow — viñeta cinematográfica y polvo espacial ambiental.
 *
 * Se retiraron los efectos de sombreado ligados al ratón (foco especular que
 * seguía al cursor, estela de partículas y paralaje del polvo): cada `mousemove`
 * actualizaba estado de React y añadía hasta 4 partículas nuevas con su propio
 * `save()/restore()`, además de reescribir un gradiente a pantalla completa. El
 * canvas se queda con el polvo ambiental, que ya es reactivo al audio.
 */
const AmbientGlowCanvas: React.FC<{ visualizerMode: ReturnType<typeof usePlayerStore.getState>['visualizerMode'] }> = ({
  visualizerMode,
}) => {
  const isLucid = usePlayerStore((s) => s.isLucid);
  const lucidPrimary = usePlayerStore((s) => s.lucidPrimaryColor || s.lucidTheme.primary || '#00f2fe');
  const { beatPulse, primaryColor: aiColor } = useAIAudioEngine();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeColor = isLucid ? lucidPrimary : aiColor || '#00e5ff';

  const beatPulseRef = useRef(beatPulse);
  const activeColorRef = useRef(activeColor);
  const visualizerModeRef = useRef(visualizerMode);
  useEffect(() => {
    beatPulseRef.current = beatPulse;
    activeColorRef.current = activeColor;
    visualizerModeRef.current = visualizerMode;
  }, [beatPulse, activeColor, visualizerMode]);

  // Ambient Space Dust Loop con Pause-on-Idle real: solo corre en escenas 3D activas y pestaña visible
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (visualizerMode === 'blob' || !ambientDustEnabled(visualizerMode)) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let animId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize, { passive: true });

    const particleCount = 35;
    const initialColor = activeColorRef.current;
    const particles: Particle[] = Array.from({ length: particleCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.3,
      vy: -0.2 - Math.random() * 0.4,
      size: 1.0 + Math.random() * 2.2,
      alpha: 0.15 + Math.random() * 0.45,
      color: Math.random() > 0.5 ? initialColor : '#ffffff',
    }));

    const render = () => {
      animId = 0;
      if (document.hidden) return;
      ctx.clearRect(0, 0, width, height);

      const mode = visualizerModeRef.current;
      if (mode !== 'blob' && ambientDustEnabled(mode)) {
        const pulse = beatPulseRef.current;
        const color = activeColorRef.current;
        const pulseMult = 0.6 + pulse * 0.4;

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.x += p.vx;
          p.y += p.vy;

          if (p.y < -10) p.y = height + 10;
          if (p.x < -10) p.x = width + 10;
          if (p.x > width + 10) p.x = -10;

          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fillStyle = p.color === '#ffffff' ? '#ffffff' : color;
          ctx.globalAlpha = p.alpha * pulseMult;
          ctx.fill();
        }
      }

      animId = requestAnimationFrame(render);
    };

    const onVisibility = () => {
      if (document.hidden && animId) {
        cancelAnimationFrame(animId);
        animId = 0;
      } else if (!document.hidden && !animId) {
        animId = requestAnimationFrame(render);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    animId = requestAnimationFrame(render);

    return () => {
      if (animId) cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [visualizerMode]);

  return (
    <div className="fixed inset-0 pointer-events-none z-[1] overflow-hidden select-none">
      {/* ── 1. Cinematic Vignette & Depth of Field ── */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(ellipse at center, transparent 52%, rgba(2, 4, 10, 0.45) 82%, rgba(1, 2, 6, 0.88) 100%)',
        }}
      />

      {/* ── 2. Ambient Space Dust Canvas ── */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
    </div>
  );
};

export const AmbientGlow: React.FC = React.memo(() => {
  const visualizerMode = usePlayerStore((s) => s.visualizerMode);
  // Guard estricto antes de montar `useAIAudioEngine()`: evita iniciar `aiAudioAnalysis`
  // y re-renders por beat cuando el modo activo no usa polvo espacial.
  if (visualizerMode === 'blob' || !ambientDustEnabled(visualizerMode)) {
    return null;
  }
  return <AmbientGlowCanvas visualizerMode={visualizerMode} />;
});
