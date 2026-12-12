import { beforeAll, describe, expect, it } from "vitest";
import { callTool, signUpAndGetToken } from "./helpers";

let token: string;
beforeAll(async () => {
  token = await signUpAndGetToken("notes-user@example.com");
});

/** Calls one tool as the signed-in test user. */
const call = (name: string, args: Record<string, unknown>, _id = 1) => callTool(token, name, args);

describe("notes tools", () => {
  it("creates, lists, reads and deletes a note (stored in KV)", async () => {
    const created = await call("create_note", { title: "Call Ali Traders", body: "Ask about the March order.", tags: ["follow-up"] });
    expect(created.isError).toBeFalsy();
    const id = created.structuredContent.note.id;

    const listed = await call("list_notes", {});
    expect(listed.structuredContent.notes.map((n: { id: string }) => n.id)).toContain(id);

    const read = await call("get_note", { id });
    expect(read.structuredContent.note.body).toBe("Ask about the March order.");

    const deleted = await call("delete_note", { id });
    expect(deleted.structuredContent.deletedId).toBe(id);

    const gone = await call("get_note", { id });
    expect(gone.isError).toBe(true);
    expect(gone.content[0].text).toContain("list_notes");
  });

  it("returns a recoverable error, not a crash, for an unknown note", async () => {
    const result = await call("delete_note", { id: crypto.randomUUID() });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/No note has the ID/);
  });

  it("rejects invalid input through the schema", async () => {
    const result = await call("create_note", { title: "", body: "x" });
    expect(result.isError).toBe(true);
  });

  it("answers 20 concurrent create_note calls, each with its own title", async () => {
    const titles = Array.from({ length: 20 }, (_, i) => `Note ${i}`);
    const results = await Promise.all(titles.map((t, i) => call("create_note", { title: t, body: "b" }, i)));
    results.forEach((r, i) => expect(r.structuredContent.note.title).toBe(titles[i]));
  });
});
