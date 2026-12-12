import { env } from "cloudflare:workers";
import { applyD1Migrations } from "cloudflare:test";

// Each test file gets a fresh D1; create Better Auth's tables before the tests run.
const testEnv = env as unknown as Env & { TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1] };
await applyD1Migrations(testEnv.AUTH_DB, testEnv.TEST_MIGRATIONS);
