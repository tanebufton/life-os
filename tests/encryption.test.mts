// Encryption at rest (LIFEOS_DB_KEY): an existing plain database is switched over with every row intact, and a wrong or missing key fails clearly.
import assert from "node:assert/strict"; import { spawn, spawnSync } from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { attachFile, Database, isPlainFile, openFile, unlock } from "../src/lib/sqlite.ts";
let n = 0; const ok = (m: string) => { n++; console.log("  ✓ " + m); };
const K = "correct 'horse' battery", dir = fs.mkdtempSync(path.join(os.tmpdir(), "lifeos-enc-")), dbp = path.join(dir, "lifeos.db"), side = path.join(dir, "pre-restore-20260101T000000Z-abcd.db");
fs.copyFileSync("tests/fixtures/v3-release.db", dbp); fs.copyFileSync("tests/fixtures/v3-release.db", side);
const counts = (file: string, key?: string) => { const d = openFile(file, { readonly: true }, key); try { return (d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => `${t.name}:${(d.prepare(`SELECT count(*) c FROM "${t.name}"`).get() as { c: number }).c}`).join(","); } finally { d.close(); } };
const before = counts(dbp, ""), title = (() => { const d = new Database(dbp, { readonly: true }); try { return (d.prepare("SELECT title FROM tasks WHERE length(title) > 12 LIMIT 1").get() as { title: string }).title; } finally { d.close(); } })();
assert.ok(isPlainFile(dbp) && fs.readFileSync(dbp).includes(title), "fixture starts plain");
const env = (key?: string) => { const e: Record<string, string | undefined> = { ...process.env, LIFEOS_DB: dbp }; if (key === undefined) delete e.LIFEOS_DB_KEY; else e.LIFEOS_DB_KEY = key; return e; };
const probe = (key?: string) => new Promise<{ code: number | null; err: string }>((res) => { const p = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "tests/init-probe.mts"], { env: env(key) }); let err = ""; p.stderr.on("data", (d) => (err += d)); p.on("close", (code) => res({ code, err })); });

// The switch-over, with several processes starting at once (web, worker and MCP do)
const rs = await Promise.all(Array.from({ length: 5 }, () => probe(K)));
for (const [i, r] of rs.entries()) assert.equal(r.code, 0, `process ${i} failed: ${r.err.slice(0, 400)}`);
assert.ok(!isPlainFile(dbp)); assert.ok(!fs.readFileSync(dbp).includes(title)); ok("the database file is encrypted: no SQLite header, task titles aren't readable in it");
const after = counts(dbp, K).split(","), b = Object.fromEntries(before.split(",").map((x) => x.split(":")));
for (const x of after) { const [t, c] = x.split(":"); if (t in b) assert.equal(c, b[t], `table ${t} changed: ${b[t]} -> ${c}`); } ok("every existing table keeps exactly its rows (and the schema upgrade still ran)");
const plainCopies = fs.readdirSync(dir).filter((f) => f.startsWith("lifeos.db.pre-encryption-") && !/-(wal|shm)$/.test(f));
assert.equal(plainCopies.length, 1); assert.ok(isPlainFile(path.join(dir, plainCopies[0]))); assert.equal(counts(path.join(dir, plainCopies[0]), ""), before); ok("the unencrypted original is kept once, untouched, as lifeos.db.pre-encryption-<time>");
assert.ok(!isPlainFile(side)); assert.equal(counts(side, K), before); ok("an existing restore safety copy is encrypted in place with the same data");
const ups = fs.readdirSync(dir).filter((f) => f.startsWith("lifeos.db.pre-upgrade-")); assert.ok(ups.length >= 1); for (const f of ups) assert.ok(!isPlainFile(path.join(dir, f))); ok("the upgrade safety copy made after the switch is encrypted too");
assert.ok(!fs.existsSync(dbp + ".encrypting") && !fs.existsSync(dbp + ".encrypting.tmp")); ok("no lock or temporary file is left behind");

// Starting again is a no-op; a missing or wrong key stops the app with a clear reason
let r = await probe(K); assert.equal(r.code, 0, r.err); assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith("lifeos.db.pre-encryption-") && !/-(wal|shm)$/.test(f)).length, 1); ok("the next start opens it normally and doesn't encrypt again");
r = await probe(undefined); assert.notEqual(r.code, 0); assert.match(r.err, /encrypted, and LIFEOS_DB_KEY isn't set/); ok("without the key, it refuses to start and says the key is missing");
r = await probe("wrong key"); assert.notEqual(r.code, 0); assert.match(r.err, /different key/); ok("with the wrong key, it refuses to start and says so");
assert.equal(counts(dbp, K).split(",").length, after.length); ok("a failed start changes nothing");

// The plain original is deleted after 7 days
const old = path.join(dir, plainCopies[0]), t = (Date.now() - 8 * 86400_000) / 1000; fs.utimesSync(old, t, t);
r = await probe(K); assert.equal(r.code, 0, r.err); assert.ok(!fs.existsSync(old)); ok("the unencrypted original is deleted once it's a week old");

// Backups made before encryption still restore: plain files open and attach alongside encrypted ones
const plainBackup = path.join(dir, "old-backup.db"); fs.copyFileSync("tests/fixtures/v3-release.db", plainBackup);
assert.equal(counts(plainBackup, K), before); const live = unlock(new Database(path.join(dir, "fresh.db")), K); live.exec("CREATE TABLE t (x)");
attachFile(live, plainBackup, "r", K); assert.ok((live.prepare("SELECT count(*) c FROM r.tasks").get() as { c: number }).c > 0); live.exec("DETACH DATABASE r");
attachFile(live, dbp, "r", K); assert.ok((live.prepare("SELECT count(*) c FROM r.tasks").get() as { c: number }).c > 0); live.exec("DETACH DATABASE r");
assert.throws(() => attachFile(live, dbp, "r", "nope"), /different LIFEOS_DB_KEY/); live.close(); ok("a plain backup from before encryption and an encrypted one both open for restore; the wrong key is refused");

// Without LIFEOS_DB_KEY nothing changes for a plain install
const plainDb = path.join(dir, "plain.db"); fs.copyFileSync("tests/fixtures/v3-release.db", plainDb);
const pr = spawnSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "tests/init-probe.mts"], { env: { ...env(undefined), LIFEOS_DB: plainDb }, encoding: "utf8" }); assert.equal(pr.status, 0, pr.stderr);
assert.ok(isPlainFile(plainDb)); assert.ok(!fs.readdirSync(dir).some((f) => f.startsWith("plain.db.pre-encryption-"))); ok("without a key, a plain database stays plain");

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${n} checks passed`);
