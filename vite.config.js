import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import { localCachePolicy } from './scripts/local-cache-policy.mjs'

export default defineConfig({
  base: './',
  plugins: [localCachePolicy(), react(), {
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
    host: '127.0.0.1',
    port: 4173,
  },
});
