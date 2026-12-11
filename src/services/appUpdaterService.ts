/**
 * appUpdaterService — Motor unificado de actualizaciones OTA (inspirado en Square Updater.kt).
 *
 * - En app de Escritorio (Electron): delega a `electron-updater` (descarga diferencial `.blockmap`
 *   desde GitHub Releases, progreso real en vivo y `quitAndInstall()`).
 * - En Web / PWA: consulta GitHub Releases (`WilderSantamaria18/Aura3d`), compara versiones semver,
 *   muestra notas de cambio y permite descargar el instalador o recargar la nueva versión PWA.
 */

import {
  getAppVersion,
  getDesktopApi,
  type DesktopUpdateChannel,
  type DesktopUpdateEvent,
} from './desktopBridge';

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'available'
  | 'downloading'
  | 'ready_to_install'
  | 'failed';

export interface UpdaterSnapshot {
  status: UpdaterStatus;
  currentVersion: string;
  channel: DesktopUpdateChannel;
  latestVersion: string | null;
  releaseNotes: string;
  downloadUrl: string | null;
  sizeBytes: number;
  progressPercent: number;
  bytesPerSecond: number;
  errorMessage: string | null;
  lastCheckedAt: number | null;
  isSheetOpen: boolean;
}

const CHANNEL_KEY = 'aura3d_update_channel_v1';
const GITHUB_RELEASES_LATEST_API = 'https://api.github.com/repos/WilderSantamaria18/Aura3d/releases/latest';
const GITHUB_RELEASES_LIST_API = 'https://api.github.com/repos/WilderSantamaria18/Aura3d/releases?per_page=10';

function parseSemverParts(raw: string): { core: [number, number, number]; pre: string } {
  const clean = (raw || '').trim().replace(/^v/i, '');
  const [mainPart, ...preParts] = clean.split('-');
  const nums = mainPart.split('.').map((n) => {
    const parsed = parseInt(n, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  return {
    core: [nums[0] || 0, nums[1] || 0, nums[2] || 0],
    pre: preParts.join('-').toLowerCase(),
  };
}

/** Devuelve > 0 si `a > b`, < 0 si `a < b`, 0 si son equivalentes. */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  for (let i = 0; i < 3; i++) {
    if (pa.core[i] !== pb.core[i]) return pa.core[i] - pb.core[i];
  }
  // Versión estable (sin prerelease) > prerelease de la misma terna (1.1.0 > 1.1.0-beta.1)
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre);
}

export function isNewerVersion(candidate: string, current: string): boolean {
  if (!candidate) return false;
  return compareSemver(candidate, current) > 0;
}

function loadChannel(): DesktopUpdateChannel {
  if (typeof window === 'undefined') return 'stable';
  try {
    return localStorage.getItem(CHANNEL_KEY) === 'beta' ? 'beta' : 'stable';
  } catch {
    return 'stable';
  }
}

class AppUpdaterService {
  private snapshot: UpdaterSnapshot = {
    status: 'idle',
    currentVersion: getAppVersion(),
    channel: loadChannel(),
    latestVersion: null,
    releaseNotes: '',
    downloadUrl: null,
    sizeBytes: 0,
    progressPercent: 0,
    bytesPerSecond: 0,
    errorMessage: null,
    lastCheckedAt: null,
    isSheetOpen: false,
  };

  private readonly listeners = new Set<() => void>();
  private desktopBound = false;
  private autoCheckStarted = false;
  private isCheckingInFlight = false;

  openSheet(autoCheck = true): void {
    this.emit({ isSheetOpen: true });
    if (autoCheck && (this.snapshot.status === 'idle' || this.snapshot.status === 'failed')) {
      void this.checkForUpdates();
    }
  }

  closeSheet(): void {
    this.emit({ isSheetOpen: false });
  }

  private emit(patch: Partial<UpdaterSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        /* ignorar */
      }
    });
  }

  private bindDesktopEvents(): void {
    if (this.desktopBound) return;
    const api = getDesktopApi();
    if (!api) return;
    this.desktopBound = true;
    api.updater.onEvent((ev: DesktopUpdateEvent) => {
      if (ev.type === 'checking') {
        this.emit({ status: 'checking', errorMessage: null });
      } else if (ev.type === 'available') {
        const ver = ev.version || null;
        this.emit({
          status: 'available',
          latestVersion: ver,
          releaseNotes: ev.notes || '',
          sizeBytes: ev.sizeBytes || 0,
          downloadUrl:
            ev.downloadUrl ||
            (ver ? `https://github.com/WilderSantamaria18/Aura3d/releases/tag/v${ver}` : null),
          errorMessage: null,
          lastCheckedAt: Date.now(),
        });
      } else if (ev.type === 'not-available') {
        this.emit({
          status: 'up_to_date',
          latestVersion: ev.version || this.snapshot.currentVersion,
          lastCheckedAt: Date.now(),
          errorMessage: null,
        });
      } else if (ev.type === 'progress') {
        this.emit({
          status: 'downloading',
          progressPercent: Math.max(0, Math.min(100, Math.round(ev.percent || 0))),
          bytesPerSecond: ev.bytesPerSecond || 0,
        });
      } else if (ev.type === 'downloaded') {
        this.emit({
          status: 'ready_to_install',
          latestVersion: ev.version || this.snapshot.latestVersion,
          progressPercent: 100,
        });
      } else if (ev.type === 'error') {
        this.emit({
          status: 'failed',
          errorMessage: ev.message || 'No se pudo comprobar actualizaciones.',
          downloadUrl:
            this.snapshot.downloadUrl ||
            'https://github.com/WilderSantamaria18/Aura3d/releases/latest',
          lastCheckedAt: Date.now(),
        });
      }
    });
  }

  // Referencia estable para `useSyncExternalStore` (solo cambia al llamar `emit()`)
  getSnapshot = (): UpdaterSnapshot => {
    this.bindDesktopEvents();
    return this.snapshot;
  };

  subscribe = (fn: () => void): (() => void) => {
    this.bindDesktopEvents();
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  setChannel(channel: DesktopUpdateChannel): void {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(CHANNEL_KEY, channel);
      } catch {
        /* ignorar */
      }
    }
    this.emit({ channel });
    const api = getDesktopApi();
    if (api) {
      void api.updater.setChannel(channel);
    }
  }

  /**
   * Activa la detección automática periódica contra GitHub Releases (4 s tras arrancar y cada 30 min)
   * para avisar en pantalla automáticamente cada vez que haya una nueva versión disponible.
   */
  startAutoCheck(): void {
    if (this.autoCheckStarted || typeof window === 'undefined') return;
    this.autoCheckStarted = true;
    this.bindDesktopEvents();
    window.setTimeout(() => {
      if (this.snapshot.status === 'idle') {
        void this.checkForUpdates();
      }
    }, 4000);
    window.setInterval(() => {
      if (this.snapshot.status !== 'downloading' && this.snapshot.status !== 'ready_to_install') {
        void this.checkForUpdates();
      }
    }, 30 * 60 * 1000);
  }

  private async checkGithubReleasesDirect(): Promise<UpdaterSnapshot> {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        type GhRelease = {
          tag_name?: string;
          body?: string;
          html_url?: string;
          draft?: boolean;
          prerelease?: boolean;
          assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
        };

        const isBeta = this.snapshot.channel === 'beta';
        const url = isBeta ? GITHUB_RELEASES_LIST_API : GITHUB_RELEASES_LATEST_API;
        const res = await fetch(url, {
          headers: { Accept: 'application/vnd.github+json' },
          signal: ctrl.signal,
        });

        let data: GhRelease | null = null;
        if (res.status === 404) {
          // Si no hay release estable en /latest, intentar listar releases para evitar error falso
          const listRes = await fetch(GITHUB_RELEASES_LIST_API, {
            headers: { Accept: 'application/vnd.github+json' },
            signal: ctrl.signal,
          });
          if (listRes.ok) {
            const list = (await listRes.json()) as GhRelease[];
            data =
              (Array.isArray(list)
                ? list.find((r) => !r.draft && (isBeta || !r.prerelease))
                : null) || null;
          }
          if (!data) {
            this.emit({
              status: 'up_to_date',
              latestVersion: this.snapshot.currentVersion,
              errorMessage: null,
              lastCheckedAt: Date.now(),
            });
            return this.getSnapshot();
          }
        } else if (!res.ok) {
          throw new Error(`GitHub respondió ${res.status}`);
        } else if (isBeta) {
          const list = (await res.json()) as GhRelease[];
          data = Array.isArray(list) ? list.find((r) => !r.draft) || null : null;
        } else {
          data = (await res.json()) as GhRelease;
        }

        const latest = (data?.tag_name || '').replace(/^v/i, '').trim();
        if (!latest || !isNewerVersion(latest, this.snapshot.currentVersion)) {
          this.emit({
            status: 'up_to_date',
            latestVersion: latest || this.snapshot.currentVersion,
            errorMessage: null,
            lastCheckedAt: Date.now(),
          });
          return this.getSnapshot();
        }
        const exeAsset = (data?.assets || []).find((a) =>
          /\.(?:exe|msi|dmg|appimage|zip)$/i.test(a.name || '')
        );
        this.emit({
          status: 'available',
          latestVersion: latest,
          releaseNotes: (data?.body || '').trim(),
          downloadUrl: exeAsset?.browser_download_url || data?.html_url || null,
          sizeBytes: exeAsset?.size || 0,
          errorMessage: null,
          lastCheckedAt: Date.now(),
        });
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      this.emit({
        status: 'failed',
        errorMessage:
          err instanceof Error && err.name === 'AbortError'
            ? 'Tiempo de espera agotado al consultar GitHub Releases.'
            : err instanceof Error
              ? err.message
              : 'No se pudo conectar con GitHub Releases.',
        downloadUrl:
          this.snapshot.downloadUrl ||
          'https://github.com/WilderSantamaria18/Aura3d/releases/latest',
        lastCheckedAt: Date.now(),
      });
    }
    return this.getSnapshot();
  }

  async checkForUpdates(): Promise<UpdaterSnapshot> {
    if (this.isCheckingInFlight) return this.getSnapshot();
    this.isCheckingInFlight = true;
    try {
      this.bindDesktopEvents();
      const api = getDesktopApi();
      this.emit({ status: 'checking', errorMessage: null, currentVersion: getAppVersion() });

      if (api) {
        try {
          await api.updater.check(this.snapshot.channel);
        } catch {
          // Fallback inmediato a GitHub Releases si electron-updater falló
          return await this.checkGithubReleasesDirect();
        }
        // Si electron-updater no respondió en 3.5 s (o quedó en checking), verificar directo contra GitHub Releases
        if (this.snapshot.status === 'checking') {
          await new Promise((r) => setTimeout(r, 3500));
          if (this.snapshot.status === 'checking') {
            return await this.checkGithubReleasesDirect();
          }
        }
        return this.getSnapshot();
      }

      // Modo Web / PWA: consulta directa a GitHub Releases (sin credenciales, 60 req/h)
      return await this.checkGithubReleasesDirect();
    } finally {
      this.isCheckingInFlight = false;
    }
  }

  async openManualDownload(): Promise<void> {
    const targetUrl =
      this.snapshot.downloadUrl || 'https://github.com/WilderSantamaria18/Aura3d/releases/latest';
    const api = getDesktopApi();
    if (api?.auth?.openExternal) {
      await api.auth.openExternal(targetUrl);
      return;
    }
    if (typeof window !== 'undefined') {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  }

  async downloadUpdate(): Promise<void> {
    const api = getDesktopApi();
    if (api) {
      this.emit({ status: 'downloading', progressPercent: 0, errorMessage: null });
      try {
        await api.updater.download();
      } catch (err) {
        this.emit({
          status: 'failed',
          errorMessage: err instanceof Error ? err.message : 'Error descargando actualización.',
          downloadUrl:
            this.snapshot.downloadUrl ||
            'https://github.com/WilderSantamaria18/Aura3d/releases/latest',
        });
      }
      return;
    }

    await this.openManualDownload();
  }

  async installAndRestart(): Promise<void> {
    const api = getDesktopApi();
    if (api) {
      await api.updater.quitAndInstall();
      return;
    }
    // En PWA, recargar para activar el nuevo Service Worker si existe
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }
}

export const appUpdaterService = new AppUpdaterService();
