import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Activity, Zap, Layers, Radio } from 'lucide-react';
import { IOS_SPRING } from '../../motion/iosSprings';
import { Scene3D } from './pro/ProParts';
import { readDemoSignal, type LandingDisc } from './landingData';

type StageTab = 'refraction' | 'pads' | 'orbit' | 'signal';

interface UnifiedStudioStageProps {
  focusedDisc: LandingDisc;
  isPlaying: boolean;
}

class QuickPadSynth {
  private ctx: AudioContext | null = null;

  private ensureCtx(): AudioContext {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  public kick() {
    const ctx = this.ensureCtx();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.3);
    g.gain.setValueAtTime(0.75, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.35);
  }

  public noiseHit(freq: number, dur: number, vol: number) {
    const ctx = this.ensureCtx();
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.setValueAtTime(freq, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.01);
  }

  public tone(freq: number, dur = 0.45) {
    const ctx = this.ensureCtx();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  public chord() {
    [523.25, 659.25, 783.99, 987.77].forEach((n, idx) => {
      window.setTimeout(() => this.tone(n, 0.5), idx * 55);
    });
  }
}

const padSynth = new QuickPadSynth();

const SIGNAL_STAGES = [
  { n: '01', title: 'Captura directa', meta: '48 kHz · 32-bit float' },
  { n: '02', title: 'Ventana síncrona', meta: '128 samples · 2.66 ms' },
  { n: '03', title: 'FFT logarítmica', meta: '160 bandas activas' },
  { n: '04', title: 'Composición GPU', meta: 'WebGL 2.0 + Canvas' },
  { n: '05', title: 'Salida en pantalla', meta: '7.8 ms round-trip' },
];

/**
 * Acto 2 — Escenario Unificado Interactivo (4 Modos Jugables, 1 Solo Canvas Activo)
 *
 * Condensa refracción 160, pads Web Audio, tracking óptico de 21 nodos y osciloscopio
 * de señal en una única consola ancha con Pause-on-Offscreen real via IntersectionObserver.
 */
export const UnifiedStudioStage: React.FC<UnifiedStudioStageProps> = ({ focusedDisc, isPlaying }) => {
  const [tab, setTab] = useState<StageTab>('refraction');
  const [activePad, setActivePad] = useState<string | null>(null);
  const [hitCount, setHitCount] = useState(0);
  const [isVisible, setIsVisible] = useState(true);

  const sectionRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ x: 0.5, y: 0.5, active: false, down: false });
  const ripplesRef = useRef<Array<{ x: number; y: number; r: number; alpha: number }>>([]);
  const readoutRef = useRef<HTMLSpanElement | null>(null);
  const propsRef = useRef({ accent: focusedDisc.accent, isPlaying });
  useEffect(() => {
    propsRef.current = { accent: focusedDisc.accent, isPlaying };
  }, [focusedDisc.accent, isPlaying]);

  // Pausa real cuando la sección sale del viewport
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => setIsVisible(entries[0]?.isIntersecting ?? false),
      { rootMargin: '120px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Único bucle de canvas para la pestaña activa (refraction | hands | signal)
  useEffect(() => {
    if (tab === 'pads' || !isVisible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let w = 0;
    let h = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      const rect = canvas.getBoundingClientRect();
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const draw = (now: number) => {
      rafId = 0;
      if (document.hidden) return;
      const t = now * 0.001;
      const { accent, isPlaying: playing } = propsRef.current;
      const sig = playing ? readDemoSignal() : { bass: 0.12 + 0.08 * Math.sin(t * 2.2), mids: 0.14, treble: 0.1, energy: 0.15, raw: undefined };
      const ptr = pointerRef.current;

      ctx.clearRect(0, 0, w, h);

      if (tab === 'refraction') {
        const cx = w / 2 + (ptr.active ? (ptr.x - 0.5) * 44 : 0);
        const cy = h / 2 + (ptr.active ? (ptr.y - 0.5) * 28 : 0);
        const rays = 160;
        const baseR = Math.min(w, h) * 0.27;
        const ellipseY = 0.48;

        for (let i = 0; i < rays; i++) {
          const angle = (i / rays) * Math.PI * 2 + t * 0.22;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);

          let amp = 0.16 + Math.sin(i * 0.35 + t * 2.6) * 0.08 + sig.bass * 0.35;
          if (sig.raw && sig.raw.length > 0) {
            const bin = Math.min(sig.raw.length - 1, Math.floor((i / rays) * sig.raw.length * 0.65));
            amp = 0.08 + (sig.raw[bin] / 255) * 0.82;
          }

          if (ptr.active) {
            const px = cx + cos * baseR;
            const py = cy + sin * baseR * ellipseY;
            const dist = Math.hypot(px - ptr.x * w, py - ptr.y * h);
            if (dist < 140) amp += (1 - dist / 140) * 0.65;
          }

          const barH = Math.max(8, amp * Math.min(w, h) * 0.28);
          const x0 = cx + cos * baseR;
          const y0 = cy + sin * baseR * ellipseY;
          const depth = 0.35 + 0.65 * ((sin + 1) * 0.5);

          ctx.strokeStyle = i % 4 === 0 ? accent : `rgba(245, 247, 252, ${(depth * 0.72).toFixed(2)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0 + cos * 6, y0 - barH * depth);
          ctx.stroke();
        }

        // Ondas expansivas táctiles al hacer clic en el lienzo
        const ripples = ripplesRef.current;
        for (let i = ripples.length - 1; i >= 0; i--) {
          const rp = ripples[i];
          rp.r += 4.2;
          rp.alpha *= 0.94;
          if (rp.alpha < 0.02) {
            ripples.splice(i, 1);
            continue;
          }
          ctx.beginPath();
          ctx.arc(rp.x * w, rp.y * h, rp.r, 0, Math.PI * 2);
          ctx.strokeStyle = accent;
          ctx.globalAlpha = rp.alpha;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      } else if (tab === 'orbit') {
        // Campo topográfico orbital (preview vivo de Terreno + Synthwave + Edge 25)
        const cx = w / 2 + (ptr.active ? (ptr.x - 0.5) * 60 : 0);
        const cy = h / 2 + (ptr.active ? (ptr.y - 0.5) * 40 : 0);
        const rings = 9;
        const maxR = Math.min(w, h) * 0.44;
        for (let r = 1; r <= rings; r++) {
          const norm = r / rings;
          const radius = norm * maxR * (1 + sig.bass * 0.14);
          ctx.beginPath();
          const segs = 72;
          for (let s = 0; s <= segs; s++) {
            const a = (s / segs) * Math.PI * 2;
            const wobble =
              Math.sin(a * 4 + t * (1.8 + norm) + r) * (6 + sig.bass * 18 * norm) +
              Math.cos(a * 7 - t * 2.2) * (3 + sig.mids * 10);
            const rr = radius + wobble;
            const px = cx + Math.cos(a) * rr;
            const py = cy + Math.sin(a) * rr * 0.54;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.strokeStyle = r % 3 === 0 ? accent : `rgba(245, 247, 252, ${(0.18 + norm * 0.42).toFixed(2)})`;
          ctx.lineWidth = r % 3 === 0 ? 1.8 : 1.1;
          ctx.stroke();
        }

        // 25 nodos perimetrales orbitando
        for (let n = 0; n < 25; n++) {
          const a = (n / 25) * Math.PI * 2 + t * 0.55;
          const nx = cx + Math.cos(a) * maxR * 0.96;
          const ny = cy + Math.sin(a) * maxR * 0.52;
          const pulse = 2.2 + (n % 2 === 0 ? sig.bass * 3.8 : sig.treble * 2.6);
          ctx.beginPath();
          ctx.arc(nx, ny, pulse, 0, Math.PI * 2);
          ctx.fillStyle = n % 5 === 0 ? accent : 'rgba(255,255,255,0.85)';
          ctx.fill();
        }
      } else if (tab === 'signal') {
        // Osciloscopio multi-armónico limpio
        const midY = h / 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(w, midY);
        ctx.stroke();

        const waves = [
          { color: accent, amp: 0.24 + sig.bass * 0.22, freq: 2.2, speed: 2.6, width: 2.2 },
          { color: 'rgba(255,255,255,0.55)', amp: 0.14 + sig.mids * 0.18, freq: 4.1, speed: -1.9, width: 1.4 },
        ];

        waves.forEach((wv) => {
          ctx.strokeStyle = wv.color;
          ctx.lineWidth = wv.width;
          ctx.beginPath();
          for (let x = 0; x <= w; x += 4) {
            const nx = x / w;
            const env = Math.sin(nx * Math.PI);
            const y = midY + Math.sin(nx * Math.PI * 2 * wv.freq + t * wv.speed) * (h * wv.amp * env);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        });
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [tab, isVisible]);

  const triggerPad = (id: string, fn: () => void) => {
    fn();
    setActivePad(id);
    setHitCount((c) => c + 1);
    window.setTimeout(() => setActivePad((cur) => (cur === id ? null : cur)), 170);
  };

  const tabs: { id: StageTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'refraction', label: 'Refracción 160', icon: Activity },
    { id: 'pads', label: 'Sintetizador Touch', icon: Zap },
    { id: 'orbit', label: 'Órbita 25 Nodos', icon: Layers },
    { id: 'signal', label: 'Señal 7.8 ms', icon: Radio },
  ];

  return (
    <section id="escenario" ref={sectionRef} className="relative w-full py-24 sm:py-28 px-6 md:px-12">
      <div className="w-full max-w-[1240px] mx-auto flex flex-col gap-8">
        {/* Encabezado + Selector Segmentado iOS */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-[640px]">
            <h2 className="lp-h2 text-4xl sm:text-5xl md:text-[54px] text-white">
              Cuatro instrumentos,{' '}
              <span className="lp-accent-emphasis">un solo lienzo.</span>
            </h2>
            <p className="lp-lead text-[15px] sm:text-base mt-3">
              Cambia de módulo sin salir de la página. Solo el instrumento activo usa tu GPU; el resto permanece en reposo absoluto.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Módulos del escenario interactivo"
            className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full ios-glass-chrome self-start lg:self-auto"
          >
            {tabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.id)}
                  className={`relative h-9 px-3.5 rounded-full flex items-center gap-1.5 text-[12.5px] font-medium cursor-pointer transition-colors ${
                    active ? 'text-[#05080f] font-semibold' : 'text-white/70 hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="landing-stage-tab"
                      transition={IOS_SPRING.snappy}
                      className="absolute inset-0 rounded-full bg-white"
                    />
                  )}
                  <Icon className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10 whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Consola Cinema Única con entrada 3D en perspectiva ligada al scroll */}
        <Scene3D intensity={1.1}>
        <div className="lp-instrument-frame">
          <div className="lp-instrument-header">
            <span>
              {tab === 'refraction'
                ? 'CONICAL DEFLECTOR · 160 BANDS'
                : tab === 'pads'
                ? `NATIVE WEB AUDIO SYNTH · HITS ${hitCount}`
                : tab === 'orbit'
                ? 'TOPOGRAPHIC ORBIT · 25 NODES'
                : 'SYNCHRONOUS DSP PIPELINE · 48 KHZ'}
            </span>
            <span ref={readoutRef} className="tabular-nums text-white/75">
              {tab === 'refraction'
                ? 'MUEVE O HAZ CLIC'
                : tab === 'pads'
                ? '0 MS LATENCIA'
                : tab === 'orbit'
                ? 'INCLINA CON EL CURSOR'
                : '7.8 MS ROUND-TRIP'}
            </span>
          </div>

          <AnimatePresence mode="wait" initial={false}>
          {tab === 'pads' ? (
            <motion.div
              key="stage-pads"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={IOS_SPRING.snappy}
              className="p-6 sm:p-10 grid grid-cols-2 sm:grid-cols-3 gap-3.5 sm:gap-5 min-h-[380px] sm:min-h-[430px] items-stretch"
            >
              {[
                { id: 'kick', label: '808 Sub', note: 'C1 · 34 Hz', dot: focusedDisc.accent, fn: () => padSynth.kick() },
                { id: 'snare', label: 'Snare', note: 'WHITE NOISE', dot: '#ffffff', fn: () => padSynth.noiseHit(1200, 0.16, 0.45) },
                { id: 'hihat', label: 'Hi-Hat', note: '7.5 kHz', dot: '#ff9f0a', fn: () => padSynth.noiseHit(7500, 0.06, 0.32) },
                { id: 'lead1', label: 'Lead C4', note: '261.6 Hz', dot: '#00e5ff', fn: () => padSynth.tone(261.63) },
                { id: 'lead2', label: 'Lead G4', note: '392.0 Hz', dot: '#34c759', fn: () => padSynth.tone(392.0) },
                { id: 'chime', label: 'Arpegio', note: 'CMaj7', dot: '#ff2d55', fn: () => padSynth.chord() },
              ].map((pad) => {
                const pressed = activePad === pad.id;
                return (
                  <motion.button
                    key={pad.id}
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    transition={IOS_SPRING.snappy}
                    onClick={() => triggerPad(pad.id, pad.fn)}
                    className={`relative overflow-hidden rounded-[20px] border p-5 sm:p-6 flex flex-col justify-between items-start text-left cursor-pointer select-none ${
                      pressed
                        ? 'bg-white text-[#05080f] border-white shadow-[0_12px_30px_rgba(255,255,255,0.18)]'
                        : 'bg-white/[0.045] hover:bg-white/[0.085] border-white/[0.10] hover:border-white/[0.24] text-white'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: pressed ? '#05080f' : pad.dot }}
                      aria-hidden="true"
                    />
                    <div>
                      <div className="font-aesthetic text-[20px] sm:text-[24px] leading-tight">{pad.label}</div>
                      <div className={`font-mono text-[11px] tabular-nums mt-1 ${pressed ? 'text-[#05080f]/70' : 'text-white/55'}`}>
                        {pad.note}
                      </div>
                    </div>
                  </motion.button>
                );
              })}
            </motion.div>
          ) : (
            <motion.div
              key={`stage-${tab}`}
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.985 }}
              transition={IOS_SPRING.snappy}
              className={`grid grid-cols-1 ${tab === 'signal' ? 'lg:grid-cols-12' : ''} min-h-[380px] sm:min-h-[430px]`}
            >
              <div
                className={`relative ${tab === 'signal' ? 'lg:col-span-7' : ''} h-[380px] sm:h-[430px] bg-[#04060c] cursor-crosshair select-none`}
                onMouseMove={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  const x = (e.clientX - r.left) / r.width;
                  const y = (e.clientY - r.top) / r.height;
                  pointerRef.current.x = x;
                  pointerRef.current.y = y;
                  pointerRef.current.active = true;
                  if (readoutRef.current && tab === 'refraction') {
                    readoutRef.current.textContent = `DEFLEXIÓN ${(x * 100).toFixed(0)}%`;
                  } else if (readoutRef.current && tab === 'orbit') {
                    readoutRef.current.textContent = `ÓRBITA ${(x * 360).toFixed(0)}°`;
                  }
                }}
                onMouseDown={(e) => {
                  pointerRef.current.down = true;
                  const r = e.currentTarget.getBoundingClientRect();
                  const rx = (e.clientX - r.left) / r.width;
                  const ry = (e.clientY - r.top) / r.height;
                  if (tab === 'refraction') {
                    ripplesRef.current.push({ x: rx, y: ry, r: 10, alpha: 0.9 });
                    padSynth.tone(220 + rx * 440, 0.28);
                  } else if (tab === 'orbit') {
                    padSynth.chord();
                    if (readoutRef.current) readoutRef.current.textContent = 'PULSO ARMÓNICO';
                  }
                }}
                onMouseUp={() => {
                  pointerRef.current.down = false;
                }}
                onMouseLeave={() => {
                  pointerRef.current = { x: 0.5, y: 0.5, active: false, down: false };
                }}
              >
                <canvas ref={canvasRef} className="w-full h-full block" />
              </div>

              {tab === 'signal' && (
                <div className="lg:col-span-5 p-6 sm:p-8 border-t lg:border-t-0 lg:border-l border-white/[0.08] flex flex-col justify-center gap-3">
                  {SIGNAL_STAGES.map((st) => (
                    <div
                      key={st.n}
                      className="flex items-center justify-between gap-3 py-2.5 border-b border-white/[0.07] last:border-b-0"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-[12px] text-auraCyan">{st.n}</span>
                        <span className="font-aesthetic text-[15px] text-white truncate">{st.title}</span>
                      </div>
                      <span className="font-mono text-[11.5px] text-white/60 tabular-nums shrink-0">{st.meta}</span>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
          </AnimatePresence>
        </div>
        </Scene3D>
      </div>
    </section>
  );
};

export default UnifiedStudioStage;
