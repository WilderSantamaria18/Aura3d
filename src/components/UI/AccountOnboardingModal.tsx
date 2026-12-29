import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { UserRound, Loader2, KeyRound, Copy, Check, ExternalLink, Tv } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { youtubeAuthService, type YouTubeDeviceCodeSession } from '../../services/youtubeAuthService';
import { getDesktopApi, isDesktopApp, resolveBackendBaseUrl } from '../../services/desktopBridge';
import { IOS_SPRING } from '../../motion/iosSprings';
import { renderQrSvgDataUri } from '../../utils/qrCodeSvg';

const ONBOARDING_STORAGE_KEY = 'aura3d_account_onboarding_v1';
const SPOTIFY_CUSTOM_CLIENT_ID_KEY = 'aura3d_spotify_custom_client_id';
export const OPEN_ACCOUNT_CONNECT_EVENT = 'aura:open-account-connect';

export function hasCompletedAccountOnboarding(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(ONBOARDING_STORAGE_KEY) === 'done';
  } catch {
    return false;
  }
}

export function markAccountOnboardingDone(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, 'done');
  } catch {
    /* ignorar */
  }
}

export function openAccountConnectModal(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_ACCOUNT_CONNECT_EVENT));
  }
}

/**
 * AccountOnboardingModal — Bienvenida con fondo difuminado para elegir cómo escuchar música:
 * YouTube (Google), Spotify o continuar como invitado (solo YouTube).
 */
export const AccountOnboardingModal: React.FC = () => {
  const hasStarted = usePlayerStore((s) => s.hasStarted);
  const isSpotifyConnected = usePlayerStore((s) => s.isSpotifyConnected);
  const switchMusicPlatform = usePlayerStore((s) => s.switchMusicPlatform);
  const { connectSpotify } = useSpotifyPlayer();

  const [isOpen, setIsOpen] = useState(false);
  const [busyProvider, setBusyProvider] = useState<'youtube' | 'spotify' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCustomSpotifyId, setShowCustomSpotifyId] = useState(false);
  const [customSpotifyClientId, setCustomSpotifyClientId] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem(SPOTIFY_CUSTOM_CLIENT_ID_KEY) || '';
    } catch {
      return '';
    }
  });
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [ytDeviceSession, setYtDeviceSession] = useState<YouTubeDeviceCodeSession | null>(null);
  const [copiedYtCode, setCopiedYtCode] = useState(false);
  const ytQrDataUri = useMemo(() => {
    if (!ytDeviceSession) return '';
    return renderQrSvgDataUri(ytDeviceSession.verificationUrl || 'https://www.google.com/device', 2);
  }, [ytDeviceSession]);
  const isDesktop = isDesktopApp();
  const spotifyRedirectUri = (() => {
    if (isDesktop) return 'http://127.0.0.1:4000/api/spotify/callback';
    const base = resolveBackendBaseUrl().replace(/\/$/, '').replace(/^http:\/\/localhost(?=:|$)/i, 'http://127.0.0.1');
    return `${base}/api/spotify/callback`;
  })();

  // Mostrar automáticamente una vez al entrar al estudio si no ha elegido cuenta ni invitado
  useEffect(() => {
    if (!hasStarted) return;
    if (isSpotifyConnected || hasCompletedAccountOnboarding()) {
      setIsOpen(false);
      return;
    }
    let cancelled = false;
    void youtubeAuthService
      .getStatus()
      .then((st) => {
        if (cancelled) return;
        if (st.connected) {
          markAccountOnboardingDone();
          setIsOpen(false);
        } else {
          setIsOpen(true);
        }
      })
      .catch(() => {
        if (!cancelled && !hasCompletedAccountOnboarding()) {
          setIsOpen(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hasStarted, isSpotifyConnected]);

  // Permitir abrirlo bajo demanda desde Configuración (Cuentas)
  useEffect(() => {
    const onOpen = () => {
      setErrorMsg(null);
      setBusyProvider(null);
      setIsOpen(true);
    };
    const onOAuthDone = () => {
      markAccountOnboardingDone();
      setBusyProvider(null);
      setIsOpen(false);
    };
    window.addEventListener(OPEN_ACCOUNT_CONNECT_EVENT, onOpen);
    window.addEventListener('aura:oauth-completed', onOAuthDone);
    return () => {
      window.removeEventListener(OPEN_ACCOUNT_CONNECT_EVENT, onOpen);
      window.removeEventListener('aura:oauth-completed', onOAuthDone);
    };
  }, []);

  // Polling automático del código de dispositivo de YouTube (estilo Liner tvDeviceFlow.ts)
  useEffect(() => {
    if (!ytDeviceSession || !isOpen) return;
    let cancelled = false;
    let timer: number | null = null;
    let delayMs = Math.max(3000, ytDeviceSession.intervalMs || 5000);

    const tick = async () => {
      if (cancelled) return;
      const poll = await youtubeAuthService.pollDeviceSignIn(
        ytDeviceSession.sessionId,
        ytDeviceSession.deviceCode
      );
      if (cancelled) return;
      if (poll.status === 'granted') {
        markAccountOnboardingDone();
        switchMusicPlatform('youtube');
        void youtubeAuthService.getPlaylists(true);
        setYtDeviceSession(null);
        setBusyProvider(null);
        setIsOpen(false);
        return;
      }
      if (poll.status === 'expired' || poll.status === 'failed') {
        setYtDeviceSession(null);
        setBusyProvider(null);
        setErrorMsg(poll.error || 'El código expiró. Intenta nuevamente.');
        return;
      }
      if (poll.intervalMs) delayMs = Math.max(3000, poll.intervalMs);
      timer = window.setTimeout(() => void tick(), delayMs);
    };

    timer = window.setTimeout(() => void tick(), delayMs);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [ytDeviceSession, isOpen, switchMusicPlatform]);

  const handleConnectYouTube = async () => {
    if (busyProvider) return;
    setBusyProvider('youtube');
    setErrorMsg(null);
    try {
      // Flujo principal estilo Liner (tryliner/desktop): YouTube TV Device Code (google.com/device)
      // Funciona en Windows, Linux y Web sin requerir verificación OAuth de dominio.
      const deviceRes = await youtubeAuthService.startDeviceSignIn();
      if (deviceRes.ok) {
        setYtDeviceSession(deviceRes.session);
        setBusyProvider(null);
        return;
      }
      // Respaldo automático: ventana nativa Square (Desktop) u OAuth clásico (Web)
      const res = await youtubeAuthService.connect();
      if (!res.ok) {
        setErrorMsg(res.error || deviceRes.error || 'No se pudo iniciar sesión con Google / YouTube.');
        setBusyProvider(null);
        return;
      }
      markAccountOnboardingDone();
      switchMusicPlatform('youtube');
      setBusyProvider(null);
      setIsOpen(false);
    } catch {
      setErrorMsg('Error conectando con Google / YouTube.');
      setBusyProvider(null);
    }
  };

  const handleOpenYouTubeDevicePage = async () => {
    if (!ytDeviceSession) return;
    const desktop = getDesktopApi();
    if (desktop?.auth?.openExternal) {
      await desktop.auth.openExternal(ytDeviceSession.activationUrl);
    } else {
      window.open(ytDeviceSession.activationUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleCopyYouTubeCode = () => {
    if (!ytDeviceSession) return;
    try {
      void navigator.clipboard?.writeText(ytDeviceSession.userCode);
      setCopiedYtCode(true);
      window.setTimeout(() => setCopiedYtCode(false), 1800);
    } catch {
      /* ignorar */
    }
  };

  const handleConnectSpotify = async () => {
    if (busyProvider) return;
    setBusyProvider('spotify');
    setErrorMsg(null);
    try {
      const cleanedId = customSpotifyClientId.trim();
      try {
        if (cleanedId) localStorage.setItem(SPOTIFY_CUSTOM_CLIENT_ID_KEY, cleanedId);
        else localStorage.removeItem(SPOTIFY_CUSTOM_CLIENT_ID_KEY);
      } catch {
        /* ignorar */
      }
      markAccountOnboardingDone();
      await connectSpotify(cleanedId || undefined);
      setBusyProvider(null);
      setIsOpen(false);
    } catch {
      setErrorMsg('No se pudo conectar con Spotify.');
      setBusyProvider(null);
    }
  };

  const handleCopyRedirectUri = () => {
    try {
      void navigator.clipboard?.writeText(spotifyRedirectUri);
      setCopiedRedirect(true);
      window.setTimeout(() => setCopiedRedirect(false), 1800);
    } catch {
      /* ignorar */
    }
  };

  const handleContinueGuest = () => {
    markAccountOnboardingDone();
    switchMusicPlatform('youtube');
    setIsOpen(false);
  };

  return (
    <AnimatePresence>
      {isOpen && hasStarted && (
        <motion.div
          key="account-onboarding-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28 }}
          role="dialog"
          aria-modal="true"
          aria-label="Conectar cuenta en Auralis"
          className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/55 backdrop-blur-2xl pointer-events-auto select-none"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={IOS_SPRING.sheet}
            className="w-full max-w-[404px] rounded-[20px] bg-[#0e0f12] p-6 border border-white/[0.09] text-white space-y-5 shadow-[0_28px_72px_-16px_rgba(0,0,0,0.9)]"
          >
            {/* Cabecera minimalista */}
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <img
                  src="/favicon.svg"
                  alt=""
                  className="w-7 h-7 rounded-[7px]"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
                <span className="text-[12px] font-medium text-white/55 tracking-tight">
                  Auralis Studio
                </span>
              </div>
              <h2 className="text-[22px] font-semibold text-white tracking-[-0.025em] leading-tight">
                Bienvenido a Auralis
              </h2>
              <p className="text-[13px] text-white/55 leading-relaxed">
                Elige un servicio para sincronizar tus listas o entra directo con YouTube.
              </p>
            </div>

            {errorMsg && (
              <div className="rounded-[12px] bg-rose-500/10 border border-rose-400/25 px-3.5 py-2.5 text-[12px] text-rose-200">
                {errorMsg}
              </div>
            )}

            {/* Tarjeta de código QR y dispositivo TV YouTube (google.com/device) */}
            {ytDeviceSession && (
              <div className="rounded-[14px] bg-white/[0.04] border border-white/[0.10] p-4 space-y-3 text-center">
                <div className="flex items-center justify-center gap-1.5 text-[12px] font-medium text-white/85">
                  <Tv className="w-3.5 h-3.5 text-[#ff3b5c]" />
                  <span>Vincular YouTube como TV</span>
                </div>
                {ytQrDataUri && (
                  <div className="flex justify-center">
                    <div className="p-2 rounded-[12px] bg-white shadow-sm inline-block">
                      <img
                        src={ytQrDataUri}
                        alt="Código QR para https://www.google.com/device"
                        width={136}
                        height={136}
                        className="w-[136px] h-[136px] block"
                      />
                    </div>
                  </div>
                )}
                <p className="text-[11.5px] text-white/65 leading-snug">
                  Escanea el QR o abre{' '}
                  <span className="font-medium text-white">https://www.google.com/device</span>{' '}
                  e ingresa este código:
                </p>
                <div className="flex items-center justify-center gap-2">
                  <code className="text-[22px] font-mono font-bold tracking-[0.18em] text-white bg-black/55 border border-white/[0.12] rounded-[10px] px-4 py-2 select-all">
                    {ytDeviceSession.userCode}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyYouTubeCode}
                    className="h-10 px-3 rounded-[10px] bg-white/[0.08] hover:bg-white/[0.14] text-[11.5px] font-medium text-white/90 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    title="Copiar código"
                  >
                    {copiedYtCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedYtCode ? 'Copiado' : 'Copiar'}</span>
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpenYouTubeDevicePage()}
                    className="flex-1 h-9 rounded-[10px] bg-white text-[#0b0c0e] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-white/90 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Abrir google.com/device</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setYtDeviceSession(null)}
                    className="h-9 px-3 rounded-[10px] bg-white/[0.06] hover:bg-white/[0.10] text-[12px] text-white/70 hover:text-white cursor-pointer transition-colors"
                  >
                    Cancelar
                  </button>
                </div>
                <div className="flex items-center justify-center gap-1.5 text-[11px] text-white/50">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>
                    Esperando autorización en vivo (consulta cada{' '}
                    {Math.round((ytDeviceSession.intervalMs || 5000) / 1000)} s)…
                  </span>
                </div>
              </div>
            )}

            {/* Opciones de conexión con iconos oficiales */}
            <div className="space-y-2">
              <button
                type="button"
                disabled={busyProvider !== null}
                onClick={() => void handleConnectYouTube()}
                className="w-full px-3.5 py-3 rounded-[14px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] flex items-center gap-3 text-left transition-colors cursor-pointer disabled:opacity-50"
              >
                <div className="w-9 h-9 rounded-[10px] bg-[#ff0033]/12 flex items-center justify-center shrink-0">
                  {busyProvider === 'youtube' ? (
                    <Loader2 className="w-4 h-4 text-[#ff3b5c] animate-spin" />
                  ) : (
                    <svg viewBox="0 0 24 24" className="w-[19px] h-[19px]" aria-hidden="true">
                      <path
                        fill="#FF0033"
                        d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1c.4-1.9.5-3.8.5-5.8s-.1-3.9-.5-5.8Z"
                      />
                      <path fill="#FFFFFF" d="M9.75 15.5v-7L15.8 12l-6.05 3.5Z" />
                    </svg>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium text-white leading-tight">
                    Conectar como TV (Código / QR)
                  </div>
                  <div className="text-[11.5px] text-white/45 mt-0.5 truncate">
                    YouTube Music vía google.com/device
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={busyProvider !== null}
                onClick={() => void handleConnectSpotify()}
                className="w-full px-3.5 py-3 rounded-[14px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] flex items-center gap-3 text-left transition-colors cursor-pointer disabled:opacity-50"
              >
                <div className="w-9 h-9 rounded-[10px] bg-[#1DB954]/12 flex items-center justify-center shrink-0">
                  {busyProvider === 'spotify' ? (
                    <Loader2 className="w-4 h-4 text-[#1DB954] animate-spin" />
                  ) : (
                    <svg viewBox="0 0 24 24" className="w-[19px] h-[19px]" aria-hidden="true">
                      <path
                        fill="#1DB954"
                        d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.58 14.43a.62.62 0 0 1-.86.21c-2.36-1.44-5.33-1.77-8.83-.97a.62.62 0 1 1-.28-1.22c3.83-.87 7.11-.5 9.76 1.12.29.18.39.56.21.86Zm1.22-2.72a.78.78 0 0 1-1.07.26c-2.7-1.66-6.82-2.14-10.02-1.17a.78.78 0 1 1-.45-1.5c3.65-1.11 8.19-.57 11.28 1.33.37.23.49.71.26 1.08Zm.11-2.84C14.67 8.95 9.33 8.77 6.24 9.71a.94.94 0 1 1-.55-1.8c3.55-1.08 9.45-.87 13.18 1.34a.94.94 0 0 1-.96 1.62Z"
                      />
                    </svg>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium text-white leading-tight">
                    Spotify
                  </div>
                  <div className="text-[11.5px] text-white/45 mt-0.5 truncate">
                    {customSpotifyClientId.trim()
                      ? 'Usando Client ID propio (PKCE)'
                      : 'Biblioteca, cola y reproducción directa'}
                  </div>
                </div>
              </button>

              {/* Opción avanzada: Client ID propio (PKCE) */}
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={() => setShowCustomSpotifyId((v) => !v)}
                  className="w-full flex items-center justify-center gap-1.5 text-[11px] text-white/45 hover:text-white/75 py-1 transition-colors cursor-pointer bg-transparent border-0"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>
                    {showCustomSpotifyId
                      ? 'Ocultar Client ID propio'
                      : 'Usar Client ID propio de Spotify (PKCE)'}
                  </span>
                </button>
                {showCustomSpotifyId && (
                  <div className="mt-2 rounded-[12px] bg-white/[0.03] border border-white/[0.08] p-3 space-y-2 text-left">
                    <p className="text-[11px] text-white/60 leading-snug">
                      Agrega esta Redirect URI en tu Spotify Developer Dashboard y pega tu Client ID:
                    </p>
                    <div className="flex items-center gap-1.5">
                      <code className="flex-1 text-[10px] font-mono bg-black/40 border border-white/[0.08] rounded-[8px] px-2 py-1 text-white/75 truncate">
                        {spotifyRedirectUri}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopyRedirectUri}
                        className="h-7 px-2 rounded-[8px] bg-white/[0.07] hover:bg-white/[0.12] text-[10.5px] text-white/85 inline-flex items-center gap-1 cursor-pointer shrink-0"
                        title="Copiar Redirect URI"
                      >
                        {copiedRedirect ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedRedirect ? 'Copiado' : 'Copiar'}</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      value={customSpotifyClientId}
                      onChange={(e) => setCustomSpotifyClientId(e.target.value)}
                      placeholder="Spotify Client ID (32 caracteres)"
                      className="w-full h-8 px-2.5 rounded-[8px] bg-black/45 border border-white/[0.10] text-[11.5px] font-mono text-white placeholder:text-white/30 outline-none focus:border-white/30"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Invitado (Solo YouTube) */}
            <div className="pt-3 border-t border-white/[0.07]">
              <button
                type="button"
                disabled={busyProvider !== null}
                onClick={handleContinueGuest}
                className="w-full h-10 rounded-[12px] bg-white hover:bg-white/90 text-[#0b0c0e] text-[13px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
              >
                <UserRound className="w-4 h-4" />
                <span>Continuar como invitado</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default AccountOnboardingModal;
