# Auralis Studio (Aura3D)

Reproductor musical de escritorio y aplicación web progresiva diseñada bajo el lenguaje visual **Liquid Glass**, construida con **React 19**, **TypeScript**, **Electron**, **Framer Motion** y **Web Audio API**.

Auralis Studio unifica **YouTube Music / Video**, **Spotify** y **archivos locales** en entornos claramente separados, con letras sincronizadas palabra por palabra, formatos físicos de disco reactivos al color de la portada, bloqueo de anuncios por defecto y actualizaciones automáticas OTA.

- **Web oficial:** https://aura3d-sand.vercel.app
- **Descarga Windows (.exe) y Releases:** https://github.com/WilderSantamaria18/Aura3d/releases/latest
- **Política de Privacidad:** https://aura3d-sand.vercel.app/privacy.html
- **Condiciones del Servicio:** https://aura3d-sand.vercel.app/terms.html

---

## Características Principales

### 1. Entornos Aislados de YouTube y Spotify
- **Separación de servicios:** cambio dedicado entre YouTube y Spotify con transición visual Liquid Glass; cada plataforma conserva su propio buscador, cola de reproducción, catálogo y controles sin mezclar opciones.
- **Reproducción directa en la app:** integración con Spotify Web Playback SDK y resolución rápida de YouTube mediante InnerTube (`WEB_REMIX` y `ANDROID_VR`).
- **Modo invitado o cuenta vinculada:** usa YouTube de inmediato como invitado o conecta tu cuenta de Google y Spotify mediante OAuth 2.0.

### 2. Escenario Visual y Formatos Físicos de Disco
- **Malla cromática reactiva:** fondo ambiental de 3 lóbulos que hereda automáticamente la paleta dominante de la portada activa.
- **4 formatos físicos de disco (atajo `W`):**
  - **Vinilo Maestro:** disco LP con microsurcos ópticos, reflejo especular y giro continuo al reproducir.
  - **Lente de Zafiro:** portada flotante minimalista sobre cristal de zafiro.
  - **CD Prismático:** anillo de policarbonato con difracción óptica iridescente.
  - **Carrete de Cinta:** estética analógica *reel-to-reel* de estudio.
- **Cover Flow 3D y Modo Reloj StandBy:** exploración espacial de portadas y reloj editorial opcional con fondo difuminado.

### 3. Letras Líquidas, Video HD y Creador .LRC
- **Sincronización en vivo:** enfoque óptico de profundidad en el verso activo, soporte Karaoke palabra por palabra, romanización (Romaji / Furigana) y ajuste fino de desfase.
- **Video HD integrado:** recorte automático 1:1 HD cuando el video presenta bandas laterales negras, con barra de controles de un clic debajo del reproductor que se oculta junto con el panel.
- **Estudio creador de letras:** editor Tap-to-Sync en 3 pasos (*Texto*, *Sincronizar*, *Vista previa*) con importación/exportación `.LRC`, compactación de texto, desplazamiento global y limpieza masiva de tiempos en un clic.

### 4. Radio Mix Infinito y Colección Local
- **Radio Mix inteligente:** genera colas recomendadas desde cualquier pista respetando estrictamente el orden visible de la siguiente canción.
- **Gestión de biblioteca:** pestañas de *Cola*, *Recientes*, *Favoritos* y *Listas locales* persistentes en IndexedDB con exportación e importación JSON.

### 5. Audio DSP, Escritorio Nativo y Privacidad
- **Ecualizador de 10 bandas:** filtros `BiquadFilterNode` en tiempo real, presets de estudio, modo Bypass A/B y modo Vocal/Karaoke.
- **Aplicación de escritorio (Electron):** consumo optimizado de memoria (`<150 MB` en reposo), suspensión automática de GPU al minimizar, 4 presets de mini-barra flotante (*Isla Dinámica*, *Compacta*, *Editorial*, *Minimal*) y actualizaciones diferenciales OTA desde GitHub Releases.
- **Privacidad y cero anuncios:** Ad-Guard activo por defecto, SponsorBlock integrado y almacenamiento de tokens OAuth cifrado localmente con Windows DPAPI a través de un Cloudflare Edge Worker sin base de datos ni rastreadores.

---

## Atajos de Teclado Principales

| Atajo | Acción |
|---|---|
| `Espacio` / `K` | Reproducir o pausar |
| `N` / `P` | Siguiente o anterior pista |
| `←` / `→` | Retroceder o avanzar 5 segundos |
| `J` / `.` | Retroceder o avanzar 10 segundos |
| `0` – `9` | Saltar al 0% – 90% de la pista |
| `↑` / `↓` / `M` | Subir volumen, bajar volumen y silenciar |
| `V` / `W` | Cambiar visualizador / formato físico del disco |
| `L` / `C` | Letras sincronizadas / Cover Flow 3D |
| `Q` / `/` | Abrir cola y listas / buscador rápido |
| `S` / `O` / `A` / `G` | Aleatorio, Repetir, Favorito y Radio Mix |
| `E` / `F` / `?` | Ecualizador, Pantalla completa y Ayuda de atajos |

---

## Instalación y Desarrollo Local

### Requisitos
- Node.js 20 o superior
- npm 10 o superior

### Ejecutar en desarrollo (Web + Backend local)
```bash
git clone https://github.com/WilderSantamaria18/Aura3d.git
cd Aura3d
npm install
npm run dev
```

La interfaz se abrirá en `http://localhost:5173` y el servidor local en `http://localhost:4000`.

### Ejecutar en modo Escritorio (Electron)
```bash
npm run desktop:dev
```

### Compilar producción y pruebas
```bash
npm run build
npx vitest run
```

### Generar instalador de Windows (.exe)
```bash
npm run desktop:build
```

---

## Arquitectura Tecnológica

| Capa | Tecnologías |
|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4, Framer Motion, Zustand |
| Escritorio | Electron, electron-builder, actualizaciones OTA vía GitHub Releases |
| Audio y Gráficos | Web Audio API (Biquad DSP), Three.js, Canvas 2D adaptativo |
| Backend y OAuth | Express 5, Socket.io, InnerTube API, Cloudflare Workers (OAuth 2.0 PKCE) |
| Persistencia | IndexedDB (`idb`), localStorage, Windows DPAPI (`safeStorage`) |
| Pruebas | Vitest (50+ suites unitarias), Playwright |

---

## Licencia

Distribuido bajo la licencia **MIT**. Consulta el archivo `LICENSE` para más información.
