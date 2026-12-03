/**
 * adGuardService — Capa de protección y limpieza de anuncios nativa de Aura3D.
 *
 * Inspirada en los patrones de limpieza visual de `rxri/spicetify-extensions` (adblock),
 * adaptada de forma 100% compatible con aplicaciones web y la Web API oficial de Spotify:
 *  - Detecta pausas publicitarias (`currently_playing_type === 'ad'`, URIs `spotify:ad:*`,
 *    entradas promocionales o de patrocinio) y protege el escenario visualizador, las letras
 *    y Cover Flow para que no se sobrescriban ni disparen búsquedas rotas de letras.
 *  - Filtra pistas promocionales o de anuncio antes de entrar en colas y listas.
 *  - Aplica una hoja cosmética ligera dentro del DOM de Aura3D para ocultar banners o
 *    superposiciones promocionales en contenedores embebidos.
 */

export interface AdGuardTrackCandidate {
  id?: string;
  spotifyUri?: string;
  uri?: string;
  type?: string;
  title?: string;
  name?: string;
  artist?: string;
  currentlyPlayingType?: string;
  currently_playing_type?: string;
  isAd?: boolean;
}

export interface AdGuardSnapshot {
  enabled: boolean;
  isAdBreakActive: boolean;
  blockedCount: number;
}

const STORAGE_KEY = 'aura3d_adguard_enabled';
const STYLE_ELEMENT_ID = 'aura-adguard-cosmetic-css';

const AD_TITLE_PATTERNS: readonly RegExp[] = [
  /^advertisement$/i,
  /^anuncio$/i,
  /^spotify\s*(free|premium|ad)?$/i,
  /^sponsored\s*(content|message|session)?$/i,
];

const COSMETIC_AD_CSS = `
  /* Aura3D Ad-Guard: oculta contenedores promocionales o banners embebidos dentro de la app */
  [data-ad-slot],
  [data-testid*="ad-banner"],
  [data-testid*="home-ad-"],
  [data-testid="home-ad-card"],
  [data-testid="home-ads-container"],
  [data-testid="billboard-minimized"],
  [data-testid="hpto-parent-container"],
  .ytp-ad-module,
  .ytp-ad-overlay-container,
  .ytp-ad-player-overlay,
  .sponsor-container,
  #leaderboard-ad-element,
  #view-billboard-ad {
    display: none !important;
    pointer-events: none !important;
  }
`;

function loadEnabledPreference(): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

class AdGuardService {
  private enabled: boolean = loadEnabledPreference();
  private isAdBreakActive = false;
  private blockedCount = 0;
  private readonly listeners = new Set<() => void>();

  getSnapshot(): AdGuardSnapshot {
    return {
      enabled: this.enabled,
      isAdBreakActive: this.isAdBreakActive,
      blockedCount: this.blockedCount,
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  setEnabled(next: boolean): void {
    if (this.enabled === next) return;
    this.enabled = next;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, String(next));
      } catch {
        // Ignora errores de almacenamiento
      }
    }
    if (!next) {
      this.isAdBreakActive = false;
      this.removeCosmeticLayer();
    } else {
      this.applyCosmeticLayer();
    }
    this.emit();
  }

  /** Detecta si una respuesta de Spotify / reproductor corresponde a un anuncio. */
  isAdPayload(payload: AdGuardTrackCandidate | null | undefined): boolean {
    if (!payload) return false;
    if (payload.isAd) return true;
    const playingType = (payload.currentlyPlayingType || payload.currently_playing_type || '').toLowerCase();
    if (playingType === 'ad') return true;
    return this.isAdTrack(payload);
  }

  /** Detecta si un item de pista/cola es un anuncio o contenido patrocinado. */
  isAdTrack(track: AdGuardTrackCandidate | null | undefined): boolean {
    if (!track) return false;
    if (track.isAd) return true;

    const uri = (track.spotifyUri || track.uri || track.id || '').toLowerCase();
    if (uri.startsWith('spotify:ad:') || uri.includes(':ad:')) return true;
    if ((track.type || '').toLowerCase() === 'ad') return true;

    const title = (track.title || track.name || '').trim();
    const artist = (track.artist || '').trim();
    if (title && AD_TITLE_PATTERNS.some((re) => re.test(title))) {
      // Evitar falsos positivos si un artista real publicó una canción llamada "Advertisement"
      if (!artist || /^spotify$/i.test(artist) || /^advertisement$/i.test(artist) || /^anuncio$/i.test(artist)) {
        return true;
      }
    }
    return false;
  }

  /** Filtra anuncios y entradas promocionales de una lista o cola de reproducción. */
  filterCleanTracks<T extends AdGuardTrackCandidate>(tracks: T[]): T[] {
    if (!this.enabled || !Array.isArray(tracks) || tracks.length === 0) return tracks;
    const clean: T[] = [];
    let filteredNow = 0;
    for (const item of tracks) {
      if (this.isAdTrack(item)) {
        filteredNow += 1;
      } else {
        clean.push(item);
      }
    }
    if (filteredNow > 0) {
      this.blockedCount += filteredNow;
      this.emit();
    }
    return clean;
  }

  /** Marca inicio de pausa publicitaria: congela el estado visual y evita sobrescribir letras/portada. */
  enterAdBreak(): void {
    if (!this.enabled) return;
    if (!this.isAdBreakActive) {
      this.isAdBreakActive = true;
      this.blockedCount += 1;
      this.emit();
    }
  }

  /** Reanuda sincronización normal al regresar una pista musical real. */
  exitAdBreak(): void {
    if (!this.isAdBreakActive) return;
    this.isAdBreakActive = false;
    this.emit();
  }

  applyCosmeticLayer(): void {
    if (!this.enabled || typeof document === 'undefined' || !document.head) return;
    if (document.getElementById(STYLE_ELEMENT_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ELEMENT_ID;
    style.textContent = COSMETIC_AD_CSS;
    document.head.appendChild(style);
  }

  removeCosmeticLayer(): void {
    if (typeof document === 'undefined') return;
    document.getElementById(STYLE_ELEMENT_ID)?.remove();
  }

  resetForTests(): void {
    this.enabled = true;
    this.isAdBreakActive = false;
    this.blockedCount = 0;
    this.removeCosmeticLayer();
  }
}

export const adGuardService = new AdGuardService();

/** Instala la capa cosmética de Ad-Guard al montar la app y devuelve la función de limpieza. */
export function installAdGuard(): () => void {
  adGuardService.applyCosmeticLayer();
  return () => {
    adGuardService.removeCosmeticLayer();
  };
}
