import { defineConfig } from 'vitest/config';

// Unit tests run in plain Node; the Cloudflare plugin in vite.config.ts is for dev and build only.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: { include: ['src/**/*.test.ts'] },
});
