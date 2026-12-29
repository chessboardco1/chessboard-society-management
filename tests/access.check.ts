// Opens every page and download on the running practice copy as each role, and checks who gets in.
// Run: npm run demo (in one window), then npm run test:access
import { randomBytes } from "node:crypto";
import { db } from "@/server/core";
import { sha256 } from "@/server/passwords";
if (!new URL(process.env.DATABASE_URL!).pathname.startsWith("/kimf_demo")) throw new Error("This check only runs on the practice copy.");
const base = process.env.BASE ?? "http://127.0.0.1:3100", b = (await db.building.findFirstOrThrow()).id, made: string[] = [];
const cookie = async (username: string) => { const u = await db.user.findUniqueOrThrow({ where: { username } }), t = randomBytes(32).toString("base64url"); made.push(sha256(t)); await db.session.create({ data: { id: sha256(t), userId: u.id, buildingId: b, expiresAt: new Date(Date.now() + 6e5) } }); return `kimf_session=${t}`; };
const who = Object.fromEntries(await Promise.all(["admin", "treasurer", "auditor", "owner101", "newowner"].map(async (n) => [n, await cookie(n)]))) as Record<string, string>;
const flat = async (n: string) => (await db.flat.findFirstOrThrow({ where: { number: n } })).id, mine = await flat("101"), other = await flat("102");
const pay = async (f: string) => (await db.payment.findFirstOrThrow({ where: { flatId: f, kind: "RECEIPT" } })).id, bill = async (f: string) => (await db.maintenanceBill.findFirstOrThrow({ where: { flatId: f } })).id;
const expense = await db.expense.findFirstOrThrow({ where: { status: "PAID" } }), pendingBill = (await db.expense.findFirst({ where: { status: "PENDING_APPROVAL", billFileId: { not: null } } }))?.billFileId, bank = (await db.bankAccount.findFirstOrThrow({ where: { type: "BANK" } })).id, car = (await db.vehicle.findFirstOrThrow()).id;
// The practice data has one collection for this check; it is made once and left there.
const coll = (await db.collection.findFirst({ where: { buildingId: b } }) ?? await db.collection.create({ data: { buildingId: b, title: "Access check", type: "OTHER", createdBy: "Check" } })).id;
const other1 = await db.otherReceipt.findFirstOrThrow({ where: { buildingId: b, flatId: null } }), mineGave = await db.otherReceipt.findFirst({ where: { buildingId: b, flatId: mine } }), solar = await db.collection.findFirstOrThrow({ where: { buildingId: b, title: "Solar installation" } });
const S = ["admin", "treasurer", "auditor"], ALL = [...S, "owner101", "newowner"], A = ["admin"];
type Case = [path: string, allowed: string[]];
const cases: Case[] = [
  ...["/", "/flats", `/flats/${other}`, `/flats/${other}?tab=bills`, `/flats/${other}?tab=payments`, `/flats/${other}?tab=vehicles`, `/flats/${other}?tab=details`, `/flats/${other}?tab=history`, "/payments", "/payments?tab=verify", `/payments/${await pay(other)}`, "/expenses", `/expenses/${expense.id}`, "/billing", "/reminders", "/funds", `/funds/${bank}`, "/reports", "/vehicles", "/vehicles?tab=requests", `/vehicles/${car}`, "/parking", "/queries"].map((p): Case => [p, S]),
  ...["/users", "/settings", "/backup"].map((p): Case => [p, A]), ["/audit", ["admin", "auditor"]],
  ...["/society", "/society?month=2026-11", "/notices", "/documents", "/notifications", "/my"].map((p): Case => [p, ALL]), ...["/my/pay", "/my/vehicles", "/my/queries"].map((p): Case => [p, ["owner101"]]),
  ...["/collections", `/collections/${coll}`, `/collections/${solar.id}`, `/api/reports/collection?id=${solar.id}`, `/api/reports/collection?id=${solar.id}&format=xlsx`].map((p): Case => [p, ALL]), ...["/collections/maintenance", "/collections/maintenance?month=2026-11", "/received", `/received/${other1.id}`, `/api/receipts/other/${other1.id}`].map((p): Case => [p, S]), ...["flats", "details"].map((t): Case => [`/collections/${solar.id}?tab=${t}`, ALL]), ...(mineGave ? [[`/api/receipts/other/${mineGave.id}`, [...S, "owner101"]] as Case] : []), ["/receive?from=BUILDER", ["admin", "treasurer"]], [`/receive?for=coll:${solar.id}`, ["admin", "treasurer"]], [`/spend?for=${solar.id}`, ["admin", "treasurer"]], ...["/receive", `/receive?flat=${other}`, "/spend", "/check"].map((p): Case => [p, ["admin", "treasurer"]]), ...["/collections/new", "/names"].map((p): Case => [p, A]), ["/start", []], ...["/more", "/help", "/society?more=1"].map((p): Case => [p, ALL]), ["/my?tab=ledger", ALL], ["/my?tab=bills", ALL], [`/flats/${other}?tab=ledger`, S],
  ["/api/quick", S], ["/api/search?q=101", S], [`/api/receipts/${await pay(mine)}`, [...S, "owner101"]], [`/api/receipts/${await pay(other)}`, S], [`/api/bills/${await bill(mine)}`, [...S, "owner101"]], [`/api/bills/${await bill(other)}`, S],
  [`/api/reports/ledger?flatId=${mine}`, [...S, "owner101"]], [`/api/reports/ledger?flatId=${other}`, S], ["/api/reports/monthly?month=2026-11", ALL], ["/api/reports/annual?year=2026&format=xlsx", ALL],
  ...["reminders", "dues", "payments", "expenses", "other-money", "collections", "transactions", "ledgers", "owners", "vehicle-registry", "four-wheelers", "two-wheelers", "parking-slots", "parking-available", "vehicle-parking", "vehicle-history", "vehicle-count", "parking-disputes"].flatMap((k): Case[] => [[`/api/reports/${k}?format=xlsx`, S], [`/api/reports/${k}?format=csv`, S]]),
  [`/api/files/${expense.billFileId}`, ALL], ...(pendingBill ? [[`/api/files/${pendingBill}`, S] as Case] : []), ["/api/templates/payments", A], ["/api/backup", A], ["/api/reports/nothing", []], ["/api/reports/__proto__", []],
];
let bad = 0, n = 0;
// Three pages at a time: quick, without overloading a small computer.
const queue = [...cases];
const worker = async () => { for (let c = queue.shift(); c; c = queue.shift()) await check(c); };
const check = ([path, allowed]: Case) => Promise.all([...ALL, "nobody"].map(async (u) => {
  const r = await fetch(base + path, { headers: u === "nobody" ? {} : { cookie: who[u] }, redirect: "manual" }), text = r.headers.get("content-type")?.includes("html") ? await r.text() : (await r.arrayBuffer(), "");
  // A page that sends the visitor elsewhere does so with a status or, once loading has started, with a redirect in the page itself.
  const away = r.status >= 300 || /NEXT_REDIRECT|http-equiv="refresh"/.test(text), want = allowed.includes(u), ok = !away; n++;
  if (r.status >= 500 || ok !== want) { bad++; console.log(`${want ? "should open" : "should be refused"}: ${path} as ${u} gave ${r.status}`); }
}));
await Promise.all([worker(), worker(), worker()]);
// An owner sees the totals of a collection, never who else gave.
for (const p of ["", "?tab=flats", "?tab=details", "?all=1"]) { const t = await (await fetch(`${base}/collections/${solar.id}${p}`, { headers: { cookie: who.owner101 } })).text(); n++; if (!t.includes("Solar installation") || /Sample Owner (?!101)|Sample Donor/.test(t)) { bad++; console.log(`an owner can see other people's names on the collection page ${p}`); } }
const cron = await fetch(`${base}/api/cron/daily`); n++; if (cron.status !== 401) { bad++; console.log(`daily job without its secret gave ${cron.status}`); }
await db.session.deleteMany({ where: { id: { in: made } } }); await db.$disconnect();
console.log(bad ? `${bad} of ${n} checks failed.` : `All ${n} access checks passed.`); process.exit(bad ? 1 : 0);
