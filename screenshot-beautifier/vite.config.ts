import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ['@jsquash/webp/encode', '@jsquash/webp/decode'],
    include: ['fflate'],
  },
  worker: {
    format: 'es',
  },
});
