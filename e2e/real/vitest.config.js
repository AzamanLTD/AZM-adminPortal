// The real-backend suite (npm run test:real). Skipped unless REAL_API_URL is
// set; see e2e/real/lib/env.js for what it reads.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export default defineConfig({
  root,
  resolve: { alias: { '@': path.join(root, 'src') } },
  test: {
    include: ['e2e/real/**/*.test.js'],
    globalSetup: ['e2e/real/global-setup.js'],
    environment: 'node',
    testTimeout: 300_000,
    hookTimeout: 300_000,
    fileParallelism: false,
    pool: 'forks',
    sequence: { concurrent: false },
  },
});
