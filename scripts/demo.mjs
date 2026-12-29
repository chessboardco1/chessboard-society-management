// A separate practice copy with sample records, in its own database (kimf_demo). It never touches the real one.
// Usage: node scripts/demo.mjs reset | serve [--built] [--wifi] | access      --wifi lets phones on the same Wi-Fi open it
import "dotenv/config";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { sayPhone, wifi } from "./wifi.mjs";
const url = new URL(process.env.DATABASE_URL);
if (url.port !== "5433") { console.error("The practice copy works only with the built-in local database."); process.exit(1); }
url.pathname = "/kimf_demo";
const env = { ...process.env, DATABASE_URL: url.toString(), STORAGE_DRIVER: "disk", STORAGE_DIR: ".data/demo-files" }, db = (...a) => execFileSync(process.execPath, ["scripts/local-db.mjs", ...a], { stdio: "inherit" });
db("start");
if (process.argv[2] === "reset") {
  rmSync(".data/demo-files", { recursive: true, force: true });
  db("drop", "kimf_demo"); db("ensure", "kimf_demo");
  execFileSync("npx", ["prisma", "migrate", "deploy"], { env, stdio: "pipe" });
  execFileSync("npx", ["tsx", "scripts/demo-data.ts"], { env, stdio: "inherit" });
} else if (process.argv[2] === "access") {
  execFileSync("npx", ["tsx", "tests/access.check.ts"], { env, stdio: "inherit" });
} else {
  // Phones need the finished build: the developer mode refuses visitors from other devices.
  const built = wifi || process.argv.includes("--built");
  if (wifi && (process.argv.includes("--rebuild") || !existsSync(".next/BUILD_ID"))) execFileSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], { env, stdio: "inherit" });
  if (wifi) sayPhone(3100);
  spawn(process.execPath, ["node_modules/next/dist/bin/next", built ? "start" : "dev", "-p", "3100", "-H", wifi ? "0.0.0.0" : "127.0.0.1"], { env, stdio: "inherit" }).on("exit", (c) => process.exit(c ?? 0));
}
