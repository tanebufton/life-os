// SQLite with optional encryption at rest (SQLCipher format, via better-sqlite3-multiple-ciphers: the same API as better-sqlite3).
// Set LIFEOS_DB_KEY to a long random secret and the database file, its safety copies and backup snapshots are encrypted on disk.
// Keep the key in your password manager too: without it the database and any backup made after encryption can't be opened.
// The files stay readable by the standard `sqlcipher` command-line tool (PRAGMA key = '...'; cipher_compatibility 4 is the default there).
import Database from "better-sqlite3-multiple-ciphers";
import fs from "node:fs";

export { Database };
export type DB = Database.Database;

export const dbKey = (env: Record<string, string | undefined> = process.env) => (env.LIFEOS_DB_KEY ?? "").trim();
const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
const HEADER = Buffer.from("SQLite format 3\0", "latin1");

/** True for an ordinary (unencrypted) SQLite file. An encrypted file starts with random bytes instead of the SQLite header. Empty or missing files count as plain. */
export function isPlainFile(file: string): boolean {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r"); const b = Buffer.alloc(16), n = fs.readSync(fd, b, 0, 16, 0);
    return n === 0 || b.equals(HEADER);
  } catch { return true; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

/** Sets the cipher and key on a connection that was just opened. With no key it does nothing (a plain database). */
export function unlock(d: DB, key = dbKey()): DB {
  if (!key) return d;
  d.pragma("cipher = 'sqlcipher'"); d.pragma("legacy = 4"); d.pragma(`key = ${quote(key)}`);
  return d;
}

/** Turns a plain database file into an encrypted one in place. The file must not be open anywhere and must not be in WAL mode. */
export function encryptFile(file: string, key: string) {
  const d = new Database(file);
  try { if (String(d.pragma("journal_mode", { simple: true })).toLowerCase() === "wal") d.pragma("journal_mode = DELETE"); d.pragma("cipher = 'sqlcipher'"); d.pragma("legacy = 4"); d.pragma(`rekey = ${quote(key)}`); }
  finally { d.close(); }
}

export class KeyError extends Error {}
/** Opens any database file the app made: encrypted with the current key, or plain (older files and backups from before encryption was on). */
export function openFile(file: string, opts: Database.Options = {}, key = dbKey()): DB {
  const plain = isPlainFile(file), d = new Database(file, opts);
  if (!plain) unlock(d, key);
  try { d.prepare("SELECT count(*) FROM sqlite_master").get(); return d; }
  catch (e) {
    d.close();
    if ((e as { code?: string }).code !== "SQLITE_NOTADB") throw e;
    throw new KeyError(!key ? `${file} is encrypted, and LIFEOS_DB_KEY isn't set. Put the key back in .env.` : `${file} can't be opened with the current LIFEOS_DB_KEY. It was encrypted with a different key.`);
  }
}
/** Attaches a database file (encrypted with the current key, or plain) to an open connection. */
export function attachFile(d: DB, file: string, schema: string, key = dbKey()) {
  try { d.prepare(`ATTACH DATABASE ? AS "${schema}" KEY ?`).run(file, isPlainFile(file) ? "" : key); d.prepare(`SELECT count(*) FROM "${schema}".sqlite_master`).get(); }
  catch (e) { try { d.exec(`DETACH DATABASE "${schema}"`); } catch { /* not attached */ } if ((e as { code?: string }).code === "SQLITE_NOTADB") throw new KeyError("That database was encrypted with a different LIFEOS_DB_KEY."); throw e; }
}
