import React, { Suspense, lazy } from 'react';
import { useShallow } from 'zustand/react/shallow';
import '../styles/linerTheme.css';
import { usePlayerStore } from '../stores/playerStore';
import { useAestheticStore } from '../stores/aestheticStore';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function safeLazy<T extends React.ComponentType<any>>(
  loader: () => Promise<Record<string, unknown>>,
  namedExport?: string
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const mod = await loader();
    const candidate =
      (mod && typeof mod === 'object' && 'default' in mod ? mod.default : undefined) ??
      (namedExport && mod && typeof mod === 'object' ? mod[namedExport] : undefined) ??
      (mod && typeof mod === 'object'
        ? Object.values(mod).find(
            (v) => typeof v === 'function' || (typeof v === 'object' && v !== null && '$$typeof' in v)
          )
        : undefined);
    return { default: (candidate ?? (() => null)) as T };
  });
}

const LinerSidebarRail = safeLazy(() => import('../components/UI/LinerSidebarRail'), 'LinerSidebarRail');
const LinerStageView = safeLazy(() => import('../components/Liner/LinerStageView'), 'LinerStageView');
const LinerTopHeader = safeLazy(() => import('../components/Liner/LinerTopHeader'), 'LinerTopHeader');
const LinerBottomBar = safeLazy(() => import('../components/Player/LinerBottomBar'), 'LinerBottomBar');
const LinerRightDrawer = safeLazy(() => import('../components/Liner/LinerRightDrawer'), 'LinerRightDrawer');
const LinerSearchIsland = safeLazy(() => import('../components/Liner/LinerSearchIsland'), 'LinerSearchIsland');
const LinerCollectionView = safeLazy(() => import('../components/Liner/LinerCollectionView'), 'LinerCollectionView');
const LinerExploreView = safeLazy(() => import('../components/Liner/LinerExploreView'), 'LinerExploreView');

export interface LinerShellProps {
  hasStarted: boolean;
  shouldPauseGpuScene: boolean;
  isUiHidden: boolean;
}

/**
 * LinerShell — Entorno ultraligero y 100 % aislado para el modo Liner Minimal.
 * Cero WebGL, cero Three.js, cero Kawarp y cero componentes de Liquid Glass montados en memoria.
 * Las vistas de Inicio, Biblioteca, Buscador y Cola se montan de forma estrictamente condicional
 * solo cuando están abiertas para mantener el consumo de RAM al mínimo.
 */
export const LinerShell: React.FC<LinerShellProps> = React.memo(
  ({ hasStarted, shouldPauseGpuScene, isUiHidden }) => {
    const { isSidebarOpen, isMiniPlayerOpen } = usePlayerStore(
      useShallow((s) => ({
        isSidebarOpen: s.isSidebarOpen,
        isMiniPlayerOpen: s.isMiniPlayerOpen,
      }))
    );

    const { isSpotifyHubOpen, isCollectionOpen } = useAestheticStore(
      useShallow((s) => ({
        isSpotifyHubOpen: s.isSpotifyHubOpen,
        isCollectionOpen: s.isCollectionOpen,
      }))
    );

    if (!hasStarted) return null;

    return (
      <>
        {/* 1. Escenario principal de Liner (Portada / Vídeo + Letras sincronizadas) */}
        <div className="aura-visualizer-stage fixed inset-y-0 left-0 h-full min-h-[55dvh] w-full z-10 pointer-events-none opacity-100">
          {!shouldPauseGpuScene && (
            <Suspense fallback={<div className="w-full h-full" />}>
              <div className="w-full h-full pointer-events-auto">
                <LinerStageView />
              </div>
            </Suspense>
          )}
        </div>

        {/* 2. Riel lateral minimalista siempre visible (salvo UI oculta) */}
        {!isUiHidden && (
          <Suspense fallback={null}>
            <LinerSidebarRail />
          </Suspense>
        )}

        {/* 3. Gestor de cabecera y modales globales de Liner (Ajustes / Perfil) */}
        <div className="aura-header-shell fixed top-0 left-0 right-0 z-[62] pointer-events-none">
          <Suspense fallback={null}>
            <LinerTopHeader />
          </Suspense>
        </div>

        {/* 4. Barra inferior directa de Liner (sin cargar LiquidPlaybackDock) */}
        <div
          className="aura-dock-wrapper fixed bottom-[6px] left-[68px] right-[6px] z-[60] pointer-events-none"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <Suspense fallback={null}>
            <LinerBottomBar />
          </Suspense>
        </div>

        {/* 5. Vistas condicionales estrictas (0 RAM cuando están cerradas) */}
        {isSidebarOpen && (
          <Suspense fallback={null}>
            <LinerRightDrawer />
          </Suspense>
        )}
        {isMiniPlayerOpen && (
          <Suspense fallback={null}>
            <LinerSearchIsland />
          </Suspense>
        )}
        {isSpotifyHubOpen && (
          <Suspense fallback={null}>
            <LinerExploreView />
          </Suspense>
        )}
        {isCollectionOpen && (
          <Suspense fallback={null}>
            <LinerCollectionView />
          </Suspense>
        )}
      </>
    );
  }
);

LinerShell.displayName = 'LinerShell';
export default LinerShell;
