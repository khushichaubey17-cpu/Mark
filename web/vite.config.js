import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Where /api goes in dev and preview. Point it at a throwaway server to test
// against a database that is not the real one:
//   VITE_API_TARGET=http://localhost:8791 npm run dev
const apiTarget = process.env.VITE_API_TARGET || 'http://localhost:8778';
const proxy = { '/api': { target: apiTarget, changeOrigin: true } };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  build: {
    rollupOptions: {
      output: {
        // React and the router change far less often than the app, so they
        // get their own long-lived cache entry.
        manualChunks: { react: ['react', 'react-dom', 'react-router-dom'] },
        experimentalMinChunkSize: 8000,
      },
    },
  },
});
