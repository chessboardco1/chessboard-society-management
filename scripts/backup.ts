// Writes one backup zip into the backups folder. Usage: npm run backup [-- folder] ; --keep=14 removes older files made by this script.
import "dotenv/config";
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { makeBackup } from "@/server/backup";
import { db } from "@/server/core";
const args = process.argv.slice(2), dir = resolve(args.find((a) => !a.startsWith("--")) ?? "backups"), keep = Number(args.find((a) => a.startsWith("--keep="))?.slice(7) ?? 0);
const stamp = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "medium" }).format(new Date()).replace(" ", "_").replaceAll(":", "");
mkdirSync(dir, { recursive: true });
const file = join(dir, `kim-f-${stamp}.zip`), b = await makeBackup();
writeFileSync(file, b, { mode: 0o600 });
if (keep > 0) for (const f of readdirSync(dir).filter((f) => /^kim-f-\d{4}-\d\d-\d\d_\d{6}\.zip$/.test(f)).sort().slice(0, -keep)) unlinkSync(join(dir, f));
console.log(`Backup saved: ${file} (${(b.length / 1e6).toFixed(1)} MB)`);
await db.$disconnect();
