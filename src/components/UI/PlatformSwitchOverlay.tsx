import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { usePlayerStore, type MusicPlatform } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { IOS_SPRING } from '../../motion/iosSprings';

const PLATFORM_SWITCH_EVENT = 'aura:platform-switch-transition';

export function triggerPlatformSwitch(target: MusicPlatform): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<MusicPlatform>(PLATFORM_SWITCH_EVENT, { detail: target }));
}

const SpotifyGlyph: React.FC<{ className?: string }> = ({ className = 'w-9 h-9' }) => (
  <svg className={`${className} fill-current`} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.498 17.306c-.215.353-.675.466-1.028.25-2.816-1.721-6.36-2.11-10.536-1.157-.403.093-.807-.156-.9-.558-.093-.402.156-.806.558-.9 4.576-1.045 8.492-.6 11.656 1.336.353.216.465.676.25 1.029zm1.467-3.26c-.27.441-.85.578-1.29.308-3.224-1.982-8.139-2.555-11.952-1.398-.496.15-1.026-.134-1.176-.63-.15-.496.134-1.026.63-1.176 4.359-1.323 9.774-.688 13.48 1.589.442.27.579.85.308 1.288zm.135-3.398c-3.864-2.295-10.24-2.508-13.93-1.387-.594.18-1.222-.16-1.402-.754-.18-.594.16-1.222.754-1.402 4.24-1.287 11.28-1.037 15.718 1.597.534.316.708 1.009.392 1.543-.316.534-1.01.708-1.543.392z" />
  </svg>
);

const YouTubeGlyph: React.FC<{ className?: string }> = ({ className = 'w-9 h-9' }) => (
  <svg className={`${className} fill-current`} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

/**
 * PlatformSwitchOverlay — Transición cinematográfica Liquid Glass al cambiar entre
 * el entorno de YouTube y el entorno de Spotify. Aísla y recarga buscador, catálogo y cola.
 */
export const PlatformSwitchOverlay: React.FC = () => {
  const [target, setTarget] = useState<MusicPlatform | null>(null);

  useEffect(() => {
    let switchTimer: number | null = null;
    let closeTimer: number | null = null;

    const onTrigger = (e: Event) => {
      const nextPlatform = (e as CustomEvent<MusicPlatform>).detail;
      if (nextPlatform !== 'youtube' && nextPlatform !== 'spotify') return;

      if (switchTimer) window.clearTimeout(switchTimer);
      if (closeTimer) window.clearTimeout(closeTimer);

      setTarget(nextPlatform);

      // A mitad del velo óptico: cerrar paneles abiertos y cambiar el entorno de plataforma
      switchTimer = window.setTimeout(() => {
        const ps = usePlayerStore.getState();
        ps.setSidebarOpen(false);
        ps.setMiniPlayerOpen(false);
        ps.setVisualizerSettingsOpen(false);
        const aes = useAestheticStore.getState();
        aes.setSpotifyHubOpen(false);
        aes.setCollectionOpen(false);
        ps.switchMusicPlatform(nextPlatform);
      }, 260);

      closeTimer = window.setTimeout(() => {
        setTarget(null);
      }, 860);
    };

    window.addEventListener(PLATFORM_SWITCH_EVENT, onTrigger);
    return () => {
      window.removeEventListener(PLATFORM_SWITCH_EVENT, onTrigger);
      if (switchTimer) window.clearTimeout(switchTimer);
      if (closeTimer) window.clearTimeout(closeTimer);
    };
  }, []);

  const isSpotify = target === 'spotify';
  const accent = isSpotify ? '#1DB954' : '#ff3b5c';

  return (
    <AnimatePresence>
      {target && (
        <motion.div
          key={`platform-curtain-${target}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[120] flex items-center justify-center pointer-events-auto select-none ios-glass-sheet"
          style={{
            background: `radial-gradient(circle at 50% 48%, ${accent}22 0%, rgba(5, 8, 16, 0.90) 58%, rgba(3, 5, 11, 0.96) 100%)`,
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 1.04, y: -8 }}
            transition={IOS_SPRING.island}
            className="flex flex-col items-center text-center gap-4 px-8 py-7 rounded-[30px] ios-glass-chrome border border-white/[0.16] max-w-[340px] w-[88vw]"
          >
            <motion.div
              initial={{ scale: 0.78, rotate: -8 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={IOS_SPRING.snappy}
              className="w-20 h-20 rounded-[26px] liquify-card flex items-center justify-center border border-white/[0.16]"
              style={{
                color: accent,
                boxShadow: `0 18px 44px -10px ${accent}55, inset 0 1px 0 rgba(255,255,255,0.28)`,
              }}
            >
              {isSpotify ? <SpotifyGlyph /> : <YouTubeGlyph />}
            </motion.div>

            <div className="space-y-1">
              <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/50">
                Auralis Studio
              </div>
              <h2 className="font-aesthetic text-[20px] font-bold text-white tracking-[-0.02em]">
                {isSpotify ? 'Entorno Spotify' : 'Entorno YouTube'}
              </h2>
              <p className="font-editorial-serif italic text-[13.5px] text-white/65">
                {isSpotify
                  ? 'Cargando tu biblioteca, buscador y cola de Spotify…'
                  : 'Cargando catálogo, Mix infinito y buscador de YouTube…'}
              </p>
            </div>

            {/* Barra de progreso hairline Liquid Glass */}
            <div className="w-40 h-1 rounded-full bg-white/[0.10] overflow-hidden mt-1">
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '0%' }}
                transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                className="w-full h-full rounded-full"
                style={{ backgroundColor: accent }}
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default PlatformSwitchOverlay;
