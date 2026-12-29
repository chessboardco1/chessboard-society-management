// Starts the real system on this computer: database, updates, website, daily job and a daily backup.
// Usage: node scripts/start.mjs [--open] [--wifi]      --wifi lets phones on the same Wi-Fi open it. PORT and HOST can be set in the environment (defaults 3000 and 127.0.0.1)
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { config } from "dotenv";
import { sayPhone, wifi } from "./wifi.mjs";
const node = process.execPath, run = (...a) => execFileSync(node, a, { stdio: "inherit" });
run("scripts/local-db.mjs", "setup");
config({ quiet: true });
const port = process.env.PORT ?? "3000", host = process.env.HOST ?? (wifi ? "0.0.0.0" : "127.0.0.1"), base = `http://localhost:${port}`, local = new URL(process.env.DATABASE_URL).port === "5433";
execFileSync(node, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { stdio: "pipe" });
run("node_modules/tsx/dist/cli.mjs", "prisma/seed.ts");
// Build when there is no build yet, or when the source changed after it.
const newest = (d) => Math.max(...readdirSync(d, { withFileTypes: true }).map((e) => (e.isDirectory() ? newest(join(d, e.name)) : statSync(join(d, e.name)).mtimeMs)));
if (!existsSync(".next/BUILD_ID") || statSync(".next/BUILD_ID").mtimeMs < Math.max(newest("src"), statSync("package.json").mtimeMs, statSync("next.config.ts").mtimeMs)) { console.log("Preparing the website. This takes a minute or two, only after a change."); run("node_modules/next/dist/bin/next", "build"); }
const web = spawn(node, ["node_modules/next/dist/bin/next", "start", "-p", port, "-H", host], { stdio: "inherit" });
const stop = () => web.kill("SIGTERM"); process.on("SIGINT", stop); process.on("SIGTERM", stop);
web.on("exit", (c) => { if (local) run("scripts/local-db.mjs", "stop"); process.exit(c ?? 0); });
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
async function daily() {
  try {
    // The job does nothing the second time in a day, so it is safe to call again.
    const r = await fetch(`http://127.0.0.1:${port}/api/cron/daily`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    if (!r.ok) console.error(`The daily job answered ${r.status}.`);
    const setUp = (await r.json().catch(() => null))?.ran?.length;
    if (local && setUp && !(existsSync("backups") && readdirSync("backups").some((f) => f.startsWith(`kim-f-${today()}`)))) await new Promise((ok) => spawn(node, ["node_modules/tsx/dist/cli.mjs", "scripts/backup.ts", "--keep=14"], { stdio: "inherit" }).on("exit", ok));
  } catch (e) { console.error("The daily job could not run:", e.message); }
}
for (let i = 0; i < 60; i++) {
  await new Promise((ok) => setTimeout(ok, 1000));
  if (!(await fetch(`http://127.0.0.1:${port}/api/health`).catch(() => null))?.ok) continue;
  const fresh = (await fetch(`http://127.0.0.1:${port}/setup`, { redirect: "manual" })).status === 200, open = fresh ? `${base}/setup?code=${process.env.SETUP_CODE}` : base;
  console.log(`\nKim F is running at ${base}\n${fresh ? "Create the administrator on the page that opens. The setup code is the SETUP_CODE line in the .env file.\n" : ""}Leave this window open. Close it, or press Ctrl+C, to stop.\n`);
  if (wifi) sayPhone(port);
  if (process.argv.includes("--open")) spawn(process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open", [open], { stdio: "ignore" }).on("error", () => {});
  void daily(); setInterval(daily, 6 * 3600e3).unref();
  break;
}
