import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import solid from 'vite-plugin-solid'

export default defineConfig({
  plugins: [tailwindcss(), solid()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
    conditions: ['solid', 'development', 'browser'],
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:9000',
      '/healthz': 'http://127.0.0.1:9000',
      '/readyz': 'http://127.0.0.1:9000',
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    server: {
      deps: {
        inline: [
          /solid-js/,
          /@solidjs\/meta/,
          /@solidjs\/testing-library/,
          /@tanstack\/solid-router/,
          /@tanstack\/solid-query/,
          /@kobalte\/core/,
          /lucide-solid/,
        ],
      },
    },
  },
})
