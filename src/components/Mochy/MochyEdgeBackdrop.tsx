import React from 'react';
import { MochyAnimatedCover } from './MochyAnimatedCover';
import { isLetterboxedYouTubeCover } from '../../utils/coverUrlUpgrade';

interface MochyEdgeBackdropProps {
  coverUrl: string;
  title?: string;
  artist?: string;
  album?: string;
  youtubeId?: string;
  animatedCoversEnabled: boolean;
  paused: boolean;
  tier: 'high' | 'medium' | 'eco';
  fullBleed?: boolean;
}

/**
 * MochyEdgeBackdrop — Copia 1:1 de `dissolve_column` + `draw_mirror` (`player.rs`):
 *  - `COVER_FRAC = 47.5%`, `DISSOLVE = 280px`, `sq = min(47.5vw, 74vh)`
 *  - Capa 1: `HorizontalCoverReflection` (`draw_mirror`) volteada horizontalmente desde `47.5% - 280px`
 *    desvaneciéndose hasta el `85%` del espacio restante.
 *  - Capa 2: Columna izquierda `47.5%` enmascarada a la derecha sobre `280px`:
 *      - Portada/Canvas nítida arriba (`sq`) con borde inferior suavizado (`overlap`).
 *      - Reflejo vertical difuminado (`blur 32px`, `scaleY(-1)`) debajo hasta el pie.
 *      - Blur progresivo inferior (`seam_h`) + sombra de legibilidad (`0 → black/56%`).
 *  - Capa 3: Banda de blur progresivo en la costura derecha + `PANEL_SHADE` (`rgba(0,0,0,0.28)`)
 *    sostenido sobre toda la columna derecha de letras.
 */
export const MochyEdgeBackdrop: React.FC<MochyEdgeBackdropProps> = React.memo(
  ({
    coverUrl,
    title,
    artist,
    album,
    youtubeId,
    animatedCoversEnabled,
    paused,
    tier,
    fullBleed = false,
  }) => {
    if (!coverUrl) return null;

    const needsCrop = isLetterboxedYouTubeCover(coverUrl);

    if (fullBleed) {
      return (
        <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
          {/* Modo Edge sin letras: portada centrada full-bleed con reflejo inferior difuminado */}
          <div className="absolute inset-0 overflow-hidden">
            <img
              src={coverUrl}
              alt=""
              referrerPolicy="no-referrer"
              decoding="async"
              className={`w-full h-full object-cover object-center blur-[38px] saturate-[1.2] opacity-65 ${
                needsCrop ? 'scale-[1.42]' : 'scale-[1.15]'
              }`}
            />
          </div>

          <div
            style={{
              WebkitMaskImage:
                'linear-gradient(to bottom, #000 0%, #000 68%, rgba(0,0,0,0.45) 86%, transparent 100%)',
              maskImage:
                'linear-gradient(to bottom, #000 0%, #000 68%, rgba(0,0,0,0.45) 86%, transparent 100%)',
            }}
            className="absolute top-0 left-1/2 -translate-x-1/2 h-[min(78vh,78vw)] w-[min(78vh,100vw)] overflow-hidden"
          >
            <MochyAnimatedCover
              stillUrl={coverUrl}
              title={title}
              artist={artist}
              album={album}
              youtubeId={youtubeId}
              enabled={animatedCoversEnabled}
              paused={paused}
              tier={tier}
              showFallbackIcon={false}
              className="w-full h-full"
            />
          </div>

          <div className="absolute inset-x-0 bottom-0 h-[42vh] bg-gradient-to-t from-black/72 via-black/32 to-transparent" />
        </div>
      );
    }

    return (
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
        {/* 1. Reflejo espejo horizontal (`draw_mirror` / HorizontalCoverReflection) */}
        <div
          style={{
            left: 'max(0px, calc(47.5% - 280px))',
            width: '47.5%',
            WebkitMaskImage:
              'linear-gradient(to right, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.34) 45%, transparent 85%)',
            maskImage:
              'linear-gradient(to right, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.34) 45%, transparent 85%)',
          }}
          className="hidden lg:block absolute inset-y-0 overflow-hidden opacity-70"
        >
          <img
            src={coverUrl}
            alt=""
            referrerPolicy="no-referrer"
            decoding="async"
            className={`w-full h-full object-cover object-center scale-x-[-1] blur-[26px] saturate-[1.15] ${
              needsCrop ? 'scale-y-[1.36] scale-x-[-1.36]' : 'scale-y-[1.08]'
            }`}
          />
        </div>

        {/* 2. Columna de portada `47.5%` disuelta sobre `DISSOLVE = 280px` */}
        <div
          style={{
            WebkitMaskImage:
              'linear-gradient(to right, #000 0%, #000 max(0px, calc(100% - 280px)), rgba(0,0,0,0.72) max(0px, calc(100% - 175px)), rgba(0,0,0,0.24) max(0px, calc(100% - 82px)), transparent 100%)',
            maskImage:
              'linear-gradient(to right, #000 0%, #000 max(0px, calc(100% - 280px)), rgba(0,0,0,0.72) max(0px, calc(100% - 175px)), rgba(0,0,0,0.24) max(0px, calc(100% - 82px)), transparent 100%)',
          }}
          className="absolute inset-y-0 left-0 w-full lg:w-[47.5%] overflow-hidden"
        >
          {/* Reflejo vertical difuminado debajo de la portada (`Layer::blur(32.0)`, uv invertido) */}
          <div className="absolute inset-x-0 bottom-0 top-[calc(min(100vw,70vh)-68px)] lg:top-[calc(min(max(47.5vw,66vh),82vh)-68px)] overflow-hidden">
            <img
              src={coverUrl}
              alt=""
              referrerPolicy="no-referrer"
              decoding="async"
              className={`w-full h-full object-cover object-bottom blur-[32px] saturate-[1.15] ${
                needsCrop ? 'scale-y-[-1.42] scale-x-[1.36]' : 'scale-y-[-1.15] scale-x-[1.08]'
              }`}
            />
          </div>

          {/* Portada nítida (o Canvas Apple Music/Tidal) siempre cuadrada o vertical para recortar barras laterales 16:9 */}
          <div
            style={{
              WebkitMaskImage:
                'linear-gradient(to bottom, #000 0%, #000 calc(100% - 76px), rgba(0,0,0,0.55) calc(100% - 34px), transparent 100%)',
              maskImage:
                'linear-gradient(to bottom, #000 0%, #000 calc(100% - 76px), rgba(0,0,0,0.55) calc(100% - 34px), transparent 100%)',
            }}
            className="relative w-full h-[min(100vw,70vh)] lg:h-[min(max(47.5vw,66vh),82vh)] overflow-hidden"
          >
            <MochyAnimatedCover
              stillUrl={coverUrl}
              title={title}
              artist={artist}
              album={album}
              youtubeId={youtubeId}
              enabled={animatedCoversEnabled}
              paused={paused}
              tier={tier}
              showFallbackIcon={false}
              className="w-full h-full"
            />
          </div>

          {/* Blur progresivo inferior sobre la costura (`seam_h`, desactivado en `eco`) */}
          <div
            style={{
              WebkitMaskImage:
                'linear-gradient(to bottom, transparent 0%, #000 62%, #000 100%)',
              maskImage:
                'linear-gradient(to bottom, transparent 0%, #000 62%, #000 100%)',
            }}
            className="mochy-edge-prog-blur absolute inset-x-0 bottom-0 top-[calc(min(100vw,70vh)-140px)] lg:top-[calc(min(max(47.5vw,66vh),82vh)-140px)]"
          />

          {/* Sombra inferior de legibilidad (`0 → black/56%`) */}
          <div className="absolute inset-x-0 bottom-0 top-[calc(min(100vw,70vh)-90px)] lg:top-[calc(min(max(47.5vw,66vh),82vh)-90px)] bg-gradient-to-b from-transparent via-black/28 to-black/[0.58]" />
        </div>

        {/* 3. Banda de blur progresivo en la costura derecha (`cw - DISSOLVE`) */}
        <div
          style={{
            left: 'max(0px, calc(47.5% - 280px))',
            width: '340px',
            WebkitMaskImage:
              'linear-gradient(to right, transparent 0%, #000 58%, #000 78%, transparent 100%)',
            maskImage:
              'linear-gradient(to right, transparent 0%, #000 58%, #000 78%, transparent 100%)',
          }}
          className="mochy-edge-seam-blur hidden lg:block absolute inset-y-0"
        />

        {/* 4. PANEL_SHADE + GLARE_SHADE desde `cw - 280px` sostenido sobre la columna de letras */}
        <div
          style={{
            left: 'max(0px, calc(47.5% - 280px))',
            right: 0,
            background:
              'linear-gradient(to right, transparent 0%, rgba(0, 0, 0, 0.28) 280px, rgba(0, 0, 0, 0.28) 100%)',
          }}
          className="hidden lg:block absolute inset-y-0"
        />
      </div>
    );
  }
);

MochyEdgeBackdrop.displayName = 'MochyEdgeBackdrop';
export default MochyEdgeBackdrop;
