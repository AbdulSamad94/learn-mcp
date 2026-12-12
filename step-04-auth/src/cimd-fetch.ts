/**
 * Fetches a Client ID Metadata Document (the client_id URL Claude or ChatGPT gives us).
 *
 * Better Auth ships a Node fetcher that pins DNS, but it needs node:dns and node:https,
 * so on Workers we use fetch with these rules instead:
 * - HTTPS only, and no credentials in the URL.
 * - Never follow redirects (301, 302, 303, 307, 308): a redirect could point at a
 *   different site, so we return it and Better Auth rejects it.
 * - Let 304 Not Modified through: Better Auth revalidates a cached document with
 *   If-None-Match and expects 304 back.
 * - A timeout, so a slow client host can't hold the sign-in open.
 * Workers' fetch can't reach private network addresses, which covers most SSRF risk.
 */
export const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export function makeClientMetadataFetcher(doFetch: FetchLike) {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.protocol !== "https:") throw new TypeError("Client metadata must be served over HTTPS");
    if (url.username || url.password) throw new TypeError("Client metadata URL must not contain credentials");

    const response = await doFetch(url, {
      ...init,
      redirect: "manual",
      signal: init?.signal ?? AbortSignal.timeout(5_000),
    });

    // Hand redirects back unfollowed; Better Auth treats them as a failed lookup.
    if (REDIRECT_STATUSES.has(response.status)) {
      return new Response(null, { status: response.status, headers: response.headers });
    }
    // 304 and 2xx (and other errors) pass through for Better Auth to handle.
    return response;
  };
}

export const fetchClientMetadata = makeClientMetadataFetcher((input, init) => fetch(input, init));
