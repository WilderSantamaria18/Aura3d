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

export type TargetOs = 'windows' | 'linux' | 'macos';

export interface PlatformReleaseAsset {
  name: string;
  url: string;
  size: number;
  label: string;
}

export interface UpdaterSnapshot {
  status: UpdaterStatus;
  currentVersion: string;
  targetOs: TargetOs;
  channel: DesktopUpdateChannel;
  latestVersion: string | null;
  releaseNotes: string;
  downloadUrl: string | null;
  assetName: string | null;
  alternateDownloadUrl: string | null;
  alternateAssetLabel: string | null;
  sizeBytes: number;
  progressPercent: number;
  bytesPerSecond: number;
  errorMessage: string | null;
  lastCheckedAt: number | null;
  isSheetOpen: boolean;
}

const CHANNEL_KEY = 'aura3d_update_channel_v1';
const GH_RATELIMIT_KEY = 'aura3d_gh_ratelimit_until_v1';
const GITHUB_RELEASES_LIST_API = 'https://api.github.com/repos/WilderSantamaria18/Aura3d/releases?per_page=10';

/** Detecta el sistema operativo real (Electron `process.platform` o navegador) para aislar instaladores. */
export function detectTargetPlatform(): TargetOs {
  const desktop = getDesktopApi();
  if (desktop?.platform === 'linux') return 'linux';
  if (desktop?.platform === 'darwin') return 'macos';
  if (desktop?.platform === 'win32') return 'windows';

  if (typeof navigator !== 'undefined') {
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    const hint = `${nav.userAgentData?.platform || ''} ${navigator.platform || ''} ${navigator.userAgent || ''}`.toLowerCase();
    if (/mac|darwin|iphone|ipad/.test(hint)) return 'macos';
    if (/linux|x11|ubuntu|debian|fedora|arch/.test(hint) && !/android/.test(hint)) return 'linux';
  }
  return 'windows';
}

export function formatTargetPlatformLabel(os: TargetOs): string {
  if (os === 'linux') return 'Linux (x64)';
  if (os === 'macos') return 'macOS';
  return 'Windows (x64)';
}

/**
 * Filtra estrictamente los instaladores de GitHub Releases para el SO actual:
 * - Windows: únicamente `.exe` (o `-win-*.zip`), JAMÁS `.AppImage`, `.deb` ni `.dmg`.
 * - Linux: `.AppImage` (principal) y `.deb` (alternativo), JAMÁS `.exe`, `.msi` ni `.dmg`.
 * - macOS: únicamente `.dmg` (o `-mac-*.zip`).
 */
export function selectPlatformReleaseAssets(
  assets: ReadonlyArray<{ name?: string; browser_download_url?: string; size?: number }> | undefined,
  os: TargetOs
): {
  primary: PlatformReleaseAsset | null;
  alternate: PlatformReleaseAsset | null;
} {
  const list = Array.isArray(assets) ? assets : [];
  const toItem = (
    a: { name?: string; browser_download_url?: string; size?: number } | undefined,
    label: string
  ): PlatformReleaseAsset | null =>
    a && a.name && a.browser_download_url
      ? { name: a.name, url: a.browser_download_url, size: Number(a.size || 0), label }
      : null;

  if (os === 'linux') {
    const appImage = list.find((a) => /\.AppImage$/i.test(a.name || '') && !/\.blockmap$/i.test(a.name || ''));
    const deb = list.find((a) => /\.deb$/i.test(a.name || ''));
    const primary = toItem(appImage, 'AppImage') || toItem(deb, '.deb');
    const alternate = appImage && deb ? toItem(deb, '.deb') : null;
    return { primary, alternate };
  }

  if (os === 'macos') {
    const dmg = list.find((a) => /\.dmg$/i.test(a.name || '') && !/\.blockmap$/i.test(a.name || ''));
    const macZip = list.find((a) => /mac|darwin/i.test(a.name || '') && /\.zip$/i.test(a.name || ''));
    return { primary: toItem(dmg, '.dmg') || toItem(macZip, '.zip'), alternate: null };
  }

  // Windows
  const exe = list.find((a) => /\.exe$/i.test(a.name || '') && !/\.blockmap$/i.test(a.name || ''));
  const winZip = list.find((a) => /win/i.test(a.name || '') && /\.zip$/i.test(a.name || ''));
  const primary = toItem(exe, '.exe') || toItem(winZip, '.zip');
  const alternate = exe && winZip ? toItem(winZip, '.zip') : null;
  return { primary, alternate };
}

export interface ParsedReleaseNotes {
  summary: string;
  items: string[];
}

const DEFAULT_RELEASE_SUMMARY =
  'Mejoras de rendimiento, estabilidad de reproducción y ajustes visuales.';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    });
}

/**
 * Normaliza notas que provienen como HTML (electron-updater / GitHub Atom) o Markdown
 * a texto plano estructurado por líneas, eliminando cualquier etiqueta `<...>` visible.
 */
function htmlToPlainLines(raw: string): string {
  if (!/<[a-z/!][^>]*>/i.test(raw)) return raw;
  return decodeHtmlEntities(
    raw
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|h[1-6]|tr|ul|ol|blockquote|section|article)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '- ')
      .replace(/<h[1-6][^>]*>/gi, '## ')
      .replace(/<\/?(?:strong|b|em|i|u|code|span|a|small|mark|del|ins)\b[^>]*>/gi, '')
      .replace(/<[^>]+>/g, ' ')
  );
}

function stripMarkdownFormatting(line: string): string {
  return decodeHtmlEntities(line)
    .replace(/^#{1,6}\s+/, '')
    .replace(/^[-*•+]\s+/, '')
    .replace(/^\d+\.\s+/, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Convierte el cuerpo HTML o Markdown de un GitHub Release en un resumen legible
 * de una línea y una lista estructurada de mejoras para tarjetas y modales.
 */
export function parseReleaseNotes(raw: string, version?: string | null): ParsedReleaseNotes {
  const cleanRaw = htmlToPlainLines((raw || '').replace(/\r\n/g, '\n')).trim();
  if (!cleanRaw) {
    const fallback = version
      ? `Actualización v${version.replace(/^v/i, '')}: ${DEFAULT_RELEASE_SUMMARY.charAt(0).toLowerCase()}${DEFAULT_RELEASE_SUMMARY.slice(1)}`
      : DEFAULT_RELEASE_SUMMARY;
    return {
      summary: DEFAULT_RELEASE_SUMMARY,
      items: [fallback],
    };
  }

  const lines = cleanRaw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const items: string[] = [];
  for (const line of lines) {
    // Omitir separadores horizontales y líneas puramente de metadatos de GitHub (Full Changelog)
    if (/^[-*_]{3,}$/.test(line)) continue;
    const isHeading = /^#{1,6}\s+/.test(line);
    const cleaned = stripMarkdownFormatting(line);
    if (!cleaned || cleaned.length < 4) continue;
    if (/^full changelog\s*:/i.test(cleaned)) continue;
    // Evitar encabezados genéricos vacíos de contexto como "What's Changed" o "Novedades"
    if (
      /^(what'?s changed|changelog|novedades|cambios|mejoras|release notes|new contributors|aura3d studio v?\d+\.\d+\.\d+|auralis studio v?\d+\.\d+\.\d+|v?\d+\.\d+\.\d+)$/i.test(
        cleaned
      ) ||
      (isHeading && cleaned.length < 24 && /^(what|novedad|cambio|mejora|fix|feat)/i.test(cleaned))
    ) {
      continue;
    }
    if (!items.includes(cleaned)) {
      items.push(cleaned);
    }
    if (items.length >= 8) break;
  }

  if (items.length === 0) {
    return {
      summary: DEFAULT_RELEASE_SUMMARY,
      items: [DEFAULT_RELEASE_SUMMARY],
    };
  }

  const first = items[0];
  const summary = first.length > 110 ? `${first.slice(0, 107).trimEnd()}…` : first;
  return { summary, items };
}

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
    targetOs: detectTargetPlatform(),
    channel: loadChannel(),
    latestVersion: null,
    releaseNotes: '',
    downloadUrl: null,
    assetName: null,
    alternateDownloadUrl: null,
    alternateAssetLabel: null,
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
          targetOs: detectTargetPlatform(),
          latestVersion: ver,
          releaseNotes: ev.notes || '',
          sizeBytes: ev.sizeBytes || 0,
          downloadUrl:
            ev.downloadUrl ||
            (ver ? `https://github.com/WilderSantamaria18/Aura3d/releases/tag/v${ver}` : null),
          assetName: ev.assetName || null,
          alternateDownloadUrl: ev.alternateDownloadUrl || null,
          alternateAssetLabel: ev.alternateAssetLabel || null,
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
          name?: string;
          body?: string;
          html_url?: string;
          draft?: boolean;
          prerelease?: boolean;
          assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
        };

        // Respetar enfriamiento local si GitHub respondió 403 (límite de peticiones) recientemente
        if (typeof localStorage !== 'undefined') {
          const blockedUntil = Number(localStorage.getItem(GH_RATELIMIT_KEY) || '0');
          if (blockedUntil > Date.now()) {
            this.emit({ status: 'up_to_date', lastCheckedAt: Date.now() });
            return this.snapshot;
          }
        }
        const isBeta = this.snapshot.channel === 'beta';
        const targetOs = detectTargetPlatform();
        const res = await fetch(GITHUB_RELEASES_LIST_API, {
          headers: { Accept: 'application/vnd.github+json' },
          signal: ctrl.signal,
        });

        if (res.status === 403) {
          try {
            localStorage.setItem(GH_RATELIMIT_KEY, String(Date.now() + 30 * 60 * 1000));
          } catch {
            /* ignorar */
          }
          this.emit({ status: 'up_to_date', lastCheckedAt: Date.now() });
          return this.snapshot;
        }
        if (!res.ok) {
          throw new Error(`GitHub respondió ${res.status}`);
        }
        const list = (await res.json()) as GhRelease[];
        const eligible = Array.isArray(list)
          ? list.filter((r) => !r.draft && (isBeta || !r.prerelease))
          : [];

        // Elegir ÚNICAMENTE el release más reciente que contenga el instalador real para el SO actual
        let matchedRelease: GhRelease | null = null;
        let matchedAssets: ReturnType<typeof selectPlatformReleaseAssets> = {
          primary: null,
          alternate: null,
        };
        for (const rel of eligible) {
          const picked = selectPlatformReleaseAssets(rel.assets, targetOs);
          if (picked.primary) {
            matchedRelease = rel;
            matchedAssets = picked;
            break;
          }
        }

        const latest = (matchedRelease?.tag_name || '').replace(/^v/i, '').trim();
        if (!matchedRelease || !latest || !isNewerVersion(latest, this.snapshot.currentVersion)) {
          this.emit({
            status: 'up_to_date',
            targetOs,
            latestVersion: latest || this.snapshot.currentVersion,
            errorMessage: null,
            lastCheckedAt: Date.now(),
          });
          return this.getSnapshot();
        }
        this.emit({
          status: 'available',
          targetOs,
          latestVersion: latest,
          releaseNotes: (matchedRelease.body || '').trim(),
          downloadUrl: matchedAssets.primary?.url || matchedRelease.html_url || null,
          assetName: matchedAssets.primary?.name || null,
          alternateDownloadUrl: matchedAssets.alternate?.url || null,
          alternateAssetLabel: matchedAssets.alternate?.label || null,
          sizeBytes: matchedAssets.primary?.size || 0,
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

  async openManualDownload(customUrl?: string | null): Promise<void> {
    const targetUrl =
      customUrl ||
      this.snapshot.downloadUrl ||
      'https://github.com/WilderSantamaria18/Aura3d/releases/latest';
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
