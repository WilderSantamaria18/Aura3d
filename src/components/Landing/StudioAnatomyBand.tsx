import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { motionForced, setForceMotion, systemReducedMotion } from './pro/ProParts';
import type { LandingDisc } from './landingData';

interface StudioAnatomyBandProps {
  focusedDisc: LandingDisc;
  onEnterStudio: () => void;
}

const EQ_FREQS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

const EQ_CURVES: Record<'flat' | 'club' | 'warm', number[]> = {
  flat: [50, 50, 50, 50, 50, 50, 50, 50, 50, 50],
  club: [86, 78, 66, 52, 42, 58, 72, 80, 84, 88],
  warm: [68, 74, 64, 54, 48, 44, 38, 32, 26, 20],
};

/**
 * Acto 4 (Anatomía Interactiva del Estudio) + Acto 5 (Cierre Monolito Minimalista)
 */
export const StudioAnatomyBand: React.FC<StudioAnatomyBandProps> = ({ focusedDisc, onEnterStudio }) => {
  const [preset, setPreset] = useState<'flat' | 'club' | 'warm'>('club');
  const [bands, setBands] = useState<number[]>(EQ_CURVES.club);

  const selectCurve = (id: 'flat' | 'club' | 'warm') => {
    setPreset(id);
    setBands(EQ_CURVES[id]);
  };

  const handleBarAdjust = (idx: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 && e.type === 'pointermove') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(10, Math.min(96, Math.round((1 - (e.clientY - rect.top) / rect.height) * 100)));
    setBands((prev) => prev.map((v, i) => (i === idx ? pct : v)));
  };

  return (
    <>
      {/* ── Acto 4: Anatomía del Estudio (Asimétrico, interactivo, sin tarjetas genéricas) ── */}
      <section id="estudio" className="relative w-full py-24 px-6 md:px-12 border-t border-white/[0.08]">
        <div className="w-full max-w-[1240px] mx-auto flex flex-col gap-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Izquierda (7 cols): Ecualizador interactivo de 10 bandas */}
            <div className="lg:col-span-7 lp-instrument-frame">
              <div className="lp-instrument-header">
                <span>PARAMETRIC EQ · 10 BANDS</span>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'flat', label: 'Flat' },
                      { id: 'club', label: 'Club' },
                      { id: 'warm', label: 'Warm' },
                    ] as const
                  ).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => selectCurve(c.id)}
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono cursor-pointer transition-colors ${
                        preset === c.id ? 'bg-white text-[#05080f] font-bold' : 'text-white/60 hover:text-white'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-6 sm:p-8">
                <div className="flex items-baseline justify-between mb-6">
                  <h3 className="font-aesthetic text-[24px] sm:text-[28px] text-white">Esculpe cada frecuencia</h3>
                  <span className="font-editorial-serif italic text-[17px] text-white/65">Arrastra las barras</span>
                </div>

                <div className="grid grid-cols-10 gap-2 sm:gap-3 h-[170px] items-end select-none">
                  {bands.map((val, idx) => {
                    const db = (((val - 50) / 50) * 12).toFixed(0);
                    return (
                      <div
                        key={EQ_FREQS[idx]}
                        onPointerDown={(e) => handleBarAdjust(idx, e)}
                        onPointerMove={(e) => handleBarAdjust(idx, e)}
                        className="h-full flex flex-col items-center justify-end gap-2 cursor-ns-resize group"
                      >
                        <div className="relative w-full flex-1 rounded-full bg-white/[0.06] overflow-hidden flex items-end p-0.5">
                          <div
                            className="w-full rounded-full transition-[height] duration-150"
                            style={{
                              height: `${val}%`,
                              background: `linear-gradient(to top, rgba(255,255,255,0.28), ${focusedDisc.accent})`,
                            }}
                          />
                        </div>
                        <span className="font-mono text-[10px] text-white/55 tabular-nums group-hover:text-white">
                          {EQ_FREQS[idx]}
                        </span>
                        <span className="sr-only">{db} dB</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Derecha (5 cols): Fuentes, privacidad real y arquitectura local */}
            <div className="lg:col-span-5 flex flex-col gap-6 pt-2">
              <h2 className="lp-h2 text-4xl sm:text-[46px] text-white">
                Un estudio completo,{' '}
                <span className="lp-accent-emphasis">sin instalar nada.</span>
              </h2>
              <p className="lp-lead text-[15px]">
                Todo corre de forma 100% local en tu navegador sobre Web Audio API y WebGL 2.0. Sin cuentas obligatorias, sin subir tus archivos y con pausa automática en reposo.
              </p>

              <div className="pt-4 border-t border-white/[0.10] flex flex-col gap-3">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-white/50">
                  Fuentes compatibles
                </span>
                <div className="flex flex-wrap gap-2">
                  {['FLAC / WAV / MP3', 'Spotify', 'YouTube', 'Micrófono', 'Audio del sistema', 'Radio 24/7'].map((src) => (
                    <span
                      key={src}
                      className="px-3 py-1.5 rounded-full ios-glass-tile text-[12.5px] font-medium text-white/85"
                    >
                      {src}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Ficha técnica compacta en 1 fila de 4 métricas reales */}
          <dl
            id="especificaciones"
            className="grid grid-cols-2 md:grid-cols-4 gap-6 pt-10 border-t border-white/[0.10]"
          >
            {[
              { k: 'Frecuencia', v: '48 kHz', d: 'Nativo 32-bit float' },
              { k: 'Ventana DSP', v: '128', d: 'Muestras síncronas' },
              { k: 'Latencia', v: '7.8 ms', d: 'Audio a fotograma' },
              { k: 'Fluidez', v: '60 / 120', d: 'FPS · Pause-on-Idle' },
            ].map((spec) => (
              <div key={spec.k} className="flex flex-col">
                <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-white/50">{spec.k}</dt>
                <dd className="font-aesthetic text-[34px] sm:text-[42px] leading-tight text-white tabular-nums mt-1">
                  {spec.v}
                </dd>
                <span className="text-[13px] text-white/60 mt-1">{spec.d}</span>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ── Acto 5: Cierre Monolito Minimalista ── */}
      <section
        id="descargar"
        className="relative w-full min-h-[68svh] flex flex-col justify-between px-6 md:px-12 pt-24 pb-10 border-t border-white/[0.08]"
      >
        <div className="flex-1 flex flex-col items-center justify-center text-center max-w-[760px] mx-auto">
          <h2
            style={{ fontSize: 'clamp(46px, 8vw, 96px)' }}
            className="lp-h1 text-white"
          >
            Enciende{' '}
            <span className="lp-accent-emphasis">tu estudio.</span>
          </h2>
          <p className="lp-lead text-[16px] sm:text-[18px] mt-5 max-w-[44ch]">
            Abre Aura3D ahora y convierte cualquier pista en una experiencia visual líquida.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 mt-9">
            <button
              type="button"
              onClick={onEnterStudio}
              className="lp-btn lp-btn--primary lp-btn--lg"
            >
              <span>Entrar a Aura3D</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <p className="font-mono text-[12px] text-white/50 mt-6">
            Pulsa <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white/80">Enter</kbd> para iniciar directo · Procesamiento 100% local
          </p>
        </div>

        <footer className="w-full max-w-[1240px] mx-auto pt-8 mt-12 border-t border-white/[0.08] flex flex-col sm:flex-row items-center justify-between gap-3 text-[12px] text-white/55">
          <span className="font-aesthetic text-[14px] text-white/85">Aura3D © 2026</span>
          <span>Hecho para quien escucha</span>
          {systemReducedMotion() ? (
            <button
              type="button"
              className="lp-motion-toggle"
              onClick={() => {
                setForceMotion(!motionForced());
                window.location.reload();
              }}
            >
              {motionForced() ? 'Reducir animaciones' : 'Activar animaciones'}
            </button>
          ) : (
            <span className="font-mono text-[11px] uppercase tracking-[0.1em]">WebGL 2.0 · Web Audio</span>
          )}
        </footer>
      </section>
    </>
  );
};

export default StudioAnatomyBand;
