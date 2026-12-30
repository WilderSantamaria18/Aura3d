import { usePlayerStore } from '../stores/playerStore';

interface ElectronWebviewElement extends HTMLElement {
    src: string;
    insertCSS: (css: string) => Promise<string>;
    executeJavaScript: <T = unknown>(code: string, userGesture?: boolean) => Promise<T>;
    setAudioMuted?: (muted: boolean) => void;
}

export interface WebviewActivateParams {
    portal: HTMLElement;
    videoId: string;
    trackId: string;
    trackTitle: string;
    onEnded: (videoId?: string) => void;
    syncClock: (seconds: number, playing: boolean) => void;
}

interface WebviewPlaybackSnapshot {
    currentTime: number;
    duration: number;
    paused: boolean;
    ended: boolean;
    readyState: number;
    isAd: boolean;
}

const HOST_ID = 'aura-yt-webview-host';

const CLEAN_YT_CSS = `
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    overflow: hidden !important;
    background: #000 !important;
    width: 100vw !important;
    height: 100vh !important;
  }
  ytd-masthead, #masthead-container, #secondary, #below, #comments, #related,
  #guide, tp-yt-app-drawer, ytd-mini-guide-renderer, ytd-popup-container,
  tp-yt-paper-dialog, ytd-consent-bump-v2-lightbox,
  .ytp-chrome-top, .ytp-chrome-bottom, .ytp-gradient-top, .ytp-gradient-bottom,
  .ytp-watermark, .ytp-pause-overlay, .ytp-ce-element, .ytp-ad-overlay-container,
  .ytp-paid-content-overlay, .ytp-suggested-action {
    display: none !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }
  #movie_player, .html5-video-player {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100vh !important;
    max-width: 100vw !important;
    max-height: 100vh !important;
    z-index: 2147483647 !important;
    background: #000 !important;
  }
  .html5-video-container, video.html5-main-video {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100vh !important;
    left: 0 !important;
    top: 0 !important;
    object-fit: cover !important;
  }
`;

function buildBootstrapScript(initVol: number, initMuted: boolean, initRate: number): string {
    return `(() => {
    const state = {
      desiredPlaying: true,
      volume: ${Math.max(0, Math.min(1, initVol))},
      muted: ${Boolean(initMuted)},
      rate: ${Math.max(0.5, Math.min(2, initRate))},
      endedLatched: false,
      startedAt: Date.now(),
    };

    const getVideo = () => document.querySelector('video.html5-main-video') || document.querySelector('video');
    const isAdShowing = () => {
      const p = document.querySelector('#movie_player');
      return Boolean(p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')));
    };

    const applyMediaPrefs = (v) => {
      if (!v) return;
      if (isAdShowing()) {
        v.muted = true;
        const skip = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern');
        if (skip) skip.click();
        if (Number.isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.2) {
          try { v.currentTime = v.duration; } catch {}
        }
        return;
      }
      v.muted = state.muted;
      v.volume = state.volume;
      if (Math.abs(v.playbackRate - state.rate) > 0.01) {
        v.playbackRate = state.rate;
      }
    };

    const dismissDialogs = () => {
      const confirmBtn = document.querySelector('yt-confirm-dialog-renderer #confirm-button button, .ytp-unmute');
      if (confirmBtn) try { confirmBtn.click(); } catch {}
    };

    const bindVideo = () => {
      const v = getVideo();
      if (!v || v.__auraBound) return v;
      v.__auraBound = true;
      v.addEventListener('ended', () => {
        if (!isAdShowing() && Number.isFinite(v.duration) && v.duration > 5) {
          state.endedLatched = true;
        }
      });
      applyMediaPrefs(v);
      if (state.desiredPlaying && v.paused && !v.ended) {
        v.play().catch(() => {});
      }
      return v;
    };

    bindVideo();
    if (!window.__auraWvTimer) {
      window.__auraWvTimer = setInterval(() => {
        dismissDialogs();
        const v = bindVideo();
        if (!v) return;
        applyMediaPrefs(v);
        // Empujón inicial solo en los primeros 6s si YouTube arrancó pausado y el usuario quiere reproducir
        if (state.desiredPlaying && v.paused && !v.ended && !state.endedLatched && Date.now() - state.startedAt < 6000) {
          v.play().catch(() => {});
        }
      }, 350);
    }

    window.__auraWv = {
      play() {
        state.desiredPlaying = true;
        state.endedLatched = false;
        const v = bindVideo();
        if (v) {
          applyMediaPrefs(v);
          v.play().catch(() => {});
        }
      },
      pause() {
        state.desiredPlaying = false;
        const v = getVideo();
        if (v) v.pause();
      },
      seek(sec) {
        const v = getVideo();
        if (v && Number.isFinite(sec)) {
          state.endedLatched = false;
          try { v.currentTime = Math.max(0, sec); } catch {}
        }
      },
      setVolume(vol, muted) {
        state.volume = Math.max(0, Math.min(1, Number(vol) || 0));
        state.muted = Boolean(muted);
        applyMediaPrefs(getVideo());
      },
      setRate(rate) {
        state.rate = Math.max(0.5, Math.min(2, Number(rate) || 1));
        applyMediaPrefs(getVideo());
      },
      getState() {
        const v = getVideo();
        const ad = isAdShowing();
        if (!v) {
          return { currentTime: 0, duration: 0, paused: true, ended: false, readyState: 0, isAd: ad };
        }
        return {
          currentTime: Number.isFinite(v.currentTime) ? v.currentTime : 0,
          duration: Number.isFinite(v.duration) ? v.duration : 0,
          paused: Boolean(v.paused),
          ended: Boolean((v.ended || state.endedLatched) && !ad),
          readyState: v.readyState || 0,
          isAd: ad,
        };
      },
    };
  })();`;
}

class ElectronYouTubeWebviewController {
    private active = false;
    private videoId = '';
    private trackId = '';
    private portal: HTMLElement | null = null;
    private hostEl: HTMLDivElement | null = null;
    private webviewEl: ElectronWebviewElement | null = null;
    private pollTimer: ReturnType<typeof setInterval> | null = null;
    private unsubscribeStore: (() => void) | null = null;
    private cleanupWindowEvents: (() => void) | null = null;
    private ready = false;
    private endedFired = false;
    private lastTime = 0;
    private lastPlaying = false;
    private lastSampleAt = 0;

    public isDesktopSupported(): boolean {
        if (typeof window === 'undefined') return false;
        const api = (window as unknown as { auraDesktop?: { isDesktop?: boolean } }).auraDesktop;
        return Boolean(api?.isDesktop);
    }

    public isActive(): boolean {
        return this.active;
    }

    public getActiveVideoId(): string {
        return this.active ? this.videoId : '';
    }

    public getLiveTime(): { active: boolean; playing: boolean; time: number } {
        if (!this.active) return { active: false, playing: false, time: 0 };
        const elapsed = this.lastPlaying ? Math.max(0, (performance.now() - this.lastSampleAt) / 1000) : 0;
        const speed = Math.max(0.5, Math.min(2, usePlayerStore.getState().audioSpeed || 1));
        return {
            active: true,
            playing: this.lastPlaying,
            time: this.lastTime + Math.min(elapsed, 0.5) * speed,
        };
    }

    public activate(params: WebviewActivateParams): boolean {
        if (!this.isDesktopSupported()) return false;
        this.stop();

        const { portal, videoId, trackId, trackTitle, onEnded, syncClock } = params;
        this.active = true;
        this.videoId = videoId;
        this.trackId = trackId;
        this.portal = portal;
        this.ready = false;
        this.endedFired = false;
        this.lastTime = 0;
        this.lastPlaying = true;
        this.lastSampleAt = performance.now();

        // Ocultar el iframe bloqueado debajo sin destruir el contenedor del portal
        const iframe = portal.querySelector('iframe') as HTMLIFrameElement | null;
        if (iframe) {
            iframe.style.visibility = 'hidden';
            iframe.style.pointerEvents = 'none';
        }

        const host = document.createElement('div');
        host.id = HOST_ID;
        host.style.cssText =
            'position:absolute;inset:0;width:100%;height:100%;z-index:20;background:#000;overflow:hidden;border-radius:inherit;';

        const wv = document.createElement('webview') as unknown as ElectronWebviewElement;
        wv.setAttribute(
            'webpreferences',
            'autoplayPolicy=no-user-gesture-required,contextIsolation=yes,nodeIntegration=no'
        );
        wv.style.cssText = 'width:100%;height:100%;border:none;background:#000;display:flex;';
        wv.src = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&autoplay=1`;

        const onDomReady = () => {
            if (!this.active || this.webviewEl !== wv) return;
            this.ready = true;
            const st = usePlayerStore.getState();
            void wv.insertCSS(CLEAN_YT_CSS).catch(() => { });
            void wv
                .executeJavaScript(buildBootstrapScript(st.volume, st.isMuted, st.audioSpeed || 1), true)
                .then(() => {
                    if (!this.active) return;
                    if (!usePlayerStore.getState().isPlaying) {
                        void wv.executeJavaScript('window.__auraWv?.pause()', true).catch(() => { });
                    }
                })
                .catch(() => { });
        };

        wv.addEventListener('dom-ready', onDomReady);
        host.appendChild(wv);
        portal.appendChild(host);
        this.hostEl = host;
        this.webviewEl = wv;

        // Escuchar eventos globales del reproductor (play, pause, seek, stop)
        const onPlay = () => this.play();
        const onPause = () => this.pause();
        const onStop = () => this.stop();
        const onSeek = (ev: Event) => {
            const detail = (ev as CustomEvent<{ seconds?: number } | number>).detail;
            const sec = typeof detail === 'number' ? detail : detail?.seconds;
            if (typeof sec === 'number' && Number.isFinite(sec)) {
                this.seek(sec);
                syncClock(sec, this.lastPlaying);
            }
        };

        window.addEventListener('aura:youtube-play', onPlay);
        window.addEventListener('aura:youtube-pause', onPause);
        window.addEventListener('aura:youtube-stop', onStop);
        window.addEventListener('aura:youtube-seek', onSeek);
        this.cleanupWindowEvents = () => {
            wv.removeEventListener('dom-ready', onDomReady);
            window.removeEventListener('aura:youtube-play', onPlay);
            window.removeEventListener('aura:youtube-pause', onPause);
            window.removeEventListener('aura:youtube-stop', onStop);
            window.removeEventListener('aura:youtube-seek', onSeek);
        };

        // Sincronizar cambios de store (cambio de pista, volumen, mute, velocidad, play/pausa)
        let prevPlaying = usePlayerStore.getState().isPlaying;
        let prevVolume = usePlayerStore.getState().volume;
        let prevMuted = usePlayerStore.getState().isMuted;
        let prevSpeed = usePlayerStore.getState().audioSpeed;

        this.unsubscribeStore = usePlayerStore.subscribe((st) => {
            if (!this.active) return;
            if (
                !st.currentTrack ||
                st.currentTrack.id !== this.trackId ||
                st.activeMusicPlatform === 'spotify' ||
                st.currentTrack.sourceType === 'spotify'
            ) {
                this.stop();
                return;
            }
            if (st.isPlaying !== prevPlaying) {
                prevPlaying = st.isPlaying;
                if (st.isPlaying) this.play();
                else this.pause();
            }
            if (st.volume !== prevVolume || st.isMuted !== prevMuted) {
                prevVolume = st.volume;
                prevMuted = st.isMuted;
                this.syncVolume(st.volume, st.isMuted);
            }
            if (st.audioSpeed !== prevSpeed) {
                prevSpeed = st.audioSpeed;
                this.syncRate(st.audioSpeed || 1);
            }
        });

        // Polling ligero cada 250ms para letras sincronizadas, duración y fin de canción
        let markedPlaying = false;
        this.pollTimer = setInterval(() => {
            if (!this.active || !this.ready || !this.webviewEl) return;
            void this.webviewEl
                .executeJavaScript<WebviewPlaybackSnapshot | undefined>('window.__auraWv?.getState()')
                .then((snap) => {
                    if (!this.active || !snap) return;
                    if (snap.isAd) return;

                    const now = performance.now();
                    this.lastTime = snap.currentTime;
                    this.lastPlaying = !snap.paused && !snap.ended;
                    this.lastSampleAt = now;

                    syncClock(snap.currentTime, this.lastPlaying);
                    const st = usePlayerStore.getState();
                    st.setCurrentTime(snap.currentTime);

                    if (snap.duration > 5 && Math.abs((st.duration || 0) - snap.duration) > 1.5) {
                        st.setDuration(snap.duration);
                    }

                    if (!markedPlaying && !snap.paused && snap.readyState >= 2) {
                        markedPlaying = true;
                        st.setPlaybackStatus('playing', `Reproduciendo: ${trackTitle}`);
                    }

                    if (snap.ended && !this.endedFired && snap.duration > 5) {
                        this.endedFired = true;
                        const finishedId = this.videoId;
                        this.stop();
                        onEnded(finishedId);
                    }
                })
                .catch(() => { });
        }, 250);

        usePlayerStore.getState().setPlaybackStatus('loading', `Cargando video oficial HD: ${trackTitle}`);
        return true;
    }

    public play(): void {
        if (!this.active || !this.ready || !this.webviewEl) return;
        this.lastPlaying = true;
        this.lastSampleAt = performance.now();
        void this.webviewEl.executeJavaScript('window.__auraWv?.play()', true).catch(() => { });
    }

    public pause(): void {
        if (!this.active || !this.ready || !this.webviewEl) return;
        this.lastPlaying = false;
        this.lastSampleAt = performance.now();
        void this.webviewEl.executeJavaScript('window.__auraWv?.pause()', true).catch(() => { });
    }

    public seek(seconds: number): void {
        if (!this.active || !this.ready || !this.webviewEl) return;
        this.lastTime = Math.max(0, seconds);
        this.lastSampleAt = performance.now();
        void this.webviewEl.executeJavaScript(`window.__auraWv?.seek(${this.lastTime})`, true).catch(() => { });
    }

    private syncVolume(volume: number, muted: boolean): void {
        if (!this.active || !this.ready || !this.webviewEl) return;
        void this.webviewEl
            .executeJavaScript(`window.__auraWv?.setVolume(${volume}, ${Boolean(muted)})`, true)
            .catch(() => { });
    }

    private syncRate(rate: number): void {
        if (!this.active || !this.ready || !this.webviewEl) return;
        void this.webviewEl.executeJavaScript(`window.__auraWv?.setRate(${rate})`, true).catch(() => { });
    }

    public stop(): void {
        if (!this.active && !this.hostEl) return;
        this.active = false;
        this.ready = false;
        this.videoId = '';
        this.trackId = '';

        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
        if (this.unsubscribeStore) {
            this.unsubscribeStore();
            this.unsubscribeStore = null;
        }
        if (this.cleanupWindowEvents) {
            this.cleanupWindowEvents();
            this.cleanupWindowEvents = null;
        }
        if (this.hostEl) {
            this.hostEl.remove();
            this.hostEl = null;
        }
        this.webviewEl = null;

        if (this.portal) {
            const iframe = this.portal.querySelector('iframe') as HTMLIFrameElement | null;
            if (iframe) {
                iframe.style.visibility = '';
                iframe.style.pointerEvents = '';
            }
            this.portal = null;
        }
    }
}

export const electronYouTubeWebview = new ElectronYouTubeWebviewController();