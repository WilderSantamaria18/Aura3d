import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Check,
  ChevronDown,
  Clock,
  Eye,
  Film,
  Loader2,
  Minimize2,
  Minus,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { usePlaybackClockStore } from '../../stores/playbackClockStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useLyrics } from '../../hooks/useLyrics';
import { useLyricSync } from '../../hooks/useLyricSync';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { CrossfadeCover } from '../Player/CrossfadeCover';
import { MochyAnimatedCover } from '../Mochy/MochyAnimatedCover';
import { SharedInlineYouTubeVideo } from '../Player/SharedInlineYouTubeVideo';
import { useResolvedArtwork } from '../../services/artworkResolverCache';
import { fetchSimilarTracksForSeed } from '../../services/linerRadioService';
import { openLinerArtistPage } from './LinerArtistPage';
import { LinerCoverBackdrop } from './LinerCoverBackdrop';
import { linerAccentService } from '../../services/linerAccentService';
import { useVideoButtonReveal } from '../../services/videoButtonReveal';
import { positionClock } from '../../services/playbackClock';
import { hasFramelessWindowControls } from '../../services/desktopBridge';
import { lyricsOutputDelayService } from '../../services/lyricsOutputDelayService';
import { romanizeLine } from '../../services/romanizationService';
import { translateLyricLines } from '../../services/lyricsTranslationService';
import {
  ActiveSyllableWaveLine,
  HANDS_OFF_MS,
  InterludeDots,
  SCROLL_FOLLOW_TAU_SEC,
  computeProgressiveLyricStyle,
  isDuplicateInterludeLine,
  isInterludeLine,
  shouldShowLeadingInterlude,
  shouldShowTrailingInterlude,
  splitBackingVocals,
} from '../Lyrics/SyllableWaveLine';
import { LinerLyricsProviderMenu } from './LinerLyricsProviderMenu';
import type { EnhancedLyricLine } from '../../types/lyrics';

const EMPTY_LINES: EnhancedLyricLine[] = [];

const LyricsSyncEditorModal = lazy(() =>
  import('../Lyrics/LyricsSyncEditorModal').then((m) => ({ default: m.LyricsSyncEditorModal }))
);

type LinerLyricTransitionId = 'smooth' | 'apple' | 'elastic' | 'dynamic';
const LINER_LYRIC_TRANSITIONS: ReadonlyArray<{
  id: LinerLyricTransitionId;
  label: string;
  timing: string;
  activeScale: number;
  inactiveScale: number;
  inactiveBlur: number;
  activeShiftX: number;
}> = [
    { id: 'smooth', label: 'Suave', timing: 'cubic-bezier(0.22,1,0.36,1)', activeScale: 1.03, inactiveScale: 0.97, inactiveBlur: 0.6, activeShiftX: 0 },
    { id: 'apple', label: 'Apple Sing', timing: 'cubic-bezier(0.16,1,0.3,1)', activeScale: 1.06, inactiveScale: 0.94, inactiveBlur: 1.4, activeShiftX: 6 },
    { id: 'elastic', label: 'Elástica', timing: 'cubic-bezier(0.34,1.56,0.64,1)', activeScale: 1.07, inactiveScale: 0.95, inactiveBlur: 0.8, activeShiftX: 4 },
    { id: 'dynamic', label: 'Dinámica', timing: 'cubic-bezier(0.2,0.9,0.2,1)', activeScale: 1.05, inactiveScale: 0.92, inactiveBlur: 1.8, activeShiftX: 10 },
  ];
const LINER_LYRIC_TRANSITION_KEY = 'aura3d_liner_lyric_transition_v1';

function fmtStageTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function toggleLinerFullscreen(): void {
  if (typeof window === 'undefined') return;
  useAestheticStore.getState().setSpotifyHubOpen(false);
  useAestheticStore.getState().setCollectionOpen(false);
  window.dispatchEvent(new CustomEvent('aura:liner-toggle-fullscreen'));
}

/**
 * LinerStageView — Visualizador y escenario exclusivo del modo Liner Minimal
 * (portado 1:1 de `tryliner/desktop`: `FullscreenPlayer` + `FullscreenTransportControls` + `DynamicBlurBackground`).
 */
const LinerStageTimeline: React.FC<{
  fallbackDuration: number;
  spotifyActive: boolean;
  spotifySeek: (ms: number) => void;
  engineSeek: (sec: number) => void;
}> = React.memo(({ fallbackDuration, spotifyActive, spotifySeek, engineSeek }) => {
  const currentTime = usePlaybackClockStore((s) => s.currentTime);
  const storeDuration = usePlaybackClockStore((s) => s.duration);
  const duration = storeDuration > 0 ? storeDuration : fallbackDuration;
  return (
    <div className="w-full space-y-1">
      <div
        role="slider"
        aria-label="Progreso en pantalla completa"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration || 0)}
        aria-valuenow={Math.round(currentTime || 0)}
        tabIndex={0}
        onClick={(e) => {
          if (!duration) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const r = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
          const sec = r * duration;
          positionClock.syncSeconds(sec, usePlayerStore.getState().isPlaying);
          usePlayerStore.getState().setCurrentTime(sec);
          if (spotifyActive) spotifySeek(Math.round(sec * 1000));
          else engineSeek(sec);
        }}
        className="group relative h-[14px] flex items-center cursor-pointer"
      >
        <div className="w-full h-[3.5px] group-hover:h-[5px] rounded-full bg-white/[0.18] overflow-hidden transition-[height] duration-150">
          <div
            className="h-full w-full origin-left rounded-full"
            style={{
              transform: `scaleX(${duration > 0 ? Math.min(1, currentTime / duration) : 0})`,
              backgroundColor: 'var(--liner-accent-brand, #dcf4ca)',
            }}
          />
        </div>
      </div>
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-white/45">
        <span>{fmtStageTime(currentTime)}</span>
        <span>{fmtStageTime(duration)}</span>
      </div>
    </div>
  );
});
LinerStageTimeline.displayName = 'LinerStageTimeline';

export const LinerStageView: React.FC = React.memo(() => {
  const {
    currentTrack,
    isPlaying,
    isShuffled,
    repeatMode,
    isSpotifyConnected,
    lyricsOffset,
    lyricsAutoScroll,
    favorites,
    isSidebarOpen,
    effectiveTier,
    setLyricsOffset,
    toggleFavorite,
    toggleShuffle,
    setRepeatMode,
    setQueue,
    setSidebarOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      isShuffled: s.isShuffled,
      repeatMode: s.repeatMode,
      isSpotifyConnected: s.isSpotifyConnected,
      lyricsOffset: s.lyricsOffset,
      lyricsAutoScroll: s.lyricsAutoScroll,
      favorites: s.favorites,
      isSidebarOpen: s.isSidebarOpen,
      effectiveTier: s.effectiveTier,
      setLyricsOffset: s.setLyricsOffset,
      toggleFavorite: s.toggleFavorite,
      toggleShuffle: s.toggleShuffle,
      setRepeatMode: s.setRepeatMode,
      setQueue: s.setQueue,
      setSidebarOpen: s.setSidebarOpen,
    }))
  );

  const isFav = Boolean(currentTrack && favorites.some((f) => f.id === currentTrack.id));
  const {
    lyricsData,
    isLoading,
    lyricsSource,
    preferredProvider,
    probeSources,
    selectLyricsCandidate,
    resetToAutoProvider,
    retry,
  } = useLyrics();
  const {
    seek: engineSeek,
    togglePlayPause: engineTogglePlay,
    playNext: engineNext,
    playPrevious: enginePrev,
  } = useAudioPlayerActions();
  const {
    seek: spotifySeek,
    togglePlayPause: spotifyTogglePlay,
    playNext: spotifyNext,
    playPrevious: spotifyPrev,
    setSpotifyShuffle,
    setSpotifyRepeat,
  } = useSpotifyActions();
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });

  const [showInlineVideo, setShowInlineVideo] = useState(false);
  const [loadingMix, setLoadingMix] = useState(false);
  const [syncEditorOpen, setSyncEditorOpen] = useState(false);
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const [handsOff, setHandsOff] = useState(false);
  const [syncMode, setSyncMode] = useState<'auto' | 'line'>('auto');
  const [romanize, setRomanize] = useState(false);
  const [translate, setTranslate] = useState(false);
  const [targetLang, setTargetLang] = useState<'es' | 'en' | 'pt'>('es');
  const [romanizedLines, setRomanizedLines] = useState<string[]>([]);
  const [translatedLines, setTranslatedLines] = useState<string[]>([]);
  const deviceDelaySec = useSyncExternalStore(
    (cb) => lyricsOutputDelayService.subscribe(cb),
    () => lyricsOutputDelayService.getOffsetForDevice(),
    () => 0
  );
  const [lyricTransitionId, setLyricTransitionId] = useState<LinerLyricTransitionId>(() => {
    try {
      const saved = localStorage.getItem(LINER_LYRIC_TRANSITION_KEY) as LinerLyricTransitionId | null;
      if (saved && LINER_LYRIC_TRANSITIONS.some((t) => t.id === saved)) return saved;
    } catch {
      /* ignorar */
    }
    return 'apple';
  });
  const activeLyricTransition = useMemo(
    () => LINER_LYRIC_TRANSITIONS.find((t) => t.id === lyricTransitionId) || LINER_LYRIC_TRANSITIONS[0],
    [lyricTransitionId]
  );
  const cycleLyricTransition = useCallback(() => {
    setLyricTransitionId((prev) => {
      const idx = LINER_LYRIC_TRANSITIONS.findIndex((t) => t.id === prev);
      const next = LINER_LYRIC_TRANSITIONS[(idx + 1) % LINER_LYRIC_TRANSITIONS.length].id;
      try {
        localStorage.setItem(LINER_LYRIC_TRANSITION_KEY, next);
      } catch {
        /* ignorar */
      }
      return next;
    });
  }, []);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [manualControlsHidden, setManualControlsHidden] = useState(false);
  const [idleControlsHidden, setIdleControlsHidden] = useState(false);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const handsOffTimerRef = useRef<number | null>(null);
  const scrollTargetRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number>(0);
  const idleTimerRef = useRef<number | null>(null);
  const manualVideoOverrideRef = useRef<boolean>(false);
  const syncRoots = useMemo(() => [scrollerRef], []);

  const autoVideoTransition3s = useSyncExternalStore(
    (cb) => linerAccentService.subscribe(cb),
    () => linerAccentService.get().autoVideoTransition3s,
    () => linerAccentService.get().autoVideoTransition3s
  );
  const appleMusicCanvas = useSyncExternalStore(
    (cb) => linerAccentService.subscribe(cb),
    () => linerAccentService.get().appleMusicCanvas,
    () => linerAccentService.get().appleMusicCanvas
  );

  const controlsHidden = manualControlsHidden || (isFullscreen && idleControlsHidden);

  // Sincronizar atributo `data-liner-fullscreen="1"` en `:root`
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (isFullscreen) {
      document.documentElement.setAttribute('data-liner-fullscreen', '1');
      document.documentElement.removeAttribute('data-liner-minimized');
    } else {
      document.documentElement.removeAttribute('data-liner-fullscreen');
      setIdleControlsHidden(false);
    }
    return () => {
      document.documentElement.removeAttribute('data-liner-fullscreen');
    };
  }, [isFullscreen]);

  // Escuchar eventos globales de Pantalla Completa / Teclas F, H, Escape
  useEffect(() => {
    const onToggleFs = () => setIsFullscreen((v) => !v);
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'Escape') {
        if (manualControlsHidden) setManualControlsHidden(false);
        else if (isFullscreen) setIsFullscreen(false);
      } else if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setManualControlsHidden((v) => !v);
      }
    };
    window.addEventListener('aura:liner-toggle-fullscreen', onToggleFs);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('aura:liner-toggle-fullscreen', onToggleFs);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen, manualControlsHidden]);

  // Auto-ocultado suave tras 3.5 s de inactividad en Pantalla Completa mientras suena música
  useEffect(() => {
    if (!isFullscreen || !isPlaying || manualControlsHidden) {
      setIdleControlsHidden(false);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      return;
    }
    const arm = () => {
      setIdleControlsHidden(false);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => setIdleControlsHidden(true), 3500);
    };
    arm();
    window.addEventListener('mousemove', arm, { passive: true });
    window.addEventListener('pointerdown', arm, { passive: true });
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      window.removeEventListener('mousemove', arm);
      window.removeEventListener('pointerdown', arm);
    };
  }, [isFullscreen, isPlaying, manualControlsHidden]);

  const lines = lyricsData.lines;
  const isSynced = Boolean(lyricsData.synced && lines.length > 0);
  const enhancedLines = (isSynced ? lines : EMPTY_LINES) as unknown as EnhancedLyricLine[];
  const { activeLineIndex } = useLyricSync(enhancedLines, syncRoots);
  const activeIdx = isSynced ? activeLineIndex : -1;

  const isYouTubeTrack = Boolean(
    currentTrack &&
    (currentTrack.sourceType === 'youtube' ||
      Boolean(currentTrack.youtubeId) ||
      currentTrack.id?.startsWith('yt_'))
  );
  const videoBtnReady = useVideoButtonReveal(currentTrack?.id, isYouTubeTrack);
  const inlineVideoActive = showInlineVideo && isYouTubeTrack;

  const resolvedArtwork = useResolvedArtwork(currentTrack);
  const coverUrl = resolvedArtwork.url;

  useEffect(() => {
    if (!romanize || lines.length === 0) {
      setRomanizedLines([]);
      return;
    }
    let alive = true;
    void Promise.all(
      lines.map((l) =>
        romanizeLine(l.text, 'romaji')
          .then((res) => (res.romanized && res.romanized.trim() !== l.text.trim() ? res.romanized : ''))
          .catch(() => '')
      )
    ).then((out) => {
      if (alive) setRomanizedLines(out);
    });
    return () => {
      alive = false;
    };
  }, [romanize, lines]);

  useEffect(() => {
    if (!translate || lines.length === 0) {
      setTranslatedLines([]);
      return;
    }
    const ctrl = new AbortController();
    void translateLyricLines(
      lines.map((l) => l.text),
      targetLang,
      ctrl.signal
    )
      .then((out) => {
        if (!ctrl.signal.aborted) setTranslatedLines(out);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setTranslatedLines([]);
      });
    return () => ctrl.abort();
  }, [translate, targetLang, lines]);

  useEffect(() => {
    return () => {
      if (handsOffTimerRef.current) window.clearTimeout(handsOffTimerRef.current);
      if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  // Persecución exponencial continua a 60 fps (igual que Mochy/Apple Sing) con handsOff al desplazarse
  useEffect(() => {
    if (!isSynced || !lyricsAutoScroll || activeIdx < 0 || handsOff) {
      if (scrollRafRef.current) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = 0;
      }
      return;
    }
    const container = scrollerRef.current;
    const el = lineRefs.current[activeIdx];
    if (!container || !el) return;

    const targetTop = Math.max(0, el.offsetTop - container.clientHeight * 0.42);
    scrollTargetRef.current = targetTop;

    if (Math.abs(targetTop - container.scrollTop) > container.clientHeight * 1.4) {
      container.scrollTop = targetTop;
      return;
    }

    if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
    let lastTs = performance.now();

    const tickScroll = (ts: number) => {
      const c = scrollerRef.current;
      const goal = scrollTargetRef.current;
      if (!c || goal === null) {
        scrollRafRef.current = 0;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.004, (ts - lastTs) / 1000));
      lastTs = ts;
      const diff = goal - c.scrollTop;
      if (Math.abs(diff) < 0.6) {
        c.scrollTop = goal;
        scrollRafRef.current = 0;
        return;
      }
      const alpha = 1 - Math.exp(-dt / SCROLL_FOLLOW_TAU_SEC);
      c.scrollTop = c.scrollTop + diff * alpha;
      scrollRafRef.current = window.requestAnimationFrame(tickScroll);
    };

    scrollRafRef.current = window.requestAnimationFrame(tickScroll);
  }, [activeIdx, isSynced, lyricsAutoScroll, handsOff]);

  const handleUserLyricsScroll = useCallback(() => {
    if (scrollRafRef.current) {
      window.cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = 0;
    }
    setHandsOff(true);
    if (handsOffTimerRef.current) window.clearTimeout(handsOffTimerRef.current);
    handsOffTimerRef.current = window.setTimeout(() => {
      setHandsOff(false);
    }, HANDS_OFF_MS);
  }, []);

  // Reiniciar scroll al cambiar de canción
  useEffect(() => {
    if (scrollerRef.current) {
      scrollerRef.current.scrollTop = 0;
    }
    setHandsOff(false);
    setProviderMenuOpen(false);
    manualVideoOverrideRef.current = false;
  }, [currentTrack?.id]);

  // Escuchar apertura directa de vídeo desde el Buscador detallado (`Ver vídeo`)
  useEffect(() => {
    const onOpenVideo = () => {
      manualVideoOverrideRef.current = true;
      setShowInlineVideo(true);
    };
    window.addEventListener('aura:liner-open-video', onOpenVideo);
    return () => window.removeEventListener('aura:liner-open-video', onOpenVideo);
  }, []);

  // Resincronizar portal de vídeo YouTube cuando se alterna vídeo inline
  useEffect(() => {
    if (!inlineVideoActive) return;
    const sync = () => window.dispatchEvent(new Event('aura:sync-yt-slot'));
    const t1 = window.setTimeout(sync, 60);
    const t2 = window.setTimeout(sync, 380);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [inlineVideoActive, currentTrack?.id]);

  const handleStartMix = useCallback(async () => {
    if (!currentTrack || loadingMix) return;
    setLoadingMix(true);
    try {
      const sim = await fetchSimilarTracksForSeed({
        youtubeId: currentTrack.youtubeId,
        title: currentTrack.title,
        artist: currentTrack.artist,
      });
      if (sim.length > 0) {
        setQueue([currentTrack, ...sim]);
        setSidebarOpen(true);
      }
    } finally {
      setLoadingMix(false);
    }
  }, [currentTrack, loadingMix, setQueue, setSidebarOpen]);

  const handleSeekLine = useCallback(
    (timeSec: number, lineIdx?: number) => {
      if (handsOffTimerRef.current) window.clearTimeout(handsOffTimerRef.current);
      setHandsOff(false);
      const totalOffset = (lyricsOffset || 0) + lyricsOutputDelayService.getOffsetForDevice();
      const target = Math.max(0, timeSec - totalOffset);
      positionClock.syncSeconds(target, usePlayerStore.getState().isPlaying);
      usePlayerStore.getState().setCurrentTime(target);
      if (typeof lineIdx === 'number') {
        scrollTargetRef.current = null;
      }
      if (spotifyActive) spotifySeek(Math.round(target * 1000));
      else engineSeek(target);
    },
    [lyricsOffset, spotifyActive, spotifySeek, engineSeek]
  );

  return (
    <div className="liner-page-enter liner-light-surface relative w-full h-full overflow-hidden bg-[#0a0a0a] text-white select-none flex flex-col">
      {/* 1. Fondo difuminado de la portada actual + Halo ambiental reactivo */}
      <LinerCoverBackdrop variant="stage" />

      {/* 1B. Isla superior centrada (`LyricsNotchControls`) */}
      {currentTrack && (
        <div
          className={`relative z-30 flex items-center justify-center pt-2.5 px-4 pointer-events-none transition-opacity duration-300 ${controlsHidden ? 'opacity-0' : 'opacity-100'
            }`}
        >
          <div className="relative pointer-events-auto inline-flex items-center gap-1 h-[30px] px-2 rounded-full bg-black/55 backdrop-blur-md border border-white/[0.08] text-[11.5px] text-white/75">
            <button
              type="button"
              onClick={() => setProviderMenuOpen((v) => !v)}
              aria-expanded={providerMenuOpen}
              title="Abrir selector de proveedores, desfase y sincronía"
              className="h-[22px] px-2 rounded-full hover:bg-white/[0.10] text-white/85 hover:text-white font-medium inline-flex items-center gap-1 transition-colors cursor-pointer bg-transparent border-0"
            >
              <span>{lyricsSource || (preferredProvider === 'auto' ? 'Letras Auto' : preferredProvider)}</span>
              <ChevronDown className={`w-3 h-3 opacity-70 transition-transform ${providerMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            <span className="h-3 w-px bg-white/15" />
            <button
              type="button"
              onClick={retry}
              title="Recargar letras"
              aria-label="Recargar letras"
              className="w-[22px] h-[22px] rounded-full hover:bg-white/[0.10] inline-flex items-center justify-center text-white/65 hover:text-white cursor-pointer bg-transparent border-0"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
            <span className="h-3 w-px bg-white/15" />
            <button
              type="button"
              onClick={cycleLyricTransition}
              title={`Transición de letras: ${activeLyricTransition.label} (pulsa para cambiar)`}
              className="h-[22px] px-2 rounded-full hover:bg-white/[0.10] text-white/80 hover:text-white font-medium inline-flex items-center gap-1 transition-colors cursor-pointer bg-transparent border-0"
            >
              <Sparkles className="w-3 h-3 text-[var(--liner-accent-brand,#dcf4ca)]" />
              <span>{activeLyricTransition.label}</span>
            </button>
            <span className="h-3 w-px bg-white/15" />
            <button
              type="button"
              onClick={() => setSyncEditorOpen(true)}
              title="Editar y sincronizar letras manualmente"
              aria-label="Editar letras"
              className="h-[22px] px-2 rounded-full hover:bg-white/[0.10] text-white/75 hover:text-white font-medium inline-flex items-center gap-1 transition-colors cursor-pointer bg-transparent border-0"
            >
              <Pencil className="w-3 h-3" />
              <span className="hidden sm:inline">Editar</span>
            </button>
            <span className="h-3 w-px bg-white/15" />
            <button
              type="button"
              onClick={() => setLyricsOffset(Math.round(((lyricsOffset || 0) - 0.1) * 10) / 10)}
              title="Retrasar letra -0.1s"
              aria-label="Retrasar letra 0.1 segundos"
              className="w-[22px] h-[22px] rounded-full hover:bg-white/[0.10] inline-flex items-center justify-center text-white/70 hover:text-white cursor-pointer bg-transparent border-0"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setLyricsOffset(0)}
              title="Clic para restablecer desfase a 0.0s (− retrasa · + adelanta)"
              className="h-[22px] px-1.5 rounded-full hover:bg-white/[0.10] inline-flex items-center gap-1 font-mono text-[11px] text-white/85 cursor-pointer bg-transparent border-0"
            >
              <Clock className="w-3 h-3 text-white/45" />
              <span>{`${(lyricsOffset || 0) > 0.01 ? '+' : ''}${(lyricsOffset || 0).toFixed(1)}s`}</span>
            </button>
            <button
              type="button"
              onClick={() => setLyricsOffset(Math.round(((lyricsOffset || 0) + 0.1) * 10) / 10)}
              title="Adelantar letra +0.1s"
              aria-label="Adelantar letra 0.1 segundos"
              className="w-[22px] h-[22px] rounded-full hover:bg-white/[0.10] inline-flex items-center justify-center text-white/70 hover:text-white cursor-pointer bg-transparent border-0"
            >
              <Plus className="w-3 h-3" />
            </button>

            {providerMenuOpen && (
              <LinerLyricsProviderMenu
                currentSource={lyricsSource || ''}
                preferredProvider={preferredProvider}
                lyricsOffset={lyricsOffset || 0}
                deviceDelaySec={deviceDelaySec}
                isSynced={isSynced}
                trackKey={currentTrack.id}
                syncMode={syncMode}
                romanize={romanize}
                translate={translate}
                targetLang={targetLang}
                onSetSyncMode={setSyncMode}
                onToggleRomanize={() => setRomanize((v) => !v)}
                onToggleTranslate={() => setTranslate((v) => !v)}
                onSetTargetLang={setTargetLang}
                probeSources={probeSources}
                onSelectCandidate={selectLyricsCandidate}
                onResetAuto={resetToAutoProvider}
                onAdjustOffset={(delta) =>
                  setLyricsOffset(Math.round(((lyricsOffset || 0) + delta) * 10) / 10)
                }
                onResetOffset={() => setLyricsOffset(0)}
                onRetry={retry}
                onOpenEditor={() => setSyncEditorOpen(true)}
                onClose={() => setProviderMenuOpen(false)}
              />
            )}
          </div>
        </div>
      )}

      {/* Botón discreto para restaurar controles cuando se ocultaron manualmente */}
      {manualControlsHidden && (
        <button
          type="button"
          onClick={() => setManualControlsHidden(false)}
          title="Mostrar controles (Tecla H o Esc)"
          className={`fixed top-3 ${hasFramelessWindowControls() ? 'right-[112px]' : 'right-3'
            } z-[82] h-[30px] px-3 rounded-full bg-black/45 hover:bg-black/75 border border-white/[0.10] text-white/65 hover:text-white text-[11.5px] inline-flex items-center gap-1.5 opacity-35 hover:opacity-100 transition-opacity cursor-pointer`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Controles</span>
        </button>
      )}

      {/* 2. Escenario principal estilo Liner (si Vídeo y Cola están activos a la vez, oculta letras para dar espacio al vídeo) */}
      {(() => {
        const hideLyricsForVideoQueue = inlineVideoActive && isSidebarOpen && !isFullscreen;
        return (
          <div
            className={`relative z-10 flex-1 min-h-0 w-full mx-auto px-6 md:px-10 py-4 md:py-6 grid items-center transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${hideLyricsForVideoQueue
                ? 'max-w-[920px] grid-cols-1 gap-6'
                : inlineVideoActive
                  ? 'max-w-[1440px] grid-cols-1 lg:grid-cols-[minmax(400px,48vw)_minmax(0,1fr)] gap-8 lg:gap-12'
                  : 'max-w-[1320px] grid-cols-1 lg:grid-cols-[minmax(300px,400px)_minmax(0,1fr)] gap-8 lg:gap-16'
              }`}
          >
            {/* Columna izquierda: Carátula 1:1 o Vídeo 16:9 proporcional a la pantalla */}
            <div
              className={`flex flex-col items-center ${hideLyricsForVideoQueue ? 'items-center' : 'lg:items-start'} gap-4 w-full mx-auto transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${hideLyricsForVideoQueue
                  ? 'max-w-[min(760px,100%)]'
                  : inlineVideoActive
                    ? 'max-w-[min(740px,52vw)]'
                    : 'max-w-[400px]'
                }`}
            >
              <div
                className={`relative w-full overflow-hidden bg-[#141414] ring-1 ring-white/[0.08] shadow-[0_28px_70px_-16px_rgba(0,0,0,0.88)] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${inlineVideoActive ? 'aspect-video rounded-[16px]' : 'aspect-square rounded-[14px]'
                  }`}
              >
                {/* Capa base: Portada con crossfade suave */}
                <div
                  className={`absolute inset-0 transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${inlineVideoActive ? 'opacity-0 pointer-events-none' : 'opacity-100'
                    }`}
                >
                  {appleMusicCanvas && !inlineVideoActive && currentTrack ? (
                    <MochyAnimatedCover
                      stillUrl={coverUrl}
                      title={currentTrack.title}
                      artist={currentTrack.artist}
                      album={currentTrack.album}
                      youtubeId={currentTrack.youtubeId}
                      spotifyId={
                        currentTrack.spotifyUri?.startsWith('spotify:track:')
                          ? currentTrack.spotifyUri.slice('spotify:track:'.length)
                          : undefined
                      }
                      platform={spotifyActive ? 'spotify' : currentTrack.youtubeId ? 'youtube' : 'local'}
                      forcedCanvasSource="apple-music-only"
                      enabled={appleMusicCanvas && !inlineVideoActive}
                      paused={!isPlaying || inlineVideoActive}
                      tier={effectiveTier}
                      alt={currentTrack.title || 'Portada animada'}
                      className="w-full h-full"
                      imgClassName="w-full h-full object-cover object-center"
                    />
                  ) : (
                    <CrossfadeCover
                      src={coverUrl}
                      alt={currentTrack?.title || 'Sin pista'}
                      youtubeId={currentTrack?.youtubeId}
                      className="w-full h-full object-cover"
                      fallbackIcon={
                        <div className="w-full h-full flex items-center justify-center">
                          <Music className="w-14 h-14 text-white/25" />
                        </div>
                      }
                    />
                  )}
                </div>

                {/* Capa vídeo: visualizador compartido 1:1 entre Liner y Mochy */}
                <SharedInlineYouTubeVideo
                  active={inlineVideoActive}
                  trackId={currentTrack?.id}
                  isIframePlayback={currentTrack?.isIframePlayback}
                  zIndex={isFullscreen ? 78 : 51}
                  borderRadius="16px"
                />
              </div>

              <div className="w-full flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 text-center lg:text-left">
                  <h1 className="m-0 text-[22px] font-[700] leading-tight tracking-tight text-white truncate">
                    {currentTrack?.title || 'Auralis Studio'}
                  </h1>
                  <button
                    type="button"
                    disabled={!currentTrack?.artist}
                    onClick={() =>
                      currentTrack?.artist && openLinerArtistPage(currentTrack.artist, coverUrl)
                    }
                    className="m-0 mt-1 text-[15px] font-[400] text-white/60 hover:text-white hover:underline truncate bg-transparent border-0 p-0 cursor-pointer disabled:cursor-default max-w-full block mx-auto lg:mx-0"
                  >
                    {currentTrack?.artist || 'Elige una canción desde el buscador o tu biblioteca'}
                  </button>
                </div>

                {currentTrack && !controlsHidden && (
                  <div className="shrink-0 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleFavorite(currentTrack)}
                      aria-pressed={isFav}
                      title={isFav ? 'En tus favoritos' : 'Añadir a favoritos'}
                      className={`inline-flex h-[34px] w-[34px] items-center justify-center rounded-[8px] transition-colors cursor-pointer ${isFav
                          ? 'bg-white/[0.14]'
                          : 'bg-white/[0.07] text-white/80 hover:bg-white/[0.14] hover:text-white'
                        }`}
                      style={isFav ? { color: 'var(--liner-accent-brand, #dcf4ca)' } : undefined}
                    >
                      {isFav ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      disabled={loadingMix}
                      onClick={() => void handleStartMix()}
                      title="Crear Mix de canciones similares en la cola"
                      className="inline-flex h-[34px] px-2.5 items-center gap-1.5 rounded-[8px] bg-white/[0.07] text-white/80 hover:bg-white/[0.14] hover:text-white text-[12.5px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {loadingMix ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Radio
                          className="w-3.5 h-3.5"
                          style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
                        />
                      )}
                      <span>Mix</span>
                    </button>
                    {isYouTubeTrack && (
                      <button
                        type="button"
                        disabled={!videoBtnReady}
                        onClick={() => {
                          if (!videoBtnReady) return;
                          manualVideoOverrideRef.current = true;
                          setShowInlineVideo((v) => !v);
                        }}
                        aria-pressed={inlineVideoActive}
                        title={inlineVideoActive ? 'Volver a portada' : 'Ver vídeo HD de YouTube'}
                        className={`inline-flex h-[34px] px-3 items-center gap-1.5 rounded-[8px] text-[12.5px] font-medium transition-all duration-500 ${!videoBtnReady
                            ? 'opacity-0 pointer-events-none scale-95'
                            : inlineVideoActive
                              ? 'opacity-100 scale-100 bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)] cursor-pointer'
                              : 'opacity-100 scale-100 bg-white/[0.07] text-white/80 hover:bg-white/[0.12] hover:text-white cursor-pointer'
                          }`}
                      >
                        <Film className="w-3.5 h-3.5" />
                        <span>{inlineVideoActive ? 'Portada' : 'Vídeo'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Controles de transporte 1:1 de `FullscreenTransportControls.tsx` + `FullscreenTimeline.tsx` en Pantalla Completa */}
              {isFullscreen && currentTrack && (
                <div
                  className={`w-full space-y-3 pt-1 transition-all duration-300 ${controlsHidden ? 'opacity-0 pointer-events-none translate-y-2' : 'opacity-100 translate-y-0'
                    }`}
                >
                  <LinerStageTimeline
                    fallbackDuration={currentTrack.duration || 0}
                    spotifyActive={spotifyActive}
                    spotifySeek={spotifySeek}
                    engineSeek={engineSeek}
                  />

                  <div className="flex w-full items-center justify-center gap-4">
                    <button
                      type="button"
                      onClick={() => {
                        const nextShuffled = !isShuffled;
                        toggleShuffle();
                        if (spotifyActive) void setSpotifyShuffle(nextShuffled);
                      }}
                      aria-label="Aleatorio"
                      aria-pressed={isShuffled}
                      className={`w-[36px] h-[36px] rounded-full inline-flex items-center justify-center bg-transparent border-0 cursor-pointer transition-all active:scale-95 ${isShuffled ? 'opacity-100' : 'opacity-55 hover:opacity-95 text-white'
                        }`}
                      style={isShuffled ? { color: 'var(--liner-accent-brand, #dcf4ca)' } : undefined}
                    >
                      <Shuffle className="w-[18px] h-[18px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (spotifyActive) void spotifyPrev();
                        else void enginePrev();
                      }}
                      aria-label="Anterior"
                      className="w-[38px] h-[38px] rounded-full inline-flex items-center justify-center text-white/85 hover:text-white bg-transparent border-0 cursor-pointer transition-all active:scale-95"
                    >
                      <SkipBack className="w-[21px] h-[21px] fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (spotifyActive) void spotifyTogglePlay();
                        else void engineTogglePlay();
                      }}
                      aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                      className="w-[46px] h-[46px] rounded-full inline-flex items-center justify-center cursor-pointer border-0 transition-transform active:scale-95 hover:opacity-95"
                      style={{
                        backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                        color: 'var(--liner-btn-primary-text, #10140d)',
                      }}
                    >
                      {isPlaying ? (
                        <Pause className="w-[20px] h-[20px] fill-current" />
                      ) : (
                        <Play className="w-[20px] h-[20px] fill-current translate-x-[1px]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (spotifyActive) void spotifyNext();
                        else void engineNext();
                      }}
                      aria-label="Siguiente"
                      className="w-[38px] h-[38px] rounded-full inline-flex items-center justify-center text-white/85 hover:text-white bg-transparent border-0 cursor-pointer transition-all active:scale-95"
                    >
                      <SkipForward className="w-[21px] h-[21px] fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next =
                          repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
                        setRepeatMode(next);
                        if (spotifyActive) void setSpotifyRepeat(next);
                      }}
                      aria-label="Repetir"
                      aria-pressed={repeatMode !== 'off'}
                      className={`w-[36px] h-[36px] rounded-full inline-flex items-center justify-center bg-transparent border-0 cursor-pointer transition-all active:scale-95 ${repeatMode !== 'off' ? 'opacity-100' : 'opacity-55 hover:opacity-95 text-white'
                        }`}
                      style={
                        repeatMode !== 'off' ? { color: 'var(--liner-accent-brand, #dcf4ca)' } : undefined
                      }
                    >
                      {repeatMode === 'one' ? (
                        <Repeat1 className="w-[18px] h-[18px]" />
                      ) : (
                        <Repeat className="w-[18px] h-[18px]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsFullscreen(false)}
                      title="Salir de pantalla completa (Esc)"
                      aria-label="Salir de pantalla completa"
                      className="w-[36px] h-[36px] rounded-full inline-flex items-center justify-center bg-white/[0.08] hover:bg-white/[0.16] text-white/80 hover:text-white border-0 cursor-pointer transition-all active:scale-95"
                    >
                      <Minimize2 className="w-[16px] h-[16px]" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Columna derecha: Letras sincronizadas estilo Liner (se oculta automáticamente si Vídeo + Cola están abiertos) */}
            {!hideLyricsForVideoQueue && (
              <div
                className={`relative w-full max-w-[700px] ${isFullscreen ? 'h-[min(82vh,820px)]' : 'h-[min(78vh,740px)]'
                  } min-h-[280px] flex flex-col justify-center`}
              >
                {isLoading ? (
                  <div className="space-y-4 px-8 sm:px-10">
                    <div className="h-7 w-3/4 rounded-[8px] liner-skeleton" />
                    <div className="h-7 w-2/3 rounded-[8px] liner-skeleton" />
                    <div className="h-7 w-4/5 rounded-[8px] liner-skeleton" />
                    <div className="h-7 w-1/2 rounded-[8px] liner-skeleton" />
                  </div>
                ) : lines.length === 0 ? (
                  <div className="flex flex-col items-center lg:items-start justify-center gap-3 text-white/45 px-6 sm:px-8">
                    <div className="inline-flex items-center gap-2 text-[13px] font-medium text-white/65">
                      <Sparkles className="w-4 h-4 text-[var(--liner-accent-brand,#dcf4ca)]" />
                      <span>{currentTrack ? 'Sin letras disponibles para esta pista' : 'Listo para reproducir'}</span>
                    </div>
                    <p className="text-[13px] text-white/38 max-w-md text-center lg:text-left">
                      {currentTrack
                        ? 'Puedes reintentar, explorar otros proveedores o crear/sincronizar la letra manualmente.'
                        : 'Usa el icono de búsqueda en la barra lateral izquierda para encontrar canciones en YouTube o Spotify.'}
                    </p>
                    {currentTrack && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={retry}
                          className="h-[32px] px-3.5 rounded-[9px] bg-white/[0.08] hover:bg-white/[0.14] text-white text-[12px] font-[600] inline-flex items-center gap-1.5 border-0 cursor-pointer transition-colors"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Reintentar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setProviderMenuOpen(true)}
                          className="h-[32px] px-3.5 rounded-[9px] bg-white/[0.08] hover:bg-white/[0.14] text-white text-[12px] font-[600] border-0 cursor-pointer transition-colors"
                        >
                          Proveedores
                        </button>
                        <button
                          type="button"
                          onClick={() => setSyncEditorOpen(true)}
                          className="h-[32px] px-3.5 rounded-[9px] text-[12px] font-[700] border-0 cursor-pointer transition-opacity hover:opacity-90"
                          style={{
                            backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                            color: 'var(--liner-btn-primary-text, #10140d)',
                          }}
                        >
                          Crear letra
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    key={`${currentTrack?.id || 'none'}::${lyricsSource || 'auto'}`}
                    ref={scrollerRef}
                    onWheel={handleUserLyricsScroll}
                    onTouchMove={handleUserLyricsScroll}
                    className="ll-scroller liner-lyrics-enter h-full w-[calc(100%+3rem)] sm:w-[calc(100%+4rem)] overflow-y-auto overflow-x-hidden px-8 sm:px-10 -mx-6 sm:-mx-8 py-[26vh] space-y-6"
                  >
                    {shouldShowLeadingInterlude(lines, isSynced, activeIdx) && (
                      <div className="px-1">
                        <InterludeDots active />
                      </div>
                    )}

                    {lines.map((line, idx) => {
                      if (isDuplicateInterludeLine(lines, idx)) return null;
                      const isActive = isSynced && activeIdx >= 0 && idx === activeIdx;
                      const d = isSynced && activeIdx >= 0 ? idx - activeIdx : 0;
                      const { blurPx, opacity: targetOpacity } = computeProgressiveLyricStyle(
                        idx,
                        activeIdx,
                        { isSynced, handsOff, blurEnabled: true }
                      );
                      const staggerMs =
                        isSynced && activeIdx >= 0 && d > 1 ? Math.min(d - 1, 4) * 24 : 0;
                      const interlude = isInterludeLine(line.text);
                      const nextLine = lines[idx + 1];
                      const showTrailingInterlude = shouldShowTrailingInterlude(line, nextLine, isActive);
                      const { lead, backing } = splitBackingVocals(line.text);
                      const enhancedLine = line as EnhancedLyricLine;

                      return (
                        <React.Fragment key={`${idx}-${line.time}`}>
                          <button
                            ref={(el) => {
                              lineRefs.current[idx] = el;
                            }}
                            type="button"
                            data-liner-line={idx}
                            onClick={() => isSynced && handleSeekLine(line.time, idx)}
                            style={{
                              transformOrigin: 'left center',
                              transform: isActive
                                ? `translate3d(${activeLyricTransition.activeShiftX}px, 0, 0) scale(${activeLyricTransition.activeScale})`
                                : `translate3d(0, 0, 0) scale(${activeLyricTransition.inactiveScale})`,
                              filter: blurPx > 0.05 ? `blur(${blurPx.toFixed(2)}px)` : 'none',
                              transition: `transform 420ms ${activeLyricTransition.timing}, opacity 320ms ease, filter 320ms ease, text-shadow 300ms ease, color 240ms ease`,
                              transitionDelay: `${staggerMs}ms`,
                              opacity: targetOpacity,
                            }}
                            className={`block max-w-[94%] text-left border-0 bg-transparent p-0 font-[700] tracking-[-0.015em] leading-[1.34] break-words text-[clamp(21px,2.35vw,32px)] hover:!opacity-95 hover:!blur-none ${isSynced ? 'cursor-pointer' : 'cursor-default'
                              } ${isActive ? 'text-white liner-lyric-active-glow' : 'text-white/90'}`}
                          >
                            {interlude ? (
                              <InterludeDots active={isActive} />
                            ) : isActive && syncMode !== 'line' ? (
                              <ActiveSyllableWaveLine
                                line={enhancedLine}
                                nextLineTime={nextLine?.time}
                                isPlaying={isPlaying}
                                highBloom
                                accentShadowColor="color-mix(in srgb, var(--liner-accent-brand, #dcf4ca) 32%, transparent)"
                              />
                            ) : (
                              <span className="block">
                                <span className="block">{lead || line.text}</span>
                                {backing && (
                                  <span className="block mt-[0.22em] text-[0.66em] leading-[1.28] text-white/[0.72] font-semibold">
                                    ({backing})
                                  </span>
                                )}
                              </span>
                            )}
                            {!interlude && romanize && romanizedLines[idx] && (
                              <span className="block mt-[0.22em] text-[0.58em] leading-[1.3] font-medium text-white/60 tracking-normal">
                                {romanizedLines[idx]}
                              </span>
                            )}
                            {!interlude && translate && translatedLines[idx] && (
                              <span className="block mt-[0.18em] text-[0.56em] leading-[1.3] font-normal italic text-white/52 tracking-normal">
                                {translatedLines[idx]}
                              </span>
                            )}
                          </button>

                          {showTrailingInterlude && (
                            <div className="px-1">
                              <InterludeDots active />
                            </div>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Editor de sincronización de letras integrado en Liner */}
      {syncEditorOpen && (
        <Suspense fallback={null}>
          <LyricsSyncEditorModal
            isOpen={syncEditorOpen}
            onClose={() => setSyncEditorOpen(false)}
            existingLyrics={lyricsData ?? undefined}
            onSaved={() => {
              setSyncEditorOpen(false);
              retry();
            }}
          />
        </Suspense>
      )}
    </div>
  );
});

LinerStageView.displayName = 'LinerStageView';
export default LinerStageView;
