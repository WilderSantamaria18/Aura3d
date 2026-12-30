import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Download, RotateCw, Sparkles, X } from 'lucide-react';
import { appUpdaterService, parseReleaseNotes } from '../../services/appUpdaterService';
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

  useEffect(() => {
    appUpdaterService.startAutoCheck();
  }, []);

  const version = snap.latestVersion || '';
  const shouldShowBanner =
    (snap.status === 'available' || snap.status === 'ready_to_install') &&
    Boolean(version) &&
    dismissedVersion !== version &&
    !snap.isSheetOpen;
  const parsedNotes = shouldShowBanner ? parseReleaseNotes(snap.releaseNotes, version) : null;

  const content = (
    <>
      {shouldShowBanner && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[68px] right-4 z-[180] max-w-[380px] aura-chrome-pill ios-glass-chrome rounded-[22px] pl-3.5 pr-2 py-2 border border-white/[0.18] flex items-center gap-2.5 shadow-2xl"
        >
          <Sparkles className="w-3.5 h-3.5 text-white/90 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-semibold text-white leading-tight truncate">
              {snap.status === 'ready_to_install'
                ? `v${version} lista para instalar`
                : `Nueva v${version} disponible`}
            </p>
            {parsedNotes && (
              <p className="text-[10.5px] text-white/68 leading-snug mt-0.5 line-clamp-1">
                {parsedNotes.summary}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => appUpdaterService.openSheet(false)}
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

      <UpdateSheetModal
        isOpen={snap.isSheetOpen}
        onClose={() => appUpdaterService.closeSheet()}
      />
    </>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

export default UpdateAvailableToast;
