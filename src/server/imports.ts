import ExcelJS from "exceljs";
import type { Occupancy, PaymentMethod } from "@/generated/prisma/client";
import { isISODate, today } from "@/lib/dates";
import { METHOD, OCCUPANCY } from "@/lib/labels";
import { inr } from "@/lib/money";
import { AppError, Dec, audit, db, locked, need, normRef, type Ctx } from "./core";
import { recordPayments, type PaymentInput } from "./payments";
import { mobile, saveOwner } from "./people";
import { setOpeningBalance, saveRule } from "./billing";
import { importStatement, type StatementLine } from "./funds";
import { sniff } from "./files";

export type ImportKind = "payments" | "owners" | "statement";
const COLS: Record<ImportKind, { key: string; label: string; need?: boolean; hint: string; example: string }[]> = {
  payments: [
    { key: "flat", label: "Flat", need: true, hint: "Flat number, for example 001 or 1204", example: "001" }, { key: "date", label: "Payment date", need: true, hint: "DD-MM-YYYY", example: "05-01-2027" }, { key: "amount", label: "Amount", need: true, hint: "Rupees", example: "3000" },
    { key: "method", label: "Method", need: true, hint: Object.values(METHOD).join(", "), example: "UPI" }, { key: "reference", label: "Reference", hint: "Transaction ID or cheque number", example: "412345678901" }, { key: "account", label: "Account", hint: "Name of the bank or cash account; blank uses the usual one", example: "" }, { key: "notes", label: "Notes", hint: "Optional", example: "" }],
  owners: [
    { key: "flat", label: "Flat", need: true, hint: "Flat number", example: "001" }, { key: "name", label: "Owner name", need: true, hint: "Name on record", example: "" }, { key: "coOwner", label: "Co-owner name", hint: "Optional", example: "" }, { key: "mobile", label: "Mobile", hint: "10 digits", example: "" }, { key: "email", label: "Email", hint: "Optional", example: "" },
    { key: "since", label: "Owner since", hint: "DD-MM-YYYY, optional", example: "" }, { key: "occupancy", label: "Occupancy", hint: Object.values(OCCUPANCY).join(", "), example: "Owner occupied" }, { key: "tenant", label: "Tenant name", hint: "If rented", example: "" }, { key: "tenantMobile", label: "Tenant mobile", hint: "If rented", example: "" },
    { key: "maintenance", label: "Own monthly maintenance", hint: "Only if this flat pays a different amount from the building rate", example: "" }, { key: "dues", label: "Opening dues", hint: "Unpaid amount on the day you start", example: "" }, { key: "advance", label: "Opening advance", hint: "Amount paid ahead on the day you start", example: "" }, { key: "notes", label: "Notes", hint: "Optional", example: "" }],
  statement: [
    { key: "date", label: "Date", need: true, hint: "DD-MM-YYYY", example: "05-01-2027" }, { key: "description", label: "Description", need: true, hint: "As printed by the bank", example: "" }, { key: "reference", label: "Reference", hint: "UTR or cheque number", example: "" }, { key: "in", label: "Money in", hint: "Credit or deposit", example: "3000" }, { key: "out", label: "Money out", hint: "Debit or withdrawal", example: "" }],
};
const ALIAS: Record<string, string> = { "flat number": "flat", "flat no": "flat", date: "date", "transaction date": "date", "txn date": "date", "value date": "date", narration: "description", particulars: "description", credit: "in", deposit: "in", "deposit amt": "in", debit: "out", withdrawal: "out", "withdrawal amt": "out", utr: "reference", "ref no": "reference", "chq ref no": "reference", owner: "name", "amount received": "amount", "payment method": "method" };

export async function template(kind: ImportKind, buildingId: string) {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Data"), help = wb.addWorksheet("How to fill"), cols = COLS[kind];
  ws.addRow(cols.map((c) => c.label)).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }];
  cols.forEach((c, i) => { ws.getColumn(i + 1).width = Math.max(14, c.label.length + 4); ws.getColumn(i + 1).numFmt = "@"; });
  if (kind === "owners") for (const f of await db.flat.findMany({ where: { buildingId }, orderBy: [{ floor: { number: "asc" } }, { position: "asc" }] })) ws.addRow([f.number]);
  help.addRow(["Column", "Required", "What to enter", "Example"]).font = { bold: true };
  for (const c of cols) help.addRow([c.label, c.need ? "Yes" : "No", c.hint, c.example]);
  help.addRow([]); help.addRow(["Fill the Data sheet from row 2. Do not change the column headings."]);
  [26, 10, 60, 18].forEach((w, i) => { help.getColumn(i + 1).width = w; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function text(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") { if ("result" in v) return text(v.result as ExcelJS.CellValue); if ("richText" in v) return v.richText.map((r) => r.text).join(""); if ("text" in v) return String(v.text); return ""; }
  return String(v).trim();
}
/** Accepts 5-1-2027, 05/01/2027, 2027-01-05 and Excel dates. Day always comes first. */
export function parseLooseDate(s: string) {
  if (isISODate(s)) return s;
  // A real Excel date pasted into a text column arrives as its serial number: days since 30 Dec 1899.
  if (/^\d{5}(\.0+)?$/.test(s) && Number(s) >= 36526 && Number(s) < 73051) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 864e5).toISOString().slice(0, 10);
  const m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/), n = s.match(/^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ,]+(\d{2}|\d{4})$/);
  const mon = n ? "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(n[2].toLowerCase()) / 3 + 1 : 0, p = m ?? n;
  if (!p) return null;
  const y = p[3].length === 2 ? `20${p[3]}` : p[3], iso = `${y}-${String(m ? m[2] : mon).padStart(2, "0")}-${p[1].padStart(2, "0")}`;
  return isISODate(iso) ? iso : null;
}
function csvRows(s: string) {
  const out: string[][] = [[]]; let cur = "", q = false;
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === ",") { out.at(-1)!.push(cur); cur = ""; } else if (c === "\n") { out.at(-1)!.push(cur); cur = ""; out.push([]); } else if (c !== "\r") cur += c; }
  out.at(-1)!.push(cur); return out.map((r) => r.map((x) => x.trim()));
}

export async function readSheet(kind: ImportKind, name: string, bytes: Uint8Array) {
  if (bytes.length > 4 * 1024 * 1024) throw new AppError("The file is larger than 4 MB.");
  let grid: string[][];
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer); } catch { throw new AppError("The Excel file could not be read. Save it again as .xlsx."); }
    const ws = wb.getWorksheet("Data") ?? wb.worksheets[0]; grid = [];
    ws?.eachRow({ includeEmpty: false }, (r) => { const row: string[] = []; for (let i = 1; i <= Math.min(ws.columnCount, 30); i++) row.push(text(r.getCell(i).value)); grid.push(row); });
  } else if (sniff(bytes) || /\.xls$/i.test(name)) throw new AppError("Upload an .xlsx or .csv file.");
  else grid = csvRows(new TextDecoder().decode(bytes).replace(/^\uFEFF/, ""));
  const cols = COLS[kind], norm = (s: string) => s.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  const keyOf = (h: string) => cols.find((c) => norm(c.label) === norm(h))?.key ?? (cols.some((c) => c.key === ALIAS[norm(h)]) ? ALIAS[norm(h)] : undefined);
  const start = grid.findIndex((r) => { const k = r.map(keyOf); return cols.filter((c) => c.need).every((c) => k.includes(c.key)); });
  if (start < 0) throw new AppError(`The heading row was not found. The file needs these columns: ${cols.filter((c) => c.need).map((c) => c.label).join(", ")}.`);
  const keys = grid[start].map(keyOf);
  const rows = grid.slice(start + 1).map((r, i) => ({ line: start + 2 + i, v: Object.fromEntries(keys.map((k, j) => [k, r[j] ?? ""]).filter(([k]) => k)) as Record<string, string> })).filter((r) => Object.entries(r.v).some(([k, v]) => v && !(kind === "owners" && k === "flat")));
  if (!rows.length) throw new AppError("The file has no filled rows.");
  if (rows.length > 2000) throw new AppError("Import at most 2,000 rows at a time.");
  return rows;
}

export type Checked = { line: number; values: string[]; problems: string[] };
const amt = (s: string) => { try { const d = new Dec(s.replace(/[₹,\s]/g, "")); return d.gt(0) && d.decimalPlaces() <= 2 ? d.toFixed(2) : null; } catch { return null; } };
const look = (m: Record<string, string>, s: string) => { const n = s.toLowerCase().replace(/[^a-z]/g, ""); return Object.keys(m).find((k) => k.toLowerCase().replace(/_/g, "") === n || m[k].toLowerCase().replace(/[^a-z]/g, "") === n); };

/** Checks every row first. Nothing is saved while any row has a problem. */
export async function runImport(ctx: Ctx, kind: ImportKind, rows: Awaited<ReturnType<typeof readSheet>>, o: { commit: boolean; accountId?: string; openingDate?: string }) {
  need(ctx, kind === "statement" ? "funds.reconcile" : "import.run");
  const flats = new Map((await db.flat.findMany({ where: { buildingId: ctx.buildingId }, include: { owners: { where: { endedOn: null } } } })).map((f) => [f.number, f]));
  const flatOf = (s: string) => flats.get(s) ?? flats.get(s.padStart(3, "0"));
  const checked: Checked[] = []; const go: ((ctx: Ctx) => unknown)[] = [];

  if (kind === "payments") {
    const accts = await db.bankAccount.findMany({ where: { buildingId: ctx.buildingId, active: true } }), seen = new Map<string, number>(), list: PaymentInput[] = [];
    const old = new Set((await db.payment.findMany({ where: { buildingId: ctx.buildingId, status: "VERIFIED", referenceNorm: { not: null } }, select: { referenceNorm: true } })).map((p) => p.referenceNorm));
    for (const { line, v } of rows) {
      const p: string[] = [], f = flatOf(v.flat ?? ""), d = parseLooseDate(v.date ?? ""), a = amt(v.amount ?? ""), m = look(METHOD, v.method ?? ""), acc = v.account ? accts.find((x) => x.name.toLowerCase() === v.account.toLowerCase()) : undefined, ref = normRef(v.reference);
      if (!f) p.push(`Flat "${v.flat ?? ""}" does not exist`); if (!d) p.push("Date is not valid"); else if (d > today()) p.push("Date is in the future"); if (!a) p.push("Amount is not valid"); if (!m) p.push(`Method "${v.method ?? ""}" is not known`); if (v.account && !acc) p.push(`Account "${v.account}" does not exist`);
      if (ref && old.has(ref)) p.push("Reference is already recorded"); if (ref && seen.has(ref)) p.push(`Same reference as row ${seen.get(ref)}`); if (ref) seen.set(ref, line);
      checked.push({ line, values: [f?.number ?? v.flat ?? "", f?.owners[0]?.name ?? "", d ?? v.date ?? "", a ? inr(a) : v.amount ?? "", m ? METHOD[m] : v.method ?? "", v.reference ?? ""], problems: p });
      if (!p.length) list.push({ flatId: f!.id, amount: a!, date: d!, method: m as PaymentMethod, reference: v.reference, accountId: acc?.id, notes: v.notes, confirmed: true });
    }
    list.sort((x, y) => x.date.localeCompare(y.date));
    go.push((c) => recordPayments(c, list));
  } else if (kind === "owners") {
    const seen = new Set<string>(), jobs: (() => unknown)[] = [], date = o.openingDate && isISODate(o.openingDate) ? o.openingDate : today();
    const has = new Set([...(await db.maintenanceBill.findMany({ where: { buildingId: ctx.buildingId, kind: "OPENING", cancelledOn: null }, select: { flatId: true } })), ...(await db.payment.findMany({ where: { buildingId: ctx.buildingId, kind: "OPENING_ADVANCE", status: "VERIFIED" }, select: { flatId: true } }))].map((x) => x.flatId));
    const plan: { f: { id: string; notes: string | null }; v: Record<string, string>; occ: Occupancy; since: string | null; dues: string | null; adv: string | null; own: string | null }[] = [];
    for (const { line, v } of rows) {
      const p: string[] = [], f = flatOf(v.flat ?? ""), occ = v.occupancy ? look(OCCUPANCY, v.occupancy) : "OWNER_OCCUPIED", since = v.since ? parseLooseDate(v.since) : null, z = (s?: string) => !s || /^[₹\s0.,]*$/.test(s), dues = z(v.dues) ? null : amt(v.dues), adv = z(v.advance) ? null : amt(v.advance), own = z(v.maintenance) ? null : amt(v.maintenance);
      if (!f) p.push(`Flat "${v.flat ?? ""}" does not exist`); else if (seen.has(f.id)) p.push("This flat appears twice"); else seen.add(f.id);
      if (!v.name) p.push("Owner name is missing"); if (!occ) p.push(`Occupancy "${v.occupancy}" is not known`); if (v.since && !since) p.push("Owner since is not a valid date");
      if (!z(v.dues) && !dues) p.push("Opening dues is not valid"); if (!z(v.advance) && !adv) p.push("Opening advance is not valid"); if (!z(v.maintenance) && !own) p.push("Own maintenance is not valid"); if (dues && adv) p.push("Enter dues or advance, not both"); if (f && (dues || adv) && has.has(f.id)) p.push("This flat already has an opening balance");
      for (const [k, l] of [["mobile", "Mobile"], ["tenantMobile", "Tenant mobile"]]) try { mobile(v[k], l); } catch (e) { p.push((e as Error).message.replace(/\.$/, "")); }
      if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) p.push("Email is not valid");
      checked.push({ line, values: [f?.number ?? v.flat ?? "", v.name ?? "", v.mobile ?? "", occ ? OCCUPANCY[occ] : v.occupancy, dues ? inr(dues) : "", adv ? inr(adv) : ""], problems: p });
      if (!p.length) plan.push({ f: f!, v, occ: occ as Occupancy, since, dues, adv, own });
    }
    go.push((c) => locked(c, async (tx) => {
      for (const x of plan) {
        const cur = await tx.owner.findFirst({ where: { flatId: x.f.id, endedOn: null } });
        await saveOwner(c, x.f.id, { name: x.v.name, coOwnerName: x.v.coOwner || cur?.coOwnerName, mobile: x.v.mobile || cur?.mobile, email: x.v.email || cur?.email, ownedSince: x.since ?? cur?.ownedSince?.toISOString().slice(0, 10) }, tx);
        await tx.flat.update({ where: { id: x.f.id }, data: { occupancy: x.occ, tenantName: x.occ === "RENTED" ? x.v.tenant || null : null, tenantMobile: x.occ === "RENTED" ? mobile(x.v.tenantMobile) : null, notes: x.v.notes || x.f.notes } });
        if (x.dues || x.adv) await setOpeningBalance(c, { flatId: x.f.id, kind: x.dues ? "DUES" : "ADVANCE", amount: (x.dues ?? x.adv)!, date }, tx);
      }
      await audit(tx, c, { action: "IMPORT", entity: "Owner", entityId: "import", summary: `${plan.length} flats updated from Excel` });
    }));
    for (const x of plan) if (x.own) jobs.push(() => saveRule(ctx, { type: "MAINTENANCE", name: "Maintenance", amount: x.own!, fromMonth: date, flatId: x.f.id }));
    go.push(async () => { for (const j of jobs) await j(); });
  } else {
    if (!o.accountId) throw new AppError("Choose the bank account.");
    const lines: StatementLine[] = [];
    for (const { line, v } of rows) {
      const p: string[] = [], d = parseLooseDate(v.date ?? ""), z = (s?: string) => !s || /^[\s0.,-]*$/.test(s), i = z(v.in) ? null : amt(v.in), out = z(v.out) ? null : amt(v.out);
      if (!d) p.push("Date is not valid"); else if (d > today()) p.push("Date is in the future"); if (!i === !out) p.push("Enter money in or money out");
      checked.push({ line, values: [d ?? v.date, v.description, v.reference ?? "", i ? inr(i) : "", out ? inr(out) : ""], problems: p });
      if (!p.length) lines.push({ date: d!, description: v.description, reference: v.reference, amount: i ?? `-${out}` });
    }
    go.push((c) => importStatement(c, o.accountId!, lines));
  }
  const bad = checked.filter((c) => c.problems.length).length;
  let result: unknown = null;
  if (o.commit) { if (bad) throw new AppError(`${bad} row${bad > 1 ? "s have" : " has"} a problem. Nothing was imported.`); for (const g of go) result = (await g(ctx)) ?? result; }
  return { headings: { payments: ["Flat", "Owner", "Date", "Amount", "Method", "Reference"], owners: ["Flat", "Owner", "Mobile", "Occupancy", "Opening dues", "Opening advance"], statement: ["Date", "Description", "Reference", "In", "Out"] }[kind], checked, bad, good: checked.length - bad, result };
}
