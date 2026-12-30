import type { Playlist, Track, EqualizerBand, BlobCustomSettings, VisualizerShape, BlobShape, WaveEffectMode, VisualizerMode, LucidTheme } from '../types/audio';
import { parsePersistedQueue, serializeQueue, type PersistedQueue } from '../utils/queuePersistence';
import { DEFAULT_VOID_EFFECT, DEFAULT_VOID_FX_SETTINGS, migrateVoidEffectId } from '../config/visualPresets';
import { asyncKvStore } from './asyncKvStore';
import { resolveBackendBaseUrl } from './desktopBridge';

const STORAGE_KEYS = {
  PLAYLISTS: 'auralis_playlists_v1',
  DELETED_PLAYLISTS: 'auralis_deleted_playlists_v1',
  FAVORITES: 'auralis_favorites_v1',
  QUEUE_HISTORY_RECOMMENDATIONS: 'auralis_queue_history_recs_v1',
  VOLUME: 'auralis_volume_v1',
  QUEUE: 'auralis_queue_v1',
  EQ_PRESET: 'auralis_eq_preset_v1',
  BLOB_SETTINGS: 'auralis_blob_settings_v1',
  SPHERE_SCALE: 'auralis_sphere_scale_v1',
  RAINBOW_SCALE: 'auralis_rainbow_scale_v1',
  LINK_SCALES: 'auralis_link_scales_v1',
  TOTAL_LISTENING_TIME: 'auralis_total_listening_time_v1',
  HIGH_SCORE: 'auralis_high_score_v1',
  LUCID_PRIMARY_COLOR: 'auralis_lucid_primary_color_v1',
  LUCID_SECONDARY_COLOR: 'auralis_lucid_secondary_color_v1',
  CUSTOM_LUCID_THEMES: 'auralis_custom_lucid_themes_v1',
  MUSIC_SENSITIVITY: 'auralis_music_sensitivity_v1',
  SPHERE_SHAPE: 'auralis_sphere_shape_v1',
  SPHERE_WAVE_MODE: 'auralis_sphere_wave_mode_v1',
  SPHERE_WAVE_INTENSITY: 'auralis_sphere_wave_intensity_v1',
  SPHERE_BASS_BOOM_THRESHOLD: 'auralis_sphere_bass_boom_threshold_v1',
  SPHERE_BASS_BOOM_INTENSITY: 'auralis_sphere_bass_boom_intensity_v1',
  BLOB_SHAPE: 'auralis_blob_shape_v2',
  BLOB_WAVE_MODE: 'auralis_blob_wave_mode_v1',
  BLOB_WAVE_INTENSITY: 'auralis_blob_wave_intensity_v1',
  BLOB_BASS_BOOM_THRESHOLD: 'auralis_blob_bass_boom_threshold_v1',
  BLOB_BASS_BOOM_INTENSITY: 'auralis_blob_bass_boom_intensity_v1',
  VISUALIZER_MODE: 'auralis_visualizer_mode_v1',
  ACTIVE_EQ_PRESET_ID: 'auralis_active_eq_preset_id_v1',
  PERFORMANCE_TIER: 'auralis_performance_tier_v1',
  AUTO_QUALITY: 'auralis_auto_quality_v1',
  MOUSE_EFFECTS: 'auralis_mouse_effects_v1',
  USER_TOKEN: 'auralis_user_jwt_token',
};

export const DEFAULT_BLOB_SETTINGS: BlobCustomSettings = {
  circleColor: '#000000',
  haloColor1: '#ff088a',
  haloColor2: '#00f2fe',
  isRainbowMode: true,
  circleSize: 340, // Diámetro Núcleo (Void): 340px
  haloSize: 382,   // Diámetro Halo Exterior: 382px
  posX: 50,
  posY: 50,
  bassBoost: 2.8,  // Reacción al Bajo (Bass): Multiplicador de 2.8x
  backgroundBlur: 0,
  logoStyle: 'ghost',
  customLogoUrl: null,
  scaleSensitivity: 1.40, // Sensibilidad de Escala: 1.40x
  customBackgroundImage: null,
  backgroundOpacity: 1,
  backgroundFit: 'cover',
  backgroundScale: 1.0,
  backgroundReactive: false,
  backgroundReactiveAmount: 0.6,
  backgroundContrastMode: 'text_clarity',
  backgroundTextScrim: 0.35,
  backgroundThemeTint: 0.35,
  backgroundAtmosphere: 'none', // Por defecto desactivado (fondo limpio etéreo)
  atmosphereSpeed: 1.0,
  atmosphereGlow: 1.0,
  atmosphereSmoothing: 0.20,
  atmosphereBlend: 'none',
  kickThreshold: 0.32, // Umbral Disparo Kick: 32%
  kickPower: 1.60,     // Potencia Subwoofer Kick: 160%
  dhonkioInnerSize: 0.14,
  dhonkioOuterSize: 0.35,
  dhonkioOpacity: 0.42,
  dhonkioBloom: 1.33,
  dhonkioPowerBass: 1.035,
  dhonkioPowerMid: 1.08,
  dhonkioPowerKick: 1.045,
  dhonkioKickBoost: 6,
  isUiHidden: false,
  // Cat-Ears & Sacred Minimalism defaults
  catEarsCount: 2,
  catEarsLayers: 1,
  catEarsStrokeWidth: 0.75,
  catEarsSharpness: 2.2,
  sacredPalette: 'neon',
  transparentHalo: true,
  // Aura cromática: visible por defecto, con valores equilibrados
  auraEnabled: true,
  auraIntensity: 0.9,
  auraReach: 1,
  auraSoftness: 0.6,
  auraKickResponse: 1,
  auraMotion: 1,
  isAdvancedMode: false,
  // LiquidVoidCircle defaults (off by default as requested)
  showPeripheralShapes: false,
  peripheralShapeType: 'cat_ears',
  peripheralShapeCount: 2,
  strokeHairline: 0.75,
  kickIntensity: 1.0,
  voidFx: DEFAULT_VOID_FX_SETTINGS,
  crestStretch: 1.0,
  crestBassBoost: 1.6,
  crestNoteMovement: 1.0,
  // 10 Pro Visual Effects (VisionOS / Liquid Glass layers) - Desactivados por defecto
  shockwaveEnabled: false,
  shockwaveIntensity: 1.0,
  chromaticRingEnabled: false,
  chromaticRingIntensity: 1.0,
  pulseGridEnabled: false,
  pulseGridIntensity: 1.0,
  mercuryTrailsEnabled: false,
  mercuryTrailsIntensity: 1.0,
  constellationEnabled: false,
  constellationIntensity: 1.0,
  plasmaVortexEnabled: false,
  plasmaVortexIntensity: 1.0,
  gravitationalLensEnabled: false,
  gravitationalLensIntensity: 1.0,
  auroraRibbonsEnabled: false,
  auroraRibbonsIntensity: 1.0,
  crystalShardsEnabled: false,
  holographicScanlinesEnabled: false,
  holographicScanlinesIntensity: 1.0,
  // Liquid Lyrics Stage defaults
  lyricsStageFont: 'editorial',
  lyricsStageAlign: 'left',
  lyricsStageScale: 1.0,
  lyricsStageBlur: 1.0,
  lyricsStageShowSleeve: true,
  // Warp Tunnel defaults
  warpGeometry: 'octagon',
  warpRingCount: 32,
  warpTunnelSpeed: 1.0,
  warpStarCount: 1500,
  warpFovKick: 1.0,
  warpTwist: 1.0,
  // Liquid Glass Stage defaults
  liquidStyle: 'prism',
  liquidReactivity: 1.0,
  liquidGlassIntensity: 1.0,
  liquidFlowSpeed: 1.0,
  liquidCoverScale: 1.0,
};

export class StorageService {
  public static getLucidPrimaryColor(): string {
    try {
      return localStorage.getItem(STORAGE_KEYS.LUCID_PRIMARY_COLOR) || '#00f2fe';
    } catch {
      return '#00f2fe';
    }
  }

  public static saveLucidPrimaryColor(color: string): void {
    try {
      localStorage.setItem(STORAGE_KEYS.LUCID_PRIMARY_COLOR, color);
    } catch (e) {
      console.warn('Failed to save lucid primary color to LocalStorage', e);
    }
  }

  public static getLucidSecondaryColor(): string {
    try {
      return localStorage.getItem(STORAGE_KEYS.LUCID_SECONDARY_COLOR) || '#ff088a';
    } catch {
      return '#ff088a';
    }
  }

  public static saveLucidSecondaryColor(color: string): void {
    try {
      localStorage.setItem(STORAGE_KEYS.LUCID_SECONDARY_COLOR, color);
    } catch (e) {
      console.warn('Failed to save lucid secondary color to LocalStorage', e);
    }
  }

  public static getCustomLucidThemes(): LucidTheme[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CUSTOM_LUCID_THEMES);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  public static saveCustomLucidThemes(themes: LucidTheme[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.CUSTOM_LUCID_THEMES, JSON.stringify(themes));
    } catch (e) {
      console.warn('Failed to save custom lucid themes to LocalStorage', e);
    }
  }

  public static getSphereScale(): number {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.SPHERE_SCALE);
      return val ? parseFloat(val) : 1.0;
    } catch {
      return 1.0;
    }
  }

  public static saveSphereScale(scale: number): void {
    try {
      localStorage.setItem(STORAGE_KEYS.SPHERE_SCALE, scale.toString());
    } catch (e) {
      console.warn('Failed to save sphere scale to LocalStorage', e);
    }
  }

  public static getRainbowScale(): number {
    // Rainbow Void scale strictly locked to reference 0.5x
    return 0.5;
  }

  public static saveRainbowScale(_scale: number): void {
    try {
      localStorage.setItem(STORAGE_KEYS.RAINBOW_SCALE, '0.5');
    } catch (e) {
      console.warn('Failed to save rainbow scale to LocalStorage', e);
    }
  }

  public static getMusicSensitivity(): number {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.MUSIC_SENSITIVITY);
      const parsed = val ? parseFloat(val) : 1.0;
      return Math.min(2.0, Math.max(0.30, isNaN(parsed) ? 1.0 : parsed));
    } catch {
      return 1.0;
    }
  }

  public static saveMusicSensitivity(sens: number): void {
    try {
      const clamped = Math.min(2.0, Math.max(0.30, sens));
      localStorage.setItem(STORAGE_KEYS.MUSIC_SENSITIVITY, clamped.toString());
    } catch (e) {
      console.warn('Failed to save music sensitivity to LocalStorage', e);
    }
  }

  public static getLinkScales(): boolean {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.LINK_SCALES);
      return val === 'true';
    } catch {
      return false;
    }
  }

  public static saveLinkScales(link: boolean): void {
    try {
      localStorage.setItem(STORAGE_KEYS.LINK_SCALES, link ? 'true' : 'false');
    } catch (e) {
      console.warn('Failed to save link scales to LocalStorage', e);
    }
  }

  private static sanitizeTrackForStorage(t: Track): Track {
    return {
      id: t.id,
      title: t.title || 'Pista desconocida',
      artist: t.artist || 'Aura3D',
      album: t.album,
      duration: Number.isFinite(t.duration) ? t.duration : 0,
      sourceType: t.sourceType || 'local',
      url: typeof t.url === 'string' && !t.url.startsWith('blob:') ? t.url : undefined,
      youtubeId: t.youtubeId,
      spotifyUri: t.spotifyUri,
      coverUrl: t.coverUrl,
      addedAt: t.addedAt || Date.now(),
      isFavorite: t.isFavorite,
    };
  }

  public static sanitizePlaylistForStorage(pl: Playlist): Playlist {
    return {
      id: pl.id,
      name: String(pl.name || 'Playlist').trim() || 'Playlist',
      tracks: Array.isArray(pl.tracks)
        ? pl.tracks
            .filter((t): t is Track => Boolean(t && t.id))
            .map((t) => this.sanitizeTrackForStorage(t))
        : [],
      createdAt: Number.isFinite(pl.createdAt) ? pl.createdAt : Date.now(),
    };
  }

  public static getDeletedPlaylistIds(): string[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.DELETED_PLAYLISTS);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
        : [];
    } catch {
      return [];
    }
  }

  public static markPlaylistDeleted(playlistId: string): void {
    if (!playlistId) return;
    try {
      const next = Array.from(new Set([...this.getDeletedPlaylistIds(), playlistId])).slice(-200);
      localStorage.setItem(STORAGE_KEYS.DELETED_PLAYLISTS, JSON.stringify(next));
    } catch {
      /* ignorar */
    }
  }

  public static unmarkPlaylistDeleted(playlistId: string): void {
    if (!playlistId) return;
    try {
      const next = this.getDeletedPlaylistIds().filter((id) => id !== playlistId);
      localStorage.setItem(STORAGE_KEYS.DELETED_PLAYLISTS, JSON.stringify(next));
    } catch {
      /* ignorar */
    }
  }

  private static syncPlaylistsToBackend(playlists: Playlist[]): void {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return;
    try {
      const base = resolveBackendBaseUrl();
      if (!base) return;
      void fetch(`${base}/api/user/playlists`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playlists }),
        keepalive: true,
      }).catch(() => undefined);
    } catch {
      /* modo offline */
    }
  }

  public static getPlaylists(): Playlist[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.PLAYLISTS);
      if (!data) return [];
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  public static savePlaylists(playlists: Playlist[]): void {
    const sanitized = Array.isArray(playlists)
      ? playlists.filter((pl) => pl && pl.id).map((pl) => this.sanitizePlaylistForStorage(pl))
      : [];
    try {
      localStorage.setItem(STORAGE_KEYS.PLAYLISTS, JSON.stringify(sanitized));
    } catch (e) {
      console.warn('Failed to save playlists to LocalStorage', e);
    }
    void asyncKvStore.set(STORAGE_KEYS.PLAYLISTS, sanitized);
    this.syncPlaylistsToBackend(sanitized);
  }

  public static async hydratePlaylistsAsync(): Promise<Playlist[]> {
    const deletedSet = new Set(this.getDeletedPlaylistIds());
    const fromLs = this.getPlaylists();
    const fromIdb = await asyncKvStore.get<Playlist[]>(STORAGE_KEYS.PLAYLISTS);
    const idbList = Array.isArray(fromIdb) ? fromIdb : [];

    let backendList: Playlist[] = [];
    if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      try {
        const base = resolveBackendBaseUrl();
        if (base) {
          const ctrl = new AbortController();
          const timer = window.setTimeout(() => ctrl.abort(), 3500);
          const res = await fetch(`${base}/api/user/playlists`, { signal: ctrl.signal }).finally(() =>
            window.clearTimeout(timer)
          );
          if (res.ok) {
            const payload = (await res.json()) as { playlists?: Playlist[] };
            if (Array.isArray(payload?.playlists)) {
              backendList = payload.playlists;
            }
          }
        }
      } catch {
        /* sin backend aún */
      }
    }

    const merged = new Map<string, Playlist>();
    const absorb = (list: Playlist[]) => {
      for (const raw of list) {
        if (!raw || !raw.id || deletedSet.has(raw.id)) continue;
        const clean = this.sanitizePlaylistForStorage(raw);
        const existing = merged.get(clean.id);
        if (!existing) {
          merged.set(clean.id, clean);
        } else {
          const preferNext =
            clean.tracks.length > existing.tracks.length ||
            (clean.tracks.length === existing.tracks.length && clean.createdAt >= existing.createdAt);
          if (preferNext) merged.set(clean.id, clean);
        }
      }
    };

    absorb(backendList);
    absorb(idbList);
    absorb(fromLs);

    return Array.from(merged.values());
  }

  public static getFavorites(): Track[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.FAVORITES);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  public static saveFavorites(favorites: Track[]): void {
    try {
      const sanitized = favorites.map((t) => ({
        id: t.id,
        title: t.title || 'Pista desconocida',
        artist: t.artist || 'Aura3D',
        album: t.album,
        duration: t.duration || 0,
        sourceType: t.sourceType || 'local',
        url: typeof t.url === 'string' && !t.url.startsWith('blob:') ? t.url : undefined,
        youtubeId: t.youtubeId,
        coverUrl: t.coverUrl,
        addedAt: t.addedAt || Date.now(),
        isFavorite: true,
      }));
      localStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(sanitized));
    } catch (e) {
      console.warn('Failed to save favorites to LocalStorage', e);
    }
  }

  public static getQueue(): PersistedQueue {
    try {
      return parsePersistedQueue(localStorage.getItem(STORAGE_KEYS.QUEUE));
    } catch {
      return { tracks: [], index: 0 };
    }
  }

  public static saveQueue(queue: Track[], queueIndex: number): void {
    try {
      localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(serializeQueue(queue, queueIndex)));
    } catch (e) {
      console.warn('Failed to save queue to LocalStorage', e);
    }
  }

  public static getVolume(): number {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.VOLUME);
      return val ? parseFloat(val) : 0.85;
    } catch {
      return 0.85;
    }
  }

  public static saveVolume(volume: number): void {
    try {
      localStorage.setItem(STORAGE_KEYS.VOLUME, volume.toString());
    } catch (e) {
      console.warn('Failed to save volume to LocalStorage', e);
    }
  }

  public static getEqBands(): EqualizerBand[] | null {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.EQ_PRESET);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  }

  public static saveEqBands(bands: EqualizerBand[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.EQ_PRESET, JSON.stringify(bands));
    } catch (e) {
      console.warn('Failed to save EQ preset to LocalStorage', e);
    }
  }

  public static getVisualizerMode(): VisualizerMode {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.VISUALIZER_MODE);
      if (val === 'terrain' || val === 'synthwave' || val === 'lyrics_stage' || val === 'liquid_glass') {
        return 'liquid_glass';
      }
      return 'blob';
    } catch {
      return 'blob';
    }
  }

  public static saveVisualizerMode(mode: VisualizerMode): void {
    try {
      const safe = mode === 'liquid_glass' || mode === 'lyrics_stage' ? 'liquid_glass' : 'blob';
      localStorage.setItem(STORAGE_KEYS.VISUALIZER_MODE, safe);
    } catch (e) {
      console.warn('Failed to save visualizer mode to LocalStorage', e);
    }
  }

  public static getActiveEqPresetId(): string {
    try {
      return localStorage.getItem(STORAGE_KEYS.ACTIVE_EQ_PRESET_ID) || 'flat';
    } catch {
      return 'flat';
    }
  }

  public static saveActiveEqPresetId(id: string): void {
    try {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_EQ_PRESET_ID, id);
    } catch (e) {
      console.warn('Failed to save active EQ preset ID to LocalStorage', e);
    }
  }

  public static getBlobSettings(): BlobCustomSettings {
    try {
      if (typeof localStorage === 'undefined') return DEFAULT_BLOB_SETTINGS;
      const data = localStorage.getItem(STORAGE_KEYS.BLOB_SETTINGS);
      if (!data) return DEFAULT_BLOB_SETTINGS;
      const merged = { ...DEFAULT_BLOB_SETTINGS, ...JSON.parse(data) };
      // Migración única: el núcleo antiguo (≤ 220 px) se veía diminuto; se pasa al nuevo tamaño estándar
      if (localStorage.getItem('aura_void_core_v3') !== '1') {
        if (!merged.circleSize || merged.circleSize < 330) merged.circleSize = DEFAULT_BLOB_SETTINGS.circleSize;
        if (!merged.haloSize || merged.haloSize < merged.circleSize + 20) merged.haloSize = DEFAULT_BLOB_SETTINGS.haloSize;
        localStorage.setItem(STORAGE_KEYS.BLOB_SETTINGS, JSON.stringify(merged));
        localStorage.setItem('aura_void_core_v3', '1');
      }
      return merged;
    } catch {
      return DEFAULT_BLOB_SETTINGS;
    }
  }

  public static saveBlobSettings(settings: BlobCustomSettings): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STORAGE_KEYS.BLOB_SETTINGS, JSON.stringify(settings));
    } catch (e) {
      console.warn('Failed to save Blob settings to LocalStorage', e);
    }
  }

  public static getTotalListeningTime(): number {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.TOTAL_LISTENING_TIME);
      return val ? parseInt(val, 10) : 0;
    } catch {
      return 0;
    }
  }

  public static saveTotalListeningTime(seconds: number): void {
    try {
      localStorage.setItem(STORAGE_KEYS.TOTAL_LISTENING_TIME, Math.floor(seconds).toString());
    } catch (e) {
      console.warn('Failed to save total listening time to LocalStorage', e);
    }
  }

  public static getHighScore(): number {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.HIGH_SCORE);
      return val ? parseInt(val, 10) : 0;
    } catch {
      return 0;
    }
  }

  public static saveHighScore(score: number): void {
    try {
      localStorage.setItem(STORAGE_KEYS.HIGH_SCORE, Math.floor(score).toString());
    } catch (e) {
      console.warn('Failed to save high score to LocalStorage', e);
    }
  }

  // ── Sphere 3D Isolated Config Persistence ────────────────────────
  public static getSphereShape(): VisualizerShape {
    try {
      return (localStorage.getItem(STORAGE_KEYS.SPHERE_SHAPE) as VisualizerShape) || 'sphere';
    } catch {
      return 'sphere';
    }
  }

  public static saveSphereShape(shape: VisualizerShape): void {
    try {
      localStorage.setItem(STORAGE_KEYS.SPHERE_SHAPE, shape);
    } catch (e) {
      console.warn('Failed to save sphere shape to LocalStorage', e);
    }
  }

  public static getSphereWaveMode(): WaveEffectMode {
    try {
      return (localStorage.getItem(STORAGE_KEYS.SPHERE_WAVE_MODE) as WaveEffectMode) || 'concentric';
    } catch {
      return 'concentric';
    }
  }

  public static saveSphereWaveMode(mode: WaveEffectMode): void {
    try {
      localStorage.setItem(STORAGE_KEYS.SPHERE_WAVE_MODE, mode);
    } catch (e) {
      console.warn('Failed to save sphere wave mode to LocalStorage', e);
    }
  }

  public static getSphereWaveIntensity(): number {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.SPHERE_WAVE_INTENSITY);
      return val !== null ? parseFloat(val) : 0.85;
    } catch {
      return 0.85;
    }
  }

  public static saveSphereWaveIntensity(val: number): void {
    try {
      localStorage.setItem(STORAGE_KEYS.SPHERE_WAVE_INTENSITY, val.toString());
    } catch (e) {
      console.warn('Failed to save sphere wave intensity to LocalStorage', e);
    }
  }

  public static getSphereBassBoomThreshold(): number {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.SPHERE_BASS_BOOM_THRESHOLD);
      return val !== null ? parseFloat(val) : 0.45;
    } catch {
      return 0.45;
    }
  }

  public static saveSphereBassBoomThreshold(val: number): void {
    try {
      localStorage.setItem(STORAGE_KEYS.SPHERE_BASS_BOOM_THRESHOLD, val.toString());
    } catch (e) {
      console.warn('Failed to save sphere bass boom threshold to LocalStorage', e);
    }
  }

  public static getSphereBassBoomIntensity(): number {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.SPHERE_BASS_BOOM_INTENSITY);
      return val !== null ? parseFloat(val) : 1.0;
    } catch {
      return 1.0;
    }
  }

  public static saveSphereBassBoomIntensity(val: number): void {
    try {
      localStorage.setItem(STORAGE_KEYS.SPHERE_BASS_BOOM_INTENSITY, val.toString());
    } catch (e) {
      console.warn('Failed to save sphere bass boom intensity to LocalStorage', e);
    }
  }

  // ── RainbowBlob 2D Isolated Config Persistence ───────────────────
  public static getBlobShape(): BlobShape {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.BLOB_SHAPE);
      // Las formas antiguas (gato, flama, alas…) ya no existen: se migran a la más parecida
      return stored ? migrateVoidEffectId(stored) : DEFAULT_VOID_EFFECT;
    } catch {
      return DEFAULT_VOID_EFFECT;
    }
  }

  public static saveBlobShape(shape: BlobShape): void {
    try {
      localStorage.setItem(STORAGE_KEYS.BLOB_SHAPE, shape);
    } catch (e) {
      console.warn('Failed to save blob shape to LocalStorage', e);
    }
  }

  public static getBlobWaveMode(): WaveEffectMode {
    try {
      return (localStorage.getItem(STORAGE_KEYS.BLOB_WAVE_MODE) as WaveEffectMode) || 'concentric';
    } catch {
      return 'concentric';
    }
  }

  public static saveBlobWaveMode(mode: WaveEffectMode): void {
    try {
      localStorage.setItem(STORAGE_KEYS.BLOB_WAVE_MODE, mode);
    } catch (e) {
      console.warn('Failed to save blob wave mode to LocalStorage', e);
    }
  }

  public static getBlobWaveIntensity(): number {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.BLOB_WAVE_INTENSITY);
      return val !== null ? parseFloat(val) : 0.85;
    } catch {
      return 0.85;
    }
  }

  public static saveBlobWaveIntensity(val: number): void {
    try {
      localStorage.setItem(STORAGE_KEYS.BLOB_WAVE_INTENSITY, val.toString());
    } catch (e) {
      console.warn('Failed to save blob wave intensity to LocalStorage', e);
    }
  }

  public static getBlobBassBoomThreshold(): number {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.BLOB_BASS_BOOM_THRESHOLD);
      return val !== null ? parseFloat(val) : 0.68; // 32% kick trigger threshold
    } catch {
      return 0.68;
    }
  }

  public static saveBlobBassBoomThreshold(val: number): void {
    try {
      localStorage.setItem(STORAGE_KEYS.BLOB_BASS_BOOM_THRESHOLD, val.toString());
    } catch (e) {
      console.warn('Failed to save blob bass boom threshold to LocalStorage', e);
    }
  }

  public static getBlobBassBoomIntensity(): number {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.BLOB_BASS_BOOM_INTENSITY);
      return val !== null ? parseFloat(val) : 1.6; // 160% subwoofer kick power
    } catch {
      return 1.6;
    }
  }

  public static saveBlobBassBoomIntensity(val: number): void {
    try {
      localStorage.setItem(STORAGE_KEYS.BLOB_BASS_BOOM_INTENSITY, val.toString());
    } catch (e) {
      console.warn('Failed to save blob bass boom intensity to LocalStorage', e);
    }
  }

  public static getPerformanceTier(): 'high' | 'medium' | 'eco' {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.PERFORMANCE_TIER);
      if (val === 'eco' || val === 'medium' || val === 'high') {
        return val;
      }
      return 'high';
    } catch {
      return 'high';
    }
  }

  public static savePerformanceTier(tier: 'high' | 'medium' | 'eco'): void {
    try {
      localStorage.setItem(STORAGE_KEYS.PERFORMANCE_TIER, tier);
    } catch (e) {
      console.warn('Failed to save performance tier to LocalStorage', e);
    }
  }

  /** Calidad automática por FPS: activada por defecto (solo se desactiva si el usuario lo decide) */
  public static getAutoQuality(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEYS.AUTO_QUALITY) !== 'false';
    } catch {
      return true;
    }
  }

  /** Recomendaciones de cola usando historial de escucha (activado por defecto) */
  public static getUseHistoryForQueueRecommendations(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEYS.QUEUE_HISTORY_RECOMMENDATIONS) !== 'false';
    } catch {
      return true;
    }
  }

  public static saveUseHistoryForQueueRecommendations(enabled: boolean): void {
    try {
      localStorage.setItem(STORAGE_KEYS.QUEUE_HISTORY_RECOMMENDATIONS, String(enabled));
    } catch (e) {
      console.warn('Failed to save queue history recommendations preference', e);
    }
  }

  public static saveAutoQuality(enabled: boolean): void {
    try {
      localStorage.setItem(STORAGE_KEYS.AUTO_QUALITY, String(enabled));
    } catch (e) {
      console.warn('Failed to save auto quality to LocalStorage', e);
    }
  }

  public static getMouseEffectsEnabled(): boolean {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.MOUSE_EFFECTS);
      // Disabled by default for maximum GPU/CPU performance
      return val === 'true';
    } catch {
      return false;
    }
  }

  public static saveMouseEffectsEnabled(enabled: boolean): void {
    try {
      localStorage.setItem(STORAGE_KEYS.MOUSE_EFFECTS, String(enabled));
    } catch (e) {
      console.warn('Failed to save mouse effects preference to LocalStorage', e);
    }
  }

  public static getUserToken(): string | null {
    try {
      return localStorage.getItem(STORAGE_KEYS.USER_TOKEN);
    } catch {
      return null;
    }
  }

  public static saveUserToken(token: string): void {
    try {
      localStorage.setItem(STORAGE_KEYS.USER_TOKEN, token);
    } catch (e) {
      console.warn('Failed to save user token to LocalStorage', e);
    }
  }

  public static removeUserToken(): void {
    try {
      localStorage.removeItem(STORAGE_KEYS.USER_TOKEN);
    } catch (e) {
      console.warn('Failed to remove user token from LocalStorage', e);
    }
  }
}
