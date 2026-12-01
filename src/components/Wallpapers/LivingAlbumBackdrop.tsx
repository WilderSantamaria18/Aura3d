import React from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useWallpaperStore } from '../../stores/wallpaperStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { CoverFlowKawarpBackdrop } from '../Player/CoverFlowKawarpBackdrop';

/**
 * LivingAlbumBackdrop — Fondo Kawarp Líquido Global para TODOS los Visualizadores
 *
 * Funde la portada del álbum actual en dos capas contrarrotantes difuminadas y saturadas
 * detrás de Rainbow Void, Synthwave 3D y Terreno 3D. Cede automáticamente si el usuario
 * elige un fondo personalizado de 4K en Wallpaper Studio, y aplica Pause-on-Idle real.
 */
export const LivingAlbumBackdrop: React.FC = () => {
  const livingAlbumBackdrop = useAestheticStore((s) => s.livingAlbumBackdrop);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const hasStarted = usePlayerStore((s) => s.hasStarted);
  const currentWallpaper = useWallpaperStore((s) => s.currentWallpaper);
  const palette = useChameleonPalette();

  // Si el usuario tiene un fondo 4K personalizado activo, respetamos ese wallpaper
  if (!livingAlbumBackdrop || !hasStarted || currentWallpaper) return null;

  const coverUrl = currentTrack?.coverUrl;
  const coverKey = currentTrack?.id || `${palette.primary}-${palette.secondary}`;

  return (
    <div className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden">
      <CoverFlowKawarpBackdrop
        coverUrl={coverUrl}
        coverKey={coverKey}
        primaryColor={palette.primary}
        secondaryColor={palette.secondary}
        isPlaying={isPlaying}
      />
    </div>
  );
};

export default LivingAlbumBackdrop;
