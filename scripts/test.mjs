// Runs the automated tests in their own database (kimf_test), never in the real one.
import "dotenv/config";
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
const url = new URL(process.env.DATABASE_URL);
url.pathname = "/kimf_test";
if (url.port === "5433") { for (const a of [["start"], ["drop", "kimf_test"], ["ensure", "kimf_test"]]) execFileSync("node", ["scripts/local-db.mjs", ...a], { stdio: "inherit" }); }
const env = { ...process.env, DATABASE_URL: url.toString(), STORAGE_DIR: ".data/test-files", NODE_ENV: "test" };
execFileSync("npx", ["prisma", "migrate", "deploy"], { env, stdio: "pipe" });
const files = readdirSync("tests").filter((f) => f.endsWith(".test.ts")).map((f) => `tests/${f}`);
process.exit(spawnSync("npx", ["tsx", "--test", "--test-concurrency=3", ...(process.argv[2] ? [`tests/${process.argv[2]}.test.ts`] : files)], { env, stdio: "inherit" }).status ?? 1);
