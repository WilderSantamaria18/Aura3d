import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { usePlayerStore, type MusicPlatform } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { IOS_EASE } from '../../motion/iosSprings';

const PLATFORM_SWITCH_EVENT = 'aura:platform-switch-transition';
const PLATFORM_AUTH_EVENT = 'aura:platform-auth-transition';

export interface PlatformTransitionPayload {
  platform: MusicPlatform;
  subtitle?: string;
  shouldSwitch?: boolean;
}

export function triggerPlatformSwitch(target: MusicPlatform): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<MusicPlatform>(PLATFORM_SWITCH_EVENT, { detail: target }));
}

export function triggerPlatformAuthTransition(
  platform: MusicPlatform,
  action: 'login' | 'logout'
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<PlatformTransitionPayload>(PLATFORM_AUTH_EVENT, {
      detail: {
        platform,
        subtitle:
          action === 'login'
            ? `Sesión iniciada · Actualizando catálogo`
            : `Sesión cerrada · Actualizando entorno`,
        shouldSwitch: false,
      },
    })
  );
}

const SpotifyGlyph: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={`${className} fill-current`} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.498 17.306c-.215.353-.675.466-1.028.25-2.816-1.721-6.36-2.11-10.536-1.157-.403.093-.807-.156-.9-.558-.093-.402.156-.806.558-.9 4.576-1.045 8.492-.6 11.656 1.336.353.216.465.676.25 1.029zm1.467-3.26c-.27.441-.85.578-1.29.308-3.224-1.982-8.139-2.555-11.952-1.398-.496.15-1.026-.134-1.176-.63-.15-.496.134-1.026.63-1.176 4.359-1.323 9.774-.688 13.48 1.589.442.27.579.85.308 1.288zm.135-3.398c-3.864-2.295-10.24-2.508-13.93-1.387-.594.18-1.222-.16-1.402-.754-.18-.594.16-1.222.754-1.402 4.24-1.287 11.28-1.037 15.718 1.597.534.316.708 1.009.392 1.543-.316.534-1.01.708-1.543.392z" />
  </svg>
);

const YouTubeGlyph: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={`${className} fill-current`} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

/**
 * PlatformSwitchOverlay — Transición minimalista Liquid Glass al cambiar entre YouTube y Spotify.
 *
 * En lugar de una cortina opaca bloqueante, aplica un halo ambiental sutil no bloqueante
 * y una cápsula superior flotante `.ios-glass-chrome` con crossfade suave (`cubic-bezier`),
 * manteniendo estable el layout y permitiendo que el sidebar transicione en sitio sin saltos.
 */
export const PlatformSwitchOverlay: React.FC = () => {
  const [transition, setTransition] = useState<PlatformTransitionPayload | null>(null);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    let switchTimer: number | null = null;
    let closeTimer: number | null = null;

    const showOverlay = (payload: PlatformTransitionPayload) => {
      if (switchTimer) window.clearTimeout(switchTimer);
      if (closeTimer) window.clearTimeout(closeTimer);

      setTransition(payload);

      if (payload.shouldSwitch !== false) {
        switchTimer = window.setTimeout(() => {
          const ps = usePlayerStore.getState();
          ps.setMiniPlayerOpen(false);
          const aes = useAestheticStore.getState();
          aes.setSpotifyHubOpen(false);
          ps.switchMusicPlatform(payload.platform);
        }, 120);
      }

      closeTimer = window.setTimeout(() => {
        setTransition(null);
      }, 950);
    };

    const onTrigger = (e: Event) => {
      const nextPlatform = (e as CustomEvent<MusicPlatform>).detail;
      if (nextPlatform !== 'youtube' && nextPlatform !== 'spotify') return;
      showOverlay({
        platform: nextPlatform,
        subtitle:
          nextPlatform === 'spotify'
            ? 'Cambiando al catálogo de Spotify'
            : 'Cambiando al catálogo de YouTube Music',
        shouldSwitch: true,
      });
    };

    const onAuthTransition = (e: Event) => {
      const detail = (e as CustomEvent<PlatformTransitionPayload>).detail;
      if (!detail || (detail.platform !== 'youtube' && detail.platform !== 'spotify')) return;
      showOverlay(detail);
    };

    const onOAuthCompleted = (e: Event) => {
      const detail = (e as CustomEvent<{ provider?: string }>).detail;
      const platform: MusicPlatform = detail?.provider === 'spotify' ? 'spotify' : 'youtube';
      showOverlay({
        platform,
        subtitle: `Cuenta conectada · Actualizando catálogo`,
        shouldSwitch: false,
      });
    };

    window.addEventListener(PLATFORM_SWITCH_EVENT, onTrigger);
    window.addEventListener(PLATFORM_AUTH_EVENT, onAuthTransition);
    window.addEventListener('aura:oauth-completed', onOAuthCompleted);
    return () => {
      window.removeEventListener(PLATFORM_SWITCH_EVENT, onTrigger);
      window.removeEventListener(PLATFORM_AUTH_EVENT, onAuthTransition);
      window.removeEventListener('aura:oauth-completed', onOAuthCompleted);
      if (switchTimer) window.clearTimeout(switchTimer);
      if (closeTimer) window.clearTimeout(closeTimer);
    };
  }, []);

  const target = transition?.platform ?? null;
  const isSpotify = target === 'spotify';
  const accent = isSpotify ? '#1DB954' : '#ff3b5c';

  return (
    <AnimatePresence>
      {target && (
        <React.Fragment key={`platform-switch-${target}-${transition?.subtitle || ''}`}>
          {/* Velo ambiental óptico sutil y no bloqueante */}
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.52 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28, ease: IOS_EASE.out }}
            className="fixed inset-0 z-[115] pointer-events-none select-none backdrop-blur-[2px]"
            style={{
              background: `radial-gradient(ellipse 70% 50% at 50% 0%, ${accent}38 0%, rgba(0,0,0,0.28) 72%)`,
            }}
          />

          {/* Cápsula flotante con indicador de plataforma y estado */}
          <motion.div
            role="status"
            aria-live="polite"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -14, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.24, ease: IOS_EASE.out }}
            className="fixed top-[72px] left-1/2 -translate-x-1/2 z-[120] pointer-events-none select-none ios-glass-chrome rounded-full pl-2.5 pr-4 py-2 border flex items-center gap-2.5 shadow-[0_18px_48px_-10px_rgba(0,0,0,0.85)]"
            style={{ borderColor: `${accent}55` }}
          >
            <span
              className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
              style={{ color: accent, backgroundColor: `${accent}22` }}
            >
              {isSpotify ? <SpotifyGlyph /> : <YouTubeGlyph />}
            </span>
            <div className="flex items-center gap-2 whitespace-nowrap">
              <span className="font-aesthetic text-[13px] font-semibold text-white tracking-[-0.01em]">
                {isSpotify ? 'Spotify' : 'YouTube Music'}
              </span>
              <span className="text-white/25">·</span>
              <span className="text-[12px] text-white/75">
                {transition?.subtitle || 'Entorno activo'}
              </span>
            </div>
          </motion.div>
        </React.Fragment>
      )}
    </AnimatePresence>
  );
};

export default PlatformSwitchOverlay;
