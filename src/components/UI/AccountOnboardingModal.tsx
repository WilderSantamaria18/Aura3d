import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Disc3, PlayCircle, Sparkles, UserRound, Loader2, KeyRound, Copy, Check, ExternalLink } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { youtubeAuthService, type YouTubeDeviceCodeSession } from '../../services/youtubeAuthService';
import { getDesktopApi, isDesktopApp, resolveBackendBaseUrl } from '../../services/desktopBridge';
import { IOS_SPRING } from '../../motion/iosSprings';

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
      const poll = await youtubeAuthService.pollDeviceSignIn(ytDeviceSession.sessionId);
      if (cancelled) return;
      if (poll.status === 'granted') {
        markAccountOnboardingDone();
        switchMusicPlatform('youtube');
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
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={IOS_SPRING.sheet}
            className="w-full max-w-[440px] ios-glass-sheet rounded-[30px] p-6 border border-white/[0.16] text-white space-y-5 shadow-[0_32px_90px_-16px_rgba(0,0,0,0.88)]"
          >
            {/* Cabecera */}
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl liquify-card mx-auto flex items-center justify-center border border-white/[0.14]">
                <Sparkles className="w-5 h-5 text-white" />
              </div>
              <h2 className="font-aesthetic text-[20px] font-bold text-white tracking-[-0.02em]">
                Bienvenido a Auralis
              </h2>
              <p className="font-editorial-serif italic text-[14px] text-white/65 leading-relaxed">
                Conecta tu cuenta para sincronizar tus playlists o entra como invitado con YouTube.
              </p>
            </div>

            {errorMsg && (
              <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 px-3.5 py-2.5 text-xs text-rose-200 text-center">
                {errorMsg}
              </div>
            )}

            {/* Tarjeta de código de dispositivo YouTube (estilo Liner: google.com/device) */}
            {ytDeviceSession && (
              <div className="rounded-2xl bg-white/[0.05] border border-white/[0.14] p-4 space-y-3 text-center">
                <p className="text-[11.5px] text-white/75 leading-snug">
                  Abre <span className="font-semibold text-white">google.com/device</span> en tu navegador
                  e ingresa este código para conectar tu cuenta de YouTube:
                </p>
                <div className="flex items-center justify-center gap-2">
                  <code className="text-[20px] font-mono font-bold tracking-[0.16em] text-white bg-black/50 border border-white/[0.14] rounded-xl px-4 py-2 select-all">
                    {ytDeviceSession.userCode}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyYouTubeCode}
                    className="h-10 px-3 rounded-xl ios-glass-tile text-[11px] font-semibold text-white/85 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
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
                    className="flex-1 h-9 rounded-full ios-pill-active text-[12px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Abrir google.com/device</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setYtDeviceSession(null)}
                    className="h-9 px-3 rounded-full ios-glass-tile text-[11.5px] text-white/70 hover:text-white cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
                <div className="flex items-center justify-center gap-1.5 text-[10.5px] text-white/50">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Esperando autorización de Google…</span>
                </div>
              </div>
            )}

            {/* Opciones de conexión */}
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={busyProvider !== null}
                onClick={() => void handleConnectYouTube()}
                className="w-full p-3.5 rounded-[20px] ios-glass-tile ios-press border border-white/[0.12] hover:border-white/25 flex items-center gap-3.5 text-left transition-all cursor-pointer disabled:opacity-50"
              >
                <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-400/30 flex items-center justify-center shrink-0">
                  {busyProvider === 'youtube' ? (
                    <Loader2 className="w-5 h-5 text-rose-300 animate-spin" />
                  ) : (
                    <PlayCircle className="w-5 h-5 text-rose-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-semibold text-white leading-tight">
                    Conectar con YouTube (Google)
                  </div>
                  <div className="text-[11.5px] text-white/55 mt-0.5">
                    {isDesktop
                      ? 'Acceso directo a YouTube Music (sin verificación OAuth)'
                      : 'Tus playlists, artistas y Me gusta con Google'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={busyProvider !== null}
                onClick={() => void handleConnectSpotify()}
                className="w-full p-3.5 rounded-[20px] ios-glass-tile ios-press border border-white/[0.12] hover:border-white/25 flex items-center gap-3.5 text-left transition-all cursor-pointer disabled:opacity-50"
              >
                <div className="w-10 h-10 rounded-2xl bg-[#1DB954]/20 border border-[#1DB954]/35 flex items-center justify-center shrink-0">
                  {busyProvider === 'spotify' ? (
                    <Loader2 className="w-5 h-5 text-[#1DB954] animate-spin" />
                  ) : (
                    <Disc3 className="w-5 h-5 text-[#1DB954]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-semibold text-white leading-tight">
                    Conectar con Spotify
                  </div>
                  <div className="text-[11.5px] text-white/55 mt-0.5">
                    {customSpotifyClientId.trim()
                      ? 'Usando tu Spotify Client ID propio (PKCE)'
                      : 'Sincroniza tu biblioteca y reproduce directo en Auralis'}
                  </div>
                </div>
              </button>

              {/* Opción avanzada estilo Square (WebApiAccount.kt): Client ID propio con PKCE (sin secret) */}
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={() => setShowCustomSpotifyId((v) => !v)}
                  className="w-full flex items-center justify-center gap-1.5 text-[11px] text-white/55 hover:text-white/85 py-1 transition-colors cursor-pointer"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>
                    {showCustomSpotifyId
                      ? 'Ocultar Client ID propio de Spotify'
                      : '¿Spotify te bloquea? Usa tu propio Client ID (PKCE)'}
                  </span>
                </button>
                {showCustomSpotifyId && (
                  <div className="mt-2 rounded-2xl bg-white/[0.04] border border-white/[0.10] p-3 space-y-2 text-left">
                    <p className="text-[10.5px] text-white/65 leading-snug">
                      Sin contraseña ni Client Secret (PKCE): crea una app en Spotify Developer Dashboard,
                      agrega esta Redirect URI y pega tu Client ID aquí:
                    </p>
                    <div className="flex items-center gap-1.5">
                      <code className="flex-1 text-[10px] font-mono bg-black/40 border border-white/[0.10] rounded-lg px-2 py-1 text-white/80 truncate">
                        {spotifyRedirectUri}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopyRedirectUri}
                        className="h-7 px-2 rounded-lg ios-glass-tile text-[10px] text-white/85 hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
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
                      placeholder="Pega tu Spotify Client ID (32 caracteres)"
                      className="w-full h-8 px-2.5 rounded-lg bg-black/45 border border-white/[0.14] text-[11.5px] font-mono text-white placeholder:text-white/35 outline-none focus:border-white/35"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Invitado (Solo YouTube) */}
            <div className="pt-1 border-t border-white/[0.08]">
              <button
                type="button"
                disabled={busyProvider !== null}
                onClick={handleContinueGuest}
                className="w-full h-11 rounded-full ios-pill-active ios-press text-[13px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <UserRound className="w-4 h-4" />
                <span>Continuar como invitado (Solo YouTube)</span>
              </button>
              <p className="text-center text-[11px] text-white/45 mt-2">
                Puedes conectar Spotify o YouTube en cualquier momento desde Ajustes.
              </p>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default AccountOnboardingModal;
