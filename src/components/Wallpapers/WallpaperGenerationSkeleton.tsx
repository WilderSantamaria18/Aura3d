import React from 'react';
import { Sparkles } from 'lucide-react';
import type { WallpaperAspectRatio, WallpaperQuality, WallpaperStyle } from '../../types/wallpaper';

export interface WallpaperGenerationSkeletonProps {
  aspectRatio: WallpaperAspectRatio;
  progress: number;
  quality: WallpaperQuality;
  style: WallpaperStyle;
}

export const WallpaperGenerationSkeleton: React.FC<WallpaperGenerationSkeletonProps> = ({
  aspectRatio,
  progress,
  quality,
  style,
}) => {
  const aspectClass =
    aspectRatio === '21:9'
      ? 'aspect-[21/9] w-full'
      : aspectRatio === '9:16'
      ? 'aspect-[9/16] max-h-[360px] w-auto mx-auto'
      : aspectRatio === '1:1'
      ? 'aspect-square max-h-[320px] w-auto mx-auto'
      : aspectRatio === '4:3'
      ? 'aspect-[4/3] max-h-[320px] w-auto mx-auto'
      : 'aspect-video w-full';

  // Dynamic progress narrative
  const statusMessage =
    progress < 25
      ? 'Inicializando tensores y espacio latente...'
      : progress < 55
      ? 'Sintetizando composición y geometría visual...'
      : progress < 80
      ? 'Afinando iluminación volumétrica y textura 4K...'
      : 'Armonizando paleta cromática y remasterizando...';

  return (
    <div className="glass-card !p-4 flex flex-col gap-3.5 select-none animate-in fade-in duration-300">
      {/* Header Status */}
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-mono text-white/90 font-semibold flex items-center gap-2">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]" />
          </span>
          Generando Obra con IA
        </span>
        <div className="flex items-center gap-1.5">
          <span className="liquify-badge px-2 py-0.5 rounded-full text-[9px] font-mono font-semibold text-white/85">
            {aspectRatio}
          </span>
          <span className="text-[10px] font-mono text-white/50 uppercase">
            {quality.toUpperCase()} • {style}
          </span>
        </div>
      </div>

      {/* Iridescent Skeleton Canvas Window */}
      <div className={`relative rounded-xl overflow-hidden skeleton-glass border border-white/15 shadow-[0_12px_36px_rgba(0,0,0,0.6)] ${aspectClass} flex flex-col items-center justify-center`}>
        {/* Ambient Neural Core Glow */}
        <div className="absolute inset-0 bg-gradient-to-tr from-white/[0.06] via-white/[0.02] to-transparent pointer-events-none" />

        {/* Central Holographic Icon & Pulsing Halo */}
        <div className="relative flex flex-col items-center gap-3 z-10 p-4 text-center">
          <div className="relative">
            <div className="absolute -inset-3 rounded-full bg-white/15 blur-md animate-pulse" />
            <div className="w-12 h-12 rounded-2xl bg-black/70 border border-white/20 flex items-center justify-center text-white shadow-xl relative">
              <Sparkles className="w-6 h-6 animate-spin-slow text-white/90" />
            </div>
          </div>

          <div className="flex flex-col items-center gap-1">
            <span className="text-xs font-semibold text-white tracking-wide drop-shadow-sm">
              {statusMessage}
            </span>
            <span className="text-[10px] font-mono text-white/65 tabular-nums">
              {progress}% completado
            </span>
          </div>
        </div>

        {/* Corner Tech Decorators */}
        <div className="absolute top-2.5 left-3 text-[9px] font-mono text-white/30 tracking-widest uppercase">
          AI // SYNTH
        </div>
        <div className="absolute bottom-2.5 right-3 text-[9px] font-mono text-white/30 tracking-widest uppercase">
          {quality === '4k' ? '3840×2160' : quality === 'fhd' ? '1920×1080' : '1280×720'}
        </div>
      </div>

      {/* Volumetric Progress Bar */}
      <div className="flex flex-col gap-1.5">
        <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden p-0.5">
          <div
            className="h-full rounded-full bg-white transition-all duration-300 shadow-[0_0_10px_rgba(255,255,255,0.45)]"
            style={{ width: `${Math.max(5, progress)}%` }}
          />
        </div>
      </div>
    </div>
  );
};

export default WallpaperGenerationSkeleton;
