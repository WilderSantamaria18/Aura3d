import React, { useEffect, useRef, useCallback } from "react";
import { usePlayerStore } from "../../stores/playerStore";
import { sponsorBlockService, type SkipSegment } from "../../services/sponsorBlockService";
import { bandwidthWatchService } from "../../services/bandwidthWatchService";
import {
  streamingPrefsService,
  computeYouTubeVirtualViewport,
  type YouTubeVirtualViewport,
} from "../../services/streamingPrefsService";
export { computeYouTubeVirtualViewport, type YouTubeVirtualViewport };
import { electronYouTubeWebview } from "../../services/electronYouTubeWebview";
import { resolveBackendBaseUrl } from "../../services/desktopBridge";
import { NativeYouTubeVideo } from "./NativeYouTubeVideo";
import { sleepTimerService } from "../../services/sleepTimerService";
import { episodeProgressService } from "../../services/episodeProgressService";
import { infiniteRadioService } from "../../services/infiniteRadioService";
import { useAestheticStore } from "../../stores/aestheticStore";
import { audioEngine } from "../../services/audioEngine";
import { feedPlaybackClock, positionClock, registerLiveTimeProvider } from "../../services/playbackClock";
import { playbackController } from "../../services/playback/playbackController";
import {
  youtubeSeekGuard,
  setPendingYouTubeStartSeek,
  consumePendingYouTubeStartSeek,
} from "../../services/playback/youtubeSeekGuard";
export { setPendingYouTubeStartSeek };
import { useAudioPlayerActions } from "../../hooks/useAudioPlayer";
import { fetchRelatedTracks } from "../../services/youtubeDiscovery";
import { fetchSimilarTracksForSeed } from "../../services/linerRadioService";
import {
  invalidateCachedYouTubeCandidate,
  markYouTubeVideoUnplayable,
} from "../../utils/savedTrackPlayback";
import {
  awaitYouTubePlayback,
  getActiveYouTubeSession,
  notifyYouTubeEvent,
} from "../../services/youtubePlayerBridge";
import {
  classifyYouTubeErrorCode,
  YouTubePlaybackError,
  YT_ATTEMPT_TIMEOUT_MS,
  type YouTubeFailureReason,
} from "../../services/youtubeFallback";
import {
  forgetEmbeddableMirror,
  rememberEmbeddableMirror,
  resolveEmbeddableYouTubeMirror,
} from "../../services/youtubeEmbedMirror";

/* ──────────────────────────────────────────────────────────────
   YT IFrame API global types
────────────────────────────────────────────────────────────── */
declare global {
  interface Window {
    YT?: {
      Player: new (
        el: string | HTMLElement,
        opts: {
          videoId?: string;
          host?: string;
          playerVars?: Record<string, unknown>;
          events?: {
            onReady?: (e: { target: any }) => void;
            onStateChange?: (e: { data: number; target: any }) => void;
            onPlaybackQualityChange?: (e: { data: string; target: any }) => void;
            onError?: (e: { data: number }) => void;
          };
        }
      ) => any;
      PlayerState?: {
        UNSTARTED: -1;
        ENDED: 0;
        PLAYING: 1;
        PAUSED: 2;
        BUFFERING: 3;
        CUED: 5;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
    __auraYtApiReady?: boolean;
  }
}

/* ──────────────────────────────────────────────────────────────
   Portal singleton
   El iframe vive una sola vez en document.body y NUNCA se destruye:
   solo cambia su posición/tamaño. Se mueve con transform (compuesto por
   la GPU) y sin animaciones de tamaño; antes se reescribían left/top y
   una transición de 200 ms en cada fotograma, lo que provocaba tirones y
   una proporción desfasada mientras el reproductor se animaba.
────────────────────────────────────────────────────────────── */
const PORTAL_ID = "aura-yt-singleton-portal";
const MOUNT_ID = "aura-global-youtube-player-mount";
const SHIELD_ID = "aura-yt-click-shield";
const FULLSCREEN_BTN_ID = "aura-yt-fullscreen-btn";
const OFFSCREEN = "translate3d(-9999px, -9999px, 0)";

const MAXIMIZE_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>`;
const MINIMIZE_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>`;

let lastPlacedVisualSize: { width: number; height: number; cropX: number } | null = null;
let lastFsToggleAt = 0;
let fsIdleTimer: ReturnType<typeof setTimeout> | null = null;

function isPortalFullscreen(): boolean {
  if (typeof document === "undefined") return false;
  const portal = document.getElementById(PORTAL_ID);
  if (!portal) return false;
  const fsEl =
    document.fullscreenElement ||
    (document as unknown as { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
  return fsEl === portal;
}

function getAnyFullscreenElement(): Element | null {
  if (typeof document === "undefined") return null;
  return (
    document.fullscreenElement ||
    (document as unknown as { webkitFullscreenElement?: Element | null }).webkitFullscreenElement ||
    null
  );
}

function syncPortalVirtualViewport(): void {
  if (typeof document === "undefined") return;
  const portal = document.getElementById(PORTAL_ID);
  if (!portal) return;

  const inFs = isPortalFullscreen();
  const isHidden = !inFs && (lastPlacedKey === "hidden" || lastPlacedKey === "hidden-keepalive");
  if (isHidden) {
    // En keepalive oculto, mantener un viewport virtual coherente con la calidad elegida
    // para que el ABR de YouTube NO contamine el buffer MSE con segmentos de 144p/240p antes de abrir el vídeo.
    const prefHidden = streamingPrefsService.getYouTubeQualityPreference(true);
    if (lastPlacedKey === "hidden-keepalive" && prefHidden.mode !== "saver") {
      const hiddenVirtualW = prefHidden.mode === "high" ? 1920 : 1280;
      const hiddenVirtualH = prefHidden.mode === "high" ? 1080 : 720;
      const hiddenScale = 200 / hiddenVirtualW;
      portal.style.setProperty("--yt-frame-width", `${hiddenVirtualW}px`);
      portal.style.setProperty("--yt-frame-height", `${hiddenVirtualH}px`);
      portal.style.setProperty("--yt-frame-scale", hiddenScale.toFixed(6));
      portal.style.setProperty("--yt-frame-left", "0px");
    } else {
      portal.style.setProperty("--yt-frame-width", "100%");
      portal.style.setProperty("--yt-frame-height", "100%");
      portal.style.setProperty("--yt-frame-scale", "1");
      portal.style.setProperty("--yt-frame-left", "0px");
    }
    return;
  }

  const visualW = inFs
    ? Math.max(window.innerWidth || 1920, 320)
    : lastPlacedVisualSize?.width || portal.clientWidth || 640;
  const cropX = inFs ? 1 : lastPlacedVisualSize?.cropX || 1;
  // Con controles nativos de YouTube visibles (engranaje de calidad, play/pausa, pantalla completa),
  // mantener escala 1:1 nativa para que todos los botones de YouTube sean nítidos y 100 % clicables.
  if (cropX > 1.01) {
    const croppedW = Math.round(visualW * cropX);
    const leftPx = ((1 - cropX) / 2) * visualW;
    portal.style.setProperty("--yt-frame-width", `${croppedW}px`);
    portal.style.setProperty("--yt-frame-height", "100%");
    portal.style.setProperty("--yt-frame-scale", "1");
    portal.style.setProperty("--yt-frame-left", `${leftPx.toFixed(2)}px`);
  } else {
    portal.style.setProperty("--yt-frame-width", "100%");
    portal.style.setProperty("--yt-frame-height", "100%");
    portal.style.setProperty("--yt-frame-scale", "1");
    portal.style.setProperty("--yt-frame-left", "0px");
  }
}

function showFullscreenControlsTemporarily(): void {
  if (typeof document === "undefined") return;
  const portal = document.getElementById(PORTAL_ID);
  if (!portal) return;
  portal.classList.remove("aura-yt-fs-idle");
  if (fsIdleTimer) clearTimeout(fsIdleTimer);
  if (isPortalFullscreen()) {
    fsIdleTimer = setTimeout(() => {
      fsIdleTimer = null;
      if (isPortalFullscreen()) {
        portal.classList.add("aura-yt-fs-idle");
      }
    }, 3000);
  }
}

function syncFullscreenButtonIcon(): void {
  if (typeof document === "undefined") return;
  const btn = document.getElementById(FULLSCREEN_BTN_ID);
  const portal = document.getElementById(PORTAL_ID);
  if (!btn) return;
  const active = isPortalFullscreen();
  btn.innerHTML = active
    ? `${MINIMIZE_SVG}<span class="aura-yt-fs-label">Salir pantalla completa</span>`
    : MAXIMIZE_SVG;
  const label = active ? "Salir de pantalla completa" : "Agrandar video a pantalla completa";
  btn.setAttribute("aria-label", label);
  btn.setAttribute("title", label);
  if (portal) {
    if (active) {
      portal.style.pointerEvents = "auto";
      showFullscreenControlsTemporarily();
    } else {
      portal.classList.remove("aura-yt-fs-idle");
      if (fsIdleTimer) {
        clearTimeout(fsIdleTimer);
        fsIdleTimer = null;
      }
    }
  }
}

export function toggleYouTubeVideoFullscreen(): void {
  if (typeof document === "undefined") return;
  const now = performance.now();
  if (now - lastFsToggleAt < 240) return;
  lastFsToggleAt = now;

  const el = document.getElementById(PORTAL_ID) as
    | (HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void })
    | null;
  if (!el) return;
  const activeFs = getAnyFullscreenElement();
  if (activeFs) {
    const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
    void Promise.resolve(document.exitFullscreen?.() ?? doc.webkitExitFullscreen?.()).catch(() => undefined);
  } else {
    el.style.pointerEvents = "auto";
    void Promise.resolve(el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.()).catch(() => undefined);
  }
}

let fullscreenListenerInstalled = false;

/** Tiempo máximo para que la API del reproductor esté lista antes de recrearla. */
const YT_READY_TIMEOUT_MS = 8000;

/** Margen extra del vigilante para no competir con el presupuesto del pipeline. */
const YT_WATCHDOG_GRACE_MS = 2500;

/** Sin datos nuevos del buffer durante este tiempo se considera que hay un atasco real. */
const YT_STALL_MS = 12000;

/** Atasco sostenido antes de recargar el vídeo (último recurso, una sola vez). */
const YT_RELOAD_AFTER_MS = 18000;

/** Atasco sostenido tras la recarga antes de pasar al siguiente candidato. */
const YT_GIVE_UP_AFTER_MS = 12000;

/** Respaldo ligero del hueco del vídeo: ResizeObserver + scroll cubren cambios inmediatos. */
const SLOT_FALLBACK_INTERVAL_MS = 1200;

let lastPlacedKey = "";
let portalResumeTimer: ReturnType<typeof setTimeout> | null = null;
let pauseRecoveryAttempts = 0;
let prefetchedNextId = "";
/** Ventana de protección tras pausa explícita del usuario para que el sondeo del iframe no revierta isPlaying=false */
let userPauseIntentUntil = 0;

let lastFadeInVideoId: string | null = null;
let ytFadeInTimer: ReturnType<typeof setInterval> | null = null;
const sponsorSegmentsMap = new Map<string, SkipSegment[]>();
const MAX_SPONSOR_SEGMENTS_CACHE = 60;
let lastSponsorSkipAt = 0;
let resumedLongTrackId: string | null = null;

function setSponsorSegmentsCached(videoId: string, segments: SkipSegment[]): void {
  if (sponsorSegmentsMap.size >= MAX_SPONSOR_SEGMENTS_CACHE) {
    const oldest = sponsorSegmentsMap.keys().next().value;
    if (oldest !== undefined) sponsorSegmentsMap.delete(oldest);
  }
  sponsorSegmentsMap.set(videoId, segments);
}

if (typeof window !== 'undefined') {
  window.addEventListener('aura:purge-memory-caches', () => {
    sponsorSegmentsMap.clear();
  });
}

function runYouTubeFadeIn(player: { setVolume?: (v: number) => void } | null, videoId: string) {
  if (!player || lastFadeInVideoId === videoId) return;
  const st = usePlayerStore.getState();
  if (!st.isCrossfadeActive || st.isMuted) return;
  lastFadeInVideoId = videoId;
  if (ytFadeInTimer) {
    clearInterval(ytFadeInTimer);
    ytFadeInTimer = null;
  }
  const targetVol = Math.round(Math.max(0, Math.min(1, st.volume)) * 100);
  if (targetVol <= 2) return;
  let step = 0;
  const totalSteps = 16; // ~2.4s suave
  try {
    player.setVolume?.(0);
  } catch {
    /* ignorar */
  }
  ytFadeInTimer = setInterval(() => {
    step += 1;
    const progress = Math.min(1, step / totalSteps);
    const eased = progress * progress;
    const latestVol = Math.round(
      Math.max(0, Math.min(1, usePlayerStore.getState().volume)) * 100
    );
    try {
      player.setVolume?.(Math.round(latestVol * eased));
    } catch {
      /* ignorar */
    }
    if (step >= totalSteps && ytFadeInTimer) {
      clearInterval(ytFadeInTimer);
      ytFadeInTimer = null;
    }
  }, 150);
}

/** Solicita arrancar un videoId concreto exactamente en `seconds` (re-exportado desde youtubeSeekGuard) */

function getOrCreatePortal(): HTMLElement {
  let portal = document.getElementById(PORTAL_ID);
  if (!portal) {
    portal = document.createElement("div");
    portal.id = PORTAL_ID;
    Object.assign(portal.style, {
      position: "fixed",
      left: "0px",
      top: "0px",
      width: "1px",
      height: "1px",
      transform: OFFSCREEN,
      overflow: "hidden",
      zIndex: "51",
      borderRadius: "12px",
      background: "#000",
      willChange: "transform",
      contain: "layout paint",
    });

    const mount = document.createElement("div");
    mount.id = MOUNT_ID;
    mount.style.cssText = "width:100%;height:100%;position:relative;";
    portal.appendChild(mount);

    // Controles nativos de YouTube habilitados: no bloquear clics sobre el iframe ni ocultar sus botones
    const shield = document.createElement("div");
    shield.id = SHIELD_ID;
    shield.setAttribute("aria-hidden", "true");
    shield.style.cssText =
      "position:absolute;inset:0;z-index:4;background:transparent;pointer-events:none;display:none;";
    portal.appendChild(shield);

    // Botón auxiliar de pantalla completa oculto por defecto para no tapar los botones nativos de YouTube (engranaje/fullscreen)
    const fsBtn = document.createElement("button");
    fsBtn.id = FULLSCREEN_BTN_ID;
    fsBtn.type = "button";
    fsBtn.innerHTML = MAXIMIZE_SVG;
    fsBtn.setAttribute("aria-label", "Agrandar video a pantalla completa");
    fsBtn.setAttribute("title", "Agrandar video a pantalla completa");
    fsBtn.style.display = "none";
    fsBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      toggleYouTubeVideoFullscreen();
    });
    portal.appendChild(fsBtn);

    document.body.appendChild(portal);

    if (!fullscreenListenerInstalled) {
      fullscreenListenerInstalled = true;
      const onFsChange = () => {
        syncFullscreenButtonIcon();
        syncPortalVirtualViewport();
        if (isPortalFullscreen()) {
          qualityFlushAttemptKey = "";
          applyQuality(true);
        } else {
          lastPlacedKey = "";
          applyTopHolder();
        }
      };
      const onFsResize = () => {
        if (isPortalFullscreen()) {
          syncPortalVirtualViewport();
        }
      };
      document.addEventListener("fullscreenchange", onFsChange);
      document.addEventListener("webkitfullscreenchange", onFsChange);
      window.addEventListener("resize", onFsResize, { passive: true });
    }

    // Responsive iframe styles: bloquea interacción interna de YouTube y escala el viewport virtual para ABR real (4K/1080p/720p/240p)
    if (!document.getElementById("aura-yt-responsive-style")) {
      const style = document.createElement("style");
      style.id = "aura-yt-responsive-style";
      style.textContent = `
        #${PORTAL_ID} iframe,
        #${PORTAL_ID} object,
        #${PORTAL_ID} embed {
          position: absolute !important;
          top: 0 !important;
          left: var(--yt-frame-left, 0px) !important;
          width: var(--yt-frame-width, 100%) !important;
          height: var(--yt-frame-height, 100%) !important;
          transform: scale(var(--yt-frame-scale, 1)) !important;
          transform-origin: 0 0 !important;
          border: 0 !important;
          border-radius: 0 !important;
          display: block !important;
          pointer-events: auto !important;
        }
        #${PORTAL_ID}[data-interactive="false"],
        #${PORTAL_ID}[data-interactive="false"] iframe,
        #${PORTAL_ID}[data-interactive="false"] object,
        #${PORTAL_ID}[data-interactive="false"] embed {
          pointer-events: none !important;
        }
        #${PORTAL_ID}:fullscreen,
        #${PORTAL_ID}:-webkit-full-screen {
          transform: none !important;
          left: 0 !important;
          top: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          border-radius: 0 !important;
          z-index: 2147483647 !important;
          pointer-events: auto !important;
          contain: none !important;
          will-change: auto !important;
          isolation: isolate !important;
        }
        #${PORTAL_ID}:fullscreen #${SHIELD_ID},
        #${PORTAL_ID}:-webkit-full-screen #${SHIELD_ID} {
          display: block !important;
          pointer-events: auto !important;
        }
        #${PORTAL_ID}:fullscreen #${FULLSCREEN_BTN_ID},
        #${PORTAL_ID}:-webkit-full-screen #${FULLSCREEN_BTN_ID} {
          display: inline-flex !important;
          right: 24px !important;
          bottom: 24px !important;
          width: auto !important;
          min-width: 42px !important;
          height: 42px !important;
          padding: 0 16px !important;
          gap: 8px !important;
          z-index: 2147483647 !important;
          pointer-events: auto !important;
          opacity: 0.96;
        }
        #${PORTAL_ID}.aura-yt-fs-idle:fullscreen #${FULLSCREEN_BTN_ID},
        #${PORTAL_ID}.aura-yt-fs-idle:-webkit-full-screen #${FULLSCREEN_BTN_ID} {
          opacity: 0.45;
        }
        #${PORTAL_ID}.aura-yt-fs-idle:fullscreen #${FULLSCREEN_BTN_ID}:hover,
        #${PORTAL_ID}.aura-yt-fs-idle:-webkit-full-screen #${FULLSCREEN_BTN_ID}:hover {
          opacity: 1;
        }
        #${FULLSCREEN_BTN_ID} {
          position: absolute;
          right: 12px;
          bottom: 12px;
          z-index: 12;
          width: 36px;
          height: 36px;
          border-radius: 9999px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: rgba(255, 255, 255, 0.94);
          background: rgba(12, 15, 24, 0.68);
          border: 1px solid rgba(255, 255, 255, 0.26);
          backdrop-filter: blur(16px) saturate(160%);
          -webkit-backdrop-filter: blur(16px) saturate(160%);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 8px 24px -6px rgba(0, 0, 0, 0.72);
          cursor: pointer;
          opacity: 0.84;
          transform: translateZ(0);
          transition: opacity 160ms ease, background-color 160ms ease, border-color 160ms ease;
          pointer-events: auto;
          user-select: none;
          -webkit-user-select: none;
          font-family: system-ui, -apple-system, sans-serif;
          font-size: 12px;
          font-weight: 600;
          letter-spacing: 0.01em;
          white-space: nowrap;
        }
        #${FULLSCREEN_BTN_ID} svg,
        #${FULLSCREEN_BTN_ID} span {
          pointer-events: none !important;
        }
        #${FULLSCREEN_BTN_ID}:hover {
          opacity: 1;
          background: rgba(255, 255, 255, 0.22);
          border-color: rgba(255, 255, 255, 0.45);
          color: #ffffff;
        }
        #${FULLSCREEN_BTN_ID}:active {
          background: rgba(255, 255, 255, 0.30);
        }
      `;
      document.head.appendChild(style);
    }
  }
  return portal;
}

/**
 * Garantiza un `<div id="aura-global-youtube-player-mount">` fresco dentro del portal
 * preservando el escudo de bloqueo y el único botón de pantalla completa.
 */
function ensurePortalMount(resetMount = false): HTMLElement {
  const portal = getOrCreatePortal();
  const shield = document.getElementById(SHIELD_ID);
  if (resetMount) {
    Array.from(portal.children).forEach((child) => {
      if (child.id !== SHIELD_ID && child.id !== FULLSCREEN_BTN_ID) {
        child.remove();
      }
    });
  }
  let mount = document.getElementById(MOUNT_ID);
  if (!mount || mount.tagName !== "DIV" || mount.parentElement !== portal) {
    Array.from(portal.children).forEach((child) => {
      if (child.id !== SHIELD_ID && child.id !== FULLSCREEN_BTN_ID) {
        child.remove();
      }
    });
    mount = document.createElement("div");
    mount.id = MOUNT_ID;
    mount.style.cssText = "width:100%;height:100%;position:relative;";
    if (shield && shield.parentElement === portal) {
      portal.insertBefore(mount, shield);
    } else {
      portal.appendChild(mount);
    }
  }
  return mount;
}

function placePortal(rect: {
  left: number;
  top: number;
  width: number;
  height: number;
  borderRadius?: string;
  interactive?: boolean;
  zIndex?: number;
  cropScaleX?: number;
  showFullscreenButton?: boolean;
  maskImage?: string;
  maskComposite?: string;
}) {
  // Medios píxeles para la posición y enteros para el tamaño: evita iframes borrosos
  const x = Math.round(rect.left * 2) / 2;
  const y = Math.round(rect.top * 2) / 2;
  const w = Math.round(rect.width);
  const h = Math.round(rect.height);
  const radius = rect.borderRadius || "12px";
  const interactive = rect.interactive !== false;
  const z = rect.zIndex ?? 51;
  const cropX = rect.cropScaleX && rect.cropScaleX > 1.01 ? Math.min(2, rect.cropScaleX) : 1;
  const maskImage = rect.maskImage || "";
  const maskComposite = rect.maskComposite || "";
  const key = `${x}|${y}|${w}|${h}|${radius}|${interactive}|${z}|${cropX.toFixed(3)}|${rect.showFullscreenButton !== false}|${maskImage}|${maskComposite}`;
  if (key === lastPlacedKey) return; // sin cambios: no se toca el DOM
  const wasHidden =
    lastPlacedKey === "" || lastPlacedKey === "hidden" || lastPlacedKey === "hidden-keepalive";
  lastPlacedKey = key;

  if (isPortalFullscreen()) return;
  const portal = getOrCreatePortal();
  portal.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  portal.style.width = `${w}px`;
  portal.style.height = `${h}px`;
  portal.style.opacity = "1";
  portal.style.borderRadius = radius;
  portal.style.pointerEvents = interactive ? "auto" : "none";
  portal.dataset.interactive = interactive ? "true" : "false";
  const maskedStyle = portal.style as CSSStyleDeclaration & {
    webkitMaskImage?: string;
    webkitMaskComposite?: string;
  };
  maskedStyle.maskImage = maskImage;
  maskedStyle.webkitMaskImage = maskImage;
  maskedStyle.maskComposite = maskComposite;
  maskedStyle.webkitMaskComposite = maskComposite === "intersect" ? "source-in" : "";
  const shieldEl = document.getElementById(SHIELD_ID);
  const fsBtnEl = document.getElementById(FULLSCREEN_BTN_ID);
  if (shieldEl) shieldEl.style.display = "none";
  if (fsBtnEl) fsBtnEl.style.display = "none";
  // El z-index lo decide quien aloja el vídeo: el Modo Cine vive en z-[80], así que el
  // portal tiene que quedar por encima o el vídeo se ve detrás del fondo negro con blur.
  portal.style.zIndex = String(z);
  lastPlacedVisualSize = { width: w, height: h, cropX };
  syncPortalVirtualViewport();

  // Solo al reaparecer desde estado oculto (no en micro-ajustes de layout) aseguramos que Chromium
  // no haya suspendido el iframe ni aplicamos calidad repetidamente (evita re-buffering DASH).
  if (wasHidden) {
    if (latest.isPlaying && ytPlayerReady && ytPlayer) {
      if (portalResumeTimer) clearTimeout(portalResumeTimer);
      portalResumeTimer = setTimeout(() => {
        portalResumeTimer = null;
        try {
          const st = ytPlayer?.getPlayerState?.();
          if (latest.isPlaying && st === window.YT?.PlayerState?.PAUSED) {
            ytPlayer?.playVideo?.();
          }
        } catch {
          /* ignorar */
        }
      }, 220);
    }
    qualityFlushAttemptKey = "";
    applyQuality(true);
  }
}

function hidePortal() {
  const keepAlive = Boolean(latest.videoId);
  const nextKey = keepAlive ? "hidden-keepalive" : "hidden";
  if (lastPlacedKey === nextKey) return;
  lastPlacedKey = nextKey;
  if (isPortalFullscreen()) return;
  const portal = document.getElementById(PORTAL_ID);
  if (portal) {
    const shieldEl = document.getElementById(SHIELD_ID);
    const fsBtnEl = document.getElementById(FULLSCREEN_BTN_ID);
    if (shieldEl) shieldEl.style.display = "none";
    if (fsBtnEl) fsBtnEl.style.display = "none";
    lastPlacedVisualSize = null;
    portal.dataset.interactive = "false";
    const maskedStyle = portal.style as CSSStyleDeclaration & {
      webkitMaskImage?: string;
      webkitMaskComposite?: string;
    };
    maskedStyle.maskImage = "";
    maskedStyle.webkitMaskImage = "";
    maskedStyle.maskComposite = "";
    maskedStyle.webkitMaskComposite = "";
    if (keepAlive) {
      // Micro-portal 200x112px en viewport (opacity 0.01): evita Occlusion Throttling en Chromium.
      portal.style.transform = "translate3d(0px, 0px, 0)";
      portal.style.width = "200px";
      portal.style.height = "112px";
      portal.style.opacity = "0.01";
      portal.style.zIndex = "0";
      portal.style.pointerEvents = "none";
      syncPortalVirtualViewport();
    } else {
      portal.style.setProperty("--yt-frame-width", "100%");
      portal.style.setProperty("--yt-frame-height", "100%");
      portal.style.setProperty("--yt-frame-scale", "1");
      portal.style.setProperty("--yt-frame-left", "0px");
      portal.style.transform = OFFSCREEN;
      portal.style.width = "1px";
      portal.style.height = "1px";
      portal.style.opacity = "0";
      portal.style.pointerEvents = "none";
    }
  }
}

/**
 * Oculta inmediatamente el portal singleton de YouTube (`#aura-yt-singleton-portal`)
 * sin detener el audio de fondo ni dejar un overlay negro `z-65` sobre Home/Collections.
 */
export function forceHideYouTubeVideoPortal(): void {
  if (pendingHideTimer) {
    clearTimeout(pendingHideTimer);
    pendingHideTimer = null;
  }
  activeHolders.clear();
  hidePortal();
  useAestheticStore.getState().setYouTubeVideoVisible(false);
}

const MAX_IFRAME_FALLBACK_ATTEMPTS = 32;
const iframeFallbackAttemptedIds = new Set<string>();

export function hasExhaustedIframeFallback(videoId: string): boolean {
  const clean = String(videoId || "").trim().replace(/^yt_/, "");
  return Boolean(clean && iframeFallbackAttemptedIds.has(clean));
}

export function markIframeFallbackAttempted(videoId: string): void {
  const clean = String(videoId || "").trim().replace(/^yt_/, "");
  if (!clean) return;
  if (iframeFallbackAttemptedIds.has(clean)) iframeFallbackAttemptedIds.delete(clean);
  iframeFallbackAttemptedIds.add(clean);
  while (iframeFallbackAttemptedIds.size > MAX_IFRAME_FALLBACK_ATTEMPTS) {
    const oldest = iframeFallbackAttemptedIds.values().next().value;
    if (oldest !== undefined) iframeFallbackAttemptedIds.delete(oldest);
    else break;
  }
}

export function resetIframeFallbackAttempts(): void {
  iframeFallbackAttemptedIds.clear();
}

if (typeof window !== "undefined") {
  window.addEventListener("aura:purge-memory-caches", () => {
    resetIframeFallbackAttempts();
  });
}

/**
 * Promueve de forma unificada la pista actual de stream nativo (`isIframePlayback: false`)
 * al motor IFrame oficial de YouTube (`GlobalYouTubePlayer`), asegurando cero doble audio,
 * preservando `currentTime` y evitando bucles infinitos mediante `iframeFallbackAttemptedIds`.
 */
export function promoteCurrentTrackToYouTubeIframeFallback(
  videoId?: string,
  reason?: string
): boolean {
  const state = usePlayerStore.getState();
  const cur = state.currentTrack;
  const ytId = String(
    videoId ||
    cur?.youtubeId ||
    (cur?.id?.startsWith("yt_") && cur.id.length > 3 ? cur.id.slice(3) : "") ||
    ""
  )
    .trim()
    .replace(/^yt_/, "");

  if (!cur || !ytId) return false;
  if (
    videoId &&
    cur.youtubeId &&
    cur.youtubeId !== ytId &&
    cur.id !== `yt_${ytId}`
  ) {
    return false;
  }
  if (cur.isIframePlayback === true) return true;
  if (hasExhaustedIframeFallback(ytId)) return false;

  markIframeFallbackAttempted(ytId);

  const engineTime = audioEngine.getCurrentTime();
  const resumeSec =
    Number.isFinite(engineTime) && engineTime > 0.25
      ? engineTime
      : positionClock.nowSeconds();
  if (Number.isFinite(resumeSec) && resumeSec > 1) {
    setPendingYouTubeStartSeek(ytId, resumeSec);
  }

  audioEngine.releaseSources();
  audioEngine.setIframeMode(true);

  const iframeTrack = {
    ...cur,
    youtubeId: ytId,
    isIframePlayback: true,
    url: undefined,
  };

  if (cur.sourceType === "spotify" && state.isSpotifyYouTubeFallback) {
    usePlayerStore.setState((st) => ({
      currentTrack: iframeTrack,
      audioError: null,
      isSpotifyYouTubeFallback: true,
      spotifyConnectMode: "youtube-fallback",
      activePlaybackBackend: "youtube-iframe",
      playbackStatus: "loading",
      playbackMessage: reason || `YT Music Bridge (IFrame): ${cur.title}`,
      queue: st.queue.map((q) =>
        q.id === cur.id || (Boolean(cur.spotifyUri) && q.spotifyUri === cur.spotifyUri)
          ? iframeTrack
          : q
      ),
    }));
    return true;
  }

  usePlayerStore.setState((st) => {
    const hasInQueue = st.queue.some(
      (q) =>
        q.id === cur.id ||
        (Boolean(ytId) && (q.youtubeId === ytId || q.id === `yt_${ytId}`))
    );
    const nextQueue = hasInQueue
      ? st.queue.map((q) =>
        q.id === cur.id ||
          (Boolean(ytId) && (q.youtubeId === ytId || q.id === `yt_${ytId}`))
          ? iframeTrack
          : q
      )
      : [...st.queue, iframeTrack];
    const nextIndex = hasInQueue ? st.queueIndex : nextQueue.length - 1;
    return {
      currentTrack: iframeTrack,
      audioError: null,
      activePlaybackBackend: "youtube-iframe",
      playbackStatus: "loading",
      playbackMessage: reason || `Activando reproductor YouTube: ${cur.title}`,
      queue: nextQueue,
      queueIndex: nextIndex,
    };
  });
  return true;
}

interface HolderEntry {
  left: number;
  top: number;
  width: number;
  height: number;
  borderRadius: string;
  interactive: boolean;
  zIndex: number;
  cropScaleX?: number;
  showFullscreenButton?: boolean;
  maskImage?: string;
  maskComposite?: string;
}

/**
 * Registro priorizado por z-index de todos los huecos de vídeo montados simultáneamente
 * (p. ej. MiniPlayer z=51 + Cover Flow z=72 + Video Theater z=85). Evita que dos huecos
 * se roben el iframe mutuamente cada 50 ms (causa principal de congelamiento de YouTube).
 */
const activeHolders = new Map<string, HolderEntry>();
let pendingHideTimer: ReturnType<typeof setTimeout> | null = null;
/** Mientras se rescata un vídeo bloqueado (Error 101/150), impide que el portal muestre la pantalla de error de YouTube. */
let rescuingPortalVideoId: string | null = null;

function applyTopHolder() {
  if (rescuingPortalVideoId && rescuingPortalVideoId === latest.videoId) {
    hidePortal();
    useAestheticStore.getState().setYouTubeVideoVisible(false);
    return;
  }
  let winner: HolderEntry | null = null;
  for (const entry of activeHolders.values()) {
    if (!winner || entry.zIndex >= winner.zIndex) {
      winner = entry;
    }
  }
  if (winner) {
    if (pendingHideTimer) {
      clearTimeout(pendingHideTimer);
      pendingHideTimer = null;
    }
    placePortal(winner);
    useAestheticStore.getState().setYouTubeVideoVisible(true);
    return;
  }
  // Pequeña ventana de traspaso (55 ms) para que al pasar el vídeo de Letras → Cover Flow
  // no se encoja el iframe a 200×112 y vuelva a expandirse (evita reinicio del decodificador GPU).
  if (!pendingHideTimer) {
    pendingHideTimer = setTimeout(() => {
      pendingHideTimer = null;
      if (activeHolders.size === 0) {
        hidePortal();
        useAestheticStore.getState().setYouTubeVideoVisible(false);
      }
    }, 55);
  }
}

/* ──────────────────────────────────────────────────────────────
   Singleton YT.Player (nivel de módulo)
────────────────────────────────────────────────────────────── */
let ytPlayer: any = null;
let ytPlayerReady = false;

const ENDED_DEDUPE_WINDOW_MS = 1500;
let lastEndedGuard: { videoId: string; at: number } | null = null;

/** Guard por `videoId` + ventana de 1.5s para evitar que un mismo `ENDED` salte dos canciones. */
export function shouldHandleYouTubeEnded(videoId: string, now = Date.now()): boolean {
  const cleanId = String(videoId || "").replace(/^yt_/, "").trim();
  if (!cleanId) return true;
  if (
    lastEndedGuard &&
    lastEndedGuard.videoId === cleanId &&
    now - lastEndedGuard.at < ENDED_DEDUPE_WINDOW_MS
  ) {
    return false;
  }
  lastEndedGuard = { videoId: cleanId, at: now };
  return true;
}

export function resetYouTubeEndedGuard(): void {
  lastEndedGuard = null;
}

/** Valida que el reproductor exista, esté listo (`onReady`) y su `<iframe>` siga conectado al DOM. */
export function canInvokeYouTubePlayerApi(player: any, isReady: boolean): boolean {
  if (!player || !isReady) return false;
  try {
    const iframe = player.getIframe?.() as HTMLIFrameElement | null;
    return Boolean(iframe && iframe.isConnected);
  } catch {
    return false;
  }
}

/** Solo permite liberar el iframe por inactividad cuando no hay fallback IFrame ni carga/reproducción activa. */
export function shouldAllowIdleReset(state: {
  latestVideoId?: string;
  isIframePlayback?: boolean;
  isPlaying: boolean;
  playbackStatus?: string;
  sourceType?: string;
}): boolean {
  if (state.latestVideoId) return false;
  if (state.isIframePlayback === true) return false;
  if (state.sourceType === "youtube" && state.isPlaying) return false;
  if (
    state.playbackStatus === "loading" ||
    state.playbackStatus === "retrying" ||
    state.playbackStatus === "searching"
  ) {
    return false;
  }
  return true;
}

/** Cola de comandos diferidos cuando la API todavía se está montando/adjuntando al DOM. */
export type PendingYouTubeCommand =
  | { type: "load"; videoId: string; startSeconds?: number; play?: boolean }
  | { type: "play" }
  | { type: "pause" }
  | { type: "seek"; seconds: number }
  | { type: "volume"; volume: number; muted: boolean };

let pendingCommands: PendingYouTubeCommand[] = [];

function queuePendingYouTubeCommand(cmd: PendingYouTubeCommand): void {
  if (cmd.type === "play" || cmd.type === "pause") {
    pendingCommands = pendingCommands.filter((c) => c.type !== "play" && c.type !== "pause");
  } else {
    pendingCommands = pendingCommands.filter((c) => c.type !== cmd.type);
  }
  pendingCommands.push(cmd);
}

function flushPendingYouTubeCommands(player: any): void {
  if (!canInvokeYouTubePlayerApi(player, ytPlayerReady) || pendingCommands.length === 0) return;
  const queued = pendingCommands;
  pendingCommands = [];
  const order: Record<PendingYouTubeCommand["type"], number> = {
    volume: 0,
    load: 1,
    seek: 2,
    play: 3,
    pause: 3,
  };
  queued.sort((a, b) => order[a.type] - order[b.type]);
  for (const cmd of queued) {
    try {
      if (cmd.type === "volume") {
        player.setVolume?.(cmd.muted ? 0 : Math.round(cmd.volume * 100));
      } else if (cmd.type === "load") {
        ytCurrentVideoId = cmd.videoId;
        lastQuality = "";
        if (cmd.startSeconds && cmd.startSeconds > 0) {
          player.loadVideoById?.({ videoId: cmd.videoId, startSeconds: cmd.startSeconds });
        } else {
          player.loadVideoById?.(cmd.videoId);
        }
      } else if (cmd.type === "seek") {
        player.seekTo?.(cmd.seconds, true);
      } else if (cmd.type === "play") {
        player.playVideo?.();
      } else if (cmd.type === "pause") {
        player.pauseVideo?.();
      }
    } catch {
      /* ignorar si el iframe cambió durante el vaciado */
    }
  }
}

/** Verifica que `ytPlayer` esté listo Y su `<iframe>` siga conectado al DOM (evita spam de www-widgetapi.js). */
function isYtPlayerAttached(): boolean {
  return canInvokeYouTubePlayerApi(ytPlayer, ytPlayerReady);
}

// Sincronizar velocidad de reproducción de AudioEngine/LinerAudioFx con el iframe activo de YouTube
let desiredYouTubePlaybackRate = 1.0;

function applyYouTubePlaybackRate(targetPlayer: any, rawRate: number): void {
  if (!targetPlayer || typeof targetPlayer.setPlaybackRate !== "function") return;
  const clamped = Math.max(0.25, Math.min(2, rawRate));
  try {
    const avail: number[] =
      typeof targetPlayer.getAvailablePlaybackRates === "function"
        ? targetPlayer.getAvailablePlaybackRates()
        : [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
    let chosen = clamped;
    if (Array.isArray(avail) && avail.length > 0) {
      chosen = avail.reduce((best, cur) =>
        Math.abs(cur - clamped) < Math.abs(best - clamped) ? cur : best
        , avail[0]);
    }
    targetPlayer.setPlaybackRate(chosen);
  } catch {
    /* ignorar si el iframe aún no acepta playbackRate */
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("aura:playback-speed", (ev: Event) => {
    const rate = Number((ev as CustomEvent<{ rate?: number }>).detail?.rate);
    if (!Number.isFinite(rate)) return;
    desiredYouTubePlaybackRate = Math.max(0.25, Math.min(2, rate));
    if (ytPlayer && ytPlayerReady) {
      applyYouTubePlaybackRate(ytPlayer, desiredYouTubePlaybackRate);
    }
  });
}
let ytCurrentVideoId = "";
let ytPlayerCreatedAt = 0;
let ytHost: "https://www.youtube.com" | "https://www.youtube-nocookie.com" =
  "https://www.youtube.com";
let activeWatchdogVideoId: string | null = null;
let lastQuality = "";
let errorRetries: Record<string, number> = {};
let readyTimer: ReturnType<typeof setTimeout> | undefined;

/** Destruye el reproductor y recrea un nodo de montaje limpio para evitar `onReady` perdidos. */
function resetPlayer(reason: string, switchToStandardHost = false) {
  if (readyTimer) {
    clearTimeout(readyTimer);
    readyTimer = undefined;
  }
  try {
    ytPlayer?.destroy?.();
  } catch {
    /* el iframe puede estar ya desmontado */
  }
  ytPlayer = null;
  ytPlayerReady = false;
  ytCurrentVideoId = "";
  ytPlayerCreatedAt = 0;
  lastQuality = "";
  lastPlacedKey = "";
  lastPlacedVisualSize = null;
  if (switchToStandardHost && ytHost !== "https://www.youtube.com") {
    ytHost = "https://www.youtube.com";
  }
  if (typeof document !== "undefined") {
    ensurePortalMount(true);
  }
  console.warn("[YT] Reproductor reiniciado:", reason);
}

// Último estado deseado. Se actualiza en cada render del controlador: así los callbacks del
// iframe (que pueden dispararse mucho después) nunca usan un videoId o un estado obsoletos.
const latest: { videoId?: string; isPlaying: boolean } = { videoId: undefined, isPlaying: false };

// Manejadores vigentes: los eventos del iframe viven mucho más que un render, así que leen de aquí
// y no de los callbacks capturados al crear el reproductor (que quedarían obsoletos).
const liveHandlers: {
  onEnded: (videoId?: string) => void;
  onUnavailable?: (videoId: string, reason: YouTubeFailureReason) => void;
} = {
  onEnded: () => { },
};

/** `true` si el evento corresponde al vídeo que el reproductor tiene cargado ahora mismo.
 *  Un callback tardío del vídeo anterior no debe atribuirse a la canción en curso. */
function isCurrentVideoEvent(): boolean {
  return Boolean(ytCurrentVideoId) && ytCurrentVideoId === latest.videoId;
}

/**
 * Calidad del vídeo con histéresis y enfriamiento.
 *
 * `setPlaybackQuality` provoca un re-buffer: al abrir el Modo Cine el ancho visible pasa de
 * ~340 px a ~1040 px en 600 ms, y la versión anterior cambiaba de calidad en cada umbral
 * (small → medium → large → hd720) nada más arrancar. Eso era el «se pone a cargar y va
 * lento». Ahora: se espera a que el tamaño se estabilice, hay un margen del 25 % para no
 * cambiar por unos píxeles y nunca se cambia mientras el vídeo está cargando o recién
 * arrancado.
 */
let qualityFlushTimer: ReturnType<typeof setTimeout> | null = null;
let qualityFlushAttemptKey = "";
const QUALITY_RANK: Record<string, number> = {
  tiny: 1,
  small: 2,
  medium: 3,
  large: 4,
  hd720: 5,
  hd1080: 6,
  hd1440: 7,
  hd2160: 8,
  highres: 9,
};

function syncReportedYouTubeQuality() {
  if (!isYtPlayerAttached()) return;
  try {
    const active = typeof ytPlayer.getPlaybackQuality === "function" ? ytPlayer.getPlaybackQuality() : null;
    const levels = Array.isArray(ytPlayer.getAvailableQualityLevels?.())
      ? (ytPlayer.getAvailableQualityLevels() as string[]).filter((q) => q && q !== "auto")
      : [];
    streamingPrefsService.setActivePlaybackQuality(typeof active === "string" ? active : null, levels);
  } catch {
    /* ignorar */
  }
}

/**
 * Aplica la calidad de vídeo elegida en Configuración (`high` = Más alta, `medium` = Medio,
 * `saver` = Ahorro de datos) sobre el reproductor YouTube IFrame API.
 * Combina viewport virtual (para guiar el ABR de YouTube hasta 1080p/1440p/4K sin tope 720p),
 * `setPlaybackQualityRange`/`setPlaybackQuality` y vaciado de buffer MSE cuando el usuario cambia
 * la calidad manualmente desde Configuración.
 */
function applyQuality(force = false, fromUserSettingChange = false) {
  syncPortalVirtualViewport();
  if (!isYtPlayerAttached() || !ytCurrentVideoId) return;
  const isVideoVisible =
    isPortalFullscreen() || (lastPlacedKey !== "hidden" && lastPlacedKey !== "hidden-keepalive");
  const pref = streamingPrefsService.getYouTubeQualityPreference(isVideoVisible);
  // Clave separada por modo visible (:v) vs audio oculto (:a): al abrir vídeo tras escuchar en
  // segundo plano (200×112), fuerza el salto real de 240p/360p hacia 1080p/1440p/4K, mientras
  // que en traspasos Letras ↔ Cover Flow (donde siempre está :v) nunca re-buferea.
  const qualityKey = `${ytCurrentVideoId}:${pref.mode}:${isVideoVisible ? "v" : "a"}`;
  if (!force && lastQuality === qualityKey) return;
  try {
    const rawLevels: string[] = Array.isArray(ytPlayer.getAvailableQualityLevels?.())
      ? ytPlayer.getAvailableQualityLevels()
      : [];
    const levels = rawLevels.filter((q) => q && q !== "auto");

    let target: string;
    if (pref.mode === "high") {
      // Buscar siempre la resolución más alta REAL disponible en el vídeo (4K -> 1440p -> 1080p -> 720p)
      target = pref.preferredOrder.find((q) => levels.includes(q)) || levels[0] || pref.fallback;
    } else if (pref.mode === "saver") {
      target =
        pref.preferredOrder.find((q) => levels.includes(q)) ||
        levels[levels.length - 1] ||
        pref.fallback;
    } else {
      target = pref.preferredOrder.find((q) => levels.includes(q)) || pref.fallback;
    }

    if (typeof ytPlayer.setPlaybackQualityRange === "function") {
      ytPlayer.setPlaybackQualityRange(target, target);
    }
    if (typeof ytPlayer.setPlaybackQuality === "function") {
      ytPlayer.setPlaybackQuality(target);
    }

    // Solo congelar `lastQuality` cuando ya conocemos los niveles reales del vídeo;
    // en `onReady` a veces `levels` llega vacío y debemos reaplicar al iniciar `PLAYING`.
    if (levels.length > 0) {
      lastQuality = qualityKey;
    }
    syncReportedYouTubeQuality();

    if (qualityFlushTimer) {
      clearTimeout(qualityFlushTimer);
      qualityFlushTimer = null;
    }

    // Si el usuario cambió la calidad desde Configuración (o si en modo "Más alta" YouTube quedó
    // atascado en <=720p habiendo >=1080p disponible), vaciar el buffer MSE en el mismo segundo exacto
    // como máximo una vez por vídeo/modo para evitar bucles en redes lentas.
    const flushKey = `${ytCurrentVideoId}:${pref.mode}:${isVideoVisible ? "v" : "a"}`;
    const targetRank = QUALITY_RANK[target] ?? 0;
    const shouldVerifyUpgrade =
      isVideoVisible &&
      (fromUserSettingChange ||
        (pref.mode === "high" &&
          qualityFlushAttemptKey !== flushKey &&
          targetRank >= 5));

    if (shouldVerifyUpgrade) {
      if (fromUserSettingChange) {
        qualityFlushAttemptKey = "";
      }
      const targetVideoId = ytCurrentVideoId;
      qualityFlushTimer = setTimeout(() => {
        qualityFlushTimer = null;
        if (!isYtPlayerAttached() || ytCurrentVideoId !== targetVideoId) return;
        try {
          const currentQ = String(ytPlayer.getPlaybackQuality?.() || "");
          const currentRank = QUALITY_RANK[currentQ] ?? 0;
          // Cuando el usuario selecciona manualmente la calidad en Ajustes, siempre vaciamos el buffer MSE
          // en el mismo segundo exacto tras aplicar el nuevo viewport virtual para forzar el salto real de ABR.
          const mismatch =
            fromUserSettingChange ||
            (pref.mode === "high" && targetRank >= 5 && (currentRank === 0 || currentRank < targetRank));

          if (mismatch) {
            qualityFlushAttemptKey = flushKey;
            const curSec = Math.max(0, Number(ytPlayer.getCurrentTime?.() || 0));
            const wasPlaying = latest.isPlaying;
            syncPortalVirtualViewport();
            if (typeof ytPlayer.setPlaybackQualityRange === "function") {
              ytPlayer.setPlaybackQualityRange(target, target);
            }
            if (typeof ytPlayer.setPlaybackQuality === "function") {
              ytPlayer.setPlaybackQuality(target);
            }
            if (curSec > 0.2) {
              youtubeSeekGuard.requestSeek(curSec, true);
            }
            if (wasPlaying) {
              ytPlayer.loadVideoById?.({
                videoId: targetVideoId,
                startSeconds: curSec,
                suggestedQuality: target,
              });
            } else if (typeof ytPlayer.cueVideoById === "function") {
              ytPlayer.cueVideoById({
                videoId: targetVideoId,
                startSeconds: curSec,
                suggestedQuality: target,
              });
            }
          }
          syncReportedYouTubeQuality();
        } catch {
          /* ignorar */
        }
      }, fromUserSettingChange ? 180 : 650);
    }
  } catch {
    /* YouTube gestionará automáticamente el ABR si el nivel no está listo aún */
  }
}

function playSafe() {
  if (!latest.videoId || !latest.isPlaying || !isYtPlayerAttached()) return;
  try {
    ytPlayer?.playVideo?.();
  } catch {
    /* ignorar */
  }
}

/** Crea el reproductor o cambia de video. Siempre usa `latest`, nunca variables capturadas. */
function createOrUpdatePlayer(_handlers: {
  onEnded: (videoId?: string) => void;
  onUnavailable?: (videoId: string, reason: YouTubeFailureReason) => void;
}) {
  const videoId = latest.videoId;
  if (!window.YT || !window.YT.Player || !videoId) return;
  getOrCreatePortal();

  // Si el reproductor existía pero su iframe fue desconectado del DOM, reiniciarlo de inmediato
  if (ytPlayer && ytPlayerReady && !isYtPlayerAttached()) {
    resetPlayer("iframe desconectado del DOM antes de cargar vídeo");
  }

  // Si el reproductor se está inicializando aún, NO lo destruimos al cambiar de vídeo:
  // `onReady` lee `latest.videoId` y cargará el vídeo más reciente en cuanto termine de arrancar.
  // Sólo se recrea si lleva atascado más del presupuesto completo (`YT_READY_TIMEOUT_MS`).
  if (ytPlayer && !ytPlayerReady) {
    if (ytPlayerCreatedAt > 0 && performance.now() - ytPlayerCreatedAt > YT_READY_TIMEOUT_MS) {
      resetPlayer("la inicialización anterior agotó el tiempo", true);
    } else {
      return;
    }
  }

  if (!ytPlayer) {
    try {
      const mountEl = ensurePortalMount(true);
      ytPlayerCreatedAt = performance.now();
      const safeOrigin =
        typeof window !== "undefined" &&
          window.location?.origin &&
          window.location.origin !== "null"
          ? window.location.origin
          : undefined;
      ytPlayer = new window.YT.Player(mountEl, {
        videoId,
        host: ytHost,
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          enablejsapi: 1,
          fs: 0,
          iv_load_policy: 3,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          vq: streamingPrefsService.getSuggestedYouTubeQuality(true),
          origin: safeOrigin,
          widget_referrer: safeOrigin,
        },
        events: {
          onPlaybackQualityChange: () => {
            syncReportedYouTubeQuality();
          },
          onReady: (e: { target: any }) => {
            if (e.target !== ytPlayer) {
              try {
                e.target?.destroy?.();
              } catch {
                /* ignorar */
              }
              return;
            }
            const readyIframeCheck = e.target.getIframe?.() as HTMLIFrameElement | null;
            if (!readyIframeCheck || !readyIframeCheck.isConnected) {
              resetPlayer("onReady recibido sobre iframe desconectado del DOM");
              return;
            }
            if (readyTimer) {
              clearTimeout(readyTimer);
              readyTimer = undefined;
            }
            ytPlayerReady = true;
            try {
              const readyIframe = e.target.getIframe?.() as HTMLIFrameElement | null;
              if (readyIframe) {
                readyIframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
                readyIframe.setAttribute("allow", "autoplay; encrypted-media; fullscreen; picture-in-picture");
              }
            } catch {
              /* ignorar */
            }
            const store = usePlayerStore.getState();
            e.target.setVolume(store.isMuted ? 0 : Math.round(store.volume * 100));
            // Si mientras cargaba se cambió a Spotify/local, pausar inmediatamente sin reproducir
            if (!latest.videoId) {
              try {
                e.target.pauseVideo?.();
              } catch {
                /* ignorar */
              }
              return;
            }
            // Si mientras cargaba se eligió otro video, se cambia ahora ANTES de vaciar seeks pendientes
            if (latest.videoId !== ytCurrentVideoId) {
              ytCurrentVideoId = latest.videoId;
              lastQuality = "";
              e.target.loadVideoById(latest.videoId);
            }
            flushPendingYouTubeCommands(e.target);
            applyQuality();
            const readyDur = e.target.getDuration?.();
            if (readyDur && readyDur > 0) usePlayerStore.getState().setDuration(readyDur);
            const queuedSeek = youtubeSeekGuard.consumePendingOnReady();
            const startSeek =
              queuedSeek !== null
                ? queuedSeek
                : consumePendingYouTubeStartSeek(latest.videoId);
            if (startSeek !== null) {
              try {
                if (queuedSeek === null) {
                  youtubeSeekGuard.requestSeek(startSeek, true);
                }
                e.target.seekTo?.(startSeek, true);
                positionClock.syncSeconds(startSeek, latest.isPlaying);
                usePlayerStore.getState().setCurrentTime(startSeek);
              } catch {
                /* ignorar */
              }
            }
            if (latest.isPlaying) {
              e.target.playVideo();
            } else if (startSeek !== null) {
              try {
                e.target.pauseVideo?.();
              } catch {
                /* ignorar */
              }
            }
          },
          onStateChange: (e: { data: number; target: any }) => {
            const YTS = window.YT?.PlayerState;
            if (!YTS) return;
            const eventVideoId = ytCurrentVideoId;
            const isCurrent = eventVideoId === latest.videoId;

            if (e.data === YTS.PLAYING) {
              if (!isCurrent) return; // evento tardío de un vídeo ya reemplazado
              // Si el usuario pausó explícitamente o buscó estando en pausa, respetar la pausa
              // en vez de dejar que un evento PLAYING tardío del iframe reanude solo.
              if (
                !latest.isPlaying &&
                (performance.now() < userPauseIntentUntil || youtubeSeekGuard.hasActiveWindow())
              ) {
                try {
                  e.target.pauseVideo?.();
                } catch {
                  /* ignorar */
                }
                return;
              }
              pauseRecoveryAttempts = 0;
              if (rescuingPortalVideoId === eventVideoId) {
                rescuingPortalVideoId = null;
                applyTopHolder();
              }
              if (eventVideoId) bandwidthWatchService.playing(eventVideoId);
              applyQuality();
              if (desiredYouTubePlaybackRate !== 1.0) {
                applyYouTubePlaybackRate(e.target, desiredYouTubePlaybackRate);
              }
              const startSecOnPlay = consumePendingYouTubeStartSeek(eventVideoId);
              if (startSecOnPlay !== null) {
                try {
                  youtubeSeekGuard.requestSeek(startSecOnPlay, true);
                  e.target.seekTo?.(startSecOnPlay, true);
                  positionClock.syncSeconds(startSecOnPlay, true);
                } catch {
                  /* ignorar */
                }
              }
              const state = usePlayerStore.getState();
              state.setIsPlaying(true);
              runYouTubeFadeIn(e.target, eventVideoId);
              state.setPlaybackStatus(
                'playing',
                state.currentTrack ? `Reproduciendo: ${state.currentTrack.title}` : null
              );
              const dur = e.target.getDuration?.();
              if (dur && dur > 0) usePlayerStore.getState().setDuration(dur);
              notifyYouTubeEvent({ type: 'playing', videoId: eventVideoId });
            } else if (e.data === YTS.BUFFERING) {
              if (!isCurrent) return;
              const state = usePlayerStore.getState();
              // El pipeline de fallback ya comunica «retrying/loading» con su propio mensaje.
              if (!getActiveYouTubeSession()) {
                state.setPlaybackStatus(
                  'loading',
                  state.currentTrack ? `Cargando desde YouTube: ${state.currentTrack.title}` : 'Cargando desde YouTube…'
                );
              }
            } else if (e.data === YTS.PAUSED) {
              if (!isCurrent || !latest.videoId) return;
              // Un video cargándose, moviéndose de slot o pausado por Chromium puede reportar PAUSED:
              // respetar siempre pausa explícita del usuario y reanudar escalonadamente en caso contrario.
              if (!latest.isPlaying || performance.now() < userPauseIntentUntil) {
                usePlayerStore.getState().setIsPlaying(false);
              } else if (pauseRecoveryAttempts < 6) {
                const delays = [400, 900, 1500, 2200, 3000, 4000];
                const delay = delays[pauseRecoveryAttempts] ?? 2200;
                pauseRecoveryAttempts += 1;
                setTimeout(playSafe, delay);
              }
            } else if (e.data === YTS.ENDED) {
              const resolvedEventVid =
                eventVideoId ||
                (typeof e.target?.getVideoData === "function"
                  ? String(e.target.getVideoData()?.video_id || "")
                  : "") ||
                latest.videoId ||
                "";
              const stNow = usePlayerStore.getState();
              const storeTrack = stNow.currentTrack;
              const storeVid =
                storeTrack?.youtubeId ||
                (storeTrack?.id?.startsWith("yt_") ? storeTrack.id.replace(/^yt_/, "") : "");
              const isActiveFallback =
                Boolean(resolvedEventVid) &&
                (resolvedEventVid === latest.videoId ||
                  (storeTrack?.isIframePlayback !== false && resolvedEventVid === storeVid));
              if (!isActiveFallback) return;
              if (!shouldHandleYouTubeEnded(resolvedEventVid)) return;
              notifyYouTubeEvent({ type: "ended", videoId: resolvedEventVid });
              liveHandlers.onEnded(resolvedEventVid);
            } else if (e.data === YTS.CUED || e.data === YTS.UNSTARTED) {
              if (isCurrent && latest.videoId && latest.isPlaying) setTimeout(playSafe, 300);
            }
          },
          onError: (e: { data: number }) => {
            const id = ytCurrentVideoId || latest.videoId || '';
            if (!id) return;

            // 5 = error del reproductor HTML5: se reintenta una vez desde el mismo punto
            if (e.data === 5 && (errorRetries[id] ?? 0) < 1) {
              errorRetries[id] = (errorRetries[id] ?? 0) + 1;
              try {
                const t = ytPlayer?.getCurrentTime?.() || 0;
                ytPlayer?.loadVideoById?.({ videoId: id, startSeconds: t });
              } catch {
                /* ignorar */
              }
              return;
            }

            const reason = classifyYouTubeErrorCode(e.data);
            if (reason === 'NOT_EMBEDDABLE' || reason === 'VIDEO_UNAVAILABLE') {
              markYouTubeVideoUnplayable(id);
            }
            // El intento en curso o el vigilante de arranque se enteran por el bus (fail-fast).
            notifyYouTubeEvent({ type: 'error', videoId: id, reason, code: e.data });

            // Si ni el pipeline ni el vigilante de arranque están esperando este vídeo (error
            // tardío durante reproducción), arrancamos el fallback desde aquí una única vez.
            if (
              isCurrentVideoEvent() &&
              !getActiveYouTubeSession() &&
              activeWatchdogVideoId !== id &&
              liveHandlers.onUnavailable
            ) {
              liveHandlers.onUnavailable(id, reason);
            }
          },
        },
      });
      ytCurrentVideoId = videoId;
      try {
        const createdIframe =
          (ytPlayer?.getIframe?.() as HTMLIFrameElement | null) ||
          (document.querySelector(`#${PORTAL_ID} iframe`) as HTMLIFrameElement | null);
        if (createdIframe) {
          createdIframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
          createdIframe.setAttribute("allow", "autoplay; encrypted-media; fullscreen; picture-in-picture");
        }
      } catch {
        /* ignorar */
      }

      // Si la API nunca llama a onReady, el reproductor se recrea en el host estándar
      // (youtube.com) con un nodo de montaje limpio en vez de quedarse bloqueado.
      if (readyTimer) clearTimeout(readyTimer);
      readyTimer = setTimeout(() => {
        if (ytPlayerReady) return;
        const stuckId = ytCurrentVideoId || latest.videoId;
        resetPlayer("onReady no llegó a tiempo", true);
        if (stuckId) {
          notifyYouTubeEvent({ type: 'error', videoId: stuckId, reason: 'PLAYER_NOT_READY' });
        }
      }, YT_READY_TIMEOUT_MS);
    } catch (err) {
      console.error("[YT] Error creating player:", err);
      const stuckId = latest.videoId;
      if (stuckId) notifyYouTubeEvent({ type: 'error', videoId: stuckId, reason: 'PLAYER_ERROR' });
    }
  } else if (isYtPlayerAttached() && ytCurrentVideoId !== videoId) {
    try {
      ytCurrentVideoId = videoId;
      lastQuality = "";
      pauseRecoveryAttempts = 0;
      const startSec = consumePendingYouTubeStartSeek(videoId) ?? 0;
      youtubeSeekGuard.reset();
      if (startSec > 0) {
        youtubeSeekGuard.requestSeek(startSec, true);
      }
      positionClock.syncSeconds(startSec, latest.isPlaying);
      usePlayerStore.getState().setCurrentTime(startSec);
      if (startSec > 0) {
        ytPlayer.loadVideoById({ videoId, startSeconds: startSec });
      } else {
        ytPlayer.loadVideoById(videoId);
      }
      if (latest.isPlaying) setTimeout(playSafe, 200);
    } catch {
      /* ignorar */
    }
  } else if (ytPlayer && ytCurrentVideoId !== videoId) {
    const startSec = consumePendingYouTubeStartSeek(videoId) ?? 0;
    queuePendingYouTubeCommand({
      type: "load",
      videoId,
      startSeconds: startSec > 0 ? startSec : undefined,
      play: latest.isPlaying,
    });
  }
}

/** Carga la API una sola vez y, cuando esté lista, crea el reproductor con el video MÁS RECIENTE. */
function ensureYtApi(handlers: {
  onEnded: (videoId?: string) => void;
  onUnavailable?: (videoId: string, reason: YouTubeFailureReason) => void;
}) {
  if (typeof window === "undefined") return;
  if (window.YT && window.YT.Player) {
    window.__auraYtApiReady = true;
    createOrUpdatePlayer(handlers);
    return;
  }
  const prev = window.onYouTubeIframeAPIReady;
  window.onYouTubeIframeAPIReady = () => {
    if (prev) prev();
    window.__auraYtApiReady = true;
    createOrUpdatePlayer(handlers);
  };
  if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    document.head.appendChild(s);
  }
}

/* ──────────────────────────────────────────────────────────────
   GlobalYouTubeController
   Gestiona el ciclo de vida de la YT.Player API. Se monta una vez en la app.
────────────────────────────────────────────────────────────── */
export const GlobalYouTubeController: React.FC = () => {
  const { playSavedTrack, playTrack } = useAudioPlayerActions();
  const activeMusicPlatform = usePlayerStore((s) => s.activeMusicPlatform);
  const isSpotifyYouTubeFallback = usePlayerStore((s) => s.isSpotifyYouTubeFallback);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const setCurrentTime = usePlayerStore((s) => s.setCurrentTime);
  const setDuration = usePlayerStore((s) => s.setDuration);

  const intervalRef = useRef<number | null>(null);
  // Vídeos que ya fallaron para la pista en curso: se acumulan para que el fallback nunca
  // vuelva a probar uno que ya falló (antes sólo se excluía el último y había ping-pong).
  const failedVideoIdsRef = useRef<{ trackId: string; ids: string[] }>({ trackId: '', ids: [] });

  const videoId =
    currentTrack?.youtubeId ||
    (currentTrack?.id?.startsWith("yt_") ? currentTrack.id.replace(/^yt_/, "") : undefined);

  // Aislamiento estricto: YouTube solo reproduce pistas del entorno Spotify cuando
  // el puente automático Spotify → YT Music (isSpotifyYouTubeFallback) lo activó.
  const isSpotifyBridgeIframe = Boolean(
    activeMusicPlatform === "spotify" &&
    isSpotifyYouTubeFallback &&
    currentTrack?.isIframePlayback === true &&
    videoId
  );
  const isYT = Boolean(
    isSpotifyBridgeIframe ||
    (activeMusicPlatform !== "spotify" &&
      currentTrack &&
      currentTrack.sourceType !== "spotify" &&
      videoId &&
      currentTrack.isIframePlayback !== false)
  );

  // Siempre el último valor, aunque el callback del iframe se dispare tarde
  useEffect(() => {
    latest.videoId = isYT ? videoId : undefined;
    latest.isPlaying = isPlaying;
  }, [isYT, videoId, isPlaying]);

  /* ── Pista terminada → siguiente en la cola (con Repeat One/All y Radio Infinita) ── */
  const handleEnded = useCallback(async (endedVideoId?: string) => {
    const store = usePlayerStore.getState();
    const storeVid =
      store.currentTrack?.youtubeId ||
      (store.currentTrack?.id?.startsWith("yt_")
        ? store.currentTrack.id.replace(/^yt_/, "")
        : "");
    // Un «ended» tardío de una pista que ya no suena no debe saltar de canción.
    if (
      endedVideoId &&
      latest.videoId &&
      endedVideoId !== latest.videoId &&
      endedVideoId !== storeVid
    ) {
      return;
    }
    if (sleepTimerService.consumeEndOfTrack()) return;
    if (store.activeMusicPlatform === "spotify") {
      if (store.isSpotifyYouTubeFallback) {
        if (store.repeatMode === "one" && store.currentTrack) {
          positionClock.syncSeconds(0, true);
          store.setCurrentTime(0);
          store.setIsPlaying(true);
          if (isYtPlayerAttached()) {
            try {
              ytPlayer.seekTo?.(0, true);
              ytPlayer.playVideo?.();
            } catch {
              /* ignorar */
            }
          }
          return;
        }
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("aura:spotify-bridge-ended"));
        }
        return;
      }
      playbackController.reportEvent("youtube-iframe", {
        type: "ended",
        trackId: store.currentTrack?.id,
      });
      return;
    }
    if (store.activeMusicPlatform !== "youtube") return;

    const replayCurrentVideo = () => {
      positionClock.syncSeconds(0, true);
      store.setCurrentTime(0);
      store.setIsPlaying(true);
      if (isYtPlayerAttached()) {
        try {
          ytPlayer.seekTo?.(0, true);
          ytPlayer.playVideo?.();
        } catch {
          /* ignorar */
        }
      } else {
        queuePendingYouTubeCommand({ type: "seek", seconds: 0 });
        queuePendingYouTubeCommand({ type: "play" });
      }
    };

    // Repetir 1: reiniciar la pista actual en vez de quedarse detenido en ENDED
    if (store.repeatMode === "one" && store.currentTrack) {
      replayCurrentVideo();
      return;
    }

    let next = store.nextTrack();

    if (!next && (store.isInfiniteRadioActive || infiniteRadioService.isEnabled()) && store.currentTrack) {
      const vid =
        store.currentTrack.youtubeId ||
        (store.currentTrack.id?.startsWith("yt_")
          ? store.currentTrack.id.replace(/^yt_/, "")
          : "");
      try {
        // Priorizar siempre YouTube Music Radio oficial RDAMVM (estilo 1:1 de Liner, mismo género y vibra)
        let related = await fetchSimilarTracksForSeed({
          youtubeId: vid,
          title: store.currentTrack.title,
          artist: store.currentTrack.artist,
        });
        if (!related || related.length === 0) {
          related = await infiniteRadioService.fetchNextTracks(
            store.currentTrack,
            store.queue,
            15
          );
        }
        if (!related || related.length === 0) {
          related = await fetchRelatedTracks(
            vid,
            store.currentTrack.title,
            store.currentTrack.artist,
            store.currentTrack.duration
          );
        }
        if (related && related.length > 0) {
          const latestStore = usePlayerStore.getState();
          if (latestStore.activeMusicPlatform !== "youtube") return;
          const currentQ = latestStore.queue.filter((t) => t.sourceType !== "spotify");
          const existingIds = new Set(currentQ.map((t) => t.id || t.youtubeId));
          const fresh = related.filter((t) => !existingIds.has(t.id || t.youtubeId));
          const toAdd = fresh.length > 0 ? fresh : related;
          const nextTrackItem = toAdd[0];
          latestStore.setPlatformSessionQueue("youtube", [...currentQ, ...toAdd], currentQ.length);
          latestStore.setCurrentTrack(nextTrackItem);
          next = nextTrackItem;
        }
      } catch (err) {
        console.warn("[GlobalYouTubePlayer] Infinite radio replenishment error:", err);
      }
    }

    if (!next && store.repeatMode === "all" && store.queue.length > 0) {
      const first = store.queue[0];
      usePlayerStore.setState({ queueIndex: 0, currentTrack: first });
      next = first;
    }

    if (next) {
      const nextVid =
        next.youtubeId || (next.id?.startsWith("yt_") ? next.id.replace(/^yt_/, "") : "");
      if (endedVideoId && nextVid && nextVid === endedVideoId) {
        replayCurrentVideo();
        return;
      }
      const canPlayDirect = Boolean(
        next.youtubeId || next.id?.startsWith("yt_") || next.url || next.file
      );
      const runner = canPlayDirect ? playTrack(next) : playSavedTrack(next);
      void runner.catch((error) => {
        console.error("[GlobalYouTubePlayer] No se pudo reproducir la siguiente pista:", error);
      });
    } else {
      usePlayerStore.setState({ isPlaying: false });
    }
  }, [playSavedTrack, playTrack]);

  const mirrorExcludeByTrackRef = useRef<Map<string, Set<string>>>(new Map());

  const handleUnavailable = useCallback(
    async (unavailableVideoId: string, reason: YouTubeFailureReason) => {
      const track = usePlayerStore.getState().currentTrack;
      if (!track) return;

      const clean = unavailableVideoId.replace(/^yt_/, '');
      bandwidthWatchService.loadFailed(clean || undefined);

      // Ocultar de inmediato el iframe bloqueado para no dejar la pantalla «Video no disponible» en pantalla
      if (clean) {
        rescuingPortalVideoId = clean;
      }
      try {
        ytPlayer?.pauseVideo?.();
        ytPlayer?.stopVideo?.();
      } catch {
        /* ignorar */
      }
      hidePortal();
      useAestheticStore.getState().setYouTubeVideoVisible(false);

      // 1. Rescate prioritario por espejo incrustable verificado (Error 101/150/153: LatinAutor/UMPG/VEVO):
      //    localiza una subida verificada (`status === 'OK'`) de la MISMA canción y duración equivalente,
      //    manteniendo intactos título, artista y portada del usuario (audio + vídeo HD completos 0:00 → fin).
      if (
        clean &&
        (reason === 'NOT_EMBEDDABLE' || reason === 'VIDEO_UNAVAILABLE' || reason === 'PLAYER_ERROR') &&
        track.isIframePlayback !== false
      ) {
        const trackKey = track.id || clean;
        let excluded = mirrorExcludeByTrackRef.current.get(trackKey);
        if (!excluded) {
          excluded = new Set<string>();
          mirrorExcludeByTrackRef.current.set(trackKey, excluded);
        }
        excluded.add(clean);
        forgetEmbeddableMirror(clean);
        // 0. En Windows .exe (Electron): abrir el video oficial en <webview> limpio (0 errores 503, sin pausas)
        if (electronYouTubeWebview.isDesktopSupported()) {
          try {
            ytPlayer?.pauseVideo?.();
          } catch {
            /* ignorar */
          }
          rescuingPortalVideoId = null;
          applyTopHolder();
          const activated = electronYouTubeWebview.activate({
            portal: getOrCreatePortal(),
            videoId: clean,
            trackId: track.id,
            trackTitle: track.title,
            onEnded: handleEnded,
            syncClock: (sec, playing) => positionClock.syncSeconds(sec, playing),
          });
          if (activated) {
            usePlayerStore.setState({ isPlaying: true });
            return;
          }
        }
        // Máximo 2 rescates de espejo por pista para evitar bucles
        if (excluded.size <= 3) {
          usePlayerStore
            .getState()
            .setPlaybackStatus('retrying', `Buscando versión reproducible de ${track.title}…`);
          try {
            const mirror = await resolveEmbeddableYouTubeMirror({
              videoId: clean,
              title: track.title,
              artist: track.artist,
              duration: track.duration,
              excludeIds: [...excluded],
            });
            const curAfterMirror = usePlayerStore.getState().currentTrack;
            if (
              mirror?.embeddable &&
              mirror.videoId &&
              mirror.videoId !== clean &&
              curAfterMirror &&
              curAfterMirror.id === track.id
            ) {
              const originalId = (track.id?.startsWith('yt_') ? track.id.replace(/^yt_/, '') : clean) || clean;
              rememberEmbeddableMirror(clean, mirror.videoId);
              if (originalId !== clean) {
                rememberEmbeddableMirror(originalId, mirror.videoId);
              }
              markYouTubeVideoUnplayable(clean);
              rescuingPortalVideoId = null;

              const mirroredTrack = {
                ...curAfterMirror,
                youtubeId: mirror.videoId,
                isIframePlayback: true,
                duration: mirror.duration && mirror.duration > 30 ? mirror.duration : curAfterMirror.duration,
              };
              usePlayerStore.setState((st) => ({
                currentTrack: mirroredTrack,
                duration: mirroredTrack.duration || st.duration,
                isPlaying: true,
                queue: st.queue.map((q) =>
                  q.id === mirroredTrack.id ? { ...q, youtubeId: mirror.videoId, isIframePlayback: true } : q
                ),
              }));
              usePlayerStore
                .getState()
                .setPlaybackStatus('loading', `Cargando versión HD: ${mirroredTrack.title}`);
              return;
            }
          } catch (mirrorErr) {
            console.warn('[GlobalYouTubePlayer] Error buscando espejo incrustable:', mirrorErr);
          }
        }
      }

      // 2. Respaldo vía stream nativo del backend local (InnerTube / yt-dlp) si no se encontró espejo incrustable
      const enableNativeStreamFallback: boolean = false;
      if (
        enableNativeStreamFallback &&
        clean &&
        (reason === 'NOT_EMBEDDABLE' || reason === 'PLAYER_ERROR' || reason === 'VIDEO_UNAVAILABLE') &&
        track.isIframePlayback !== false
      ) {
        const streamUrl = `${resolveBackendBaseUrl()}/api/youtube/stream?v=${encodeURIComponent(clean)}`;
        try {
          usePlayerStore
            .getState()
            .setPlaybackStatus('loading', `Activando audio directo HD: ${track.title}`);
          hidePortal();
          audioEngine.setIframeMode(false);
          await audioEngine.loadTrack(streamUrl, true, { silentError: true });
          const curAfter = usePlayerStore.getState().currentTrack;
          if (curAfter && curAfter.id === track.id) {
            rescuingPortalVideoId = null;
            const realDur = audioEngine.getDuration() || curAfter.duration || 210;
            const rescuedTrack = {
              ...curAfter,
              isIframePlayback: false,
              url: streamUrl,
              duration: realDur,
            };
            usePlayerStore.setState((st) => ({
              currentTrack: rescuedTrack,
              duration: realDur,
              isPlaying: true,
              queue: st.queue.map((q) => (q.id === rescuedTrack.id ? rescuedTrack : q)),
            }));
            positionClock.syncSeconds(audioEngine.getCurrentTime() || 0, true);
            usePlayerStore
              .getState()
              .setPlaybackStatus('playing', `Reproduciendo: ${rescuedTrack.title}`);
            return;
          }
        } catch (rescueErr) {
          console.warn('[GlobalYouTubePlayer] Stream nativo no disponible:', rescueErr);
        }
      }

      // Si ni el espejo incrustable ni el stream directo pudieron reproducir este vídeo,
      // mantener el portal oculto (sin pantalla rota de YouTube) e informar claramente al usuario.
      if (clean) markYouTubeVideoUnplayable(clean);
      invalidateCachedYouTubeCandidate(track);
      getActiveYouTubeSession()?.cancel();
      hidePortal();
      useAestheticStore.getState().setYouTubeVideoVisible(false);
      usePlayerStore.setState({
        isPlaying: false,
        playbackStatus: 'unavailable',
        playbackMessage: `Este vídeo de YouTube bloqueó su reproducción externa y no se encontró una versión alternativa disponible para «${track.title}».`,
      });
    },
    []
  );

  // Los eventos del iframe leen siempre los manejadores vigentes (se actualizan tras cada render)
  useEffect(() => {
    liveHandlers.onEnded = handleEnded;
    liveHandlers.onUnavailable = handleUnavailable;
  });

  // Lector directo de `currentTime` en rAF para letras sincronizadas en modo YouTube IFrame
  useEffect(() => {
    return registerLiveTimeProvider(() => {
      if (electronYouTubeWebview.isActive()) return electronYouTubeWebview.getLiveTime();
      if (!isYtPlayerAttached() || !ytPlayerReady || typeof ytPlayer.getCurrentTime !== 'function') {
        return { active: false, playing: false, time: 0 };
      }
      if (youtubeSeekGuard.getState().seekTarget !== null) {
        return { active: false, playing: false, time: 0 };
      }
      try {
        const st = ytPlayer.getPlayerState?.();
        const YTS = window.YT?.PlayerState;
        const t = ytPlayer.getCurrentTime();
        if (typeof t === 'number' && Number.isFinite(t) && t >= 0) {
          return { active: true, playing: st === YTS?.PLAYING, time: t };
        }
      } catch {
        /* ignorar */
      }
      return { active: false, playing: false, time: 0 };
    });
  }, []);

  /* ── 1. Carga estrictamente bajo demanda: NO descargar www-widgetapi.js hasta necesitar IFrame ── */
  useEffect(() => {
    if (!isYT || !videoId) return;
    ensureYtApi({ onEnded: liveHandlers.onEnded, onUnavailable: liveHandlers.onUnavailable });
  }, [isYT, videoId]);

  /* ── 2. Crear/actualizar el reproductor al cambiar el video y destruir iframe ocioso tras 15 s (-150 MB RAM) ─── */
  useEffect(() => {
    if (!isYT || !videoId) {
      if (portalResumeTimer) {
        clearTimeout(portalResumeTimer);
        portalResumeTimer = null;
      }
      if (qualityFlushTimer) {
        clearTimeout(qualityFlushTimer);
        qualityFlushTimer = null;
      }
      if (ytFadeInTimer) {
        clearInterval(ytFadeInTimer);
        ytFadeInTimer = null;
      }
      if (isYtPlayerAttached()) {
        try {
          ytPlayer.pauseVideo?.();
          ytPlayer.stopVideo?.();
        } catch {
          /* ignorar */
        }
      }
      hidePortal();
      audioEngine.setIframeMode(false);
      // Liberar subproceso Chromium cross-origin de YouTube solo si realmente está inactivo
      // (nunca mientras el modo fallback IFrame siga activo o haya pista cargando/reproduciendo).
      const idleDestroyTimer = window.setTimeout(() => {
        const stNow = usePlayerStore.getState();
        const canReset = shouldAllowIdleReset({
          latestVideoId: latest.videoId,
          isIframePlayback: stNow.currentTrack?.isIframePlayback,
          isPlaying: stNow.isPlaying,
          playbackStatus: stNow.playbackStatus,
          sourceType: stNow.currentTrack?.sourceType,
        });
        if (canReset && (ytPlayer || document.getElementById(PORTAL_ID))) {
          resetPlayer("iframe inactivo liberado para ahorrar RAM", false);
          document.getElementById(PORTAL_ID)?.remove();
        }
      }, 15_000);
      return () => window.clearTimeout(idleDestroyTimer);
    }
    if (isYtPlayerAttached()) {
      try {
        ytPlayer.unMute?.();
        const stVol = usePlayerStore.getState();
        ytPlayer.setVolume?.(stVol.isMuted ? 0 : Math.round(stVol.volume * 100));
      } catch {
        /* ignorar */
      }
    }
    errorRetries = {};
    if (rescuingPortalVideoId && rescuingPortalVideoId !== videoId) {
      rescuingPortalVideoId = null;
      applyTopHolder();
    }
    bandwidthWatchService.loading(videoId);
    if (window.YT?.Player) {
      createOrUpdatePlayer({ onEnded: liveHandlers.onEnded, onUnavailable: liveHandlers.onUnavailable });
    } else {
      ensureYtApi({ onEnded: liveHandlers.onEnded, onUnavailable: liveHandlers.onUnavailable });
    }

    // Pre-calentamiento silencioso del siguiente tema de YouTube en cola (Zero-Stall)
    const st = usePlayerStore.getState();
    const nextTrack = st.queue[st.queueIndex + 1];
    const nextYtId =
      nextTrack?.youtubeId ||
      (nextTrack?.id?.startsWith("yt_") ? nextTrack.id.replace(/^yt_/, "") : undefined);
    if (nextYtId && nextYtId !== videoId && nextYtId !== prefetchedNextId) {
      prefetchedNextId = nextYtId;
      const backendUrl =
        (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
        (typeof window !== "undefined"
          ? `${window.location.protocol}//${window.location.hostname || "localhost"}:4000`
          : "http://localhost:4000");
      const prefetchTimer = window.setTimeout(() => {
        void fetch(`${backendUrl}/api/youtube/info?v=${encodeURIComponent(nextYtId)}`).catch(() => { });
        void fetch(`${backendUrl}/api/youtube/captions?v=${encodeURIComponent(nextYtId)}`).catch(() => { });
      }, 1500);
      return () => window.clearTimeout(prefetchTimer);
    }
  }, [isYT, videoId]);

  /* ── 2b. Vigilante de arranque: si el vídeo no suena en el presupuesto, se busca
     otra versión. Cubre también la reproducción directa de un vídeo guardado, que no
     pasa por el pipeline: sin esto, un vídeo no incrustable dejaba «cargando» sin fin. */
  useEffect(() => {
    if (!isYT || !videoId || !isPlaying) return;
    const controller = new AbortController();
    const active = getActiveYouTubeSession();
    if (active && active.running && active.trackId === currentTrack?.id) {
      return () => controller.abort(); // el pipeline ya está vigilando este intento
    }

    activeWatchdogVideoId = videoId;
    void awaitYouTubePlayback(videoId, YT_ATTEMPT_TIMEOUT_MS + YT_WATCHDOG_GRACE_MS, controller.signal)
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        const reason = error instanceof YouTubePlaybackError ? error.reason : 'PLAYER_TIMEOUT';
        if (!isCurrentVideoEvent() && latest.videoId !== videoId) return; // ya no es esta pista
        liveHandlers.onUnavailable?.(videoId, reason);
      })
      .finally(() => {
        if (activeWatchdogVideoId === videoId) activeWatchdogVideoId = null;
      });

    return () => {
      if (activeWatchdogVideoId === videoId) activeWatchdogVideoId = null;
      controller.abort();
    };
  }, [isYT, videoId, isPlaying, currentTrack?.id]);

  /* ── 3. Play / Pausa ────────────────────────────────────────── */
  useEffect(() => {
    if (!isYT) return;
    if (!isPlaying) {
      latest.isPlaying = false;
      userPauseIntentUntil = performance.now() + 1800;
      positionClock.syncSeconds(positionClock.nowSeconds(), false);
      if (isYtPlayerAttached()) {
        try {
          ytPlayer.pauseVideo?.();
        } catch {
          /* ignorar */
        }
      } else if (ytPlayer) {
        queuePendingYouTubeCommand({ type: "pause" });
      }
      return;
    }

    latest.videoId = videoId;
    latest.isPlaying = true;
    userPauseIntentUntil = 0;
    positionClock.syncSeconds(positionClock.nowSeconds(), true);
    if (!isYtPlayerAttached()) {
      queuePendingYouTubeCommand({ type: "play" });
      if (videoId && window.YT?.Player && !ytPlayer) {
        createOrUpdatePlayer({ onEnded: liveHandlers.onEnded, onUnavailable: liveHandlers.onUnavailable });
      }
      return;
    }
    try {
      // Restaurar audio siempre por si `handleStopEvent` silenció (`mute`/`setVolume(0)`) al cambiar de plataforma
      ytPlayer.unMute?.();
      const stVol = usePlayerStore.getState();
      ytPlayer.setVolume?.(stVol.isMuted ? 0 : Math.round(stVol.volume * 100));
      // Si `handleStopEvent` limpió `ytCurrentVideoId` (""), volver a cargar el video en vez de solo `playVideo()`
      if (videoId && ytCurrentVideoId !== videoId) {
        createOrUpdatePlayer({ onEnded: liveHandlers.onEnded, onUnavailable: liveHandlers.onUnavailable });
        return;
      }
      const st = ytPlayer.getPlayerState?.();
      const YTS = window.YT?.PlayerState;
      if (st !== YTS?.PLAYING && st !== YTS?.BUFFERING) {
        ytPlayer.playVideo?.();
      }
    } catch {
      /* ignorar */
    }
  }, [isPlaying, isYT, videoId]);

  /* ── 4. Volumen ─────────────────────────────────────────────── */
  useEffect(() => {
    if (!isYT) return;
    if (!isYtPlayerAttached()) {
      queuePendingYouTubeCommand({ type: "volume", volume, muted: isMuted });
      return;
    }
    try {
      ytPlayer.setVolume(isMuted ? 0 : Math.round(volume * 100));
    } catch {
      /* ignorar */
    }
  }, [volume, isMuted, isYT]);

  /* ── 5. Seek optimista con ventana de confianza (2000 ms) y pendingSeek ── */
  useEffect(() => {
    let lastSeek = 0;
    let queuedSec: number | null = null;
    let seekTimer: ReturnType<typeof setTimeout> | null = null;

    const doSeek = (sec: number) => {
      const storeTrack = usePlayerStore.getState().currentTrack;
      const storeVid =
        storeTrack?.youtubeId ||
        (storeTrack?.id?.startsWith("yt_") ? storeTrack.id.replace(/^yt_/, "") : "");
      const targetId = latest.videoId || ytCurrentVideoId || storeVid;
      if (!targetId) return;
      latest.videoId = targetId;
      const storeDur = usePlayerStore.getState().duration;
      const playerDur =
        ytPlayer && ytPlayerReady && typeof ytPlayer.getDuration === "function"
          ? Number(ytPlayer.getDuration()) || 0
          : 0;
      const knownDur = playerDur > 0 ? playerDur : storeDur > 0 ? storeDur : 0;
      const safeSec =
        knownDur > 0 ? Math.max(0, Math.min(knownDur - 0.25, sec)) : Math.max(0, sec);
      const isReady = isYtPlayerAttached();

      lastSeek = performance.now();

      // Actualización optimista inmediata en UI y PositionClock
      positionClock.syncSeconds(safeSec, latest.isPlaying);
      usePlayerStore.getState().setCurrentTime(safeSec);

      const { shouldExecuteNow } = youtubeSeekGuard.requestSeek(safeSec, isReady);
      if (!shouldExecuteNow) {
        setPendingYouTubeStartSeek(targetId, safeSec);
        queuePendingYouTubeCommand({ type: "seek", seconds: safeSec });
        return;
      }

      try {
        const st = ytPlayer.getPlayerState?.();
        const YTS = window.YT?.PlayerState;
        if (ytCurrentVideoId !== targetId || st === YTS?.UNSTARTED || st === YTS?.CUED) {
          ytCurrentVideoId = targetId;
          if (latest.isPlaying) {
            ytPlayer.loadVideoById?.({ videoId: targetId, startSeconds: safeSec });
            setTimeout(playSafe, 180);
          } else if (typeof ytPlayer.cueVideoById === "function") {
            ytPlayer.cueVideoById({ videoId: targetId, startSeconds: safeSec });
          } else {
            ytPlayer.seekTo?.(safeSec, true);
          }
        } else {
          ytPlayer.seekTo?.(safeSec, true);
          if (st === YTS?.ENDED && latest.isPlaying) {
            ytPlayer.playVideo?.();
          } else if (latest.isPlaying && st !== YTS?.PLAYING && st !== YTS?.BUFFERING) {
            ytPlayer.playVideo?.();
          } else if (!latest.isPlaying) {
            // Mantener pausa tras adelantar/atrasar estando pausado
            ytPlayer.pauseVideo?.();
          }
        }
      } catch {
        /* ignorar */
      }
    };

    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ seconds?: number } | number>).detail;
      const sec = typeof detail === "number" ? detail : detail?.seconds;
      if (typeof sec !== "number" || !Number.isFinite(sec)) return;
      const now = performance.now();
      positionClock.syncSeconds(sec, latest.isPlaying);
      usePlayerStore.getState().setCurrentTime(sec);

      if (now - lastSeek > 60) {
        if (seekTimer) {
          clearTimeout(seekTimer);
          seekTimer = null;
        }
        queuedSec = null;
        doSeek(sec);
      } else {
        queuedSec = sec;
        if (seekTimer) clearTimeout(seekTimer);
        seekTimer = setTimeout(() => {
          seekTimer = null;
          if (queuedSec !== null) {
            const nextSec = queuedSec;
            queuedSec = null;
            doSeek(nextSec);
          }
        }, 65);
      }
    };

    const handlePlayEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ videoId?: string } | undefined>).detail;
      if (detail?.videoId) {
        latest.videoId = detail.videoId;
      }
      latest.isPlaying = true;
      userPauseIntentUntil = 0;
      positionClock.syncSeconds(positionClock.nowSeconds(), true);
      if (electronYouTubeWebview.isActive()) return;
      if (!isYtPlayerAttached() || !latest.videoId) {
        queuePendingYouTubeCommand({ type: "play" });
        return;
      }
      try {
        ytPlayer.playVideo?.();
      } catch {
        /* ignorar */
      }
    };

    window.addEventListener("aura:youtube-seek", handler);
    window.addEventListener("aura:youtube-play", handlePlayEvent);
    return () => {
      window.removeEventListener("aura:youtube-seek", handler);
      window.removeEventListener("aura:youtube-play", handlePlayEvent);
      if (seekTimer) clearTimeout(seekTimer);
    };
  }, []);

  /* ── 5b. Recarga Forzada (evento manual o automático de desatasco) ── */
  useEffect(() => {
    const handleReload = () => {
      if (electronYouTubeWebview.isActive()) return;
      if (!isYtPlayerAttached() || !latest.videoId) return;
      try {
        const t = ytPlayer.getCurrentTime?.() || 0;
        lastQuality = "";
        ytPlayer.loadVideoById({ videoId: latest.videoId, startSeconds: t });
        if (latest.isPlaying) setTimeout(playSafe, 250);
      } catch {
        /* ignorar */
      }
    };
    window.addEventListener("aura:youtube-reload", handleReload);
    const handlePauseEvent = () => {
      latest.isPlaying = false;
      userPauseIntentUntil = performance.now() + 1800;
      positionClock.syncSeconds(positionClock.nowSeconds(), false);
      if (electronYouTubeWebview.isActive()) return;
      if (!isYtPlayerAttached()) return;
      try {
        ytPlayer.pauseVideo?.();
      } catch {
        /* ignorar */
      }
    };
    // Detención dura de exclusividad: corta el vídeo, cancela timers/sesiones en vuelo y silencia
    // el iframe para que jamás se reanude o superponga sobre una pista de Spotify o audio local.
    const handleStopEvent = () => {
      electronYouTubeWebview.stop();
      latest.videoId = undefined;
      latest.isPlaying = false;
      ytCurrentVideoId = "";
      pauseRecoveryAttempts = 99;
      youtubeSeekGuard.reset();
      if (portalResumeTimer) {
        clearTimeout(portalResumeTimer);
        portalResumeTimer = null;
      }
      if (qualityFlushTimer) {
        clearTimeout(qualityFlushTimer);
        qualityFlushTimer = null;
      }
      if (ytFadeInTimer) {
        clearInterval(ytFadeInTimer);
        ytFadeInTimer = null;
      }
      try {
        getActiveYouTubeSession()?.cancel();
      } catch {
        /* ignorar */
      }
      if (isYtPlayerAttached()) {
        try {
          ytPlayer.mute?.();
          ytPlayer.setVolume?.(0);
          ytPlayer.pauseVideo?.();
          ytPlayer.stopVideo?.();
        } catch {
          /* ignorar */
        }
      }
      hidePortal();
      audioEngine.setIframeMode(false);
    };
    const handleDjCrossfaderGain = (e: Event) => {
      const factor = (e as CustomEvent<{ factor?: number }>).detail?.factor;
      if (typeof factor !== "number" || !isYtPlayerAttached()) return;
      const base = Math.max(0, Math.min(1, usePlayerStore.getState().volume));
      const vol = Math.round(base * Math.max(0, Math.min(1, factor)) * 100);
      try {
        ytPlayer.setVolume?.(vol);
      } catch {
        /* ignorar */
      }
    };
    window.addEventListener("aura:youtube-pause", handlePauseEvent);
    window.addEventListener("aura:youtube-stop", handleStopEvent);
    window.addEventListener("aura:dj-crossfader-gain", handleDjCrossfaderGain);
    return () => {
      window.removeEventListener("aura:youtube-reload", handleReload);
      window.removeEventListener("aura:youtube-pause", handlePauseEvent);
      window.removeEventListener("aura:youtube-stop", handleStopEvent);
      window.removeEventListener("aura:dj-crossfader-gain", handleDjCrossfaderGain);
    };
  }, []);

  /* ── 6. Sondeo de tiempo (100 ms) + vigilancia de atascos ─────────────────
     Antes, 4,5 s en BUFFERING bastaban para «recuperar» el vídeo, y la escalera terminaba
     en `loadVideoById`: en una conexión lenta el buffer legítimo superaba ese umbral, se
     recargaba el vídeo entero y volvía a buffear desde cero — el «se pone a cargar y va
     lento». Ahora la señal es el **progreso real del buffer** (`getVideoLoadedFraction`):
     si la red sigue trayendo datos no se toca nada; sólo si no llega nada nuevo y el
     tiempo no avanza se dan toques suaves, y la recarga completa es el último recurso. */
  useEffect(() => {
    if (!isYT || !videoId) {
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = null;
      return;
    }

    let lastStoreUpdate = 0;
    let lastTime = -1;
    let lastReportedDuration = -1;
    let lastAdvance = performance.now();
    let lastFraction = -1;
    let fractionChangedAt = performance.now();
    let stalledSince: number | null = null;
    let nudgeStep = 0;
    let nudges = 0;
    let reloads = 0;
    let gaveUp = false;

    const nudge = () => {
      if (!isYtPlayerAttached()) return;
      try {
        const t = ytPlayer.getCurrentTime?.() || 0;
        if (nudgeStep === 0) {
          ytPlayer.playVideo?.();
        } else {
          // Un único reposicionamiento para forzar una nueva petición de datos.
          ytPlayer.seekTo?.(t, true);
          ytPlayer.playVideo?.();
        }
        nudgeStep += 1;
      } catch {
        /* ignorar */
      }
    };

    const softReload = () => {
      if (!isYtPlayerAttached()) return;
      const id = latest.videoId;
      if (!id) return;
      try {
        const t = ytPlayer.getCurrentTime?.() || 0;
        console.warn('[YT] Atasco persistente: recargando el vídeo una sola vez.');
        lastQuality = "";
        pauseRecoveryAttempts = 0;
        ytPlayer.loadVideoById?.({ videoId: id, startSeconds: Math.max(0, t - 1) });
        if (latest.isPlaying) setTimeout(playSafe, 300);
      } catch {
        /* ignorar */
      }
    };

    let hiddenTicks = 0;
    let idleTicks = 0;
    intervalRef.current = window.setInterval(() => {
      if (!ytPlayer || !ytPlayerReady || !latest.videoId) return;
      if (!isYtPlayerAttached()) {
        resetPlayer("iframe desconectado durante sondeo");
        if (latest.videoId && latest.isPlaying) {
          createOrUpdatePlayer(liveHandlers);
        }
        return;
      }
      const now = performance.now();
      // En pausa estable (sin seek pendiente ni ventana de pausa reciente), evitar llamadas al IFrame (0% CPU)
      if (
        !latest.isPlaying &&
        now >= userPauseIntentUntil &&
        youtubeSeekGuard.getState().seekTarget === null
      ) {
        idleTicks += 1;
        if (idleTicks % 10 !== 0) return; // sondeo mínimo de respaldo cada 2s en pausa
      } else {
        idleTicks = 0;
      }
      // En segundo plano reducimos el sondeo de 5 Hz a 1 Hz para ahorrar CPU/batería
      if (document.hidden) {
        hiddenTicks += 1;
        if (hiddenTicks % 5 !== 0) return;
      } else {
        hiddenTicks = 0;
      }
      try {
        const t = ytPlayer.getCurrentTime?.();
        const d = ytPlayer.getDuration?.();
        const state = ytPlayer.getPlayerState?.();
        const YTS = window.YT?.PlayerState;
        const isActuallyPlaying = state === YTS?.PLAYING;

        // Si el usuario pausó explícitamente, nunca dejar que un tick tardío del iframe
        // (que tarda ~150 ms en pasar de PLAYING a PAUSED) revierta `isPlaying` a true.
        if (isActuallyPlaying && !latest.isPlaying) {
          if (now < userPauseIntentUntil || youtubeSeekGuard.hasActiveWindow(now)) {
            try {
              ytPlayer.pauseVideo?.();
            } catch {
              /* ignorar */
            }
            return;
          }
          // Solo resincronizar si pasó la ventana de intención de pausa (ej. reanudación externa)
          return;
        }
        if (!isActuallyPlaying && !latest.isPlaying) {
          // En pausa, nunca pisar el seek optimista con lecturas viejas: solo aceptar si YouTube
          // confirma que llegó cerca del objetivo (sin rebotar al vencer el temporizador).
          const guardState = youtubeSeekGuard.getState();
          if (
            typeof t === "number" &&
            !isNaN(t) &&
            guardState.seekTarget !== null &&
            Math.abs(t - guardState.seekTarget) < 1.5
          ) {
            youtubeSeekGuard.shouldAcceptTick(t, now);
            positionClock.syncSeconds(t, false);
            setCurrentTime(t);
          }
          return;
        }

        // Durante BUFFERING inmediatamente después de un seek, extender la ventana optimista
        // en vez de dejar que un tick viejo previo al salto devuelva la barra hacia atrás.
        if (state === YTS?.BUFFERING) {
          const guardState = youtubeSeekGuard.getState();
          if (guardState.seekTarget !== null && typeof t === "number" && Math.abs(t - guardState.seekTarget) >= 1.5) {
            youtubeSeekGuard.requestSeek(guardState.seekTarget, true, now);
          }
        }

        const fraction =
          typeof ytPlayer.getVideoLoadedFraction === 'function'
            ? (ytPlayer.getVideoLoadedFraction() as number)
            : undefined;

        // Recuperación silenciosa si el navegador pausó el vídeo visible sin acción del usuario
        if (
          state === YTS?.PAUSED &&
          latest.isPlaying &&
          performance.now() >= userPauseIntentUntil &&
          now - lastAdvance > 1800 &&
          pauseRecoveryAttempts < 6
        ) {
          pauseRecoveryAttempts += 1;
          ytPlayer.playVideo?.();
        }

        // Progreso real del buffer: mientras suba, la red está trabajando y no hay atasco.
        if (typeof fraction === 'number' && fraction > lastFraction + 0.0005) {
          lastFraction = fraction;
          fractionChangedAt = now;
        }

        if (typeof t === "number" && !isNaN(t)) {
          const acceptTick = youtubeSeekGuard.shouldAcceptTick(t, now);
          const blockStaleSample = !acceptTick;

          if (!blockStaleSample) {
            // Reloj rápido para las letras (a 60 fps se interpola entre muestras)
            feedPlaybackClock(t, state === YTS?.PLAYING, true);
            if (Math.abs(t - lastTime) > 0.05) {
              lastAdvance = now;
              lastTime = t;
              nudgeStep = 0;
              stalledSince = null;
            }
            // El store (y con él la interfaz) se actualiza más despacio
            if (now - lastStoreUpdate >= 250) {
              lastStoreUpdate = now;
              setCurrentTime(t);
              const activeTrack = usePlayerStore.getState().currentTrack;
              const activeVid = activeTrack?.youtubeId;
              if (activeVid && typeof d === "number" && d > 0) {
                // Retomar posición guardada para sets largos / álbumes completos (>12 min)
                if (t < 4 && resumedLongTrackId !== activeTrack.id && episodeProgressService.isLongTrack(d)) {
                  resumedLongTrackId = activeTrack.id;
                  const savedSec = episodeProgressService.getSavedTime(activeTrack.id);
                  if (savedSec && savedSec < d - 20) {
                    try {
                      ytPlayer.seekTo?.(savedSec, true);
                    } catch {
                      /* ignorar */
                    }
                  }
                } else {
                  episodeProgressService.save(activeTrack.id, t, d);
                }
                // SponsorBlock: saltar intros sin música / secciones no musicales
                if (sponsorBlockService.isEnabled()) {
                  const segs = sponsorSegmentsMap.get(activeVid);
                  if (segs === undefined) {
                    setSponsorSegmentsCached(activeVid, []);
                    void sponsorBlockService.getSegments(activeVid).then((found) => {
                      setSponsorSegmentsCached(activeVid, found);
                    });
                  } else if (segs.length > 0) {
                    const hit = sponsorBlockService.findSkipTarget(segs, t);
                    if (hit && now - lastSponsorSkipAt > 1500) {
                      lastSponsorSkipAt = now;
                      try {
                        ytPlayer.seekTo?.(hit.end, true);
                      } catch {
                        /* ignorar */
                      }
                    }
                  }
                }
              }
            }
          }
        }
        if (typeof d === "number" && d > 0 && !isNaN(d) && Math.abs(d - lastReportedDuration) > 0.5) {
          lastReportedDuration = d;
          setDuration(d);
        }

        const isLive = typeof d === 'number' && d === 0;
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        // Toda la carga ya está en memoria: que la fracción no suba no significa atasco.
        const fullyBuffered = typeof fraction === 'number' && fraction >= 0.995;
        const noNewData =
          typeof fraction === 'number'
            ? now - fractionChangedAt > YT_STALL_MS && !fullyBuffered
            : now - lastAdvance > YT_STALL_MS;
        const stuck = state === YTS?.BUFFERING && !isLive && !offline && noNewData;

        if (stuck) {
          if (stalledSince === null) stalledSince = now;
          const stalledFor = now - stalledSince;

          if (!electronYouTubeWebview.isActive() && stalledFor > YT_STALL_MS + YT_RELOAD_AFTER_MS + YT_GIVE_UP_AFTER_MS && !gaveUp) {
            gaveUp = true;
            if (latest.videoId && liveHandlers.onUnavailable) {
              liveHandlers.onUnavailable(latest.videoId, 'PLAYER_TIMEOUT');
            }
          } else if (!electronYouTubeWebview.isActive() && stalledFor > YT_STALL_MS + YT_RELOAD_AFTER_MS && reloads === 0) {
            reloads += 1;
            softReload();
          } else if (!electronYouTubeWebview.isActive() && stalledFor > YT_STALL_MS && nudges < 2) {
            nudges += 1;
            nudge();
          }
        } else {
          stalledSince = null;
        }
      } catch {
        /* ignorar */
      }
    }, 200);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = null;
    };
  }, [isYT, videoId, setCurrentTime, setDuration]);

  /* ── 7. Al volver a la pestaña o recuperar la red, reanudar ─── */
  useEffect(() => {
    const resume = () => {
      if (!latest.isPlaying || !isYtPlayerAttached()) return;
      try {
        const st = ytPlayer.getPlayerState?.();
        if (st !== window.YT?.PlayerState?.PLAYING) ytPlayer.playVideo();
      } catch {
        /* ignorar */
      }
    };
    const onVisible = () => {
      if (!document.hidden) resume();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", resume);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", resume);
    };
  }, []);

  /* ── 8. Modo iframe para el visualizador + calidad de video reactiva ── */
  useEffect(() => {
    audioEngine.setIframeMode(Boolean(isYT && isPlaying));
    return () => audioEngine.setIframeMode(false);
  }, [isYT, isPlaying]);

  useEffect(() => {
    let lastMode = streamingPrefsService.get().qualityMode;
    let lastRev = streamingPrefsService.getQualitySelectionRevision();
    return streamingPrefsService.subscribe(() => {
      const nextMode = streamingPrefsService.get().qualityMode;
      const nextRev = streamingPrefsService.getQualitySelectionRevision();
      if (nextMode !== lastMode || nextRev !== lastRev) {
        lastMode = nextMode;
        lastRev = nextRev;
        lastQuality = "";
        qualityFlushAttemptKey = "";
        applyQuality(true, true);
      }
    });
  }, []);

  /* ── 9. Reinicio del registro de vídeos fallidos al cambiar de pista ──
     La vigilancia de arranque (2b) y el pipeline de fallback se encargan de que ningún
     vídeo deje la interfaz cargando: aquí sólo se limpia la memoria entre canciones. */
  useEffect(() => {
    if (!currentTrack?.id) return;
    if (failedVideoIdsRef.current.trackId !== currentTrack.id) {
      failedVideoIdsRef.current = { trackId: currentTrack.id, ids: [] };
    }
  }, [currentTrack?.id]);

  return null; // sin DOM propio: el portal se gestiona de forma imperativa
};

/* ──────────────────────────────────────────────────────────────
   GlobalYouTubePlayer
   Carcasa visual: coloca el portal singleton dentro de su hueco.
────────────────────────────────────────────────────────────── */
export interface GlobalYouTubePlayerProps {
  inMiniPlayer?: boolean;
  isMiniPlayerExpanded?: boolean;
  activeTab?: string;
  showVideoInPlayer?: boolean;
  interactive?: boolean;
  onToggleVideoView?: () => void;
  onExpandMiniPlayer?: () => void;
  className?: string;
  borderRadius?: string;
  /** Capa donde vive el vídeo. El Modo Cine está en z-[80], así que necesita más que eso. */
  zIndex?: number;
  /** Recorte horizontal (> 1) para eliminar bandas oscuras laterales en portadas 1:1. */
  cropScaleX?: number;
  /** Muestra el botón flotante de pantalla completa sobre el portal (por defecto true). */
  showFullscreenButton?: boolean;
  /** Cuando el visualizador está ejecutando su animación de salida, oculta el portal al instante. */
  isExiting?: boolean;
  /** Máscara CSS opcional (p. ej. fundido bloom de Mochy Edge) aplicada directamente al portal unificado. */
  maskImage?: string;
  maskComposite?: string;
}

export const GlobalYouTubePlayer: React.FC<GlobalYouTubePlayerProps> = ({
  showVideoInPlayer = true,
  interactive = true,
  className = "w-full aspect-video rounded-2xl bg-black overflow-hidden",
  borderRadius = "12px",
  zIndex = 51,
  cropScaleX = 1,
  showFullscreenButton = true,
  isExiting = false,
  maskImage,
  maskComposite,
}) => {
  const slotRef = useRef<HTMLDivElement>(null);
  const reactInstanceId = React.useId();
  const instanceId = useRef<string>(reactInstanceId);

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isSidebarOpen = usePlayerStore((s) => s.isSidebarOpen);
  const isBlockedByPlayerModal = usePlayerStore(
    (s) =>
      s.isEqualizerOpen ||
      s.isShortcutsModalOpen ||
      s.isSessionStatsOpen ||
      s.isCommandPaletteOpen ||
      s.isProfileModalOpen ||
      s.isAdminModalOpen
  );
  const isSpotifyHubOpen = useAestheticStore((s) => s.isSpotifyHubOpen);
  const isCollectionOpen = useAestheticStore((s) => s.isCollectionOpen);
  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
  const isHeaderMenuOpen = useAestheticStore((s) => s.isHeaderMenuOpen);
  // Solo Modo Cine (zIndex >= 80) y el propio Video dentro de Cover Flow (zIndex >= 72) permanecen
  // visibles sobre Cover Flow; los slots embebidos (Letras / MiniPlayer) ceden limpiamente al abrir
  // modales de pantalla completa (Catálogo, Colección, EQ).
  // El cajón lateral (isSidebarOpen) y los menús de HeaderBar NO ocultan el video: solo bajan z-index a 22
  // (por encima del marco negro z-20 pero por debajo de menús z-40/z-50) para evitar pantalla negra.
  const isOccludedByCoverFlow = zIndex < 72 && isCoverFlowOpen;
  const isOccludedByOverlay =
    zIndex < 80 &&
    (isBlockedByPlayerModal || isSpotifyHubOpen || isCollectionOpen || isOccludedByCoverFlow);
  const shouldYieldToMenu = zIndex < 72 && (isHeaderMenuOpen || isSidebarOpen);
  const effectiveZIndex = shouldYieldToMenu ? Math.min(zIndex, 22) : zIndex;
  const effectiveInteractive = shouldYieldToMenu ? false : interactive;

  const videoId =
    currentTrack?.youtubeId ||
    (currentTrack?.id?.startsWith("yt_") ? currentTrack.id.replace(/^yt_/, "") : undefined);
  const isNativeVideo = Boolean(currentTrack && currentTrack.isIframePlayback === false && videoId);
  const isYT = Boolean(currentTrack && currentTrack.isIframePlayback !== false && videoId);

  const sync = useCallback(() => {
    const slot = slotRef.current;
    if (slot && !document.hidden) {
      const r = slot.getBoundingClientRect();
      if (r.width > 10 && r.height > 10) {
        activeHolders.set(instanceId.current, {
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
          borderRadius,
          interactive: effectiveInteractive,
          zIndex: effectiveZIndex,
          cropScaleX,
          showFullscreenButton,
          maskImage,
          maskComposite,
        });
        applyTopHolder();
        return;
      }
    }
    if (activeHolders.delete(instanceId.current)) {
      applyTopHolder();
    }
  }, [
    borderRadius,
    effectiveInteractive,
    effectiveZIndex,
    cropScaleX,
    showFullscreenButton,
    maskImage,
    maskComposite,
  ]);

  /* Mantiene el portal pegado al hueco de mayor z-index: evita conflictos entre MiniPlayer,
     Cover Flow y Modo Cine mientras sigue animaciones, resize y scroll interno. */
  useEffect(() => {
    const holderId = instanceId.current;
    if (!isYT || !showVideoInPlayer || isOccludedByOverlay || isExiting) {
      if (activeHolders.delete(holderId)) {
        if (isExiting && activeHolders.size === 0) {
          forceHideYouTubeVideoPortal();
        } else {
          applyTopHolder();
        }
      } else if (isExiting && activeHolders.size === 0) {
        forceHideYouTubeVideoPortal();
      }
      return;
    }

    // 1. Sincronización inmediata
    sync();

    // 2. ResizeObserver debounced (evita redimensionar el iframe 30 veces en transiciones CSS)
    let ro: ResizeObserver | null = null;
    let roTimer: ReturnType<typeof setTimeout> | null = null;
    if (typeof ResizeObserver !== "undefined" && slotRef.current) {
      ro = new ResizeObserver(() => {
        if (roTimer) clearTimeout(roTimer);
        roTimer = setTimeout(() => {
          roTimer = null;
          sync();
        }, 90);
      });
      ro.observe(slotRef.current);
    }

    // 3. Respaldo periódico SOLO si el navegador no soporta ResizeObserver (evita reflows periódicos cada 1.2s)
    const fallbackTimer = !ro
      ? window.setInterval(() => {
        if (!document.hidden) sync();
      }, SLOT_FALLBACK_INTERVAL_MS)
      : null;

    // 4. Escuchadores de ventana (scroll en captura: llega también desde contenedores hijos)
    const onResize = () => sync();
    const onScroll = () => sync();
    const onVisibility = () => {
      if (!document.hidden) sync();
    };
    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("aura:sync-yt-slot", sync);

    return () => {
      if (fallbackTimer !== null) window.clearInterval(fallbackTimer);
      if (roTimer) clearTimeout(roTimer);
      if (ro) ro.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, { capture: true } as EventListenerOptions);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("aura:sync-yt-slot", sync);
      if (activeHolders.delete(holderId)) {
        applyTopHolder();
      }
    };
  }, [isYT, showVideoInPlayer, isOccludedByOverlay, isExiting, sync]);

  if (isNativeVideo && videoId) {
    if (!showVideoInPlayer || isOccludedByOverlay) return null;
    return (
      <NativeYouTubeVideo
        videoId={videoId}
        className={className}
        borderRadius={borderRadius}
        cropScaleX={cropScaleX}
        showFullscreenButton={showFullscreenButton}
        isExiting={isExiting}
      />
    );
  }

  if (!isYT) return null;

  return <div ref={slotRef} className={className} aria-label="Reproductor de YouTube" />;
};

export default GlobalYouTubePlayer;

