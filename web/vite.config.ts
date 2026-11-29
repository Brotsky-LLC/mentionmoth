import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  plugins: [react(), tailwindcss()],
  // coss ui components are vendored in src/coss and keep their upstream @coss/ui/* import paths
  resolve: { alias: { '@coss/ui': fileURLToPath(new URL('./src/coss', import.meta.url)) } },
  build: { outDir: fileURLToPath(new URL('../dist', import.meta.url)), emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:3737', '/spot': 'http://127.0.0.1:3737' } },
});
