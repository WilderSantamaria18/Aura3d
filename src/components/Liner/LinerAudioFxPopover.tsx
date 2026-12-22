import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus, Sparkles } from 'lucide-react';
import { AudioEngine } from '../../services/audioEngine';
import { usePlayerStore } from '../../stores/playerStore';

interface LinerAudioFxPopoverProps {
  isOpen: boolean;
  anchorRect: DOMRect | null;
  onClose: () => void;
}

const FX_STORAGE_KEY = 'aura3d_liner_audio_fx_v1';

interface AudioFxState {
  rate: number;
  pitchSt: number;
  linkSpeedPitch: boolean;
  keepAcrossTracks: boolean;
  reverbOn: boolean;
}

function loadFxState(): AudioFxState {
  try {
    const raw = localStorage.getItem(FX_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<AudioFxState>;
      return {
        rate: typeof p.rate === 'number' && p.rate >= 0.5 && p.rate <= 2 ? p.rate : 1.0,
        pitchSt: typeof p.pitchSt === 'number' && p.pitchSt >= -6 && p.pitchSt <= 6 ? p.pitchSt : 0,
        linkSpeedPitch: Boolean(p.linkSpeedPitch),
        keepAcrossTracks: p.keepAcrossTracks !== false,
        reverbOn: Boolean(p.reverbOn),
      };
    }
  } catch {
    /* ignorar */
  }
  const cur = AudioEngine.getInstance().getPlaybackSpeed();
  return {
    rate: cur.rate || 1.0,
    pitchSt: 0,
    linkSpeedPitch: !cur.preservePitch,
    keepAcrossTracks: true,
    reverbOn: false,
  };
}

const FxToggle: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full border-0 p-0 cursor-pointer transition-colors duration-200 ${
      checked ? '' : 'bg-white/[0.14] hover:bg-white/[0.20]'
    }`}
    style={checked ? { backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)' } : undefined}
  >
    <span
      className={`block h-[18px] w-[18px] rounded-full transition-transform duration-200 ${
        checked ? 'translate-x-[18px]' : 'translate-x-[2px] bg-white/60'
      }`}
      style={checked ? { backgroundColor: 'var(--liner-btn-primary-text, #10140d)' } : undefined}
    />
  </button>
);

/** Regla graduada táctil 1:1 de la Captura 6 (`| | | | | |`) */
const GraduatedRuler: React.FC<{
  min: number;
  max: number;
  value: number;
  onChange: (next: number) => void;
  step: number;
}> = ({ min, max, value, onChange, step }) => {
  const barRef = useRef<HTMLDivElement>(null);
  const ratio = Math.max(0, Math.min(1, (value - min) / Math.max(0.001, max - min)));
  const ticks = 29;
  const activeIdx = Math.round(ratio * (ticks - 1));

  const updateFromClientX = (clientX: number) => {
    const el = barRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const r = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const raw = min + r * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(Math.max(min, Math.min(max, Number(snapped.toFixed(2)))));
  };

  return (
    <div
      ref={barRef}
      onPointerDown={(e) => {
        updateFromClientX(e.clientX);
        const onMove = (ev: PointerEvent) => updateFromClientX(ev.clientX);
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      }}
      className="relative py-2 cursor-ew-resize select-none"
    >
      {/* Triángulo indicador superior */}
      <div
        className="w-0 h-0 border-l-[5px] border-r-[5px] border-t-[6px] border-l-transparent border-r-transparent border-t-white/60 mx-auto mb-1.5"
        style={{
          transform: `translateX(${(ratio - 0.5) * 230}px)`,
          transition: 'transform 60ms linear',
        }}
      />
      <div className="flex items-center justify-between h-[24px] px-1">
        {Array.from({ length: ticks }).map((_, idx) => {
          const isCenter = idx === Math.floor(ticks / 2);
          const isCurrent = idx === activeIdx;
          return (
            <span
              key={idx}
              className="rounded-full transition-colors"
              style={{
                width: isCurrent ? '3px' : '2px',
                height: isCurrent ? '22px' : isCenter ? '18px' : '13px',
                backgroundColor: isCurrent
                  ? 'var(--liner-accent-brand-text, #ffffff)'
                  : isCenter
                    ? 'var(--liner-text-secondary, rgba(255,255,255,0.45))'
                    : 'var(--liner-border, rgba(255,255,255,0.16))',
              }}
            />
          );
        })}
      </div>
    </div>
  );
};

/**
 * LinerAudioFxPopover — Port 1:1 de la Captura 6:
 * Reglas graduadas de Velocidad (`x1.00`) y Tono (`0.0 st`),
 * Vincular velocidad y tono (vinilo/cinta), Mantener entre canciones y Reverberación ✨.
 */
export const LinerAudioFxPopover: React.FC<LinerAudioFxPopoverProps> = ({
  isOpen,
  anchorRect,
  onClose,
}) => {
  const [fx, setFx] = useState<AudioFxState>(() => loadFxState());
  const currentTrackId = usePlayerStore((s) => s.currentTrack?.id);
  const popRef = useRef<HTMLDivElement>(null);

  const applyToEngine = (next: AudioFxState) => {
    const engine = AudioEngine.getInstance();
    // Cuando Tono != 0, traducimos semitonos al factor multiplicador real (2^(st/12))
    const effectiveRate =
      next.pitchSt !== 0
        ? Number((next.rate * Math.pow(2, next.pitchSt / 12)).toFixed(3))
        : next.rate;
    const clampedRate = Math.max(0.5, Math.min(2.0, effectiveRate));
    // preservePitch = false cuando el usuario vincula velocidad y tono (estilo vinilo) o altera semitonos
    const preservePitch = !next.linkSpeedPitch && next.pitchSt === 0;
    engine.setPlaybackSpeed(clampedRate, preservePitch);
    // Sincronizar inmediatamente con YouTube IFrame (GlobalYouTubePlayer escucha `aura:playback-speed`)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('aura:playback-speed', {
          detail: { rate: clampedRate, pitchSt: next.pitchSt, linkSpeedPitch: next.linkSpeedPitch },
        })
      );
    }
    // Inicializar AudioEngine si aún no está listo para que la Reverberación Web Audio funcione al instante
    if (next.reverbOn) {
      void engine.init().then(() => {
        engine.setReverbPreset('concert');
      }).catch(() => {
        engine.setReverbPreset('concert');
      });
    } else {
      engine.setReverbPreset('off');
    }
    try {
      localStorage.setItem(FX_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* noop */
    }
  };

  const updateFx = (patch: Partial<AudioFxState>) => {
    setFx((prev) => {
      const next = { ...prev, ...patch };
      applyToEngine(next);
      return next;
    });
  };

  // Al cambiar de pista: mantener ajustes o restablecer según `keepAcrossTracks`
  useEffect(() => {
    if (!currentTrackId) return;
    if (fx.keepAcrossTracks) {
      applyToEngine(fx);
    } else if (fx.rate !== 1 || fx.pitchSt !== 0 || fx.reverbOn) {
      const reset: AudioFxState = { ...fx, rate: 1.0, pitchSt: 0, reverbOn: false };
      setFx(reset);
      applyToEngine(reset);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrackId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const left = anchorRect
    ? Math.min(Math.max(12, anchorRect.left - 130), vw - 324)
    : Math.max(12, vw - 332);
  const bottom = anchorRect ? Math.max(82, window.innerHeight - anchorRect.top + 12) : 82;

  return createPortal(
    <div
      ref={popRef}
      role="dialog"
      aria-label="Efectos de audio (Velocidad, Tono y Reverberación)"
      style={{ left, bottom }}
      className="liner-modal-enter liner-chrome-surface fixed z-[155] w-[312px] rounded-[16px] bg-[#161618]/96 backdrop-blur-2xl border border-white/[0.09] p-4 shadow-[0_24px_64px_-12px_rgba(0,0,0,0.9)] text-white select-none pointer-events-auto space-y-4"
    >
      {/* 1. Velocidad */}
      <div className="space-y-1.5">
        <div className="text-[13px] font-[500] text-white/85">Velocidad</div>
        <GraduatedRuler
          min={0.5}
          max={1.5}
          step={0.05}
          value={fx.rate}
          onChange={(rate) => updateFx({ rate })}
        />
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => updateFx({ rate: Math.max(0.5, Number((fx.rate - 0.05).toFixed(2))) })}
            aria-label="Reducir velocidad"
            className="h-[30px] w-[42px] rounded-[8px] bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => updateFx({ rate: 1.0 })}
            title="Restablecer a x1.00"
            className="h-[30px] px-4 rounded-[8px] bg-white/[0.08] hover:bg-white/[0.15] font-mono text-[12.5px] font-[600] text-white cursor-pointer"
          >
            x{fx.rate.toFixed(2)}
          </button>
          <button
            type="button"
            onClick={() => updateFx({ rate: Math.min(2.0, Number((fx.rate + 0.05).toFixed(2))) })}
            aria-label="Aumentar velocidad"
            className="h-[30px] w-[42px] rounded-[8px] bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 2. Tono (Semitonos) */}
      <div className="space-y-1.5">
        <div className="text-[13px] font-[500] text-white/85">Tono</div>
        <GraduatedRuler
          min={-6}
          max={6}
          step={0.5}
          value={fx.pitchSt}
          onChange={(pitchSt) => updateFx({ pitchSt })}
        />
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => updateFx({ pitchSt: Math.max(-6, Number((fx.pitchSt - 0.5).toFixed(1))) })}
            aria-label="Bajar tono"
            className="h-[30px] w-[42px] rounded-[8px] bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => updateFx({ pitchSt: 0 })}
            title="Restablecer a 0.0 st"
            className="h-[30px] px-4 rounded-[8px] bg-white/[0.08] hover:bg-white/[0.15] font-mono text-[12.5px] font-[600] text-white cursor-pointer"
          >
            {fx.pitchSt.toFixed(1)} st
          </button>
          <button
            type="button"
            onClick={() => updateFx({ pitchSt: Math.min(6, Number((fx.pitchSt + 0.5).toFixed(1))) })}
            aria-label="Subir tono"
            className="h-[30px] w-[42px] rounded-[8px] bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 3. Toggles estilo Captura 6 */}
      <div className="pt-2 border-t border-white/[0.07] space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[12.5px] font-[500] text-white">Vincular velocidad y tono</div>
            <div className="text-[11px] text-white/45 leading-snug">
              Estilo vinilo/cinta: la velocidad altera el tono
            </div>
          </div>
          <FxToggle
            checked={fx.linkSpeedPitch}
            onChange={(linkSpeedPitch) => updateFx({ linkSpeedPitch })}
            ariaLabel="Vincular velocidad y tono"
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[12.5px] font-[500] text-white">Mantener entre canciones</div>
            <div className="text-[11px] text-white/45 leading-snug">
              Mantiene los ajustes activos para las siguientes canciones
            </div>
          </div>
          <FxToggle
            checked={fx.keepAcrossTracks}
            onChange={(keepAcrossTracks) => updateFx({ keepAcrossTracks })}
            ariaLabel="Mantener entre canciones"
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[12.5px] font-[500] text-white inline-flex items-center gap-1">
              <span>Reverberación</span>
              <Sparkles
                className="w-3.5 h-3.5"
                style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
              />
            </div>
            <div className="text-[11px] text-white/45 leading-snug">
              Espacio atmosférico y profundidad ambiental
            </div>
          </div>
          <FxToggle
            checked={fx.reverbOn}
            onChange={(reverbOn) => updateFx({ reverbOn })}
            ariaLabel="Reverberación"
          />
        </div>
      </div>
    </div>,
    document.body
  );
};

export default LinerAudioFxPopover;
