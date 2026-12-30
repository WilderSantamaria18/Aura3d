import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { MochyIcon } from './MochyIcons';
import { useMochyStore } from './mochyStore';
import type { EnhancedLyricLine, EnhancedLyricsData, LyricWord } from '../../types/lyrics';
import type { LyricsStatus } from '../../services/lyrics/lyricsPipeline';
import { romanizeLine } from '../../services/romanizationService';
import { translateLyricLines } from '../../services/lyricsTranslationService';
import {
  ActiveSyllableWaveLine,
  HANDS_OFF_MS,
  InterludeDots,
  SCROLL_FOLLOW_TAU_SEC,
  computeProgressiveLyricStyle,
  groupTokensIntoVisualWords,
  isDuplicateInterludeLine,
  isInterludeLine,
  shouldShowLeadingInterlude,
  shouldShowTrailingInterlude,
  splitBackingVocals,
  type VisualWordGroup,
} from '../Lyrics/SyllableWaveLine';

export { groupTokensIntoVisualWords, type VisualWordGroup };

interface MochyLyricsStageProps {
  lyricsData: EnhancedLyricsData;
  status: LyricsStatus;
  isLoading: boolean;
  activeLineIndex: number;
  isPlaying: boolean;
  hasTrack: boolean;
  variant: 'stage' | 'pane';
  edgeFade?: boolean;
  followAt?: number;
  providerCredit?: string;
  onSeekToTime: (timeSec: number) => void;
  onRetry: () => void;
  onOpenEditor: () => void;
}

/**
 * MochyLyricsStage — Copia 1:1 de `native/src/shell/lyrics.rs` + `lyrics_anim.rs` + `lyrics_bloom.agsl`.
 */
export const MochyLyricsStage: React.FC<MochyLyricsStageProps> = React.memo(
  ({
    lyricsData,
    status,
    isLoading,
    activeLineIndex,
    isPlaying,
    hasTrack,
    variant,
    edgeFade = true,
    followAt = 0.42,
    providerCredit,
    onSeekToTime,
    onRetry,
    onOpenEditor,
  }) => {
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const handsOffTimerRef = useRef<number | null>(null);
    const [handsOff, setHandsOff] = useState(false);

    const {
      lyricsTextScale,
      lyricsDistanceBlur,
      lyricsHighQualityBloom,
      lyricsSyncMode,
      lyricsRomanize,
      lyricsTranslate,
      lyricsTargetLang,
      animationsEnabled,
    } = useMochyStore(
      useShallow((s) => ({
        lyricsTextScale: s.lyricsTextScale,
        lyricsDistanceBlur: s.lyricsDistanceBlur,
        lyricsHighQualityBloom: s.lyricsHighQualityBloom,
        lyricsSyncMode: s.lyricsSyncMode,
        lyricsRomanize: s.lyricsRomanize,
        lyricsTranslate: s.lyricsTranslate,
        lyricsTargetLang: s.lyricsTargetLang,
        animationsEnabled: s.animationsEnabled,
      }))
    );

    const [romanizedLines, setRomanizedLines] = useState<string[]>([]);
    const [translatedLines, setTranslatedLines] = useState<string[]>([]);

    useEffect(() => {
      if (!lyricsRomanize || lyricsData.lines.length === 0) {
        setRomanizedLines([]);
        return;
      }
      let alive = true;
      void Promise.all(
        lyricsData.lines.map((l) =>
          romanizeLine(l.text, 'romaji')
            .then((res) => (res.romanized && res.romanized.trim() !== l.text.trim() ? res.romanized : ''))
            .catch(() => '')
        )
      ).then((out) => {
        if (alive) setRomanizedLines(out);
      });
      return () => {
        alive = false;
      };
    }, [lyricsRomanize, lyricsData.lines]);

    useEffect(() => {
      if (!lyricsTranslate || lyricsData.lines.length === 0) {
        setTranslatedLines([]);
        return;
      }
      const ctrl = new AbortController();
      void translateLyricLines(
        lyricsData.lines.map((l) => l.text),
        lyricsTargetLang,
        ctrl.signal
      )
        .then((out) => {
          if (!ctrl.signal.aborted) setTranslatedLines(out);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setTranslatedLines([]);
        });
      return () => ctrl.abort();
    }, [lyricsTranslate, lyricsTargetLang, lyricsData.lines]);

    const lines = lyricsData.lines;
    const isStage = variant === 'stage';

    // Persecución exponencial continua a 60 fps (`lyrics.rs` FOLLOW_TAU = 0.14s) en lugar de `scrollTo({ behavior: 'smooth' })`
    // que se cancelaba y atrasaba en cambios rápidos de verso.
    const scrollTargetRef = useRef<number | null>(null);
    const scrollRafRef = useRef<number>(0);

    useEffect(() => {
      return () => {
        if (handsOffTimerRef.current) window.clearTimeout(handsOffTimerRef.current);
        if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
      };
    }, []);

    useEffect(() => {
      if (!lyricsData.synced || activeLineIndex < 0 || handsOff) {
        if (scrollRafRef.current) {
          window.cancelAnimationFrame(scrollRafRef.current);
          scrollRafRef.current = 0;
        }
        return;
      }
      const container = scrollContainerRef.current;
      const el = lineRefs.current[activeLineIndex];
      if (!container || !el) return;

      const targetTop = Math.max(0, el.offsetTop - container.clientHeight * followAt);
      scrollTargetRef.current = targetTop;

      if (!animationsEnabled || Math.abs(targetTop - container.scrollTop) > container.clientHeight * 1.4) {
        container.scrollTop = targetTop;
        return;
      }

      if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
      let lastTs = performance.now();

      const tickScroll = (ts: number) => {
        const c = scrollContainerRef.current;
        const goal = scrollTargetRef.current;
        if (!c || goal === null) {
          scrollRafRef.current = 0;
          return;
        }
        const dt = Math.min(0.05, Math.max(0.004, (ts - lastTs) / 1000));
        lastTs = ts;
        const diff = goal - c.scrollTop;
        if (Math.abs(diff) < 0.6) {
          c.scrollTop = goal;
          scrollRafRef.current = 0;
          return;
        }
        const alpha = 1 - Math.exp(-dt / SCROLL_FOLLOW_TAU_SEC);
        c.scrollTop = c.scrollTop + diff * alpha;
        scrollRafRef.current = window.requestAnimationFrame(tickScroll);
      };

      scrollRafRef.current = window.requestAnimationFrame(tickScroll);
    }, [activeLineIndex, lyricsData.synced, handsOff, followAt, animationsEnabled]);

    const handleUserScroll = () => {
      if (scrollRafRef.current) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = 0;
      }
      setHandsOff(true);
      if (handsOffTimerRef.current) window.clearTimeout(handsOffTimerRef.current);
      handsOffTimerRef.current = window.setTimeout(() => {
        setHandsOff(false);
      }, HANDS_OFF_MS);
    };

    const handleLineClick = (timeSec: number) => {
      if (!lyricsData.synced || !Number.isFinite(timeSec)) return;
      if (handsOffTimerRef.current) window.clearTimeout(handsOffTimerRef.current);
      setHandsOff(false);
      onSeekToTime(Math.max(0, timeSec));
    };

    // Máscara vertical suave sin cortes bruscos ni en Square (`EDGE_TOP/BOTTOM`) ni en Edge-to-Edge
    const maskGradient =
      lines.length > 0
        ? edgeFade
          ? isStage
            ? 'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.45) 14%, #000 30%, #000 58%, rgba(0,0,0,0.45) 82%, transparent 100%)'
            : 'linear-gradient(to bottom, transparent 0%, #000 12%, #000 82%, transparent 100%)'
          : 'linear-gradient(to bottom, transparent 0%, #000 10%, #000 86%, transparent 100%)'
        : undefined;

    return (
      <div
        ref={scrollContainerRef}
        onWheel={handleUserScroll}
        onTouchMove={handleUserScroll}
        style={{
          WebkitMaskImage: maskGradient,
          maskImage: maskGradient,
          fontSize: isStage
            ? `calc(clamp(30px, 3.1vw, 54px) * ${lyricsTextScale})`
            : `calc(18px * ${lyricsTextScale})`,
        }}
        className={`relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar ${
          isStage
            ? 'pt-[20vh] pb-[54vh] pl-[22px] pr-[max(64px,1.5em)]'
            : 'px-[22px] py-[28px]'
        }`}
      >
        {!hasTrack ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center gap-[10px]">
            <MochyIcon name="lyrics" size={26} className="text-white/40" />
            <p className="text-[15px] font-semibold text-white/75">
              Elige una canción para ver sus letras aquí.
            </p>
          </div>
        ) : isLoading ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center gap-[10px]">
            <Loader2 className="w-[22px] h-[22px] text-white/70 animate-spin" aria-hidden="true" />
            <p className="text-[15px] text-white/68">Buscando letras…</p>
          </div>
        ) : lines.length === 0 ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center gap-[10px] px-3">
            <MochyIcon name="lyrics" size={26} className="text-white/40" />
            <p className="text-[16px] font-semibold text-white/82">
              {status === 'error'
                ? 'No se pudieron cargar las letras'
                : 'Aún no hay letras disponibles para esta canción.'}
            </p>
            <div className="flex items-center gap-[8px] pt-[6px]">
              <button
                type="button"
                onClick={onRetry}
                className="lg-surface h-[32px] px-[14px] rounded-full text-[12.5px] font-medium text-white hover:bg-[var(--lg-surface-hover)] cursor-pointer transition-colors"
              >
                Reintentar
              </button>
              <button
                type="button"
                onClick={onOpenEditor}
                className="lg-play-pill h-[32px] px-[14px] rounded-full text-[12.5px] font-semibold cursor-pointer"
              >
                Crear letra
              </button>
            </div>
          </div>
        ) : (
          <div
            style={{
              gap: isStage ? '0.74em' : '15px',
            }}
            className="flex flex-col"
          >
            {shouldShowLeadingInterlude(lines, lyricsData.synced, activeLineIndex) && (
              <div className="px-[4px]">
                <InterludeDots active compact={!isStage} />
              </div>
            )}

            {lines.map((line, index) => {
              if (isDuplicateInterludeLine(lines, index)) return null;
              const isSynced = lyricsData.synced;
              const d = isSynced && activeLineIndex >= 0 ? index - activeLineIndex : 0;
              const isActive = isSynced && activeLineIndex >= 0 && d === 0;

              const targetScale = !isSynced || activeLineIndex < 0
                ? 1
                : d === 0
                  ? 1.05
                  : d === 1
                    ? 0.98
                    : d < 0
                      ? 0.93
                      : 0.95;

              const { blurPx, opacity: targetOpacity } = computeProgressiveLyricStyle(
                index,
                activeLineIndex,
                { isSynced, handsOff, blurEnabled: lyricsDistanceBlur }
              );

              const staggerMs =
                isSynced && activeLineIndex >= 0 && d > 1 ? Math.min(d - 1, 4) * 24 : 0;

              const interlude = isInterludeLine(line.text);
              const nextLine = lines[index + 1];
              const showTrailingInterlude = shouldShowTrailingInterlude(line, nextLine, isActive);

              const { lead, backing } = splitBackingVocals(line.text);

              return (
                <React.Fragment key={`${variant}-lyr-${line.id}-${index}`}>
                  <button
                    ref={(el) => {
                      lineRefs.current[index] = el;
                    }}
                    type="button"
                    disabled={!isSynced}
                    onClick={() => handleLineClick(line.time)}
                    style={{
                      transform: `scale(${targetScale})`,
                      opacity: targetOpacity,
                      filter: blurPx > 0 ? `blur(${blurPx}px)` : 'none',
                      transitionDelay: `${staggerMs}ms`,
                    }}
                    className={`mochy-lyric-row block w-full text-left font-bold leading-[1.24] tracking-[-0.01em] text-white origin-left px-[10px] -mx-[10px] py-[4px] ${
                      isSynced
                        ? 'cursor-pointer hover:!opacity-100 hover:!blur-none'
                        : 'cursor-default'
                    }`}
                  >
                    {interlude ? (
                      <InterludeDots active={isActive} compact={!isStage} />
                    ) : isActive && lyricsSyncMode !== 'line' ? (
                      <ActiveSyllableWaveLine
                        line={line}
                        nextLineTime={nextLine?.time}
                        isPlaying={isPlaying}
                        isEco={!animationsEnabled}
                        highBloom={lyricsHighQualityBloom}
                      />
                    ) : isActive ? (
                      <span className="block">
                        <span
                          className="block text-white transition-colors duration-200"
                          style={{ textShadow: '0 0 22px rgba(255,255,255,0.28)' }}
                        >
                          {lead || line.text}
                        </span>
                        {backing && (
                          <span className="block text-[0.68em] text-white/75 mt-[4px] leading-snug">
                            ({backing})
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="block">
                        <span className="block">{lead}</span>
                        {backing && (
                          <span className="block mt-[0.22em] text-[0.656em] leading-[1.28] text-white/[0.72] font-semibold">
                            {backing}
                          </span>
                        )}
                      </span>
                    )}
                    {!interlude && lyricsRomanize && romanizedLines[index] && (
                      <span className="block mt-[0.22em] text-[0.58em] leading-[1.3] font-medium text-white/60 tracking-normal">
                        {romanizedLines[index]}
                      </span>
                    )}
                    {!interlude && lyricsTranslate && translatedLines[index] && (
                      <span className="block mt-[0.18em] text-[0.56em] leading-[1.3] font-normal italic text-white/52 tracking-normal">
                        {translatedLines[index]}
                      </span>
                    )}
                  </button>

                  {showTrailingInterlude && (
                    <div className="px-[4px]">
                      <InterludeDots active compact={!isStage} />
                    </div>
                  )}
                </React.Fragment>
              );
            })}

            {providerCredit && (
              <p className="pt-[16px] text-[12px] font-medium text-white/35 tracking-normal">
                Letras vía {providerCredit}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }
);

MochyLyricsStage.displayName = 'MochyLyricsStage';
export default MochyLyricsStage;
