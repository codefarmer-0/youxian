import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export default defineConfig({
  plugins: [react(), {
    name: 'offline-game-assets',
    apply: 'build',
    writeBundle({ dir }, bundle) {
      if (!dir) throw new Error('Missing client build directory');
      const files = ['index.html', 'manifest.json', 'icon.svg',
        ...Object.keys(bundle).filter(name => name.startsWith('assets/')),
      ];
      for (const folder of ['art', 'audio']) {
        for (const file of readdirSync(join(dir, folder), { recursive: true, withFileTypes: true })) {
          if (file.isFile()) files.push(relative(dir, join(file.parentPath, file.name)).split(sep).join('/'));
        }
      }
      const worker = join(dir, 'sw.js');
      const source = readFileSync('public/sw.js', 'utf8');
      const hash = createHash('sha256').update(source);
      for (const name of files.sort()) hash.update(name).update(readFileSync(join(dir, name)));
      const manifest = { version: hash.digest('hex').slice(0, 20), paths: files.map(name => '/' + name) };
      writeFileSync(worker, `const GAME_BUILD = ${JSON.stringify(manifest)};\n${source}`);
    },
  }],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_TARGET || 'http://127.0.0.1:3100',
        changeOrigin: true,
      },
      '/health': {
        target: process.env.VITE_API_TARGET || 'http://127.0.0.1:3100',
        changeOrigin: true,
      },
      '/download': {
        target: process.env.VITE_API_TARGET || 'http://127.0.0.1:3100',
        changeOrigin: true,
      },
      '/ws': {
        target: process.env.VITE_WS_TARGET || 'ws://127.0.0.1:3100',
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2020',
    modulePreload: {
      resolveDependencies: (_filename, deps) => deps.filter((dep) => !/(?:^|\/)three[-.]/i.test(dep) && !dep.includes('three')),
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three') || id.includes('/src/three/')) {
            return 'three';
          }
          if (
            id.includes('node_modules/react') ||
            id.includes('node_modules/scheduler') ||
            id.includes('commonjsHelpers') ||
            id.includes('preload-helper')
          ) {
            return 'react-vendor';
          }
          if (
            id.includes('/src/components/GameTableScreen') ||
            id.includes('/src/components/ChatAndVoteOverlays') ||
            id.includes('/src/components/ClimaxEventBanner')
          ) {
            return 'game-table';
          }
          if (id.includes('/src/components/WinCelebration3D')) {
            return 'win-celebration';
          }
          if (
            id.includes('/src/components/Modals') ||
            id.includes('/src/components/UpdateModal')
          ) {
            return 'modals-core';
          }
          if (id.includes('/src/components/CommercialModals')) {
            return 'modals-commercial';
          }
          if (id.includes('/src/components/SettlementModals')) {
            return 'modals-settlement';
          }
          if (id.includes('/src/components/ProfileModal')) {
            return 'modals-profile';
          }
          if (id.includes('/src/components/ReplayViewerModal')) {
            return 'modals-replay';
          }
          if (
            id.includes('/packages/shared/') ||
            id.includes('/src/utils/') ||
            id.includes('/src/services/') ||
            id.includes('/src/types/') ||
            id.includes('/src/components/Avatars') ||
            id.includes('/src/components/CurrencyUI') ||
            id.includes('/src/components/GuofengIcons') ||
            id.includes('/src/components/TileSVG') ||
            id.includes('/src/components/ModalShell') ||
            id.includes('/src/components/AmbientDust3D') ||
            id.includes('/src/components/ServerConfigControl')
          ) {
            return 'app-core';
          }
          return undefined;
        },
      },
    },
  },
});
