import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');

// Serve the repository-level data files during dev and preview so the app can
// keep reading `../deployments.json` and `../errors.json` without copying or
// editing them. In production GitHub Pages serves those files from the repo
// root beside /scrub/dashboard/.
function repoDataPlugin() {
  const middleware = (req, res, next) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    const match = /^\/scrub\/(deployments|errors)\.json$/.exec(pathname);
    if (!match) return next();
    try {
      const body = fs.readFileSync(path.join(ROOT, `${match[1]}.json`));
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.setHeader('cache-control', 'no-store');
      res.end(body);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: String(err && err.message ? err.message : err) }));
    }
  };
  return {
    name: 'scrub-repo-data',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  base: '/scrub/dashboard/',
  publicDir: 'public',
  plugins: [repoDataPlugin()],
  esbuild: {
    jsx: 'automatic',
  },
  build: {
    outDir: '../dashboard',
    emptyOutDir: true,
    assetsDir: 'assets',
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
  },
});
