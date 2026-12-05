import { body, cleanTags, err, guard, json } from "@/lib/api";
import { enrichBookmark, getBookmark, listBookmarks, saveBookmark } from "@/lib/bookmarks";

export const dynamic = "force-dynamic";
// Used by the Chrome extension and by scripts/shortcuts. GET ?q=words&tag=name&limit=50 lists; POST {"url","title?","notes?","tags?"} saves.
export function GET(req: Request) {
  const g = guard(req, "bookmarks"); if (g) return g;
  const p = new URL(req.url).searchParams;
  return json({ bookmarks: listBookmarks({ q: p.get("q") ?? undefined, tag: p.get("tag") ?? undefined, limit: Number(p.get("limit")) || 50 }) });
}
export async function POST(req: Request) {
  const g = guard(req, "bookmarks"); if (g) return g;
  try {
    const b = cleanTags(await body(req)) as { url?: unknown; title?: unknown; notes?: unknown; tags?: string[] };
    if (typeof b.url !== "string") return err("Send JSON like {\"url\":\"https://example.com\",\"tags\":\"reading\"}", 400);
    const r = saveBookmark({ url: b.url, title: typeof b.title === "string" ? b.title : undefined, notes: typeof b.notes === "string" ? b.notes : undefined, tags: b.tags, source: "api" });
    if (r.created) await enrichBookmark(r.id);
    return json({ bookmark: getBookmark(r.id), created: r.created }, r.created ? 201 : 200);
  } catch (e) { return err((e as Error).message, 400); }
}
