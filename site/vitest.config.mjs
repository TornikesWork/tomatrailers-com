import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { fileURLToPath } from 'node:url';

// tomatrailers-site on its own: run with `npx vitest run --config site/vitest.config.mjs` (npm test runs both Workers).
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig(async () => ({
  root: here('./'),
  plugins: [
    cloudflareTest({
      wrangler: { configPath: here('./wrangler.jsonc') },
      miniflare: {
        // The FIN binding needs tomatrailers-com to exist; it answers with what it was asked, so the tests see what was handed over.
        workers: [{ name: 'tomatrailers-com', modules: true, compatibilityDate: '2026-12-01', script: "export default { fetch: (r) => new Response('fin ' + r.method + ' ' + new URL(r.url).pathname) }" }],
        bindings: { TEST_MIGRATIONS: await readD1Migrations(here('../migrations')) },
      },
    }),
  ],
  test: { include: ['test/**/*.test.js'], setupFiles: [here('../tests/apply-migrations.js')] },
}));
