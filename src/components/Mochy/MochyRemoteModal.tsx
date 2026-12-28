import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, Smartphone, Wifi, X } from 'lucide-react';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';

interface RemoteInfo {
  enabled: boolean;
  lanIp: string;
  port: number;
  url: string;
  pin: string;
  connectedClients: number;
}

/**
 * MochyRemoteModal — Réplica 1:1 del Control Remoto LAN de `Mochy-Desktop/native/src/remote.rs`:
 *  - Muestra dirección IP local + PIN de 6 dígitos, interruptor de activación, botón copiar enlace
 *    y regeneración instantánea del PIN.
 */
export const MochyRemoteModal: React.FC<{ onClose: () => void }> = React.memo(({ onClose }) => {
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadInfo = useCallback(async () => {
    setLoading(true);
    try {
      const base = resolveBackendBaseUrl();
      const r = await fetch(`${base}/api/remote/info`);
      if (r.ok) {
        setInfo((await r.json()) as RemoteInfo);
      }
    } catch {
      /* ignorar */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInfo();
  }, [loadInfo]);

  const handleToggle = async () => {
    if (!info || busy) return;
    setBusy(true);
    try {
      const base = resolveBackendBaseUrl();
      const r = await fetch(`${base}/api/remote/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !info.enabled }),
      });
      if (r.ok) {
        setInfo((await r.json()) as RemoteInfo);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRegeneratePin = async () => {
    if (!info || busy) return;
    setBusy(true);
    try {
      const base = resolveBackendBaseUrl();
      const r = await fetch(`${base}/api/remote/pin`, { method: 'POST' });
      if (r.ok) {
        const data = (await r.json()) as { pin: string; connectedClients: number };
        setInfo((prev) => (prev ? { ...prev, pin: data.pin, connectedClients: data.connectedClients } : prev));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopyUrl = () => {
    if (!info?.url || typeof navigator === 'undefined' || !navigator.clipboard) return;
    const fullUrl = `${info.url}?pin=${info.pin}`;
    void navigator.clipboard.writeText(fullUrl).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Control remoto LAN"
      onClick={onClose}
      className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-fp-sheet w-full max-w-[420px] rounded-[18px] p-[20px] text-white shadow-[0_24px_64px_rgba(0,0,0,0.68)] space-y-[16px]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-[8px]">
            <Smartphone className="w-[17px] h-[17px] text-white/80" />
            <h2 className="text-[15.5px] font-bold tracking-[-0.02em]">Control remoto LAN</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="w-[28px] h-[28px] rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/[0.1] cursor-pointer"
          >
            <X className="w-[15px] h-[15px]" />
          </button>
        </div>

        <p className="text-[12.5px] text-white/60 leading-relaxed">
          Controla la reproducción desde tu teléfono u otro dispositivo conectado a la misma red Wi-Fi.
        </p>

        {loading || !info ? (
          <div className="py-8 text-center text-[12.5px] text-white/50">Detectando red local...</div>
        ) : (
          <div className="space-y-[14px]">
            {/* Interruptor */}
            <div className="lg-surface rounded-[12px] p-[12px] flex items-center justify-between gap-3">
              <div className="flex items-center gap-[10px]">
                <Wifi className={`w-[16px] h-[16px] ${info.enabled ? 'text-emerald-400' : 'text-white/40'}`} />
                <div>
                  <p className="text-[13px] font-semibold text-white">
                    {info.enabled ? 'Servidor remoto activo' : 'Servidor remoto desactivado'}
                  </p>
                  <p className="text-[11px] text-white/50">
                    {info.connectedClients} {info.connectedClients === 1 ? 'dispositivo conectado' : 'dispositivos conectados'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleToggle()}
                className={`h-[30px] px-[12px] rounded-full text-[12px] font-bold transition-colors cursor-pointer ${
                  info.enabled
                    ? 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                    : 'bg-[#e4e4e7] text-[#09090b] hover:bg-white'
                }`}
              >
                {info.enabled ? 'Desactivar' : 'Activar'}
              </button>
            </div>

            {/* Dirección y PIN */}
            <div className="lg-surface rounded-[12px] p-[14px] space-y-[12px]">
              <div>
                <p className="text-[11px] uppercase tracking-[0.06em] text-white/45 mb-[4px]">
                  Dirección en tu red Wi-Fi
                </p>
                <div className="flex items-center justify-between gap-2">
                  <code className="text-[13px] font-mono text-white/95 truncate">{info.url}</code>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="h-[28px] px-[10px] rounded-[7px] bg-white/[0.08] hover:bg-white/[0.15] text-[11.5px] font-semibold inline-flex items-center gap-[5px] cursor-pointer shrink-0"
                  >
                    {copied ? <Check className="w-[12.5px] h-[12.5px] text-emerald-300" /> : <Copy className="w-[12.5px] h-[12.5px]" />}
                    <span>{copied ? 'Copiado' : 'Copiar'}</span>
                  </button>
                </div>
              </div>

              <div className="h-px bg-white/[0.08]" />

              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.06em] text-white/45">
                    PIN de emparejamiento
                  </p>
                  <p className="text-[24px] font-mono font-bold tracking-[0.22em] text-white mt-[2px]">
                    {info.pin}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRegeneratePin()}
                  title="Generar nuevo PIN"
                  className="h-[34px] px-[11px] rounded-[9px] bg-white/[0.08] hover:bg-white/[0.15] text-[12px] font-medium inline-flex items-center gap-[6px] cursor-pointer"
                >
                  <RefreshCw className="w-[13px] h-[13px]" />
                  <span>Nuevo PIN</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

MochyRemoteModal.displayName = 'MochyRemoteModal';
export default MochyRemoteModal;
