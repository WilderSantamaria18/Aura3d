Actúa como un Senior UI/UX Engineer especializado en Apple visionOS / iOS 26 Liquid Glass.
Antes de editar código, lee `src/index.css` y respeta ESTRICTAMENTE el sistema de diseño de Aura3D:

1. SUPERFICIES OBLIGATORIAS (prohibido hardcodear fondos):
   - Usa exclusivamente `.ios-glass-chrome` (barras, cápsulas, modales), `.ios-glass-sheet` (paneles/popovers), `.ios-glass-tile` (botones secundarios) y `.liquify-card` o `bg-white/[0.04] border border-white/[0.09] rounded-[20px]` (tarjetas internas).
   - PROHIBIDO usar `bg-zinc-*`, `bg-neutral-*`, `bg-slate-*`, `bg-gray-*`, `bg-black/*` o `backdrop-blur-*` inline en contenedores principales, porque rompen los modos `:root[data-glass-custom="1"]`, `data-glass-lite="1"` y `data-oled-black="1"`.

2. CONTROLES Y ESTADOS:
   - Pestañas: usa `IOSSegmentedControl` con animación spring.
   - Estado activo: usa `.ios-pill-active` (blanco sólido + texto `#05080f`).
   - Switches: usa `AppleSwitchRow` (`#34c759`).
   - Modales y botones primarios: reutiliza `StudioModal` y `StudioButton` cuando aplique.

3. TIPOGRAFÍA:
   - Títulos: `font-aesthetic`
   - Subtítulos / artistas / descripciones editoriales: `font-editorial-serif italic`
   - Tiempos, frecuencias, badges, contadores: `font-mono tabular-nums`

4. ANTI-GENÉRICO (PROHIBIDO):
   - Nada de gradientes neón morado/azul tipo dashboard SaaS, sombras pesadas de colores, bordes gruesos, emojis decorativos ni `prompt()`/`confirm()` nativos del navegador.
   - Prioriza espaciado respirable, jerarquía visual limpia, micro-interacciones spring de Framer Motion y divisores sutiles `divide-white/[0.08]`.

REGLA DE EJECUCIÓN: Antes de tocar archivos, preséntame un plan breve de qué elementos genéricos encontraste en el archivo objetivo y exactamente qué clases/componentes del sistema vas a usar para reemplazarlos. Espera mi confirmación.

# AURA3D (AURALIS STUDIO) — REGLAS ESTRICTAS DE DISEÑO (LIQUID GLASS)

Este documento es la fuente única de verdad para cualquier cambio visual en Aura3D. Ningún componente nuevo o refactorizado puede violar estas reglas.

---

## 1. Principio Estético
- **Lenguaje visual:** Apple iOS 26 / visionOS Liquid Glass.
- **Identidad:** Superficies translúcidas refractivas, colores dinámicos heredados de la portada activa, tipografía editorial de alto contraste y micro-animaciones físicas (`spring` en Framer Motion).
- **Arquitectura de responsabilidad única:** Cada panel o modal cumple un solo propósito (Cola, Colección, Catálogo, Audio, Estilo y Ajustes, Créditos). No mezclar funciones ni agregar secciones extra fuera del alcance del módulo.

---

## 2. Sistema de Superficies (Uso Obligatorio)
Nunca hardcodear fondos opacos ni `backdrop-filter` inline en contenedores principales. Usar exclusivamente las clases de `src/index.css`:

| Superficie | Clase obligatoria | Uso permitido |
|---|---|---|
| Barras, cápsulas y modales | `.ios-glass-chrome` | `HeaderBar`, `LiquidPlaybackDock`, `CollectionModal`, `EqualizerModal`, `StudioModal` |
| Paneles laterales y popovers | `.ios-glass-sheet` | `PlaylistSidebar`, `IOSControlCenter`, menús desplegables |
| Botones secundarios / tiles | `.ios-glass-tile` | Acciones secundarias, selectores de fuente, accesos rápidos |
| Tarjetas internas | `.liquify-card` o `bg-white/[0.04] border border-white/[0.09]` | Ítems de lista, bloques de ajustes, cards de información |
| Letras sincronizadas | `.liquify-lyrics-card` | Contenedores de letras y traducciones |

### Compatibilidad obligatoria con modos CSS (`:root`)
Todo componente debe heredar sus superficies de las clases anteriores para funcionar sin romperse en los 3 modos opt-in de `glassAppearanceService.ts`:
- `:root[data-glass-custom="1"]` (`--aura-glass-blur`, `--aura-glass-tint`, `--aura-glass-frost`)
- `:root[data-glass-lite="1"]` (Modo Ligero GPU: `blur(6px)`, fondo `rgba(10, 12, 20, 0.88)`)
- `:root[data-oled-black="1"]` (Negro Puro OLED: `#000000` en base y `rgba(0, 0, 0, 0.86)` en cristal)

---

## 3. Jerarquía Tipográfica
No usar `font-sans` genérico para todo. Respetar estrictamente la tríada tipográfica:
- **Títulos y encabezados:** `font-aesthetic`
- **Subtítulos, artistas y copy editorial:** `font-editorial-serif italic`
- **Tiempos, frecuencias, contadores y micro-insignias (`320K`, `YT HQ`, `FLAC`):** `font-mono tabular-nums`

---

## 4. Geometría, Espaciado y Escala
- **Radios de borde:**
  - Cápsulas de barra superior, dock y píldoras activas: `rounded-full`
  - Paneles laterales y modales principales: `rounded-[28px]`
  - Tarjetas internas: `rounded-[20px]` a `rounded-[22px]`
  - Banners o inputs compactos: `rounded-[16px]`
- **Anchos de referencia:**
  - Dock inferior: `w-[clamp(304px,86vw,720px)]` con grid de 3 columnas (`minmax(0,1fr)_auto_minmax(0,1fr)`)
  - Modales estándar: `max-w-[680px]` (Audio) a `max-w-[740px]` (Colección)
  - Popovers de ajustes: `sm:w-[420px]`
- **Divisores y bordes sutiles:** `divide-white/[0.08]` y `border-white/[0.09]` (o `white/[0.12]` en inputs enfocados).
- **Responsive (`< 440px`):** Garantizar `min-w-0` y `truncate` en textos, sin desbordamiento horizontal ni solapamiento de cápsulas.

---

## 5. Componentes y Estados Interactivos
Reutilizar siempre los primitivos existentes antes de crear controles nuevos:
- **Estado activo / selección:** `.ios-pill-active` (fondo blanco sólido + texto `#05080f`).
- **Pestañas (Tabs):** `IOSSegmentedControl` con transición `spring`.
- **Interruptores (Toggles):** `AppleSwitchRow` con color activo `#34c759`.
- **Modales y botones:** `StudioModal` y `StudioButton`.
- **Iconos de acción simétricos:** `w-8 h-8` en barras y controles de transporte.
- **Diálogos de confirmación / entrada:** Componentes inline Liquid Glass con cierre por `Escape` y confirmación por `Enter`.

---

## 6. Prohibiciones Estrictas (Anti-Genérico)
Queda terminantemente prohibido:
1. Usar clases de fondo genéricas de Tailwind (`bg-zinc-*`, `bg-neutral-*`, `bg-slate-*`, `bg-gray-*`, `bg-black/*`) o `backdrop-blur-*` inline sobre contenedores que deban ser Liquid Glass.
2. Usar gradientes neón (morado/azul/rosa estilo dashboard SaaS), sombras pesadas de colores o bordes gruesos.
3. Usar `window.prompt()`, `window.confirm()` o `window.alert()` nativos del navegador.
4. Agregar emojis decorativos en títulos, botones, badges o estados vacíos.
5. Crear tabs, switches o modales custom que dupliquen `IOSSegmentedControl`, `AppleSwitchRow` o `StudioModal`.
6. Alterar lógica de negocio (Zustand, Socket.io, Web Audio DSP, Spotify/YouTube handlers) cuando la tarea sea exclusivamente de rediseño visual.

---

## 7. Protocolo de Ejecución para la IA
Antes de editar cualquier archivo `.tsx` o `.css`:
1. Auditar el archivo objetivo y listar exactamente qué líneas violan este documento.
2. Proponer el reemplazo exacto usando las clases y componentes de las secciones 2 a 5.
3. Esperar confirmación antes de aplicar los cambios.