import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import {
  checkAndCleanFrontendVersionCache,
  getCurrentFrontendVersion,
  installGlobalChunkRecoveryListeners,
} from './services/appRecoveryService'

// Instalar recuperación automática ante chunks obsoletos / HMR con guardia anti-bucle (15s)
installGlobalChunkRecoveryListeners(import.meta.env.DEV)

// Limpiar únicamente Cache API y cachés temporales en RAM al detectar cambio de versión
void checkAndCleanFrontendVersionCache(getCurrentFrontendVersion())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Fade out and remove initial splash screen after first render
requestAnimationFrame(() => {
  const splash = document.getElementById('initial-splash');
  if (splash) {
    splash.classList.add('hidden');
    setTimeout(() => {
      splash.remove();
    }, 500);
  }
});

// En escritorio (Electron .exe) NO usar Service Worker / Workbox para evitar servir cach?s viejos del player
const isElectronDesktop = typeof window !== 'undefined' && Boolean((window as unknown as { auraDesktop?: { isDesktop?: boolean } }).auraDesktop?.isDesktop);
if ('serviceWorker' in navigator && isElectronDesktop) {
  void navigator.serviceWorker
    .getRegistrations()
    .then((regs) => Promise.all(regs.map((r) => r.unregister())))
    .catch(() => {});
  if ('caches' in window) {
    void caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => /workbox|precache/i.test(k)).map((k) => caches.delete(k))))
      .catch(() => {});
  }
} else if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        reg.update();
        if (reg.waiting) {
          reg.waiting.postMessage('SKIP_WAITING');
        }
      })
      .catch((err) => {
        console.debug('ServiceWorker registration skipped:', err);
      });
  });

  const hadController = !!navigator.serviceWorker.controller;
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!refreshing && hadController) {
      refreshing = true;
      window.location.reload();
    }
  });
}
