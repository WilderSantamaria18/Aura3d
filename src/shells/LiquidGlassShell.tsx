import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { io as createSocketClient } from 'socket.io-client';
import { useShallow } from 'zustand/react/shallow';
import '../styles/liquidLyrics.css';
import '../styles/mochyLiquidGlass.css';
import { TrackActionSheet } from '../components/UI/TrackActionSheet';
import { MochySidebarRail } from '../components/Mochy/MochySidebarRail';
import { MochyHomePage } from '../components/Mochy/MochyHomePage';
import { MochyRightPane } from '../components/Mochy/MochyRightPane';
import { MochyTopMiniBar } from '../components/Mochy/MochyTopMiniBar';
import { MochyPageTransition } from '../components/Mochy/MochyPageTransition';
import { resolveBackendBaseUrl } from '../services/desktopBridge';
import { scrobbleService, shouldScrobbleTrack } from '../services/scrobbleService';
import {
  useMochyStore,
  applyMochyEqToAudioEngine,
  type MochyGlassPreset,
} from '../components/Mochy/mochyStore';
import { usePlayerStore } from '../stores/playerStore';
import { useAudioPlayerActions } from '../hooks/useAudioPlayer';
import { useSpotifyActions } from '../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../utils/spotifyRouting';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function safeLazy<T extends React.ComponentType<any>>(
  loader: () => Promise<Record<string, unknown>>,
  namedExport?: string
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const mod = await loader();
    const candidate =
      (mod && typeof mod === 'object' && 'default' in mod ? mod.default : undefined) ??
      (namedExport && mod && typeof mod === 'object' ? mod[namedExport] : undefined) ??
      (mod && typeof mod === 'object'
        ? Object.values(mod).find(
          (v) => typeof v === 'function' || (typeof v === 'object' && v !== null && '$$typeof' in v)
        )
        : undefined);
    return { default: (candidate ?? (() => null)) as T };
  });
}

const LyricsSyncEditorModal = safeLazy(
  () => import('../components/Lyrics/LyricsSyncEditorModal'),
  'LyricsSyncEditorModal'
);
const MochyLibraryPage = safeLazy(() => import('../components/Mochy/MochyLibraryPage'), 'MochyLibraryPage');
const MochyDownloadsPage = safeLazy(() => import('../components/Mochy/MochyDownloadsPage'), 'MochyDownloadsPage');
const MochyCollectionView = safeLazy(() => import('../components/Mochy/MochyCollectionView'), 'MochyCollectionView');
const MochySearchPage = safeLazy(() => import('../components/Mochy/MochySearchPage'), 'MochySearchPage');
const MochyArtistPage = safeLazy(() => import('../components/Mochy/MochyArtistPage'), 'MochyArtistPage');
const MochyFullPlayer = safeLazy(() => import('../components/Mochy/MochyFullPlayer'), 'MochyFullPlayer');
const MochySettingsModal = safeLazy(() => import('../components/Mochy/MochySettingsModal'), 'MochySettingsModal');
const MochyProfileModal = safeLazy(() => import('../components/Mochy/MochyProfileModal'), 'MochyProfileModal');
const MochySongDetailsModal = safeLazy(() => import('../components/Mochy/MochySongDetailsModal'), 'MochySongDetailsModal');
const MochyPlaylistFormModal = safeLazy(() => import('../components/Mochy/MochyPlaylistFormModal'), 'MochyPlaylistFormModal');
const MochyRemoteModal = safeLazy(() => import('../components/Mochy/MochyRemoteModal'), 'MochyRemoteModal');

export interface LiquidGlassShellProps {
  hasStarted: boolean;
  shouldPauseGpuScene: boolean;
  isPowerSuspended: boolean;
  isVideoActive: boolean;
  hasActiveBackdropEffect: boolean;
  isSplitLyricsActive: boolean;
  isFullscreenOverlayOpen: boolean;
  shouldHideUI: boolean;
  isZenGhostMode: boolean;
  isDockHovered: boolean;
  setIsDockHovered: (hovered: boolean) => void;
}

const PRESET_TINTS: Record<MochyGlassPreset, { primary: string; secondary: string }> = {
  obsidian: { primary: '82, 114, 174', secondary: '116, 86, 168' },
  sapphire: { primary: '56, 130, 246', secondary: '34, 211, 238' },
  mercury: { primary: '168, 178, 196', secondary: '114, 126, 148' },
  aurora: { primary: '168, 85, 247', secondary: '34, 211, 238' },
  crystal: { primary: '96, 165, 250', secondary: '244, 114, 182' },
  solid: { primary: '0, 0, 0', secondary: '0, 0, 0' },
};

function parseCssColorToRgbTuple(color?: string | null): string | null {
  if (!color) return null;
  const trimmed = color.trim();
  const hexMatch = /^#([0-9a-f]{6})$/i.exec(trimmed);
  if (hexMatch) {
    const n = parseInt(hexMatch[1], 16);
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  }
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(trimmed);
  if (rgbMatch) {
    return `${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}`;
  }
  return null;
}

/**
 * LiquidGlassShell — Base 1:1 de `ryukeicii/Mochy-Desktop` + Fase 2 Liquid Glass (Bloque 1 activo):
 *   - Tokens `--lg-*` gobernados por `glassPreset`, `glassIntensity` y `effectiveTier` (`high|medium|eco`)
 *   - Lienzo ambiental reactivo de mínimo costo detrás del marco Bento
 */
export const LiquidGlassShell: React.FC<LiquidGlassShellProps> = React.memo(
  ({ hasStarted, shouldPauseGpuScene, isPowerSuspended }) => {
    const {
      tab,
      collectionRoute,
      artistRoute,
      lyricsEditorOpen,
      setLyricsEditorOpen,
      songDetailsTrack,
      setSongDetailsTrack,
      playlistFormOpen,
      setPlaylistFormOpen,
      remoteModalOpen,
      setRemoteModalOpen,
      fullPlayerOpen,
      glassPreset,
      glassIntensity,
      glassBlurPx,
      glassTransparency,
      glassVibrancy,
      glassSpecularRim,
      ambientCoverTint,
      accentMode,
      customAccentHex,
      compactDensity,
      pauseWhenMuted,
      eqEnabled,
      eqAutoPreamp,
      eqPreampDb,
      eqGains,
      saveLastState,
      keepShuffleOn,
      coverRounding,
      animatedAmbientBackdrop,
      animationsEnabled,
      blurEnabled,
      backgroundRestriction,
    } = useMochyStore(
      useShallow((s) => ({
        tab: s.tab,
        collectionRoute: s.collectionRoute,
        artistRoute: s.artistRoute,
        lyricsEditorOpen: s.lyricsEditorOpen,
        setLyricsEditorOpen: s.setLyricsEditorOpen,
        songDetailsTrack: s.songDetailsTrack,
        setSongDetailsTrack: s.setSongDetailsTrack,
        playlistFormOpen: s.playlistFormOpen,
        setPlaylistFormOpen: s.setPlaylistFormOpen,
        remoteModalOpen: s.remoteModalOpen,
        setRemoteModalOpen: s.setRemoteModalOpen,
        fullPlayerOpen: s.fullPlayerOpen,
        glassPreset: s.glassPreset,
        glassIntensity: s.glassIntensity,
        glassBlurPx: s.glassBlurPx,
        glassTransparency: s.glassTransparency,
        glassVibrancy: s.glassVibrancy,
        glassSpecularRim: s.glassSpecularRim,
        ambientCoverTint: s.ambientCoverTint,
        accentMode: s.accentMode,
        customAccentHex: s.customAccentHex,
        compactDensity: s.compactDensity,
        pauseWhenMuted: s.pauseWhenMuted,
        eqEnabled: s.eqEnabled,
        eqAutoPreamp: s.eqAutoPreamp,
        eqPreampDb: s.eqPreampDb,
        eqGains: s.eqGains,
        saveLastState: s.saveLastState,
        keepShuffleOn: s.keepShuffleOn,
        coverRounding: s.coverRounding,
        animatedAmbientBackdrop: s.animatedAmbientBackdrop,
        animationsEnabled: s.animationsEnabled,
        blurEnabled: s.blurEnabled,
        backgroundRestriction: s.backgroundRestriction,
      }))
    );

    const {
      effectiveTier,
      currentTrack,
      dominantColors,
      isMuted,
      isPlaying,
      isSpotifyConnected,
      shuffleMode,
      setShuffleMode,
      setCurrentTime,
    } = usePlayerStore(
      useShallow((s) => ({
        effectiveTier: s.effectiveTier,
        currentTrack: s.currentTrack,
        dominantColors: s.dominantColors,
        isMuted: s.isMuted,
        isPlaying: s.isPlaying,
        isSpotifyConnected: s.isSpotifyConnected,
        shuffleMode: s.shuffleMode,
        setShuffleMode: s.setShuffleMode,
        setCurrentTime: s.setCurrentTime,
      }))
    );
    const currentCoverUrl = currentTrack?.coverUrl || '';

    const { togglePlayPause, playNext, playPrevious, seek: engineSeek } = useAudioPlayerActions();
    const {
      togglePlayPause: spotifyToggle,
      playNext: spotifyNext,
      playPrevious: spotifyPrev,
      seek: spotifySeek,
    } = useSpotifyActions();
    const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });

    // Puente Socket.IO para Control Remoto LAN (`remote:desktop-command` / `remote:desktop-state`)
    const remoteActionsRef = useRef({
      spotifyActive,
      togglePlayPause,
      playNext,
      playPrevious,
      engineSeek,
      spotifyToggle,
      spotifyNext,
      spotifyPrev,
      spotifySeek,
    });
    useEffect(() => {
      remoteActionsRef.current = {
        spotifyActive,
        togglePlayPause,
        playNext,
        playPrevious,
        engineSeek,
        spotifyToggle,
        spotifyNext,
        spotifyPrev,
        spotifySeek,
      };
    });

    useEffect(() => {
      const base = resolveBackendBaseUrl();
      if (!base) return;
      const socket = createSocketClient(base, {
        transports: ['websocket', 'polling'],
        reconnectionAttempts: 4,
      });

      const pushState = () => {
        const st = usePlayerStore.getState();
        socket.emit('remote:desktop-state', {
          title: st.currentTrack?.title || 'Sin reproducción',
          artist: st.currentTrack?.artist || 'Auralis Studio',
          coverUrl: st.currentTrack?.coverUrl || '',
          isPlaying: st.isPlaying,
          currentTime: st.currentTime || 0,
          duration: st.duration || st.currentTrack?.duration || 0,
          volume: st.volume,
        });
      };

      socket.on('connect', pushState);
      socket.on('remote:desktop-command', (cmd: { action?: string; value?: number }) => {
        const a = remoteActionsRef.current;
        if (!cmd?.action) return;
        if (cmd.action === 'toggle') {
          if (a.spotifyActive) void a.spotifyToggle();
          else a.togglePlayPause();
        } else if (cmd.action === 'next') {
          if (a.spotifyActive) void a.spotifyNext();
          else a.playNext();
        } else if (cmd.action === 'prev') {
          if (a.spotifyActive) void a.spotifyPrev();
          else a.playPrevious();
        } else if (cmd.action === 'seek' && typeof cmd.value === 'number') {
          if (a.spotifyActive) void a.spotifySeek(Math.round(cmd.value * 1000));
          else a.engineSeek(cmd.value);
        } else if (cmd.action === 'volume' && typeof cmd.value === 'number') {
          usePlayerStore.getState().setVolume(Math.max(0, Math.min(1, cmd.value)));
        }
      });

      const timer = window.setInterval(pushState, 1500);
      return () => {
        window.clearInterval(timer);
        socket.disconnect();
      };
    }, []);

    // Scrobbling automático (ListenBrainz) al cruzar >=50% o 240s de reproducción
    const scrobbledTrackKeyRef = useRef<string>('');
    useEffect(() => {
      if (!currentTrack?.id || !isPlaying) return;
      const trackKey = `${currentTrack.id}:${currentTrack.title}`;
      void scrobbleService.submitListen(currentTrack, 'playing_now');
      const timer = window.setInterval(() => {
        if (scrobbledTrackKeyRef.current === trackKey) return;
        const st = usePlayerStore.getState();
        const dur = st.duration > 0 ? st.duration : currentTrack.duration || 0;
        if (st.isPlaying && shouldScrobbleTrack(st.currentTime, dur)) {
          scrobbledTrackKeyRef.current = trackKey;
          void scrobbleService.submitListen(currentTrack, 'single');
        }
      }, 4000);
      return () => window.clearInterval(timer);
    }, [currentTrack, isPlaying]);

    // Ecualizador de 6 bandas Mochy + Auto-Preamp aplicado en vivo sobre Web Audio
    useEffect(() => {
      applyMochyEqToAudioEngine({ eqEnabled, eqAutoPreamp, eqPreampDb, eqGains });
    }, [eqEnabled, eqAutoPreamp, eqPreampDb, eqGains]);

    // Mantener aleatorio activo entre sesiones (`keepShuffleOn`)
    useEffect(() => {
      if (!keepShuffleOn) return;
      try {
        const saved = localStorage.getItem('aura3d_mochy_keep_shuffle_mode');
        if ((saved === 'on' || saved === 'smart') && usePlayerStore.getState().shuffleMode === 'off') {
          setShuffleMode(saved);
        }
      } catch {
        /* ignorar */
      }
    }, [keepShuffleOn, setShuffleMode]);

    useEffect(() => {
      try {
        if (keepShuffleOn) {
          localStorage.setItem('aura3d_mochy_keep_shuffle_mode', shuffleMode);
        } else {
          localStorage.removeItem('aura3d_mochy_keep_shuffle_mode');
        }
      } catch {
        /* ignorar */
      }
    }, [keepShuffleOn, shuffleMode]);

    // Guardar último estado de reproducción (`saveLastState`)
    useEffect(() => {
      if (!saveLastState) {
        try {
          localStorage.removeItem('aura3d_mochy_last_pos_v1');
        } catch {
          /* ignorar */
        }
        return;
      }
      try {
        const raw = localStorage.getItem('aura3d_mochy_last_pos_v1');
        if (raw) {
          const parsed = JSON.parse(raw) as { trackId?: string; time?: number };
          const cur = usePlayerStore.getState().currentTrack;
          if (
            cur &&
            parsed.trackId === cur.id &&
            typeof parsed.time === 'number' &&
            parsed.time > 3 &&
            usePlayerStore.getState().currentTime < 1
          ) {
            setCurrentTime(parsed.time);
          }
        }
      } catch {
        /* ignorar */
      }
    }, [saveLastState, setCurrentTime]);

    useEffect(() => {
      if (!saveLastState) return;
      const persistNow = () => {
        const st = usePlayerStore.getState();
        if (!st.currentTrack?.id) return;
        try {
          localStorage.setItem(
            'aura3d_mochy_last_pos_v1',
            JSON.stringify({
              trackId: st.currentTrack.id,
              time: Math.floor(st.currentTime || 0),
            })
          );
        } catch {
          /* ignorar */
        }
      };
      const timer = isPlaying ? window.setInterval(persistNow, 4000) : null;
      window.addEventListener('beforeunload', persistNow);
      return () => {
        if (timer !== null) window.clearInterval(timer);
        window.removeEventListener('beforeunload', persistNow);
        persistNow();
      };
    }, [saveLastState, isPlaying, currentTrack?.id]);

    // Pausar automáticamente al silenciar (opción de Audio Lab estilo Mochy)
    useEffect(() => {
      if (!pauseWhenMuted || !isMuted || !isPlaying) return;
      if (spotifyActive) void spotifyToggle();
      else togglePlayPause();
    }, [pauseWhenMuted, isMuted, isPlaying, spotifyActive, spotifyToggle, togglePlayPause]);

    const [coverRgb, setCoverRgb] = useState<{ primary: string; secondary: string } | null>(null);
    const settingsOpen = useMochyStore((s) => s.settingsOpen);
  const isProfileModalOpen = usePlayerStore((s) => s.isProfileModalOpen);
  const [fullPlayerEverOpened, setFullPlayerEverOpened] = useState(fullPlayerOpen);
  if (fullPlayerOpen && !fullPlayerEverOpened) {
    setFullPlayerEverOpened(true);
  }
  const [tabHidden, setTabHidden] = useState(
      () => typeof document !== 'undefined' && document.hidden
    );

    useEffect(() => {
      const onVis = () => setTabHidden(document.hidden);
      document.addEventListener('visibilitychange', onVis);
      return () => document.removeEventListener('visibilitychange', onVis);
    }, []);

    // Extracción ultra-ligera (canvas 4x4) de tinte reactivo de portada para el lienzo ambiental
    useEffect(() => {
      if (!ambientCoverTint || glassPreset === 'solid' || !currentCoverUrl) {
        setCoverRgb(null);
        return;
      }

      const p = parseCssColorToRgbTuple(dominantColors?.primary);
      const s = parseCssColorToRgbTuple(dominantColors?.secondary);
      if (p && s) {
        setCoverRgb({ primary: p, secondary: s });
        return;
      }

      let cancelled = false;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        if (cancelled) return;
        try {
          const c = document.createElement('canvas');
          c.width = 4;
          c.height = 4;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(img, 0, 0, 4, 4);
          const d = ctx.getImageData(0, 0, 4, 4).data;
          // Tomar dos regiones distintas de la portada (esquina superior-izquierda y centro-inferior)
          const boost = (idx: number) => {
            const r = d[idx] / 255;
            const g = d[idx + 1] / 255;
            const b = d[idx + 2] / 255;
            const avg = (r + g + b) / 3;
            const nr = Math.round(Math.min(1, Math.max(0.12, avg + (r - avg) * 1.45)) * 255);
            const ng = Math.round(Math.min(1, Math.max(0.12, avg + (g - avg) * 1.45)) * 255);
            const nb = Math.round(Math.min(1, Math.max(0.12, avg + (b - avg) * 1.45)) * 255);
            return `${nr}, ${ng}, ${nb}`;
          };
          setCoverRgb({ primary: boost(0), secondary: boost(10 * 4) });
        } catch {
          setCoverRgb(null);
        }
      };
      img.onerror = () => {
        if (!cancelled) setCoverRgb(null);
      };
      img.src = currentCoverUrl;
      return () => {
        cancelled = true;
      };
    }, [ambientCoverTint, glassPreset, currentCoverUrl, dominantColors?.primary, dominantColors?.secondary]);

    const tintStyle = useMemo(() => {
      const base = PRESET_TINTS[glassPreset];
      const customRgb = accentMode === 'custom' ? parseCssColorToRgbTuple(customAccentHex) : null;
      const chosen = customRgb
        ? { primary: customRgb, secondary: base.secondary }
        : ambientCoverTint && coverRgb
          ? coverRgb
          : base;
      const coverRadiusPx =
        coverRounding === 'sharp' ? '6px' : coverRounding === 'soft' ? '18px' : '12px';
      const intensityOffset =
        glassIntensity === 'subtle' ? 0.08 : glassIntensity === 'deep' ? -0.08 : 0;
      const computedAlpha = Math.max(
        0.24,
        Math.min(0.88, 0.86 - (glassTransparency / 100) * 0.56 + intensityOffset)
      );
      const liveGlassOverrides: Record<string, string> =
        glassPreset !== 'solid' && effectiveTier !== 'eco' && blurEnabled
          ? {
            '--lg-panel-alpha': computedAlpha.toFixed(3),
            '--lg-blur-panel': `${glassBlurPx}px`,
            '--lg-blur-modal': `${Math.min(52, glassBlurPx + 6)}px`,
          }
          : {};
      return {
        '--lg-tint-primary': chosen.primary,
        '--lg-tint-secondary': chosen.secondary,
        '--lg-accent': accentMode === 'custom' ? customAccentHex : '#e4e4e7',
        '--lg-accent-rgb': customRgb || '228, 228, 231',
        '--lg-cover-radius': coverRadiusPx,
        ...liveGlassOverrides,
      } as React.CSSProperties;
    }, [
      glassPreset,
      glassIntensity,
      glassBlurPx,
      glassTransparency,
      effectiveTier,
      blurEnabled,
      ambientCoverTint,
      coverRgb,
      coverRounding,
      accentMode,
      customAccentHex,
    ]);

    const rootElRef = useRef<HTMLDivElement>(null);
    const mainScrollRef = useRef<HTMLElement>(null);
    const scrollFreezeTimerRef = useRef<number | null>(null);

    const routeKey = artistRoute
      ? `artist:${artistRoute.name}`
      : collectionRoute
        ? `col:${collectionRoute.kind}:${collectionRoute.id}`
        : `tab:${tab}`;

    useEffect(() => {
      if (mainScrollRef.current) {
        mainScrollRef.current.scrollTop = 0;
      }
    }, [routeKey]);

    // Auto-contraer la barra lateral al estrechar la ventana por debajo de 1080px
    const prevWidthRef = useRef<number>(typeof window !== 'undefined' ? window.innerWidth : 1280);
    useEffect(() => {
      if (typeof window === 'undefined') return;
      let timer: number | null = null;
      const onResize = () => {
        if (timer !== null) window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          const w = window.innerWidth;
          if (prevWidthRef.current >= 1080 && w < 1080) {
            useMochyStore.getState().setSidebarExpanded(false);
          }
          prevWidthRef.current = w;
        }, 100);
      };
      if (window.innerWidth < 1080) {
        useMochyStore.getState().setSidebarExpanded(false);
      }
      window.addEventListener('resize', onResize, { passive: true });
      return () => {
        if (timer !== null) window.clearTimeout(timer);
        window.removeEventListener('resize', onResize);
      };
    }, []);

    const handleMainScroll = () => {
      const root = rootElRef.current;
      if (!root) return;
      if (root.getAttribute('data-lg-scrolling') !== 'true') {
        root.setAttribute('data-lg-scrolling', 'true');
      }
      if (scrollFreezeTimerRef.current !== null) {
        window.clearTimeout(scrollFreezeTimerRef.current);
      }
      scrollFreezeTimerRef.current = window.setTimeout(() => {
        scrollFreezeTimerRef.current = null;
        rootElRef.current?.removeAttribute('data-lg-scrolling');
      }, 140);
    };

    if (!hasStarted) return null;

    const pauseAmbient =
      !animatedAmbientBackdrop ||
      !animationsEnabled ||
      (backgroundRestriction && tabHidden) ||
      fullPlayerOpen ||
      shouldPauseGpuScene ||
      isPowerSuspended;

    return (
      <>
        <div
          ref={rootElRef}
          data-lg-preset={glassPreset}
          data-lg-intensity={glassIntensity}
          data-lg-tier={effectiveTier}
          data-lg-blur={blurEnabled ? 'true' : 'false'}
          data-lg-animations={animationsEnabled ? 'true' : 'false'}
          data-lg-vibrancy={glassVibrancy}
          data-lg-rim={glassSpecularRim ? 'true' : 'false'}
          data-lg-accent-mode={accentMode}
          data-lg-compact={compactDensity ? 'true' : 'false'}
          data-lg-paused={pauseAmbient ? 'true' : 'false'}
          style={tintStyle}
          className="mochy-lg-root fixed inset-0 z-30 p-[clamp(6px,0.75vw,12px)] flex flex-col gap-[clamp(6px,0.75vw,12px)] overflow-hidden text-white font-sans"
        >
          {/* Fase 2 Bloque 1: Lienzo ambiental reactivo detrás del marco Bento */}
          <div aria-hidden="true" className="lg-ambient-canvas">
            <div className="lg-ambient-orb lg-ambient-orb-a" />
            <div className="lg-ambient-orb lg-ambient-orb-b" />
          </div>

          {/* Fila superior Bento: Rail Izquierdo + Página Central + Panel Derecho (fluido) */}
          <div className="relative z-10 flex-1 min-h-0 w-full flex gap-[clamp(6px,0.75vw,12px)] overflow-hidden">
            <MochySidebarRail />

            {/* Panel Central Liquid Glass (`.lg-panel`, radio 12px exacto de Mochy) */}
            <div className="lg-panel relative flex-1 min-w-0 h-full rounded-[12px] overflow-hidden flex flex-col">
              {/* Reproductor minimalista superior + difuminado progresivo al salir de Letras */}
              <MochyTopMiniBar />

              <main
                ref={mainScrollRef}
                onScroll={handleMainScroll}
                className="flex-1 min-h-0 w-full overflow-y-auto liquid-glass-scrollbar pt-[42px]"
              >
                <MochyPageTransition routeKey={routeKey} enabled={animationsEnabled}>
                  <Suspense fallback={null}>
                  {artistRoute ? (
                    <MochyArtistPage artistName={artistRoute.name} initialImage={artistRoute.imageUrl} />
                  ) : collectionRoute ? (
                    <MochyCollectionView route={collectionRoute} />
                  ) : tab === 'home' ? (
                    <MochyHomePage />
                  ) : tab === 'search' ? (
                    <MochySearchPage />
                  ) : tab === 'library' ? (
                    <MochyLibraryPage key="library" initialFilter="all" />
                  ) : tab === 'downloads' ? (
                    <MochyDownloadsPage />
                  ) : (
                    <MochyLibraryPage key="local" initialFilter="local" />
                  )}
                  </Suspense>
                </MochyPageTransition>
              </main>
            </div>

            {/* Panel Derecho Dual (`RIGHT_PANE_W: 328px` — Cola + Letras 1:1) */}
            <MochyRightPane />
          </div>
        </div>

        {/* Reproductor Completo (`player.rs` + `player_square.rs` + `ambient.agsl`/`warp.agsl`) */}
        <Suspense fallback={null}>
          {fullPlayerEverOpened && <MochyFullPlayer />}

        {/* Modal de Ajustes (`shell/settings.rs`) */}
        {settingsOpen && <MochySettingsModal />}

        {/* Modal de Perfil Liquid Glass (con avatar YouTube/Spotify proxied) */}
        {isProfileModalOpen && <MochyProfileModal />}

        {/* Modal Detalles de Canción (`song_details.rs`) */}
        {songDetailsTrack && (
          <MochySongDetailsModal
            track={songDetailsTrack}
            onClose={() => setSongDetailsTrack(null)}
          />
        )}

        {/* Modal Crear Playlist (`playlist_form.rs`) */}
        {playlistFormOpen && (
          <MochyPlaylistFormModal onClose={() => setPlaylistFormOpen(false)} />
        )}

        {/* Modal Control Remoto LAN (`remote.rs`) */}
        {remoteModalOpen && (
          <MochyRemoteModal onClose={() => setRemoteModalOpen(false)} />
        )}
        </Suspense>

        <TrackActionSheet />
        <Suspense fallback={null}>
          {lyricsEditorOpen && (
            <LyricsSyncEditorModal
              isOpen={lyricsEditorOpen}
              onClose={() => setLyricsEditorOpen(false)}
            />
          )}
        </Suspense>
      </>
    );
  }
);

LiquidGlassShell.displayName = 'LiquidGlassShell';
export default LiquidGlassShell;
