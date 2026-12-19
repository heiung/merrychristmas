import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { localLettersApiPlugin } from './vite-plugins/localLettersApi.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), tailwindcss(), localLettersApiPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    target: 'es2022',
    cssCodeSplit: true,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('three/examples') || id.includes('/three/build/')) {
              return 'three-core';
            }
            if (
              id.includes('@react-three/postprocessing') ||
              id.includes('/postprocessing/')
            ) {
              return 'postproc';
            }
            if (id.includes('@react-three/')) {
              return 'r3f';
            }
            if (id.includes('@supabase/')) {
              return 'supabase';
            }
            if (id.includes('/zod/')) {
              return 'zod';
            }
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
  preview: {
    port: 4173,
    host: true,
  },
});
