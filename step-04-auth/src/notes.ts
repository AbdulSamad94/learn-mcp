import { z } from "zod";

/** One note as stored in KV under the key `org:<orgId>:user:<userId>:note:<id>`. */
export const NoteSchema = z.object({
  id: z.uuid().describe("The note's unique ID"),
  title: z.string().describe("Short title of the note"),
  body: z.string().describe("Full text of the note"),
  tags: z.array(z.string()).describe("Lowercase labels used to group notes"),
  createdAt: z.iso.datetime().describe("When the note was created, ISO 8601 in UTC"),
});
export type Note = z.infer<typeof NoteSchema>;

/** The small summary kept in KV metadata, so list_notes needs one KV call, not one per note. */
export const NoteSummarySchema = NoteSchema.pick({ id: true, title: true, tags: true, createdAt: true });
export type NoteSummary = z.infer<typeof NoteSummarySchema>;

/** Whose notes these are. Both IDs come from the verified token and D1, never from tool input. */
export interface Owner {
  orgId: string;
  userId: string;
}

/** Every key starts with the company, then the user, so a KV list can only ever see one user's notes. */
export function notePrefix(owner: Owner): string {
  return `org:${owner.orgId}:user:${owner.userId}:note:`;
}

export async function saveNote(kv: KVNamespace, owner: Owner, note: Note): Promise<void> {
  const metadata: NoteSummary = { id: note.id, title: note.title, tags: note.tags, createdAt: note.createdAt };
  await kv.put(notePrefix(owner) + note.id, JSON.stringify(note), { metadata });
}

export async function readNote(kv: KVNamespace, owner: Owner, id: string): Promise<Note | null> {
  const raw = await kv.get(notePrefix(owner) + id, "json");
  return raw ? NoteSchema.parse(raw) : null;
}

export async function removeNote(kv: KVNamespace, owner: Owner, id: string): Promise<boolean> {
  const key = notePrefix(owner) + id;
  if ((await kv.get(key)) === null) return false;
  await kv.delete(key);
  return true;
}

export async function listNoteSummaries(
  kv: KVNamespace,
  owner: Owner,
  limit: number,
  cursor?: string,
): Promise<{ notes: NoteSummary[]; nextCursor?: string }> {
  const page = await kv.list<NoteSummary>({ prefix: notePrefix(owner), limit, cursor });
  const notes = page.keys.flatMap((k) => (k.metadata ? [NoteSummarySchema.parse(k.metadata)] : []));
  return { notes, nextCursor: page.list_complete ? undefined : page.cursor };
}
