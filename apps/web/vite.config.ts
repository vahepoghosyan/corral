import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const apiTarget = process.env.VITE_API_PROXY ?? 'http://localhost:3000';
// Absolute site URL for canonical/Open Graph tags (link previews need absolute image URLs).
// Set at build time, e.g. PUBLIC_URL=https://corral.example.com; empty keeps them root-relative.
const publicUrl = (process.env.PUBLIC_URL ?? '').replace(/\/+$/, '');

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    { name: 'public-url', transformIndexHtml: (html) => html.replaceAll('%PUBLIC_URL%', publicUrl) },
  ],
  resolve: {
    alias: {
      // Use the shared package from source so the browser gets ESM, not the CJS build.
      '@corral/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': apiTarget,
      '/socket.io': { target: apiTarget, ws: true },
    },
  },
});
