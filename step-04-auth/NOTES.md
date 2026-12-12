# Step 04 notes: auth, companies and roles

**Live MCP URL:** https://learn-mcp-step-04.abdulsamad94.workers.dev/mcp

The notes server from steps 2 and 3, now behind sign-in. Every user signs in through OAuth when they add the connector, belongs to a company with a role, and sees only their own notes.

## What I built

| Piece | Where | What it does |
| --- | --- | --- |
| Better Auth | `src/auth.ts` | Email and password sign-in, the OAuth 2.1 server (`mcp()`), JWT access tokens (`jwt()`), companies and roles (`organization()`), Client ID Metadata Documents (`cimd()`) |
| D1 `learn-mcp-step-04-auth` | `migrations/0001_better_auth.sql` | Auth data only: users, sessions, companies, members, OAuth clients, consents and tokens |
| CIMD fetcher | `src/cimd-fetch.ts` | Fetches a client's metadata document on Workers: HTTPS only, never follows redirects, lets 304 through, 5 s timeout |
| Login and consent pages | `src/pages.ts` | `/login` (sign in or create an account) and `/consent` (Allow or Deny) |
| The `/mcp` gate | `src/index.ts` (`protectedMcp`) | Verifies the token, then looks up the membership and role in D1 on every request |
| Identity in tools | `src/identity.ts` | `currentIdentity()` gives tools the user, company and role |
| Per-user notes | `src/notes.ts` | KV keys `org:<orgId>:user:<userId>:note:<noteId>`; listing uses only that prefix |
| Admin-only tool | `list_company_members` | Lists the company's people; members get a clear `403 Forbidden` error |

### How a request finds its user and company

1. Claude or ChatGPT calls `/mcp` with no token and gets **401** with `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp"`.
2. It reads that document, finds the auth server (`/api/auth`) and its metadata at `/.well-known/oauth-authorization-server/api/auth`.
3. It identifies itself with a **Client ID Metadata Document**: its `client_id` is a URL (for ChatGPT `https://chatgpt.com/oauth/client.json`) that our server fetches to learn its name and allowed redirect URIs.
4. The person signs in on `/login` (a first sign-up creates a **personal company** where they are the `owner`), then clicks **Allow** on `/consent`.
5. When the grant is made, `postLogin.consentReferenceId` records the **company** the user signed in with, and `customAccessTokenClaims` puts it in the token as `org_id`. The user is the token's `sub`.
6. On every `/mcp` call, `requireMcpAuth` checks the token's signature (against our JWKS), issuer, audience (exactly this `/mcp` URL), expiry and `azp`. Then the gate looks up `member` in D1 for that user **and** that company. No row means 403, so removing someone works on their next call. The role comes from that row, never from the token, so a demotion also works at once.
7. Tools read the identity with `currentIdentity()`. **No tool takes a user or company ID as input.**

### Client registration: which one each app uses

- **Client ID Metadata Documents (preferred by the 2026-07-28 spec):** the server advertises `client_id_metadata_document_supported: true`. ChatGPT uses it (checked live: our server fetched `https://chatgpt.com/oauth/client.json`, accepted its redirect URI and showed our login page). Claude picks CIMD or DCR itself; both are supported, and which one it used shows up in the `oauthClient` table in D1 (a URL `clientId` means CIMD).
- **Dynamic Client Registration (`/api/auth/oauth2/register`):** kept on only as the fallback the spec still allows, for clients that don't support CIMD (and for our tests).

## Tests (`npm test`, 22 passing)

- `test/auth.test.ts`: 401 with discovery info without a token; a forged token is refused; metadata is published; **a new user gets their own company as owner**; **user B can't list, read or delete user A's note**; **a member gets 403 from the admin tool** (demoted after sign-in, same token); **a removed user is locked out** on the next request.
- `test/cimd-fetch.test.ts`: refuses 301, 302, 303, 307 and 308 redirects; lets 304 Not Modified through; refuses plain HTTP and URLs with credentials.
- `test/notes.test.ts`, `test/resources-prompts.test.ts`: the step 2 and 3 tests, now run as a signed-in user. Each test gets a real token through the whole OAuth flow (`test/helpers.ts`).

## Security review

| Area | What we do |
| --- | --- |
| Token validation | Signature from our own JWKS, `iss`, `aud` must be this `/mcp` URL (a token for another resource is refused), `exp`, and `azp` required. Forged and missing tokens get 401. |
| Authorization | Membership and role re-read from D1 on every request; tenant comes only from the verified token; KV keys are built from those IDs only. |
| Redirect URIs | Exact match against the client's registered or CIMD-published list; HTTPS required except loopback. PKCE (S256) is required. |
| CIMD fetch | HTTPS only, no credentials in URL, redirects (301/302/303/307/308) returned unfollowed and so rejected, 304 allowed for revalidation, 5 s timeout. Workers can't reach private network addresses. |
| Secrets | `BETTER_AUTH_SECRET` is a Wrangler secret in production and in the git-ignored `.dev.vars` locally. Only `.dev.vars.example` is committed. |
| CORS and pages | Better Auth only trusts our own origin for cookie requests. `/login` and `/consent` send `X-Frame-Options: DENY`, a strict CSP and `no-store`, so they can't be framed (clickjacking) or cached. |
| Known gaps | Email addresses aren't verified (no email sending yet). Better Auth's built-in rate limiting stores counts per isolate, so it is weak on Workers; a KV- or Durable Object-backed limiter comes later (step 11). Destructive tools still have no confirmation (step 16). |

## Things that went wrong and how they were fixed

- **`ZodLazy is not a constructor` at startup.** Better Auth imports `zod/v4` and our code imports `zod`, so the bundle had two copies. Fixed with `"alias": { "zod/v4": "zod" }` in `wrangler.jsonc`.
- **Better Auth's Node CIMD fetcher** needs `node:dns` and `node:https`, so I wrote a small fetch-based one for Workers (`src/cimd-fetch.ts`).
- **Schema generation.** `npx auth generate` runs in Node, where `cloudflare:workers` doesn't exist, so `scripts/auth-schema.config.ts` repeats the plugin list with an in-memory SQLite database. If a plugin changes in `src/auth.ts`, change it there too and regenerate.
- **Tests got 403 "Missing Host header"** because test requests have no Host; real clients always send one, so the test helper adds it.

## Run, test, deploy

```bash
cd step-04-auth
npm install
cp .dev.vars.example .dev.vars        # then put a real secret in it: openssl rand -base64 32
npx wrangler d1 migrations apply learn-mcp-step-04-auth --local
npm run dev                            # http://localhost:8787/mcp
npm test
npm run typecheck
# production (once): npx wrangler secret put BETTER_AUTH_SECRET
#                    npx wrangler d1 migrations apply learn-mcp-step-04-auth --remote
npm run deploy
```

## Connecting and signing in

**claude.ai / Claude Desktop:** Settings → Connectors → Add custom connector → paste the live URL → **Connect**. A sign-in tab opens: click **New here? Create an account**, sign up, then **Allow**. Turn off the step 01 to 03 connectors in the chat.

**ChatGPT:** Settings → Apps / Connectors (developer mode) → Create → paste the live URL, authentication **OAuth** → it opens the same sign-in page → sign in → **Allow**. Test ChatGPT against the deployed URL, not `npm run dev`.

Test prompts:

```text
Add to my Stockroom notes: title "Ali Traders call", tags "follow-up", body "Ali wants 200 units of rice by Friday."
```
```text
List my Stockroom notes.
```
```text
List the members of my Stockroom company.
```

## Screenshots

- `claude.png`: signing in and using my own notes in Claude
- `chatgpt.png`: signing in and using my own notes in ChatGPT

## Project defence

Video link: _(add your link here)_

## Reflection

- **What I learned: first time doing auth with a mcp, so got to know how mcp auth works, differnce between CIMD vs DCR, Where do abc and xyz in the KV key come from, etc**
- **What was hard and how I got past it: got typeerror in runtime, so fixed it, hard to understand some concepts like CIMD, KV key, so understood them**
- **What I will learn next on my own: relational databases**
