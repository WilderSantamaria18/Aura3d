import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Disc3, PlayCircle, Sparkles, UserRound, Loader2 } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { youtubeAuthService } from '../../services/youtubeAuthService';
import { IOS_SPRING } from '../../motion/iosSprings';

const ONBOARDING_STORAGE_KEY = 'aura3d_account_onboarding_v1';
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

  const handleConnectYouTube = async () => {
    if (busyProvider) return;
    setBusyProvider('youtube');
    setErrorMsg(null);
    try {
      const res = await youtubeAuthService.connect();
      if (!res.ok) {
        setErrorMsg(res.error || 'No se pudo iniciar sesión con Google / YouTube.');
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

  const handleConnectSpotify = async () => {
    if (busyProvider) return;
    setBusyProvider('spotify');
    setErrorMsg(null);
    try {
      markAccountOnboardingDone();
      await connectSpotify();
      setBusyProvider(null);
      setIsOpen(false);
    } catch {
      setErrorMsg('No se pudo conectar con Spotify.');
      setBusyProvider(null);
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
                    Tus playlists, artistas y Me gusta gratis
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
                    Sincroniza tu biblioteca y reproduce directo en Auralis
                  </div>
                </div>
              </button>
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
