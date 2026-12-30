import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { MochyIcon } from './MochyIcons';
import { useMochyStore } from './mochyStore';
import {
  ORDERED_LYRICS_PROVIDERS,
  type ComparableLyricsProvider,
  type LyricsSourceCandidate,
} from '../../services/lyrics/lyricsSourceComparator';

interface MochyLyricsSourceMenuProps {
  currentSource: string;
  preferredProvider?: string;
  lyricsOffset: number;
  deviceDelaySec?: number;
  isSynced: boolean;
  trackKey: string;
  probeSources: () => Promise<LyricsSourceCandidate[]>;
  onSelectCandidate: (candidate: LyricsSourceCandidate) => void;
  onResetAuto: () => void;
  onAdjustOffset: (deltaSec: number) => void;
  onResetOffset: () => void;
  onRetry: () => void;
  onOpenEditor: () => void;
  onClose: () => void;
  className?: string;
}

const OFFSET_STEPS: ReadonlyArray<{ label: string; delta: number; title: string }> = [
  { label: '-0.5s', delta: -0.5, title: 'Retrasar letra 0.5s' },
  { label: '-0.1s', delta: -0.1, title: 'Retrasar letra 0.1s' },
  { label: '+0.1s', delta: 0.1, title: 'Adelantar letra 0.1s' },
  { label: '+0.5s', delta: 0.5, title: 'Adelantar letra 0.5s' },
];

function formatOffsetLabel(offsetSec: number): string {
  if (Math.abs(offsetSec) < 0.01) return '0.0s';
  return `${offsetSec > 0 ? '+' : ''}${offsetSec.toFixed(1)}s`;
}

/**
 * MochyLyricsSourceMenu — Copia 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/lyrics_menu.rs`:
 *  - Ancho exacto `308px`, padding `12px`, `gap 8px`, radios `22px` (panel) y `16px` (tarjetas).
 *  - Cabecera `52px`: círculo blanco `36×36px` + icono `lyrics` negro + título + fuente activa.
 *  - Tarjeta `Timing offset` (`82px`): píldora de reset arriba + 4 píldoras (`-0.5s/-0.1s/+0.1s/+0.5s`).
 *  - Tarjeta `Automático` (`58px`): blanca cuando está activa.
 *  - Lista encapsulada (`42px`/fila) con los 11 proveedores de Mochy e insignias `Palabra · Línea · Plano · Ninguna`.
 */
export const MochyLyricsSourceMenu: React.FC<MochyLyricsSourceMenuProps> = React.memo(
  ({
    currentSource,
    preferredProvider,
    lyricsOffset,
    deviceDelaySec = 0,
    isSynced,
    trackKey,
    probeSources,
    onSelectCandidate,
    onResetAuto,
    onAdjustOffset,
    onResetOffset,
    onRetry,
    onOpenEditor,
    onClose,
    className = 'absolute bottom-[50px] right-[46px]',
  }) => {
    const [scanState, setScanState] = useState<{
      key: string;
      done: boolean;
      candidates: LyricsSourceCandidate[];
    }>({ key: '', done: false, candidates: [] });

    useEffect(() => {
      let cancelled = false;
      void probeSources()
        .then((list) => {
          if (!cancelled) {
            setScanState({ key: trackKey, done: true, candidates: list });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setScanState({ key: trackKey, done: true, candidates: [] });
          }
        });
      return () => {
        cancelled = true;
      };
    }, [trackKey, probeSources]);

    const scanning = scanState.key !== trackKey || !scanState.done;
    const candidates = scanState.key === trackKey ? scanState.candidates : [];
    const candidateByProvider = new Map<ComparableLyricsProvider, LyricsSourceCandidate>();
    for (const c of candidates) {
      candidateByProvider.set(c.provider, c);
    }

    const lyricsSyncMode = useMochyStore((s) => s.lyricsSyncMode);
    const setLyricsSyncMode = useMochyStore((s) => s.setLyricsSyncMode);
    const lyricsRomanize = useMochyStore((s) => s.lyricsRomanize);
    const setLyricsRomanize = useMochyStore((s) => s.setLyricsRomanize);
    const lyricsTranslate = useMochyStore((s) => s.lyricsTranslate);
    const setLyricsTranslate = useMochyStore((s) => s.setLyricsTranslate);
    const lyricsTargetLang = useMochyStore((s) => s.lyricsTargetLang);
    const setLyricsTargetLang = useMochyStore((s) => s.setLyricsTargetLang);
    const offsetActive = Math.abs(lyricsOffset) >= 0.01;
    const isAutoSelected =
      preferredProvider !== undefined
        ? !preferredProvider || preferredProvider === 'auto'
        : !currentSource || currentSource.toLowerCase() === 'auto' || currentSource === 'Automático';

    return (
      <div
        role="dialog"
        aria-label="Fuentes y sincronía de letras"
        className={`lg-fp-sheet ${className} z-40 w-[308px] max-w-[calc(100vw-24px)] p-[12px] rounded-[22px] flex flex-col gap-[8px] text-white select-none`}
      >
        {/* 1. Cabecera `52px`: círculo blanco `36×36` + icono negro `lyrics` */}
        <div className="h-[52px] px-[6px] flex items-center gap-[12px] shrink-0">
          <div className="w-[36px] h-[36px] rounded-full bg-white text-black flex items-center justify-center shrink-0">
            <MochyIcon name="lyrics" size={16} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-bold text-white leading-tight">Letras</p>
            <p className="text-[12.5px] text-white/60 truncate mt-[2px]">
              {scanning
                ? 'Escaneando proveedores…'
                : `${candidates.length} disponibles · ${currentSource || 'Auto'}`}
            </p>
          </div>
        </div>

        {/* 2. Tarjeta `Timing offset` (`OFFSET_H = 82px`, `radius 16px`) */}
        <div className="min-h-[82px] px-[12px] py-[10px] rounded-[16px] bg-white/[0.06] flex flex-col justify-between gap-[6px] shrink-0">
          <div className="flex items-center justify-between gap-[8px]">
            <div className="min-w-0">
              <span className="text-[13px] font-bold text-white block leading-tight">Timing offset</span>
              <span className="text-[10px] text-white/48 block truncate leading-tight mt-[2px]">
                − retrasa · + adelanta
                {Math.abs(deviceDelaySec) >= 0.01
                  ? ` · Salida ${formatOffsetLabel(deviceDelaySec)}`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              disabled={!isSynced}
              onClick={onResetOffset}
              title="Restablecer offset a 0.0s (− retrasa · + adelanta)"
              className={`px-[9px] py-[3px] rounded-full text-[11.5px] font-bold tabular-nums active:scale-[0.94] transition-[background-color,transform] duration-150 cursor-pointer disabled:opacity-40 ${
                offsetActive
                  ? 'bg-white/[0.92] text-black'
                  : 'bg-white/[0.08] hover:bg-white/[0.14] text-white/65'
              }`}
            >
              {formatOffsetLabel(lyricsOffset)}
            </button>
          </div>

          <div className="grid grid-cols-4 gap-[6px]">
            {OFFSET_STEPS.map((step) => (
              <button
                key={step.label}
                type="button"
                disabled={!isSynced}
                title={step.title}
                onClick={() => onAdjustOffset(step.delta)}
                className="h-[32px] rounded-full bg-white/[0.08] hover:bg-white/[0.16] active:scale-[0.94] text-[11.5px] font-bold text-white tabular-nums transition-[background-color,transform] duration-150 cursor-pointer disabled:opacity-35"
              >
                {step.label}
              </button>
            ))}
          </div>
        </div>

        {/* 2b. Selector rápido de modo de sincronía: Sílaba × Sílaba (Auto) vs Línea × Línea */}
        <div className="p-[4px] rounded-[14px] bg-white/[0.06] grid grid-cols-2 gap-[4px] shrink-0">
          <button
            type="button"
            onClick={() => setLyricsSyncMode('auto')}
            className={`h-[30px] rounded-[10px] text-[12px] font-bold transition-colors cursor-pointer ${
              lyricsSyncMode === 'auto'
                ? 'bg-white/[0.92] text-black'
                : 'text-white/70 hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            Sílaba × Sílaba
          </button>
          <button
            type="button"
            onClick={() => setLyricsSyncMode('line')}
            className={`h-[30px] rounded-[10px] text-[12px] font-bold transition-colors cursor-pointer ${
              lyricsSyncMode === 'line'
                ? 'bg-white/[0.92] text-black'
                : 'text-white/70 hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            Línea × Línea
          </button>
        </div>

        {/* 2c. Romanización y Traducción automática (`romanize.rs`) */}
        <div className="px-[10px] py-[8px] rounded-[14px] bg-white/[0.06] flex items-center justify-between gap-[6px] shrink-0">
          <button
            type="button"
            onClick={() => setLyricsRomanize(!lyricsRomanize)}
            className={`h-[28px] px-[10px] rounded-full text-[11.5px] font-bold transition-colors cursor-pointer ${
              lyricsRomanize
                ? 'bg-white/[0.92] text-black'
                : 'bg-white/[0.08] text-white/75 hover:bg-white/[0.14]'
            }`}
          >
            Romanizar
          </button>
          <button
            type="button"
            onClick={() => setLyricsTranslate(!lyricsTranslate)}
            className={`h-[28px] px-[10px] rounded-full text-[11.5px] font-bold transition-colors cursor-pointer ${
              lyricsTranslate
                ? 'bg-white/[0.92] text-black'
                : 'bg-white/[0.08] text-white/75 hover:bg-white/[0.14]'
            }`}
          >
            Traducir
          </button>
          <div className="flex items-center gap-[3px]">
            {(['es', 'en', 'pt'] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => {
                  setLyricsTargetLang(lang);
                  if (!lyricsTranslate) setLyricsTranslate(true);
                }}
                className={`h-[24px] px-[6px] rounded-full text-[10.5px] font-bold uppercase transition-colors cursor-pointer ${
                  lyricsTranslate && lyricsTargetLang === lang
                    ? 'bg-white/[0.24] text-white'
                    : 'text-white/45 hover:text-white/80'
                }`}
              >
                {lang}
              </button>
            ))}
          </div>
        </div>

        {/* 3. Tarjeta alta `Automático` (`58px`, `radius 16px`, blanca si activa) */}
        <button
          type="button"
          onClick={() => {
            onResetAuto();
            onClose();
          }}
          className={`h-[58px] px-[14px] rounded-[16px] flex items-center gap-[12px] text-left active:scale-[0.96] transition-[background-color,transform] duration-150 cursor-pointer shrink-0 ${
            isAutoSelected
              ? 'bg-white/[0.92] text-black'
              : 'bg-white/[0.06] hover:bg-white/[0.11] text-white'
          }`}
        >
          <MochyIcon name="sparkles" size={17} />
          <span className="flex-1 text-[14px] font-bold">Automático</span>
          {isAutoSelected && <MochyIcon name="check" size={15} />}
        </button>

        {/* 4. Lista encapsulada de los 13 proveedores globales (`ROW_H = 42px`, `radius 16px`) */}
        <div className="max-h-[230px] overflow-y-auto no-scrollbar rounded-[16px] bg-white/[0.06] divide-y divide-white/[0.04]">
          {ORDERED_LYRICS_PROVIDERS.map((prov) => {
            const cand = candidateByProvider.get(prov.id);
            const hasResult = Boolean(cand);
            const isSelected =
              !isAutoSelected &&
              (preferredProvider === prov.id ||
                currentSource.toLowerCase() === prov.label.toLowerCase() ||
                currentSource.toLowerCase().includes(prov.id.toLowerCase()));

            const badge = cand
              ? cand.rank === 2
                ? 'Sílaba'
                : cand.rank === 1
                  ? 'Línea'
                  : 'Plano'
              : scanning
                ? '…'
                : 'Sin resultado';

            return (
              <button
                key={prov.id}
                type="button"
                disabled={!hasResult}
                onClick={() => {
                  if (!cand) return;
                  onSelectCandidate(cand);
                  onClose();
                }}
                className={`w-full h-[42px] px-[14px] flex items-center gap-[10px] text-left transition-colors ${
                  hasResult
                    ? 'hover:bg-white/[0.08] cursor-pointer'
                    : 'cursor-default'
                }`}
              >
                <span
                  className={`flex-1 min-w-0 text-[13.5px] font-medium truncate ${
                    hasResult || scanning ? 'text-white' : 'text-white/38'
                  }`}
                >
                  {prov.label}
                  {cand && (
                    <span className="ml-1.5 text-[10.5px] text-white/40 font-normal">
                      {cand.lineCount}
                    </span>
                  )}
                </span>

                <span
                  className={`px-[8px] py-[3px] rounded-full text-[11px] font-bold shrink-0 ${
                    cand && cand.rank >= 2
                      ? 'bg-white/[0.24] text-white'
                      : cand && cand.rank === 1
                        ? 'bg-white/[0.14] text-white/90'
                        : 'bg-white/[0.06] text-white/55'
                  }`}
                >
                  {badge}
                </span>

                <span className="w-[16px] h-[16px] flex items-center justify-center shrink-0 text-white">
                  {isSelected && <MochyIcon name="check" size={14} />}
                </span>
              </button>
            );
          })}
        </div>

        {/* 5. Pie: Creador de letras + Recargar (`ROW_H = 42px`, `radius 16px`) */}
        <div className="rounded-[16px] bg-white/[0.06] overflow-hidden divide-y divide-white/[0.05] shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenEditor();
            }}
            className="w-full h-[42px] px-[14px] flex items-center gap-[12px] text-[13.5px] font-medium text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <MochyIcon name="edit" size={15} className="text-white/75" />
            <span>Creador de letras</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onRetry();
              onClose();
            }}
            className="w-full h-[42px] px-[14px] flex items-center gap-[12px] text-[13.5px] font-medium text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <RefreshCw className="w-[14px] h-[14px] text-white/75" />
            <span>Recargar letras</span>
          </button>
        </div>
      </div>
    );
  }
);

MochyLyricsSourceMenu.displayName = 'MochyLyricsSourceMenu';
export default MochyLyricsSourceMenu;
