"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

type EmbedWindow = Window & { __posts?: number; __saving?: number };

/**
 * A task in a pop-up, so you don't lose your place on the board. It shows the real task page (with the app chrome hidden), so everything works:
 * edit, subtasks, comments, delete. Closing it, or leaving the task (e.g. after deleting), brings you back to the board.
 *
 * Closing is instant for you and safe for your edits: the pop-up disappears at once (so the next card can be clicked straight away), steps back
 * past its history entry (then `onHidden`), and keeps the page alive out of sight until every save has finished (then `onClose`).
 */
export function TaskLightbox({ id, onHidden, onClose: done }: { id: number; onHidden: () => void; onClose: (changed: boolean) => void }) {
  const frame = useRef<HTMLIFrameElement>(null), dirty = useRef(false), closing = useRef(false), popped = useRef(false), pushed = useRef(false), loaded = useRef(false), openedAt = useRef(Date.now());
  const [hidden, setHidden] = useState(false);
  /** Step back past our history entry. Resolves once the browser has done it, so the next pop-up's entry can't be eaten by our late popstate. */
  const stepBack = () => new Promise<void>((resolve) => {
    if (popped.current || !pushed.current) { popped.current = true; resolve(); return; }
    popped.current = true;
    const t = setTimeout(() => { window.removeEventListener("popstate", ok); resolve(); }, 700); // fallback if no popstate arrives
    const ok = () => { clearTimeout(t); setTimeout(resolve, 0); };
    window.addEventListener("popstate", ok, { once: true });
    history.back();
  });
  /** Let the task page finish saving: leave the field you were in, send any change still waiting out its pause, and wait for requests in flight. */
  const saved = async () => {
    try {
      const w = frame.current?.contentWindow as EmbedWindow | null | undefined;
      if (!w) return;
      (w.document.activeElement as HTMLElement | null)?.blur?.(); w.dispatchEvent(new Event("lifeos:flush"));
      const t0 = Date.now(); await new Promise((r) => setTimeout(r, 120));
      // A save can sit queued behind another for a moment before its request starts, so it must look idle twice in a row.
      let idle = 0;
      while (idle < 2 && Date.now() - t0 < 30_000) { idle = (w.__posts ?? 0) > 0 || (w.__saving ?? 0) > 0 ? 0 : idle + 1; await new Promise((r) => setTimeout(r, 60)); }
    } catch { /* cross-origin or already gone */ }
  };
  const onClose = async () => {
    if (closing.current) return; closing.current = true;
    setHidden(true);
    const saving = saved(); // starts the blur and flush right now, before anything else changes
    await stepBack(); onHidden();
    await saving; done(dirty.current);
  };
  const closeRef = useRef(onClose); closeRef.current = onClose;
  // The embedded page tells us when it saved something, so the board only reloads if it needs to. Only our own frame counts: another pop-up may still be finishing.
  useEffect(() => { const m = (e: MessageEvent) => { if (e.origin === location.origin && e.data === "lifeos:changed" && e.source === frame.current?.contentWindow) dirty.current = true; }; window.addEventListener("message", m); return () => window.removeEventListener("message", m); }, []);
  // The browser's Back (a swipe on a phone) closes the pop-up and stays on the board, instead of leaving the page.
  useEffect(() => {
    history.pushState({ ...(history.state ?? {}), lifeosLightbox: true }, ""); pushed.current = true;
    const pop = () => { if (closing.current) return; popped.current = true; void closeRef.current(); };
    window.addEventListener("popstate", pop);
    return () => { window.removeEventListener("popstate", pop); if (pushed.current && !popped.current) { popped.current = true; history.back(); } };
  }, []);
  useEffect(() => {
    if (hidden) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") void closeRef.current(); };
    window.addEventListener("keydown", k); const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = prev; };
  }, [hidden]);
  // The task page navigates inside the frame without reloading it (e.g. after Delete), so watch where it is. Before the first load the frame is still the blank
  // placeholder (whose pathname is "blank"), which a slow server can stretch past the first check: that must not count as having left.
  useEffect(() => { const t = setInterval(() => { try { const w = frame.current?.contentWindow; if (w && loaded.current && !closing.current && w.location.href !== "about:blank" && !/^\/tasks\/\d+/.test(w.location.pathname)) void closeRef.current(); } catch { /* ignore */ } }, 400); return () => clearInterval(t); }, []);
  const onLoad = () => {
    try {
      const w = frame.current?.contentWindow; if (!w || w.location.href === "about:blank") return;
      loaded.current = true;
      if (!/^\/tasks\/\d+/.test(w.location.pathname)) { void closeRef.current(); return; } // deleted, or navigated away
      w.addEventListener("keydown", (e: KeyboardEvent) => { if (e.key === "Escape") void closeRef.current(); });
    } catch { /* cross-origin: leave it */ }
  };
  return (
    <div className={`fixed inset-0 z-[60] grid place-items-center bg-black/50 p-3 md:p-8 ${hidden ? "pointer-events-none invisible" : ""}`} role="dialog" aria-modal={!hidden} aria-hidden={hidden || undefined} aria-label="Task" onMouseDown={(e) => { if (e.target === e.currentTarget && Date.now() - openedAt.current > 700) void onClose(); }}>
      <div className="flex h-full max-h-[900px] w-full max-w-[1100px] flex-col overflow-hidden rounded-2xl border bg-bg shadow-[0_20px_60px_rgb(0_0_0/0.35)]">
        <div className="flex shrink-0 items-center justify-between border-b px-4 py-2">
          <Link href={`/tasks/${id}`} className="inline-flex items-center gap-1.5 text-[13px] text-mute hover:text-fg"><Icon name="ext" size={14} />Open full page</Link>
          <button onClick={() => void onClose()} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-md text-mute hover:bg-raise hover:text-fg"><Icon name="x" size={16} /></button>
        </div>
        <iframe ref={frame} name="lifeos-embed" src={`/tasks/${id}`} title="Task" onLoad={onLoad} className="min-h-0 w-full flex-1 border-0 bg-bg" />
      </div>
    </div>
  );
}
