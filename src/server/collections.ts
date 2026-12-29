import { payMessage } from "@/lib/lang-message";
import type { Lang } from "@/lib/lang";
import type { ChargeType } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { inr } from "@/lib/money";
import { METHOD, SOURCE } from "@/lib/labels";
import { fmtDate, fmtMonth, monthEnd, monthStart, today, type ISODate } from "@/lib/dates";
import { AppError, Dec, ZERO, assertOpen, audit, clean, day, db, locked, need, notFuture, parseAmount, parseDay, sum, type Ctx } from "./core";
import { cancelBill, cancelIn, chargeFlats, chargeGift } from "./billing";
import { post, reverseIn, type PaymentInput } from "./payments";

/** What a collection can be for. The name is always the society's own. */
export const COLLECTION_TYPES = ["DEPOSIT", "FESTIVAL", "REPAIR_FUND", "OTHER"] as const;
export const shortTitle = (t: string) => t.replace(/ maintenance bill$/, " maintenance").replace(/^Dues brought forward$/, "Old dues");

const LIVE = { allocations: { where: { releasedOn: null, payment: { status: "VERIFIED" as const } }, select: { amount: true, payment: { select: { id: true, paymentDate: true, method: true, kind: true } } } }, flat: { include: { owners: { where: { endedOn: null }, take: 1 }, floor: true } } } satisfies Prisma.MaintenanceBillInclude;
type LiveBill = Prisma.MaintenanceBillGetPayload<{ include: typeof LIVE }>;
const row = (b: LiveBill) => {
  const paid = sum(b.allocations.map((a) => a.amount)), last = b.allocations.map((a) => a.payment).sort((x, y) => +y.paymentDate - +x.paymentDate)[0];
  return { billId: b.id, flatId: b.flatId, number: b.flat.number, order: b.flat.floor.number * 1000 + b.flat.position, owner: b.flat.owners[0]?.name ?? null, mobile: b.flat.owners[0]?.mobile ?? null, total: b.total, paid, /** Real money, so without credit notes */ cash: sum(b.allocations.filter((a) => a.payment.kind !== "CREDIT_NOTE").map((a) => a.amount)), due: b.total.minus(paid), last: last ?? null };
};
export type CollectionRow = ReturnType<typeof row>;
function totals(rows: CollectionRow[]) {
  return { rows, asked: sum(rows.map((r) => r.total)), got: sum(rows.map((r) => r.paid)), flats: new Set(rows.map((r) => r.flatId)).size, paidFlats: new Set(rows.filter((r) => r.due.lte(0)).map((r) => r.flatId)).size };
}

/** Monthly maintenance of one month: who has paid and who has not. */
export async function maintenanceOf(buildingId: string, month: ISODate) {
  const bills = await db.maintenanceBill.findMany({ where: { buildingId, kind: "MONTHLY", period: day(monthStart(month)), cancelledOn: null }, include: LIVE });
  return totals(bills.map(row).sort((a, b) => a.order - b.order));
}
export async function collections(buildingId: string, closed = false) {
  const list = await db.collection.findMany({ where: { buildingId, closedOn: closed ? { not: null } : null }, include: { bills: { where: { cancelledOn: null }, include: LIVE } }, orderBy: { createdAt: "desc" } });
  const ids = list.map((c) => c.id), [other, spent] = await Promise.all([
    db.otherReceipt.groupBy({ by: ["collectionId"], where: { collectionId: { in: ids }, cancelledOn: null, returnedOn: null }, _sum: { amount: true } }),
    db.expense.findMany({ where: { collectionId: { in: ids } }, select: { collectionId: true, payments: { where: { reversedOn: null }, select: { amount: true } } } }),
  ]);
  return list.map((c) => {
    const t = totals(c.bills.map(row).sort((a, b) => a.order - b.order)), others = sum(other.filter((o) => o.collectionId === c.id).map((o) => o._sum.amount ?? ZERO)), out = sum(spent.filter((e) => e.collectionId === c.id).flatMap((e) => e.payments.map((p) => p.amount))), received = sum(t.rows.map((r) => r.cash)).plus(others);
    return { id: c.id, title: c.title, type: c.type, amount: c.amount, dueDate: c.dueDate, closedOn: c.closedOn, ...t, others, received, spent: out, left: received.minus(out) };
  });
}
export async function collection(buildingId: string, id: string) {
  const c = await db.collection.findFirst({ where: { id, buildingId }, include: { bills: { where: { cancelledOn: null }, include: LIVE } } });
  return c && { budget: c.budget, details: c.details, createdAt: c.createdAt, id: c.id, title: c.title, type: c.type, amount: c.amount, dueDate: c.dueDate, closedOn: c.closedOn, createdBy: c.createdBy, ...totals(c.bills.map(row).sort((a, b) => a.order - b.order)), returned: (await db.maintenanceBill.findMany({ where: { collectionId: id, cancelReason: "Deposit returned" }, include: { flat: true }, orderBy: { cancelledOn: "desc" } })).map((b) => ({ billId: b.id, flatId: b.flatId, number: b.flat.number, amount: b.total, on: b.cancelledOn! })) };
}
export type BookEntry = { key: string; date: Date; at: Date; from: "FLAT" | "BUILDER" | "DONATION" | "DEPOSIT" | "OTHER" | "SPENT" | "BACK"; title: string; note: string; amount: Dec; href: string; fileId: string | null; flat: string | null; vendor: string | null };
/** Every rupee of one collection: from flats, from others, spent and given back. Entries made by mistake and taken back are left out. */
export async function collectionBook(buildingId: string, id: string) {
  const [paid, others, expenses] = await Promise.all([
    db.paymentAllocation.findMany({ where: { bill: { collectionId: id, buildingId }, payment: { kind: { not: "CREDIT_NOTE" } }, OR: [{ releasedOn: null, payment: { status: "VERIFIED" } }, { bill: { cancelReason: "Deposit returned" }, payment: { reversalReason: { startsWith: RETURNED } } }] }, include: { payment: { include: { receipt: true } }, bill: { select: { cancelledOn: true, flat: { select: { number: true } } } } } }),
    db.otherReceipt.findMany({ where: { buildingId, collectionId: id, cancelledOn: null }, include: { flat: { select: { number: true } } } }),
    db.expense.findMany({ where: { buildingId, collectionId: id, status: { in: ["PENDING_APPROVAL", "APPROVED", "PAID"] } }, include: { category: true, vendor: true, payments: { where: { reversedOn: null } } }, orderBy: { expenseDate: "desc" } }),
  ]);
  // Money given back on the day it came is listed after it.
  const late = (d: Date) => new Date(+d + 2 * 864e5);
  const list: BookEntry[] = [], base = { fileId: null, flat: null, vendor: null };
  for (const a of paid) {
    const p = a.payment, n = a.bill.flat.number, e = { ...base, flat: n, href: `/payments/${p.id}`, amount: a.amount };
    list.push({ ...e, key: a.id, date: p.paymentDate, at: p.createdAt, from: "FLAT", title: `Flat ${n}, ${p.payerName}`, note: p.receipt ? `${METHOD[p.method]}, receipt ${p.receipt.number}` : "From money paid ahead", fileId: p.proofFileId });
    if (p.status === "REVERSED") list.push({ ...e, key: `${a.id}-back`, date: p.reversedOn!, at: late(p.reversedOn!), from: "BACK", title: `Given back to flat ${n}`, note: p.payerName });
  }
  for (const r of others) {
    const e = { ...base, flat: r.flat?.number ?? null, href: `/received/${r.id}`, amount: r.amount }, who = `${r.payer}${r.flat ? `, flat ${r.flat.number}` : ""}`;
    list.push({ ...e, key: r.id, date: r.receivedOn, at: r.createdAt, from: r.source, title: r.source === "BUILDER" ? who : `${SOURCE[r.source]}: ${who}`, note: `${METHOD[r.method]}, receipt ${r.number}`, fileId: r.proofFileId });
    if (r.returnedOn) list.push({ ...e, key: `${r.id}-back`, date: r.returnedOn, at: late(r.returnedOn), from: "BACK", title: `Given back to ${who}`, note: r.purpose });
  }
  for (const x of expenses) for (const p of x.payments) list.push({ ...base, key: p.id, date: p.paidOn, at: p.createdAt, from: "SPENT", title: x.description, note: METHOD[p.method], amount: p.amount, href: `/expenses/${x.id}`, fileId: x.billFileId, vendor: x.vendor?.name ?? null });
  list.sort((a, b) => +a.date - +b.date || +a.at - +b.at);
  const of = (...k: BookEntry["from"][]) => sum(list.filter((e) => k.includes(e.from)).map((e) => e.amount)), unpaid = expenses.filter((e) => e.status === "APPROVED").map((e) => ({ id: e.id, title: e.description, left: e.amount.minus(sum(e.payments.map((p) => p.amount))) }));
  const received = of("FLAT", "BUILDER", "DONATION", "DEPOSIT", "OTHER"), spent = of("SPENT"), back = of("BACK");
  return { list, received, spent, back, left: received.minus(spent).minus(back), parts: (["FLAT", "BUILDER", "DONATION", "DEPOSIT", "OTHER"] as const).map((k) => ({ from: k, total: of(k), count: list.filter((e) => e.from === k).length })).filter((p) => p.count), unpaid, waiting: expenses.filter((e) => e.status === "PENDING_APPROVAL").map((e) => ({ id: e.id, title: e.description, left: e.amount })) };
}
export type Book = Awaited<ReturnType<typeof collectionBook>>;

/** Every unpaid item of every flat, oldest first, by its plain name. */
export async function owedItems(buildingId: string, flatId?: string) {
  const r = await db.$queryRaw<{ id: string; flatId: string; collectionId: string | null; title: string; due: unknown }[]>`
    SELECT b.id, b."flatId", b."collectionId", b.title, b.total - COALESCE((SELECT SUM(a.amount) FROM "PaymentAllocation" a WHERE a."billId" = b.id AND a."releasedOn" IS NULL), 0) AS due
    FROM "MaintenanceBill" b WHERE b."buildingId" = ${buildingId} AND b."cancelledOn" IS NULL ${flatId ? Prisma.sql`AND b."flatId" = ${flatId}` : Prisma.empty} ORDER BY b."billDate", b."createdAt"`;
  const m = new Map<string, { billId: string; collectionId: string | null; title: string; due: string }[]>();
  for (const x of r) { const due = new Dec(String(x.due)); if (due.lte(0)) continue; const l = m.get(x.flatId) ?? []; l.push({ billId: x.id, collectionId: x.collectionId, title: shortTitle(x.title), due: due.toFixed(2) }); m.set(x.flatId, l); }
  return m;
}

export async function createCollection(ctx: Ctx, i: { title: string; type: string; amount: string | null; flatIds: string[] | "ALL"; dueDate: string | null; budget?: string | null; details?: string | null }) {
  need(ctx, "bills.generate");
  const title = clean(i.title), amount = i.amount === null ? null : parseAmount(i.amount, "The amount for each flat"), now = today(), due = i.dueDate ? parseDay(i.dueDate, "The last date") : now;
  if (!title) throw new AppError("Write a name, for example Diwali 2027.");
  if (!(COLLECTION_TYPES as readonly string[]).includes(i.type)) throw new AppError("Choose what it is for.");
  if (due < now) throw new AppError("The last date has already passed.");
  if (amount && i.flatIds !== "ALL" && !i.flatIds.length) throw new AppError("Choose at least one flat.");
  return locked(ctx, async (tx) => {
    await assertOpen(tx, ctx.buildingId, now);
    if (await tx.collection.findFirst({ where: { buildingId: ctx.buildingId, closedOn: null, title: { equals: title, mode: "insensitive" } } })) throw new AppError(`"${title}" is already there. Use another name.`);
    const c = await tx.collection.create({ data: { buildingId: ctx.buildingId, title, type: i.type as ChargeType, amount, dueDate: i.dueDate ? day(due) : null, budget: clean(i.budget) ? parseAmount(i.budget!, "The expected cost") : null, details: clean(i.details), createdBy: ctx.userName } });
    const n = amount ? await chargeFlats(tx, ctx, { flatIds: i.flatIds, type: c.type, title, amount, billDate: now, dueDate: due, collectionId: c.id }) : 0;
    await audit(tx, ctx, { action: "CREATE", entity: "Collection", entityId: c.id, summary: `Collection started: ${title}${amount ? `, ${inr(amount)} from ${n} flats` : ", any amount"}`, after: { title, type: c.type, amount, dueDate: i.dueDate } });
    return { id: c.id, flats: n };
  });
}

/** The particulars: expected cost, plan, vendor. The name stays, because it is printed on bills and receipts. */
export async function describeCollection(ctx: Ctx, id: string, i: { budget: string | null; details: string | null }) {
  need(ctx, "bills.generate");
  return locked(ctx, async (tx) => {
    const c = await tx.collection.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } }), data = { budget: clean(i.budget) ? parseAmount(i.budget!, "The expected cost") : null, details: clean(i.details) };
    await tx.collection.update({ where: { id }, data });
    await audit(tx, ctx, { action: "UPDATE", entity: "Collection", entityId: id, summary: `${c.title}: details changed`, before: { budget: c.budget, details: c.details }, after: data });
  });
}

/** Asks more flats to pay into a collection that is already running. */
export async function addToCollection(ctx: Ctx, id: string, flatIds: string[]) {
  need(ctx, "bills.generate");
  if (!flatIds.length) throw new AppError("Choose at least one flat.");
  return locked(ctx, async (tx) => {
    const c = await tx.collection.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId }, include: { bills: { where: { cancelledOn: null }, select: { flatId: true } } } }), now = today();
    if (!c.amount || c.closedOn) throw new AppError("Flats cannot be added to this collection.");
    const todo = flatIds.filter((f) => !c.bills.some((b) => b.flatId === f));
    if (!todo.length) throw new AppError("Those flats are already in it.");
    await assertOpen(tx, ctx.buildingId, now);
    const due = c.dueDate ? c.dueDate.toISOString().slice(0, 10) : now;
    return chargeFlats(tx, ctx, { flatIds: todo, type: c.type, title: c.title, amount: c.amount, billDate: now, dueDate: due < now ? now : due, collectionId: c.id });
  });
}

/** Money for an "any amount" collection: what the flat gives becomes its share, and is settled at once. */
export async function receiveGift(ctx: Ctx, collectionId: string, p: PaymentInput) {
  need(ctx, "payment.record");
  const amount = parseAmount(p.amount), date = notFuture(p.date, "Payment date");
  return locked(ctx, async (tx) => {
    if (p.idempotencyKey) { const d = await tx.payment.findUnique({ where: { idempotencyKey: p.idempotencyKey }, include: { receipt: true, flat: true } }); if (d) return { id: d.id, receipt: d.receipt!.number, flat: d.flat.number, amount: d.amount.toFixed(2), used: d.amount.toFixed(2), advance: "0.00" }; }
    const c = await tx.collection.findFirst({ where: { id: collectionId, buildingId: ctx.buildingId } });
    if (!c || c.amount) throw new AppError("That collection was not found. Refresh the page.");
    if (c.closedOn) throw new AppError(`${c.title} is finished.`);
    if (!(await tx.flat.count({ where: { id: p.flatId, buildingId: ctx.buildingId } }))) throw new AppError("Choose a flat.");
    await assertOpen(tx, ctx.buildingId, date);
    return post(tx, ctx, { ...p, billId: await chargeGift(tx, ctx, c, p.flatId, amount, date) });
  });
}

/** "This flat need not pay." Anything it already paid towards this becomes its advance. */
export const excuse = (ctx: Ctx, billId: string, reason: string) => cancelBill(ctx, billId, reason || "Need not pay");

/** Gives a deposit back: the money leaves the account it came into, dated today. */
/** How a returned deposit is marked, so that the accounts can name it. */
export const RETURNED = "Deposit returned: ";
export async function returnDeposit(ctx: Ctx, billId: string) {
  need(ctx, "payment.reverse"); need(ctx, "bills.cancel");
  return locked(ctx, async (tx) => {
    const b = await tx.maintenanceBill.findFirstOrThrow({ where: { id: billId, buildingId: ctx.buildingId, cancelledOn: null, items: { every: { type: "DEPOSIT" } } }, include: { flat: true, allocations: { where: { releasedOn: null }, include: { payment: { include: { allocations: { where: { releasedOn: null } } } } } } } });
    if (!b.allocations.length) throw new AppError("This flat has not paid the deposit.");
    if (b.allocations.some((a) => a.payment.allocations.length > 1 || !a.payment.amount.eq(a.amount))) throw new AppError(`Flat ${b.flat.number} paid this deposit together with other money, so it cannot be returned with one tap. Write the return in Money spent, under Something else.`);
    for (const a of b.allocations) {
      if (a.payment.accountId) {
        const acc = await tx.bankAccount.findUniqueOrThrow({ where: { id: a.payment.accountId } }), bal = (await tx.financialTransaction.aggregate({ where: { accountId: acc.id }, _sum: { amount: true } }))._sum.amount ?? ZERO;
        if (bal.lt(a.payment.amount)) throw new AppError(`${acc.name} has only ${inr(bal)}.`);
      }
      await reverseIn(tx, ctx, a.paymentId, `${RETURNED}${b.title}`);
    }
    await cancelIn(tx, ctx, b.id, "Deposit returned");
    return `${inr(b.total)} returned to flat ${b.flat.number}`;
  });
}

export async function finishCollection(ctx: Ctx, id: string, open: boolean) {
  need(ctx, "bills.generate");
  return locked(ctx, async (tx) => {
    const c = await tx.collection.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } });
    await tx.collection.update({ where: { id }, data: { closedOn: open ? null : day(today()) } });
    await audit(tx, ctx, { action: open ? "REOPEN" : "CLOSE", entity: "Collection", entityId: id, summary: `${c.title}: ${open ? "opened again" : "finished"}` });
  });
}

/** A ready WhatsApp message, in the language given (English by default). */
export const askMessage = (o: { owner: string | null; number: string; building: string; what: string; due: string; by?: Date | null; pay?: string | null; lang?: Lang }) => payMessage(o.lang ?? "en", o);
export const monthTitle = (m: ISODate) => `${fmtMonth(m)} maintenance`;

/** What the money of a month was for. The amounts add up to the "received" figure of the statement. */
export async function cameIn(buildingId: string, month: ISODate) {
  const from = day(month), to = day(monthEnd(month)), dates = { gte: from, lte: to }, all = { buildingId, kind: "RECEIPT" as const }, inMonth = { ...all, status: "VERIFIED" as const, paymentDate: dates };
  const [paidFor, taken, undone, other, donated] = await Promise.all([
    db.paymentAllocation.findMany({ where: { releasedOn: null, payment: inMonth }, select: { amount: true, bill: { select: { title: true, kind: true } } } }), db.payment.aggregate({ where: inMonth, _sum: { amount: true } }),
    db.payment.findMany({ where: { ...all, status: "REVERSED", OR: [{ paymentDate: dates }, { reversedOn: dates }] } }),
    db.financialTransaction.findMany({ where: { buildingId, date: dates, type: { in: ["OTHER_INCOME", "OTHER_INCOME_REVERSAL", "DEPOSIT_IN", "DEPOSIT_IN_REVERSAL", "DEPOSIT_OUT"] } }, include: { otherReceipt: { include: { collection: true } } } }),
    // A donation entered as a flat payment (note starts with "Donation") is money for donations, not money paid ahead.
    db.payment.findMany({ where: { ...inMonth, notes: { startsWith: "Donation", mode: "insensitive" } }, select: { amount: true, allocations: { where: { releasedOn: null }, select: { amount: true } } } }),
  ]);
  const came = new Map<string, Dec>(), add = (k: string, v: Dec) => came.set(k, (came.get(k) ?? ZERO).plus(v)), during = (d: Date | null) => !!d && d >= from && d <= to;
  for (const a of paidFor) add(a.bill.kind === "OPENING" ? "Old dues" : shortTitle(a.bill.title), a.amount);
  // The part not matched to anything is money paid ahead.
  const donatedAhead = sum(donated.map((p) => p.amount.minus(sum(p.allocations.map((a) => a.amount)))));
  const ahead = (taken._sum.amount ?? ZERO).minus(sum([...came.values()])).minus(donatedAhead);
  if (!ahead.isZero()) add("Paid ahead by flats", ahead);
  // Donations always go on their own line, even when they were given towards a collection.
  if (!donatedAhead.isZero()) add("Donations", donatedAhead);
  // Money that was later given back stays in the month it came, and goes out in the month it went.
  for (const p of undone) {
    const deposit = p.reversalReason?.startsWith(RETURNED) ? shortTitle(p.reversalReason.slice(RETURNED.length)) : null, inn = during(p.paymentDate), out = during(p.reversedOn);
    if (inn && out && !deposit) continue;
    if (inn) add(deposit ?? "Entries corrected later", p.amount);
    if (out) add(deposit ? `${deposit}, given back` : "Corrected entries", p.amount.negated());
  }
  for (const t of other) {
    const r = t.otherReceipt, k = !r ? "Other money" : r.source === "DONATION" ? "Donations" : r.collection?.title ?? { BUILDER: "Builder office", DEPOSIT: "Deposits", OTHER: r.purpose }[r.source];
    if (t.type === "DEPOSIT_OUT") add(`${k}, given back`, t.amount);
    else if (r?.cancelledOn) { if (!(during(r.receivedOn) && during(r.cancelledOn))) add(t.amount.gt(0) ? "Entries corrected later" : "Corrected entries", t.amount); }
    else add(k, t.amount);
  }
  return came;
}
