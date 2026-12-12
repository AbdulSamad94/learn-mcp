// Used only by `npx auth generate` to write the D1 migration. It lists the SAME
// plugins as src/auth.ts (the schema depends on them) but has no Worker bindings,
// because the CLI runs in Node, where "cloudflare:workers" doesn't exist.
// If you add or remove a plugin in src/auth.ts, change it here too and regenerate.
import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";

export const auth = betterAuth({
  baseURL: "http://localhost:8787",
  secret: "schema-generation-only-not-a-real-secret",
  // An empty in-memory SQLite (same dialect as D1), so the CLI diffs against nothing.
  database: new DatabaseSync(":memory:"),
  emailAndPassword: { enabled: true },
  plugins: [
    organization(),
    jwt(),
    mcp({ resource: "http://localhost:8787/mcp", loginPage: "/login", consentPage: "/consent" }),
    cimd({ fetchClientMetadataResource: (input, init) => fetch(input, init), metadataProfile: "mcp-2026-07-28" }),
  ],
});
