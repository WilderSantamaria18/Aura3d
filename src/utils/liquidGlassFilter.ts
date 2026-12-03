/**
 * liquidGlassFilter — Filtro SVG de refracción óptica de cristal líquido
 * adaptado de NMWplays/Liquid-Lyrics (`src/ui/glass/glass-filter.ts`).
 *
 * Genera un mapa de desplazamiento radial con aberración cromática RGB sutil en el borde
 * para marcos y tarjetas de cristal líquido (Chromium/WebKit con fallback limpio en Firefox).
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_ROOT_ID = 'aura-liquid-glass-svg';

export interface LiquidGlassFilterOptions {
  filterId: string;
  width?: number;
  height?: number;
  borderRadius?: number;
  borderWidth?: number;
  distortionScale?: number;
  blur?: number;
}

function buildDisplacementMapUri(
  filterId: string,
  width: number,
  height: number,
  borderRadius: number,
  borderWidth: number,
  blur: number
): string {
  const edgeSize = Math.min(width, height) * (borderWidth * 0.5);
  const redGradId = `alg-r-${filterId}`;
  const blueGradId = `alg-b-${filterId}`;

  const svgContent = `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="${redGradId}" x1="100%" y1="0%" x2="0%" y2="0%">
      <stop offset="0%" stop-color="#0000"/>
      <stop offset="100%" stop-color="red"/>
    </linearGradient>
    <linearGradient id="${blueGradId}" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#0000"/>
      <stop offset="100%" stop-color="blue"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="${width}" height="${height}" fill="black"/>
  <rect x="0" y="0" width="${width}" height="${height}" rx="${borderRadius}" fill="url(#${redGradId})"/>
  <rect x="0" y="0" width="${width}" height="${height}" rx="${borderRadius}" fill="url(#${blueGradId})" style="mix-blend-mode:screen"/>
  <rect x="${edgeSize}" y="${edgeSize}" width="${Math.max(1, width - edgeSize * 2)}" height="${Math.max(1, height - edgeSize * 2)}" rx="${borderRadius}" fill="hsl(0 0% 50% / 0.93)" style="filter:blur(${blur}px)"/>
</svg>`;

  return `data:image/svg+xml,${encodeURIComponent(svgContent)}`;
}

export function ensureLiquidGlassFilter(opts: LiquidGlassFilterOptions): string {
  if (typeof document === 'undefined') return '';
  const {
    filterId,
    width = 360,
    height = 360,
    borderRadius = 24,
    borderWidth = 0.08,
    distortionScale = -42,
    blur = 10,
  } = opts;

  let svg = document.getElementById(SVG_ROOT_ID) as SVGSVGElement | null;
  if (!svg) {
    svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('id', SVG_ROOT_ID);
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:fixed;left:-9999px;top:-9999px;pointer-events:none;';
    const defs = document.createElementNS(SVG_NS, 'defs');
    svg.appendChild(defs);
    document.body.appendChild(svg);
  }

  const defs = svg.querySelector('defs')!;
  if (defs.querySelector(`#${filterId}`)) {
    return `url(#${filterId})`;
  }

  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', filterId);
  filter.setAttribute('color-interpolation-filters', 'sRGB');
  filter.setAttribute('x', '0%');
  filter.setAttribute('y', '0%');
  filter.setAttribute('width', '100%');
  filter.setAttribute('height', '100%');

  const feImage = document.createElementNS(SVG_NS, 'feImage');
  feImage.setAttribute('x', '0');
  feImage.setAttribute('y', '0');
  feImage.setAttribute('width', '100%');
  feImage.setAttribute('height', '100%');
  feImage.setAttribute('preserveAspectRatio', 'none');
  feImage.setAttribute('result', 'map');
  const mapUri = buildDisplacementMapUri(filterId, width, height, borderRadius, borderWidth, blur);
  feImage.setAttribute('href', mapUri);

  const makeChannel = (scaleOffset: number, matrix: string, result: string) => {
    const disp = document.createElementNS(SVG_NS, 'feDisplacementMap');
    disp.setAttribute('in', 'SourceGraphic');
    disp.setAttribute('in2', 'map');
    disp.setAttribute('scale', String(distortionScale + scaleOffset));
    disp.setAttribute('xChannelSelector', 'R');
    disp.setAttribute('yChannelSelector', 'G');
    disp.setAttribute('result', `disp-${result}`);

    const cm = document.createElementNS(SVG_NS, 'feColorMatrix');
    cm.setAttribute('in', `disp-${result}`);
    cm.setAttribute('type', 'matrix');
    cm.setAttribute('values', matrix);
    cm.setAttribute('result', result);
    return [disp, cm];
  };

  const [dR, mR] = makeChannel(0, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', 'red');
  const [dG, mG] = makeChannel(4, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', 'green');
  const [dB, mB] = makeChannel(8, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', 'blue');

  const blendRG = document.createElementNS(SVG_NS, 'feBlend');
  blendRG.setAttribute('in', 'red');
  blendRG.setAttribute('in2', 'green');
  blendRG.setAttribute('mode', 'screen');
  blendRG.setAttribute('result', 'rg');

  const blendRGB = document.createElementNS(SVG_NS, 'feBlend');
  blendRGB.setAttribute('in', 'rg');
  blendRGB.setAttribute('in2', 'blue');
  blendRGB.setAttribute('mode', 'screen');
  blendRGB.setAttribute('result', 'output');

  const gauss = document.createElementNS(SVG_NS, 'feGaussianBlur');
  gauss.setAttribute('in', 'output');
  gauss.setAttribute('stdDeviation', '0.25');

  filter.append(feImage, dR, mR, dG, mG, dB, mB, blendRG, blendRGB, gauss);
  defs.appendChild(filter);
  return `url(#${filterId})`;
}
