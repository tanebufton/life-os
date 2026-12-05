// Bookmarks: links you want to keep, with a title, notes and tags. Kept apart from tasks so the board stays for things to do.
import { db } from "./db";
import { entityTags, idsWithTag, setEntityTags, tagsFor } from "./entitytags";
import { fetchPageTitle } from "./misc";
import { deleteTask, getTask, queryTasks } from "./tasks";
import { firstUrl, hostOf } from "./ui";

export type Bookmark = { id: number; url: string; title: string; notes: string; source: string; project_id: number | null; project_name: string | null; project_color: string | null; created_at: string; updated_at: string; tags: string[] };
type Row = Omit<Bookmark, "tags">;
const SELECT = "SELECT b.*, p.name AS project_name, p.color AS project_color FROM bookmarks b LEFT JOIN projects p ON p.id=b.project_id";

/** A usable http(s) address, or an error. "example.com/x" becomes "https://example.com/x". */
export function normalizeUrl(raw: string): string {
  let s = raw.trim(); if (!s) throw new Error("Paste a link first");
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = "https://" + s.replace(/^\/+/, "");
  let u: URL; try { u = new URL(s); } catch { throw new Error("That doesn't look like a link"); }
  if (!["http:", "https:"].includes(u.protocol) || !u.hostname.includes(".") && u.hostname !== "localhost") throw new Error("That doesn't look like a link");
  if (u.href.length > 2000) throw new Error("That link is too long");
  return u.href;
}
const withTags = (rows: Row[]): Bookmark[] => { const m = tagsFor("bookmark", rows.map((r) => r.id)); return rows.map((r) => ({ ...r, tags: m.get(r.id) ?? [] })); };
export const getBookmark = (id: number): Bookmark | undefined => { const r = db.prepare(`${SELECT} WHERE b.id=?`).get(id) as Row | undefined; return r ? { ...r, tags: entityTags("bookmark", id) } : undefined; };
export const bookmarkByUrl = (url: string) => db.prepare("SELECT id FROM bookmarks WHERE url=?").get(url) as { id: number } | undefined;

const esc = (s: string) => s.replace(/[\\%_]/g, (c) => "\\" + c);
/** A project id that exists and isn't archived, or null. */
export function projectFor(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const r = (typeof v === "number" ? db.prepare("SELECT id FROM projects WHERE id=? AND archived=0").get(v) : db.prepare("SELECT id FROM projects WHERE (lower(name)=lower(?) OR id=?) AND archived=0").get(String(v).trim(), Number(v) || -1)) as { id: number } | undefined;
  if (!r) throw new Error(`No project called “${v}”`);
  return r.id;
}
/** Newest first. `q` matches every word against title, link and notes; `tag` narrows to one tag; `project` to one project (null = not filed). */
export function listBookmarks(o: { q?: string; tag?: string; project?: number | null; limit?: number } = {}): Bookmark[] {
  const terms = (o.q ?? "").trim().split(/\s+/).filter(Boolean), where: string[] = [], args: unknown[] = [];
  for (const w of terms) { where.push("(b.title LIKE ? ESCAPE '\\' OR b.url LIKE ? ESCAPE '\\' OR b.notes LIKE ? ESCAPE '\\')"); args.push(...Array(3).fill(`%${esc(w)}%`)); }
  if (o.tag) { const ids = idsWithTag("bookmark", o.tag); if (!ids.length) return []; where.push(`b.id IN (${ids.map(() => "?").join(",")})`); args.push(...ids); }
  if (o.project === null) where.push("b.project_id IS NULL"); else if (o.project !== undefined) { where.push("b.project_id=?"); args.push(o.project); }
  return withTags(db.prepare(`${SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY b.created_at DESC, b.id DESC LIMIT ?`).all(...args, Math.min(Math.max(o.limit ?? 500, 1), 2000)) as Row[]);
}
export const bookmarkCount = (project?: number) => ((project === undefined ? db.prepare("SELECT count(*) n FROM bookmarks").get() : db.prepare("SELECT count(*) n FROM bookmarks WHERE project_id=?").get(project)) as { n: number }).n;

export type BookmarkInput = { url: string; title?: string; notes?: string; tags?: string[]; source?: string; project_id?: number | null };
/**
 * Save a link. Saving one you already have doesn't make a duplicate: it adds any new notes and tags to the existing bookmark
 * (and takes the new title, or files it in a project, if one was given). Returns the id and whether it was new.
 */
export function saveBookmark(b: BookmarkInput): { id: number; created: boolean } {
  const url = normalizeUrl(b.url), title = (b.title ?? "").replace(/\s+/g, " ").trim().slice(0, 300), notes = (b.notes ?? "").trim().slice(0, 20000);
  return db.transaction(() => {
    const had = bookmarkByUrl(url);
    if (had) {
      const cur = getBookmark(had.id)!, moreNotes = notes && !cur.notes.includes(notes) ? [cur.notes, notes].filter(Boolean).join("\n\n") : cur.notes;
      db.prepare("UPDATE bookmarks SET title=?, notes=?, project_id=?, updated_at=datetime('now') WHERE id=?").run(title || cur.title, moreNotes, b.project_id ?? cur.project_id, had.id);
      if (b.tags?.length) setEntityTags("bookmark", had.id, [...cur.tags, ...b.tags]);
      return { id: had.id, created: false };
    }
    const id = Number(db.prepare("INSERT INTO bookmarks (url, title, notes, source, project_id) VALUES (?,?,?,?,?)").run(url, title || hostOf(url), notes, (b.source ?? "manual").slice(0, 20), b.project_id ?? null).lastInsertRowid);
    if (b.tags?.length) setEntityTags("bookmark", id, b.tags);
    return { id, created: true };
  })();
}
export function updateBookmark(id: number, p: { url?: string; title?: string; notes?: string; tags?: string[]; project_id?: number | null }): boolean {
  const cur = getBookmark(id); if (!cur) return false;
  const url = p.url !== undefined ? normalizeUrl(p.url) : cur.url;
  if (url !== cur.url && bookmarkByUrl(url)) throw new Error("You already have a bookmark for that link");
  const title = p.title !== undefined ? p.title.replace(/\s+/g, " ").trim().slice(0, 300) || hostOf(url) : cur.title;
  db.prepare("UPDATE bookmarks SET url=?, title=?, notes=?, project_id=?, updated_at=datetime('now') WHERE id=?").run(url, title, p.notes !== undefined ? p.notes.trim().slice(0, 20000) : cur.notes, p.project_id !== undefined ? p.project_id : cur.project_id, id);
  if (p.tags) setEntityTags("bookmark", id, p.tags);
  return true;
}
export function deleteBookmark(id: number): boolean {
  return db.transaction(() => { db.prepare("DELETE FROM entity_tags WHERE kind='bookmark' AND entity_id=?").run(id); return db.prepare("DELETE FROM bookmarks WHERE id=?").run(id).changes > 0; })();
}
/** If the title is still just the address (or its host), fetch the page's real title. Never throws. */
export async function enrichBookmark(id: number): Promise<boolean> {
  try {
    const b = getBookmark(id); if (!b || (b.title && b.title !== hostOf(b.url) && b.title !== b.url)) return false;
    const title = await fetchPageTitle(b.url); if (!title) return false;
    return db.prepare("UPDATE bookmarks SET title=? WHERE id=? AND title=?").run(title, id, b.title).changes > 0;
  } catch { return false; }
}

// ---------- moving link tasks over ----------
export type LinkTask = { id: number; title: string; url: string; tags: string[]; project: string | null; likely: boolean };
const LINKY_TAGS = ["shared", "clip", "link", "links", "read", "reading", "bookmark", "bookmarks"];
const bareLink = (title: string, url: string) => { const t = title.trim(); return t === url || t === hostOf(url) || /^https?:\/\/\S+$/.test(t); };
/**
 * Open tasks that carry a link. `likely` marks the ones that look like they were only ever a saved link (shared from the phone,
 * clipped from the browser, tagged like a reading list, or titled with just the address), so the review list can tick those first.
 */
export function linkTasks(): LinkTask[] {
  return queryTasks({ limit: 2000 }).filter((t) => !t.parent_id).flatMap((t) => {
    const url = firstUrl(t.title, t.notes); if (!url) return [];
    const likely = bareLink(t.title, url) || t.source === "share" || t.tags.some((g) => LINKY_TAGS.includes(g.toLowerCase()));
    return [{ id: t.id, title: t.title, url, tags: t.tags, project: t.project_name, likely }];
  });
}
/** Turn tasks into bookmarks, in the same project. Each task goes to Trash (restorable for 30 days), so nothing is lost. Returns the bookmark ids made or added to. */
export function tasksToBookmarks(ids: number[]): number[] {
  const out: number[] = [];
  for (const id of ids) {
    const t = getTask(id); if (!t || t.deleted_at) continue;
    const url = firstUrl(t.title, t.notes); if (!url) continue;
    let norm: string; try { norm = normalizeUrl(url); } catch { continue; }
    const notes = t.notes.split("\n").filter((l) => l.trim() !== url).join("\n").trim();
    out.push(db.transaction(() => { const r = saveBookmark({ url: norm, title: bareLink(t.title, url) ? "" : t.title.replace(url, "").trim(), notes, tags: t.tags, source: "task", project_id: t.project_id }); deleteTask(id); return r.id; })());
  }
  return out;
}
