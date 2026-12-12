import { describe, expect, it } from "vitest";
import { makeClientMetadataFetcher } from "../src/cimd-fetch";

/** A fake network that always answers with the given status, and records what was asked. */
function fakeNetwork(status: number) {
  const seen: RequestInit[] = [];
  const fetcher = makeClientMetadataFetcher(async (_input, init) => {
    seen.push(init ?? {});
    const body = status === 304 || status >= 300 && status < 400 ? null : "{}";
    return new Response(body, { status, headers: status >= 300 && status < 400 && status !== 304 ? { location: "https://evil.example/x" } : {} });
  });
  return { fetcher, seen };
}

describe("Client ID Metadata Document fetcher", () => {
  for (const status of [301, 302, 303, 307, 308]) {
    it(`refuses to follow a ${status} redirect`, async () => {
      const { fetcher, seen } = fakeNetwork(status);
      const res = await fetcher("https://claude.ai/oauth/client.json");
      expect(res.status).toBe(status); // handed back unfollowed, so Better Auth rejects it
      expect(seen[0].redirect).toBe("manual");
    });
  }

  it("lets 304 Not Modified through for cache revalidation", async () => {
    const { fetcher } = fakeNetwork(304);
    const res = await fetcher("https://chatgpt.com/oauth/client.json", { headers: { "if-none-match": '"abc"' } });
    expect(res.status).toBe(304);
  });

  it("refuses plain HTTP and URLs with credentials", async () => {
    const { fetcher } = fakeNetwork(200);
    await expect(fetcher("http://claude.ai/oauth/client.json")).rejects.toThrow(/HTTPS/);
    await expect(fetcher("https://user:pw@claude.ai/oauth/client.json")).rejects.toThrow(/credentials/);
  });
});
