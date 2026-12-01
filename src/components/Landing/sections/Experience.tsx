import React, { useRef, useEffect, useState } from 'react';
import {
  Activity,
  Hand,
  Zap,
  ArrowRight,
} from 'lucide-react';

export interface ExperienceProps {
  onStartExperience?: () => void;
}

// Web Audio sound synthesizer for interactive sound pads
class PadSynthesizer {
  private ctx: AudioContext | null = null;

  private getContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public playKick() {
    const ctx = this.getContext();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(32, t + 0.32);

    gain.gain.setValueAtTime(0.8, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.36);
  }

  private snareBuf: AudioBuffer | null = null;
  private hihatBuf: AudioBuffer | null = null;

  private getSnareBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.snareBuf || this.snareBuf.sampleRate !== ctx.sampleRate) {
      const bufLen = Math.floor(ctx.sampleRate * 0.18);
      const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;
      this.snareBuf = buf;
    }
    return this.snareBuf;
  }

  private getHihatBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.hihatBuf || this.hihatBuf.sampleRate !== ctx.sampleRate) {
      const bufLen = Math.floor(ctx.sampleRate * 0.06);
      const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;
      this.hihatBuf = buf;
    }
    return this.hihatBuf;
  }

  public playSnare() {
    const ctx = this.getContext();
    const t = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.getSnareBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(1200, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.5, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    noise.start(t);
    noise.stop(t + 0.19);
  }

  public playHiHat() {
    const ctx = this.getContext();
    const t = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.getHihatBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(7500, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.35, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    noise.start(t);
    noise.stop(t + 0.07);
  }

  public playSynthLead(freq = 440) {
    const ctx = this.getContext();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, t);
    filter.frequency.exponentialRampToValueAtTime(600, t + 0.4);

    gain.gain.setValueAtTime(0.35, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(t);
    osc.stop(t + 0.46);
  }

  public playSub808() {
    const ctx = this.getContext();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(80, t);
    osc.frequency.exponentialRampToValueAtTime(36, t + 0.5);

    gain.gain.setValueAtTime(0.7, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(t);
    osc.stop(t + 0.56);
  }

  public playChime() {
    const ctx = this.getContext();
    const t = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + idx * 0.04);
      gain.gain.setValueAtTime(0.18, t + idx * 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.04 + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t + idx * 0.04);
      osc.stop(t + idx * 0.04 + 0.65);
    });
  }
}

const padSynth = new PadSynthesizer();

export const Experience: React.FC<ExperienceProps> = ({ onStartExperience }) => {
  // Card 1: Liquid Visualizer Canvas
  const visCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visMode, setVisMode] = useState<'ring' | 'sphere' | 'flow'>('ring');
  const mouseVisRef = useRef<{ x: number; y: number; active: boolean }>({ x: 0.5, y: 0.5, active: false });
  const deflectionBadgeRef = useRef<HTMLDivElement>(null);

  // Card 2: Interactive Pads
  const [activePad, setActivePad] = useState<string | null>(null);
  const [padPulseCount, setPadPulseCount] = useState(0);

  // Card 3: 3D Hand Tracking Canvas
  const handCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const handStateRef = useRef({
    x: 0,
    y: 0,
    isPinching: false,
    pinchDist: 100,
  });
  const pinchBadgeRef = useRef<HTMLDivElement>(null);
  const coordsBadgeRef = useRef<HTMLDivElement>(null);

  // -------------------------------------------------------------
  // 1. Interactive Liquid Audio Visualizer Simulation
  // -------------------------------------------------------------
  useEffect(() => {
    const canvas = visCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let t = 0;

    const render = () => {
      t += 0.02;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h / 2;
      const mv = mouseVisRef.current;
      const mx = mv.active ? mv.x * w : cx;
      const my = mv.active ? mv.y * h : cy;

      const baseR = Math.min(w, h) * 0.32;
      const points = 72;

      // Glow behind
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, baseR * 1.6);
      grad.addColorStop(0, 'rgba(0, 229, 255, 0.15)');
      grad.addColorStop(0.5, 'rgba(160, 120, 255, 0.08)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 1.6, 0, Math.PI * 2);
      ctx.fill();

      if (visMode === 'ring') {
        // Outer concentric ripple rings
        for (let layer = 0; layer < 3; layer++) {
          const lr = baseR * (0.65 + layer * 0.35);
          ctx.beginPath();
          for (let i = 0; i <= points; i++) {
            const angle = (i / points) * Math.PI * 2;
            const noise = Math.sin(angle * (5 + layer) + t * (2 + layer)) * (8 + layer * 4);
            
            // Mouse deflection
            const px = cx + Math.cos(angle) * (lr + noise);
            const py = cy + Math.sin(angle) * (lr + noise) * 0.65;
            const distToM = Math.hypot(px - mx, py - my);
            const push = Math.max(0, 40 - distToM * 0.4);
            const finalX = px + (px - mx) * (push / 50);
            const finalY = py + (py - my) * (push / 50);

            if (i === 0) ctx.moveTo(finalX, finalY);
            else ctx.lineTo(finalX, finalY);
          }
          ctx.closePath();
          ctx.strokeStyle = layer === 0 ? 'rgba(0, 229, 255, 0.75)' : layer === 1 ? 'rgba(160, 120, 255, 0.5)' : 'rgba(255, 45, 146, 0.3)';
          ctx.lineWidth = 1.6 - layer * 0.3;
          ctx.stroke();
        }
      } else if (visMode === 'sphere') {
        // 3D Spherical Particle Cloud
        const spherePoints = 54;
        for (let i = 0; i < spherePoints; i++) {
          const theta = (i / spherePoints) * Math.PI * 2 + t * 0.4;
          const phi = Math.sin(i * 1.5 + t * 0.7) * (Math.PI * 0.45);
          const r = baseR * (0.85 + Math.sin(t * 2 + i) * 0.1);
          
          const sx = cx + Math.cos(theta) * Math.cos(phi) * r;
          const sy = cy + Math.sin(phi) * r;
          
          const distToM = Math.hypot(sx - mx, sy - my);
          const push = Math.max(0, 36 - distToM * 0.35);
          const finalX = sx + (sx - mx) * (push / 40);
          const finalY = sy + (sy - my) * (push / 40);

          ctx.beginPath();
          ctx.arc(finalX, finalY, 2.4, 0, Math.PI * 2);
          ctx.fillStyle = i % 2 === 0 ? 'rgba(0, 229, 255, 0.85)' : 'rgba(160, 120, 255, 0.85)';
          ctx.fill();
        }
      } else {
        // Flowing Quantum Streams
        for (let line = 0; line < 5; line++) {
          ctx.beginPath();
          const lineY = cy - 40 + line * 20;
          for (let x = 0; x <= w; x += 6) {
            const normX = x / w;
            const wave = Math.sin(normX * 8 + t * 3 + line * 0.7) * (14 + line * 3);
            const distToM = Math.hypot(x - mx, lineY - my);
            const push = Math.max(0, 35 - distToM * 0.4);
            const y = lineY + wave + (lineY > my ? push : -push);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = `hsla(${180 + line * 30}, 90%, 65%, ${0.7 - line * 0.1})`;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }

      // Center Core
      ctx.beginPath();
      ctx.arc(cx, cy, 5 + Math.sin(t * 4) * 2, 0, Math.PI * 2);
      ctx.fillStyle = '#00e5ff';
      ctx.shadowColor = '#00e5ff';
      ctx.shadowBlur = 12;
      ctx.fill();
      ctx.shadowBlur = 0;

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [visMode]);

  // -------------------------------------------------------------
  // 3. 3D Hand Skeleton Wireframe & Interactive Pinch Simulator
  // -------------------------------------------------------------
  useEffect(() => {
    const canvas = handCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let t = 0;

    const render = () => {
      t += 0.025;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      ctx.clearRect(0, 0, w, h);

      // Grid backdrop
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      for (let x = 16; x < w; x += 24) {
        for (let y = 16; y < h; y += 24) {
          ctx.fillRect(x, y, 1.2, 1.2);
        }
      }

      const hs = handStateRef.current;
      const cx = w * 0.5 + (hs.x * 24);
      const cy = h * 0.58 + (hs.y * 18);
      const s = w * 0.42;

      const pinchPull = hs.isPinching ? 1.0 : 0.0;
      const breath = Math.sin(t * 1.8) * 0.04;

      // Finger Landmarks (21 points)
      const landmarks: [number, number, number][] = [
        // Wrist
        [0, 0.48, 0],
        // Thumb
        [-0.14, 0.36, -0.05],
        [-0.24, 0.22, -0.08],
        [-0.28, 0.06, -0.1],
        [-0.26 + pinchPull * 0.18, -0.12 + pinchPull * 0.16, -0.08],
        // Index
        [-0.10, 0.04, -0.03],
        [-0.12, -0.16, -0.04],
        [-0.12, -0.32, -0.05],
        [-0.11 - pinchPull * 0.06, -0.44 + pinchPull * 0.24, -0.04],
        // Middle
        [0.02, 0.02, 0],
        [0.02, -0.18, 0],
        [0.02, -0.36, 0],
        [0.02, -0.50 + breath, 0],
        // Ring
        [0.14, 0.06, 0.03],
        [0.15, -0.14, 0.03],
        [0.16, -0.30, 0.03],
        [0.16, -0.42, 0.03],
        // Pinky
        [0.24, 0.14, 0.06],
        [0.26, -0.04, 0.06],
        [0.28, -0.18, 0.06],
        [0.29, -0.30, 0.06],
      ];

      const bones = [
        [0,1],[1,2],[2,3],[3,4],
        [0,5],[5,6],[6,7],[7,8],
        [0,9],[9,10],[10,11],[11,12],
        [0,13],[13,14],[14,15],[15,16],
        [0,17],[17,18],[18,19],[19,20],
        [5,9],[9,13],[13,17]
      ];

      // Bone connections
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = hs.isPinching ? 'rgba(0, 229, 255, 0.85)' : 'rgba(160, 120, 255, 0.45)';

      bones.forEach(([a, b]) => {
        const ptA = landmarks[a];
        const ptB = landmarks[b];
        ctx.beginPath();
        ctx.moveTo(cx + ptA[0] * s, cy + ptA[1] * s);
        ctx.lineTo(cx + ptB[0] * s, cy + ptB[1] * s);
        ctx.stroke();
      });

      // Pinch aura pulse
      if (hs.isPinching) {
        const thumbTip = landmarks[4];
        const indexTip = landmarks[8];
        const pinchX = cx + ((thumbTip[0] + indexTip[0]) / 2) * s;
        const pinchY = cy + ((thumbTip[1] + indexTip[1]) / 2) * s;

        const pulseR = 14 + Math.sin(t * 12) * 6;
        ctx.beginPath();
        ctx.arc(pinchX, pinchY, pulseR, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 229, 255, 0.25)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(pinchX, pinchY, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }

      // Landmarks dots
      landmarks.forEach(([lx, ly], idx) => {
        const px = cx + lx * s;
        const py = cy + ly * s;
        const isTip = [4, 8, 12, 16, 20].includes(idx);

        ctx.beginPath();
        ctx.arc(px, py, isTip ? 3.5 : 2, 0, Math.PI * 2);
        ctx.fillStyle = isTip ? (hs.isPinching ? '#00e5ff' : '#ff2d92') : 'rgba(255, 255, 255, 0.8)';
        ctx.fill();
      });

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, []);

  // Handlers for tactile pads
  const handleTriggerPad = (id: string, sound: () => void) => {
    sound();
    setActivePad(id);
    setPadPulseCount((c) => c + 1);
    setTimeout(() => {
      setActivePad((curr) => (curr === id ? null : curr));
    }, 200);
  };

  return (
    <section className="relative w-full py-24 px-6 md:px-16 overflow-hidden" id="laboratorio-interactivo">
      <div className="relative z-10 max-w-[1200px] mx-auto flex flex-col gap-10">
        {/* Encabezado editorial limpio (sin kicker, sin texto arcoíris) */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-white/[0.10] pb-8">
          <div className="flex flex-col gap-3">
            <h2 className="lp-h2 text-4xl sm:text-5xl text-white">
              Prueba el motor{' '}
              <span className="lp-accent-emphasis">en vivo.</span>
            </h2>
            <p className="lp-lead text-[15px] sm:text-base max-w-[56ch]">
              Desvía la refracción líquida con el cursor, dispara osciladores Web Audio sin latencia y prueba el tracking óptico de 21 nodos directo en esta página.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="inline-flex items-center gap-2 px-3.5 h-10 rounded-full ios-glass-tile text-[12px] font-mono text-white/75 tabular-nums">
              <span className="w-2 h-2 rounded-full bg-emerald-400 status-dot-pulse" aria-hidden="true" />
              <span>Web Audio · 48 kHz</span>
            </div>
            {onStartExperience && (
              <button
                type="button"
                onClick={onStartExperience}
                className="lp-btn lp-btn--primary"
                style={{ minHeight: 42, padding: '0 20px', fontSize: 13 }}
              >
                <span>Abrir estudio</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* 3 Módulos de Consola Hardware (Obsidian Titanium — sin tarjetas neón genéricas) */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* MÓDULO 1: Deflector de Refracción Líquida */}
          <div className="lp-instrument-frame flex flex-col justify-between">
            <div>
              <div className="lp-instrument-header">
                <span className="inline-flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-auraCyan" aria-hidden="true" />
                  REFRACTION · 160 RAYS
                </span>
                <span className="text-white/55 tabular-nums">60 FPS</span>
              </div>

              <div className="p-5 sm:p-6">
                <h3 className="font-aesthetic text-[21px] text-white">Refracción líquida</h3>
                <p className="text-[13px] text-white/65 mt-1 mb-4 leading-relaxed">
                  Mueve el cursor sobre el visor para deformar la geometría acústica en tiempo real.
                </p>

                {/* Segmented selector iOS */}
                <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-black/40 border border-white/[0.08] mb-4">
                  {(['ring', 'sphere', 'flow'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setVisMode(m)}
                      className={`h-8 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                        visMode === m
                          ? 'bg-white text-[#05080f] font-semibold'
                          : 'text-white/65 hover:text-white'
                      }`}
                    >
                      {m === 'ring' ? 'Aro' : m === 'sphere' ? 'Esfera' : 'Flujo'}
                    </button>
                  ))}
                </div>

                {/* Visor Interactivo */}
                <div
                  className="relative aspect-square w-full rounded-[18px] bg-[#04060c] border border-white/[0.08] overflow-hidden flex items-center justify-center cursor-crosshair"
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = (e.clientX - rect.left) / rect.width;
                    const y = (e.clientY - rect.top) / rect.height;
                    mouseVisRef.current = { x, y, active: true };
                    if (deflectionBadgeRef.current) {
                      deflectionBadgeRef.current.textContent = `DEFLEXIÓN ${(x * 100).toFixed(0)}%`;
                    }
                  }}
                  onMouseLeave={() => {
                    mouseVisRef.current = { x: 0.5, y: 0.5, active: false };
                    if (deflectionBadgeRef.current) {
                      deflectionBadgeRef.current.textContent = 'DEFLEXIÓN EN REPOSO';
                    }
                  }}
                >
                  <canvas ref={visCanvasRef} className="w-full h-full block" />
                  <div
                    ref={deflectionBadgeRef}
                    className="absolute bottom-3 left-3 px-2.5 py-1 rounded-full bg-[#050810]/85 border border-white/12 text-[11px] font-mono text-white/80 tabular-nums pointer-events-none"
                  >
                    DEFLEXIÓN EN REPOSO
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* MÓDULO 2: Sintetizador Táctil Hardware (Pads MPC / Teenage Engineering) */}
          <div className="lp-instrument-frame flex flex-col justify-between">
            <div>
              <div className="lp-instrument-header">
                <span className="inline-flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  SYNTH ENGINE · NATIVE
                </span>
                <span className="text-white/55 tabular-nums">HITS {padPulseCount}</span>
              </div>

              <div className="p-5 sm:p-6">
                <h3 className="font-aesthetic text-[21px] text-white">Sintetizador táctil</h3>
                <p className="text-[13px] text-white/65 mt-1 mb-5 leading-relaxed">
                  Dispara osciladores Web Audio puros y síntesis percusiva sin descargas ni muestras externas.
                </p>

                {/* 6 Pads físicos estilo drum machine */}
                <div className="grid grid-cols-3 gap-2.5 aspect-square w-full">
                  {[
                    { id: 'kick', label: '808 Sub', note: 'C1', dot: '#00e5ff', sound: () => padSynth.playKick() },
                    { id: 'snare', label: 'Snare', note: 'NOISE', dot: '#f5f7fc', sound: () => padSynth.playSnare() },
                    { id: 'hihat', label: 'Hi-Hat', note: '7.5kHz', dot: '#ff9f0a', sound: () => padSynth.playHiHat() },
                    { id: 'lead1', label: 'Lead C4', note: '261 Hz', dot: '#00e5ff', sound: () => padSynth.playSynthLead(261.63) },
                    { id: 'lead2', label: 'Lead G4', note: '392 Hz', dot: '#34c759', sound: () => padSynth.playSynthLead(392.00) },
                    { id: 'chime', label: 'Arpegio', note: 'CHORD', dot: '#ff9f0a', sound: () => padSynth.playChime() },
                  ].map((pad) => {
                    const isActive = activePad === pad.id;
                    return (
                      <button
                        key={pad.id}
                        type="button"
                        onClick={() => handleTriggerPad(pad.id, pad.sound)}
                        className={`relative rounded-[16px] border p-3 flex flex-col justify-between items-start text-left select-none cursor-pointer ios-press ${
                          isActive
                            ? 'bg-white text-[#05080f] border-white shadow-[0_8px_24px_-6px_rgba(255,255,255,0.45)]'
                            : 'bg-white/[0.045] hover:bg-white/[0.085] border-white/[0.10] hover:border-white/[0.22] text-white'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: isActive ? '#05080f' : pad.dot }}
                          aria-hidden="true"
                        />
                        <div>
                          <span className="block text-[12.5px] font-semibold tracking-tight leading-tight">
                            {pad.label}
                          </span>
                          <span
                            className={`block text-[11px] font-mono tabular-nums mt-0.5 ${
                              isActive ? 'text-[#05080f]/70' : 'text-white/50'
                            }`}
                          >
                            {pad.note}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* MÓDULO 3: Rig Óptico Espacial de 21 Nodos */}
          <div className="lp-instrument-frame flex flex-col justify-between">
            <div>
              <div className="lp-instrument-header">
                <span className="inline-flex items-center gap-1.5">
                  <Hand className="w-3.5 h-3.5 text-white/80" aria-hidden="true" />
                  OPTICAL RIG · 21 NODES
                </span>
                <span className="text-white/55 tabular-nums">99.4%</span>
              </div>

              <div className="p-5 sm:p-6">
                <h3 className="font-aesthetic text-[21px] text-white">Control gestual 3D</h3>
                <p className="text-[13px] text-white/65 mt-1 mb-5 leading-relaxed">
                  Mueve el cursor o mantén pulsado sobre el visor para simular el gesto de pellizco (pinch).
                </p>

                {/* Visor Interactivo de Mano */}
                <div
                  className="relative aspect-square w-full rounded-[18px] bg-[#04060c] border border-white/[0.08] overflow-hidden flex items-center justify-center cursor-pointer select-none"
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const normX = (e.clientX - rect.left) / rect.width - 0.5;
                    const normY = (e.clientY - rect.top) / rect.height - 0.5;
                    handStateRef.current.x = normX;
                    handStateRef.current.y = normY;
                    if (coordsBadgeRef.current) {
                      coordsBadgeRef.current.textContent = `X ${normX.toFixed(2)} · Y ${normY.toFixed(2)}`;
                    }
                  }}
                  onMouseDown={() => {
                    handStateRef.current.isPinching = true;
                    padSynth.playChime();
                    if (pinchBadgeRef.current) {
                      pinchBadgeRef.current.textContent = 'PINCH DETECTADO';
                    }
                  }}
                  onMouseUp={() => {
                    handStateRef.current.isPinching = false;
                    if (pinchBadgeRef.current) {
                      pinchBadgeRef.current.textContent = 'TRACKING ACTIVO';
                    }
                  }}
                  onMouseLeave={() => {
                    handStateRef.current.isPinching = false;
                    handStateRef.current.x = 0;
                    handStateRef.current.y = 0;
                    if (pinchBadgeRef.current) {
                      pinchBadgeRef.current.textContent = 'TRACKING ACTIVO';
                    }
                    if (coordsBadgeRef.current) {
                      coordsBadgeRef.current.textContent = 'X 0.00 · Y 0.00';
                    }
                  }}
                >
                  <canvas ref={handCanvasRef} className="w-full h-full block" />
                  <div
                    ref={pinchBadgeRef}
                    className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#050810]/85 border border-white/12 text-[11px] font-mono text-white/85 pointer-events-none"
                  >
                    TRACKING ACTIVO
                  </div>
                  <div
                    ref={coordsBadgeRef}
                    className="absolute bottom-3 right-3 px-2 py-0.5 rounded-full bg-[#050810]/80 text-[11px] font-mono text-white/65 tabular-nums pointer-events-none"
                  >
                    X 0.00 · Y 0.00
                  </div>
                </div>
              </div>
            </div>
          </div>

        </div>
      </div>
    </section>
  );
};

export default Experience;
