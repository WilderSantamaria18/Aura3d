import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Repeat1, Heart, Search, Tv, Loader2, Radio, Sparkles, MoreHorizontal, RotateCcw, RotateCw } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { VolumeControl } from './VolumeControl';
import { LiquifyCoverArt } from './LiquifyCoverArt';
import { MixAuroraRing } from './MixAuroraRing';
import { SwipeableCover } from './SwipeableCover';
import { useSpecularHighlight } from '../../hooks/useSpecularHighlight';
import { setPendingYouTubeStartSeek } from './GlobalYouTubePlayer';
import { saveVideoSwitchSnapshot } from '../../services/videoSwitchBridge';
import { songCounterpartsService } from '../../services/songCounterpartsService';
import {
  streamingPrefsService,
  type StreamingQualityMode,
} from '../../services/streamingPrefsService';
import {
  offlineAudioCache,
  getOfflineCanonicalId,
} from '../../services/offlineAudioCache';
import { fetchRelatedTracks } from '../../services/youtubeDiscovery';
import { infiniteRadioService } from '../../services/infiniteRadioService';
import { episodeProgressService } from '../../services/episodeProgressService';
import { TrackDetailsModal, type TrackDetailsTab } from '../UI/TrackDetailsModal';
import { openTrackActionSheet } from '../../services/trackCreditsService';
import { IOS_SPRING } from '../../motion/iosSprings';

/**
 * Controles de la cápsula inferior.
 * Rendimiento: selectores acotados (antes se suscribía al store entero y se re-renderizaba
 * con cualquier cambio) y estilos sin `backdrop-filter` propio por botón.
 */
export const Controls: React.FC = React.memo(() => {
  const {
    currentTrack,
    isPlaying,
    repeatMode,
    isShuffled,
    shuffleMode,
    toggleShuffle,
    interleaveSmartPicks,
    duration,
    setRepeatMode,
    toggleFavorite,
    autoMode,
    autoPrimary,
    isLucid,
    lucidPrimary,
    isSpotifyConnected,
    isSpotifyYouTubeFallback,
    spotifyConnectMode,
    spotifyActiveDeviceName,
    spotifyFallbackReason,
    isMiniPlayerOpen,
    toggleMiniPlayer,
    setSidebarOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      repeatMode: s.repeatMode,
      isShuffled: s.isShuffled,
      shuffleMode: s.shuffleMode,
      toggleShuffle: s.toggleShuffle,
      interleaveSmartPicks: s.interleaveSmartPicks,
      duration: s.duration,
      setRepeatMode: s.setRepeatMode,
      toggleFavorite: s.toggleFavorite,
      autoMode: s.autoMode,
      autoPrimary: s.autoPalette.primary,
      isLucid: s.isLucid,
      lucidPrimary: s.lucidTheme.primary,
      isSpotifyConnected: s.isSpotifyConnected,
      isSpotifyYouTubeFallback: s.isSpotifyYouTubeFallback,
      spotifyConnectMode: s.spotifyConnectMode,
      spotifyActiveDeviceName: s.spotifyActiveDeviceName,
      spotifyFallbackReason: s.spotifyFallbackReason,
      isMiniPlayerOpen: s.isMiniPlayerOpen,
      toggleMiniPlayer: s.toggleMiniPlayer,
      setSidebarOpen: s.setSidebarOpen,
    }))
  );
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });
  const palette = useChameleonPalette();
  // Booleano: no depende de la identidad de la lista de favoritos
  const isFav = usePlayerStore((s) => (s.currentTrack ? s.favorites.some((t) => t.id === s.currentTrack!.id) : false));

  const {
    togglePlayPause: engineTogglePlayPause,
    playNext: enginePlayNext,
    playPrevious: enginePlayPrevious,
    loadYouTubeTrack,
    seek,
  } = useAudioPlayerActions();
  const {
    isSpotifyPremium,
    transferToAuraStudio,
    togglePlayPause: spotifyTogglePlayPause,
    playNext: spotifyPlayNext,
    playPrevious: spotifyPlayPrevious,
    pause: spotifyPause,
    seek: spotifySeek,
    setSpotifyShuffle,
    setSpotifyRepeat,
    spotifySavedTrackIds,
    checkSpotifySaved,
    toggleSpotifySaved,
  } = useSpotifyPlayer();
  const [isOpeningVideo, setIsOpeningVideo] = useState(false);
  const [isQualityMenuOpen, setIsQualityMenuOpen] = useState(false);
  const [qualityMode, setQualityMode] = useState<StreamingQualityMode>(
    () => streamingPrefsService.get().qualityMode
  );
  const [isCurrentTrackCached, setIsCurrentTrackCached] = useState(false);
  const qualityMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return streamingPrefsService.subscribe(() => {
      setQualityMode(streamingPrefsService.get().qualityMode);
    });
  }, []);

  useEffect(() => {
    let active = true;
    if (!currentTrack?.id) {
      setIsCurrentTrackCached(false);
      return;
    }
    void offlineAudioCache.hasTrack(getOfflineCanonicalId(currentTrack)).then((cached) => {
      if (active) setIsCurrentTrackCached(cached);
    });
    return () => {
      active = false;
    };
  }, [currentTrack]);

  useEffect(() => {
    if (!isQualityMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (qualityMenuRef.current && !qualityMenuRef.current.contains(e.target as Node)) {
        setIsQualityMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsQualityMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [isQualityMenuOpen]);
  const [isStartingRadio, setIsStartingRadio] = useState(false);
  const [hasActiveRadio, setHasActiveRadio] = useState(() => Boolean(infiniteRadioService.getActiveRadioSeed()));
  const [detailsTab, setDetailsTab] = useState<TrackDetailsTab | null>(null);
  const playSpecular = useSpecularHighlight();

  useEffect(
    () =>
      infiniteRadioService.subscribe(() => {
        setHasActiveRadio(Boolean(infiniteRadioService.getActiveRadioSeed()));
      }),
    []
  );

  // Insignia de calidad en vivo interactiva estilo Square
  const qualityBadge = (() => {
    if (!currentTrack) return null;
    if (isCurrentTrackCached) return 'CACHÉ';
    if (currentTrack.sourceType === 'spotify' || currentTrack.spotifyUri) {
      return isSpotifyPremium ? '320K' : 'SPOTIFY';
    }
    if (currentTrack.sourceType === 'youtube' || currentTrack.youtubeId) {
      if (qualityMode === 'high') return 'YT 1080P';
      if (qualityMode === 'medium') return 'YT 720P';
      if (qualityMode === 'saver') return 'YT ECO';
      return 'YT AUTO';
    }
    if (currentTrack.sourceType === 'radio') return 'LIVE';
    const raw = (currentTrack.url || currentTrack.title || '').toLowerCase();
    if (raw.includes('.flac')) return 'FLAC';
    if (raw.includes('.wav')) return 'WAV';
    if (raw.includes('.ogg') || raw.includes('.opus')) return 'OPUS';
    if (raw.includes('.m4a') || raw.includes('.aac')) return 'AAC';
    if (raw.includes('.mp3')) return 'MP3';
    return 'HD';
  })();

  // Radio infinita desde cualquier canción (estilo Square: reemplaza cola siguiente con Mix RDAMVM)
  const handleStartTrackRadio = useCallback(async () => {
    if (!currentTrack || isStartingRadio) return;
    setIsStartingRadio(true);
    try {
      await infiniteRadioService.startRadioFromTrack(currentTrack);
    } finally {
      setIsStartingRadio(false);
    }
  }, [currentTrack, isStartingRadio]);

  const handleOpenSpotifyVideo = useCallback(async () => {
    if (!currentTrack || isOpeningVideo) return;
    setIsOpeningVideo(true);
    try {
      const best = await songCounterpartsService.findVideoCounterpart(currentTrack);
      if (!best?.videoId) {
        usePlayerStore.getState().setAudioError('No se encontró un video musical oficial para esta canción.');
        return;
      }
      const storeSnap = usePlayerStore.getState();
      const resumeSec = Math.max(0, storeSnap.currentTime || 0);
      const savedQueue = [...storeSnap.queue];
      const savedQueueIdx = storeSnap.queueIndex;

      saveVideoSwitchSnapshot({
        originalTrack: currentTrack,
        queue: savedQueue,
        queueIndex: savedQueueIdx,
        wasSpotify: spotifyActive,
      });

      await spotifyPause().catch(() => undefined);
      setPendingYouTubeStartSeek(best.videoId, resumeSec);
      await loadYouTubeTrack(best.videoId, {
        title: currentTrack.title,
        artist: currentTrack.artist,
        thumbnail: currentTrack.coverUrl || best.thumbnail,
      });
      // Preservar la cola original intacta (como Lelonio/Square)
      if (savedQueue.length > 0) {
        usePlayerStore.setState({ queue: savedQueue, queueIndex: savedQueueIdx });
      }
      usePlayerStore.getState().setVideoTheaterOpen(true);
    } catch {
      usePlayerStore.getState().setAudioError('No se pudo cargar el video musical en este momento.');
    } finally {
      setIsOpeningVideo(false);
    }
  }, [currentTrack, isOpeningVideo, spotifyActive, spotifyPause, loadYouTubeTrack]);

  const spotifyCleanTrackId = currentTrack?.spotifyUri
    ? currentTrack.spotifyUri.replace(/^spotify:track:/, '').replace(/[^a-zA-Z0-9]/g, '')
    : '';

  useEffect(() => {
    if (spotifyActive && currentTrack?.spotifyUri) {
      void checkSpotifySaved(currentTrack.spotifyUri);
    }
  }, [spotifyActive, currentTrack?.spotifyUri, checkSpotifySaved]);

  const isHeartActive = spotifyActive && spotifyCleanTrackId
    ? Boolean(spotifySavedTrackIds[spotifyCleanTrackId] ?? isFav)
    : isFav;

  const handleToggleHeart = useCallback(() => {
    if (!currentTrack) return;
    toggleFavorite(currentTrack);
    if (spotifyActive && currentTrack.spotifyUri) {
      void toggleSpotifySaved(currentTrack.spotifyUri);
    }
  }, [currentTrack, toggleFavorite, spotifyActive, toggleSpotifySaved]);

  const handleToggleShuffle = useCallback(() => {
    const nextMode: 'off' | 'on' | 'smart' =
      shuffleMode === 'off' ? 'on' : shuffleMode === 'on' ? 'smart' : 'off';
    toggleShuffle();
    if (spotifyActive) {
      void setSpotifyShuffle(nextMode !== 'off');
    }
    if (nextMode === 'smart' && currentTrack) {
      void (async () => {
        try {
          const seedId = currentTrack.youtubeId;
          if (!seedId) return;
          const related = await fetchRelatedTracks(seedId, currentTrack.title, currentTrack.artist);
          if (related && related.length > 0) {
            interleaveSmartPicks(related);
          }
        } catch {
          // silencio en fallo de red para Smart Shuffle
        }
      })();
    }
  }, [shuffleMode, toggleShuffle, spotifyActive, setSpotifyShuffle, currentTrack, interleaveSmartPicks]);

  const isLongTrack = episodeProgressService.isLongTrack(duration);
  const handleJumpSeconds = useCallback(
    (deltaSec: number) => {
      const st = usePlayerStore.getState();
      const next = Math.max(0, Math.min(st.duration || 0, (st.currentTime || 0) + deltaSec));
      if (spotifyActive) {
        void spotifySeek(Math.round(next * 1000));
      } else {
        seek(next);
      }
    },
    [seek, spotifyActive, spotifySeek]
  );

  const handlePlayPause = useCallback(() => {
    if (spotifyActive) spotifyTogglePlayPause();
    else engineTogglePlayPause();
  }, [spotifyActive, spotifyTogglePlayPause, engineTogglePlayPause]);

  const handleNext = useCallback(() => {
    if (spotifyActive) spotifyPlayNext();
    else enginePlayNext();
  }, [spotifyActive, spotifyPlayNext, enginePlayNext]);

  const handlePrevious = useCallback(() => {
    if (spotifyActive) spotifyPlayPrevious();
    else enginePlayPrevious();
  }, [spotifyActive, spotifyPlayPrevious, enginePlayPrevious]);

  const cycleRepeat = useCallback(() => {
    const nextMode: 'off' | 'all' | 'one' =
      repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
    setRepeatMode(nextMode);
    if (spotifyActive) {
      void setSpotifyRepeat(nextMode);
    }
  }, [repeatMode, setRepeatMode, spotifyActive, setSpotifyRepeat]);

  const handleToggleMiniPlayer = useCallback(() => {
    if (!isMiniPlayerOpen) {
      setSidebarOpen(false);
    }
    toggleMiniPlayer();
  }, [isMiniPlayerOpen, setSidebarOpen, toggleMiniPlayer]);

  const playGlow = isLucid ? lucidPrimary : autoMode ? autoPrimary : palette.primary || '#ffffff';

  return (
    <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.15fr)_auto_minmax(0,0.85fr)] items-center gap-x-3 gap-y-1.5 w-full select-none">
      {/* Pista actual */}
      <div className="flex items-center gap-2.5 min-w-0">
        <SwipeableCover
          onNext={handleNext}
          onPrevious={handlePrevious}
          canGoNext={Boolean(currentTrack)}
          canGoPrevious={Boolean(currentTrack)}
          className="shrink-0"
        >
          <LiquifyCoverArt
            trackKey={currentTrack?.spotifyUri || currentTrack?.id || 'idle'}
            coverUrl={currentTrack?.coverUrl}
            youtubeId={currentTrack?.youtubeId}
            alt={currentTrack?.title || 'Sin pista seleccionada'}
            isPlaying={isPlaying}
            allowVinyl={true}
            showTonearm={false}
            roundedClass="rounded-[12px]"
            className="w-10 h-10 dock-cover"
            iconSizeClass="w-4 h-4"
          />
        </SwipeableCover>

        <div className="flex-1 min-w-0 overflow-hidden">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentTrack?.id || 'idle-track-meta'}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="min-w-0"
            >
              <button
                type="button"
                onClick={() => currentTrack && setDetailsTab('credits')}
                disabled={!currentTrack}
                className="block max-w-full text-left cursor-pointer disabled:cursor-default group/title"
                title={currentTrack ? 'Ver ficha, créditos y artista' : undefined}
              >
                <h4 className="font-aesthetic text-white text-[13.5px] sm:text-[14.5px] truncate leading-tight group-hover/title:underline decoration-white/40 underline-offset-2">
                  {currentTrack ? currentTrack.title : 'Sin pista seleccionada'}
                </h4>
              </button>
              <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                {currentTrack?.artist && (
                  <button
                    type="button"
                    onClick={() => setDetailsTab('artist')}
                    className="font-editorial-serif italic text-white/70 hover:text-white text-[13.5px] truncate leading-tight cursor-pointer hover:underline decoration-white/35 underline-offset-2 text-left"
                    title={`Ver página de ${currentTrack.artist}`}
                  >
                    {currentTrack.artist}
                  </button>
                )}
                {!isSpotifyYouTubeFallback &&
                  spotifyConnectMode === 'idle' &&
                  spotifyFallbackReason &&
                  currentTrack?.sourceType === 'spotify' && (
                    <button
                      type="button"
                      onClick={() => void transferToAuraStudio()}
                      className="shrink-0 inline-flex items-center px-2 py-[1px] rounded-full border border-amber-300/25 bg-amber-400/[0.08] hover:bg-amber-400/[0.16] text-[9px] font-mono font-semibold tracking-wide text-amber-100/90 cursor-pointer transition-colors"
                      title={`${spotifyFallbackReason} — Pulsa para activar Aura Studio en Spotify Connect.`}
                    >
                      Activar Aura Studio
                    </button>
                  )}
                {!isSpotifyYouTubeFallback &&
                  spotifyConnectMode === 'remote' &&
                  currentTrack?.sourceType === 'spotify' && (
                    <button
                      type="button"
                      onClick={() => void transferToAuraStudio()}
                      className="shrink-0 inline-flex items-center px-2 py-[1px] rounded-full border border-white/[0.16] bg-white/[0.07] hover:bg-white/[0.14] text-[9px] font-mono font-semibold tracking-wide text-white/85 cursor-pointer transition-colors"
                      title={`Reproduciendo en ${spotifyActiveDeviceName || 'otro dispositivo'}. Pulsa para transferir a Aura Studio.`}
                    >
                      Remoto · {spotifyActiveDeviceName || 'Spotify'}
                    </button>
                  )}
                {!isSpotifyYouTubeFallback &&
                  spotifyConnectMode === 'sdk' &&
                  currentTrack?.sourceType === 'spotify' && (
                    <span
                      className="shrink-0 hidden sm:inline-flex items-center px-2 py-[1px] rounded-full border border-emerald-300/25 bg-emerald-400/[0.08] text-[9px] font-mono font-semibold tracking-wide text-emerald-100/90"
                      title="Escuchando nativamente en Aura Studio (Spotify Connect sincronizado con tu celular)"
                    >
                      Aura Studio · Connect
                    </span>
                  )}
                {qualityBadge && (
                  <div ref={qualityMenuRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsQualityMenuOpen((v) => !v);
                      }}
                      className={`aura-quality-badge shrink-0 inline-flex items-center px-1.5 py-[1px] rounded-full border text-[8.5px] font-mono font-bold tracking-wider transition-colors cursor-pointer ${
                        isCurrentTrackCached
                          ? 'border-emerald-300/35 bg-emerald-400/15 text-emerald-100'
                          : isQualityMenuOpen
                            ? 'border-white/40 bg-white/20 text-white'
                            : 'border-white/[0.14] bg-white/[0.07] text-white/80 hover:border-white/30 hover:text-white'
                      }`}
                      title="Calidad de reproducción (pulsa para ajustar)"
                      aria-expanded={isQualityMenuOpen}
                      aria-label={`Calidad actual: ${qualityBadge}. Abrir selector de calidad`}
                    >
                      {qualityBadge}
                    </button>

                    {isQualityMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Selector rápido de calidad"
                        className="absolute left-0 bottom-full mb-2.5 w-52 rounded-2xl ios-glass-sheet border border-white/[0.14] p-2.5 shadow-[0_18px_42px_rgba(0,0,0,0.72)] z-50 space-y-2"
                      >
                        <div className="flex items-center justify-between text-[10px] px-1">
                          <span className="font-semibold text-white/85">Calidad y origen</span>
                          <span className="font-mono text-white/50">
                            {isCurrentTrackCached ? 'Offline' : currentTrack?.sourceType || 'Stream'}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {(
                            [
                              { id: 'high', label: 'Máxima', sub: '1080p / 4K' },
                              { id: 'medium', label: 'Media', sub: '720p' },
                              { id: 'saver', label: 'Ahorro', sub: '360p' },
                              { id: 'auto', label: 'Auto', sub: 'Adaptativa' },
                            ] as Array<{ id: StreamingQualityMode; label: string; sub: string }>
                          ).map((opt) => {
                            const active = qualityMode === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                role="menuitemradio"
                                aria-checked={active}
                                onClick={() => {
                                  streamingPrefsService.setQualityMode(opt.id);
                                  setIsQualityMenuOpen(false);
                                }}
                                className={`rounded-xl px-2 py-1.5 text-left transition-colors cursor-pointer border ${
                                  active
                                    ? 'ios-pill-active border-transparent'
                                    : 'ios-glass-tile border-white/[0.08] text-white/80 hover:text-white'
                                }`}
                              >
                                <span className="block text-[10.5px] font-semibold leading-tight">
                                  {opt.label}
                                </span>
                                <span className="block text-[9px] opacity-65 font-mono">{opt.sub}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {currentTrack && (
          <div className="flex items-center gap-0.5 flex-shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.84 }}
              onClick={handleToggleHeart}
              className={`dock-btn w-8 h-8 flex-shrink-0 ${isHeartActive ? 'text-rose-400' : 'text-white/55 hover:text-white'}`}
              title={isHeartActive ? 'Quitar de favoritos (A)' : 'Agregar a favoritos (A)'}
              aria-label={isHeartActive ? 'Quitar de favoritos' : 'Agregar a favoritos'}
              aria-pressed={isHeartActive}
            >
              <motion.span
                key={isHeartActive ? 'liked' : 'unliked'}
                initial={isHeartActive ? { scale: 0.7 } : false}
                animate={{ scale: 1 }}
                transition={IOS_SPRING.snappy}
                className="inline-flex"
              >
                <Heart className={`w-3.5 h-3.5 ${isHeartActive ? 'fill-rose-400' : ''}`} />
              </motion.span>
            </motion.button>
            <button
              type="button"
              onClick={() => openTrackActionSheet(currentTrack)}
              className="dock-btn w-8 h-8 flex-shrink-0 text-white/55 hover:text-white"
              title="Más opciones de pista (Radio, Créditos, Video/Audio, Offline)"
              aria-label="Más opciones de la pista actual"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Móvil / Tablet compacta (< md): volumen y buscador */}
        <div className="flex md:hidden items-center gap-1.5 shrink-0">
          <VolumeControl />
          <button
            type="button"
            onClick={handleToggleMiniPlayer}
            className={`dock-btn w-8 h-8 rounded-full border border-white/[0.12] bg-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] active:scale-92 transition-[transform,opacity,background-color,border-color,color] duration-150 ${
              isMiniPlayerOpen ? 'is-active' : 'text-white/70 hover:text-white'
            }`}
            title={isMiniPlayerOpen ? 'Cerrar buscador' : 'Buscar en YouTube y Spotify'}
            aria-label="Buscador de música"
            aria-pressed={isMiniPlayerOpen}
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Transporte — cápsula táctil estilo iOS 26 Liquid Glass */}
      <div className="flex items-center justify-center">
        <div className="aura-transport-cluster inline-flex items-center gap-1 sm:gap-1.5 px-2 py-1 rounded-full bg-white/[0.055] border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_10px_28px_-10px_rgba(0,0,0,0.65)]">
          <button
            type="button"
            onClick={handleToggleShuffle}
            className={`dock-btn w-8 h-8 rounded-full active:scale-90 transition-[transform,opacity,background-color,border-color,color] duration-150 relative ${
              isShuffled
                ? 'is-active bg-white/[0.16] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]'
                : 'text-white/60 hover:text-white hover:bg-white/[0.08]'
            }`}
            title={
              shuffleMode === 'smart'
                ? 'Smart Shuffle activo (intercala recomendaciones) — clic para desactivar'
                : shuffleMode === 'on'
                  ? 'Aleatorio activo — clic para activar Smart Shuffle'
                  : 'Activar Aleatorio (S)'
            }
            aria-label={
              shuffleMode === 'smart'
                ? 'Desactivar Smart Shuffle'
                : shuffleMode === 'on'
                  ? 'Cambiar a Smart Shuffle'
                  : 'Activar modo aleatorio'
            }
            aria-pressed={isShuffled}
          >
            <Shuffle className="w-3.5 h-3.5" />
            {shuffleMode === 'smart' && (
              <Sparkles
                className="w-2.5 h-2.5 absolute -top-0.5 -right-0.5 text-emerald-300"
                aria-hidden="true"
              />
            )}
          </button>

          {isLongTrack && (
            <button
              type="button"
              onClick={() => handleJumpSeconds(-15)}
              className="dock-btn w-8 h-8 rounded-full text-white/75 hover:text-white hover:bg-white/[0.1] active:scale-90 transition-[transform,opacity,background-color,border-color,color] duration-150 relative"
              title="Retroceder 15 segundos"
              aria-label="Retroceder 15 segundos"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={handlePrevious}
            className="dock-btn w-9 h-9 rounded-full text-white/88 hover:text-white hover:bg-white/[0.1] active:scale-90 transition-[transform,opacity,background-color,border-color,color] duration-150"
            title="Canción Anterior (Shift+←)"
            aria-label="Canción anterior"
          >
            <SkipBack className="w-4 h-4 fill-current" />
          </button>

          <motion.button
            type="button"
            data-playing={isPlaying ? 'true' : 'false'}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.91 }}
            transition={IOS_SPRING.snappy}
            onClick={handlePlayPause}
            onPointerMove={playSpecular.onPointerMove}
            onPointerLeave={playSpecular.onPointerLeave}
            className="dock-play liner-play-btn ios-specular-track relative overflow-hidden w-11 h-11 rounded-full flex items-center justify-center flex-shrink-0 cursor-pointer bg-white text-[#05070c] shadow-[0_8px_24px_-4px_rgba(0,0,0,0.72),inset_0_1.5px_1px_rgba(255,255,255,1)]"
            style={{ ['--dock-play-glow' as string]: `${playGlow}72` }}
            title={isPlaying ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'}
            aria-label={isPlaying ? 'Pausar reproducción' : 'Iniciar reproducción'}
          >
            <MixAuroraRing
              active={isPlaying}
              primaryColor={palette.primary}
              secondaryColor={palette.secondary}
            />
            <AnimatePresence mode="wait" initial={false}>
              {isPlaying ? (
                <motion.span
                  key="pause-ic"
                  initial={{ scale: 0.65, opacity: 0, rotate: -20 }}
                  animate={{ scale: 1, opacity: 1, rotate: 0 }}
                  exit={{ scale: 0.65, opacity: 0, rotate: 20 }}
                  transition={{ duration: 0.14 }}
                  className="relative z-10 inline-flex"
                >
                  <Pause className="w-4.5 h-4.5 fill-current text-[#05070c]" />
                </motion.span>
              ) : (
                <motion.span
                  key="play-ic"
                  initial={{ scale: 0.65, opacity: 0, rotate: 20 }}
                  animate={{ scale: 1, opacity: 1, rotate: 0 }}
                  exit={{ scale: 0.65, opacity: 0, rotate: -20 }}
                  transition={{ duration: 0.14 }}
                  className="relative z-10 inline-flex"
                >
                  <Play className="w-4.5 h-4.5 fill-current text-[#05070c] translate-x-0.5" />
                </motion.span>
              )}
            </AnimatePresence>
          </motion.button>

          <button
            type="button"
            onClick={handleNext}
            className="dock-btn w-9 h-9 rounded-full text-white/88 hover:text-white hover:bg-white/[0.1] active:scale-90 transition-[transform,opacity,background-color,border-color,color] duration-150"
            title="Siguiente Canción (Shift+→)"
            aria-label="Siguiente canción"
          >
            <SkipForward className="w-4 h-4 fill-current" />
          </button>

          {isLongTrack && (
            <button
              type="button"
              onClick={() => handleJumpSeconds(15)}
              className="dock-btn w-8 h-8 rounded-full text-white/75 hover:text-white hover:bg-white/[0.1] active:scale-90 transition-[transform,opacity,background-color,border-color,color] duration-150 relative"
              title="Adelantar 15 segundos"
              aria-label="Adelantar 15 segundos"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={cycleRepeat}
            className={`dock-btn w-8 h-8 rounded-full active:scale-90 transition-[transform,opacity,background-color,border-color,color] duration-150 ${
              repeatMode !== 'off'
                ? 'is-active bg-white/[0.16] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]'
                : 'text-white/60 hover:text-white hover:bg-white/[0.08]'
            }`}
            title={`Repetición: ${repeatMode} (R)`}
            aria-label={`Modo de repetición actual: ${repeatMode}. Clic para cambiar.`}
            aria-pressed={repeatMode !== 'off'}
          >
            {repeatMode === 'one' ? <Repeat1 className="w-3.5 h-3.5" /> : <Repeat className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Acciones derecha — cápsula simétrica iOS Liquid Glass */}
      <div className="hidden md:flex justify-end items-center min-w-0">
        <div className="inline-flex items-center gap-1 p-1 rounded-full bg-white/[0.055] border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_10px_28px_-10px_rgba(0,0,0,0.65)]">
          <VolumeControl compact />
          {currentTrack && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              onClick={() => void handleStartTrackRadio()}
              disabled={isStartingRadio}
              className={`dock-btn w-8 h-8 rounded-full transition-[transform,opacity,background-color,border-color,color] duration-150 ${
                hasActiveRadio
                  ? 'is-active bg-emerald-400/20 text-emerald-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                  : 'text-white/70 hover:text-white hover:bg-white/[0.1]'
              }`}
              title="Iniciar Radio Mix similar a esta canción (G)"
              aria-label="Radio desde esta canción"
              aria-pressed={hasActiveRadio}
            >
              {isStartingRadio ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Radio className={`w-3.5 h-3.5 ${hasActiveRadio ? 'animate-pulse' : ''}`} />
              )}
            </motion.button>
          )}
          {spotifyActive && isSpotifyPremium && currentTrack && (
            <button
              type="button"
              onClick={() => void handleOpenSpotifyVideo()}
              disabled={isOpeningVideo}
              className="dock-btn w-8 h-8 rounded-full text-white/75 hover:text-white hover:bg-white/[0.1] active:scale-90 transition-[transform,opacity,background-color,border-color,color] duration-150"
              title="Ver video musical de esta canción (Spotify Premium)"
              aria-label="Ver video musical"
            >
              {isOpeningVideo ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Tv className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleMiniPlayer}
            className={`dock-btn w-8 h-8 rounded-full active:scale-90 transition-[transform,opacity,background-color,border-color,color] duration-150 ${
              isMiniPlayerOpen
                ? 'is-active bg-white/[0.16] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]'
                : 'text-white/75 hover:text-white hover:bg-white/[0.1]'
            }`}
            title={isMiniPlayerOpen ? 'Cerrar buscador' : 'Buscar en YouTube y Spotify'}
            aria-label="Buscador de música"
            aria-pressed={isMiniPlayerOpen}
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <TrackDetailsModal
        track={detailsTab ? currentTrack : null}
        initialTab={detailsTab || 'credits'}
        onClose={() => setDetailsTab(null)}
      />
    </div>
  );
});

Controls.displayName = 'Controls';
