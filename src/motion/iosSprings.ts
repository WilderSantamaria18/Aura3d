import type { Transition, Variants } from 'framer-motion';

/**
 * Aura3D iOS / visionOS ProMotion Spring Physics
 *
 * Curvas físicas unificadas inspiradas en SwiftUI `.spring(response:, dampingFraction:)`.
 * Regla de oro GPU: todas las variantes aquí animan únicamente propiedades de compositor
 * (`transform`, `opacity`, `clip-path`). Nunca animar `filter: blur(...)` ni layout.
 */
export const IOS_SPRING = {
  /** Respuesta táctil instantánea para segmented controls, toggles y pills */
  snappy: {
    type: 'spring',
    stiffness: 480,
    damping: 34,
    mass: 0.75,
  },
  /** Morphing orgánico para Dynamic Island ↔ Playback Dock */
  island: {
    type: 'spring',
    stiffness: 380,
    damping: 30,
    mass: 0.85,
  },
  /** Deslizamiento físico con peso para Bottom Sheets, Drawers y Control Center */
  sheet: {
    type: 'spring',
    stiffness: 320,
    damping: 32,
    mass: 0.9,
  },
  /** Asentamiento cinematográfico para HUD, Modo Cinema y transiciones de escena */
  gentle: {
    type: 'spring',
    stiffness: 220,
    damping: 28,
    mass: 1.0,
  },
} as const satisfies Record<string, Transition>;

export const IOS_EASE = {
  /** Deceleración exponencial suave estilo iOS */
  out: [0.16, 1, 0.3, 1] as const,
  /** Transición simétrica para opacidad y colores */
  inOut: [0.4, 0, 0.2, 1] as const,
};

/** Variante de entrada/salida GPU-pura para popovers tipo iOS Control Center */
export const iosPopoverVariants: Variants = {
  initial: {
    opacity: 0,
    scale: 0.94,
    y: -8,
  },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: IOS_SPRING.snappy,
  },
  exit: {
    opacity: 0,
    scale: 0.95,
    y: -6,
    transition: { duration: 0.16, ease: IOS_EASE.out },
  },
};

/** Variante de entrada/salida GPU-pura para visualizadores fullscreen (sin filter: blur) */
export const iosSceneVariants: Variants = {
  initial: {
    opacity: 0,
    scale: 0.985,
  },
  animate: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.42, ease: IOS_EASE.out },
  },
  exit: {
    opacity: 0,
    scale: 1.015,
    transition: { duration: 0.28, ease: IOS_EASE.out },
  },
};
