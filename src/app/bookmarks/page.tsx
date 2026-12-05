import { FilterChip } from "@/components/chip";
import { FeatureGate } from "@/components/FeatureGate";
import { Panel } from "@/components/Panel";
import { PageHead } from "@/components/tasks";
import { FlashToast } from "@/components/flash";
import { AddBookmark, BookmarkRow, MoveLinkTasks, type ProjectOpt } from "@/components/bookmarks";
import { linkTasks, listBookmarks } from "@/lib/bookmarks";
import { db } from "@/lib/db";
import { tagCounts } from "@/lib/entitytags";

export const dynamic = "force-dynamic";
/** Every bookmark across projects, plus the ones not filed yet (shared from the phone, or saved without a project). Each project has its own Bookmarks tab. */
export default async function Bookmarks({ searchParams }: { searchParams: Promise<{ q?: string; tag?: string; add?: string; shared?: string; project?: string }> }) {
  const sp = await searchParams, q = (sp.q ?? "").trim(), tag = (sp.tag ?? "").trim(), project = sp.project === "none" ? null : Number(sp.project) || undefined;
  const items = listBookmarks({ q: q || undefined, tag: tag || undefined, project }), allTags = tagCounts("bookmark"), candidates = linkTasks();
  const projects = db.prepare("SELECT id, name, color FROM projects WHERE archived=0 ORDER BY name").all() as ProjectOpt[];
  const counts = new Map((db.prepare("SELECT project_id, count(*) n FROM bookmarks GROUP BY project_id").all() as { project_id: number | null; n: number }[]).map((r) => [r.project_id, r.n]));
  const href = (o: { tag?: string; project?: string }) => { const u = new URLSearchParams(); if (q) u.set("q", q); if (o.tag) u.set("tag", o.tag); if (o.project) u.set("project", o.project); const s = u.toString(); return `/bookmarks${s ? "?" + s : ""}`; };
  const pkey = project === null ? "none" : project ? String(project) : undefined;
  return (
    <FeatureGate feature="bookmarks">
      <div className="max-w-4xl">
        <FlashToast shared={!!sp.shared} base="/bookmarks?project=none" sharedText="Saved. File it in a project when you're ready." />
        <PageHead title="All bookmarks" sub="Each project keeps its own links in its Bookmarks tab. Links not in a project yet wait here." />
        <AddBookmark initialUrl={sp.add ?? ""} projects={projects} />
        {candidates.some((c) => c.likely) && <MoveLinkTasks tasks={candidates} />}
        <form className="mb-3"><input name="q" defaultValue={q} placeholder="Search bookmarks…" aria-label="Search bookmarks" className="field" />{tag && <input type="hidden" name="tag" value={tag} />}{pkey && <input type="hidden" name="project" value={pkey} />}</form>
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <FilterChip href={href({ tag })} active={project === undefined}>All</FilterChip>
          {counts.get(null) ? <FilterChip href={href({ tag, project: "none" })} active={project === null}>Not in a project<span className="text-dim">{counts.get(null)}</span></FilterChip> : null}
          {projects.filter((p) => counts.get(p.id)).map((p) => <FilterChip key={p.id} href={href({ tag, project: String(p.id) })} active={project === p.id} dot={p.color}>{p.name}<span className="text-dim">{counts.get(p.id)}</span></FilterChip>)}
        </div>
        {allTags.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-1.5">{allTags.map((t) => <FilterChip key={t.name} href={href({ tag: tag === t.name ? undefined : t.name, project: pkey })} active={tag === t.name}>#{t.name}<span className="text-dim">{t.n}</span></FilterChip>)}</div>}
        <Panel i={0}><ul>
          {items.map((b) => <BookmarkRow key={b.id} b={b} projects={projects} showProject />)}
          {!items.length && <li className="px-4 py-12 text-center text-sm text-mute">{q || tag || project !== undefined ? "No bookmarks match." : "No bookmarks yet. Open a project's Bookmarks tab, share a link from your phone, or use Save bookmark in the Chrome extension."}</li>}
        </ul></Panel>
      </div>
    </FeatureGate>
  );
}
