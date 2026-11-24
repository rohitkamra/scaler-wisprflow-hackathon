import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(async () => {
  const plugins = [react(), tailwindcss()];
  // HTTPS=1 npm run dev  -> self-signed HTTPS so phones on the same Wi-Fi can use the microphone
  if (process.env.HTTPS) plugins.push((await import('@vitejs/plugin-basic-ssl')).default());
  return {
    root: 'web',
    plugins,
    server: {
      host: true,
      port: 5173,
      proxy: { '/api': 'http://localhost:3001' },
      fs: { allow: ['..'] },
    },
    preview: { host: true, port: 5173, proxy: { '/api': 'http://localhost:3001' } },
    build: { outDir: '../dist', emptyOutDir: true },
  };
});
