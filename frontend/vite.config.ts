import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const base = process.env.VITE_BASE_PATH || '/';
const isDemo = process.env.VITE_DEMO_MODE === 'true';

// MIME types and extensions Folio's PDF and CSV importers accept. Feeds both the Android share
// sheet (share_target) and desktop "Open with" (file_handlers).
const IMPORT_FILE_TYPES: Record<string, string[]> = {
  'application/pdf': ['.pdf'],
  'text/csv': ['.csv'],
  'text/comma-separated-values': ['.csv'],
  'application/csv': ['.csv'],
};

function copyIndexTo404Plugin(): Plugin {
  return {
    name: 'folio-copy-404',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const indexHtml = path.join(distDir, 'index.html');
      const fallback404 = path.join(distDir, '404.html');
      if (fs.existsSync(indexHtml)) {
        fs.copyFileSync(indexHtml, fallback404);
      }
    },
  };
}

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      disable: isDemo,
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
      manifest: {
        name: 'Folio — Portfolio Performance',
        short_name: 'Folio',
        description: 'Self-hosted web UI for Portfolio Performance',
        start_url: base,
        scope: base,
        theme_color: '#0b0c0f',
        background_color: '#0b0c0f',
        display: 'standalone',
        share_target: {
          action: `${base}share-target`,
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            files: [
              {
                name: 'files',
                accept: [...Object.keys(IMPORT_FILE_TYPES), ...new Set(Object.values(IMPORT_FILE_TYPES).flat())],
              },
            ],
          },
        },
        file_handlers: [{ action: base, accept: IMPORT_FILE_TYPES }],
        icons: [
          {
            src: `${base}pwa-192x192.png`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${base}pwa-512x512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${base}pwa-512x512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,svg,png,ico,woff2}'],
        globIgnores: ['share-target-sw.js'],
        // POST-only share target handler; GET navigations stay network-only (forward-auth redirects).
        importScripts: ['share-target-sw.js'],
        navigateFallback: null,
      },
    }),
    ...(isDemo ? [copyIndexTo404Plugin()] : []),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rolldownOptions: {
      output: {
        // Vendor chunks that rarely change between releases stay cached across updates. Pages are not
        // lazy-loaded on purpose: measured, it made warm starts slower and page switches no faster.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
            { name: 'echarts', test: /node_modules[\\/](echarts|zrender)[\\/]/ },
            { name: 'tanstack', test: /node_modules[\\/]@tanstack[\\/]/ },
            { name: 'i18n', test: /node_modules[\\/](i18next|react-i18next)[\\/]/ },
          ],
        },
      },
    },
  },
});
