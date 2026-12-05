import { FilterChip } from "@/components/chip";
import { FeatureGate } from "@/components/FeatureGate";
import { Panel } from "@/components/Panel";
import { PageHead } from "@/components/tasks";
import { FlashToast } from "@/components/flash";
import { AddBookmark, BookmarkRow, MoveLinkTasks } from "@/components/bookmarks";
import { linkTasks, listBookmarks } from "@/lib/bookmarks";
import { tagCounts } from "@/lib/entitytags";

export const dynamic = "force-dynamic";
export default async function Bookmarks({ searchParams }: { searchParams: Promise<{ q?: string; tag?: string; add?: string; shared?: string }> }) {
  const sp = await searchParams, q = (sp.q ?? "").trim(), tag = (sp.tag ?? "").trim();
  const items = listBookmarks({ q: q || undefined, tag: tag || undefined }), allTags = tagCounts("bookmark"), candidates = linkTasks();
  const href = (t?: string) => { const u = new URLSearchParams(); if (q) u.set("q", q); if (t) u.set("tag", t); const s = u.toString(); return `/bookmarks${s ? "?" + s : ""}`; };
  return (
    <FeatureGate feature="bookmarks">
      <div className="max-w-4xl">
        <FlashToast shared={!!sp.shared} base="/bookmarks" sharedText="Saved to Bookmarks" />
        <PageHead title="Bookmarks" sub="Links worth keeping, away from your to-do list" />
        <AddBookmark initialUrl={sp.add ?? ""} />
        {candidates.some((c) => c.likely) && <MoveLinkTasks tasks={candidates} />}
        <form className="mb-3"><input name="q" defaultValue={q} placeholder="Search bookmarks…" aria-label="Search bookmarks" className="field" />{tag && <input type="hidden" name="tag" value={tag} />}</form>
        {allTags.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <FilterChip href={href()} active={!tag}>All</FilterChip>
          {allTags.map((t) => <FilterChip key={t.name} href={href(t.name)} active={tag === t.name}>#{t.name}<span className="text-dim">{t.n}</span></FilterChip>)}</div>}
        <Panel i={0}><ul>
          {items.map((b) => <BookmarkRow key={b.id} b={b} />)}
          {!items.length && <li className="px-4 py-12 text-center text-sm text-mute">{q || tag ? "No bookmarks match." : "No bookmarks yet. Paste a link above, share one from your phone, or use Save bookmark in the Chrome extension."}</li>}
        </ul></Panel>
      </div>
    </FeatureGate>
  );
}
