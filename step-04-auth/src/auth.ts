import { env } from "cloudflare:workers";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadata } from "./cimd-fetch";

/** The canonical URL of the MCP endpoint. Tokens are minted for this audience only. */
export const MCP_RESOURCE = `${env.BETTER_AUTH_URL}/mcp`;

/** The company (organization) a user belongs to, read from D1. Returns null if they have none. */
export async function findMembership(
  userId: string,
  orgId?: string,
): Promise<{ orgId: string; role: string } | null> {
  const row = orgId
    ? await env.AUTH_DB.prepare("SELECT organizationId, role FROM member WHERE userId = ? AND organizationId = ?")
        .bind(userId, orgId)
        .first<{ organizationId: string; role: string }>()
    : await env.AUTH_DB.prepare("SELECT organizationId, role FROM member WHERE userId = ? ORDER BY createdAt LIMIT 1")
        .bind(userId)
        .first<{ organizationId: string; role: string }>();
  return row ? { orgId: row.organizationId, role: row.role } : null;
}

/**
 * Better Auth, created once per Worker isolate. It keeps no request data in memory:
 * users, sessions, companies, OAuth clients and tokens all live in D1 (env.AUTH_DB).
 */
export const auth = betterAuth({
  // Where the auth server lives. It is also the token issuer (iss) clients check.
  baseURL: env.BETTER_AUTH_URL,
  // Signs cookies and the OAuth query. A Wrangler secret, never committed.
  secret: env.BETTER_AUTH_SECRET,
  // D1 is detected and used through Better Auth's built-in Kysely D1 dialect.
  database: env.AUTH_DB,
  // Users sign up and sign in with an email and password on our /login page.
  // (No email sending yet, so addresses aren't verified: fine for a bootcamp server.)
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  // The MCP and OAuth endpoints answer OAuth clients, not only our own pages.
  trustedOrigins: [env.BETTER_AUTH_URL],
  databaseHooks: {
    user: {
      create: {
        // First sign-up: give the user a personal company, where they are its admin ("owner" role).
        after: async (user) => {
          await auth.api.createOrganization({
            body: {
              name: `${user.name || user.email}'s company`,
              slug: `personal-${user.id.toLowerCase()}`,
              userId: user.id,
            },
          });
        },
      },
    },
  },
  plugins: [
    // Companies (tenants) with roles. Creators are "owner"; invited people are "member" or "admin".
    organization(),
    // Signs access tokens as JWTs and publishes the public keys at /api/auth/jwks.
    jwt(),
    // The OAuth 2.1 authorization server for MCP, plus the protected-resource metadata.
    mcp({
      resource: MCP_RESOURCE,
      loginPage: "/login",
      consentPage: "/consent",
      // Dynamic Client Registration stays on only as the fallback the spec still allows
      // for clients that don't use Client ID Metadata Documents.
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      // Tie each grant to the company the user signs in with. We never ask the model.
      postLogin: {
        page: "/login",
        shouldRedirect: () => false,
        consentReferenceId: async ({ user, session }) => {
          const active = (session as { activeOrganizationId?: string | null }).activeOrganizationId ?? undefined;
          const membership = await findMembership(user.id, active);
          if (!membership) throw new Error("This account doesn't belong to a company yet.");
          return membership.orgId;
        },
      },
      // Put the chosen company into the token as org_id, so /mcp knows the tenant.
      customAccessTokenClaims: ({ referenceId }) => (referenceId ? { org_id: referenceId } : {}),
    }),
    // Client ID Metadata Documents: the client_id is an HTTPS URL to the client's own
    // description, which we fetch (Claude and ChatGPT both use this).
    cimd({
      fetchClientMetadataResource: fetchClientMetadata,
      metadataProfile: "mcp-2026-07-28",
    }),
  ],
});
