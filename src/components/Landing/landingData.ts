import { demoAudioSynthesizer, type DemoPreset } from '../../services/demoAudioSynthesizer';
import type { CoverFlowItem } from '../Player/CoverFlowCarousel';

export interface LandingDisc extends CoverFlowItem {
  preset: DemoPreset;
  bpm: number;
  demoLyrics: string[];
}

export const LANDING_DISCS: LandingDisc[] = [
  {
    id: 'disc-lofi',
    title: 'Lo-Fi Dream',
    artist: 'Warm Tape · 84 BPM',
    subtitle: 'ANALOG LO-FI',
    accent: '#ff9f0a',
    secondary: '#3c2110',
    preset: 'lofi',
    bpm: 84,
    demoLyrics: [
      'Luz tibia cayendo sobre la cinta',
      'Acordes lentos a medianoche',
      'El grano analógico respira contigo',
      'Cada pausa guarda su propio pulso',
    ],
  },
  {
    id: 'disc-cyberpunk',
    title: 'Cyberpunk 808',
    artist: 'Sub Drive · 124 BPM',
    subtitle: 'NEON PULSE',
    accent: '#00e5ff',
    secondary: '#112a46',
    preset: 'cyberpunk',
    bpm: 124,
    demoLyrics: [
      'Subgraves cortando el horizonte',
      'Ciento veinticuatro pulsos exactos',
      'Los bordes de tu pantalla encienden la sala',
      'Respuesta directa sin latencia',
    ],
  },
  {
    id: 'disc-spatial',
    title: 'Spatial Warp',
    artist: '360° Binaural · 110 BPM',
    subtitle: 'SPATIAL FIELD',
    accent: '#a855f7',
    secondary: '#261444',
    preset: 'spatial',
    bpm: 110,
    demoLyrics: [
      'Ondas flotando alrededor de ti',
      'Profundidad acústica en tres dimensiones',
      'El color de la portada funde el fondo',
      'Movimiento líquido en tiempo real',
    ],
  },
  {
    id: 'disc-aurora',
    title: 'Aurora Drift',
    artist: 'Ambient Synth · 110 BPM',
    subtitle: 'LIQUID GLASS',
    accent: '#34c759',
    secondary: '#0f301f',
    preset: 'spatial',
    bpm: 110,
    demoLyrics: [
      'Bruma esmeralda sobre vidrio oscuro',
      'Armónicos suaves en suspensión',
      'El silencio también dibuja geometría',
      'Escucha sin distracciones',
    ],
  },
  {
    id: 'disc-velvet',
    title: 'Velvet Pulse',
    artist: 'Club Punch · 124 BPM',
    subtitle: 'BASS ENGINE',
    accent: '#ff2d55',
    secondary: '#3c1020',
    preset: 'cyberpunk',
    bpm: 124,
    demoLyrics: [
      'Golpe seco en el centro del pecho',
      'Reflejos carmesí sobre cristal líquido',
      'Ritmo preciso en cada fotograma',
      'Aura3D en estado puro',
    ],
  },
];

/** Lee FFT real del sintetizador Web Audio del Landing para alimentar Kawarp, Edge Light 25 y el escenario */
export function readDemoSignal() {
  const raw = demoAudioSynthesizer.getFrequencyData() ?? undefined;
  if (!raw || raw.length === 0) {
    return { bass: 0, mids: 0, treble: 0, energy: 0 };
  }
  let bass = 0;
  let mids = 0;
  let treble = 0;
  const n = raw.length;
  for (let i = 0; i < n; i++) {
    const v = raw[i] / 255;
    if (i < n * 0.18) bass += v;
    else if (i < n * 0.55) mids += v;
    else treble += v;
  }
  bass /= Math.max(1, Math.floor(n * 0.18));
  mids /= Math.max(1, Math.floor(n * 0.37));
  treble /= Math.max(1, Math.floor(n * 0.45));
  const energy = bass * 0.45 + mids * 0.35 + treble * 0.2;
  return { bass, mids, treble, energy, raw };
}
