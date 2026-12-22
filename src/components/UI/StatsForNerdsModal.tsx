import React, { useEffect, useRef, useState } from 'react';
import { Activity, Check, Copy, Cpu, ShieldCheck, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { AudioEngine } from '../../services/audioEngine';
import { audioOutputDeviceService } from '../../services/audioOutputDeviceService';
import { getAppVersion, isDesktopApp, resolveBackendBaseUrl } from '../../services/desktopBridge';
import { glassAppearanceService } from '../../services/glassAppearanceService';
import { streamingPrefsService } from '../../services/streamingPrefsService';

interface PerfTelemetrySnapshot {
  fpsAvg: number;
  frameP95Ms: number;
  heapUsedMb: number | null;
  heapTotalMb: number | null;
  domNodes: number;
  canvases: number;
  iframes: number;
  apiAvgMs: number | null;
  apiSampleCount: number;
}

function readRuntimePerfSnapshot(fpsAvg: number, frameP95Ms: number): PerfTelemetrySnapshot {
  const perfMem = (
    performance as Performance & {
      memory?: { usedJSHeapSize?: number; totalJSHeapSize?: number };
    }
  ).memory;
  const heapUsedMb =
    typeof perfMem?.usedJSHeapSize === 'number'
      ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10
      : null;
  const heapTotalMb =
    typeof perfMem?.totalJSHeapSize === 'number'
      ? Math.round((perfMem.totalJSHeapSize / (1024 * 1024)) * 10) / 10
      : null;

  const domNodes = typeof document !== 'undefined' ? document.getElementsByTagName('*').length : 0;
  const canvases = typeof document !== 'undefined' ? document.getElementsByTagName('canvas').length : 0;
  const iframes = typeof document !== 'undefined' ? document.getElementsByTagName('iframe').length : 0;

  let apiAvgMs: number | null = null;
  let apiSampleCount = 0;
  if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
    const entries = performance
      .getEntriesByType('resource')
      .filter((e) => e.name.includes('/api/') && e.duration > 0)
      .slice(-10);
    apiSampleCount = entries.length;
    if (entries.length > 0) {
      const sum = entries.reduce((acc, e) => acc + e.duration, 0);
      apiAvgMs = Math.round(sum / entries.length);
    }
  }

  return {
    fpsAvg,
    frameP95Ms,
    heapUsedMb,
    heapTotalMb,
    domNodes,
    canvases,
    iframes,
    apiAvgMs,
    apiSampleCount,
  };
}

const OPEN_EVENT = 'aura:open-stats-for-nerds';

export function openStatsForNerdsModal(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OPEN_EVENT));
  }
}

async function probeWidevineStatus(): Promise<string> {
  if (typeof navigator === 'undefined' || typeof navigator.requestMediaKeySystemAccess !== 'function') {
    return 'No disponible (sin EME)';
  }
  try {
    await navigator.requestMediaKeySystemAccess('com.widevine.alpha', [
      {
        initDataTypes: ['cenc'],
        audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }],
      },
    ]);
    return 'Disponible (Widevine CDM activo)';
  } catch {
    return 'No detectado (fallback Web/YouTube)';
  }
}

/**
 * StatsForNerdsModal — Telemetría técnica en vivo (inspirado en Liner `StatsForNerdsModal`
 * y Square `WidevineProbe.kt` / `Report.kt`).
 */
export const StatsForNerdsModal: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [widevineStatus, setWidevineStatus] = useState('Comprobando...');
  const [backendLatencyMs, setBackendLatencyMs] = useState<number | null>(null);
  const [perfSnap, setPerfSnap] = useState<PerfTelemetrySnapshot>(() => readRuntimePerfSnapshot(60, 16.7));
  const frameDeltasRef = useRef<number[]>([]);
  const [, setTick] = useState(0);

  const {
    currentTrack,
    isPlaying,
    activeMusicPlatform,
    isSpotifyConnected,
    spotifyConnectMode,
    spotifyActiveDeviceName,
    lyricsOffset,
    duration,
    performanceTier,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      activeMusicPlatform: s.activeMusicPlatform,
      isSpotifyConnected: s.isSpotifyConnected,
      spotifyConnectMode: s.spotifyConnectMode,
      spotifyActiveDeviceName: s.spotifyActiveDeviceName,
      lyricsOffset: s.lyricsOffset,
      duration: s.duration,
      performanceTier: s.performanceTier,
    }))
  );

  useEffect(() => {
    const onOpen = () => setIsOpen(true);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) setIsOpen(false);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener(OPEN_EVENT, onOpen);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void probeWidevineStatus().then((res) => {
      if (active) setWidevineStatus(res);
    });
    const t0 = performance.now();
    void fetch(`${resolveBackendBaseUrl()}/api/health`)
      .then((r) => {
        if (active && r.ok) setBackendLatencyMs(Math.round(performance.now() - t0));
      })
      .catch(() => {
        if (active) setBackendLatencyMs(-1);
      });
    let rafId = 0;
    let lastTs = performance.now();
    frameDeltasRef.current = [];
    const sampleFrame = (ts: number) => {
      if (!active) return;
      const dt = ts - lastTs;
      lastTs = ts;
      if (dt > 0 && dt < 250) {
        const buf = frameDeltasRef.current;
        buf.push(dt);
        if (buf.length > 90) buf.shift();
      }
      rafId = window.requestAnimationFrame(sampleFrame);
    };
    rafId = window.requestAnimationFrame(sampleFrame);

    const iv = window.setInterval(() => {
      const deltas = frameDeltasRef.current;
      let fpsAvg = 60;
      let frameP95Ms = 16.7;
      if (deltas.length > 5) {
        const avgDt = deltas.reduce((a, b) => a + b, 0) / deltas.length;
        fpsAvg = Math.min(240, Math.round(1000 / Math.max(avgDt, 1)));
        const sorted = [...deltas].sort((a, b) => a - b);
        frameP95Ms = Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] * 10) / 10;
      }
      setPerfSnap(readRuntimePerfSnapshot(fpsAvg, frameP95Ms));
      setTick((n) => n + 1);
    }, 500);
    return () => {
      active = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.clearInterval(iv);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const diag = AudioEngine.getInstance().getDiagnosticsSnapshot();
  const outputSnap = audioOutputDeviceService.getSnapshot();
  const activeDeviceLabel =
    outputSnap.devices.find((d) => d.deviceId === diag.outputDeviceId)?.label ||
    outputSnap.defaultDeviceLabel ||
    'Predeterminado del sistema';
  const liveQuality = streamingPrefsService.getActivePlaybackQuality().label || 'Auto';
  const curPos = usePlayerStore.getState().currentTime || 0;

  const activeEngineLabel =
    activeMusicPlatform === 'spotify' && isSpotifyConnected
      ? spotifyConnectMode === 'remote'
        ? `Spotify Connect Remoto (${spotifyActiveDeviceName || 'Otro dispositivo'})`
        : 'Spotify Web Playback SDK (Aura Studio)'
      : currentTrack?.sourceType === 'youtube' || currentTrack?.youtubeId
        ? diag.bufferedEndSec > 0
          ? 'YouTube Stream Nativo (WebAudio)'
          : 'YouTube IFrame HD'
        : diag.usingBuffer
          ? 'WebAudio Buffer Local (PCM)'
          : 'HTML5 Audio Local';

  const uiStyleLabel = glassAppearanceService.get().uiStyle === 'liner' ? 'Liner' : 'Liquid Glass';
  const tierLabel =
    performanceTier === 'eco' ? 'Optimizado' : performanceTier === 'medium' ? 'Equilibrado' : 'Calidad';

  const rows: Array<[string, string]> = [
    ['Versión / Entorno', `Auralis v${getAppVersion()} · ${isDesktopApp() ? 'Electron Desktop' : 'Web / PWA'}`],
    ['Interfaz / Perfil', `${uiStyleLabel} · Rendimiento ${tierLabel}`],
    ['Motor activo', activeEngineLabel],
    ['Pista / ID', currentTrack ? `${currentTrack.title} (${currentTrack.id})` : 'Sin pista activa'],
    ['Tiempo / Búfer', `${curPos.toFixed(1)}s / ${(duration || 0).toFixed(1)}s · Buffer ${diag.bufferedEndSec.toFixed(1)}s`],
    ['Calidad / Velocidad', `${liveQuality} · ${diag.playbackRate.toFixed(2)}× (${diag.preservePitch ? 'tono fijo' : 'tono libre'})`],
    ['WebAudio / Latencia', `${Math.round(diag.sampleRate / 1000)} kHz · ${diag.contextState} · ${diag.outputLatencyMs} ms`],
    ['Salida de audio', activeDeviceLabel],
    ['Offset de letras', `${lyricsOffset >= 0 ? '+' : ''}${lyricsOffset.toFixed(2)} s`],
    ['Widevine DRM', widevineStatus],
    [
      'Backend local',
      backendLatencyMs === null
        ? 'Midiendo...'
        : backendLatencyMs < 0
          ? 'Sin conexión'
          : `OK (${backendLatencyMs} ms)`,
    ],
  ];

  const perfRows: Array<[string, string]> = [
    ['FPS / Frame p95', `${perfSnap.fpsAvg} FPS · p95 ${perfSnap.frameP95Ms} ms`],
    [
      'JS Heap (RAM)',
      perfSnap.heapUsedMb !== null
        ? `${perfSnap.heapUsedMb} MB / ${perfSnap.heapTotalMb ?? '?'} MB`
        : 'No expuesto por navegador',
    ],
    ['DOM / Capas GPU', `${perfSnap.domNodes} nodos · ${perfSnap.canvases} canvas · ${perfSnap.iframes} iframes`],
    [
      'Latencia /api/* (últ. 10)',
      perfSnap.apiAvgMs !== null ? `${perfSnap.apiAvgMs} ms promedio (${perfSnap.apiSampleCount} req)` : 'Sin llamadas recientes',
    ],
  ];

  const handleCopy = () => {
    const report = [...rows, ...perfRows].map(([k, v]) => `${k}: ${v}`).join('\n');
    void navigator.clipboard?.writeText(report).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4"
      onClick={() => setIsOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Estadísticas para Nerds"
    >
      <div
        className="w-full max-w-lg rounded-[26px] ios-glass-modal border border-white/[0.14] p-5 text-white shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl ios-glass-tile flex items-center justify-center">
              <Activity className="w-4 h-4 text-sky-300" />
            </div>
            <div>
              <h2 className="font-aesthetic text-[16px] leading-tight">Estadísticas para Nerds</h2>
              <p className="text-[11px] text-white/55">
                Telemetría de audio, Widevine DRM y reloj en vivo · {isPlaying ? 'Reproduciendo' : 'En pausa'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="w-8 h-8 rounded-full ios-glass-tile flex items-center justify-center text-white/70 hover:text-white cursor-pointer"
            aria-label="Cerrar estadísticas"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-black/35 border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden">
          {rows.map(([label, value]) => (
            <div key={label} className="px-3.5 py-2 flex items-center justify-between gap-3 text-[11.5px]">
              <span className="text-white/52 shrink-0">{label}</span>
              <span className="font-mono text-white/90 text-right truncate">{value}</span>
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-white/55 px-1">
            <Cpu className="w-3.5 h-3.5 text-emerald-300/80" />
            Telemetría de rendimiento en vivo
          </div>
          <div className="rounded-2xl bg-black/35 border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden">
            {perfRows.map(([label, value]) => (
              <div key={label} className="px-3.5 py-2 flex items-center justify-between gap-3 text-[11.5px]">
                <span className="text-white/52 shrink-0">{label}</span>
                <span className="font-mono text-emerald-200/90 text-right truncate">{value}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-white/50">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-300/80" />
            Sin telemetría externa · 100 % local
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="h-8 px-3.5 rounded-full ios-glass-tile ios-press text-[11.5px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copiado' : 'Copiar reporte'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default StatsForNerdsModal;
