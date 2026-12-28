import React from 'react';

interface MochyPageTransitionProps {
  routeKey: string;
  enabled?: boolean;
  children: React.ReactNode;
}

/**
 * MochyPageTransition — Transición de vistas compositor-only (opacity + translate3d)
 * a 60/120 FPS sin Framer Motion layout thrashing ni re-allocación de capas.
 */
export const MochyPageTransition: React.FC<MochyPageTransitionProps> = React.memo(
  ({ routeKey, enabled = true, children }) => (
    <div
      key={routeKey}
      className={enabled ? 'mochy-view-enter w-full min-h-full' : 'w-full min-h-full'}
    >
      {children}
    </div>
  )
);

MochyPageTransition.displayName = 'MochyPageTransition';
export default MochyPageTransition;
