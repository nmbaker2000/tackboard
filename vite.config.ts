import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const apiPort = Number(process.env.PORT ?? 3000);

export default defineConfig({
  root: 'web',
  build: { outDir: resolve(import.meta.dirname, 'dist/web'), emptyOutDir: true },
  server: { proxy: { '/api': `http://127.0.0.1:${apiPort}` } },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Tackboard',
        short_name: 'Tackboard',
        description: 'Family calendar, chores and meals',
        display: 'standalone',
        orientation: 'landscape',
        background_color: '#f2f2f7',
        theme_color: '#f2f2f7',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        navigateFallbackDenylist: [/^\/api\//],
        // The push and notification-tap handlers (web/public/push-sw.js), added to the generated worker.
        importScripts: ['push-sw.js'],
      },
    }),
  ],
  test: {
    root: import.meta.dirname,
    // The cache doesn't notice a new features/<id>/ or custom/<id>/ folder, so the registry's tests would miss it.
    fsModuleCache: false,
    include: ['server/**/*.test.ts', 'shared/**/*.test.ts', 'web/src/**/*.test.ts', 'custom/**/*.test.ts', 'scripts/**/*.test.ts'],
    // No AI but Claude; a real data\.env doesn't override these.
    env: { AI_BASE_URL: '', AI_MODEL: '', AI_API_KEY: '', AI_WEB_SEARCH: '' },
  },
});
