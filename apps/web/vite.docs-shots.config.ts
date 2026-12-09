// Test environment for the docs screenshots (apps/docs/scripts/shots.mts): DOCS_DS=fixtures serves the demo
// fixtures; DOCS_DS=db runs on an empty throwaway D1 in /tmp.
import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const db = process.env.DOCS_DS === 'db';

export default defineConfig({
  server: { port: db ? 5174 : 5175, strictPort: true },
  resolve: { tsconfigPaths: true },
  plugins: [
    cloudflare({
      viteEnvironment: { name: 'ssr' },
      configPath: '../../wrangler.jsonc',
      persistState: { path: '/tmp/seo-docs-db' },
      config: { vars: { DATA_SOURCE: db ? 'db' : 'fixtures' } },
    }),
    tailwindcss(),
    tanstackStart(),
    react(),
  ],
});
