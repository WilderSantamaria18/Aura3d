/**
 * linerNavigationEvents.ts — Eventos ligeros para abrir modales de Liner
 * sin crear imports estáticos que rompan el code-splitting (React.lazy).
 */

export const OPEN_LINER_PROFILE_EVENT = 'aura:open-liner-profile';
export const OPEN_LINER_SETTINGS_EVENT = 'aura:open-liner-settings';

export function openLinerProfileModal(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OPEN_LINER_PROFILE_EVENT));
  }
}

export function openLinerSettingsModal(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OPEN_LINER_SETTINGS_EVENT));
  }
}
