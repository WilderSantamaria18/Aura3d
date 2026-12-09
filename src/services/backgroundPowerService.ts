/**
 * backgroundPowerService — Suspensión inteligente de GPU/animaciones en segundo plano.
 *
 * Cuando Aura3D Desktop se minimiza a la bandeja del sistema (o la pestaña pasa a segundo plano),
 * marca `data-power-suspended="1"` en `<html>` y notifica a los bucles visuales (WebGL, Canvas,
 * MixAurora) para reducir el consumo de GPU a ~0 % mientras el audio sigue sonando sin cortes.
 */

import { getDesktopApi } from './desktopBridge';

class BackgroundPowerService {
  private windowVisible = true;
  private documentHidden = typeof document !== 'undefined' ? document.hidden : false;
  private initialized = false;
  private readonly listeners = new Set<(suspended: boolean) => void>();

  isSuspended(): boolean {
    return this.documentHidden || !this.windowVisible;
  }

  private applyDomAndNotify(): void {
    const suspended = this.isSuspended();
    if (typeof document !== 'undefined') {
      if (suspended) {
        document.documentElement.setAttribute('data-power-suspended', '1');
      } else {
        document.documentElement.removeAttribute('data-power-suspended');
      }
    }
    this.listeners.forEach((fn) => {
      try {
        fn(suspended);
      } catch {
        /* ignorar */
      }
    });
  }

  init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    const onVisibility = () => {
      this.documentHidden = document.hidden;
      this.applyDomAndNotify();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const api = getDesktopApi();
    if (api?.windowControls?.onVisibilityChange) {
      api.windowControls.onVisibilityChange((visible) => {
        this.windowVisible = visible;
        this.applyDomAndNotify();
      });
    }
    this.applyDomAndNotify();
  }

  /** Útil en tests o para forzar un estado explícito. */
  setSuspendedForTest(hidden: boolean): void {
    this.documentHidden = hidden;
    this.windowVisible = !hidden;
    this.applyDomAndNotify();
  }

  subscribe(fn: (suspended: boolean) => void): () => void {
    this.init();
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export const backgroundPowerService = new BackgroundPowerService();

if (typeof window !== 'undefined') {
  backgroundPowerService.init();
}
