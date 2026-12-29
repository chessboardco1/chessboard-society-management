import { finYear, fmtDate, fmtMonth, iso, monthStart, today, type ISODate } from "@/lib/dates";
import { ACCOUNT_TYPE, EXPENSE_STATUS, FLAT_STATUS, LEDGER, METHOD, OCCUPANCY, PARKING_TYPE, SLOT_CATEGORY, SLOT_OWNERSHIP, SLOT_STATE, SOURCE, TXN, VEHICLE_CATEGORY, VEHICLE_STATUS } from "@/lib/labels";
import type { Prisma } from "@/generated/prisma/client";
import { AppError, ZERO, day, db, sum, type Dec } from "../core";
import { flatPositions, flatStatus } from "../positions";
import { slotUse } from "../vehicles";
import { ledgerRows } from "../ledger";
import { collection, collectionBook, collections } from "../collections";
import { reminderList } from "../comms";
import { monthStatement, statement, trend, type MonthStatement, type Statement } from "./statement";
import type { ReportDoc, Section } from "./doc";

const m = (d: Dec) => d.toFixed(2);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
async function head(buildingId: string) { return db.building.findUniqueOrThrow({ where: { id: buildingId } }); }

function money(s: Statement | MonthStatement): Section[] {
  const c = s.cash, i = s.income;
  return [
    { kind: "facts", title: "Money received and paid", rows: [
      { label: "Opening bank balance", value: m(c.openingBank), type: "money" }, { label: "Opening cash balance", value: m(c.openingCash), type: "money" },
      ...(c.introduced.isZero() ? [] : [{ label: "Balances brought into the system", value: m(c.introduced), type: "money" as const }]),
      { label: "Collected from flats", value: m(c.collected), type: "money" }, { label: "From builder, donations and others", value: m(c.otherCollected), type: "money" }, { label: "Total received", value: m(c.received), type: "money", strong: true },
      { label: "Expenses paid", value: m(c.paid), type: "money", strong: true }, { label: "Closing bank balance", value: m(c.closingBank), type: "money" }, { label: "Closing cash balance", value: m(c.closingCash), type: "money" }, { label: "Closing society funds", value: m(c.closing), type: "money", strong: true },
    ] },
    { kind: "facts", title: "Income and expenditure", rows: [
      ...i.byType.map((b) => ({ label: `${b.label} billed`, value: m(b.total), type: "money" as const })),
      ...(i.creditNotes.isZero() ? [] : [{ label: "Less credit notes", value: m(i.creditNotes.negated()), type: "money" as const }]),
      { label: "Other income", value: m(i.other), type: "money" }, { label: "Total income", value: m(i.earned), type: "money", strong: true }, { label: "Total expenditure (expenses incurred)", value: m(i.expenses), type: "money", strong: true },
      { label: i.surplus.isNegative() ? "Net deficit" : "Net surplus", value: m(i.surplus), type: "money", strong: true },
    ] },
    { kind: "facts", title: "Owed to and by the society at the end", rows: [
      { label: "Outstanding from flats", value: m(s.dues.outstanding), type: "money" }, { label: "Of which past due date", value: m(s.dues.overdue), type: "money" }, { label: "Advance held for flats", value: m(s.dues.advance), type: "money" }, { label: "Unpaid vendor bills", value: m(s.dues.vendor), type: "money" }, ...(s.dues.deposits.isZero() ? [] : [{ label: "Deposits taken, less given back", value: m(s.dues.deposits), type: "money" as const }]),
    ] },
  ];
}

export async function monthlyReport(buildingId: string, periodIn: ISODate, audience: "full" | "owners", notes?: string | null): Promise<ReportDoc> {
  const period = monthStart(periodIn);
  const [b, s, t] = await Promise.all([head(buildingId), monthStatement(buildingId, period), trend(buildingId, period, 6)]);
  const count = { PAID: 0, PARTIAL: 0, OUTSTANDING: 0, ADVANCE: 0, NO_CHARGE: 0 };
  for (const p of s.flats) count[flatStatus(p)]++;
  const [cs, vs] = [s.expenses.categories, s.expenses.vendors];
  const showVendors = audience === "full" || b.ownersSeeVendorNames;
  const sections: Section[] = [
    { kind: "facts", title: "Collection", rows: [
      { label: "Billed this month", value: m(s.month.billed), type: "money" }, { label: "Settled against this month's bills", value: m(s.month.settled), type: "money" },
      { label: "Collection percentage", value: s.month.percent == null ? "No bills" : `${s.month.percent}%`, strong: true }, { label: "Pending from this month's bills", value: m(s.month.billed.minus(s.month.settled)), type: "money" },
      { label: "Money received from flats this month", value: m(s.cash.collected), type: "money" }, { label: "Change in advance held for flats", value: m(s.dues.advanceChange), type: "money" },
      { label: "Flats", value: `${count.PAID + count.ADVANCE} clear, ${count.PARTIAL} partly paid, ${count.OUTSTANDING} outstanding, ${count.NO_CHARGE} without charges` },
    ] },
    ...money(s),
    { kind: "compare", title: "Collected and paid out, by month", series: ["Collected", "Paid out"], rows: t.map((x) => ({ label: x.label, a: x.received, b: x.paid })) },
    { kind: "facts", title: "Expenses", rows: [
      { label: "Incurred this month", value: m(s.expenses.incurred), type: "money" }, { label: "Paid this month", value: m(s.expenses.paid), type: "money" }, { label: "Unpaid at month end", value: m(s.dues.vendor), type: "money" },
      ...(s.expenses.pendingCount ? [{ label: `Waiting for approval (${s.expenses.pendingCount}, not counted above)`, value: m(s.expenses.pendingApproval), type: "money" as const }] : []),
    ] },
    { kind: "bars", title: "Expenses by category", rows: cs.map((c) => ({ label: c.name, value: m(c.total) })) },
    ...(showVendors ? [{ kind: "table" as const, title: "Expenses by vendor", columns: [{ label: "Vendor", width: 3 }, { label: "Bills", type: "int" as const }, { label: "Incurred", type: "money" as const, width: 1.4 }, { label: "Paid", type: "money" as const, width: 1.4 }], rows: vs.map((v) => [v.name, v.count, m(v.incurred), m(v.paid)]), totals: ["Total", vs.reduce((a, v) => a + v.count, 0), m(sum(vs.map((v) => v.incurred))), m(sum(vs.map((v) => v.paid)))], empty: "No expenses this month." }] : []),
  ];
  if (audience === "full") sections.push(flatTable(s));
  if (notes) sections.unshift({ kind: "note", title: "Notes", text: notes });
  return { title: "Monthly report", period: fmtMonth(period), building: b.name, address: b.address, fileName: `${slug(b.name)}-monthly-report-${period.slice(0, 7)}${audience === "owners" ? "-owners" : ""}`, sections, signatory: { name: b.signatoryName, title: b.signatoryTitle } };
}

function flatTable(s: Statement): Section {
  const f = s.flats, t = (k: "monthBilled" | "monthReceived" | "outstanding" | "advance") => m(f.reduce((x, p) => x.plus(p[k]), ZERO));
  return { kind: "table", title: "Flat by flat", columns: [{ label: "Flat" }, { label: "Owner", width: 2.4 }, { label: "Billed", type: "money", width: 1.3 }, { label: "Paid", type: "money", width: 1.3 }, { label: "Outstanding", type: "money", width: 1.4 }, { label: "Advance", type: "money", width: 1.3 }, { label: "Status", width: 1.5 }], rows: f.map((p) => [p.number, p.owner ?? "Not recorded", m(p.monthBilled), m(p.monthReceived), m(p.outstanding), m(p.advance), FLAT_STATUS[flatStatus(p)]]), totals: ["Total", "", t("monthBilled"), t("monthReceived"), t("outstanding"), t("advance"), ""] };
}

/** Financial year, April to March. `start` is the first year, e.g. 2026 for 2026-27. */
export async function annualReport(buildingId: string, start: number, audience: "full" | "owners"): Promise<ReportDoc> {
  const from = `${start}-04-01`, yearEnd = `${start + 1}-03-31`, to = yearEnd > today() ? today() : yearEnd;
  if (from > today()) throw new AppError("That financial year has not started.");
  const [b, s, t] = await Promise.all([head(buildingId), statement(buildingId, from, to), trend(buildingId, to, 12)]);
  const rows = t.filter((x) => x.month >= from);
  return { title: "Annual report", period: `April ${start} to ${to === yearEnd ? `March ${start + 1}` : fmtDate(to)}`, building: b.name, address: b.address, fileName: `${slug(b.name)}-annual-report-${finYear(from)}`, signatory: { name: b.signatoryName, title: b.signatoryTitle }, sections: [
    ...money(s),
    { kind: "compare", title: "Received and paid out, by month", series: ["Received", "Paid out"], rows: rows.map((x) => ({ label: x.label, a: x.received, b: x.paid })) },
    { kind: "table", title: "Month by month", columns: [{ label: "Month" }, ...["Billed", "Received", "Expenses", "Paid out", "Dues at end", "Funds at end"].map((label) => ({ label, type: "money" as const, width: 1.3 }))], rows: rows.map((x) => [x.label, ...[x.billed, x.received, x.incurred, x.paid, x.outstanding, x.funds].map((v) => v.toFixed(2))]) },
    { kind: "bars", title: "Expenses by category", rows: s.expenses.categories.map((c) => ({ label: c.name, value: m(c.total) })) },
    ...(audience === "full" ? [yearFlats(s, from, to)] : []),
  ] };
  function yearFlats(st: Statement, a: string, z: string): Section { return { kind: "table", title: `Flat balances on ${fmtDate(z)}`, columns: [{ label: "Flat" }, { label: "Owner", width: 2.4 }, { label: "Outstanding", type: "money", width: 1.4 }, { label: "Advance", type: "money", width: 1.4 }], rows: st.flats.map((p) => [p.number, p.owner ?? "Not recorded", m(p.outstanding), m(p.advance)]), totals: ["Total", "", m(st.dues.outstanding), m(st.dues.advance)], empty: a }; }
}

export async function ledgerReport(buildingId: string, flatId: string, f: { from?: string; to?: string; type?: string } = {}): Promise<ReportDoc> {
  const [b, flat, rows, [p]] = await Promise.all([head(buildingId), db.flat.findFirstOrThrow({ where: { id: flatId, buildingId }, include: { owners: { where: { endedOn: null } } } }), ledgerRows(flatId, f), flatPositions(buildingId, today(), { flatId })]);
  return { title: `Ledger of flat ${flat.number}`, period: f.from || f.to ? `${f.from ? fmtDate(f.from) : "Start"} to ${fmtDate(f.to || today())}` : `up to ${fmtDate(today())}`, building: b.name, address: b.address, fileName: `${slug(b.name)}-ledger-${flat.number}`, sections: [
    { kind: "facts", title: "Summary", rows: [{ label: "Owner", value: flat.owners[0]?.name ?? "Not recorded" }, { label: "Outstanding today", value: m(p.outstanding), type: "money", strong: true }, { label: "Advance today", value: m(p.advance), type: "money", strong: true }] },
    { kind: "table", title: "Entries", columns: [{ label: "Date", type: "date", width: 1.2 }, { label: "Description", width: 3.6 }, { label: "Debit", type: "money", width: 1.2 }, { label: "Credit", type: "money", width: 1.2 }, { label: "Balance", type: "money", width: 1.3 }], rows: rows.map((r) => [iso(r.date), r.description, r.debit.isZero() ? null : m(r.debit), r.credit.isZero() ? null : m(r.credit), m(r.balance)]), totals: ["Total", "", m(sum(rows.map((r) => r.debit))), m(sum(rows.map((r) => r.credit))), rows.length ? m(rows.at(-1)!.balance) : "0.00"], empty: "No entries." },
    { kind: "note", title: "How to read this", text: "Debit is an amount charged to the flat. Credit is an amount paid by or credited to the flat. A positive balance is still to be paid; a negative balance is an advance." },
  ] };
}

type Range = { from?: string; to?: string };
const between = (r: Range) => (r.from || r.to ? { ...(r.from ? { gte: day(r.from) } : {}), ...(r.to ? { lte: day(r.to) } : {}) } : undefined);
const rangeLabel = (r: Range) => (r.from || r.to ? `${r.from ? fmtDate(r.from) : "Start"} to ${fmtDate(r.to || today())}` : `All, up to ${fmtDate(today())}`);

async function table(buildingId: string, title: string, period: string, columns: Extract<Section, { kind: "table" }>["columns"], rows: Extract<Section, { kind: "table" }>["rows"], extra: { totals?: Extract<Section, { kind: "table" }>["totals"]; empty?: string; landscape?: boolean } = {}): Promise<ReportDoc> {
  const b = await head(buildingId);
  return { title, period, building: b.name, address: b.address, fileName: `${slug(b.name)}-${slug(title)}-${today()}`, landscape: extra.landscape, sections: [{ kind: "table", title, columns, rows, totals: extra.totals, empty: extra.empty ?? "Nothing to show." }] };
}

/** One collection from start to now. Owners get the totals and the spending; other flats' payments are only added up. */
export async function collectionReport(buildingId: string, id: string, audience: "full" | "owners"): Promise<ReportDoc | null> {
  const [b, c, k] = await Promise.all([head(buildingId), collection(buildingId, id), collectionBook(buildingId, id)]);
  if (!c) return null;
  const full = audience === "full", names = full || b.ownersSeeVendorNames, NAME = { ...SOURCE, FLAT: "Flats", DONATION: "Donations", DEPOSIT: "Deposits" } as Record<string, string>, left = c.rows.filter((r) => r.due.gt(0));
  const sections: Section[] = [
    { kind: "facts", title: "Summary", rows: [
      ...(k.parts.length > 1 ? k.parts.map((p) => ({ label: `From: ${NAME[p.from]}`, value: m(p.total), type: "money" as const })) : []), { label: "Money received", value: m(k.received), type: "money", strong: true }, { label: "Money spent", value: m(k.spent), type: "money", strong: true }, ...(k.back.isZero() ? [] : [{ label: "Given back", value: m(k.back), type: "money" as const }]),
      { label: k.left.isNegative() ? "Short, paid from society funds" : "Left", value: m(k.left.abs()), type: "money", strong: true }, ...(c.budget ? [{ label: "Expected cost", value: m(c.budget), type: "money" as const }] : []),
      ...(c.amount ? [{ label: "Asked from each flat", value: m(c.amount), type: "money" as const }, { label: "Flats", value: `${c.paidFlats} of ${c.flats} paid` }, { label: "Still to come from flats", value: m(sum(left.map((r) => r.due))), type: "money" as const }] : []),
    ] },
    ...(c.details ? [{ kind: "note" as const, title: "Details", text: c.details }] : []),
  ];
  if (full) {
    let bal = ZERO;
    sections.push({ kind: "table", title: "All entries", columns: [{ label: "Date", type: DT, width: 1.2 }, { label: "Entry", width: 2.8 }, { label: "Details", width: 3.1 }, { label: "Received", type: T, width: 1.3 }, { label: "Paid out", type: T, width: 1.3 }, { label: "Balance", type: T, width: 1.3 }], rows: k.list.map((e) => { const out = e.from === "SPENT" || e.from === "BACK"; bal = out ? bal.minus(e.amount) : bal.plus(e.amount); return [iso(e.date), e.title, [e.note, e.vendor].filter(Boolean).join(", "), out ? null : m(e.amount), out ? m(e.amount) : null, m(bal)]; }), totals: ["Total", "", "", m(k.received), m(k.spent.plus(k.back)), m(k.left)], empty: "No money has come in or gone out yet." });
    if (c.amount) sections.push({ kind: "table", title: "Flats still to pay", columns: [{ label: "Flat" }, { label: "Owner", width: 2.4 }, { label: "Mobile", width: 1.5 }, { label: "Paid", type: T, width: 1.3 }, { label: "To pay", type: T, width: 1.3 }], rows: left.map((r) => [r.number, r.owner ?? "Not recorded", r.mobile, m(r.paid), m(r.due)]), totals: ["Total", "", "", m(sum(left.map((r) => r.paid))), m(sum(left.map((r) => r.due)))], empty: "Every flat has paid." });
  } else sections.push({ kind: "table", title: "Money spent", columns: [{ label: "Date", type: DT, width: 1.2 }, { label: "For", width: 3.2 }, ...(names ? [{ label: "Paid to", width: 2 }] : []), { label: "Amount", type: T, width: 1.3 }], rows: k.list.filter((e) => e.from === "SPENT").map((e) => [iso(e.date), e.title, ...(names ? [e.vendor] : []), m(e.amount)]), totals: ["Total", "", ...(names ? [""] : []), m(k.spent)], empty: "Nothing is spent yet." });
  return { title: c.title, period: `up to ${fmtDate(today())}`, building: b.name, address: b.address, fileName: `${slug(b.name)}-${slug(c.title) || "collection"}-${today()}`, sections, signatory: { name: b.signatoryName, title: b.signatoryTitle } };
}

const T = "money" as const, DT = "date" as const, I = "int" as const;
const flatOrder = [{ flat: { floor: { number: "asc" as const } } }, { flat: { position: "asc" as const } }];

async function vehicleTable(id: string, title: string, where: Prisma.VehicleWhereInput, history = false) {
  const vs = await db.vehicle.findMany({ where: { buildingId: id, ...where }, include: { flat: { include: { owners: { where: { endedOn: null } } } }, allocations: { include: { slot: true }, orderBy: { startedOn: "asc" } }, replacedBy: true }, orderBy: [...flatOrder, { category: "asc" }] });
  if (history) return table(id, title, `up to ${fmtDate(today())}`, [{ label: "Flat" }, { label: "Registration", width: 1.5 }, { label: "Vehicle", width: 2 }, { label: "Vehicle owner", width: 1.7 }, { label: "Registered", type: DT, width: 1.2 }, { label: "Removed", type: DT, width: 1.2 }, { label: "Status", width: 1.4 }, { label: "Replaced by", width: 1.5 }, { label: "Parking history", width: 3 }], vs.map((v) => [v.flat.number, v.regNo, v.makeModel, v.ownerName, iso(v.registeredOn), v.removedOn ? iso(v.removedOn) : null, VEHICLE_STATUS[v.status], v.replacedBy?.regNo ?? null, v.allocations.map((a) => `${a.slot.number}: ${fmtDate(a.startedOn)} to ${a.endedOn ? fmtDate(a.endedOn) : "now"}`).join("; ")]), { landscape: true });
  return table(id, title, `on ${fmtDate(today())}`, [{ label: "Flat" }, { label: "Flat owner", width: 2 }, { label: "Registration", width: 1.5 }, { label: "Make and model", width: 2 }, { label: "Kind", width: 1.6 }, { label: "Colour" }, { label: "Vehicle owner", width: 1.8 }, { label: "Slot" }, { label: "Registered", type: DT, width: 1.2 }], vs.map((v) => { const s = v.allocations.find((a) => !a.endedOn); return [v.flat.number, v.flat.owners[0]?.name ?? "Not recorded", v.regNo, v.makeModel, `${VEHICLE_CATEGORY[v.category]}, ${v.vehicleType}`, v.colour, v.ownerName, s?.slot.number ?? null, iso(v.registeredOn)]; }), { landscape: true });
}
const slotsWith = (id: string) => db.parkingSlot.findMany({ where: { buildingId: id }, include: { allocations: { where: { endedOn: null }, include: { flat: true, vehicle: true } } }, orderBy: { number: "asc" } });

type Entry = { title: string; group: "Money" | "Vehicles and parking"; range?: boolean; run: (id: string, r: Range) => Promise<ReportDoc> };
export const LIBRARY: Record<string, Entry> = {
  dues: { title: "Pending dues", group: "Money", run: async (id) => { const p = (await flatPositions(id, today())).filter((x) => x.outstanding.gt(0)); return table(id, "Pending dues", `on ${fmtDate(today())}`, [{ label: "Flat" }, { label: "Owner", width: 2.4 }, { label: "Mobile", width: 1.5 }, { label: "Oldest due date", type: DT, width: 1.4 }, { label: "Outstanding", type: T, width: 1.4 }, { label: "Past due date", type: T, width: 1.4 }], p.map((x) => [x.number, x.owner ?? "Not recorded", x.mobile, x.oldestDue ? iso(x.oldestDue) : null, m(x.outstanding), m(x.overdue)]), { totals: ["Total", "", "", "", m(sum(p.map((x) => x.outstanding))), m(sum(p.map((x) => x.overdue)))], empty: "No flat has dues." }); } },
  reminders: { title: "Reminder list with messages", group: "Money", run: async (id) => { const r = await reminderList(id); return table(id, "Reminder list", `on ${fmtDate(today())}`, [{ label: "Flat" }, { label: "Owner", width: 2 }, { label: "Mobile", width: 1.4 }, { label: "Due", type: T, width: 1.2 }, { label: "Past due date", type: T, width: 1.2 }, { label: "Message", width: 6 }], r.map((p) => [p.number, p.owner, p.mobile, m(p.outstanding), m(p.overdue), p.message]), { landscape: true, empty: "No flat has dues." }); } },
  payments: { title: "Payments received", group: "Money", range: true, run: async (id, r) => { const p = await db.payment.findMany({ where: { buildingId: id, kind: "RECEIPT", paymentDate: between(r) }, include: { flat: true, receipt: true, account: true }, orderBy: [{ paymentDate: "asc" }, { createdAt: "asc" }] }); return table(id, "Payments received", rangeLabel(r), [{ label: "Date", type: DT, width: 1.2 }, { label: "Receipt", width: 1.7 }, { label: "Flat" }, { label: "Owner", width: 2 }, { label: "Method", width: 1.2 }, { label: "Reference", width: 1.8 }, { label: "Account", width: 1.5 }, { label: "Amount", type: T, width: 1.3 }, { label: "Status", width: 1.8 }], p.map((x) => [iso(x.paymentDate), x.receipt?.number ?? null, x.flat.number, x.payerName, METHOD[x.method], x.reference, x.account?.name ?? null, m(x.amount), x.status === "VERIFIED" ? "Verified" : `Reversed ${fmtDate(x.reversedOn)}`]), { totals: ["Verified total", "", "", "", "", "", "", m(sum(p.filter((x) => x.status === "VERIFIED").map((x) => x.amount))), ""], landscape: true }); } },
  expenses: { title: "Expense register", group: "Money", range: true, run: async (id, r) => { const e = await db.expense.findMany({ where: { buildingId: id, expenseDate: between(r) }, include: { category: true, vendor: true, collection: true, payments: { where: { reversedOn: null } } }, orderBy: [{ expenseDate: "asc" }, { number: "asc" }] }), live = e.filter((x) => x.status === "APPROVED" || x.status === "PAID"), pd = (x: (typeof e)[number]) => sum(x.payments.map((p) => p.amount)); return table(id, "Expense register", rangeLabel(r), [{ label: "Date", type: DT, width: 1.2 }, { label: "Number", width: 1.8 }, { label: "Category", width: 1.7 }, { label: "Description", width: 2.6 }, { label: "Vendor", width: 1.7 }, { label: "Collection", width: 1.5 }, { label: "Invoice", width: 1.2 }, { label: "Amount", type: T, width: 1.3 }, { label: "Paid", type: T, width: 1.3 }, { label: "Status", width: 1.5 }], e.map((x) => [iso(x.expenseDate), x.number, x.category.name, x.description, x.vendor?.name ?? null, x.collection?.title ?? null, x.invoiceNo, m(x.amount), m(pd(x)), EXPENSE_STATUS[x.status]]), { totals: ["Approved total", "", "", "", "", "", "", m(sum(live.map((x) => x.amount))), m(sum(live.map(pd))), ""], landscape: true }); } },
  "other-money": { title: "Builder, donations and deposits", group: "Money", range: true, run: async (id, r) => { const o = await db.otherReceipt.findMany({ where: { buildingId: id, receivedOn: between(r) }, include: { flat: true, collection: true, account: true }, orderBy: [{ receivedOn: "asc" }, { createdAt: "asc" }] }), live = o.filter((x) => !x.cancelledOn); return table(id, "Builder, donations and deposits", rangeLabel(r), [{ label: "Date", type: DT, width: 1.2 }, { label: "Receipt", width: 1.8 }, { label: "Kind", width: 1.4 }, { label: "From", width: 2 }, { label: "Flat" }, { label: "For", width: 2.6 }, { label: "Collection", width: 1.8 }, { label: "Method", width: 1.2 }, { label: "Amount", type: T, width: 1.3 }, { label: "Status", width: 1.8 }], o.map((x) => [iso(x.receivedOn), x.number, SOURCE[x.source], x.payer, x.flat?.number ?? null, x.purpose, x.collection?.title ?? null, METHOD[x.method], m(x.amount), x.cancelledOn ? "Cancelled" : x.returnedOn ? `Given back ${fmtDate(x.returnedOn)}` : x.source === "DEPOSIT" ? "Held, to give back" : null]), { totals: ["Total, without cancelled", "", "", "", "", "", "", "", m(sum(live.map((x) => x.amount))), ""], landscape: true }); } },
  collections: { title: "All collections", group: "Money", run: async (id) => { const c = [...(await collections(id)), ...(await collections(id, true))]; return table(id, "All collections", `on ${fmtDate(today())}`, [{ label: "Collection", width: 2.6 }, { label: "Flats paid", width: 1.3 }, { label: "Received", type: T, width: 1.4 }, { label: "Spent", type: T, width: 1.4 }, { label: "Left", type: T, width: 1.4 }, { label: "Still to come", type: T, width: 1.4 }, { label: "Finished", type: DT, width: 1.2 }], c.map((x) => [x.title, x.amount ? `${x.paidFlats} of ${x.flats}` : "Any amount", m(x.received), m(x.spent), m(x.left), m(sum(x.rows.map((r) => r.due))), x.closedOn ? iso(x.closedOn) : null]), { totals: ["Total", "", m(sum(c.map((x) => x.received))), m(sum(c.map((x) => x.spent))), m(sum(c.map((x) => x.left))), m(sum(c.flatMap((x) => x.rows.map((r) => r.due)))), ""] }); } },
  transactions: { title: "Bank and cash book", group: "Money", range: true, run: async (id, r) => { const t = await db.financialTransaction.findMany({ where: { buildingId: id, date: between(r) }, include: { account: true, match: true }, orderBy: [{ date: "asc" }, { seq: "asc" }] }); return table(id, "Bank and cash book", rangeLabel(r), [{ label: "Date", type: DT, width: 1.2 }, { label: "Account", width: 1.6 }, { label: "Kind", width: 1.6 }, { label: "Description", width: 3 }, { label: "Reference", width: 1.6 }, { label: "In", type: T, width: 1.3 }, { label: "Out", type: T, width: 1.3 }, { label: "Bank match" }], t.map((x) => [iso(x.date), `${x.account.name} (${ACCOUNT_TYPE[x.account.type]})`, TXN[x.type], x.description, x.reference, x.amount.gt(0) ? m(x.amount) : null, x.amount.lt(0) ? m(x.amount.abs()) : null, x.match ? "Matched" : null]), { totals: ["Total", "", "", "", "", m(sum(t.filter((x) => x.amount.gt(0)).map((x) => x.amount))), m(sum(t.filter((x) => x.amount.lt(0)).map((x) => x.amount.abs()))), ""], landscape: true }); } },
  ledgers: { title: "All flat ledgers", group: "Money", range: true, run: async (id, r) => { const l = await db.ledgerEntry.findMany({ where: { buildingId: id, date: between(r) }, include: { flat: true }, orderBy: [...flatOrder, { date: "asc" }, { seq: "asc" }] }); return table(id, "All flat ledgers", rangeLabel(r), [{ label: "Flat" }, { label: "Date", type: DT, width: 1.2 }, { label: "Kind", width: 1.4 }, { label: "Description", width: 3.4 }, { label: "Debit", type: T, width: 1.2 }, { label: "Credit", type: T, width: 1.2 }], l.map((x) => [x.flat.number, iso(x.date), LEDGER[x.type], x.description, x.debit.isZero() ? null : m(x.debit), x.credit.isZero() ? null : m(x.credit)]), { totals: ["Total", "", "", "", m(sum(l.map((x) => x.debit))), m(sum(l.map((x) => x.credit)))] }); } },
  owners: { title: "Flat and owner list", group: "Money", run: async (id) => { const f = await db.flat.findMany({ where: { buildingId: id }, include: { owners: { where: { endedOn: null } } }, orderBy: [{ floor: { number: "asc" } }, { position: "asc" }] }); return table(id, "Flat and owner list", `on ${fmtDate(today())}`, [{ label: "Flat" }, { label: "Owner", width: 2 }, { label: "Co-owner", width: 1.8 }, { label: "Mobile", width: 1.4 }, { label: "Email", width: 2.2 }, { label: "Occupancy", width: 1.4 }, { label: "Tenant", width: 1.8 }, { label: "Tenant mobile", width: 1.4 }], f.map((x) => [x.number, x.owners[0]?.name ?? "Not recorded", x.owners[0]?.coOwnerName ?? null, x.owners[0]?.mobile ?? null, x.owners[0]?.email ?? null, OCCUPANCY[x.occupancy], x.tenantName, x.tenantMobile]), { landscape: true }); } },

  "vehicle-registry": { title: "Flat-wise vehicle registry", group: "Vehicles and parking", run: (id) => vehicleTable(id, "Flat-wise vehicle registry", { status: "ACTIVE" }) },
  "four-wheelers": { title: "Four-wheeler registry", group: "Vehicles and parking", run: (id) => vehicleTable(id, "Four-wheeler registry", { status: "ACTIVE", category: "FOUR_WHEELER" }) },
  "two-wheelers": { title: "Two-wheeler registry", group: "Vehicles and parking", run: (id) => vehicleTable(id, "Two-wheeler registry", { status: "ACTIVE", category: "TWO_WHEELER" }) },
  "parking-slots": { title: "Parking slot allocation", group: "Vehicles and parking", run: async (id) => { const s = await slotsWith(id); return table(id, "Parking slot allocation", `on ${fmtDate(today())}`, [{ label: "Slot" }, { label: "Location", width: 1.8 }, { label: "Type" }, { label: "For", width: 1.4 }, { label: "Status", width: 1.4 }, { label: "Flat" }, { label: "Owner", width: 1.8 }, { label: "Vehicle", width: 1.5 }, { label: "Since", type: DT, width: 1.2 }, { label: "Basis", width: 1.6 }, { label: "Rent", type: T }], s.flatMap((x) => (x.allocations.length ? x.allocations : [null]).map((a) => [x.number, x.location, PARKING_TYPE[x.type], SLOT_CATEGORY[x.category], SLOT_STATE[slotUse(x)], a?.flat.number ?? null, a?.ownerName ?? null, a?.vehicle?.regNo ?? null, a ? iso(a.startedOn) : null, a ? SLOT_OWNERSHIP[a.ownership] : null, a && a.monthlyRent.gt(0) ? m(a.monthlyRent) : null])), { landscape: true }); } },
  "parking-available": { title: "Available parking spaces", group: "Vehicles and parking", run: async (id) => { const s = (await slotsWith(id)).filter((x) => ["AVAILABLE", "PARTLY"].includes(slotUse(x))); return table(id, "Available parking spaces", `on ${fmtDate(today())}`, [{ label: "Slot" }, { label: "Location", width: 2 }, { label: "Type" }, { label: "For", width: 1.4 }, { label: "Size" }, { label: "Free spaces", type: I }], s.map((x) => [x.number, x.location, PARKING_TYPE[x.type], SLOT_CATEGORY[x.category], x.size, x.capacity - x.allocations.length]), { empty: "No slot is free." }); } },
  "vehicle-parking": { title: "Vehicle-wise parking", group: "Vehicles and parking", run: async (id) => { const v = await db.vehicle.findMany({ where: { buildingId: id, status: "ACTIVE" }, include: { flat: true, allocations: { where: { endedOn: null }, include: { slot: true } } }, orderBy: { regNo: "asc" } }); return table(id, "Vehicle-wise parking", `on ${fmtDate(today())}`, [{ label: "Registration", width: 1.5 }, { label: "Vehicle", width: 2 }, { label: "Kind", width: 1.4 }, { label: "Flat" }, { label: "Slot" }, { label: "Location", width: 1.8 }, { label: "Basis", width: 1.6 }], v.map((x) => { const a = x.allocations[0]; return [x.regNo, x.makeModel, VEHICLE_CATEGORY[x.category], x.flat.number, a?.slot.number ?? "None", a?.slot.location ?? null, a ? SLOT_OWNERSHIP[a.ownership] : null]; })); } },
  "vehicle-history": { title: "Historical vehicle records", group: "Vehicles and parking", run: (id) => vehicleTable(id, "Historical vehicle records", {}, true) },
  "vehicle-count": { title: "Flat-wise vehicle count", group: "Vehicles and parking", run: async (id) => { const f = await db.flat.findMany({ where: { buildingId: id }, include: { vehicles: { where: { status: "ACTIVE" } }, owners: { where: { endedOn: null } } }, orderBy: [{ floor: { number: "asc" } }, { position: "asc" }] }); const c = (x: (typeof f)[number], k: string) => x.vehicles.filter((v) => v.category === k).length, all = (k: string) => f.reduce((t, x) => t + c(x, k), 0); return table(id, "Flat-wise vehicle count", `on ${fmtDate(today())}`, [{ label: "Flat" }, { label: "Owner", width: 2.4 }, { label: "Four-wheelers", type: I }, { label: "Two-wheelers", type: I }, { label: "Total", type: I }], f.map((x) => [x.number, x.owners[0]?.name ?? "Not recorded", c(x, "FOUR_WHEELER"), c(x, "TWO_WHEELER"), x.vehicles.length]), { totals: ["Total", "", all("FOUR_WHEELER"), all("TWO_WHEELER"), all("FOUR_WHEELER") + all("TWO_WHEELER")] }); } },
  "parking-disputes": { title: "Parking disputes and exceptions", group: "Vehicles and parking", run: async (id) => {
    const [d, s, v] = await Promise.all([db.parkingDispute.findMany({ where: { buildingId: id }, include: { slot: true, flat: true }, orderBy: { createdAt: "desc" } }), slotsWith(id), db.vehicle.findMany({ where: { buildingId: id, status: "ACTIVE", allocations: { none: { endedOn: null } } }, include: { flat: true } })]);
    const rows = [...d.map((x) => [`Dispute, ${x.status === "OPEN" ? "open" : "resolved"}`, x.slot?.number ?? null, x.flat?.number ?? null, `${x.title}: ${x.details}${x.resolution ? ` Resolved: ${x.resolution}` : ""}`, iso(x.createdAt)]),
      ...s.flatMap((x) => x.allocations.filter((a) => a.temporary && a.expectedEnd && iso(a.expectedEnd) < today()).map((a) => ["Temporary allocation past its end date", x.number, a.flat.number, `Was due to end on ${fmtDate(a.expectedEnd)}`, iso(a.expectedEnd!)])),
      ...s.flatMap((x) => x.allocations.filter((a) => a.approvalRef).map((a) => ["Special allocation with approval", x.number, a.flat.number, a.approvalRef, iso(a.startedOn)])),
      ...v.map((x) => ["Vehicle without parking", null, x.flat.number, `${x.regNo}, ${x.makeModel}`, iso(x.registeredOn)])];
    return table(id, "Parking disputes and exceptions", `on ${fmtDate(today())}`, [{ label: "Kind", width: 2 }, { label: "Slot" }, { label: "Flat" }, { label: "Details", width: 4 }, { label: "Date", type: DT, width: 1.2 }], rows, { empty: "No disputes or exceptions." });
  } },
};
