import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            FIN_SETUP_TOKEN: 'setup-test',
            GEMINI_API_KEY: 'test',
            ADMIN_PASSWORD: 'admin-test',
            FINANCE_HOST: 'finance.tomatrailers.com', // .dev.vars may blank it for local dev
          },
        },
      }),
    ],
    test: { setupFiles: ['./tests/apply-migrations.js'] },
  };
});
