import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        configure(proxy) {
          // FastAPI still receives its configured origin while developing through Vite.
          proxy.on('proxyReq', (request, original) => {
            if (original.headers.origin === 'http://127.0.0.1:5173') {
              request.setHeader('Origin', 'http://127.0.0.1:8000');
            }
          });
        },
      },
    },
  },
});
