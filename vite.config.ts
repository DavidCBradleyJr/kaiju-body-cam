import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Exposes `virtual:kaiju-asset`, whose default export is the kaiju.glb URL or null.
 * The check happens on disk, so the browser never requests a file that is not there.
 */
function kaijuAsset(): Plugin {
  const id = 'virtual:kaiju-asset';
  const resolved = '\0' + id;
  const file = resolve(import.meta.dirname, 'public/models/kaiju.glb');
  return {
    name: 'kaiju-asset',
    resolveId: (source) => (source === id ? resolved : null),
    load(source) {
      if (source !== resolved) return null;
      return `export default ${existsSync(file) ? 'import.meta.env.BASE_URL + "models/kaiju.glb"' : 'null'};`;
    },
    configureServer(server) {
      const refresh = (path: string) => {
        if (resolve(path) !== file) return;
        const mod = server.moduleGraph.getModuleById(resolved);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.add(resolve(import.meta.dirname, 'public/models'));
      server.watcher.on('add', refresh).on('unlink', refresh).on('change', refresh);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [kaijuAsset()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  optimizeDeps: { include: ['@mediapipe/tasks-vision'] },
});
