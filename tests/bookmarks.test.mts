import assert from "node:assert/strict";
const B = await import("../src/lib/bookmarks.ts"); const { db } = await import("../src/lib/db.ts"); const T = await import("../src/lib/tasks.ts"); const Tg = await import("../src/lib/tags.ts"); const S = await import("../src/lib/search.ts");
let n = 0; const ok = (m: string) => { n++; console.log("  ✓", m); };

assert.equal(B.normalizeUrl("example.com/a"), "https://example.com/a"); assert.throws(() => B.normalizeUrl("javascript:alert(1)"), /link/); assert.throws(() => B.normalizeUrl("hello"), /link/); assert.throws(() => B.normalizeUrl(" "), /Paste/);
ok("links are tidied (a missing https:// is added) and non-web addresses are refused");

const a = B.saveBookmark({ url: "https://example.com/recipe", tags: ["Cooking"] });
assert.equal(a.created, true); assert.equal(B.getBookmark(a.id)!.title, "example.com"); assert.deepEqual(B.getBookmark(a.id)!.tags, ["Cooking"]);
ok("a link saved without a title is titled with its site until the real title is fetched");

const again = B.saveBookmark({ url: "https://example.com/recipe", notes: "try with lime", tags: ["dinner"], title: "Fish tacos" });
assert.equal(again.created, false); assert.equal(again.id, a.id); const g = B.getBookmark(a.id)!;
assert.equal(g.title, "Fish tacos"); assert.equal(g.notes, "try with lime"); assert.deepEqual(g.tags, ["Cooking", "dinner"]); assert.equal(B.bookmarkCount(), 1);
ok("saving the same link again adds to it instead of making a duplicate");

const b = B.saveBookmark({ url: "https://news.example.org/story", title: "A long read", notes: "for the weekend" }).id;
assert.deepEqual(B.listBookmarks().map((x: any) => x.id).sort(), [a.id, b].sort());
assert.deepEqual(B.listBookmarks({ q: "tacos" }).map((x: any) => x.id), [a.id]); assert.deepEqual(B.listBookmarks({ q: "weekend" }).map((x: any) => x.id), [b]); assert.deepEqual(B.listBookmarks({ q: "news.example" }).map((x: any) => x.id), [b]);
assert.deepEqual(B.listBookmarks({ tag: "dinner" }).map((x: any) => x.id), [a.id]); assert.deepEqual(B.listBookmarks({ tag: "nope" }), []); assert.deepEqual(B.listBookmarks({ q: "100%" }), []);
ok("search matches title, link and notes; tags filter");

assert.ok(S.searchAll("tacos").groups.some((gr: any) => gr.kind === "bookmark" && gr.items[0].href === "https://example.com/recipe"));
ok("global search finds bookmarks and opens the link");

assert.equal(B.updateBookmark(b, { title: "", tags: ["reading"] }), true); assert.equal(B.getBookmark(b)!.title, "news.example.org"); assert.deepEqual(B.getBookmark(b)!.tags, ["reading"]);
assert.throws(() => B.updateBookmark(b, { url: "example.com/recipe" }), /already have/);
ok("editing works, and can't turn one bookmark into a copy of another");

assert.equal(Tg.allTags().find((t: any) => t.name === "reading")!.bookmarks, 1); Tg.pruneUnusedTags(); assert.deepEqual(B.getBookmark(b)!.tags, ["reading"]);
ok("tags used only by bookmarks count as used, so tidying unused tags keeps them");

assert.equal(B.deleteBookmark(b), true); assert.equal(B.getBookmark(b), undefined); assert.equal(B.deleteBookmark(b), false);
ok("deleting removes the bookmark");

const t1 = T.createTask({ title: "https://blog.example.net/post", notes: "" }), t2 = T.createTask({ title: "Cool tool", notes: "https://tool.example.io\nsaw it on HN", tags: ["shared"] }), t3 = T.createTask({ title: "Renew passport https://gov.example.nz/passport" }), t4 = T.createTask({ title: "Buy milk" });
const c = B.linkTasks(); assert.deepEqual(c.map((x: any) => x.id).sort(), [t1, t2, t3].sort()); assert.deepEqual(c.filter((x: any) => x.likely).map((x: any) => x.id).sort(), [t1, t2].sort());
ok("open tasks with links are found, and bare links or #shared ones are marked as likely bookmarks");

const made = B.tasksToBookmarks([t1, t2, t4]); assert.equal(made.length, 2);
assert.equal(T.getTask(t1), undefined); assert.ok(T.getTask(t1, true)?.deleted_at); assert.ok(T.getTask(t4)); assert.ok(T.getTask(t3));
const moved = B.listBookmarks({ q: "tool.example" })[0]; assert.equal(moved.title, "Cool tool"); assert.equal(moved.notes, "saw it on HN"); assert.deepEqual(moved.tags, ["shared"]); assert.equal(moved.source, "task");
assert.equal(B.listBookmarks({ q: "blog.example" })[0].title, "blog.example.net");
ok("moving keeps the title, notes and tags, sends the task to Trash (restorable), and leaves tasks without links alone");

const pid = Number(db.prepare("INSERT INTO projects (name) VALUES ('House')").run().lastInsertRowid), other = Number(db.prepare("INSERT INTO projects (name) VALUES ('Work')").run().lastInsertRowid);
const h = B.saveBookmark({ url: "https://paint.example.com", project_id: pid }).id, loose = B.saveBookmark({ url: "https://loose.example.com" }).id;
assert.deepEqual(B.listBookmarks({ project: pid }).map((x: any) => x.id), [h]); assert.equal(B.getBookmark(h)!.project_name, "House"); assert.equal(B.bookmarkCount(pid), 1);
assert.ok(B.listBookmarks({ project: null }).some((x: any) => x.id === loose)); assert.ok(!B.listBookmarks({ project: null }).some((x: any) => x.id === h));
ok("a bookmark belongs to a project, and ones saved without a project wait as not filed");
B.saveBookmark({ url: "https://paint.example.com", notes: "x" }); assert.equal(B.getBookmark(h)!.project_id, pid); B.saveBookmark({ url: "https://loose.example.com", project_id: other }); assert.equal(B.getBookmark(loose)!.project_id, other);
B.updateBookmark(loose, { project_id: null }); assert.equal(B.getBookmark(loose)!.project_id, null);
ok("saving again without a project keeps its project; filing and unfiling work");
assert.equal(B.projectFor("house"), pid); assert.equal(B.projectFor(other), other); assert.equal(B.projectFor(""), null); assert.throws(() => B.projectFor("Nope"), /No project/);
ok("projects can be named (any capitals) or given by id; unknown ones are refused");
const pt = T.createTask({ title: "https://tiles.example.com", project_id: pid }); B.tasksToBookmarks([pt]); assert.equal(B.listBookmarks({ q: "tiles" })[0].project_id, pid);
ok("a link task moved over keeps its project");
db.prepare("DELETE FROM projects WHERE id=?").run(other); B.updateBookmark(loose, { project_id: null });
console.log(`\n${n} checks passed`);
