import React, { useEffect, useState } from 'react';
import { Monitor } from 'lucide-react';
import { StudioModal } from './studio/StudioModal';
import { StudioButton } from './studio/StudioButton';
import { detectLowPowerGpu } from '../../utils/gpuDetector';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';

interface SystemRequirementsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const QUALITY_TIERS = [
  {
    name: 'Eco',
    target: 'Móviles y GPU integrada',
    specs: 'DPR 0.85 · 900 partículas · 60 FPS priorizando batería',
  },
  {
    name: 'Media',
    target: 'Portátiles modernos (Iris Xe / Vega)',
    specs: 'DPR 1.0 · 1,600 partículas · equilibrio entre nitidez y carga',
  },
  {
    name: 'Alta',
    target: 'GPU dedicada o Apple Silicon',
    specs: 'DPR hasta 1.5 · 2,400 partículas · post-procesado completo',
  },
];

export const SystemRequirementsModal: React.FC<SystemRequirementsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const hardware = React.useMemo(() => detectLowPowerGpu(), []);
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mem = typeof navigator !== 'undefined' ? (navigator as any).deviceMemory || 4 : 4;
  const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1).toFixed(1) : '1.0';
  const cleanGpu =
    hardware.gpuName.replace(/angle\s*\(/i, '').replace(/\)/g, '').slice(0, 32) || 'WebGL2';

  const [widevineStatus, setWidevineStatus] = useState<'checking' | 'supported' | 'unsupported'>('checking');
  const [ytDirectEngine, setYtDirectEngine] = useState<'checking' | 'ready' | 'iframe'>('checking');

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setWidevineStatus('checking');
    setYtDirectEngine('checking');

    // Sonda real Widevine CDM (estilo WidevineProbe.kt de Square)
    if (typeof navigator !== 'undefined' && typeof navigator.requestMediaKeySystemAccess === 'function') {
      void navigator
        .requestMediaKeySystemAccess('com.widevine.alpha', [
          {
            initDataTypes: ['cenc'],
            audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }],
          },
        ])
        .then(() => {
          if (!cancelled) setWidevineStatus('supported');
        })
        .catch(() => {
          if (!cancelled) setWidevineStatus('unsupported');
        });
    } else {
      setWidevineStatus('unsupported');
    }

    // Verificación del motor YouTube Directo (InnerTube Chunked 1080p)
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    void fetch(`${resolveBackendBaseUrl()}/api/youtube/stream?check=1`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled) setYtDirectEngine(d?.hasBackend ? 'ready' : 'iframe');
      })
      .catch(() => {
        if (!cancelled) setYtDirectEngine('iframe');
      })
      .finally(() => clearTimeout(timer));

    return () => {
      cancelled = true;
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [isOpen]);

  return (
    <StudioModal
      isOpen={isOpen}
      onClose={onClose}
      title="Perfil de Hardware"
      subtitle="Capacidad detectada localmente para renderizado WebGL"
      icon={<Monitor className="w-4 h-4" />}
      maxWidth="lg"
    >
      <div className="space-y-5 text-white select-none">
        {/* Resumen del equipo detectado (tabla hairline sin tarjetas anidadas) */}
        <div>
          <div className="flex items-center justify-between gap-2 pb-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
              Equipo actual
            </span>
            <span className="text-[11px] font-medium text-white/75">
              {hardware.isIntegrated ? 'GPU integrada' : 'GPU acelerada'}
            </span>
          </div>
          <dl className="divide-y divide-white/[0.08] border-y border-white/[0.08] text-xs">
            <div className="py-2 flex items-center justify-between gap-4">
              <dt className="text-white/55">Adaptador gráfico</dt>
              <dd className="font-mono text-white/95 truncate max-w-[260px]" title={hardware.gpuName}>
                {cleanGpu}
              </dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-4">
              <dt className="text-white/55">Procesador y memoria</dt>
              <dd className="font-mono text-white/95 tabular-nums">
                {cores} hilos · ~{mem} GB RAM
              </dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-4">
              <dt className="text-white/55">Densidad de pantalla</dt>
              <dd className="font-mono text-white/95 tabular-nums">{dpr}× DPR</dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-4">
              <dt className="text-white/55">Widevine DRM (Spotify SDK)</dt>
              <dd
                className={`font-mono text-xs ${
                  widevineStatus === 'supported'
                    ? 'text-emerald-300'
                    : widevineStatus === 'unsupported'
                      ? 'text-amber-300/90'
                      : 'text-white/55'
                }`}
              >
                {widevineStatus === 'checking'
                  ? 'Verificando…'
                  : widevineStatus === 'supported'
                    ? 'Compatible (Spotify Connect nativo)'
                    : 'Sin CDM (usa motor YouTube HD)'}
              </dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-4">
              <dt className="text-white/55">Motor YouTube Directo</dt>
              <dd
                className={`font-mono text-xs ${
                  ytDirectEngine === 'ready' ? 'text-emerald-300' : 'text-white/70'
                }`}
              >
                {ytDirectEngine === 'checking'
                  ? 'Verificando…'
                  : ytDirectEngine === 'ready'
                    ? 'Activo (InnerTube Chunked 1080p)'
                    : 'Modo Web IFrame'}
              </dd>
            </div>
          </dl>
        </div>

        {/* Niveles gráficos comparados */}
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50 pb-2">
            Niveles de calidad disponibles
          </div>
          <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
            {QUALITY_TIERS.map((tier) => (
              <div key={tier.name} className="py-2.5 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1">
                <div className="flex items-baseline gap-2">
                  <span className="font-aesthetic text-[13.5px] font-bold text-white">{tier.name}</span>
                  <span className="text-[11.5px] text-white/55">{tier.target}</span>
                </div>
                <span className="font-mono text-[11px] text-white/70 tabular-nums">{tier.specs}</span>
              </div>
            ))}
          </div>
          <p className="text-[11.5px] text-white/50 mt-2.5 leading-relaxed">
            Puedes cambiar de nivel en cualquier momento desde <strong className="text-white/80 font-semibold">Estilo → Calidad</strong>.
          </p>
        </div>

        <div className="pt-2 border-t border-white/[0.08] flex justify-end">
          <StudioButton variant="primary" size="sm" onClick={onClose}>
            Entendido
          </StudioButton>
        </div>
      </div>
    </StudioModal>
  );
};

export default SystemRequirementsModal;
