import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

function versionServiceWorker() {
  let outDir;
  return {
    name: 'version-service-worker',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    writeBundle(_options, bundle) {
      const version = createHash('sha256').update(Object.keys(bundle).sort().join('|')).digest('hex').slice(0, 12);
      const file = resolve(outDir, 'sw.js');
      writeFileSync(file, readFileSync(file, 'utf8').replace('hisab-static-v1', 'hisab-static-' + version));
    },
  };
}

export default defineConfig({
  plugins: [tailwindcss(), versionServiceWorker()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/@firebase/firestore')) return 'firestore';
          if (id.includes('/@firebase/')) return 'firebase-core';
          if (id.includes('/node_modules/react') || id.includes('/node_modules/scheduler')) return 'react-vendor';
        },
      },
    },
  },
});
