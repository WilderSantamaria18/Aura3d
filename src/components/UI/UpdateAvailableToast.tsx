import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, RotateCw, Sparkles, X } from 'lucide-react';
import { appUpdaterService } from '../../services/appUpdaterService';
import { UpdateSheetModal } from './UpdateSheetModal';

/**
 * UpdateAvailableToast — Aviso discreto Liquid Glass que aparece automáticamente
 * en pantalla cada vez que existe una versión nueva publicada en GitHub Releases.
 */
export const UpdateAvailableToast: React.FC = () => {
  const snap = useSyncExternalStore(
    appUpdaterService.subscribe,
    appUpdaterService.getSnapshot,
    appUpdaterService.getSnapshot
  );
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  useEffect(() => {
    appUpdaterService.startAutoCheck();
  }, []);

  const version = snap.latestVersion || '';
  const shouldShowBanner =
    (snap.status === 'available' || snap.status === 'ready_to_install') &&
    Boolean(version) &&
    dismissedVersion !== version &&
    !isSheetOpen;

  return (
    <>
      {shouldShowBanner && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[68px] right-4 z-[88] max-w-[340px] ios-glass-chrome rounded-full pl-3.5 pr-1.5 py-1.5 border border-white/[0.18] flex items-center gap-2.5 shadow-2xl"
        >
          <Sparkles className="w-3.5 h-3.5 text-white/90 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-semibold text-white leading-tight truncate">
              {snap.status === 'ready_to_install'
                ? `v${version} lista para instalar`
                : `Nueva v${version} disponible`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsSheetOpen(true)}
            className="h-7 px-3 rounded-full ios-pill-active text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            {snap.status === 'ready_to_install' ? (
              <>
                <RotateCw className="w-3 h-3" />
                <span>Instalar</span>
              </>
            ) : (
              <>
                <Download className="w-3 h-3" />
                <span>Actualizar</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setDismissedVersion(version)}
            aria-label="Cerrar aviso de actualización"
            className="w-6 h-6 rounded-full flex items-center justify-center text-white/55 hover:text-white hover:bg-white/[0.10] cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <UpdateSheetModal isOpen={isSheetOpen} onClose={() => setIsSheetOpen(false)} />
    </>
  );
};

export default UpdateAvailableToast;
