import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { MochyIcon } from './MochyIcons';
import { useMochyStore } from './mochyStore';
import { getDesktopApi, hasFramelessWindowControls } from '../../services/desktopBridge';

/**
 * MochyWindowControls — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/window_controls.rs`:
 *  - Cápsula flotante de cristal oscuro en `top: 12px; right: 14px` (`height: 30px`, `padding: 3px 4px`, `gap: 4px`).
 *  - 3 botones circulares `24×24px` (`winMin`, `winMax`/`winRestore`, `winClose`) con rebote `scale(0.88)`
 *    y hover rojo `#e5484d` al 92% en Cerrar.
 *  - En modo Reproductor Completo se atenúa suavemente a `opacity: 0.34` (`240ms`) y vuelve a `1.0`
 *    cuando el puntero se acerca a la esquina superior derecha.
 *  - Se muestra automáticamente en Electron Windows/Linux (oculto en macOS y en navegador web normal).
 */
export const MochyWindowControls: React.FC = React.memo(() => {
  const { fullPlayerOpen, animationsEnabled } = useMochyStore(
    useShallow((s) => ({
      fullPlayerOpen: s.fullPlayerOpen,
      animationsEnabled: s.animationsEnabled,
    }))
  );

  const desktop = getDesktopApi();
  const shouldShow = hasFramelessWindowControls();

  const [isMaximized, setIsMaximized] = useState(false);
  const [nearCorner, setNearCorner] = useState(false);
  const [linerFullscreen, setLinerFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? document.documentElement.getAttribute('data-liner-fullscreen') === '1'
      : false
  );

  useEffect(() => {
    if (!shouldShow || typeof document === 'undefined') return;
    const root = document.documentElement;
    const sync = () => setLinerFullscreen(root.getAttribute('data-liner-fullscreen') === '1');
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ['data-liner-fullscreen'] });
    return () => obs.disconnect();
  }, [shouldShow]);

  const isImmersive = fullPlayerOpen || linerFullscreen;

  useEffect(() => {
    if (!shouldShow || !desktop) return;
    let alive = true;
    void desktop.windowControls.isMaximized().then((max) => {
      if (alive) setIsMaximized(Boolean(max));
    });
    const unsub = desktop.windowControls.onMaximizedChange?.((max) => {
      setIsMaximized(Boolean(max));
    });
    return () => {
      alive = false;
      unsub?.();
    };
  }, [shouldShow, desktop]);

  useEffect(() => {
    if (!shouldShow || !isImmersive) {
      return;
    }
    const onMove = (e: PointerEvent) => {
      const near = e.clientX > window.innerWidth - 142 && e.clientY < 78;
      setNearCorner(near);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [shouldShow, isImmersive]);

  if (!shouldShow || !desktop) return null;

  const dimmed = isImmersive && !nearCorner;

  return (
    <>
      {/* Franja superior arrastrable para mover la ventana frameless en Electron */}
      <div
        aria-hidden="true"
        className="lg-window-drag-strip fixed inset-x-0 top-0 h-[10px] z-[80]"
      />

      {/* Cápsula flotante estilo Mochy (`88×30px`) */}
      <div
        role="group"
        aria-label="Controles de ventana"
        onMouseEnter={() => setNearCorner(true)}
        onMouseLeave={() => setNearCorner(false)}
        style={{
          opacity: dimmed ? 0.34 : 1,
          transitionDuration: animationsEnabled ? '240ms' : '0ms',
        }}
        className="lg-window-controls fixed top-[12px] right-[14px] z-[90] h-[30px] px-[4px] py-[3px] rounded-full flex items-center gap-[4px] transition-opacity ease-out select-none"
      >
        <button
          type="button"
          onClick={() => desktop.windowControls.minimize()}
          aria-label="Minimizar ventana"
          title="Minimizar"
          className="w-[24px] h-[24px] rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-[var(--lg-surface-hover,rgba(255,255,255,0.12))] active:scale-[0.88] transition-[transform,background-color,color] duration-150 cursor-pointer"
        >
          <MochyIcon name="winMin" size={11} />
        </button>

        <button
          type="button"
          onClick={() => {
            desktop.windowControls.toggleMaximize();
            setIsMaximized((m) => !m);
          }}
          aria-label={isMaximized ? 'Restaurar ventana' : 'Maximizar ventana'}
          title={isMaximized ? 'Restaurar' : 'Acoplar / Maximizar'}
          className="w-[24px] h-[24px] rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-[var(--lg-surface-hover,rgba(255,255,255,0.12))] active:scale-[0.88] transition-[transform,background-color,color] duration-150 cursor-pointer"
        >
          <MochyIcon name={isMaximized ? 'winRestore' : 'winMax'} size={11} />
        </button>

        <button
          type="button"
          onClick={() => desktop.windowControls.close()}
          aria-label="Cerrar aplicación"
          title="Cerrar"
          className="w-[24px] h-[24px] rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-[#e5484d]/[0.92] active:scale-[0.88] transition-[transform,background-color,color] duration-150 cursor-pointer"
        >
          <MochyIcon name="winClose" size={11} />
        </button>
      </div>
    </>
  );
});

MochyWindowControls.displayName = 'MochyWindowControls';
export default MochyWindowControls;
