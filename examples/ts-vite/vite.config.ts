// import path from 'path';
import { defineConfig } from 'vite'
import checker from 'vite-plugin-checker';
import eslint from 'vite-plugin-eslint';
import react from '@vitejs/plugin-react'
import wasm from "vite-plugin-wasm";
import topLevelAwait from "vite-plugin-top-level-await";
import wgslRollup from '@use-gpu/wgsl-loader/rollup';

// https://vitejs.dev/config/
export default defineConfig({
  base: '',
  plugins: [
    wasm(),
    topLevelAwait(),
    react(),
    eslint(),
    checker({
      typescript: true,
    }),
    wgslRollup(),
  ],
  optimizeDeps: {
    // if you were developing use-gpu packages locally, uncomment this line so that Vite
    // pre-bundles the local package for HMR and dependency graph to work correctly
    // include: ['@use-gpu/live'],
  },

  server: {
    port: 8080,
    // if you were developing use-gpu packages locally, uncomment this line so that Vite
    // allows serving files from the packages directory so linked packages work correctly
    // fs: {
    //   allow: [path.resolve(__dirname, '../../')],
    // },
  },
  preview: {
    port: 8080,
  },
  build: {
    outDir: './dist',
    emptyOutDir: true,
  }
});
