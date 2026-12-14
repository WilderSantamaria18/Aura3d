export type DocsTabId = 'quickstart' | 'shortcuts' | 'how';
export type PhysicalDiscId = 'vinyl' | 'sapphire' | 'cd_prism' | 'reel';
export type MiniBarPresetId = 'island' | 'compact' | 'editorial' | 'minimal';

export const GITHUB_REPO_URL = 'https://github.com/WilderSantamaria18/Aura3d';
export const GITHUB_RELEASES_URL = 'https://github.com/WilderSantamaria18/Aura3d/releases/latest';
export const GITHUB_ISSUES_URL = 'https://github.com/WilderSantamaria18/Aura3d/issues';

/** Duración simbólica del recorrido completo de la página (3 min 40 s = 220 s). */
export const LANDING_TOTAL_SECONDS = 220;

export interface TimelineChapter {
  id: string;
  label: string;
  timecode: string;
  progress: number;
  discId: PhysicalDiscId;
}

export const TIMELINE_CHAPTERS: ReadonlyArray<TimelineChapter> = [
  { id: 'hero', label: 'Inicio', timecode: '0:00', progress: 0.0, discId: 'vinyl' },
  { id: 'escenario', label: 'Escenario', timecode: '0:45', progress: 0.20, discId: 'sapphire' },
  { id: 'plataformas', label: 'Servicios', timecode: '1:50', progress: 0.50, discId: 'cd_prism' },
  { id: 'escritorio', label: 'Escritorio', timecode: '2:35', progress: 0.70, discId: 'reel' },
  { id: 'docs', label: 'Guía', timecode: '3:05', progress: 0.84, discId: 'sapphire' },
  { id: 'descarga', label: 'Descarga', timecode: '3:40', progress: 0.96, discId: 'vinyl' },
];

export interface PhysicalDiscMeta {
  id: PhysicalDiscId;
  name: string;
  summary: string;
  lightPrimary: string;
  lightSecondary: string;
}

export const PHYSICAL_DISCS: ReadonlyArray<PhysicalDiscMeta> = [
  {
    id: 'vinyl',
    name: 'Vinilo Maestro',
    summary: 'Microsurcos oscuros con brillo especular que gira al ritmo de la pista.',
    lightPrimary: '#5BA8FF',
    lightSecondary: '#161B29',
  },
  {
    id: 'sapphire',
    name: 'Lente de Zafiro',
    summary: 'Cristal óptico limpio que deja respirar la portada sin geometrías añadidas.',
    lightPrimary: '#5BA8FF',
    lightSecondary: '#C8B6FF',
  },
  {
    id: 'cd_prism',
    name: 'CD Prismático',
    summary: 'Refracción iridiscente inspirada en un disco compacto bajo luz directa.',
    lightPrimary: '#C8B6FF',
    lightSecondary: '#5BA8FF',
  },
  {
    id: 'reel',
    name: 'Carrete de Cinta',
    summary: 'Carrete abierto metálico con movimiento continuo y tono cálido.',
    lightPrimary: '#E89B54',
    lightSecondary: '#C8B6FF',
  },
];

export interface StageMilestone {
  index: number;
  timecode: string;
  title: string;
  body: string;
}

export const STAGE_MILESTONES: ReadonlyArray<StageMilestone> = [
  {
    index: 0,
    timecode: '0:45',
    title: 'Cuatro formatos físicos para cada portada',
    body: 'Cambia al instante con la tecla W entre Vinilo Maestro, Lente de Zafiro, CD Prismático y Carrete de Cinta. La luz ambiental toma el color real del álbum que escuchas.',
  },
  {
    index: 1,
    timecode: '1:05',
    title: 'Letras sincronizadas palabra por palabra',
    body: 'Cada verso avanza con el audio sin adelantarse ni retrasarse. Puedes ajustar el desfase, activar modo karaoke o leer traducciones y romanización en pantalla.',
  },
  {
    index: 2,
    timecode: '1:25',
    title: 'Vídeo 1:1 y editor de letras integrado',
    body: 'Cuando un vídeo musical trae bandas negras laterales, Auralis lo recorta a formato cuadrado limpio. Si una canción no tiene tiempos, los marcas pulsando Enter y los guardas en formato .LRC.',
  },
];

export const PREVIEW_LYRICS: ReadonlyArray<{ time: string; text: string }> = [
  { time: '01:02', text: 'La luz entra por el cristal y tiñe la habitación' },
  { time: '01:06', text: 'Cada verso acompaña el pulso exacto de la pista' },
  { time: '01:11', text: 'Tu colección local, YouTube y Spotify en calma' },
  { time: '01:16', text: 'Sin pestañas perdidas ni controles que estorben' },
];

export interface MiniBarPresetMeta {
  id: MiniBarPresetId;
  name: string;
  desc: string;
  maxWidthClass: string;
}

export const MINI_BAR_PRESETS: ReadonlyArray<MiniBarPresetMeta> = [
  {
    id: 'island',
    name: 'Isla Dinámica',
    desc: 'Cápsula flotante con portada, título y botones de reproducción siempre a mano.',
    maxWidthClass: 'max-w-[332px]',
  },
  {
    id: 'compact',
    name: 'Compacta',
    desc: 'Barra estrecha que deja ver la canción actual sin ocupar espacio de trabajo.',
    maxWidthClass: 'max-w-[348px]',
  },
  {
    id: 'editorial',
    name: 'Editorial',
    desc: 'Formato amplio con el artista en cursiva y acceso inmediato a pausa y salto.',
    maxWidthClass: 'max-w-[376px]',
  },
  {
    id: 'minimal',
    name: 'Minimal',
    desc: 'Solo portada y control de reproducción para mantener el escritorio despejado.',
    maxWidthClass: 'max-w-[196px]',
  },
];

export const DESKTOP_BENEFITS: ReadonlyArray<{ title: string; detail: string }> = [
  {
    title: 'Los gráficos descansan al minimizar',
    detail: 'Cuando bajas la ventana en Windows, los visualizadores se pausan automáticamente para liberar memoria y batería mientras el audio sigue sonando.',
  },
  {
    title: 'Se actualiza sola en Windows',
    detail: 'El instalador de escritorio descarga las mejoras oficiales cuando salen, sin que tengas que reinstalar manualmente.',
  },
  {
    title: 'Tus sesiones se quedan cifradas en tu PC',
    detail: 'Los accesos de Google y Spotify se protegen localmente en tu equipo; no guardamos tus credenciales en ninguna base de datos externa.',
  },
];

export const DOC_SHORTCUTS: ReadonlyArray<{ keys: string; action: string }> = [
  { keys: 'Espacio / K', action: 'Reproducir o pausar la pista actual' },
  { keys: 'N / P', action: 'Ir a la siguiente o anterior canción' },
  { keys: '← / →', action: 'Retroceder o avanzar 5 segundos' },
  { keys: 'J / .', action: 'Retroceder o avanzar 10 segundos' },
  { keys: '0 – 9', action: 'Saltar entre el 0 % y el 90 % de la canción' },
  { keys: '↑ / ↓', action: 'Subir o bajar el volumen en pasos del 5 %' },
  { keys: 'M', action: 'Silenciar o recuperar el sonido' },
  { keys: 'V / W', action: 'Cambiar visualizador y formato físico del disco' },
  { keys: 'L / C', action: 'Abrir Letras sincronizadas o Cover Flow 3D' },
  { keys: 'Q / /', action: 'Abrir la cola de reproducción o el buscador' },
  { keys: 'S / O / A', action: 'Alternar aleatorio, repetición o guardar en favoritos' },
  { keys: 'E / F / ?', action: 'Abrir ecualizador, pantalla completa o lista de atajos' },
];

export function formatLandingTime(progress: number): string {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const totalSec = Math.round(clamped * LANDING_TOTAL_SECONDS);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}
