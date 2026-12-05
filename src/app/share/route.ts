import { NextResponse } from "next/server";
import { createTask } from "@/lib/tasks";
import { enrichLinkTask } from "@/lib/misc";
import { enrichBookmark, saveBookmark } from "@/lib/bookmarks";
import { isOn } from "@/lib/features";
import { firstUrl, hostOf } from "@/lib/ui";

/** Web Share Target: share a page/text from your phone's share sheet. Links go to Bookmarks, waiting under "Not in a project" to be filed (when Bookmarks is on); plain text goes to the Inbox. */
export async function POST(req: Request) {
  const f = await req.formData();
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const url = firstUrl(s("url"), s("text")) ?? "";
  if (url && isOn("bookmarks")) {
    try {
      const extra = s("text").replace(url, "").trim(), title = s("title") && s("title") !== url ? s("title") : "";
      const r = saveBookmark({ url, title, notes: extra && extra !== title ? extra : "", source: "share" }); if (r.created) await enrichBookmark(r.id);
      return NextResponse.redirect(new URL("/bookmarks?project=none&shared=1", req.url), 303);
    } catch { /* not a link we can keep: fall back to a task */ }
  }
  const title = (s("title") || s("text").replace(url, "").trim() || (url ? hostOf(url) : "")).slice(0, 200);
  if (!title) return NextResponse.redirect(new URL("/inbox", req.url), 303);
  const id = createTask({ title, notes: [s("text"), url].filter((x, i, a) => x && a.indexOf(x) === i).join("\n"), source: "share", tags: ["shared"] }); await enrichLinkTask(id);
  return NextResponse.redirect(new URL("/inbox?shared=1", req.url), 303);
}
export const GET = (req: Request) => NextResponse.redirect(new URL("/inbox", req.url), 303);
