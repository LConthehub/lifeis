import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.API_PROXY_TARGET || 'http://localhost:8020';

export default defineConfig({
  plugins: [react()],
  build: {
    // A font packed into the styles is blocked by Life Is's own page rule (font-src 'self'), so fonts always stay files.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf)$/.test(file) ? false : undefined),
  },
  server: {
    host: true,
    port: 5173,
    watch: { usePolling: true },
    headers: { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' },
    proxy: { '/api': { target: apiTarget, changeOrigin: true } },
  },
});
