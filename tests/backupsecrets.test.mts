// Backup secrets set in .env are never kept in the database (which is itself what gets backed up).
import assert from "node:assert/strict";
const { getSetting, setSetting } = await import("../src/lib/settings.ts"), B = await import("../src/lib/backup.ts");
let n = 0; const ok = (m: string) => { n++; console.log("  ✓ " + m); };
delete process.env.LIFEOS_BACKUP_SECRET; delete process.env.LIFEOS_BACKUP_PASSPHRASE;
setSetting("backup_secret", "typed-secret"); setSetting("backup_passphrase", "typed-pass");
assert.equal(B.config().passphrase, "typed-pass"); assert.deepEqual(B.secretsInDb(), ["secret", "passphrase"]); ok("without .env, secrets typed into Settings still work, and are reported as stored in the database");
process.env.LIFEOS_BACKUP_PASSPHRASE = "env-pass";
const c = B.config(); assert.equal(c.passphrase, "env-pass"); assert.equal(getSetting("backup_passphrase"), undefined); assert.equal(getSetting("backup_secret"), "typed-secret"); assert.deepEqual(B.secretsInDb(), ["secret"]); ok("once .env has the passphrase, the database copy is removed and .env is used");
process.env.LIFEOS_BACKUP_SECRET = "env-secret"; B.config(); assert.equal(getSetting("backup_secret"), undefined); assert.deepEqual(B.secretsInDb(), []); assert.deepEqual(B.secretsFromEnv(), { secret: true, passphrase: true }); ok("the same for the R2 secret key");
console.log(`\n${n} checks passed`);
