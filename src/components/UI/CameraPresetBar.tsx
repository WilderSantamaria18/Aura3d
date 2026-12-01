import React from 'react';
import { motion } from 'framer-motion';
import { Eye, RotateCw, Compass, Navigation, Video } from 'lucide-react';
import { usePlayerStore, type CameraPreset } from '../../stores/playerStore';
import { IOS_SPRING } from '../../motion/iosSprings';

/**
 * CameraPresetBar — Cápsula segmentada estilo iOS para ángulos de cámara en Terreno 3D.
 */
export const CameraPresetBar: React.FC = React.memo(() => {
  const cameraPreset = usePlayerStore((s) => s.cameraPreset);
  const setCameraPreset = usePlayerStore((s) => s.setCameraPreset);
  const visualizerMode = usePlayerStore((s) => s.visualizerMode);

  if (visualizerMode !== 'terrain') return null;

  const presets: { id: CameraPreset; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'front', label: 'Frontal', icon: Eye },
    { id: 'orbit', label: 'Órbita', icon: RotateCw },
    { id: 'drone', label: 'Dron IA', icon: Video },
    { id: 'top', label: 'Aérea', icon: Compass },
    { id: 'driver', label: 'Cabina', icon: Navigation },
  ];

  return (
    <div
      role="tablist"
      aria-label="Perspectivas de cámara"
      className="fixed top-[74px] sm:top-[82px] left-1/2 -translate-x-1/2 z-20 flex items-center gap-0.5 p-1 rounded-full ios-glass-chrome pointer-events-auto select-none font-sans max-w-[calc(100vw-1.5rem)] overflow-x-auto scrollbar-none"
    >
      {presets.map((p) => {
        const Icon = p.icon;
        const isActive = cameraPreset === p.id;
        return (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => setCameraPreset(p.id)}
            className={`relative h-8 px-3 rounded-full flex items-center gap-1.5 text-[12px] font-medium cursor-pointer transition-colors ${
              isActive ? 'text-white' : 'text-white/65 hover:text-white'
            }`}
            title={`Perspectiva: ${p.label}`}
            aria-label={`Perspectiva de cámara: ${p.label}`}
          >
            {isActive && (
              <motion.span
                layoutId="ios-camera-preset-pill"
                transition={IOS_SPRING.snappy}
                className="absolute inset-0 rounded-full bg-white/15 border border-white/22"
              />
            )}
            <Icon className={`w-3.5 h-3.5 relative z-10 ${isActive ? 'text-cyan-300' : 'text-white/65'}`} />
            <span className="relative z-10 hidden sm:inline whitespace-nowrap">{p.label}</span>
          </button>
        );
      })}
    </div>
  );
});
