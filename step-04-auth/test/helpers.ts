import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";

const BASE = "http://localhost:8787";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
};

/** Sends a request to the Worker, exactly as a client would over the network. */
export const send = (path: string, init?: RequestInit) => exports.default.fetch(BASE + path, init);

function b64url(bytes: ArrayBuffer | Uint8Array): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Keeps only the signed part of the login page's query, as our /login page does. */
function signedQuery(search: string): string {
  const p = new URLSearchParams(search);
  const names = new Set(p.getAll("ba_param"));
  const out = new URLSearchParams();
  for (const [k, v] of p) if (k === "sig" || k === "ba_param" || names.has(k)) out.append(k, v);
  return out.toString();
}

/** Better Auth answers a browser with a 302 and a script with JSON { url }; accept both. */
async function nextUrl(res: Response): Promise<string> {
  const location = res.headers.get("location");
  if (location) return location;
  const data = (await res.json()) as { url?: string };
  if (!data.url) throw new Error(`Expected a redirect, got ${res.status} ${JSON.stringify(data)}`);
  return data.url;
}

/**
 * Runs the real OAuth flow a connector runs: register a client, start authorization
 * with PKCE, sign up on our login page's API, consent, and swap the code for a token.
 */
export async function signUpAndGetToken(email: string): Promise<string> {
  let cookie = "";
  const post = async (path: string, body: unknown) => {
    const res = await send(`/api/auth${path}`, {
      redirect: "manual",
      method: "POST",
      headers: { "content-type": "application/json", cookie, origin: BASE },
      body: JSON.stringify(body),
    });
    const set = res.headers.getSetCookie().map((c) => c.split(";")[0]);
    if (set.length) cookie = set.join("; ");
    return res;
  };

  const reg = await send("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "vitest", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }),
  });
  const { client_id } = (await reg.json()) as { client_id: string };

  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const authorize = new URLSearchParams({
    response_type: "code", client_id, redirect_uri: REDIRECT, scope: "openid profile email offline_access",
    state: "x", code_challenge: challenge, code_challenge_method: "S256", resource: `${BASE}/mcp`,
  });
  const start = await nextUrl(await send(`/api/auth/oauth2/authorize?${authorize}`, { redirect: "manual" }));
  const oauth_query = signedQuery(new URL(start, BASE).search);

  const consentUrl = new URL(await nextUrl(await post("/sign-up/email", { email, password: "correct-horse-battery", name: email.split("@")[0], oauth_query })), BASE);
  expect(consentUrl.pathname).toBe("/consent");
  const done = await nextUrl(await post("/oauth2/consent", { accept: true, oauth_query: signedQuery(consentUrl.search) }));
  const code = new URL(done).searchParams.get("code")!;

  const token = await send("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id, code_verifier: verifier, resource: `${BASE}/mcp` }),
  });
  const tokenBody = (await token.json()) as { access_token?: string };
  const access_token = tokenBody.access_token;
  if (!access_token) throw new Error(`No token: ${token.status} ${JSON.stringify(tokenBody)}`);
  return access_token;
}

export type ToolResult = {
  content: { type: string; text: string }[];
  structuredContent?: any; // eslint-disable-line -- shape differs per tool; each test checks the fields it needs
  isError?: boolean;
};

/** Sends any MCP request to /mcp with a bearer token (or none). Returns the raw Response. */
export function mcpRequest(token: string | undefined, method: string, params: Record<string, unknown> = {}, name?: string) {
  return send("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": method,
      host: "localhost:8787", // real clients always send Host; the MCP handler checks it
      ...(name ? { "mcp-name": name } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: META } }),
  });
}

/** Calls one tool as the signed-in user behind `token`. */
export async function callTool(token: string, name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  const res = await mcpRequest(token, "tools/call", { name, arguments: args }, name);
  expect(res.status).toBe(200);
  return ((await res.json()) as { result: ToolResult }).result;
}

/** Changes a user's role directly in D1, as a company admin would. */
export async function setRole(email: string, role: string): Promise<void> {
  await env.AUTH_DB.prepare("UPDATE member SET role = ? WHERE userId = (SELECT id FROM user WHERE email = ?)").bind(role, email).run();
}
