// Loads a backup zip into a NEW, EMPTY database. It refuses if the database already has logins or money entries.
// Usage: npm run restore -- backups/kim-f-....zip            into the database in .env
//        npm run restore -- backups/kim-f-....zip --check    into a throwaway local database, to prove the file works
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { today } from "@/lib/dates";
const file = process.argv.slice(2).find((a) => !a.startsWith("--")), check = process.argv.includes("--check");
if (!file || !existsSync(file)) { console.error("Give the backup file, for example: npm run restore -- backups/kim-f-2027-01-01_090000.zip"); process.exit(1); }
const url = new URL(process.env.DATABASE_URL!), local = url.port === "5433", run = (...a: string[]) => execFileSync(process.execPath, ["scripts/local-db.mjs", ...a], { stdio: "inherit" });
if (local) run("start");
if (check) {
  if (!local) { console.error("--check uses the built-in local database."); process.exit(1); }
  url.pathname = "/kimf_restore"; process.env.DATABASE_URL = url.toString(); process.env.STORAGE_DRIVER ??= "disk"; process.env.STORAGE_DIR = ".data/restore-files";
  run("drop", "kimf_restore"); run("ensure", "kimf_restore");
}
execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { stdio: "pipe", env: process.env });
const { restoreBackup } = await import("@/server/backup"), { db } = await import("@/server/core"), { integrity } = await import("@/server/reports/statement");
let bad = 0;
try {
  const r = await restoreBackup(readFileSync(file));
  const { readStored } = await import("@/server/files"), { sha256 } = await import("@/server/passwords");
  for (const f of await db.storedFile.findMany()) if (sha256(new Uint8Array(await readStored(f))) !== f.sha256) { bad++; console.log(`The file ${f.name} is damaged.`); }
  console.log(`Restored ${Object.values(r.counts).reduce((a, b) => a + b, 0)} records and ${r.files} files.`);
  for (const b of await db.building.findMany()) for (const c of (await integrity(b.id, today())).checks) if (!c.ok) { bad++; console.log(`${b.name}: ${c.name} does not agree. ${c.detail ?? ""}`); }
  console.log(bad ? `${bad} checks did not agree.` : "The books agree.");
} catch (e) { bad = 1; console.error(e instanceof Error ? e.message : e); }
await db.$disconnect();
if (check) { run("drop", "kimf_restore"); rmSync(".data/restore-files", { recursive: true, force: true }); console.log("Checked in a throwaway copy, now removed. Your records were not touched."); }
process.exit(bad ? 1 : 0);
