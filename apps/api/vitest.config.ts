import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.jsonc' } })],
  // The first request in workerd bundles the whole Worker, which takes 5–10 s on a cold cache.
  test: { testTimeout: 30_000 },
});
