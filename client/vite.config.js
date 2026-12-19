import path from 'path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import syncvibeSeoPlugin from './vite-seo-plugin.js';

export default defineConfig({
  server: {
    allowedHosts: ['.thakur.dev', '.tunl.online'],
  },
  plugins: [
    react({
      babel: {
        plugins: ['babel-plugin-react-compiler'],
      },
    }),
    syncvibeSeoPlugin(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
