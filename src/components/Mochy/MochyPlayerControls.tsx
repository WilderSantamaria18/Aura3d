import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MochyIcon, type MochyIconName } from './MochyIcons';
import { formatClock } from '../../hooks/usePlaybackLoop';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * MochyCornerDisc — Copia 1:1 de `top_disc` y `corner_buttons::disc` en `player.rs`:
 * Disco esmerilado `36×36 px` (`radius 18 px`), borde `1 px`, rebote `0.92` al pulsar.
 */
export const MochyCornerDisc: React.FC<{
  icon: MochyIconName;
  active?: boolean;
  ariaLabel: string;
  title?: string;
  ariaHasPopup?: 'menu' | 'dialog';
  ariaExpanded?: boolean;
  onClick: () => void;
}> = React.memo(({ icon, active = false, ariaLabel, title, ariaHasPopup, ariaExpanded, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    data-active={active ? 'true' : undefined}
    aria-label={ariaLabel}
    aria-haspopup={ariaHasPopup}
    aria-expanded={ariaExpanded}
    title={title || ariaLabel}
    className="mochy-corner-disc w-[36px] h-[36px] rounded-full shrink-0 flex items-center justify-center active:scale-[0.92] cursor-pointer"
  >
    <MochyIcon name={icon} size={15} />
  </button>
));
MochyCornerDisc.displayName = 'MochyCornerDisc';

/**
 * MochyVerticalVolumePill — Copia 1:1 de `native/src/shell/volume.rs`:
 * Disco `36×36 px` que se despliega suavemente hacia arriba hasta `36×168 px` (`0.34 s` iOS curve)
 * al tocar o arrastrar, mostrando el porcentaje `15 px bold white/70%` a su izquierda y
 * plegándose automáticamente tras `2.2 s` (`FOLD_AFTER`) sin interacción.
 */
export const MochyVerticalVolumePill: React.FC<{
  volume: number;
  isMuted: boolean;
  onChangeVolume: (next: number) => void;
  onOpenChange?: (open: boolean) => void;
}> = React.memo(({ volume, isMuted, onChangeVolume, onOpenChange }) => {
  const level = isMuted ? 0 : clamp01(volume);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const pillRef = useRef<HTMLDivElement>(null);
  const foldTimerRef = useRef<number | null>(null);
  const nudgeOriginRef = useRef<{ y: number; vol: number } | null>(null);

  const scheduleFold = useCallback(() => {
    if (foldTimerRef.current) window.clearTimeout(foldTimerRef.current);
    foldTimerRef.current = window.setTimeout(() => {
      setOpen(false);
      onOpenChange?.(false);
    }, 2200);
  }, [onOpenChange]);

  useEffect(() => {
    return () => {
      if (foldTimerRef.current) window.clearTimeout(foldTimerRef.current);
    };
  }, []);

  const updateFromClientY = useCallback(
    (clientY: number) => {
      const el = pillRef.current;
      if (!el) return;
      const nudge = nudgeOriginRef.current;
      if (nudge) {
        const delta = (nudge.y - clientY) / 132;
        onChangeVolume(clamp01(nudge.vol + delta));
        return;
      }
      const rect = el.getBoundingClientRect();
      const ratio = clamp01((rect.bottom - clientY) / Math.max(1, rect.height));
      onChangeVolume(ratio);
    },
    [onChangeVolume]
  );

  const pct = Math.round(level * 100);
  const speakerIcon: MochyIconName = level <= 0.001 ? 'mute' : 'volume';

  return (
    <div
      onMouseEnter={() => {
        if (open) scheduleFold();
      }}
      className="flex items-center gap-[10px]"
    >
      <span
        aria-live="polite"
        className={`text-[15px] font-bold text-white/70 tabular-nums transition-opacity duration-200 pointer-events-none ${
          open ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {pct}%
      </span>

      <div
        ref={pillRef}
        role="slider"
        tabIndex={0}
        aria-label="Volumen"
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          if (foldTimerRef.current) window.clearTimeout(foldTimerRef.current);
          if (!open) {
            nudgeOriginRef.current = { y: e.clientY, vol: level };
            setOpen(true);
            onOpenChange?.(true);
          } else {
            nudgeOriginRef.current = null;
            updateFromClientY(e.clientY);
          }
          setDragging(true);
        }}
        onPointerMove={(e) => {
          if (!dragging) return;
          updateFromClientY(e.clientY);
        }}
        onPointerUp={() => {
          setDragging(false);
          nudgeOriginRef.current = null;
          scheduleFold();
        }}
        onPointerCancel={() => {
          setDragging(false);
          nudgeOriginRef.current = null;
          scheduleFold();
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
            onOpenChange?.(true);
            onChangeVolume(clamp01(level + 0.05));
            scheduleFold();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            onOpenChange?.(true);
            onChangeVolume(clamp01(level - 0.05));
            scheduleFold();
          }
        }}
        style={{ height: open ? '168px' : '36px' }}
        className={`mochy-corner-disc relative w-[36px] rounded-[18px] overflow-hidden shrink-0 cursor-pointer touch-none transition-[height,background-color,border-color] duration-[340ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          !open ? 'active:scale-[0.92]' : ''
        }`}
      >
        {/* Relleno vertical translúcido desde abajo (`white/30%` -> `white/50%` al arrastrar) */}
        <div
          aria-hidden="true"
          style={{
            height: `${pct}%`,
            opacity: open ? 1 : 0,
          }}
          className={`absolute inset-x-0 bottom-0 pointer-events-none transition-[opacity,background-color] duration-200 ${
            dragging ? 'bg-white/50' : 'bg-white/30'
          }`}
        />

        {/* Icono de altavoz en la base que se desvanece al abrirse el slider */}
        <div
          aria-hidden="true"
          className={`absolute inset-x-0 bottom-0 h-[36px] flex items-center justify-center text-white pointer-events-none transition-opacity duration-200 ${
            open ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <MochyIcon name={speakerIcon} size={15} />
        </div>
      </div>
    </div>
  );
});
MochyVerticalVolumePill.displayName = 'MochyVerticalVolumePill';

/**
 * MochyTransportRow — Copia 1:1 de `transport_row`, `round_button` y `mode_pill_button` en `player.rs`:
 *  - `[Shuffle 38px] [Prev 44px] [Play/Pause 54px transparente] [Next 44px] [Repeat 38px]`
 *  - Gap `18px`, sin disco blanco sólido en Play, rebote `1.05/0.90` y punto `4×4px` en modos activos.
 */
export const MochyTransportRow: React.FC<{
  isPlaying: boolean;
  isShuffled: boolean;
  repeatMode: 'off' | 'all' | 'one';
  onToggleShuffle: () => void;
  onPrev: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onCycleRepeat: () => void;
  className?: string;
}> = React.memo(
  ({
    isPlaying,
    isShuffled,
    repeatMode,
    onToggleShuffle,
    onPrev,
    onTogglePlay,
    onNext,
    onCycleRepeat,
    className = '',
  }) => (
    <div className={`flex items-center justify-center gap-[18px] ${className}`}>
      {/* Shuffle (`mode_pill_button`: 38×38, white/56% -> 100%, dot 4×4 bottom 3px) */}
      <button
        type="button"
        onClick={onToggleShuffle}
        aria-pressed={isShuffled}
        aria-label="Aleatorio"
        className={`relative w-[38px] h-[38px] rounded-full shrink-0 flex items-center justify-center hover:bg-white/[0.11] hover:scale-[1.08] active:scale-[0.88] transition-[transform,background-color,color] duration-150 cursor-pointer ${
          isShuffled ? 'text-white' : 'text-white/[0.56] hover:text-white/[0.98]'
        }`}
      >
        <MochyIcon name="shuffle" size={17} />
        {isShuffled && (
          <span
            aria-hidden="true"
            className="absolute bottom-[3px] left-[17px] w-[4px] h-[4px] rounded-full bg-white"
          />
        )}
      </button>

      {/* Previous (`round_button`: 44×44, 24×17 glyph) */}
      <button
        type="button"
        onClick={onPrev}
        aria-label="Anterior"
        className="w-[44px] h-[44px] rounded-full shrink-0 flex items-center justify-center text-white hover:bg-white/[0.13] hover:scale-[1.05] active:scale-[0.90] transition-[transform,background-color] duration-150 cursor-pointer"
      >
        <MochyIcon name="prev" width={24} height={17} />
      </button>

      {/* Play / Pause (`round_button`: 54×54 transparente, 20×24 glyph) */}
      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
        className="w-[54px] h-[54px] rounded-full shrink-0 flex items-center justify-center text-white hover:bg-white/[0.13] hover:scale-[1.05] active:scale-[0.90] transition-[transform,background-color] duration-150 cursor-pointer"
      >
        <MochyIcon
          name={isPlaying ? 'pause' : 'play'}
          width={20}
          height={24}
          className={isPlaying ? '' : 'translate-x-[1.5px]'}
        />
      </button>

      {/* Next (`round_button`: 44×44, 24×17 glyph) */}
      <button
        type="button"
        onClick={onNext}
        aria-label="Siguiente"
        className="w-[44px] h-[44px] rounded-full shrink-0 flex items-center justify-center text-white hover:bg-white/[0.13] hover:scale-[1.05] active:scale-[0.90] transition-[transform,background-color] duration-150 cursor-pointer"
      >
        <MochyIcon name="next" width={24} height={17} />
      </button>

      {/* Repeat (`mode_pill_button`: 38×38) */}
      <button
        type="button"
        onClick={onCycleRepeat}
        aria-pressed={repeatMode !== 'off'}
        aria-label="Repetir"
        className={`relative w-[38px] h-[38px] rounded-full shrink-0 flex items-center justify-center hover:bg-white/[0.11] hover:scale-[1.08] active:scale-[0.88] transition-[transform,background-color,color] duration-150 cursor-pointer ${
          repeatMode !== 'off' ? 'text-white' : 'text-white/[0.56] hover:text-white/[0.98]'
        }`}
      >
        <MochyIcon name={repeatMode === 'one' ? 'repeatOne' : 'repeat'} size={17} />
        {repeatMode !== 'off' && (
          <span
            aria-hidden="true"
            className="absolute bottom-[3px] left-[17px] w-[4px] h-[4px] rounded-full bg-white"
          />
        )}
      </button>
    </div>
  )
);
MochyTransportRow.displayName = 'MochyTransportRow';

/**
 * MochySeekLine — Copia 1:1 de `seek_line` en `player.rs` (`h 16px`, pista `4px -> 6px`, `white/28%`).
 */
export const MochySeekLine: React.FC<{
  seekBarRef: React.RefObject<HTMLDivElement | null>;
  seekFillRef: React.RefObject<HTMLDivElement | null>;
  effectiveDuration: number;
  isSeeking: boolean;
  disabled?: boolean;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  className?: string;
}> = React.memo(
  ({
    seekBarRef,
    seekFillRef,
    effectiveDuration,
    isSeeking,
    disabled,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    className = '',
  }) => (
    <div
      ref={seekBarRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Posición de reproducción"
      aria-valuemin={0}
      aria-valuemax={Math.round(effectiveDuration)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className={`group relative h-[16px] w-full flex items-center cursor-pointer touch-none ${className}`}
    >
      <div
        className={`w-full rounded-full bg-white/[0.28] overflow-hidden transition-[height] duration-150 ${
          isSeeking ? 'h-[6px]' : 'h-[4px] group-hover:h-[6px]'
        }`}
      >
        <div
          ref={seekFillRef}
          className="h-full w-full origin-left rounded-full bg-white"
          style={{ transform: 'scaleX(0)' }}
        />
      </div>
    </div>
  )
);
MochySeekLine.displayName = 'MochySeekLine';

/**
 * MochyTimeRow — Copia 1:1 de `time_row` en `player.rs` (`12.5px`, `white/72%`, tabular).
 */
export const MochyTimeRow: React.FC<{
  posLabelRef: React.RefObject<HTMLSpanElement | null>;
  effectiveDuration: number;
  className?: string;
}> = React.memo(({ posLabelRef, effectiveDuration, className = '' }) => (
  <div
    className={`flex items-center justify-between text-[12.5px] font-medium text-white/[0.72] tabular-nums leading-none ${className}`}
  >
    <span ref={posLabelRef}>0:00</span>
    <span>{formatClock(effectiveDuration)}</span>
  </div>
));
MochyTimeRow.displayName = 'MochyTimeRow';

/**
 * MochyTopCornerBar — Copia 1:1 de la esquina superior izquierda en `player.rs` (`24px, 24px`, gap `10px`).
 * En pantalla completa OS inactiva se oculta por completo (`opacity: 0`); en ventana atenúa a `0.28`.
 */
export const MochyTopCornerBar: React.FC<{
  visible: boolean;
  hideCompletely?: boolean;
  isOsFullscreen: boolean;
  onClose: () => void;
  onToggleFullscreen: () => void;
}> = React.memo(({ visible, hideCompletely = false, isOsFullscreen, onClose, onToggleFullscreen }) => {
  const hiddenFull = !visible && hideCompletely;
  return (
    <div
      style={{ opacity: visible ? 1 : hiddenFull ? 0 : 0.28 }}
      className={`fixed top-[24px] left-[24px] z-30 isolate will-change-[opacity] mochy-fade-wrap flex items-center gap-[10px] transition-opacity ${
        visible ? 'duration-[240ms]' : 'duration-[450ms]'
      } ease-out hover:!opacity-100 focus-within:!opacity-100 ${
        hiddenFull ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
    >
      <MochyCornerDisc icon="close" ariaLabel="Cerrar reproductor completo" title="Cerrar (Esc)" onClick={onClose} />
      <MochyCornerDisc
        icon="expand"
        active={isOsFullscreen}
        ariaLabel={isOsFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
        onClick={onToggleFullscreen}
      />
    </div>
  );
});
MochyTopCornerBar.displayName = 'MochyTopCornerBar';

/**
 * MochyBottomCornerStack — Copia 1:1 de `corner_buttons` en `player.rs`:
 * Columna vertical fija abajo a la derecha (`right: 24px`, `bottom: 24px`, gap `10px`).
 * En pantalla completa OS inactiva se oculta por completo (`opacity: 0`).
 */
export const MochyBottomCornerStack: React.FC<{
  visible: boolean;
  hideCompletely?: boolean;
  sleepTimerMinutes: number;
  volume: number;
  isMuted: boolean;
  lyricsMenuOpen: boolean;
  moreMenuOpen: boolean;
  queueOpen: boolean;
  onChangeVolume: (next: number) => void;
  onVolumeOpenChange?: (open: boolean) => void;
  onToggleLyricsMenu: () => void;
  onToggleMoreMenu: () => void;
  onToggleQueue: () => void;
  onClearSleep?: () => void;
  children?: React.ReactNode;
}> = React.memo(
  ({
    visible,
    hideCompletely = false,
    sleepTimerMinutes,
    volume,
    isMuted,
    lyricsMenuOpen,
    moreMenuOpen,
    queueOpen,
    onChangeVolume,
    onVolumeOpenChange,
    onToggleLyricsMenu,
    onToggleMoreMenu,
    onToggleQueue,
    onClearSleep,
    children,
  }) => {
    const hiddenFull = !visible && hideCompletely;
    return (
      <div
        style={{ opacity: visible ? 1 : hiddenFull ? 0 : 0.28 }}
        className={`fixed bottom-[24px] right-[24px] z-30 isolate will-change-[opacity] mochy-fade-wrap flex flex-col items-end justify-end gap-[10px] transition-opacity ${
          visible ? 'duration-[240ms]' : 'duration-[450ms]'
        } ease-out hover:!opacity-100 focus-within:!opacity-100 ${
          hiddenFull ? 'pointer-events-none' : 'pointer-events-auto'
        }`}
      >
      {/* Hojas flotantes ancladas (`lyrics_menu.rs` / `sheet.rs`) */}
      {children}

      {sleepTimerMinutes > 0 && (
        <button
          type="button"
          onClick={onClearSleep}
          title="Temporizador de sueño activo (clic para desactivar)"
          className="h-[30px] px-[11px] rounded-full bg-white/20 hover:bg-white/32 text-[12px] font-bold text-white flex items-center gap-[6px] transition-colors cursor-pointer"
        >
          <MochyIcon name="clock" size={13} />
          <span className="tabular-nums">{sleepTimerMinutes}m</span>
        </button>
      )}

      <MochyVerticalVolumePill
        volume={volume}
        isMuted={isMuted}
        onChangeVolume={onChangeVolume}
        onOpenChange={onVolumeOpenChange}
      />

      <MochyCornerDisc
        icon="lyrics"
        active={lyricsMenuOpen}
        ariaLabel="Fuentes y sincronía de letras"
        ariaHasPopup="dialog"
        ariaExpanded={lyricsMenuOpen}
        onClick={onToggleLyricsMenu}
      />

      <MochyCornerDisc
        icon="more"
        active={moreMenuOpen}
        ariaLabel="Más opciones"
        ariaHasPopup="menu"
        ariaExpanded={moreMenuOpen}
        onClick={onToggleMoreMenu}
      />

      <div className="flex items-center gap-[10px]">
        <span className="text-[15px] font-bold text-white/70 pointer-events-none select-none">
          Queue
        </span>
        <MochyCornerDisc
          icon="queue"
          active={queueOpen}
          ariaLabel="Cola de reproducción"
          onClick={onToggleQueue}
        />
      </div>
    </div>
    );
  }
);
MochyBottomCornerStack.displayName = 'MochyBottomCornerStack';
