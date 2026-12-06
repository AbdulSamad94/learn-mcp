import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

// Runs the tests inside the real Workers runtime (workerd), using wrangler.jsonc.
export default defineConfig({
  test: { testTimeout: 15_000 },
  plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
});
