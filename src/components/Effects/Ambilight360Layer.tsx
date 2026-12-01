import React from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { EdgeLight25Layer } from './EdgeLight25Layer';
import { EdgeReactiveSparks } from './EdgeReactiveSparks';

/**
 * Ambilight360Layer — Orquestador de Iluminación Perimetral de 25 Nodos + Chispas Reactivas
 *
 * Reemplaza los 4 gradientes estáticos anteriores por `EdgeLight25Layer` (25 nodos
 * perimetrales mapeados al espectro FFT) con arquitectura estricta Pause-on-Idle.
 */
export const Ambilight360Layer: React.FC = () => {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const hasStarted = usePlayerStore((s) => s.hasStarted);
  const performanceTier = usePlayerStore((s) => s.performanceTier);
  const edgeLightMode = useAestheticStore((s) => s.edgeLightMode);
  const palette = useChameleonPalette();

  if (!hasStarted || edgeLightMode === 'off') return null;

  return (
    <div className="fixed inset-0 pointer-events-none select-none z-[1] overflow-hidden">
      <EdgeLight25Layer
        mode={edgeLightMode}
        active={isPlaying}
        primaryColor={palette.primary}
        secondaryColor={palette.secondary}
        accentColor={palette.accent}
        tier={performanceTier}
      />

      {/* Partículas reactivas perimetrales (solo activas con música y modo completo) */}
      {edgeLightMode === 'perimeter25' && <EdgeReactiveSparks />}
    </div>
  );
};

export default Ambilight360Layer;
