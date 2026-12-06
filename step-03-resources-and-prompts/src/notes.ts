import { z } from "zod";

/** One note as stored in KV under the key `note:<id>`. */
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

const PREFIX = "note:";

export async function saveNote(kv: KVNamespace, note: Note): Promise<void> {
  const metadata: NoteSummary = { id: note.id, title: note.title, tags: note.tags, createdAt: note.createdAt };
  await kv.put(PREFIX + note.id, JSON.stringify(note), { metadata });
}

export async function readNote(kv: KVNamespace, id: string): Promise<Note | null> {
  const raw = await kv.get(PREFIX + id, "json");
  return raw ? NoteSchema.parse(raw) : null;
}

export async function removeNote(kv: KVNamespace, id: string): Promise<boolean> {
  const key = PREFIX + id;
  if ((await kv.get(key)) === null) return false;
  await kv.delete(key);
  return true;
}

export async function listNoteSummaries(
  kv: KVNamespace,
  limit: number,
  cursor?: string,
): Promise<{ notes: NoteSummary[]; nextCursor?: string }> {
  const page = await kv.list<NoteSummary>({ prefix: PREFIX, limit, cursor });
  const notes = page.keys.flatMap((k) => (k.metadata ? [NoteSummarySchema.parse(k.metadata)] : []));
  return { notes, nextCursor: page.list_complete ? undefined : page.cursor };
}
