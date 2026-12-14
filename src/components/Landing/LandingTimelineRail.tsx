import React, { useEffect, useRef } from 'react';
import { motion, type MotionValue } from 'framer-motion';
import {
  TIMELINE_CHAPTERS,
  formatLandingTime,
  type PhysicalDiscId,
} from './landingContent';

interface LandingTimelineRailProps {
  scrollYProgress: MotionValue<number>;
  onNavigate: (chapterId: string) => void;
  onChapterDiscChange?: (discId: PhysicalDiscId) => void;
}

/**
 * LandingTimelineRail — Riel lateral que convierte el scroll en una barra de progreso real
 * de reproducción (0:00 a 3:40).
 *
 * Rendimiento:
 *  - Consume la ÚNICA instancia de `useScroll()` del landing.
 *  - Actualiza el reloj (`0:00`–`3:40`) y el capítulo activo escribiendo directo en refs DOM:
 *    0 `setState` por evento de scroll.
 */
export const LandingTimelineRail: React.FC<LandingTimelineRailProps> = React.memo(
  ({ scrollYProgress, onNavigate, onChapterDiscChange }) => {
    const currentClockRef = useRef<HTMLSpanElement>(null);
    const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const lastChapterIdxRef = useRef<number>(0);

    useEffect(() => {
      const updateFromProgress = (p: number) => {
        if (currentClockRef.current) {
          currentClockRef.current.textContent = formatLandingTime(p);
        }

        let activeIdx = 0;
        for (let i = TIMELINE_CHAPTERS.length - 1; i >= 0; i--) {
          if (p >= TIMELINE_CHAPTERS[i].progress - 0.04) {
            activeIdx = i;
            break;
          }
        }

        if (activeIdx !== lastChapterIdxRef.current) {
          lastChapterIdxRef.current = activeIdx;
          const chapter = TIMELINE_CHAPTERS[activeIdx];
          if (chapter && onChapterDiscChange) {
            onChapterDiscChange(chapter.discId);
          }
        }

        for (let i = 0; i < buttonRefs.current.length; i++) {
          const btn = buttonRefs.current[i];
          if (!btn) continue;
          const isCurrent = i === activeIdx;
          btn.dataset.active = isCurrent ? '1' : '0';
          btn.setAttribute('aria-current', isCurrent ? 'location' : 'false');
        }
      };

      updateFromProgress(scrollYProgress.get());
      const unsubscribe = scrollYProgress.on('change', updateFromProgress);
      return () => unsubscribe();
    }, [scrollYProgress, onChapterDiscChange]);

    return (
      <aside
        aria-label="Progreso de reproducción de la página"
        className="hidden xl:flex fixed right-6 top-1/2 -translate-y-1/2 z-40 flex-col items-end gap-3"
      >
        <div className="font-mono tabular-nums text-[11px] text-[#F2F4F8]/85 pr-4">
          <span ref={currentClockRef}>0:00</span>
          <span className="text-white/55"> / 3:40</span>
        </div>

        <div className="relative flex flex-col items-end gap-1 pr-4">
          <div
            aria-hidden="true"
            className="absolute right-0 top-1.5 bottom-1.5 w-[2px] rounded-full bg-white/[0.14] overflow-hidden"
          >
            <motion.div
              className="w-full h-full origin-top rounded-full bg-[#F2F4F8]"
              style={{ scaleY: scrollYProgress }}
            />
          </div>

          {TIMELINE_CHAPTERS.map((ch, idx) => (
            <button
              key={ch.id}
              ref={(el) => {
                buttonRefs.current[idx] = el;
              }}
              type="button"
              data-active={idx === 0 ? '1' : '0'}
              aria-current={idx === 0 ? 'location' : 'false'}
              onClick={() => onNavigate(ch.id)}
              className="group min-h-[30px] px-1.5 flex items-center gap-2 text-[11.5px] text-white/60 hover:text-white data-[active=1]:text-[#F2F4F8] data-[active=1]:font-semibold transition-colors duration-150 cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF]"
            >
              <span>{ch.label}</span>
              <span className="font-mono tabular-nums text-[10.5px] text-white/55 group-data-[active=1]:text-[#5BA8FF]">
                {ch.timecode}
              </span>
            </button>
          ))}
        </div>
      </aside>
    );
  }
);

LandingTimelineRail.displayName = 'LandingTimelineRail';
