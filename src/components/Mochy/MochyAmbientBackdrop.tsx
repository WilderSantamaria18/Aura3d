import React, { useEffect, useRef } from 'react';
import type { MochyBackdropStyle } from './mochyStore';
import {
  getFallbackCoverUrl,
  isLetterboxedYouTubeCover,
  isYouTubePlaceholderDimensions,
} from '../../utils/coverUrlUpgrade';

interface MochyAmbientBackdropProps {
  coverUrl?: string;
  styleMode: MochyBackdropStyle;
  paused?: boolean;
  calm?: boolean;
}

const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

// Port 1:1 de `ryukeicii/Mochy-Desktop/native/shaders/ambient.agsl`
const FRAG_AMBIENT = `
precision mediump float;
varying vec2 vUv;
uniform float uTime;
uniform float uRipple;
uniform vec2 uRes;
uniform vec3 uGrid[16];

void main() {
  float t = uTime * 0.42;
  vec2 uv = vUv - 0.5;
  float aspect = uRes.x / max(1.0, uRes.y);
  uv.x *= aspect;

  // Onda radial sutil al cambiar de canción (ripple.agsl)
  if (uRipple > 0.001 && uRipple < 0.999) {
    float dist = length(uv);
    float ring = exp(-pow((dist - uRipple * 1.15) * 7.5, 2.0));
    float env = (1.0 - uRipple) * uRipple * 4.0;
    uv += normalize(uv + vec2(0.0001)) * ring * env * 0.022;
  }

  // Respiración rotacional y escala orgánica de ambient.agsl
  float angle = 0.32 * sin(t) + 0.12 * sin(3.0 * t + 1.1);
  float c = cos(angle);
  float s = sin(angle);
  uv = mat2(c, -s, s, c) * uv;
  float sc = 1.0 + 0.07 * sin(2.0 * t + 0.6);
  uv /= sc;

  // Dual-layer liquid warp (0.06 y 0.035)
  uv += 0.06 * vec2(sin(uv.y * 2.4 + t * 0.9), cos(uv.x * 2.1 - t * 0.8));
  uv += 0.035 * vec2(cos(uv.y * 4.3 - t * 1.1), sin(uv.x * 3.9 + t * 0.7));

  vec2 sampleUv = uv / vec2(aspect, 1.0) + 0.5;

  // Mezcla gaussiana radial sobre la malla 4x4 de 16 celdas extraídas de la carátula
  vec3 sum = vec3(0.0);
  float wSum = 0.0;
  for (int y = 0; y < 4; y++) {
    for (int x = 0; x < 4; x++) {
      vec2 cell = vec2((float(x) + 0.5) / 4.0, (float(y) + 0.5) / 4.0);
      vec2 d = sampleUv - cell;
      float w = exp(-dot(d, d) * 1.25 * 4.2);
      sum += uGrid[y * 4 + x] * w;
      wSum += w;
    }
  }
  vec3 col = sum / max(0.0001, wSum);

  // Profundidad cinematográfica y oscurecimiento inferior para legibilidad
  col *= 0.66;
  col *= 1.0 - 0.16 * smoothstep(0.6, 1.0, 1.0 - vUv.y);

  // Micro-grano dither anti-banding
  float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(col + dither, 0.0, 1.0), 1.0);
}
`;

// Port 1:1 literal de `ryukeicii/Mochy-Desktop/native/src/shaders/warp.agsl`
// (`WARP_ZOOM = 1.6`, `t = time * 0.5`, `warpOffset = sin/cos 0.05/0.04`, `WARP_SHADE = 0.22`)
const FRAG_WARP = `
precision mediump float;
varying vec2 vUv;
uniform float uTime;
uniform float uRipple;
uniform sampler2D uTex;

void main() {
  vec2 centre = vec2(0.5, 0.5);
  vec2 p = centre + (vUv - centre) / 1.6;
  float t = uTime * 0.5;
  vec2 warpOffset = vec2(
    sin(p.y * 3.0 + t) * 0.05 + cos(p.x * 2.0 - t * 0.6) * 0.04,
    cos(p.x * 3.0 + t * 0.7) * 0.05 + sin(p.y * 2.5 + t * 0.9) * 0.04
  );
  if (uRipple > 0.001 && uRipple < 0.999) {
    vec2 d = vUv - centre;
    float dist = length(d);
    float ring = exp(-pow((dist - uRipple * 0.95) * 8.5, 2.0));
    float env = (1.0 - uRipple) * uRipple * 4.0;
    warpOffset += normalize(d + vec2(0.0001)) * ring * env * 0.018;
  }
  vec2 uv = clamp(p + warpOffset, 0.01, 0.99);
  vec3 col = texture2D(uTex, vec2(uv.x, 1.0 - uv.y)).rgb;
  col *= (1.0 - 0.22);

  float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(col + dither, 0.0, 1.0), 1.0);
}
`;

// Paleta neutra oscura por defecto (4x4 = 48 floats) cuando aún no hay carátula o CORS bloquea píxeles
function buildFallbackGrid(seedStr: string): Float32Array {
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const baseHue = Math.abs(hash) % 360;
  const out = new Float32Array(48);
  for (let i = 0; i < 16; i++) {
    const h = ((baseHue + (i % 4) * 18 + Math.floor(i / 4) * 11) % 360) / 360;
    const s = 0.26 + ((i * 7) % 5) * 0.05;
    const l = 0.14 + ((i * 3) % 4) * 0.04;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (t: number) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    out[i * 3] = hue2rgb(h + 1 / 3);
    out[i * 3 + 1] = hue2rgb(h);
    out[i * 3 + 2] = hue2rgb(h - 1 / 3);
  }
  return out;
}

function compileProgram(
  gl: WebGLRenderingContext,
  vertSrc: string,
  fragSrc: string
): WebGLProgram | null {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  if (!vs || !fs) return null;
  gl.shaderSource(vs, vertSrc);
  gl.compileShader(vs);
  gl.shaderSource(fs, fragSrc);
  gl.compileShader(fs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS) || !gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

/**
 * MochyAmbientBackdrop — Port WebGL 1:1 de `shaders/ambient.agsl` y `shaders/warp.agsl`:
 *  - Modo `ambient`: malla 4×4 de 16 colores extraídos de la portada con rotación respiratoria,
 *    doble liquid warp, mezcla gaussiana radial y dither anti-banding.
 *  - Modo `warp`: textura suave de la portada fluyendo con deformación líquida sin/cos.
 *  - Ultra-eficiente: resolución interna acotada (≤ 420px), crossfade suave entre portadas
 *    y pausa automática en `document.hidden` o `prefers-reduced-motion`.
 */
export const MochyAmbientBackdrop: React.FC<MochyAmbientBackdropProps> = React.memo(
  ({ coverUrl = '', styleMode, paused = false, calm = false }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const currentGridRef = useRef<Float32Array>(buildFallbackGrid(coverUrl || 'mochy'));
    const targetGridRef = useRef<Float32Array>(buildFallbackGrid(coverUrl || 'mochy'));
    const warpTexCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const texDirtyRef = useRef(true);
    const modeRef = useRef<MochyBackdropStyle>(styleMode);
    const pausedRef = useRef(paused);
    const calmRef = useRef(calm);
    const rippleRef = useRef(1.0);
    const lastCoverRef = useRef(coverUrl);

    useEffect(() => {
      modeRef.current = styleMode;
    }, [styleMode]);

    useEffect(() => {
      pausedRef.current = paused;
    }, [paused]);

    useEffect(() => {
      calmRef.current = calm;
    }, [calm]);

    // Extraer malla 4×4 + textura pre-difuminada 128×128 cuando cambia la portada
    useEffect(() => {
      if (coverUrl && coverUrl !== lastCoverRef.current) {
        lastCoverRef.current = coverUrl;
        rippleRef.current = 0.0;
      }
      let cancelled = false;
      const fallback = buildFallbackGrid(coverUrl || 'mochy-default');
      targetGridRef.current = fallback;

      const ensureWarpCanvas = () => {
        if (!warpTexCanvasRef.current && typeof document !== 'undefined') {
          const c = document.createElement('canvas');
          c.width = 128;
          c.height = 128;
          warpTexCanvasRef.current = c;
        }
        return warpTexCanvasRef.current;
      };

      const paintFallbackWarp = (grid: Float32Array) => {
        const c = ensureWarpCanvas();
        if (!c) return;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        const g = ctx.createLinearGradient(0, 0, 128, 128);
        g.addColorStop(
          0,
          `rgb(${Math.round(grid[0] * 255)}, ${Math.round(grid[1] * 255)}, ${Math.round(grid[2] * 255)})`
        );
        g.addColorStop(
          0.5,
          `rgb(${Math.round(grid[15] * 255)}, ${Math.round(grid[16] * 255)}, ${Math.round(grid[17] * 255)})`
        );
        g.addColorStop(
          1,
          `rgb(${Math.round(grid[45] * 255)}, ${Math.round(grid[46] * 255)}, ${Math.round(grid[47] * 255)})`
        );
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
        texDirtyRef.current = true;
      };

      paintFallbackWarp(fallback);

      if (!coverUrl || typeof window === 'undefined') return;

      const loadCoverSample = (srcUrl: string) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.referrerPolicy = 'no-referrer';

        img.onload = () => {
          if (cancelled) return;
          if (
            srcUrl.includes('/maxresdefault.jpg') &&
            isYouTubePlaceholderDimensions(img.naturalWidth, img.naturalHeight)
          ) {
            const next = getFallbackCoverUrl(srcUrl);
            if (next && next !== srcUrl) {
              loadCoverSample(next);
              return;
            }
          }
          try {
            // Recorte cuadrado central libre de franjas negras 4:3 de YouTube (`hqdefault`/`sddefault`)
            const nw = img.naturalWidth || 1;
            const nh = img.naturalHeight || 1;
            const trimY = isLetterboxedYouTubeCover(srcUrl) ? Math.round(nh * 0.13) : 0;
            const usableH = Math.max(1, nh - trimY * 2);
            const cropSide = Math.min(nw, usableH);
            const sx = Math.round((nw - cropSide) * 0.5);
            const sy = Math.round(trimY + (usableH - cropSide) * 0.5);

            // 1. Muestrear malla 4×4 exacta para `ambient.agsl`
            const sampleCanvas = document.createElement('canvas');
            sampleCanvas.width = 4;
            sampleCanvas.height = 4;
            const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
            if (sCtx) {
              sCtx.drawImage(img, sx, sy, cropSide, cropSide, 0, 0, 4, 4);
              const data = sCtx.getImageData(0, 0, 4, 4).data;
              const nextGrid = new Float32Array(48);
              for (let i = 0; i < 16; i++) {
                const r = data[i * 4] / 255;
                const g = data[i * 4 + 1] / 255;
                const b = data[i * 4 + 2] / 255;
                const avg = (r + g + b) / 3;
                nextGrid[i * 3] = Math.min(1, Math.max(0.04, avg + (r - avg) * 1.28));
                nextGrid[i * 3 + 1] = Math.min(1, Math.max(0.04, avg + (g - avg) * 1.28));
                nextGrid[i * 3 + 2] = Math.min(1, Math.max(0.04, avg + (b - avg) * 1.28));
              }
              targetGridRef.current = nextGrid;
            }

            // 2. Preparar textura suave 128×128 (`soft`) para `warp.agsl` sin bordes negros
            const wCanvas = ensureWarpCanvas();
            if (wCanvas) {
              const wCtx = wCanvas.getContext('2d');
              if (wCtx) {
                wCtx.clearRect(0, 0, 128, 128);
                wCtx.filter = 'blur(12px) saturate(1.22)';
                wCtx.drawImage(img, sx, sy, cropSide, cropSide, -14, -14, 156, 156);
                wCtx.filter = 'none';
                texDirtyRef.current = true;
              }
            }
          } catch {
            // Si el CDN bloquea CORS pixel read, mantenemos el fallback derivado determinísticamente
          }
        };

        img.onerror = () => {
          if (cancelled) return;
          const next = getFallbackCoverUrl(srcUrl);
          if (next && next !== srcUrl) loadCoverSample(next);
        };

        img.src = srcUrl;
      };

      loadCoverSample(coverUrl);
      return () => {
        cancelled = true;
      };
    }, [coverUrl]);

    // Loop WebGL ligero (con respaldo CSS si WebGL no está disponible)
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const gl =
        canvas.getContext('webgl', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          powerPreference: 'low-power',
          preserveDrawingBuffer: false,
        }) || null;

      if (!gl) return;

      const progAmbient = compileProgram(gl, VERT_SRC, FRAG_AMBIENT);
      const progWarp = compileProgram(gl, VERT_SRC, FRAG_WARP);
      if (!progAmbient || !progWarp) return;

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      texDirtyRef.current = true;

      const locAmbPos = gl.getAttribLocation(progAmbient, 'aPos');
      const locAmbTime = gl.getUniformLocation(progAmbient, 'uTime');
      const locAmbRipple = gl.getUniformLocation(progAmbient, 'uRipple');
      const locAmbRes = gl.getUniformLocation(progAmbient, 'uRes');
      const locAmbGrid = gl.getUniformLocation(progAmbient, 'uGrid');

      const locWarpPos = gl.getAttribLocation(progWarp, 'aPos');
      const locWarpTime = gl.getUniformLocation(progWarp, 'uTime');
      const locWarpRipple = gl.getUniformLocation(progWarp, 'uRipple');
      const locWarpTex = gl.getUniformLocation(progWarp, 'uTex');

      const resize = () => {
        const w = Math.max(160, Math.min(420, Math.round(window.innerWidth * 0.35)));
        const h = Math.max(100, Math.min(260, Math.round(window.innerHeight * 0.35)));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        gl.viewport(0, 0, canvas.width, canvas.height);
      };
      resize();
      window.addEventListener('resize', resize);

      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      let raf = 0;
      let elapsed = 0;
      let lastTs = performance.now();
      let lastDrawTs = 0;
      let hasDrawnOnce = false;
      let lastDrawnMode: MochyBackdropStyle = modeRef.current;
      const TARGET_FRAME_MS = 33.3; // 30 FPS interpolados (id?ntico en ondas lentas, -50% GPU)

      const frame = (ts: number) => {
        raf = 0;
        if (document.hidden) return;
        raf = window.requestAnimationFrame(frame);
        if (pausedRef.current) return;
        const isRippling = !reducedMotion && rippleRef.current < 1.0;
        if (!isRippling && ts - lastDrawTs < TARGET_FRAME_MS) return;
        lastDrawTs = ts;
        const dt = Math.min(0.08, Math.max(0, (ts - lastTs) / 1000));
        lastTs = ts;

        if (!reducedMotion && !calmRef.current) elapsed += dt;
        if (!reducedMotion && rippleRef.current < 1.0) {
          rippleRef.current = Math.min(1.0, rippleRef.current + dt / 1.1);
        }

        // Interpolar suavemente la malla 4×4 hacia los colores de la portada actual
        const cur = currentGridRef.current;
        const tgt = targetGridRef.current;
        const blend = Math.min(1, dt * 3.5);
        let maxDelta = 0;
        for (let i = 0; i < 48; i++) {
          const diff = tgt[i] - cur[i];
          const absDiff = diff < 0 ? -diff : diff;
          if (absDiff > maxDelta) maxDelta = absDiff;
          cur[i] += diff * blend;
        }

        if (
          hasDrawnOnce &&
          lastDrawnMode === modeRef.current &&
          (calmRef.current || reducedMotion) &&
          !isRippling &&
          !texDirtyRef.current &&
          maxDelta < 0.002
        ) {
          return;
        }
        hasDrawnOnce = true;
        lastDrawnMode = modeRef.current;

        if (modeRef.current === 'warp') {
          gl.useProgram(progWarp);
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.enableVertexAttribArray(locWarpPos);
          gl.vertexAttribPointer(locWarpPos, 2, gl.FLOAT, false, 0, 0);

          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          if (texDirtyRef.current && warpTexCanvasRef.current) {
            gl.texImage2D(
              gl.TEXTURE_2D,
              0,
              gl.RGBA,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              warpTexCanvasRef.current
            );
            texDirtyRef.current = false;
          }
          gl.uniform1i(locWarpTex, 0);
          gl.uniform1f(locWarpTime, elapsed);
          gl.uniform1f(locWarpRipple, rippleRef.current);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        } else {
          gl.useProgram(progAmbient);
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.enableVertexAttribArray(locAmbPos);
          gl.vertexAttribPointer(locAmbPos, 2, gl.FLOAT, false, 0, 0);
          gl.uniform1f(locAmbTime, elapsed);
          gl.uniform1f(locAmbRipple, rippleRef.current);
          gl.uniform2f(locAmbRes, canvas.width, canvas.height);
          gl.uniform3fv(locAmbGrid, cur);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      };

      const startLoop = () => {
        if (!raf && !document.hidden) {
          lastTs = performance.now();
          raf = window.requestAnimationFrame(frame);
        }
      };

      const onVisibilityChange = () => {
        if (document.hidden) {
          if (raf) {
            window.cancelAnimationFrame(raf);
            raf = 0;
          }
        } else {
          startLoop();
        }
      };

      document.addEventListener('visibilitychange', onVisibilityChange);
      startLoop();
      return () => {
        if (raf) window.cancelAnimationFrame(raf);
        window.removeEventListener('resize', resize);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        gl.deleteTexture(tex);
        gl.deleteBuffer(buf);
        gl.deleteProgram(progAmbient);
        gl.deleteProgram(progWarp);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        canvas.width = 0;
        canvas.height = 0;
        if (warpTexCanvasRef.current) {
          warpTexCanvasRef.current.width = 0;
          warpTexCanvasRef.current.height = 0;
          warpTexCanvasRef.current = null;
        }
      };
    }, []);

    return (
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden bg-[#0a0a0c] pointer-events-none">
        <canvas
          ref={canvasRef}
          className={`w-full h-full object-cover transition-opacity duration-500 ${
            calm ? 'opacity-85' : 'opacity-95'
          }`}
        />
        <div
          className={`absolute inset-0 transition-colors duration-500 ${
            calm
              ? 'bg-gradient-to-b from-black/38 via-black/26 to-black/58'
              : 'bg-gradient-to-b from-black/25 via-black/15 to-black/50'
          }`}
        />
      </div>
    );
  }
);

MochyAmbientBackdrop.displayName = 'MochyAmbientBackdrop';
export default MochyAmbientBackdrop;
