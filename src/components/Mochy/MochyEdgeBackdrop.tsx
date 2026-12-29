import React, { useCallback, useEffect, useState } from 'react';
import { MochyAnimatedCover } from './MochyAnimatedCover';
import { getFallbackCoverUrl, isLetterboxedYouTubeCover } from '../../utils/coverUrlUpgrade';

interface MochyEdgeBackdropProps {
  coverUrl: string;
  title?: string;
  artist?: string;
  album?: string;
  youtubeId?: string;
  spotifyId?: string;
  animatedCoversEnabled: boolean;
  paused: boolean;
  tier: 'high' | 'medium' | 'eco';
  fullBleed?: boolean;
  isSpotify?: boolean;
}

const GPU_LAYER_STYLE: React.CSSProperties = {
  transform: 'translateZ(0)',
  backfaceVisibility: 'hidden',
};

/** Curva S suave (equivalente a `Mask::linear(...).eased()` en `Mochy-Desktop/native/src/shell/player.rs`) */
const RIGHT_DISSOLVE_MASK =
  'linear-gradient(to right, #000 0%, #000 max(0px, calc(100% - 280px)), rgba(0,0,0,0.92) max(0px, calc(100% - 236px)), rgba(0,0,0,0.72) max(0px, calc(100% - 180px)), rgba(0,0,0,0.42) max(0px, calc(100% - 122px)), rgba(0,0,0,0.16) max(0px, calc(100% - 62px)), rgba(0,0,0,0.03) max(0px, calc(100% - 18px)), transparent 100%)';

const BOTTOM_COVER_MASK =
  'linear-gradient(to bottom, #000 0%, #000 calc(100% - 88px), rgba(0,0,0,0.88) calc(100% - 68px), rgba(0,0,0,0.62) calc(100% - 48px), rgba(0,0,0,0.28) calc(100% - 26px), rgba(0,0,0,0.08) calc(100% - 10px), transparent 100%)';

const MIRROR_HORIZONTAL_MASK =
  'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.46) 28%, rgba(0,0,0,0.20) 62%, transparent 100%)';

const BOTTOM_PROG_BLUR_MASK =
  'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.22) 28%, rgba(0,0,0,0.68) 62%, #000 84%, #000 100%)';

const RIGHT_SEAM_BLUR_MASK =
  'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 36%, rgba(0,0,0,0.82) 64%, rgba(0,0,0,0.35) 84%, transparent 100%)';

/**
 * MochyEdgeBackdrop — Copia 1:1 de `dissolve_column` + `draw_mirror` (`player.rs`) sin `backdrop-filter`
 * anidado dentro de `mask-image` (causante del parpadeo negro inferior en el compositor GPU de Chromium).
 */
export const MochyEdgeBackdrop: React.FC<MochyEdgeBackdropProps> = React.memo(
  ({
    coverUrl,
    title,
    artist,
    album,
    youtubeId,
    spotifyId,
    animatedCoversEnabled,
    paused,
    tier,
    fullBleed = false,
    isSpotify = false,
  }) => {
    const [resolvedUrl, setResolvedUrl] = useState(coverUrl);
    const [coverBroken, setCoverBroken] = useState(false);

    useEffect(() => {
      setResolvedUrl(coverUrl);
      setCoverBroken(false);
    }, [coverUrl]);

    const handleImgError = useCallback(() => {
      const next = getFallbackCoverUrl(resolvedUrl, youtubeId);
      if (next && next !== resolvedUrl) {
        setResolvedUrl(next);
      } else {
        setCoverBroken(true);
      }
    }, [resolvedUrl, youtubeId]);

    if (!coverUrl || coverBroken) {
      return (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-zinc-900 via-neutral-950 to-black pointer-events-none"
        />
      );
    }

    const activeCover = resolvedUrl || coverUrl;
    const needsCrop = !isSpotify && isLetterboxedYouTubeCover(activeCover);
    const isEco = tier === 'eco';

    if (fullBleed) {
      return (
        <div
          aria-hidden="true"
          style={GPU_LAYER_STYLE}
          className="absolute inset-0 overflow-hidden pointer-events-none"
        >
          {/* Modo Edge sin letras: portada centrada full-bleed con reflejo inferior difuminado */}
          <div className="absolute -inset-[28px] overflow-hidden">
            <img
              src={activeCover}
              alt=""
              referrerPolicy="no-referrer"
              decoding="async"
              onError={handleImgError}
              style={GPU_LAYER_STYLE}
              className={`w-full h-full object-cover object-center blur-[38px] saturate-[1.2] opacity-65 ${
                needsCrop ? 'scale-[1.42]' : 'scale-[1.12]'
              }`}
            />
          </div>

          <div
            style={{
              ...GPU_LAYER_STYLE,
              WebkitMaskImage:
                'linear-gradient(to bottom, #000 0%, #000 68%, rgba(0,0,0,0.68) 80%, rgba(0,0,0,0.28) 91%, transparent 100%)',
              maskImage:
                'linear-gradient(to bottom, #000 0%, #000 68%, rgba(0,0,0,0.68) 80%, rgba(0,0,0,0.28) 91%, transparent 100%)',
            }}
            className="absolute top-0 left-1/2 -translate-x-1/2 h-[min(78vh,78vw)] w-[min(78vh,100vw)] overflow-hidden"
          >
            <MochyAnimatedCover
              stillUrl={activeCover}
              title={title}
              artist={artist}
              album={album}
              youtubeId={youtubeId}
              spotifyId={spotifyId}
              platform={isSpotify ? 'spotify' : 'youtube'}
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
      <div
        aria-hidden="true"
        style={GPU_LAYER_STYLE}
        className="absolute inset-0 overflow-hidden pointer-events-none"
      >
        {/* 1. Reflejo espejo horizontal (`draw_mirror`) — arranca en transparent 0% sin escalón vertical */}
        <div
          style={{
            ...GPU_LAYER_STYLE,
            left: 'max(0px, calc(47.5% - 280px))',
            width: '47.5%',
            WebkitMaskImage: MIRROR_HORIZONTAL_MASK,
            maskImage: MIRROR_HORIZONTAL_MASK,
          }}
          className="hidden lg:block absolute inset-y-0 overflow-hidden opacity-70"
        >
          <div className="absolute -inset-[28px]">
            <img
              src={activeCover}
              alt=""
              referrerPolicy="no-referrer"
              decoding="async"
              onError={handleImgError}
              style={GPU_LAYER_STYLE}
              className={`w-full h-full object-cover object-center scale-x-[-1] blur-[32px] saturate-[1.15] ${
                needsCrop ? 'scale-y-[1.33] scale-x-[-1.33]' : ''
              }`}
            />
          </div>
        </div>

        {/* 2. Columna de portada `47.5%` disuelta con curva S sobre `DISSOLVE = 280px` */}
        <div
          style={{
            ...GPU_LAYER_STYLE,
            WebkitMaskImage: RIGHT_DISSOLVE_MASK,
            maskImage: RIGHT_DISSOLVE_MASK,
          }}
          className="absolute inset-y-0 left-0 w-full lg:w-[47.5%] overflow-hidden"
        >
          {/* Reflejo vertical difuminado debajo de la portada (`Layer::blur(34.0)`, uv invertido + overscan) */}
          <div className="absolute inset-x-0 bottom-0 top-[calc(min(100vw,70vh)-88px)] lg:top-[calc(min(47.5vw,74vh)-88px)] overflow-hidden">
            <div className="absolute -inset-[32px]">
              <img
                src={activeCover}
                alt=""
                referrerPolicy="no-referrer"
                decoding="async"
                onError={handleImgError}
                style={GPU_LAYER_STYLE}
                className={`w-full h-full object-cover object-bottom blur-[34px] saturate-[1.15] ${
                  needsCrop ? 'scale-y-[-1.33] scale-x-[1.33]' : 'scale-y-[-1]'
                }`}
              />
            </div>
          </div>

          {/* Portada nítida 1:1 con Mochy (`player.rs`: `cw = 47.5vw`, `sq = min(cw, 74vh)`), curva S en los últimos 88px */}
          <div
            style={{
              ...GPU_LAYER_STYLE,
              WebkitMaskImage: BOTTOM_COVER_MASK,
              maskImage: BOTTOM_COVER_MASK,
            }}
            className="relative w-full h-[min(100vw,70vh)] lg:h-[min(47.5vw,74vh)] overflow-hidden"
          >
            <MochyAnimatedCover
              stillUrl={activeCover}
              title={title}
              artist={artist}
              album={album}
              youtubeId={youtubeId}
              spotifyId={spotifyId}
              platform={isSpotify ? 'spotify' : 'youtube'}
              enabled={animatedCoversEnabled}
              paused={paused}
              tier={tier}
              showFallbackIcon={false}
              className="w-full h-full"
            />
          </div>

          {/* Blur progresivo inferior SIN backdrop-filter (copia pre-difuminada con overscan + máscara S-curve) */}
          {!isEco && (
            <div
              style={{
                ...GPU_LAYER_STYLE,
                WebkitMaskImage: BOTTOM_PROG_BLUR_MASK,
                maskImage: BOTTOM_PROG_BLUR_MASK,
              }}
              className="absolute inset-x-0 bottom-0 top-[calc(min(100vw,70vh)-170px)] lg:top-[calc(min(47.5vw,74vh)-170px)] overflow-hidden"
            >
              <div className="absolute -inset-[32px]">
                <img
                  src={activeCover}
                  alt=""
                  referrerPolicy="no-referrer"
                  decoding="async"
                  onError={handleImgError}
                  style={GPU_LAYER_STYLE}
                  className={`w-full h-full object-cover object-bottom blur-[36px] saturate-[1.12] opacity-85 ${
                    needsCrop ? 'scale-[1.33]' : ''
                  }`}
                />
              </div>
            </div>
          )}

          {/* Sombra inferior de legibilidad (`foot`: 0 → black/56% multi-stop) */}
          <div
            style={{
              ...GPU_LAYER_STYLE,
              background:
                'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.08) 26%, rgba(0,0,0,0.24) 56%, rgba(0,0,0,0.44) 82%, rgba(0,0,0,0.56) 100%)',
            }}
            className="absolute inset-x-0 bottom-0 top-[calc(min(100vw,70vh)-110px)] lg:top-[calc(min(47.5vw,74vh)-110px)]"
          />
        </div>

        {/* 3. Banda de blur progresivo en costura derecha SIN backdrop-filter (overscan + campana suave) */}
        {!isEco && (
          <div
            style={{
              ...GPU_LAYER_STYLE,
              left: 'max(0px, calc(47.5% - 290px))',
              width: '350px',
              WebkitMaskImage: RIGHT_SEAM_BLUR_MASK,
              maskImage: RIGHT_SEAM_BLUR_MASK,
            }}
            className="hidden lg:block absolute inset-y-0 overflow-hidden"
          >
            <div className="absolute -inset-[32px]">
              <img
                src={activeCover}
                alt=""
                referrerPolicy="no-referrer"
                decoding="async"
                onError={handleImgError}
                style={GPU_LAYER_STYLE}
                className={`w-full h-full object-cover object-right blur-[44px] saturate-[1.1] opacity-55 ${
                  needsCrop ? 'scale-[1.33]' : ''
                }`}
              />
            </div>
          </div>
        )}

        {/* 4. PANEL_SHADE desde `cw - 280px` sostenido sobre la columna de letras */}
        <div
          style={{
            ...GPU_LAYER_STYLE,
            left: 'max(0px, calc(47.5% - 280px))',
            right: 0,
            background:
              'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.06) 90px, rgba(0,0,0,0.16) 190px, rgba(0,0,0,0.28) 280px, rgba(0,0,0,0.28) 100%)',
          }}
          className="hidden lg:block absolute inset-y-0"
        />
      </div>
    );
  }
);

MochyEdgeBackdrop.displayName = 'MochyEdgeBackdrop';
export default MochyEdgeBackdrop;
