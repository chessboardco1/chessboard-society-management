// Runs the PostgreSQL 17 server that ships in node_modules. Data lives in .data/pg.
// Usage: node scripts/local-db.mjs setup | start | stop | status | ensure <dbname> | drop <dbname>
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, chmodSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, ".data", "pg");
const envFile = join(root, ".env");
const PORT = 5433;
const plat = process.platform === "win32" ? "windows" : process.platform;
const bin = join(root, "node_modules", "@embedded-postgres", `${plat}-${process.arch}`, "native", "bin");
const exe = (n) => join(bin, process.platform === "win32" ? `${n}.exe` : n);
const secret = (n = 24) => randomBytes(n).toString("base64url");

function readEnv() {
  if (!existsSync(envFile)) return {};
  return Object.fromEntries(
    readFileSync(envFile, "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1).trim()];
    }),
  );
}

export function setup() {
  if (!existsSync(envFile)) {
    const pw = secret();
    writeFileSync(envFile, [
      `DATABASE_URL=postgresql://kimf:${pw}@127.0.0.1:${PORT}/kimf`,
      `SETUP_CODE=${secret(9)}`,
      `CRON_SECRET=${secret()}`,
      "STORAGE_DRIVER=disk",
      "STORAGE_DIR=.data/files",
      "",
    ].join("\n"));
    chmodSync(envFile, 0o600);
    console.log("Created .env with fresh random secrets.");
  }
  const url = new URL(readEnv().DATABASE_URL);
  if (url.port !== String(PORT)) return console.log("DATABASE_URL points to an external database; local server not needed.");
  if (!existsSync(join(dataDir, "PG_VERSION"))) {
    mkdirSync(dirname(dataDir), { recursive: true });
    const pwFile = join(root, ".data", ".pw");
    writeFileSync(pwFile, decodeURIComponent(url.password), { mode: 0o600 });
    try {
      execFileSync(exe("initdb"), ["-D", dataDir, "-U", "kimf", "--auth=scram-sha-256", `--pwfile=${pwFile}`, "--encoding=UTF8", "--locale=C"], { stdio: "pipe" });
    } finally {
      rmSync(pwFile, { force: true });
    }
    writeFileSync(join(dataDir, "postgresql.auto.conf"),
      `port = ${PORT}\nlisten_addresses = '127.0.0.1'\nunix_socket_directories = ''\nshared_buffers = '64MB'\nmax_connections = 40\n`);
    console.log("Created the local database in .data/pg");
  }
}

const running = () => spawnSync(exe("pg_ctl"), ["-D", dataDir, "status"]).status === 0;

export function start() {
  if (running()) return;
  execFileSync(exe("pg_ctl"), ["-D", dataDir, "-l", join(root, ".data", "postgres.log"), "-w", "-t", "60", "start"], { stdio: "ignore" });
  console.log("Database started.");
}

export function stop() {
  if (running()) execFileSync(exe("pg_ctl"), ["-D", dataDir, "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  console.log("Database stopped.");
}

async function admin(fn) {
  const url = new URL(readEnv().DATABASE_URL);
  url.pathname = "/postgres";
  const c = new pg.Client({ connectionString: url.toString() });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}

export const ensure = (name) => admin(async (c) => {
  if (!/^[a-z_]+$/.test(name)) throw new Error("bad name");
  const r = await c.query("select 1 from pg_database where datname=$1", [name]);
  if (!r.rowCount) await c.query(`create database ${name}`);
});

const drop = (name) => admin(async (c) => {
  if (!/^kimf_(test|demo|restore)[a-z_]*$/.test(name)) throw new Error("Only kimf_test*, kimf_demo* and kimf_restore* databases can be dropped.");
  await c.query(`drop database if exists ${name} with (force)`);
});

const [cmd, arg] = process.argv.slice(2);
if (cmd === "setup") { setup(); if (new URL(readEnv().DATABASE_URL).port === String(PORT)) { start(); await ensure("kimf"); } }
else if (cmd === "start") start();
else if (cmd === "stop") stop();
else if (cmd === "status") console.log(running() ? "running" : "stopped");
else if (cmd === "ensure") await ensure(arg);
else if (cmd === "drop") await drop(arg);
