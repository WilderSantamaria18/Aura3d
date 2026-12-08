import React, { useEffect, useState } from 'react';
import { Wifi, WifiOff, X } from 'lucide-react';
import { streamingPrefsService } from '../../services/streamingPrefsService';
import { usePlayerStore } from '../../stores/playerStore';

/**
 * NetworkStatusBanner — Aviso reactivo de conectividad (inspirado en `NetworkWatch` / `OfflineNotice` de Square).
 *
 * Detecta al instante la pérdida o recuperación de conexión y ofrece activar
 * el Modo Solo Offline en 1 toque sin interrumpir el visualizador.
 */
export const NetworkStatusBanner: React.FC = () => {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [reconnectedFlash, setReconnectedFlash] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [offlineOnly, setOfflineOnly] = useState(() => streamingPrefsService.get().offlineOnly);

  useEffect(() => {
    const unsubPrefs = streamingPrefsService.subscribe(() => {
      setOfflineOnly(streamingPrefsService.get().offlineOnly);
    });

    let flashTimer: number | null = null;
    const onOffline = () => {
      setIsOnline(false);
      setDismissed(false);
      setReconnectedFlash(false);
    };
    const onOnline = () => {
      setIsOnline(true);
      setDismissed(false);
      setReconnectedFlash(true);
      if (flashTimer) window.clearTimeout(flashTimer);
      flashTimer = window.setTimeout(() => setReconnectedFlash(false), 2600);
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      unsubPrefs();
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      if (flashTimer) window.clearTimeout(flashTimer);
    };
  }, []);

  if ((isOnline && !reconnectedFlash) || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-16 left-1/2 -translate-x-1/2 z-[90] max-w-[calc(100vw-24px)] pointer-events-auto"
    >
      <div className="ios-glass-chrome rounded-full border border-white/[0.16] px-3.5 py-2 flex items-center gap-2.5 shadow-[0_18px_46px_-12px_rgba(0,0,0,0.8)]">
        {isOnline ? (
          <>
            <Wifi className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
            <span className="text-xs font-medium text-white whitespace-nowrap">
              Conexión restablecida
            </span>
          </>
        ) : (
          <>
            <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="text-xs font-medium text-white truncate">
              Sin conexión a internet
            </span>
            {!offlineOnly && (
              <button
                type="button"
                onClick={() => {
                  streamingPrefsService.setOfflineOnly(true);
                  usePlayerStore.getState().setSidebarOpen(true);
                }}
                className="h-7 px-2.5 rounded-full ios-pill-active text-[10.5px] font-bold cursor-pointer shrink-0 whitespace-nowrap"
              >
                Solo Offline
              </button>
            )}
            <button
              type="button"
              onClick={() => setDismissed(true)}
              className="w-6 h-6 rounded-full hover:bg-white/[0.1] text-white/65 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              aria-label="Cerrar aviso de red"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
};
