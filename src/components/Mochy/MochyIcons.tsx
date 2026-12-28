import React from 'react';

export type MochyIconName =
  | 'play'
  | 'pause'
  | 'prev'
  | 'next'
  | 'shuffle'
  | 'repeat'
  | 'repeatOne'
  | 'lyrics'
  | 'more'
  | 'queue'
  | 'volume'
  | 'mute'
  | 'close'
  | 'expand'
  | 'clock'
  | 'sparkles'
  | 'check'
  | 'album'
  | 'artist'
  | 'heart'
  | 'heartFilled'
  | 'edit'
  | 'grid'
  | 'swap'
  | 'radio'
  | 'arrowLeft'
  | 'arrowRight'
  | 'chevron'
  | 'winMin'
  | 'winMax'
  | 'winRestore'
  | 'winClose';

interface MochyIconProps {
  name: MochyIconName;
  size?: number;
  width?: number;
  height?: number;
  className?: string;
}

/**
 * MochyIcon — Copia 1:1 de los SVG oficiales de `ryukeicii/Mochy-Desktop/native/assets/icons/*.svg`.
 */
export const MochyIcon: React.FC<MochyIconProps> = React.memo(
  ({ name, size = 15, width, height, className = '' }) => {
    const w = width ?? size;
    const h = height ?? size;

    switch (name) {
      case 'play':
        return (
          <svg
            viewBox="-1 -2 30 35"
            width={w}
            height={h}
            fill="currentColor"
            aria-hidden="true"
            className={className}
          >
            <path d="M25.2291 20.3919c3.6945-2.1078 3.6945-7.676 0-9.7838L7.83413 .683455C4.30091-1.33253.000003 1.35322.000002 5.57537L0 25.4247c0 4.2221 4.30091 6.9078 7.83413 4.8919l17.39497-9.9247z" />
          </svg>
        );
      case 'pause':
        return (
          <svg
            viewBox="0 0 28 33"
            width={w}
            height={h}
            fill="currentColor"
            aria-hidden="true"
            className={className}
          >
            <path d="M28 5.5C28 2.46243 25.4928 0 22.4 0c-3.0927 0-5.6 2.46243-5.6 5.5v22c0 3.0376 2.5073 5.5 5.6 5.5 3.0928 0 5.6-2.4624 5.6-5.5v-22zM11.2 5.5C11.2 2.46243 8.69279 0 5.6 0 2.50721 0 0 2.46243 0 5.5v22C0 30.5376 2.50721 33 5.6 33c3.09279 0 5.6-2.4624 5.6-5.5v-22z" />
          </svg>
        );
      case 'prev':
        return (
          <svg
            viewBox="0 -1 50 34"
            width={w}
            height={h}
            fill="currentColor"
            aria-hidden="true"
            className={className}
          >
            <path d="M3.90516 21.838c-3.667105-2.0192-3.667104-7.3532 0-9.3723L21.1712 2.95838c3.507-1.9312 7.7761.6416 7.7761 4.68618V26.6591c0 4.0446-4.2691 6.6173-7.7761 4.6862L3.90516 21.838z" />
            <path d="M24.9579 21.8381c-3.6671-2.0192-3.6671-7.3532 0-9.3724L42.224 2.95844C45.731 1.02724 50 3.60004 50 7.64463V26.6592c0 4.0445-4.269 6.6172-7.7761 4.6861l-17.266-9.5072z" />
          </svg>
        );
      case 'next':
        return (
          <svg
            viewBox="0 -1 50 34"
            width={w}
            height={h}
            fill="currentColor"
            aria-hidden="true"
            className={className}
          >
            <path d="M46.0948 10.162c3.6671 2.0192 3.6671 7.3532 0 9.3723l-17.266 9.5073c-3.507 1.9312-7.7761-.6416-7.7761-4.6862V5.34091c0-4.04458 4.2691-6.61727 7.7761-4.686182L46.0948 10.162z" />
            <path d="M25.0421 10.1619c3.6671 2.0192 3.6671 7.3532 0 9.3724L7.77605 29.0416C4.26903 30.9728 0 28.4 0 24.3554V5.34085C.000002 1.29627 4.26903-1.27642 7.77605.654667L25.0421 10.1619z" />
          </svg>
        );
      case 'shuffle':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
          >
            <polyline points="16 3 21 3 21 8" />
            <line x1="4" y1="20" x2="21" y2="3" />
            <polyline points="21 16 21 21 16 21" />
            <line x1="15" y1="15" x2="21" y2="21" />
            <line x1="4" y1="4" x2="9" y2="9" />
          </svg>
        );
      case 'repeat':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
          >
            <polyline points="17 1 21 5 17 9" />
            <path d="M3 11V9a4 4 0 0 1 4-4h14" />
            <polyline points="7 23 3 19 7 15" />
            <path d="M21 13v2a4 4 0 0 1-4 4H3" />
          </svg>
        );
      case 'repeatOne':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
          >
            <polyline points="17 1 21 5 17 9" />
            <path d="M3 11V9a4 4 0 0 1 4-4h14" />
            <polyline points="7 23 3 19 7 15" />
            <path d="M21 13v2a4 4 0 0 1-4 4H3" />
            <text
              x="12"
              y="15"
              textAnchor="middle"
              fill="currentColor"
              stroke="none"
              fontSize="7.5"
              fontWeight="800"
              fontFamily="system-ui"
            >
              1
            </text>
          </svg>
        );
      case 'lyrics':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            <line x1="8" y1="8.5" x2="16" y2="8.5" />
            <line x1="8" y1="12.5" x2="13" y2="12.5" />
          </svg>
        );
      case 'more':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="currentColor"
            aria-hidden="true"
            className={className}
          >
            <circle cx="5" cy="12" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="19" cy="12" r="1.8" />
          </svg>
        );
      case 'queue':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            aria-hidden="true"
            className={className}
          >
            <line x1="8" y1="6" x2="21" y2="6" />
            <line x1="8" y1="12" x2="21" y2="12" />
            <line x1="8" y1="18" x2="21" y2="18" />
            <circle cx="4" cy="6" r="1" fill="currentColor" stroke="none" />
            <circle cx="4" cy="12" r="1" fill="currentColor" stroke="none" />
            <circle cx="4" cy="18" r="1" fill="currentColor" stroke="none" />
          </svg>
        );
      case 'volume':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            aria-hidden="true"
            className={className}
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          </svg>
        );
      case 'mute':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            aria-hidden="true"
            className={className}
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <line x1="23" y1="9" x2="17" y2="15" />
            <line x1="17" y1="9" x2="23" y2="15" />
          </svg>
        );
      case 'close':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            aria-hidden="true"
            className={className}
          >
            <line x1="6" y1="6" x2="18" y2="18" />
            <line x1="18" y1="6" x2="6" y2="18" />
          </svg>
        );
      case 'expand':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.1}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
          >
            <polyline points="15 3 21 3 21 9" />
            <polyline points="9 21 3 21 3 15" />
            <line x1="21" y1="3" x2="14" y2="10" />
            <line x1="3" y1="21" x2="10" y2="14" />
          </svg>
        );
      case 'clock':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            aria-hidden="true"
            className={className}
          >
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 7 12 12 15 15" />
          </svg>
        );
      case 'sparkles':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="currentColor"
            aria-hidden="true"
            className={className}
          >
            <path d="M12 2L14.4 8.6L21 11L14.4 13.4L12 20L9.6 13.4L3 11L9.6 8.6L12 2Z" />
          </svg>
        );
      case 'check':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        );
      case 'album':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
          >
            <path d="M21,12A9,9 0 1,1 3,12A9,9 0 1,1 21,12" />
            <path d="M14,12a2,2 0 1,1 -4,0a2,2 0 1,1 4,0" />
          </svg>
        );
      case 'artist':
        return (
          <svg
            viewBox="0 0 960 960"
            width={w}
            height={h}
            fill="currentColor"
            aria-hidden="true"
            className={className}
          >
            <path d="M740,400h140v80h-80v220q0,42 -29,71t-71,29q-42,0 -71,-29t-29,-71q0,-42 29,-71t71,-29q8,0 18,1.5t22,6.5v-208ZM120,800v-112q0,-35 17.5,-63t46.5,-43q62,-31 126,-46.5T440,520q42,0 83.5,6.5T607,546q-20,12 -36,29t-28,37q-26,-6 -51.5,-9t-51.5,-3q-57,0 -112,14t-108,40q-9,5 -14.5,14t-5.5,20v32h321q2,20 9.5,40t20.5,40L120,800ZM440,480q-66,0 -113,-47t-47,-113q0,-66 47,-113t113,-47q66,0 113,47t47,113q0,66 -47,113t-113,47ZM440,400q33,0 56.5,-23.5T520,320q0,-33 -23.5,-56.5T440,240q-33,0 -56.5,23.5T360,320q0,33 23.5,56.5T440,400Z" />
          </svg>
        );
      case 'heart':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
            className={className}
          >
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
          </svg>
        );
      case 'heartFilled':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="currentColor"
            aria-hidden="true"
            className={className}
          >
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
          </svg>
        );
      case 'edit':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
          >
            <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
            <path d="m15 5 4 4" />
          </svg>
        );
      case 'grid':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="currentColor"
            aria-hidden="true"
            className={className}
          >
            <rect x="4" y="4" width="7" height="7" rx="2" />
            <rect x="13" y="4" width="7" height="7" rx="2" />
            <rect x="4" y="13" width="7" height="7" rx="2" />
            <rect x="13" y="13" width="7" height="7" rx="2" />
          </svg>
        );
      case 'swap':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
          >
            <path d="M8 4v14M4.5 7.5L8 4l3.5 3.5M16 20V6M12.5 16.5L16 20l3.5-3.5" />
          </svg>
        );
      case 'radio':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="currentColor"
            aria-hidden="true"
            className={className}
          >
            <path d="M7.76,16.24C6.67,15.16 6,13.66 6,12s0.67,-3.16 1.76,-4.24l1.42,1.42C8.45,9.9 8,10.9 8,12c0,1.1 0.45,2.1 1.17,2.83L7.76,16.24zM16.24,16.24C17.33,15.16 18,13.66 18,12s-0.67,-3.16 -1.76,-4.24l-1.42,1.42C15.55,9.9 16,10.9 16,12c0,1.1 -0.45,2.1 -1.17,2.83L16.24,16.24zM12,10c-1.1,0 -2,0.9 -2,2s0.9,2 2,2s2,-0.9 2,-2S13.1,10 12,10zM20,12c0,2.21 -0.9,4.21 -2.35,5.65l1.42,1.42C20.88,17.26 22,14.76 22,12s-1.12,-5.26 -2.93,-7.07l-1.42,1.42C19.1,7.79 20,9.79 20,12zM6.35,6.35L4.93,4.93C3.12,6.74 2,9.24 2,12s1.12,5.26 2.93,7.07l1.42,-1.42C4.9,16.21 4,14.21 4,12S4.9,7.79 6.35,6.35z" />
          </svg>
        );
      case 'arrowLeft':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
          >
            <line x1="19" y1="12" x2="5" y2="12" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
        );
      case 'arrowRight':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
          >
            <line x1="5" y1="12" x2="19" y2="12" />
            <polyline points="12 5 19 12 12 19" />
          </svg>
        );
      case 'chevron':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
          >
            <polyline points="9.5 6 15.5 12 9.5 18" />
          </svg>
        );
      case 'winMin':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.6}
            strokeLinecap="square"
            aria-hidden="true"
            className={className}
          >
            <line x1="5" y1="12.5" x2="19" y2="12.5" />
          </svg>
        );
      case 'winMax':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.4}
            aria-hidden="true"
            className={className}
          >
            <rect x="5.5" y="5.5" width="13" height="13" />
          </svg>
        );
      case 'winRestore':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            aria-hidden="true"
            className={className}
          >
            <rect x="4.5" y="8.5" width="11" height="11" />
            <path d="M8.5 8.5V4.5h11v11h-4" />
          </svg>
        );
      case 'winClose':
        return (
          <svg
            viewBox="0 0 24 24"
            width={w}
            height={h}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.6}
            strokeLinecap="square"
            aria-hidden="true"
            className={className}
          >
            <line x1="5.5" y1="5.5" x2="18.5" y2="18.5" />
            <line x1="18.5" y1="5.5" x2="5.5" y2="18.5" />
          </svg>
        );
    }
  }
);

MochyIcon.displayName = 'MochyIcon';
export default MochyIcon;
