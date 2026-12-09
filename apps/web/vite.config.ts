import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173, strictPort: true },
  resolve: { tsconfigPaths: true },
  plugins: [
    cloudflare({
      viteEnvironment: { name: 'ssr' },
      configPath: '../../wrangler.jsonc',
      // The same local D1 that `pnpm db:migrate` and the Node scripts use.
      persistState: { path: '../api/.wrangler/state' },
      config: { vars: { DATA_SOURCE: process.env.DATA_SOURCE ?? 'fixtures' } },
    }),
    tailwindcss(),
    tanstackStart(),
    react(),
  ],
});
