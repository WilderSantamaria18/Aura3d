import React, { Suspense, lazy, useEffect, useState } from 'react';
import { youtubeAuthService } from '../../services/youtubeAuthService';
import { OPEN_LINER_PROFILE_EVENT } from './LinerProfileModal';

const LinerSettingsModal = lazy(() =>
  import('./LinerSettingsModal').then((m) => ({ default: m.LinerSettingsModal }))
);
const LinerProfileModal = lazy(() =>
  import('./LinerProfileModal').then((m) => ({ default: m.LinerProfileModal }))
);

export const OPEN_LINER_SETTINGS_EVENT = 'aura:open-liner-settings';

export function openLinerSettingsModal(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OPEN_LINER_SETTINGS_EVENT));
  }
}

/**
 * LinerTopHeader — Aloja únicamente los modales de Ajustes y Perfil en modo Liner
 * (los selectores de YouTube y Spotify viven en `LinerSidebarRail` sin estorbar arriba).
 */
export const LinerTopHeader: React.FC = React.memo(() => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    void youtubeAuthService.getStatus(false);
    const onRefreshYt = () => void youtubeAuthService.getStatus(true);
    const onOpenSettings = () => {
      setProfileOpen(false);
      setSettingsOpen(true);
    };
    const onOpenProfile = () => {
      setSettingsOpen(false);
      setProfileOpen(true);
    };
    window.addEventListener('focus', onRefreshYt);
    window.addEventListener('aura:oauth-completed', onRefreshYt);
    window.addEventListener(OPEN_LINER_SETTINGS_EVENT, onOpenSettings);
    window.addEventListener(OPEN_LINER_PROFILE_EVENT, onOpenProfile);
    return () => {
      window.removeEventListener('focus', onRefreshYt);
      window.removeEventListener('aura:oauth-completed', onRefreshYt);
      window.removeEventListener(OPEN_LINER_SETTINGS_EVENT, onOpenSettings);
      window.removeEventListener(OPEN_LINER_PROFILE_EVENT, onOpenProfile);
    };
  }, []);

  return (
    <>
      {settingsOpen && (
        <Suspense fallback={null}>
          <LinerSettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
        </Suspense>
      )}
      {profileOpen && (
        <Suspense fallback={null}>
          <LinerProfileModal isOpen={profileOpen} onClose={() => setProfileOpen(false)} />
        </Suspense>
      )}
    </>
  );
});

LinerTopHeader.displayName = 'LinerTopHeader';
export default LinerTopHeader;
