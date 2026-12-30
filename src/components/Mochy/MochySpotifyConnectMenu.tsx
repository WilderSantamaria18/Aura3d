import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Laptop,
  Loader2,
  MonitorSpeaker,
  RefreshCw,
  Smartphone,
  Speaker,
  Tv,
} from 'lucide-react';
import type { SpotifyConnectDevice } from '../../hooks/useSpotifyPlayer';

interface MochySpotifyConnectMenuProps {
  connectMode: string;
  activeDeviceId: string | null;
  activeDeviceName: string | null;
  fetchDevices: () => Promise<SpotifyConnectDevice[]>;
  onSelectAuraStudio: () => Promise<boolean>;
  onSelectDevice: (deviceId: string, deviceName?: string) => Promise<boolean>;
  onClose: () => void;
  placement?: 'up' | 'down';
}

function DeviceIcon({ type, isAura }: { type: string; isAura?: boolean }) {
  if (isAura) return <Laptop className="w-[15px] h-[15px] shrink-0" />;
  const t = type.toLowerCase();
  if (t.includes('phone')) return <Smartphone className="w-[15px] h-[15px] shrink-0" />;
  if (t.includes('tv') || t.includes('cast')) return <Tv className="w-[15px] h-[15px] shrink-0" />;
  if (t.includes('speaker')) return <Speaker className="w-[15px] h-[15px] shrink-0" />;
  return <MonitorSpeaker className="w-[15px] h-[15px] shrink-0" />;
}

/**
 * MochySpotifyConnectMenu — Selector de dispositivos Spotify Connect en Liquid Glass:
 *  - Siempre destaca "Aura Studio (Este equipo)" en la parte superior para reproducir directo aquí.
 *  - Permite transferir en 1 clic a cualquier otro dispositivo Connect (celular, altavoz, PC, TV).
 */
export const MochySpotifyConnectMenu: React.FC<MochySpotifyConnectMenuProps> = React.memo(
  ({
    connectMode,
    activeDeviceId,
    activeDeviceName,
    fetchDevices,
    onSelectAuraStudio,
    onSelectDevice,
    onClose,
    placement = 'up',
  }) => {
    const [devices, setDevices] = useState<SpotifyConnectDevice[]>([]);
    const [loading, setLoading] = useState(true);
    const [switchingId, setSwitchingId] = useState<string | null>(null);

    const loadDevices = useCallback(async () => {
      setLoading(true);
      try {
        const list = await fetchDevices();
        setDevices(list);
      } finally {
        setLoading(false);
      }
    }, [fetchDevices]);

    useEffect(() => {
      void loadDevices();
    }, [loadDevices]);

    const isPlayingOnAura =
      connectMode === 'sdk' || Boolean(activeDeviceName && /aura\s*studio/i.test(activeDeviceName));
    const otherDevices = devices.filter((d) => !d.isAuraStudio);

    const handlePickAura = async () => {
      setSwitchingId('aura-studio');
      try {
        await onSelectAuraStudio();
        onClose();
      } finally {
        setSwitchingId(null);
      }
    };

    const handlePickDevice = async (dev: SpotifyConnectDevice) => {
      if (dev.isRestricted) return;
      setSwitchingId(dev.id);
      try {
        await onSelectDevice(dev.id, dev.name);
        onClose();
      } finally {
        setSwitchingId(null);
      }
    };

    return (
      <div
        role="dialog"
        aria-label="Dispositivos Spotify Connect"
        className={`lg-fp-sheet absolute ${
          placement === 'down' ? 'top-[40px]' : 'bottom-[52px]'
        } right-0 z-50 w-[280px] max-w-[calc(100vw-24px)] rounded-[14px] overflow-hidden flex flex-col text-white`}
      >
        {/* Cabecera */}
        <div className="px-[12px] py-[10px] border-b border-white/10 flex items-center justify-between gap-[8px]">
          <div className="min-w-0">
            <p className="text-[12.5px] font-bold text-white leading-tight">Spotify Connect</p>
            <p className="text-[11px] text-white/60 truncate mt-[2px]">
              {connectMode === 'youtube-fallback'
                ? 'Audio directo · YT Music Bridge'
                : isPlayingOnAura
                  ? 'Escuchando en Aura Studio'
                  : activeDeviceName
                    ? `Activo: ${activeDeviceName}`
                    : 'Elige dónde reproducir'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadDevices()}
            disabled={loading}
            aria-label="Actualizar dispositivos"
            title="Actualizar dispositivos"
            className="w-[26px] h-[26px] rounded-[7px] flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-40 shrink-0"
          >
            <RefreshCw className={`w-[13px] h-[13px] ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Lista: Aura Studio primero + otros dispositivos */}
        <div className="max-h-[240px] overflow-y-auto liquid-glass-scrollbar p-[6px] space-y-[3px]">
          <button
            type="button"
            disabled={switchingId !== null}
            onClick={() => void handlePickAura()}
            className={`w-full min-h-[42px] px-[10px] py-[6px] rounded-[9px] flex items-center justify-between gap-[10px] text-left transition-colors cursor-pointer ${
              isPlayingOnAura
                ? 'bg-white/[0.14] text-white'
                : 'text-white/88 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <div className="flex items-center gap-[9px] min-w-0">
              <DeviceIcon type="Computer" isAura />
              <div className="min-w-0">
                <p className="text-[12.5px] font-semibold truncate">Aura Studio</p>
                <p className="text-[10.5px] text-white/55 truncate">Este equipo (directo)</p>
              </div>
            </div>
            {switchingId === 'aura-studio' ? (
              <Loader2 className="w-[14px] h-[14px] animate-spin text-white/80 shrink-0" />
            ) : isPlayingOnAura ? (
              <Check className="w-[14px] h-[14px] text-[#1db954] shrink-0" />
            ) : null}
          </button>

          {loading ? (
            <div className="py-[14px] flex items-center justify-center gap-[8px] text-[11.5px] text-white/60">
              <Loader2 className="w-[13px] h-[13px] animate-spin" />
              <span>Buscando dispositivos…</span>
            </div>
          ) : otherDevices.length === 0 ? (
            <p className="px-[10px] py-[10px] text-[11.5px] text-white/50 text-center">
              No hay otros dispositivos Spotify activos.
            </p>
          ) : (
            otherDevices.map((dev) => {
              const isCurrent =
                !isPlayingOnAura &&
                (dev.isActive || (Boolean(activeDeviceId) && dev.id === activeDeviceId));
              return (
                <button
                  key={dev.id}
                  type="button"
                  disabled={dev.isRestricted || switchingId !== null}
                  onClick={() => void handlePickDevice(dev)}
                  className={`w-full min-h-[40px] px-[10px] py-[6px] rounded-[9px] flex items-center justify-between gap-[10px] text-left transition-colors cursor-pointer disabled:opacity-40 ${
                    isCurrent
                      ? 'bg-white/[0.14] text-white'
                      : 'text-white/82 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-[9px] min-w-0">
                    <DeviceIcon type={dev.type} />
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-medium truncate">{dev.name}</p>
                      <p className="text-[10.5px] text-white/50 truncate">{dev.type}</p>
                    </div>
                  </div>
                  {switchingId === dev.id ? (
                    <Loader2 className="w-[14px] h-[14px] animate-spin text-white/80 shrink-0" />
                  ) : isCurrent ? (
                    <Check className="w-[14px] h-[14px] text-[#1db954] shrink-0" />
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </div>
    );
  }
);

MochySpotifyConnectMenu.displayName = 'MochySpotifyConnectMenu';
export default MochySpotifyConnectMenu;
