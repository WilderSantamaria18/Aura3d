import React from 'react';
import { Film, Loader2, Radio, Settings } from 'lucide-react';
import { MochyIcon } from './MochyIcons';
import type { MochyBackdropStyle, MochyPlayerLayout } from './mochyStore';

interface MochyPlayerSheetProps {
  hasTrack: boolean;
  hasAlbum: boolean;
  hasArtist: boolean;
  isFav: boolean;
  canShowVideo: boolean;
  showVideo: boolean;
  playerLayout: MochyPlayerLayout;
  backdropStyle: MochyBackdropStyle;
  rightPanelHidden: boolean;
  lyricsSource: string;
  sleepTimerMinutes: number;
  isSpotifySource?: boolean;
  mixingRadio?: boolean;
  onStartMixOrRadio?: () => void;
  onToggleFav: () => void;
  onToggleLayout: () => void;
  onToggleVideo: () => void;
  onGoToAlbum: () => void;
  onGoToArtist: () => void;
  onOpenLyricsMenu: () => void;
  onToggleBackdrop: () => void;
  onCycleSleepTimer: () => void;
  onToggleRightPanel: () => void;
  onOpenLyricsEditor: () => void;
  onOpenSettings?: () => void;
}

/**
 * MochyPlayerSheet — Copia 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/sheet.rs` (`fp-more`):
 *  - Ancho exacto `290px`, padding `10px`, gap `8px`, panel `radius 22px`.
 *  - Tarjetas grandes superiores (`CARD_H = 74px`, `radius 16px`): Me gusta, Square/Edge y Vídeo YT.
 *  - Grupos de filas encapsuladas (`ROW_H = 40px`, `radius 16px`) con los SVG oficiales de Mochy.
 */
export const MochyPlayerSheet: React.FC<MochyPlayerSheetProps> = React.memo(
  ({
    hasTrack,
    hasAlbum,
    hasArtist,
    isFav,
    canShowVideo,
    showVideo,
    playerLayout,
    backdropStyle,
    rightPanelHidden,
    lyricsSource,
    sleepTimerMinutes,
    isSpotifySource = false,
    mixingRadio = false,
    onStartMixOrRadio,
    onToggleFav,
    onToggleLayout,
    onToggleVideo,
    onGoToAlbum,
    onGoToArtist,
    onOpenLyricsMenu,
    onToggleBackdrop,
    onCycleSleepTimer,
    onToggleRightPanel,
    onOpenLyricsEditor,
    onOpenSettings,
  }) => {
    const isEdge = playerLayout === 'edge';

    return (
      <div
        role="menu"
        aria-label="Más opciones del reproductor"
        className="lg-fp-sheet absolute bottom-[48px] right-[46px] z-40 w-[290px] max-w-[calc(100vw-24px)] p-[10px] rounded-[22px] flex flex-col gap-[8px] text-white select-none"
      >
        {/* 1. Tarjetas grandes superiores (`CARD_H = 74px`, `radius 16px`) */}
        <div className={`grid gap-[8px] ${canShowVideo ? 'grid-cols-3' : 'grid-cols-2'}`}>
          <button
            type="button"
            role="menuitem"
            disabled={!hasTrack}
            onClick={onToggleFav}
            className={`h-[74px] px-[8px] rounded-[16px] flex flex-col items-center justify-center gap-[7px] active:scale-[0.95] transition-[background-color,transform] duration-150 cursor-pointer disabled:opacity-40 ${
              isFav
                ? 'bg-white/[0.92] text-black'
                : 'bg-white/[0.06] hover:bg-white/[0.12] text-white'
            }`}
          >
            <MochyIcon name={isFav ? 'heartFilled' : 'heart'} size={18} />
            <span className="text-[11.5px] font-bold leading-none">
              {isFav ? 'Guardada' : 'Me gusta'}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={onToggleLayout}
            className="h-[74px] px-[8px] rounded-[16px] bg-white/[0.06] hover:bg-white/[0.12] text-white flex flex-col items-center justify-center gap-[7px] active:scale-[0.95] transition-[background-color,transform] duration-150 cursor-pointer"
          >
            <MochyIcon name="grid" size={17} />
            <span className="text-[11.5px] font-bold leading-none">
              {isEdge ? 'Edge' : 'Square'}
            </span>
          </button>

          {canShowVideo && (
            <button
              type="button"
              role="menuitem"
              onClick={onToggleVideo}
              className={`h-[74px] px-[8px] rounded-[16px] flex flex-col items-center justify-center gap-[7px] active:scale-[0.95] transition-[background-color,transform] duration-150 cursor-pointer ${
                showVideo
                  ? 'bg-white/[0.92] text-black'
                  : 'bg-white/[0.06] hover:bg-white/[0.12] text-white'
              }`}
            >
              <Film className="w-[17px] h-[17px]" aria-hidden="true" />
              <span className="text-[11.5px] font-bold leading-none">Vídeo</span>
            </button>
          )}
        </div>

        {/* 2. Grupo de navegación y letras (`ROW_H = 40px`, `radius 16px`) */}
        <div className="rounded-[16px] bg-white/[0.06] overflow-hidden divide-y divide-white/[0.05]">
          {onStartMixOrRadio && (
            <button
              type="button"
              role="menuitem"
              disabled={!hasTrack || mixingRadio}
              onClick={onStartMixOrRadio}
              className="w-full h-[40px] px-[14px] flex items-center gap-[12px] text-[13.5px] font-medium text-white hover:bg-white/[0.08] transition-colors text-left cursor-pointer disabled:opacity-40"
            >
              {mixingRadio ? (
                <Loader2 className="w-[15px] h-[15px] text-white/75 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <Radio className="w-[15px] h-[15px] text-white/75 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{isSpotifySource ? 'Iniciar radio' : 'Mixear'}</span>
            </button>
          )}
          {hasAlbum && (
            <button
              type="button"
              role="menuitem"
              onClick={onGoToAlbum}
              className="w-full h-[40px] px-[14px] flex items-center gap-[12px] text-[13.5px] font-medium text-white hover:bg-white/[0.08] transition-colors text-left cursor-pointer"
            >
              <MochyIcon name="album" size={16} className="text-white/75 shrink-0" />
              <span className="truncate">Ver álbum</span>
            </button>
          )}

          {hasArtist && (
            <button
              type="button"
              role="menuitem"
              onClick={onGoToArtist}
              className="w-full h-[40px] px-[14px] flex items-center gap-[12px] text-[13.5px] font-medium text-white hover:bg-white/[0.08] transition-colors text-left cursor-pointer"
            >
              <MochyIcon name="artist" size={16} className="text-white/75 shrink-0" />
              <span className="truncate">Ir al artista</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            disabled={!hasTrack}
            onClick={onOpenLyricsMenu}
            className="w-full h-[40px] px-[14px] flex items-center justify-between gap-[10px] text-[13.5px] font-medium text-white hover:bg-white/[0.08] transition-colors text-left cursor-pointer disabled:opacity-40"
          >
            <span className="flex items-center gap-[12px] min-w-0">
              <MochyIcon name="lyrics" size={15} className="text-white/75 shrink-0" />
              <span className="truncate">Proveedor de letra</span>
            </span>
            <span className="text-[11.5px] font-semibold text-white/55 truncate max-w-[84px]">
              {lyricsSource || 'Auto'}
            </span>
          </button>
        </div>

        {/* 3. Grupo de escena, sueño y editor (`ROW_H = 40px`, `radius 16px`) */}
        <div className="rounded-[16px] bg-white/[0.06] overflow-hidden divide-y divide-white/[0.05]">
          <button
            type="button"
            role="menuitem"
            onClick={onToggleBackdrop}
            className="w-full h-[40px] px-[14px] flex items-center justify-between gap-[10px] text-[13.5px] font-medium text-white hover:bg-white/[0.08] transition-colors text-left cursor-pointer"
          >
            <span className="flex items-center gap-[12px]">
              <MochyIcon name="sparkles" size={15} className="text-white/75 shrink-0" />
              <span>Fondo</span>
            </span>
            <span className="text-[11.5px] font-semibold text-white/55">
              {backdropStyle === 'ambient' ? 'Ambient' : 'Warp'}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={onCycleSleepTimer}
            className="w-full h-[40px] px-[14px] flex items-center justify-between gap-[10px] text-[13.5px] font-medium text-white hover:bg-white/[0.08] transition-colors text-left cursor-pointer"
          >
            <span className="flex items-center gap-[12px]">
              <MochyIcon name="clock" size={15} className="text-white/75 shrink-0" />
              <span>Temporizador</span>
            </span>
            <span className="text-[11.5px] font-semibold text-white/55 tabular-nums">
              {sleepTimerMinutes > 0 ? `${sleepTimerMinutes}m` : 'Off'}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={onToggleRightPanel}
            className="w-full h-[40px] px-[14px] flex items-center gap-[12px] text-[13.5px] font-medium text-white hover:bg-white/[0.08] transition-colors text-left cursor-pointer"
          >
            <MochyIcon name="swap" size={15} className="text-white/75 shrink-0" />
            <span>{rightPanelHidden ? 'Mostrar letras' : 'Enfocar solo portada'}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            disabled={!hasTrack}
            onClick={onOpenLyricsEditor}
            className="w-full h-[40px] px-[14px] flex items-center gap-[12px] text-[13.5px] font-medium text-white hover:bg-white/[0.08] transition-colors text-left cursor-pointer disabled:opacity-40"
          >
            <MochyIcon name="edit" size={15} className="text-white/75 shrink-0" />
            <span>Creador de letras</span>
          </button>

          {onOpenSettings && (
            <button
              type="button"
              role="menuitem"
              onClick={onOpenSettings}
              className="w-full h-[40px] px-[14px] flex items-center gap-[12px] text-[13.5px] font-medium text-white hover:bg-white/[0.08] transition-colors text-left cursor-pointer"
            >
              <Settings className="w-[15px] h-[15px] text-white/75 shrink-0" aria-hidden="true" />
              <span>Ajustes</span>
            </button>
          )}
        </div>
      </div>
    );
  }
);

MochyPlayerSheet.displayName = 'MochyPlayerSheet';
export default MochyPlayerSheet;
