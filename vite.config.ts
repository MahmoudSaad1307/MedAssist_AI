import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Optional: set API_PROXY_TARGET in .env.local (and VITE_API_BASE_URL=/) to have this dev server pass every
  // /api request on to the backend, so the browser only ever talks to this one address. Unset, nothing changes.
  const loaded = loadEnv(mode, process.cwd(), '');
  const API_PROXY_TARGET = loaded.API_PROXY_TARGET;
  const rawApiBase = (loaded.VITE_API_BASE_URL || '').trim();
  const prodApiBase =
    !rawApiBase || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(rawApiBase)
      ? ''
      : rawApiBase;

  return {
    define: {
      __MOCKS_ENABLED__: JSON.stringify(mode !== 'production'),
      ...(mode === 'production'
        ? { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(prodApiBase) }
        : {}),
    },
    plugins: [
      react(),
      tailwindcss(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: 3000,
      open: false,
      proxy: API_PROXY_TARGET ? { '/api': API_PROXY_TARGET } : undefined,
      watch: {
        ignored: ['**/gateway/**', '**/n8n-workflows/**', '**/db/**'],
      },
    },
    build: {
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom', 'react-router-dom'],
            'vendor-query': ['@tanstack/react-query'],
            'vendor-radix': [
              '@radix-ui/react-dialog',
              '@radix-ui/react-tabs',
              '@radix-ui/react-accordion',
              '@radix-ui/react-select',
              '@radix-ui/react-toast',
              '@radix-ui/react-tooltip',
              '@radix-ui/react-radio-group',
              '@radix-ui/react-slot',
            ],
          },
        },
      },
    },
  };
});
