export interface RadioStation {
  id: string;
  name: string;
  genre: string;
  description: string;
  streamUrl: string;
  bitrate: string;
  accentColor: string;
  suggestedPresetId: string;
  tags: string[];
}

export const RADIO_STATIONS: RadioStation[] = [
  {
    id: 'radio_groove_salad',
    name: 'Chillsynth & Lo-Fi',
    genre: 'Lo-Fi / Downtempo',
    description: 'Ambiente relajante, beats downtempo y electrónica suave con textura cálida.',
    streamUrl: 'https://stream.nightride.fm/chillsynth.mp3',
    bitrate: '128 kbps',
    accentColor: '#00ff88',
    suggestedPresetId: 'factory_ethereal_aurora',
    tags: ['Ambient', 'Lo-Fi', 'Chill', 'Smooth'],
  },
  {
    id: 'radio_defcon',
    name: 'Darksynth Cyberpunk',
    genre: 'Cyberpunk / Darksynth',
    description: 'Música electrónica underground, ritmos cyberpunk y ondas de sintetizador oscuro.',
    streamUrl: 'https://stream.nightride.fm/darksynth.mp3',
    bitrate: '128 kbps',
    accentColor: '#00f5ff',
    suggestedPresetId: 'factory_cyberpunk_club',
    tags: ['Cyberpunk', 'EDM', 'Laser', 'Fast'],
  },
  {
    id: 'radio_vaporwaves',
    name: 'Nightride Synthwave',
    genre: 'Synthwave / Retro 80s',
    description: 'Nostalgia ochentera, sintetizadores analógicos y ritmos outrun 24/7.',
    streamUrl: 'https://stream.nightride.fm/nightride.mp3',
    bitrate: '128 kbps',
    accentColor: '#ff007f',
    suggestedPresetId: 'factory_retro_synthwave',
    tags: ['Retro', 'Synthwave', '80s', 'Neon'],
  },
  {
    id: 'radio_drone_zone',
    name: 'Spacesynth Cosmic',
    genre: 'Cosmic Ambient',
    description: 'Paisajes sonoros del espacio profundo y texturas cósmicas envolventes.',
    streamUrl: 'https://stream.nightride.fm/spacesynth.mp3',
    bitrate: '128 kbps',
    accentColor: '#8a2be2',
    suggestedPresetId: 'factory_deep_space_void',
    tags: ['Cosmic', 'Space', 'Ambient', 'Relax'],
  },
  {
    id: 'radio_dubstep',
    name: 'NTS Underground',
    genre: 'Bass / Club / Electronic',
    description: 'Sesiones en vivo de electrónica, bajos profundos y club underground.',
    streamUrl: 'https://stream-relay-geo.ntslive.net/stream',
    bitrate: '128 kbps',
    accentColor: '#ff6600',
    suggestedPresetId: 'factory_golden_sunset',
    tags: ['Bass', 'Electronic', 'Club', 'Live'],
  },
  {
    id: 'radio_cliqhop',
    name: 'Datawave IDM',
    genre: 'Glitch / IDM / Breakbeat',
    description: 'Electrónica experimental con micro-beats, glitches rítmicos y texturas digitales.',
    streamUrl: 'https://stream.nightride.fm/datawave.mp3',
    bitrate: '128 kbps',
    accentColor: '#39ff14',
    suggestedPresetId: 'factory_acid_reactor',
    tags: ['IDM', 'Glitch', 'Breakbeat', 'Acid'],
  },
];
