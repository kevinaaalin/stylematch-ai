import { existsSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import { localCachePolicy } from './scripts/local-cache-policy.mjs'

function blockTigiCorpus(server) {
  server.middlewares.use((req, res, next) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
    catch { res.writeHead(400).end(); return; }
    if (/(?:^|[\\/])tigi-corpus(?:[\\/]|$)/i.test(pathname) || pathname === '/api/local/tigi-knowledge') {
      res.writeHead(404, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    next();
  });
}

const noPublicTigi = {
  name: 'no-public-tigi',
  configureServer: blockTigiCorpus,
  configurePreviewServer: blockTigiCorpus,
  buildStart() {
    if (existsSync(new URL('./public/tigi-corpus', import.meta.url))) {
      this.error('Refusing to bundle TIGI corpus from public/.');
    }
  },
};
export default defineConfig({
  base: './',
  plugins: [noPublicTigi, localCachePolicy(), react(), {
    name: 'pages-source-revision',
    apply: 'build',
    transformIndexHtml() {
      const revision = process.env.GITHUB_SHA;
      return /^[a-f0-9]{40}$/.test(revision || '') ? [
        { tag: 'meta', attrs: { name: 'stylematch-source-revision', content: revision }, injectTo: 'head' },
      ] : [];
    },
  }],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    fs: {deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/tigi-corpus/**']},
    host: '127.0.0.1',
    port: 4173,
  },
});
