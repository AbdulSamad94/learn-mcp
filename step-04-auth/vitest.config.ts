import path from "node:path";
import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";

// Runs the tests inside the real Workers runtime (workerd), using wrangler.jsonc.
export default defineConfig(async () => {
  // Read the D1 migrations in Node; test/apply-migrations.ts applies them inside the runtime.
  const migrations = await readD1Migrations(path.join(__dirname, "migrations"));
  return {
    test: { testTimeout: 20_000, setupFiles: ["./test/apply-migrations.ts"] },
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            // Test-only values: a throwaway secret and a local URL.
            BETTER_AUTH_SECRET: "test-only-secret-not-used-anywhere-else-0123456789",
            BETTER_AUTH_URL: "http://localhost:8787",
          },
        },
      }),
    ],
  };
});
