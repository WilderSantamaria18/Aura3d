import React from 'react';
import { motion } from 'framer-motion';
import { Disc3, ChevronUp, Mic } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { IOS_SPRING } from '../../motion/iosSprings';

interface CollapsedLyricsPillProps {
  title?: string;
  isPlaying?: boolean;
  activeColor?: string;
  onExpand: () => void;
}

/**
 * CollapsedLyricsPill — Píldora flotante minimizada iOS Liquid Glass para Letras.
 */
export const CollapsedLyricsPill: React.FC<CollapsedLyricsPillProps> = ({
  title = 'Sin título',
  isPlaying = false,
  onExpand,
}) => {
  const vocalMode = usePlayerStore((s) => s.vocalMode);
  return (
    <motion.button
      type="button"
      layoutId="lyrics-panel"
      transition={IOS_SPRING.snappy}
      onClick={onExpand}
      className="fixed bottom-4 right-4 z-50 flex items-center gap-2.5 pl-2 pr-3 py-1.5 rounded-full glassify-surface ios-press cursor-pointer select-none text-left"
      title="Expandir letras (L)"
      aria-label={`Expandir letras de ${title}`}
    >
      <div className="w-8 h-8 rounded-full ios-glass-tile flex items-center justify-center shrink-0 text-white/90">
        <Disc3 className={`w-4 h-4 ${isPlaying ? 'animate-spin motion-reduce:animate-none' : ''}`} style={{ animationDuration: '5s' }} />
      </div>

      <div className="flex items-center gap-1.5 min-w-0 max-w-[160px]">
        <span className="font-aesthetic text-[13px] text-white truncate leading-tight">
          {title}
        </span>
        {vocalMode === 'karaoke' && (
          <span className="p-1 rounded-full bg-white text-[#05080f] shrink-0" title="Karaoke activo">
            <Mic className="w-2.5 h-2.5" />
          </span>
        )}
      </div>

      <div className="w-7 h-7 rounded-full ios-glass-tile flex items-center justify-center shrink-0 text-white/75">
        <ChevronUp className="w-3.5 h-3.5" />
      </div>
    </motion.button>
  );
};

export default CollapsedLyricsPill;
