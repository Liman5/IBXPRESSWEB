import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(async () => {
  const mdx = (await import('@mdx-js/rollup')).default;
  return {
    plugins: [react(), mdx()],
    server: {
      // Proxy /api to mock server in development. Adjust port if your mock uses another one.
      proxy: {
        '/api': {
          target: 'http://localhost:4001',
          changeOrigin: true,
          secure: false,
        },
      },
    },
  };
});
