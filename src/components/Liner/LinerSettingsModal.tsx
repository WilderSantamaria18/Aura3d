import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  CheckCircle2,
  Database,
  Info,
  Keyboard,
  LogOut,
  Palette,
  Play,
  Search,
  Trash2,
  Tv,
  UserRound,
  X,
} from 'lucide-react';
import { clearLinerRadioCache } from '../../services/linerRadioService';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import {
  glassAppearanceService,
  profileToPerformanceTier,
} from '../../services/glassAppearanceService';
import { clearAppCache, formatBytes } from '../../services/appCleanupService';
import { useTranslation } from 'react-i18next';
import {
  LINER_ACCENT_PRESETS,
  linerAccentService,
  type LinerThemeMode,
} from '../../services/linerAccentService';
import {
  audioOutputDeviceService,
  SYSTEM_DEFAULT_DEVICE_ID,
} from '../../services/audioOutputDeviceService';
import { AudioEngine } from '../../services/audioEngine';
import type { ReverbPreset } from '../../types/audio';
import {
  streamingPrefsService,
  type StreamingQualityMode,
} from '../../services/streamingPrefsService';
import { adGuardService } from '../../services/adGuardService';
import { sponsorBlockService } from '../../services/sponsorBlockService';
import { MINI_ISLAND_POSITIONS, miniIslandService } from '../../services/miniIslandService';
import { youtubeAuthService } from '../../services/youtubeAuthService';
import { searchHistoryService } from '../../services/pinnedAndSearchHistoryService';
import { appUpdaterService, parseReleaseNotes } from '../../services/appUpdaterService';
import { getAppVersion, getDesktopApi, isDesktopApp } from '../../services/desktopBridge';
import { openAccountConnectModal } from '../UI/AccountOnboardingModal';
import { openStatsForNerdsModal } from '../UI/StatsForNerdsModal';

type SettingsTab = 'account' | 'playback' | 'shortcuts' | 'appearance' | 'youtube' | 'storage' | 'about';

interface LinerSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const TAB_META: Record<SettingsTab, { label: string; description: string; keywords: string }> = {
  account: {
    label: 'Cuenta',
    description: 'Administra tus sesiones de YouTube Music y Spotify conectadas en Auralis.',
    keywords: 'cuenta perfil youtube spotify login sesion conectar salir',
  },
  playback: {
    label: 'Reproducción',
    description: 'Dispositivo de salida hardware, velocidad, calidad de vídeo y filtros.',
    keywords: 'audio salida auriculares altavoces velocidad pitch calidad video youtube anuncios adguard sponsorblock',
  },
  shortcuts: {
    label: 'Atajos',
    description: 'Atajos rápidos de teclado para controlar el reproductor sin usar el ratón.',
    keywords: 'atajos teclado shortcuts espacio siguiente anterior buscar volumen',
  },
  appearance: {
    label: 'Apariencia',
    description: 'Interfaz Liner Minimal o Liquid Glass, color de acento, fondo difuminado y borde cromo.',
    keywords: 'apariencia tema interfaz liner liquid glass color acento cromo pistacho zafiro camaleon fondo difuminado blur',
  },
  youtube: {
    label: 'YouTube',
    description: 'Sesión TV Device / Cookie, calidad de transmisión y filtros de YouTube Music.',
    keywords: 'youtube tv device cookie calidad sponsorblock anuncios sesion cuenta',
  },
  storage: {
    label: 'Almacenamiento',
    description: 'Limpieza rápida de caché de búsquedas, portadas en RAM y diagnósticos.',
    keywords: 'almacenamiento cache ram memoria limpiar historial stats nerds diagnostico',
  },
  about: {
    label: 'Acerca de',
    description: 'Información de compilación y búsqueda de actualizaciones de Auralis Studio.',
    keywords: 'acerca version actualizar electron web auralis',
  },
};

const TAB_GROUPS: Array<{ groupLabel: string; tabs: SettingsTab[] }> = [
  { groupLabel: 'CUENTA', tabs: ['account'] },
  { groupLabel: 'REPRODUCTOR', tabs: ['playback', 'shortcuts'] },
  { groupLabel: 'INTERFAZ', tabs: ['appearance'] },
  { groupLabel: 'INTEGRACIONES', tabs: ['youtube'] },
  { groupLabel: 'APLICACIÓN', tabs: ['storage', 'about'] },
];

const KEYBOARD_SHORTCUTS: Array<{ keys: string[]; desc: string }> = [
  { keys: ['Espacio'], desc: 'Reproducir o pausar la pista actual' },
  { keys: ['→'], desc: 'Adelantar 5 segundos' },
  { keys: ['←'], desc: 'Retroceder 5 segundos' },
  { keys: ['Shift', '→'], desc: 'Siguiente canción' },
  { keys: ['Shift', '←'], desc: 'Canción anterior' },
  { keys: ['Ctrl', 'K'], desc: 'Abrir buscador detallado' },
  { keys: ['H'], desc: 'Ocultar / mostrar controles en el visualizador' },
  { keys: ['M'], desc: 'Silenciar / activar audio' },
  { keys: ['Esc'], desc: 'Salir de pantalla completa o cerrar panel' },
];

const LinerToggle: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full border-0 p-0 cursor-pointer transition-colors duration-200 ${
      checked ? '' : 'bg-white/[0.12] hover:bg-white/[0.18]'
    }`}
    style={checked ? { backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)' } : undefined}
  >
    <span
      className={`block h-[18px] w-[18px] rounded-full transition-transform duration-200 ${
        checked ? 'translate-x-[18px]' : 'translate-x-[2px] bg-white/60'
      }`}
      style={checked ? { backgroundColor: 'var(--liner-btn-primary-text, #10140d)' } : undefined}
    />
  </button>
);

const TabIcon: React.FC<{ id: SettingsTab }> = ({ id }) => {
  switch (id) {
    case 'account':
      return <UserRound className="w-[15px] h-[15px]" />;
    case 'playback':
      return <Play className="w-[15px] h-[15px]" />;
    case 'shortcuts':
      return <Keyboard className="w-[15px] h-[15px]" />;
    case 'appearance':
      return <Palette className="w-[15px] h-[15px]" />;
    case 'youtube':
      return <Tv className="w-[15px] h-[15px]" />;
    case 'storage':
      return <Database className="w-[15px] h-[15px]" />;
    case 'about':
      return <Info className="w-[15px] h-[15px]" />;
  }
};

/**
 * LinerSettingsModal — Port 1:1 de `tryliner/desktop/src/features/settings/ui/SettingsModal.tsx`.
 * Renderizado vía `createPortal(..., document.body)` para garantizar centrado perfecto y 0 bloqueos de clic.
 */
export const LinerSettingsModal: React.FC<LinerSettingsModalProps> = ({ isOpen, onClose }) => {
  const { i18n } = useTranslation();
  const [tab, setTab] = useState<SettingsTab>('appearance');
  const [searchQuery, setSearchQuery] = useState('');
  const [hwSnap, setHwSnap] = useState(() => audioOutputDeviceService.getSnapshot());
  const [speed, setSpeed] = useState(() => AudioEngine.getInstance().getPlaybackSpeed());
  const [prefs, setPrefs] = useState(() => streamingPrefsService.get());
  const [adGuard, setAdGuard] = useState(() => adGuardService.getSnapshot());
  const [sponsorOn, setSponsorOn] = useState(() => sponsorBlockService.isEnabled());
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);

  const glass = useSyncExternalStore(
    (cb) => glassAppearanceService.subscribe(cb),
    () => glassAppearanceService.get(),
    () => glassAppearanceService.get()
  );

  const linerAccent = useSyncExternalStore(
    (cb) => linerAccentService.subscribe(cb),
    () => linerAccentService.get(),
    () => linerAccentService.get()
  );

  const ytStatus = useSyncExternalStore(
    (cb) => youtubeAuthService.subscribe(cb),
    () => youtubeAuthService.getCachedStatus(),
    () => youtubeAuthService.getCachedStatus()
  );

  const updater = useSyncExternalStore(
    appUpdaterService.subscribe,
    appUpdaterService.getSnapshot,
    appUpdaterService.getSnapshot
  );

  const {
    isSpotifyConnected,
    eqBands,
    setEqBandGain,
    lyricsAutoScroll,
    setLyricsAutoScroll,
    useHistoryForQueueRecommendations,
    setUseHistoryForQueueRecommendations,
  } = usePlayerStore(
    useShallow((s) => ({
      isSpotifyConnected: s.isSpotifyConnected,
      eqBands: s.eqBands,
      setEqBandGain: s.setEqBandGain,
      lyricsAutoScroll: s.lyricsAutoScroll,
      setLyricsAutoScroll: s.setLyricsAutoScroll,
      useHistoryForQueueRecommendations: s.useHistoryForQueueRecommendations,
      setUseHistoryForQueueRecommendations: s.setUseHistoryForQueueRecommendations,
    }))
  );
  const [uninstallInfo, setUninstallInfo] = useState<{
    canUninstall: boolean;
    isPackaged: boolean;
    method: string;
    hint?: string;
  } | null>(null);
  const [uninstallStatus, setUninstallStatus] = useState<string | null>(null);
  const [uninstalling, setUninstalling] = useState(false);

  useEffect(() => {
    if (!isOpen || tab !== 'about') return;
    const desktop = getDesktopApi();
    if (desktop?.updater?.getUninstallInfo) {
      void desktop.updater
        .getUninstallInfo()
        .then((info) => setUninstallInfo(info))
        .catch(() => setUninstallInfo(null));
    }
  }, [isOpen, tab]);

  const handleUninstallApp = async () => {
    const desktop = getDesktopApi();
    if (!desktop?.updater?.uninstallApp || uninstalling) return;
    setUninstalling(true);
    setUninstallStatus(null);
    try {
      const res = await desktop.updater.uninstallApp();
      if (res?.cancelled) setUninstallStatus(null);
      else if (res?.hint) setUninstallStatus(res.hint);
      else if (res?.error) setUninstallStatus(res.error);
    } catch {
      setUninstallStatus('No se pudo iniciar la desinstalación.');
    } finally {
      setUninstalling(false);
    }
  };
  const [reverbPreset, setReverbPreset] = useState<ReverbPreset>('off');
  const [miniIslandCfg, setMiniIslandCfg] = useState(() => miniIslandService.get());

  useEffect(() => {
    return miniIslandService.subscribe(() => setMiniIslandCfg(miniIslandService.get()));
  }, []);

  const applyEqPreset = (gains: number[]) => {
    const engine = AudioEngine.getInstance();
    eqBands.forEach((b, idx) => {
      const g = gains[idx] ?? 0;
      setEqBandGain(b.id, g);
      engine.setBandGain(b.id, g);
    });
  };
  const { connectSpotify, disconnectSpotify } = useSpotifyPlayer();

  useEffect(() => {
    if (!isOpen) return;
    void audioOutputDeviceService.refresh();
    void youtubeAuthService.getStatus(true);
    const u1 = audioOutputDeviceService.subscribe(() => setHwSnap(audioOutputDeviceService.getSnapshot()));
    const u2 = streamingPrefsService.subscribe(() => setPrefs(streamingPrefsService.get()));
    const u3 = adGuardService.subscribe(() => setAdGuard(adGuardService.getSnapshot()));
    const u4 = sponsorBlockService.subscribe(() => setSponsorOn(sponsorBlockService.isEnabled()));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      u1();
      u2();
      u3();
      u4();
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return TAB_GROUPS;
    return TAB_GROUPS.map((g) => ({
      ...g,
      tabs: g.tabs.filter((t) => {
        const meta = TAB_META[t];
        return (
          meta.label.toLowerCase().includes(q) ||
          meta.description.toLowerCase().includes(q) ||
          meta.keywords.includes(q)
        );
      }),
    })).filter((g) => g.tabs.length > 0);
  }, [searchQuery]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) return;
    const flat = filteredGroups.flatMap((g) => g.tabs);
    if (flat.length > 0 && !flat.includes(tab)) {
      setTab(flat[0]);
    }
  }, [searchQuery, filteredGroups, tab]);

  if (!isOpen || typeof document === 'undefined') return null;

  const activeMeta = TAB_META[tab];

  return createPortal(
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 pointer-events-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Ajustes de Liner"
    >
      {/* Contenedor 1:1 de SettingsModal.tsx: 940×700 sobre canvas negro #000000 */}
      <div
        className="liner-modal-enter liner-chrome-surface w-[min(940px,94vw)] h-[min(680px,88dvh)] rounded-[20px] bg-[#000000] border border-white/[0.08] shadow-[0_32px_90px_-16px_rgba(0,0,0,0.92)] flex overflow-hidden text-white select-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Columna izquierda: SettingsSidebar sobre #000000 */}
        <aside className="w-[216px] shrink-0 bg-[#000000] p-[12px] flex flex-col gap-[10px]">
          {/* Buscador de ajustes estilo Liner */}
          <div className="h-[34px] rounded-[9px] bg-[#141414] border border-white/[0.06] px-2.5 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-white/40 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar ajuste..."
              className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[12.5px] text-white placeholder:text-white/35"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpiar búsqueda"
                className="text-white/45 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Grupos de pestañas */}
          <div className="flex-1 min-h-0 overflow-y-auto space-y-3.5 pr-0.5">
            {filteredGroups.map((group) => (
              <div key={group.groupLabel} className="space-y-0.5">
                <div className="px-2.5 pb-1 text-[10.5px] font-[600] tracking-[0.06em] text-white/35">
                  {group.groupLabel}
                </div>
                {group.tabs.map((id) => {
                  const active = tab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTab(id)}
                      className={`h-[34px] w-full px-2.5 rounded-[8px] flex items-center gap-2.5 text-[13px] font-[500] transition-colors cursor-pointer ${
                        active
                          ? 'bg-white/[0.10] text-white'
                          : 'text-white/60 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      <span
                        style={active ? { color: 'var(--liner-accent-brand-text, #dcf4ca)' } : undefined}
                        className={active ? '' : 'text-white/45'}
                      >
                        <TabIcon id={id} />
                      </span>
                      <span className="truncate">{TAB_META[id].label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Pie: Stats + Tarjeta fija de usuario (Captura 3) */}
          <div className="pt-2 border-t border-white/[0.06] space-y-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                openStatsForNerdsModal();
              }}
              className="h-[32px] w-full px-2.5 rounded-[8px] flex items-center gap-2.5 text-[12px] font-[500] text-white/60 hover:bg-white/[0.06] hover:text-white cursor-pointer transition-colors"
            >
              <Activity
                className="w-[14px] h-[14px]"
                style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
              />
              <span>Stats para Nerds</span>
            </button>

            <div className="rounded-[10px] bg-[#141414] border border-white/[0.06] p-2 flex items-center gap-2.5">
              <div className="relative w-[32px] h-[32px] rounded-[8px] bg-[#1f1f1f] flex items-center justify-center shrink-0">
                {ytStatus.user?.picture ? (
                  <img
                    src={ytStatus.user.picture}
                    alt="Usuario"
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-[8px] object-cover"
                  />
                ) : (
                  <span className="text-[12px] font-[600] text-white/85 uppercase">
                    {(ytStatus.user?.name || (isSpotifyConnected ? 'S' : 'U')).slice(0, 1)}
                  </span>
                )}
                <span
                  className={`absolute -right-0.5 -bottom-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#141414] ${
                    ytStatus.connected || isSpotifyConnected ? 'bg-[#4ade80]' : 'bg-white/25'
                  }`}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[12px] font-[600] text-white truncate leading-tight">
                  {ytStatus.user?.name || (isSpotifyConnected ? 'Spotify' : 'Invitado')}
                </div>
                <div className="text-[10.5px] text-white/45 truncate leading-tight mt-0.5">
                  {ytStatus.connected && isSpotifyConnected
                    ? 'YT + Spotify'
                    : ytStatus.connected
                      ? 'YouTube conectado'
                      : isSpotifyConnected
                        ? 'Spotify conectado'
                        : 'Sin cuenta'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTab('account')}
                title="Gestionar cuentas"
                aria-label="Gestionar cuentas"
                className="w-7 h-7 rounded-[7px] hover:bg-white/[0.08] flex items-center justify-center text-white/55 hover:text-white cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </aside>

        {/* Columna derecha: tarjeta elevada 1:1 (`my-[8px] mr-[8px] rounded-[14px] rounded-l-[8px] bg-[#141414]`) */}
        <div className="relative my-[8px] mr-[8px] flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[14px] rounded-l-[8px] bg-[#141414]">
          {/* DialogHeader */}
          <div className="shrink-0 px-[22px] pt-[18px] pb-[14px] flex items-start justify-between gap-4 border-b border-white/[0.06]">
            <div className="min-w-0">
              <h2 className="m-0 text-[17px] font-[600] text-white leading-tight">
                {activeMeta.label}
              </h2>
              <p className="m-0 mt-1 text-[12.5px] text-white/50 leading-snug">
                {activeMeta.description}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar ajustes"
              className="w-[30px] h-[30px] shrink-0 rounded-[8px] hover:bg-white/[0.08] flex items-center justify-center text-white/55 hover:text-white cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Contenido scrollable por pestaña */}
          <div className="min-h-0 flex-1 overflow-y-auto px-[22px] py-[18px]">
            <div key={tab} className="liner-page-enter space-y-4">
              {tab === 'account' && (
                <>
                  <div className="rounded-[12px] bg-white/[0.04] p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[14px] font-[500] text-white flex items-center gap-1.5">
                        <span>YouTube Music</span>
                        {ytStatus.connected && <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80]" />}
                      </div>
                      <div className="text-[12px] text-white/50 mt-0.5 truncate">
                        {ytStatus.connected
                          ? `Conectado como ${ytStatus.user?.name || 'Cuenta vinculada'}`
                          : 'Sin sesión iniciada. Vincula tu cuenta para sincronizar listas y evitar bloqueos.'}
                      </div>
                    </div>
                    {ytStatus.connected ? (
                      <button
                        type="button"
                        onClick={() => void youtubeAuthService.logout()}
                        className="h-[34px] px-3.5 rounded-[8px] bg-white/[0.08] hover:bg-white/[0.14] text-[12.5px] font-[500] text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Desconectar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          openAccountConnectModal();
                        }}
                        className="h-[34px] px-3.5 rounded-[8px] text-[12.5px] font-[600] cursor-pointer hover:opacity-90 shrink-0"
                        style={{
                          backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                          color: 'var(--liner-btn-primary-text, #10140d)',
                        }}
                      >
                        Conectar YouTube
                      </button>
                    )}
                  </div>

                  <div className="rounded-[12px] bg-white/[0.04] p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[14px] font-[500] text-white flex items-center gap-1.5">
                        <span>Spotify</span>
                        {isSpotifyConnected && <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80]" />}
                      </div>
                      <div className="text-[12px] text-white/50 mt-0.5 truncate">
                        {isSpotifyConnected
                          ? 'Conectado con Spotify Connect, álbumes y playlists.'
                          : 'Conecta tu cuenta de Spotify para usar el entorno Spotify.'}
                      </div>
                    </div>
                    {isSpotifyConnected ? (
                      <button
                        type="button"
                        onClick={() => void disconnectSpotify()}
                        className="h-[34px] px-3.5 rounded-[8px] bg-white/[0.08] hover:bg-white/[0.14] text-[12.5px] font-[500] text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Desconectar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          void connectSpotify();
                        }}
                        className="h-[34px] px-3.5 rounded-[8px] text-[12.5px] font-[600] cursor-pointer hover:opacity-90 shrink-0"
                        style={{
                          backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                          color: 'var(--liner-btn-primary-text, #10140d)',
                        }}
                      >
                        Conectar Spotify
                      </button>
                    )}
                  </div>
                </>
              )}

              {tab === 'appearance' && (
                <>
                  <div className="rounded-[12px] bg-white/[0.04] p-4 space-y-3">
                    <div>
                      <div className="text-[14px] font-[500] text-white">Interfaz de Auralis</div>
                      <div className="text-[12px] text-white/45 mt-0.5">
                        Cambia al instante entre Liner Minimal (ultraligero) y Liquid Glass (visualizadores 3D)
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => glassAppearanceService.update({ uiStyle: 'liner' })}
                        className="h-[38px] rounded-[8px] text-[13px] font-[600] cursor-pointer transition-opacity hover:opacity-90"
                        style={
                          glass.uiStyle === 'liner'
                            ? {
                                backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                                color: 'var(--liner-btn-primary-text, #10140d)',
                              }
                            : undefined
                        }
                      >
                        Liner Minimal (Activo)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          glassAppearanceService.update({ uiStyle: 'liquid_glass' });
                          onClose();
                        }}
                        className="h-[38px] rounded-[8px] text-[13px] font-[600] bg-white/[0.07] text-white/85 hover:bg-white/[0.13] hover:text-white cursor-pointer transition-colors"
                      >
                        Cambiar a Liquid Glass
                      </button>
                    </div>
                  </div>

                  {/* Idioma, Tema (Sistema / Claro / Oscuro), Ventana y Reverberación de letras — 1:1 Captura 3 de Liner */}
                  <div className="rounded-[12px] bg-white/[0.04] divide-y divide-white/[0.06]">
                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[14px] font-[500] text-white">Idioma</div>
                        <div className="text-[12px] text-white/45 mt-0.5">
                          Selecciona el idioma de la interfaz
                        </div>
                      </div>
                      <select
                        value={(i18n.language || 'es').startsWith('en') ? 'en' : 'es'}
                        onChange={(e) => void i18n.changeLanguage(e.target.value)}
                        aria-label="Idioma de la interfaz"
                        className="h-[34px] px-3 rounded-[8px] bg-[#1a1a1c] border border-white/[0.10] text-[13px] text-white outline-none cursor-pointer"
                      >
                        <option value="es">Español</option>
                        <option value="en">English</option>
                      </select>
                    </div>

                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[14px] font-[500] text-white">Tema</div>
                        <div className="text-[12px] text-white/45 mt-0.5">
                          Elige la apariencia general de la aplicación
                        </div>
                      </div>
                      <div className="inline-flex items-center p-1 rounded-[10px] bg-black/40 border border-white/[0.07]">
                        {(
                          [
                            ['system', 'Sistema'],
                            ['light', 'Claro'],
                            ['dark', 'Oscuro'],
                          ] as Array<[LinerThemeMode, string]>
                        ).map(([mode, label]) => {
                          const active = (linerAccent.theme || 'dark') === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => linerAccentService.update({ theme: mode })}
                              className={`h-[28px] px-3 rounded-[7px] text-[12.5px] font-[500] cursor-pointer transition-colors ${
                                active ? 'bg-white/[0.16] text-white' : 'text-white/55 hover:text-white'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13.5px] font-[500] text-white">
                          Recordar tamaño y posición de la ventana
                        </div>
                        <div className="text-[12px] text-white/45 mt-0.5">
                          Abrir la ventana con el mismo tamaño y en el mismo lugar donde la dejaste
                        </div>
                      </div>
                      <LinerToggle
                        checked={Boolean(linerAccent.rememberWindowBounds)}
                        onChange={(next) => linerAccentService.update({ rememberWindowBounds: next })}
                        ariaLabel="Recordar tamaño y posición de la ventana"
                      />
                    </div>

                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13.5px] font-[500] text-white">
                          Reverberación luminosa en letras
                        </div>
                        <div className="text-[12px] text-white/45 mt-0.5">
                          Halo suave y desenfoque ambiental en la línea activa estilo Liner
                        </div>
                      </div>
                      <LinerToggle
                        checked={linerAccent.lyricsGlow !== false}
                        onChange={(next) => linerAccentService.update({ lyricsGlow: next })}
                        ariaLabel="Reverberación luminosa en letras"
                      />
                    </div>
                  </div>

                  {/* Color de énfasis con círculos exactos de Captura 3 + Borde Cromo */}
                  <div className="rounded-[12px] bg-white/[0.04] divide-y divide-white/[0.06]">
                    <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="text-[14px] font-[500] text-white flex items-center gap-2">
                          <span>Color de énfasis</span>
                          <span className="text-[11px] font-[500] px-2 py-0.5 rounded-full bg-white/[0.08] text-white/75">
                            {LINER_ACCENT_PRESETS.find((p) => p.id === linerAccent.accentId)?.label || 'Pistacho Liner'}
                          </span>
                        </div>
                        <div className="text-[12px] text-white/45 mt-0.5">
                          Colores Liner, 4 paletas Cromo y Portada Viva (contraste automático)
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {LINER_ACCENT_PRESETS.map((preset) => {
                          const active = linerAccent.accentId === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              title={preset.label}
                              aria-label={preset.label}
                              aria-pressed={active}
                              onClick={() => linerAccentService.update({ accentId: preset.id })}
                              className={`w-[24px] h-[24px] rounded-full cursor-pointer transition-transform hover:scale-110 ${
                                active
                                  ? 'ring-2 ring-white ring-offset-2 ring-offset-[#141414] scale-105'
                                  : 'border border-white/15'
                              }`}
                              style={{
                                background: preset.swatchBackground || preset.hex,
                              }}
                            />
                          );
                        })}
                      </div>
                    </div>

                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13.5px] font-[500] text-white">Borde Cromo Especular</div>
                        <div className="text-[12px] text-white/45">
                          Añade un filo metálico sutil de 1 px a todas las regiones de Liner
                        </div>
                      </div>
                      <LinerToggle
                        checked={linerAccent.chromeBorder}
                        onChange={(next) => linerAccentService.update({ chromeBorder: next })}
                        ariaLabel="Borde Cromo Especular"
                      />
                    </div>

                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13.5px] font-[500] text-white">
                          Portadas animadas (Solo Apple Music)
                        </div>
                        <div className="text-[12px] text-white/45">
                          Muestra Canvas animado únicamente desde Apple Music en el escenario de Liner
                        </div>
                      </div>
                      <LinerToggle
                        checked={linerAccent.appleMusicCanvas}
                        onChange={(next) => linerAccentService.update({ appleMusicCanvas: next })}
                        ariaLabel="Portadas animadas solo Apple Music"
                      />
                    </div>

                    <div className="p-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[13.5px] font-[500] text-white">Fondo difuminado de portada</div>
                          <div className="text-[12px] text-white/45">
                            Refleja los colores y la portada de la canción actual en el fondo de Liner
                          </div>
                        </div>
                        <LinerToggle
                          checked={linerAccent.blurredCoverBackdrop}
                          onChange={(next) => linerAccentService.update({ blurredCoverBackdrop: next })}
                          ariaLabel="Fondo difuminado de portada"
                        />
                      </div>
                      {linerAccent.blurredCoverBackdrop && (
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              ['subtle', 'Sutil'],
                              ['balanced', 'Equilibrado'],
                              ['vivid', 'Intenso'],
                            ] as const
                          ).map(([id, label]) => {
                            const active = linerAccent.blurBackdropIntensity === id;
                            return (
                              <button
                                key={id}
                                type="button"
                                onClick={() => linerAccentService.update({ blurBackdropIntensity: id })}
                                className={`h-[32px] rounded-[8px] text-[12.5px] font-[500] cursor-pointer ${
                                  active ? '' : 'bg-white/[0.07] text-white/75 hover:bg-white/[0.12]'
                                }`}
                                style={
                                  active
                                    ? {
                                        backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                                        color: 'var(--liner-btn-primary-text, #10140d)',
                                      }
                                    : undefined
                                }
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Sección Sidebar 1:1 de Captura 3 */}
                  <div className="space-y-2 pt-1">
                    <div className="text-[13.5px] font-[600] text-white/90 px-0.5">Sidebar</div>
                    <div className="rounded-[12px] bg-white/[0.04] divide-y divide-white/[0.06]">
                      <div className="p-4 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[13.5px] font-[500] text-white">Canciones recientes</div>
                          <div className="text-[12px] text-white/45">
                            Muestra el acceso directo de recientes en la barra lateral
                          </div>
                        </div>
                        <LinerToggle
                          checked={linerAccent.showRecentShortcut}
                          onChange={(next) => linerAccentService.update({ showRecentShortcut: next })}
                          ariaLabel="Mostrar recientes en barra lateral"
                        />
                      </div>
                      <div className="p-4 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[13.5px] font-[500] text-white">Biblioteca y archivos</div>
                          <div className="text-[12px] text-white/45">
                            Muestra el acceso directo de biblioteca local en la barra lateral
                          </div>
                        </div>
                        <LinerToggle
                          checked={linerAccent.showLocalShortcut}
                          onChange={(next) => linerAccentService.update({ showLocalShortcut: next })}
                          ariaLabel="Mostrar biblioteca local en barra lateral"
                        />
                      </div>
                      <div className="p-4 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[13.5px] font-[500] text-white">Solo playlists fijadas</div>
                          <div className="text-[12px] text-white/45">
                            Muestra únicamente las playlists que fijaste. Favoritos siempre permanece.
                          </div>
                        </div>
                        <LinerToggle
                          checked={linerAccent.pinnedOnlyPlaylists}
                          onChange={(next) => linerAccentService.update({ pinnedOnlyPlaylists: next })}
                          ariaLabel="Solo playlists fijadas"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Mini-reproductor flotante al minimizar en escritorio (diseño único cuadrado estilo Apple Music) */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between px-0.5">
                      <span className="text-[13.5px] font-[600] text-white/90">
                        Diseño al minimizar (Escritorio)
                      </span>
                      {isDesktopApp() && miniIslandCfg.enabled && (
                        <button
                          type="button"
                          onClick={() => miniIslandService.preview()}
                          className="h-[26px] px-2.5 rounded-[7px] bg-white/[0.08] hover:bg-white/[0.15] text-[11.5px] font-[500] text-white/85 hover:text-white cursor-pointer"
                        >
                          Vista previa
                        </button>
                      )}
                    </div>
                    <div className="rounded-[12px] bg-white/[0.04] divide-y divide-white/[0.06]">
                      <div className="p-4 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[13.5px] font-[500] text-white">
                            Portada Apple Music al minimizar
                          </div>
                          <div className="text-[12px] text-white/45 mt-0.5">
                            Muestra un cuadro minimalista arrastrable con la portada y controles (Anterior, Play/Pausa, Siguiente)
                          </div>
                        </div>
                        <LinerToggle
                          checked={miniIslandCfg.enabled}
                          onChange={(next) =>
                            miniIslandService.update({ enabled: next, preset: 'minimal' })
                          }
                          ariaLabel="Activar diseño al minimizar"
                        />
                      </div>
                      {miniIslandCfg.enabled && (
                        <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <div className="text-[13px] font-[500] text-white">Posición inicial</div>
                            <div className="text-[11.5px] text-white/45 mt-0.5">
                              Luego puedes arrastrarlo libremente a cualquier lugar de la pantalla
                            </div>
                          </div>
                          <div className="inline-flex items-center rounded-[8px] bg-white/[0.07] p-[3px] gap-1 shrink-0">
                            {MINI_ISLAND_POSITIONS.map((pos) => {
                              const active = miniIslandCfg.position === pos.id;
                              return (
                                <button
                                  key={pos.id}
                                  type="button"
                                  onClick={() =>
                                    miniIslandService.update({ position: pos.id, preset: 'minimal' })
                                  }
                                  className={`h-[26px] px-2.5 rounded-[6px] text-[12px] font-[500] cursor-pointer transition-colors ${
                                    active
                                      ? 'bg-white/[0.16] text-white'
                                      : 'text-white/55 hover:text-white'
                                  }`}
                                >
                                  {pos.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}

              {tab === 'playback' && (
                <>
                  <div className="rounded-[12px] bg-white/[0.04] p-4 space-y-2.5">
                    <div className="text-[14px] font-[500] text-white">Dispositivo de salida (Hardware)</div>
                    <select
                      aria-label="Dispositivo de salida de audio"
                      value={hwSnap.selectedDeviceId}
                      onChange={(e) => void audioOutputDeviceService.selectDevice(e.target.value)}
                      className="w-full h-[38px] px-3 rounded-[8px] bg-[#0a0a0a] border border-white/[0.08] text-[13px] text-white outline-none cursor-pointer"
                    >
                      <option value={SYSTEM_DEFAULT_DEVICE_ID} className="bg-[#0a0a0a]">
                        {hwSnap.defaultDeviceLabel
                          ? `Predeterminado (${hwSnap.defaultDeviceLabel})`
                          : 'Predeterminado del sistema'}
                      </option>
                      {hwSnap.devices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId} className="bg-[#0a0a0a]">
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="rounded-[12px] bg-white/[0.04] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[14px] font-[500] text-white">
                        Velocidad de reproducción ({speed.rate.toFixed(2)}×)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            AudioEngine.getInstance().setPlaybackSpeed(1.0, speed.preservePitch);
                            setSpeed({ rate: 1.0, preservePitch: speed.preservePitch });
                          }}
                          className="h-[26px] px-2 rounded-[7px] bg-white/[0.06] text-[11px] font-medium text-white/70 hover:bg-white/[0.12] hover:text-white cursor-pointer"
                        >
                          1.0×
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = !speed.preservePitch;
                            AudioEngine.getInstance().setPlaybackSpeed(speed.rate, next);
                            setSpeed({ rate: speed.rate, preservePitch: next });
                          }}
                          className="h-[26px] px-2.5 rounded-[7px] bg-white/[0.08] text-[11.5px] font-medium text-white/85 hover:bg-white/[0.14] cursor-pointer"
                        >
                          {speed.preservePitch ? 'Tono original' : 'Tono libre'}
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      aria-label="Control continuo de velocidad de reproducción"
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      value={speed.rate}
                      onChange={(e) => {
                        const r = Number(e.target.value);
                        AudioEngine.getInstance().setPlaybackSpeed(r, speed.preservePitch);
                        setSpeed({ rate: r, preservePitch: speed.preservePitch });
                      }}
                      className="w-full cursor-pointer"
                    />
                    <div className="grid grid-cols-6 gap-1.5">
                      {[0.75, 0.85, 1.0, 1.15, 1.25, 1.5].map((r) => {
                        const active = Math.abs(speed.rate - r) < 0.01;
                        return (
                          <button
                            key={r}
                            type="button"
                            onClick={() => {
                              AudioEngine.getInstance().setPlaybackSpeed(r, speed.preservePitch);
                              setSpeed({ rate: r, preservePitch: speed.preservePitch });
                            }}
                            className={`h-[30px] rounded-[8px] text-[12px] font-mono font-semibold cursor-pointer ${
                              active ? '' : 'bg-white/[0.07] text-white/75 hover:bg-white/[0.12]'
                            }`}
                            style={
                              active
                                ? {
                                    backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                                    color: 'var(--liner-btn-primary-text, #10140d)',
                                  }
                                : undefined
                            }
                          >
                            {r}×
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Ecualizador de 10 bandas funcional conectado a AudioEngine + playerStore */}
                  <div className="rounded-[12px] bg-white/[0.04] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[14px] font-[500] text-white">Ecualizador de 10 bandas</div>
                        <div className="text-[11.5px] text-white/45">
                          Ajusta graves, medios y agudos en tiempo real (-12 dB a +12 dB)
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {(
                          [
                            ['Plano', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
                            ['Bass', [6, 5, 4, 2, 0, 0, 0, 1, 2, 2]],
                            ['Vocal', [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1]],
                            ['Electrónica', [5, 4, 2, 0, -1, 1, 3, 4, 5, 4]],
                            ['Suave', [2, 1, 0, 0, 0, -1, -2, -2, -3, -3]],
                          ] as Array<[string, number[]]>
                        ).map(([label, gains]) => (
                          <button
                            key={label}
                            type="button"
                            onClick={() => applyEqPreset(gains)}
                            className="h-[26px] px-2.5 rounded-[7px] bg-white/[0.07] hover:bg-white/[0.14] text-[11.5px] font-medium text-white/80 hover:text-white cursor-pointer"
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 pt-1">
                      {eqBands.map((band) => (
                        <div key={band.id} className="flex flex-col items-center gap-1.5">
                          <span className="text-[10px] font-mono text-white/55">
                            {band.gain > 0 ? `+${band.gain}` : band.gain}
                          </span>
                          <input
                            type="range"
                            aria-label={`Banda ${band.label}`}
                            min={-12}
                            max={12}
                            step={1}
                            value={band.gain}
                            onChange={(e) => {
                              const g = Number(e.target.value);
                              setEqBandGain(band.id, g);
                              AudioEngine.getInstance().setBandGain(band.id, g);
                            }}
                            className="h-[74px] w-4 cursor-pointer"
                            style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                          />
                          <span className="text-[10px] text-white/45">{band.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Reverberación acústica funcional */}
                  <div className="rounded-[12px] bg-white/[0.04] p-4 space-y-2.5">
                    <div className="text-[14px] font-[500] text-white">Reverberación (Reverb)</div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {(
                        [
                          ['off', 'Apagado'],
                          ['studio', 'Estudio'],
                          ['club', 'Club'],
                          ['concert', 'Concierto'],
                          ['cathedral', 'Catedral'],
                        ] as ReadonlyArray<[ReverbPreset, string]>
                      ).map(([id, label]) => {
                        const active = reverbPreset === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              setReverbPreset(id);
                              AudioEngine.getInstance().setReverbPreset(id);
                            }}
                            className={`h-[32px] rounded-[8px] text-[12px] font-[500] cursor-pointer ${
                              active ? '' : 'bg-white/[0.07] text-white/75 hover:bg-white/[0.12]'
                            }`}
                            style={
                              active
                                ? {
                                    backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                                    color: 'var(--liner-btn-primary-text, #10140d)',
                                  }
                                : undefined
                            }
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-[12px] bg-white/[0.04] p-4 space-y-2.5">
                    <div className="text-[14px] font-[500] text-white">Calidad de vídeo YouTube</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          ['high', 'Más alta'],
                          ['medium', 'Medio'],
                          ['saver', 'Ahorro datos'],
                        ] as ReadonlyArray<[StreamingQualityMode, string]>
                      ).map(([id, label]) => {
                        const activeQ = (prefs.qualityMode === 'auto' ? 'medium' : prefs.qualityMode) === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => streamingPrefsService.setQualityMode(id)}
                            className={`h-[34px] rounded-[8px] text-[12.5px] font-[500] cursor-pointer ${
                              activeQ ? '' : 'bg-white/[0.07] text-white/75 hover:bg-white/[0.12]'
                            }`}
                            style={
                              activeQ
                                ? {
                                    backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                                    color: 'var(--liner-btn-primary-text, #10140d)',
                                  }
                                : undefined
                            }
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-[12px] bg-white/[0.04] divide-y divide-white/[0.06]">
                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13.5px] font-[500] text-white">
                          Auto-scroll de letras sincronizadas
                        </div>
                        <div className="text-[12px] text-white/45">
                          Desplaza automáticamente la letra siguiendo el verso actual
                        </div>
                      </div>
                      <LinerToggle
                        checked={lyricsAutoScroll}
                        onChange={(next) => setLyricsAutoScroll(next)}
                        ariaLabel="Auto-scroll de letras"
                      />
                    </div>
                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13.5px] font-[500] text-white">
                          Recomendaciones de cola con tu historial
                        </div>
                        <div className="text-[12px] text-white/45">
                          Analiza las canciones que escuchas y tus favoritos para recomendar mejor la cola sin repetir recientes
                        </div>
                      </div>
                      <LinerToggle
                        checked={useHistoryForQueueRecommendations}
                        onChange={setUseHistoryForQueueRecommendations}
                        ariaLabel="Recomendaciones de cola con tu historial"
                      />
                    </div>
                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13.5px] font-[500] text-white">
                          Transición Portada → Vídeo (3 s)
                        </div>
                        <div className="text-[12px] text-white/45">
                          Muestra la carátula y cambia suavemente al vídeo en 3 segundos manteniendo la proporción
                        </div>
                      </div>
                      <LinerToggle
                        checked={linerAccent.autoVideoTransition3s}
                        onChange={(next) => linerAccentService.update({ autoVideoTransition3s: next })}
                        ariaLabel="Transición automática a vídeo en 3 segundos"
                      />
                    </div>
                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13.5px] font-[500] text-white">Bloqueador de anuncios</div>
                        <div className="text-[12px] text-white/45">
                          Filtra anuncios en YouTube y Spotify Free
                        </div>
                      </div>
                      <LinerToggle
                        checked={adGuard.enabled}
                        onChange={(next) => adGuardService.setEnabled(next)}
                        ariaLabel="Bloqueador de anuncios"
                      />
                    </div>
                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13.5px] font-[500] text-white">SponsorBlock en YouTube</div>
                        <div className="text-[12px] text-white/45">
                          Salta intros y segmentos sin música
                        </div>
                      </div>
                      <LinerToggle
                        checked={sponsorOn}
                        onChange={(next) => sponsorBlockService.setEnabled(next)}
                        ariaLabel="SponsorBlock"
                      />
                    </div>
                  </div>
                </>
              )}

              {tab === 'shortcuts' && (
                <div className="rounded-[12px] bg-white/[0.04] divide-y divide-white/[0.06]">
                  {KEYBOARD_SHORTCUTS.map((sc) => (
                    <div key={sc.desc} className="px-4 py-3 flex items-center justify-between gap-4">
                      <span className="text-[13px] text-white/80">{sc.desc}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        {sc.keys.map((k) => (
                          <kbd
                            key={k}
                            className="px-2 py-0.5 rounded-[6px] bg-[#0a0a0a] border border-white/[0.10] text-[11.5px] font-mono text-white/85"
                          >
                            {k}
                          </kbd>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'youtube' && (
                <div className="space-y-4">
                  <div className="rounded-[12px] bg-white/[0.04] p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[14px] font-[500] text-white flex items-center gap-1.5">
                        <span>Sesión de YouTube Music</span>
                        {ytStatus.connected && <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80]" />}
                      </div>
                      <div className="text-[12px] text-white/50 mt-0.5 truncate">
                        {ytStatus.connected
                          ? `${ytStatus.user?.name || 'Cuenta vinculada'} · Modo ${ytStatus.authMode || 'activo'}`
                          : 'Conecta tu cuenta para sincronizar tus playlists y Me gusta (LM).'}
                      </div>
                    </div>
                    {ytStatus.connected ? (
                      <button
                        type="button"
                        onClick={() => void youtubeAuthService.logout()}
                        className="h-[34px] px-3.5 rounded-[8px] bg-white/[0.08] hover:bg-white/[0.14] text-[12.5px] font-[500] text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Salir</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          openAccountConnectModal();
                        }}
                        className="h-[34px] px-3.5 rounded-[8px] text-[12.5px] font-[600] cursor-pointer shrink-0"
                        style={{
                          backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                          color: 'var(--liner-btn-primary-text, #10140d)',
                        }}
                      >
                        Conectar YouTube
                      </button>
                    )}
                  </div>

                  <div className="rounded-[12px] bg-white/[0.04] divide-y divide-white/[0.06]">
                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13.5px] font-[500] text-white">Transición automática a vídeo (3 s)</div>
                        <div className="text-[12px] text-white/45">
                          Cambia suavemente de portada a vídeo tras 3 s sin alterar la proporción del marco
                        </div>
                      </div>
                      <LinerToggle
                        checked={linerAccent.autoVideoTransition3s}
                        onChange={(next) => linerAccentService.update({ autoVideoTransition3s: next })}
                        ariaLabel="Transición automática a vídeo"
                      />
                    </div>
                    <div className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13.5px] font-[500] text-white">SponsorBlock automático</div>
                        <div className="text-[12px] text-white/45">
                          Omite intros largas, pausas y patrocinios en vídeos musicales
                        </div>
                      </div>
                      <LinerToggle
                        checked={sponsorOn}
                        onChange={(next) => sponsorBlockService.setEnabled(next)}
                        ariaLabel="SponsorBlock en YouTube"
                      />
                    </div>
                  </div>
                </div>
              )}

              {tab === 'storage' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-[12px] bg-white/[0.04] p-3.5">
                      <div className="text-[11px] uppercase tracking-wider text-white/45">Favoritos</div>
                      <div className="text-[20px] font-[700] text-white mt-1">
                        {usePlayerStore.getState().favorites.length}
                      </div>
                    </div>
                    <div className="rounded-[12px] bg-white/[0.04] p-3.5">
                      <div className="text-[11px] uppercase tracking-wider text-white/45">Playlists</div>
                      <div className="text-[20px] font-[700] text-white mt-1">
                        {usePlayerStore.getState().playlists.length}
                      </div>
                    </div>
                    <div className="rounded-[12px] bg-white/[0.04] p-3.5">
                      <div className="text-[11px] uppercase tracking-wider text-white/45">Recientes</div>
                      <div className="text-[20px] font-[700] text-white mt-1">
                        {playbackHistoryService.getAll().length}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-[12px] bg-white/[0.04] p-4 space-y-3">
                    <div>
                      <div className="text-[14px] font-[500] text-white">Perfil de rendimiento GPU y RAM</div>
                      <div className="text-[12px] text-white/45 mt-0.5">
                        Ajusta resolución de renderizado, blur y consumo de memoria en tiempo real.
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          ['performance', 'Optimizado'],
                          ['balanced', 'Equilibrado'],
                          ['quality', 'Calidad'],
                        ] as const
                      ).map(([id, label]) => {
                        const active = glass.profile === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              glassAppearanceService.setProfile(id);
                              const ps = usePlayerStore.getState();
                              ps.setAutoQuality(false);
                              ps.setPerformanceTier(profileToPerformanceTier(id));
                              setCacheNotice(`Rendimiento cambiado a ${label}.`);
                            }}
                            className={`h-[34px] rounded-[8px] text-[12.5px] font-[500] cursor-pointer ${
                              active ? '' : 'bg-white/[0.07] text-white/75 hover:bg-white/[0.12]'
                            }`}
                            style={
                              active
                                ? {
                                    backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                                    color: 'var(--liner-btn-primary-text, #10140d)',
                                  }
                                : undefined
                            }
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-[12px] bg-white/[0.04] p-4 space-y-3">
                    <div>
                      <div className="text-[14px] font-[500] text-white">Optimización de memoria y caché</div>
                      <div className="text-[12px] text-white/45 mt-0.5">
                        Limpia caché temporal, portadas, letras y RAM sin borrar playlists, favoritos, historial ni sesiones.
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          clearLinerRadioCache();
                          void clearAppCache({ includeOfflineAudio: false }).then((res) => {
                            void youtubeAuthService.getStatus(true);
                            if (res.freedBytes > 0) {
                              setCacheNotice(`Caché limpiada (${formatBytes(res.freedBytes)} liberados)`);
                              return;
                            }
                            const parts: string[] = [];
                            if (res.clearedEntries > 0) parts.push(`${res.clearedEntries} entradas`);
                            if (res.clearedSwCaches > 0) parts.push(`${res.clearedSwCaches} cachés web`);
                            if (res.freedHeapMB > 0) parts.push(`-${res.freedHeapMB} MB RAM`);
                            setCacheNotice(
                              parts.length > 0
                                ? `Caché limpiada (${parts.join(' · ')}). Playlists, historial y sesiones intactos.`
                                : 'Caché limpiada y memoria optimizada (playlists, historial y sesiones intactos).'
                            );
                          });
                        }}
                        className="h-[34px] px-3.5 rounded-[8px] bg-white/[0.08] hover:bg-white/[0.14] text-[12.5px] font-[500] text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Limpiar caché y optimizar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          openStatsForNerdsModal();
                        }}
                        className="h-[34px] px-3.5 rounded-[8px] bg-white/[0.06] hover:bg-white/[0.12] text-[12.5px] font-[500] text-white/80 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        <span>Ver Stats para Nerds</span>
                      </button>
                    </div>
                    {cacheNotice && (
                      <div
                        className="text-[12px] font-medium"
                        style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
                      >
                        {cacheNotice}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'about' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
                    <div className="flex items-center gap-3">
                      <img
                        src="/favicon.svg"
                        alt=""
                        className="w-9 h-9 rounded-[9px]"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                      <div>
                        <div className="text-[16px] font-[600] text-white tracking-[-0.02em]">
                          Auralis Studio
                        </div>
                        <div className="text-[12px] text-white/45">
                          Reproductor de audio y visualizador en tiempo real
                        </div>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-[7px] bg-white/[0.06] text-[12px] font-mono tabular-nums text-white/80">
                      v{getAppVersion()}
                    </span>
                  </div>

                  <dl className="divide-y divide-white/[0.06] text-[13px]">
                    <div className="py-2.5 flex items-center justify-between gap-4">
                      <dt className="text-white/50">Entorno</dt>
                      <dd className="font-mono text-white/90">
                        {isDesktopApp() ? 'Electron Desktop' : 'Web / PWA'}
                      </dd>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-4">
                      <dt className="text-white/50">Motores</dt>
                      <dd className="text-white/85">Spotify SDK · YouTube · Web Audio</dd>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-4">
                      <dt className="text-white/50">Actualizaciones</dt>
                      <dd className="text-white/75">
                        {updater.status === 'checking'
                          ? 'Comprobando?'
                          : updater.status === 'up_to_date'
                            ? 'Al d?a'
                            : updater.status === 'available'
                              ? `Disponible v${updater.latestVersion || ''}`
                              : updater.status === 'downloading'
                                ? `Descargando ${Math.round(updater.progressPercent)}%`
                                : updater.status === 'ready_to_install'
                                  ? `Lista para instalar v${updater.latestVersion || ''}`
                                  : updater.status === 'failed'
                                    ? 'Error al comprobar'
                                    : 'Listo'}
                      </dd>
                    </div>
                  </dl>

                  <div className="pt-1 flex items-center gap-2.5 flex-wrap">
                    <button
                      type="button"
                      disabled={updater.status === 'checking' || updater.status === 'downloading'}
                      onClick={() => {
                        void appUpdaterService.checkForUpdates().then((res) => {
                          if (res.status === 'available' || res.status === 'ready_to_install') {
                            appUpdaterService.openSheet(false);
                          }
                        });
                      }}
                      className="h-[34px] px-3.5 rounded-[8px] bg-white text-[#0b0c0e] hover:bg-white/90 text-[12.5px] font-[600] cursor-pointer transition-colors disabled:opacity-50"
                    >
                      {updater.status === 'checking' ? 'Buscando?' : 'Buscar actualizaciones'}
                    </button>

                    {(updater.status === 'available' || updater.status === 'ready_to_install') && (
                      <button
                        type="button"
                        onClick={() => appUpdaterService.openSheet(false)}
                        className="h-[34px] px-3.5 rounded-[8px] border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-[12.5px] font-[600] text-white cursor-pointer transition-colors"
                      >
                        Ver novedades
                      </button>
                    )}
                  </div>

                  {updater.status === 'available' && (
                    <div className="rounded-[12px] border border-white/12 bg-white/[0.05] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-[600] text-white">
                          Nueva versi?n v{updater.latestVersion} disponible
                        </div>
                        <div className="text-[12px] text-white/65 mt-0.5 line-clamp-2">
                          {parseReleaseNotes(updater.releaseNotes, updater.latestVersion || '').summary}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void appUpdaterService.downloadUpdate()}
                        className="h-[34px] px-3.5 rounded-[8px] bg-white text-[#0b0c0e] hover:bg-white/90 text-[12.5px] font-[600] cursor-pointer shrink-0 transition-colors"
                      >
                        Actualizar ahora
                      </button>
                    </div>
                  )}

                  {updater.status === 'downloading' && (
                    <div className="rounded-[12px] bg-white/[0.04] p-4 space-y-2">
                      <div className="flex items-center justify-between text-[12px] text-white/80">
                        <span>Descargando actualizaci?n?</span>
                        <span className="tabular-nums">{Math.round(updater.progressPercent)}%</span>
                      </div>
                      <div className="w-full h-[4px] rounded-full bg-white/15 overflow-hidden">
                        <div
                          className="h-full bg-white transition-[width] duration-200"
                          style={{ width: `${Math.min(100, Math.max(0, updater.progressPercent))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {updater.status === 'ready_to_install' && (
                    <div className="rounded-[12px] border border-white/12 bg-white/[0.05] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-[13px] font-[600] text-white">
                        Actualizaci?n v{updater.latestVersion} lista para instalar.
                      </div>
                      <button
                        type="button"
                        onClick={() => void appUpdaterService.installAndRestart()}
                        className="h-[34px] px-3.5 rounded-[8px] bg-white text-[#0b0c0e] hover:bg-white/90 text-[12.5px] font-[600] cursor-pointer shrink-0 transition-colors"
                      >
                        Reiniciar e instalar
                      </button>
                    </div>
                  )}

                  {updater.status === 'failed' && (
                    <div className="rounded-[12px] bg-white/[0.04] p-3.5 flex items-center justify-between gap-3">
                      <span className="text-[12px] text-white/70">
                        {updater.errorMessage || 'No se pudo comprobar actualizaciones en este momento.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void appUpdaterService.openManualDownload()}
                        className="h-[30px] px-3 rounded-[8px] border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-[12px] font-[600] text-white cursor-pointer shrink-0"
                      >
                        Abrir descargas
                      </button>
                    </div>
                  )}

                  {uninstallInfo?.isPackaged && uninstallInfo.canUninstall && (
                    <div className="rounded-[12px] bg-white/[0.04] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-[500] text-white">Desinstalar aplicación</div>
                        <div className="text-[12px] text-white/50 mt-0.5">
                          {uninstallStatus ||
                            uninstallInfo.hint ||
                            'Elimina Aura3D Studio de este equipo mediante el desinstalador oficial.'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={uninstalling}
                        onClick={() => void handleUninstallApp()}
                        className="h-[34px] px-3.5 rounded-[8px] border border-rose-500/35 bg-rose-500/12 hover:bg-rose-500/22 text-[12.5px] font-[600] text-rose-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{uninstalling ? 'Abriendo…' : 'Desinstalar Aura3D Studio'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default LinerSettingsModal;
