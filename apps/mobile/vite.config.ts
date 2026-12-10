import { resolve } from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  resolve: {
    alias: {
      '@onechat/shared/channels': resolve(__dirname, '../../packages/shared/src/channels.ts'),
      '@onechat/shared': resolve(__dirname, '../../packages/shared/src/index.ts'),
      '@mobile': resolve(__dirname, 'src'),
    },
  },
  plugins: [react()],
  server: {
    port: 5175,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
