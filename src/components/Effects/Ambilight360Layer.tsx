import React from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { EdgeLight25Layer } from './EdgeLight25Layer';
import { EdgeReactiveSparks } from './EdgeReactiveSparks';
import { PerimeterGasContourLayer } from './PerimeterGasContourLayer';

/**
 * Ambilight360Layer — Orquestador de Iluminación Perimetral:
 *  - Gases difuminados orgánicos contorneando los 4 bordes (`PerimeterGasContourLayer`)
 *  - 25 nodos perimetrales reactivos (`EdgeLight25Layer`) + chispas sutiles
 *  - Se cede a Cover Flow cuando está abierto para evitar capas duplicadas.
 */
export const Ambilight360Layer: React.FC = () => {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const hasStarted = usePlayerStore((s) => s.hasStarted);
  const performanceTier = usePlayerStore((s) => s.performanceTier);
  const edgeLightMode = useAestheticStore((s) => s.edgeLightMode);
  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
  const palette = useChameleonPalette();

  if (!hasStarted || edgeLightMode === 'off' || isCoverFlowOpen) return null;

  return (
    <div className="fixed inset-0 pointer-events-none select-none z-[1] overflow-hidden">
      {/* Gases difuminados contorneando suavemente la pantalla durante la reproducción */}
      <PerimeterGasContourLayer
        active={isPlaying}
        primaryColor={palette.primary}
        secondaryColor={palette.secondary}
        accentColor={palette.accent}
        intensity={0.78}
        zIndexClass="z-[1]"
      />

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
