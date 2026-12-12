import { beforeAll, describe, expect, it } from "vitest";
import { callTool, mcpRequest, send, setRole, signUpAndGetToken } from "./helpers";

describe("the /mcp gate", () => {
  it("answers 401 with discovery info when there is no token", async () => {
    const res = await mcpRequest(undefined, "tools/list");
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain('resource_metadata="http://localhost:8787/.well-known/oauth-protected-resource/mcp"');
  });

  it("rejects a forged token", async () => {
    const res = await mcpRequest("eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.", "tools/list");
    expect(res.status).toBe(401);
  });

  it("publishes the metadata clients use to find the auth server", async () => {
    const resource = (await (await send("/.well-known/oauth-protected-resource/mcp")).json()) as Record<string, unknown>;
    expect(resource.resource).toBe("http://localhost:8787/mcp");
    const server = (await (await send("/.well-known/oauth-authorization-server/api/auth")).json()) as Record<string, unknown>;
    expect(server.client_id_metadata_document_supported).toBe(true);
    expect(server.code_challenge_methods_supported).toContain("S256");
  });
});

describe("tenant and user isolation", () => {
  let alice: string;
  let bob: string;
  beforeAll(async () => {
    alice = await signUpAndGetToken("alice@example.com");
    bob = await signUpAndGetToken("bob@example.com");
  });

  it("gives each new user their own company, where they are the owner", async () => {
    const members = await callTool(alice, "list_company_members");
    expect(members.structuredContent.members).toEqual([expect.objectContaining({ email: "alice@example.com", role: "owner" })]);
  });

  it("never lets one user list, read or delete another user's note", async () => {
    const created = await callTool(alice, "create_note", { title: "Alice's secret price", body: "Rice at 210/kg" });
    const id = created.structuredContent.note.id;

    const bobsList = await callTool(bob, "list_notes");
    expect(bobsList.structuredContent.notes.map((n: { id: string }) => n.id)).not.toContain(id);
    expect((await callTool(bob, "get_note", { id })).isError).toBe(true);
    expect((await callTool(bob, "delete_note", { id })).isError).toBe(true);

    // Alice still has it.
    expect((await callTool(alice, "get_note", { id })).structuredContent.note.title).toBe("Alice's secret price");
  });

  it("refuses the admin-only tool to a member, checking the role on every call", async () => {
    await setRole("bob@example.com", "member"); // demoted after he signed in: same token
    const result = await callTool(bob, "list_company_members");
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("403 Forbidden");
  });

  it("locks out a removed user on their next request", async () => {
    const carol = await signUpAndGetToken("carol@example.com");
    await callTool(carol, "list_notes"); // works while she is a member
    const { env } = await import("cloudflare:workers");
    await env.AUTH_DB.prepare("DELETE FROM member WHERE userId = (SELECT id FROM user WHERE email = ?)").bind("carol@example.com").run();
    const res = await mcpRequest(carol, "tools/list");
    expect(res.status).toBe(403);
  });
});
