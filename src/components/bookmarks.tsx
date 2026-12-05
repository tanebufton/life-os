"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteBookmarkAction, moveLinkTasksAction, saveBookmarkAction, updateBookmarkAction } from "@/lib/actions5";
import type { Bookmark, LinkTask } from "@/lib/bookmarks";
import { hostOf } from "@/lib/ui";
import { Icon } from "./Icon";
import { Pill } from "./Pill";

/** Paste a link and press Enter. Title, notes and tags are optional; the title is fetched from the page when left empty. */
export type ProjectOpt = { id: number; name: string; color: string };
/** In a project, saves into it. On the all-bookmarks page, pass `projects` to show a picker (empty = not filed). */
export function AddBookmark({ initialUrl = "", projectId = null, projects }: { initialUrl?: string; projectId?: number | null; projects?: ProjectOpt[] }) {
  const [pid, setPid] = useState<number | null>(projectId), [url, setUrl] = useState(initialUrl), [more, setMore] = useState(false), [title, setTitle] = useState(""), [notes, setNotes] = useState(""), [tags, setTags] = useState(""), [busy, start] = useTransition();
  const save = () => { if (!url.trim()) return; start(async () => { const r = await saveBookmarkAction({ url, title, notes, tags, project_id: pid }); if (!r.ok) { toast(r.error); return; } toast(r.message ?? "Saved"); setUrl(""); setTitle(""); setNotes(""); setTags(""); setMore(false); }); };
  return (
    <form className="mb-4 rounded-lg border bg-panel p-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="flex gap-2"><input value={url} onChange={(e) => setUrl(e.target.value)} onFocus={() => setMore(true)} placeholder="Paste a link to save…" aria-label="Link" inputMode="url" autoComplete="off" className="field" />
        <button className="btn-primary" disabled={busy || !url.trim()}>{busy ? "Saving…" : "Save"}</button></div>
      {more && <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (fetched from the page if left empty)" aria-label="Title" className="field" />
        <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Tags, e.g. recipes reading" aria-label="Tags" className="field" />
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes" aria-label="Notes" rows={2} className="field sm:col-span-2" />
        {projects && <select value={pid ?? ""} onChange={(e) => setPid(e.target.value ? Number(e.target.value) : null)} aria-label="Project" className="field sm:col-span-2"><option value="">Not in a project yet</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
      </div>}
    </form>
  );
}

/** One bookmark. `projects` lets you file it in a project when editing; `showProject` labels which project it's in (on the all-bookmarks page). */
export function BookmarkRow({ b, projects, showProject = false }: { b: Bookmark; projects: ProjectOpt[]; showProject?: boolean }) {
  const initial = () => ({ url: b.url, title: b.title, notes: b.notes, tags: b.tags.join(" "), project_id: b.project_id });
  const [edit, setEdit] = useState(false), [f, setF] = useState(initial), [busy, start] = useTransition();
  const set = (k: "url" | "title" | "notes" | "tags") => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const save = () => start(async () => { const r = await updateBookmarkAction(b.id, f); if (!r.ok) toast(r.error); else setEdit(false); });
  const del = () => start(async () => { const r = await deleteBookmarkAction(b.id); toast(r.ok ? `Deleted “${b.title}”` : r.error); });
  const copy = () => { void navigator.clipboard?.writeText(b.url).then(() => toast("Link copied")); };
  if (edit) return (
    <li className="space-y-2 border-b p-4 last:border-b-0">
      <input value={f.title} onChange={set("title")} aria-label="Title" className="field" />
      <input value={f.url} onChange={set("url")} aria-label="Link" className="field" />
      <input value={f.tags} onChange={set("tags")} aria-label="Tags" placeholder="Tags" className="field" />
      <textarea value={f.notes} onChange={set("notes")} aria-label="Notes" placeholder="Notes" rows={3} className="field" />
      <select value={f.project_id ?? ""} onChange={(e) => setF({ ...f, project_id: e.target.value ? Number(e.target.value) : null })} aria-label="Project" className="field"><option value="">Not in a project</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <div className="flex gap-2"><button className="btn-primary" onClick={save} disabled={busy}>Save</button><button className="btn" onClick={() => { setEdit(false); setF(initial()); }}>Cancel</button></div>
    </li>
  );
  return (
    <li className="group flex items-start gap-3 border-b px-4 py-3 last:border-b-0 hover:bg-raise/50">
      <span className="mt-1 shrink-0 text-mute"><Icon name="link" size={16} /></span>
      <div className="min-w-0 flex-1">
        <a href={b.url} target="_blank" rel="noopener noreferrer" className="block truncate font-medium hover:underline">{b.title || hostOf(b.url)}</a>
        <div className="truncate text-xs text-mute">{hostOf(b.url)} · {b.created_at.slice(0, 10)}{showProject && (b.project_name ? <> · <Link href={`/projects/${b.project_id}?tab=bookmarks`} className="hover:text-fg hover:underline"><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: b.project_color ?? undefined }} />{b.project_name}</Link></> : <> · <button className="text-accent hover:underline" onClick={() => setEdit(true)}>File in a project</button></>)}</div>
        {b.notes && <p className="mt-1 line-clamp-3 whitespace-pre-line text-[13px] text-mute">{b.notes}</p>}
        {b.tags.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{b.tags.map((t) => <Pill key={t} name={t} href={`/bookmarks?tag=${encodeURIComponent(t)}`} />)}</div>}
      </div>
      <div className="flex shrink-0 gap-0.5 opacity-60 group-hover:opacity-100">
        <button className="rounded p-1.5 hover:bg-raise" onClick={copy} aria-label="Copy link" title="Copy link"><Icon name="copy" size={15} /></button>
        <button className="rounded p-1.5 hover:bg-raise" onClick={() => setEdit(true)} aria-label="Edit" title="Edit"><Icon name="edit" size={15} /></button>
        <button className="rounded p-1.5 hover:bg-raise" onClick={del} disabled={busy} aria-label="Delete" title="Delete"><Icon name="trash" size={15} /></button>
      </div>
    </li>
  );
}

/** Open tasks that carry a link. Tick the ones that are really bookmarks and move them over; the tasks go to Trash. */
export function MoveLinkTasks({ tasks }: { tasks: LinkTask[] }) {
  const router = useRouter(), [open, setOpen] = useState(false), [picked, setPicked] = useState<Set<number>>(() => new Set(tasks.filter((t) => t.likely).map((t) => t.id))), [busy, start] = useTransition();
  const toggle = (id: number) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const move = () => start(async () => { const r = await moveLinkTasksAction([...picked]); toast(r.ok ? r.message ?? "Moved" : r.error); if (r.ok) { setOpen(false); router.refresh(); } });
  if (!open) return <button className="mb-4 flex w-full items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-left text-[13px] text-mute hover:bg-raise" onClick={() => setOpen(true)}><Icon name="link" size={15} />{tasks.length} open task{tasks.length === 1 ? " has" : "s have"} a link. Review and move them to Bookmarks…</button>;
  return (
    <div className="mb-4 rounded-lg border bg-panel">
      <div className="flex items-center justify-between border-b px-4 py-2.5"><div className="text-[13px] font-semibold">Move link tasks to Bookmarks</div><button className="text-xs text-mute hover:text-fg" onClick={() => setOpen(false)}>Close</button></div>
      <p className="px-4 pt-2 text-xs text-mute">The ones that look like saved links are ticked. Each one keeps its project. Moved tasks go to Trash, so you can restore them for 30 days.</p>
      <ul className="max-h-80 overflow-y-auto px-2 py-2">{tasks.map((t) => (
        <li key={t.id}><label className="flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 hover:bg-raise">
          <input type="checkbox" checked={picked.has(t.id)} onChange={() => toggle(t.id)} className="mt-1" />
          <span className="min-w-0"><span className="block truncate text-sm">{t.title}</span><span className="block truncate text-xs text-mute">{hostOf(t.url)}{t.project ? ` · ${t.project}` : ""}{t.tags.length ? ` · #${t.tags.join(" #")}` : ""}</span></span>
        </label></li>))}</ul>
      <div className="flex items-center gap-2 border-t px-4 py-2.5"><button className="btn-primary" onClick={move} disabled={busy || !picked.size}>{busy ? "Moving…" : `Move ${picked.size}`}</button>
        <button className="btn" onClick={() => setPicked(new Set(picked.size === tasks.length ? [] : tasks.map((t) => t.id)))}>{picked.size === tasks.length ? "Untick all" : "Tick all"}</button></div>
    </div>
  );
}
