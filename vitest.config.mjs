import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          // The binding needs somebody to exist; the tests bring their own answers.
          workers: [{ name: 'toma-auth', modules: true, compatibilityDate: '2026-12-01', script: "import { WorkerEntrypoint } from 'cloudflare:workers'; export class Sites extends WorkerEntrypoint {} export default { fetch: () => new Response() }" }],
          bindings: {
            TEST_MIGRATIONS: migrations,
            FIN_SETUP_TOKEN: 'setup-test',
            GEMINI_API_KEY: 'test',
            ADMIN_PASSWORD: 'admin-test',
            GOOGLE_CLIENT_ID: 'test-client',
            GOOGLE_CLIENT_SECRET: 'test-secret',
            OWNER_EMAIL: 'owner@example.test',
            FINANCE_GOOGLE: '', // the older tests sign in with a password; google.test.js switches it on
            ENTERPRISE_HOST: 'enterprise.tomatrailers.com',
            FINANCE_HOST: 'finance.tomatrailers.com', // .dev.vars may blank it for local dev
          },
        },
      }),
    ],
    // site/ is the tomatrailers-site Worker, with its own config (site/vitest.config.mjs).
    test: { setupFiles: ['./tests/apply-migrations.js'], exclude: ['**/node_modules/**', 'site/**'] },
  };
});
