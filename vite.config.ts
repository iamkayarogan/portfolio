import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist/web', emptyOutDir: true },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:4700', '/auth': 'http://127.0.0.1:4700' },
  },
  test: {
    root: '.',
    include: ['server/**/*.test.ts', 'web/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
});
