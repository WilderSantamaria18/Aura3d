/// <reference types="vitest" />
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version?: string;
};
const appVersion = pkg.version || '1.0.0';
const buildDate = new Date().toISOString().slice(0, 10);

// https://vite.dev/config/
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __BUILD_DATE__: JSON.stringify(buildDate),
  },
  test: {
    include: ['src/tests/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['src/tests/setup.ts'],
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      manifest: false, // Uses public/manifest.json
      workbox: {
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff,woff2}'],
        globIgnores: [
          '**/vendor-charts-*.js',
          '**/vendor-three-*.js',
          '**/vendor-mediapipe-*.js',
          '**/vendor-cjk-*.js',
          '**/AdminDashboard-*.js',
          '**/AdminModal-*.js',
        ],
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.destination === 'style' || request.destination === 'worker',
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'aura3d-static-resources-v2',
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 7 * 24 * 60 * 60,
              },
            },
          },
          {
            urlPattern: ({ request }) => request.destination === 'image' || request.destination === 'font',
            handler: 'CacheFirst',
            options: {
              cacheName: 'aura3d-media-assets',
              expiration: {
                maxEntries: 50,
                maxAgeSeconds: 60 * 24 * 60 * 60, // 60 days
              },
            },
          },
          {
            urlPattern: ({ request, url }) => request.destination === 'audio' || /\.(?:mp3|wav|ogg|m4a|aac|flac)$/i.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'aura3d-audio-cache',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 14 * 24 * 60 * 60, // 14 days
              },
              cacheableResponse: {
                statuses: [0, 200, 206],
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    host: '0.0.0.0',
    port: 5173,
    watch: {
      ignored: ['**/.cache/**', '**/server/data/**'],
    },
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://localhost:4000',
        ws: true,
      },
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
  },
  build: {
    rollupOptions: {
      output: {
        // Las librerías pesadas van en trozos propios: se cachean aparte y no se re-descargan en cada cambio de la app
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (/[/]node_modules[/](three|@react-three|three-stdlib|troika-[^/]+|postprocessing)[/]/.test(id)) return 'vendor-three';
          if (/[/]node_modules[/]@mediapipe[/]/.test(id)) return 'vendor-mediapipe';
          if (/[/]node_modules[/](framer-motion|motion|motion-dom|motion-utils)[/]/.test(id)) return 'vendor-motion';
          if (/[/]node_modules[/](react|react-dom|scheduler|zustand)[/]/.test(id)) return 'vendor-react';
          if (/[/]node_modules[/](chart\.js|react-chartjs-2)[/]/.test(id)) return 'vendor-charts';
          if (/[/]node_modules[/](i18next|react-i18next)[/]/.test(id)) return 'vendor-i18n';
          if (/[/]node_modules[/](socket\.io-client|engine\.io-client)[/]/.test(id)) return 'vendor-socket';
          if (/[/]node_modules[/](wanakana)[/]/.test(id)) return 'vendor-cjk';
          return undefined;
        },
      },
    },
    // 3D WebGL vendor bundle is code-split via React.lazy and loaded on demand
    chunkSizeWarningLimit: 1200,
    modulePreload: {
      polyfill: true,
      resolveDependencies: (_filename, deps) => {
        // Filter out deferred 3D visualizers, charts, CJK romanization, and heavy studio modules from initial HTML modulepreload
        return deps.filter(
          (dep) =>
            !dep.includes('chart') &&
            !dep.includes('Visualizer') &&
            !dep.includes('Admin') &&
            !dep.includes('vendor-cjk') &&
            !dep.includes('vendor-charts') &&
            !dep.includes('vendor-socket') &&
            !dep.includes('vendor-motion') &&
            !dep.includes('GlobalYouTubePlayer')
        );
      },
    },
  },
});
