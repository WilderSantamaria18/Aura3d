import React from 'react';
import { Loader2 } from 'lucide-react';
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
        ? 'aspect-[9/16] max-h-[340px] w-auto mx-auto'
        : aspectRatio === '1:1'
          ? 'aspect-square max-h-[300px] w-auto mx-auto'
          : aspectRatio === '4:3'
            ? 'aspect-[4/3] max-h-[300px] w-auto mx-auto'
            : 'aspect-video w-full';

  const statusMessage =
    progress < 30
      ? 'Preparando composición…'
      : progress < 65
        ? 'Sintetizando textura e iluminación…'
        : 'Ajustando resolución final…';

  const resLabel = quality === '4k' ? '3840×2160' : quality === 'fhd' ? '1920×1080' : '1280×720';

  return (
    <div className="liquify-card rounded-2xl p-3.5 flex flex-col gap-3 select-none">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-white/90">{statusMessage}</span>
        <span className="font-mono text-[10.5px] text-white/55 tabular-nums">
          {aspectRatio} · {resLabel} · {style}
        </span>
      </div>

      <div
        className={`relative rounded-xl overflow-hidden bg-white/[0.03] border border-white/[0.08] ${aspectClass} flex flex-col items-center justify-center gap-2`}
      >
        <Loader2 className="w-5 h-5 text-white/75 animate-spin" />
        <span className="font-mono text-[11px] text-white/65 tabular-nums">{progress}%</span>
      </div>

      <div className="w-full h-1 rounded-full bg-white/[0.08] overflow-hidden">
        <div
          className="h-full rounded-full bg-white/90 transition-[width] duration-300"
          style={{ width: `${Math.max(4, progress)}%` }}
        />
      </div>
    </div>
  );
};

export default WallpaperGenerationSkeleton;
