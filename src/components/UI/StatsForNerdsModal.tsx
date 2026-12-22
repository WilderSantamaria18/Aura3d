import React, { useEffect, useState } from 'react';
import { Activity, Check, Copy, ShieldCheck, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { AudioEngine } from '../../services/audioEngine';
import { audioOutputDeviceService } from '../../services/audioOutputDeviceService';
import { getAppVersion, isDesktopApp, resolveBackendBaseUrl } from '../../services/desktopBridge';
import { streamingPrefsService } from '../../services/streamingPrefsService';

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
    const iv = window.setInterval(() => setTick((n) => n + 1), 500);
    return () => {
      active = false;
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

  const rows: Array<[string, string]> = [
    ['Versión / Entorno', `Auralis v${getAppVersion()} · ${isDesktopApp() ? 'Electron Desktop' : 'Web / PWA'}`],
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

  const handleCopy = () => {
    const report = rows.map(([k, v]) => `${k}: ${v}`).join('\n');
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
