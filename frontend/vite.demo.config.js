// Builds the demo that runs in a visitor's browser, as plain files to be served from /demo/ (see
// scripts/build-browser-demo.mjs, which runs this and tidies the result). The usual builds are untouched by this one.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/demo/',
  plugins: [react()],
  define: { 'import.meta.env.VITE_BROWSER_DEMO': JSON.stringify('1') },
  build: {
    // A font packed into the styles is blocked by Life Is's own page rule (font-src 'self'), so fonts always stay files.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf)$/.test(file) ? false : undefined),
    outDir: 'dist-demo', emptyOutDir: true, rollupOptions: { input: 'demo.html' }, target: 'es2022',
  },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  server: { fs: { allow: ['..'] } },
});
