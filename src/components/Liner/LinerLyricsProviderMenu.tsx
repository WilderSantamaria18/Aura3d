import React, { useEffect, useRef, useState } from 'react';
import { Check, Pencil, RefreshCw, Sparkles, X } from 'lucide-react';
import {
  ORDERED_LYRICS_PROVIDERS,
  type ComparableLyricsProvider,
  type LyricsSourceCandidate,
} from '../../services/lyrics/lyricsSourceComparator';

export interface LinerLyricsProviderMenuProps {
  currentSource: string;
  preferredProvider: string;
  lyricsOffset: number;
  deviceDelaySec: number;
  isSynced: boolean;
  trackKey: string;
  syncMode: 'auto' | 'line';
  romanize: boolean;
  translate: boolean;
  targetLang: 'es' | 'en' | 'pt';
  onSetSyncMode: (mode: 'auto' | 'line') => void;
  onToggleRomanize: () => void;
  onToggleTranslate: () => void;
  onSetTargetLang: (lang: 'es' | 'en' | 'pt') => void;
  probeSources: () => Promise<LyricsSourceCandidate[]>;
  onSelectCandidate: (candidate: LyricsSourceCandidate) => void;
  onResetAuto: () => void;
  onAdjustOffset: (deltaSec: number) => void;
  onResetOffset: () => void;
  onRetry: () => void;
  onOpenEditor: () => void;
  onClose: () => void;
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
 * LinerLyricsProviderMenu — Selector interactivo de proveedores de letras,
 * desfase (Timing Offset), modo sílaba/línea, romanización y traducción para Liner Minimal.
 */
export const LinerLyricsProviderMenu: React.FC<LinerLyricsProviderMenuProps> = React.memo(
  ({
    currentSource,
    preferredProvider,
    lyricsOffset,
    deviceDelaySec,
    isSynced,
    trackKey,
    syncMode,
    romanize,
    translate,
    targetLang,
    onSetSyncMode,
    onToggleRomanize,
    onToggleTranslate,
    onSetTargetLang,
    probeSources,
    onSelectCandidate,
    onResetAuto,
    onAdjustOffset,
    onResetOffset,
    onRetry,
    onOpenEditor,
    onClose,
  }) => {
    const panelRef = useRef<HTMLDivElement>(null);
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

    useEffect(() => {
      const onPointerDown = (ev: MouseEvent) => {
        if (panelRef.current && !panelRef.current.contains(ev.target as Node)) {
          onClose();
        }
      };
      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          ev.stopPropagation();
          onClose();
        }
      };
      document.addEventListener('mousedown', onPointerDown);
      document.addEventListener('keydown', onKeyDown);
      return () => {
        document.removeEventListener('mousedown', onPointerDown);
        document.removeEventListener('keydown', onKeyDown);
      };
    }, [onClose]);

    const scanning = scanState.key !== trackKey || !scanState.done;
    const candidates = scanState.key === trackKey ? scanState.candidates : [];
    const candidateByProvider = new Map<ComparableLyricsProvider, LyricsSourceCandidate>();
    for (const c of candidates) {
      candidateByProvider.set(c.provider, c);
    }

    const isAutoSelected = !preferredProvider || preferredProvider === 'auto';
    const offsetActive = Math.abs(lyricsOffset) >= 0.01;

    return (
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Proveedores y sincronía de letras"
        className="absolute top-[38px] left-1/2 -translate-x-1/2 z-[75] w-[316px] max-w-[calc(100vw-24px)] p-3 rounded-[16px] bg-[#121214]/95 backdrop-blur-xl border border-white/[0.10] shadow-[0_24px_64px_-12px_rgba(0,0,0,0.9)] flex flex-col gap-2 text-white select-none pointer-events-auto"
      >
        {/* Cabecera */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <div className="text-[13.5px] font-[700] leading-tight text-white">
              Proveedores de letras
            </div>
            <div className="text-[11px] text-white/55 truncate mt-0.5">
              {scanning
                ? 'Escaneando proveedores…'
                : `${candidates.length} disponibles · ${currentSource || 'Auto'}`}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar menú de proveedores"
            className="w-7 h-7 rounded-[8px] hover:bg-white/[0.08] inline-flex items-center justify-center text-white/55 hover:text-white cursor-pointer border-0 bg-transparent"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Desfase (Timing Offset) */}
        <div className="p-2.5 rounded-[12px] bg-white/[0.05] border border-white/[0.06] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[12px] font-[600] text-white">Desfase de letras</div>
              <div className="text-[10px] text-white/45">
                − retrasa · + adelanta
                {Math.abs(deviceDelaySec) >= 0.01
                  ? ` · Salida ${formatOffsetLabel(deviceDelaySec)}`
                  : ''}
              </div>
            </div>
            <button
              type="button"
              disabled={!isSynced}
              onClick={onResetOffset}
              title="Restablecer desfase a 0.0s"
              className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-[700] tabular-nums border-0 cursor-pointer transition-colors disabled:opacity-40 ${
                offsetActive
                  ? 'bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)]'
                  : 'bg-white/[0.09] text-white/70 hover:text-white'
              }`}
            >
              {formatOffsetLabel(lyricsOffset)}
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {OFFSET_STEPS.map((step) => (
              <button
                key={step.label}
                type="button"
                disabled={!isSynced}
                title={step.title}
                onClick={() => onAdjustOffset(step.delta)}
                className="h-[28px] rounded-[8px] bg-white/[0.08] hover:bg-white/[0.16] text-[11px] font-mono font-[600] text-white border-0 cursor-pointer transition-colors disabled:opacity-35"
              >
                {step.label}
              </button>
            ))}
          </div>
        </div>

        {/* Modo Sílaba × Sílaba / Línea × Línea + Romanizar / Traducir */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-[10px] bg-white/[0.05]">
          <button
            type="button"
            onClick={() => onSetSyncMode('auto')}
            className={`h-[26px] rounded-[7px] text-[11.5px] font-[600] border-0 cursor-pointer transition-colors ${
              syncMode === 'auto'
                ? 'bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)]'
                : 'bg-transparent text-white/65 hover:text-white'
            }`}
          >
            Sílaba × Sílaba
          </button>
          <button
            type="button"
            onClick={() => onSetSyncMode('line')}
            className={`h-[26px] rounded-[7px] text-[11.5px] font-[600] border-0 cursor-pointer transition-colors ${
              syncMode === 'line'
                ? 'bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)]'
                : 'bg-transparent text-white/65 hover:text-white'
            }`}
          >
            Línea × Línea
          </button>
        </div>

        <div className="px-2 py-1.5 rounded-[10px] bg-white/[0.05] flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={onToggleRomanize}
            className={`h-[24px] px-2.5 rounded-full text-[11px] font-[600] border-0 cursor-pointer transition-colors ${
              romanize
                ? 'bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)]'
                : 'bg-white/[0.08] text-white/70 hover:text-white'
            }`}
          >
            Romanizar
          </button>
          <button
            type="button"
            onClick={onToggleTranslate}
            className={`h-[24px] px-2.5 rounded-full text-[11px] font-[600] border-0 cursor-pointer transition-colors ${
              translate
                ? 'bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)]'
                : 'bg-white/[0.08] text-white/70 hover:text-white'
            }`}
          >
            Traducir
          </button>
          <div className="flex items-center gap-0.5">
            {(['es', 'en', 'pt'] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => {
                  onSetTargetLang(lang);
                  if (!translate) onToggleTranslate();
                }}
                className={`h-[22px] px-1.5 rounded-[6px] text-[10px] font-[700] uppercase border-0 cursor-pointer transition-colors ${
                  translate && targetLang === lang
                    ? 'bg-white/[0.20] text-white'
                    : 'bg-transparent text-white/45 hover:text-white/80'
                }`}
              >
                {lang}
              </button>
            ))}
          </div>
        </div>

        {/* Opción Automático */}
        <button
          type="button"
          onClick={() => {
            onResetAuto();
            onClose();
          }}
          className={`h-[38px] px-3 rounded-[10px] flex items-center gap-2 text-left border-0 cursor-pointer transition-colors ${
            isAutoSelected
              ? 'bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)]'
              : 'bg-white/[0.06] hover:bg-white/[0.12] text-white'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1 text-[12.5px] font-[700]">Automático (mejor fuente)</span>
          {isAutoSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
        </button>

        {/* Lista de proveedores escaneados */}
        <div className="max-h-[210px] overflow-y-auto rounded-[12px] bg-white/[0.04] divide-y divide-white/[0.04]">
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
                className={`w-full h-[36px] px-3 flex items-center gap-2 text-left border-0 bg-transparent transition-colors ${
                  hasResult ? 'hover:bg-white/[0.08] cursor-pointer' : 'cursor-default'
                }`}
              >
                <span
                  className={`flex-1 min-w-0 text-[12.5px] font-[500] truncate ${
                    hasResult || scanning ? 'text-white' : 'text-white/35'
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
                  className={`px-2 py-0.5 rounded-full text-[10px] font-[700] shrink-0 ${
                    cand && cand.rank >= 2
                      ? 'bg-[var(--liner-btn-primary-bg,#dcf4ca)]/20 text-[var(--liner-accent-brand,#dcf4ca)]'
                      : cand && cand.rank === 1
                        ? 'bg-white/[0.15] text-white'
                        : 'bg-white/[0.05] text-white/45'
                  }`}
                >
                  {badge}
                </span>
                <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 text-[var(--liner-accent-brand,#dcf4ca)]">
                  {isSelected && <Check className="w-3.5 h-3.5" />}
                </span>
              </button>
            );
          })}
        </div>

        {/* Pie de acciones */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              onRetry();
              onClose();
            }}
            className="h-[32px] rounded-[9px] bg-white/[0.07] hover:bg-white/[0.13] text-[12px] font-[600] text-white inline-flex items-center justify-center gap-1.5 border-0 cursor-pointer transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Recargar</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenEditor();
            }}
            className="h-[32px] rounded-[9px] bg-white/[0.07] hover:bg-white/[0.13] text-[12px] font-[600] text-white inline-flex items-center justify-center gap-1.5 border-0 cursor-pointer transition-colors"
          >
            <Pencil className="w-3 h-3" />
            <span>Editor sync</span>
          </button>
        </div>
      </div>
    );
  }
);

LinerLyricsProviderMenu.displayName = 'LinerLyricsProviderMenu';
export default LinerLyricsProviderMenu;
