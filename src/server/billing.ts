import { randomUUID } from "node:crypto";
import type { BillKind, ChargeType, Prisma } from "@/generated/prisma/client";
import { addDays, addMonths, fmtDate, fmtMonth, iso, maxDate, monthEnd, monthStart, today, type ISODate } from "@/lib/dates";
import { inr } from "@/lib/money";
import { CHARGE } from "@/lib/labels";
import { AppError, Dec, ZERO, assertOpen, audit, clean, day, db, locked, need, nextNumber, notFuture, notify, parseAmount, parseDay, sum, type Ctx, type Tx } from "./core";
import { flatPositions } from "./positions";

// ───────── Allocation: which payment settles which bill ─────────

/** Uses a flat's unspent payments against its unpaid bills, oldest first (chosen bills go first). */
export async function allocate(tx: Tx, flatId: string, on: ISODate, opts: { firstBillIds?: string[]; paymentId?: string; /** Let old advance pay for named collections too */ collections?: boolean } = {}) {
  const payments = await tx.payment.findMany({
    where: { flatId, status: "VERIFIED", ...(opts.paymentId ? { id: opts.paymentId } : {}) },
    orderBy: [{ paymentDate: "asc" }, { createdAt: "asc" }], include: { allocations: { where: { releasedOn: null } } },
  });
  const bills = await tx.maintenanceBill.findMany({
    // Money paid ahead for maintenance is not quietly used up by a festival or a deposit.
    where: { flatId, cancelledOn: null, ...(opts.paymentId || opts.collections ? {} : { collectionId: null }) }, orderBy: [{ billDate: "asc" }, { createdAt: "asc" }, { number: "asc" }], include: { allocations: { where: { releasedOn: null } } },
  });
  const first = new Set(opts.firstBillIds);
  const open = bills.map((b) => ({ b, due: b.total.minus(sum(b.allocations.map((a) => a.amount))) })).filter((x) => x.due.gt(0));
  open.sort((x, y) => Number(first.has(y.b.id)) - Number(first.has(x.b.id)));
  const rows: Prisma.PaymentAllocationCreateManyInput[] = [];
  for (const p of payments) {
    let left = p.amount.minus(sum(p.allocations.map((a) => a.amount)));
    for (const o of open) {
      if (left.lte(0)) break;
      if (o.due.lte(0)) continue;
      const amount = Dec.min(left, o.due);
      rows.push({ paymentId: p.id, billId: o.b.id, amount, effectiveOn: day(maxDate(on, iso(p.paymentDate), iso(o.b.billDate))) });
      left = left.minus(amount); o.due = o.due.minus(amount);
    }
  }
  if (rows.length) await tx.paymentAllocation.createMany({ data: rows });
  return rows;
}

// ───────── Rates ─────────

export type RuleInput = { type: ChargeType; name: string; amount: string; fromMonth: string; toMonth?: string | null; flatId?: string | null };

export async function saveRule(ctx: Ctx, input: RuleInput) {
  need(ctx, "rates.manage");
  const from = monthStart(parseDay(input.fromMonth, "Start month")), to = input.toMonth ? monthStart(parseDay(input.toMonth, "End month")) : null;
  if (to && to < from) throw new AppError("The last month is before the first month.");
  if (["LATE_FEE", "OPENING_DUES"].includes(input.type)) throw new AppError("This charge type is not a monthly rate.");
  const amount = new Dec(input.amount).isZero() ? ZERO : parseAmount(input.amount);
  return locked(ctx, async (tx) => {
    if (input.flatId) await tx.flat.findFirstOrThrow({ where: { id: input.flatId, buildingId: ctx.buildingId } });
    if (input.type === "MAINTENANCE") {
      // A new maintenance rate replaces the previous one from its start month.
      const clash = await tx.maintenanceRule.findFirst({ where: { buildingId: ctx.buildingId, type: "MAINTENANCE", flatId: input.flatId ?? null, effectiveFrom: day(from) } });
      if (clash) {
        await tx.maintenanceRule.update({ where: { id: clash.id }, data: { amount, effectiveTo: to ? day(to) : null, name: input.name } });
        await audit(tx, ctx, { action: "UPDATE", entity: "MaintenanceRule", entityId: clash.id, summary: `Maintenance rate from ${fmtMonth(from)} changed to ${inr(amount)}`, before: { amount: clash.amount, effectiveTo: clash.effectiveTo }, after: { amount, effectiveTo: to } });
        return clash.id;
      }
    }
    const r = await tx.maintenanceRule.create({ data: { buildingId: ctx.buildingId, flatId: input.flatId || null, type: input.type, name: clean(input.name) ?? CHARGE[input.type], amount, effectiveFrom: day(from), effectiveTo: to ? day(to) : null, createdBy: ctx.userName } });
    await audit(tx, ctx, { action: "CREATE", entity: "MaintenanceRule", entityId: r.id, summary: `${r.name}: ${inr(amount)} a month from ${fmtMonth(from)}${to ? ` to ${fmtMonth(to)}` : ""}${input.flatId ? " (one flat)" : ""}`, after: r });
    return r.id;
  });
}

export async function endRule(ctx: Ctx, id: string, lastMonth: string) {
  need(ctx, "rates.manage");
  const to = monthStart(parseDay(lastMonth, "Last month"));
  return locked(ctx, async (tx) => {
    const r = await tx.maintenanceRule.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } });
    if (to < addMonths(iso(r.effectiveFrom), -1)) throw new AppError("The last month is before this charge starts.");
    await tx.maintenanceRule.update({ where: { id }, data: { effectiveTo: day(to) } });
    await audit(tx, ctx, { action: "UPDATE", entity: "MaintenanceRule", entityId: id, summary: `${r.name} ends after ${fmtMonth(to)}`, before: { effectiveTo: r.effectiveTo }, after: { effectiveTo: to } });
  });
}

/** The maintenance rate for each flat in a month: its own rate if it has one, otherwise the building's. */
export async function ratesFor(buildingId: string, period: ISODate, tx: Tx = db) {
  const rules = await tx.maintenanceRule.findMany({
    where: { buildingId, effectiveFrom: { lte: day(period) }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: day(period) } }] },
    orderBy: { effectiveFrom: "desc" },
  });
  const base = rules.find((r) => r.type === "MAINTENANCE" && !r.flatId);
  const own = new Map<string, (typeof rules)[number]>();
  for (const r of rules) if (r.type === "MAINTENANCE" && r.flatId && !own.has(r.flatId)) own.set(r.flatId, r);
  const extras = rules.filter((r) => r.type !== "MAINTENANCE").reverse();
  return { base, maintenance: (flatId: string) => own.get(flatId) ?? base, extras: (flatId: string) => extras.filter((r) => !r.flatId || r.flatId === flatId) };
}

// ───────── Monthly bills ─────────

type Draft = { flatId: string; number: string; ownerName: string; items: { type: ChargeType; label: string; amount: Dec }[]; total: Dec; problem?: string };

export async function draftBills(buildingId: string, periodIn: string, tx: Tx = db) {
  const period = monthStart(parseDay(periodIn, "Billing month"));
  const rates = await ratesFor(buildingId, period, tx);
  const flats = await tx.flat.findMany({
    where: { buildingId }, orderBy: [{ floor: { number: "asc" } }, { position: "asc" }],
    include: {
      owners: { where: { endedOn: null } },
      bills: { where: { period: day(period), kind: "MONTHLY", cancelledOn: null }, select: { id: true } },
      allocations: { where: { monthlyRent: { gt: 0 }, startedOn: { lte: day(period) }, OR: [{ endedOn: null }, { endedOn: { gt: day(period) } }] }, include: { slot: { select: { number: true } } } },
    },
  });
  const drafts: Draft[] = [];
  let already = 0, suspended = 0;
  for (const f of flats) {
    if (f.bills.length) { already++; continue; }
    if (f.accountStatus === "SUSPENDED") { suspended++; continue; }
    const m = rates.maintenance(f.id);
    const items: Draft["items"] = [];
    if (m?.amount.gt(0)) items.push({ type: "MAINTENANCE", label: `${fmtMonth(period)} maintenance`, amount: m.amount });
    for (const r of rates.extras(f.id)) if (r.amount.gt(0)) items.push({ type: r.type, label: r.name, amount: r.amount });
    for (const a of f.allocations) items.push({ type: "PARKING", label: `Parking rent, slot ${a.slot.number}`, amount: a.monthlyRent });
    drafts.push({ flatId: f.id, number: f.number, ownerName: f.owners[0]?.name ?? "Owner not recorded", items, total: sum(items.map((i) => i.amount)), problem: m ? undefined : "No maintenance rate for this month" });
  }
  return { period, drafts, already, suspended, total: sum(drafts.map((d) => d.total)) };
}

async function insertBill(tx: Tx, ctx: Ctx, b: { flatId: string; flatNumber: string; ownerName: string; kind: BillKind; period: ISODate; title: string; billDate: ISODate; dueDate: ISODate; items: Draft["items"]; numberKey: string; parentBillId?: string; collectionId?: string }, before: { outstanding: Dec; advance: Dec }) {
  const id = randomUUID();
  await tx.maintenanceBill.create({
    data: {
      id, buildingId: ctx.buildingId, flatId: b.flatId, number: b.numberKey, kind: b.kind, period: day(b.period), title: b.title, billDate: day(b.billDate), dueDate: day(b.dueDate),
      ownerName: b.ownerName, total: sum(b.items.map((i) => i.amount)), prevBalance: before.outstanding, advanceBefore: before.advance, parentBillId: b.parentBillId ?? null, collectionId: b.collectionId ?? null, createdBy: ctx.userName,
      items: { create: b.items },
      ledger: { create: b.items.map((i) => ({ buildingId: ctx.buildingId, flatId: b.flatId, date: day(b.billDate), type: "CHARGE" as const, description: i.label, debit: i.amount, createdBy: ctx.userName })) },
    },
  });
  return id;
}

export async function generateBills(ctx: Ctx, periodIn: string, opts: { dueDate?: string | null } = {}) {
  need(ctx, "bills.generate");
  const period = monthStart(parseDay(periodIn, "Billing month"));
  if (period > monthStart(today())) throw new AppError(`${fmtMonth(period)} has not started yet. Its bills can be generated from ${fmtDate(period)}.`);
  return locked(ctx, async (tx) => {
    await assertOpen(tx, ctx.buildingId, period);
    const b = await tx.building.findUniqueOrThrow({ where: { id: ctx.buildingId } });
    const lastDay = Number(monthEnd(period).slice(8));
    const dueDate = opts.dueDate ? parseDay(opts.dueDate, "Due date") : `${period.slice(0, 8)}${String(Math.min(b.dueDay, lastDay)).padStart(2, "0")}`;
    if (dueDate < period) throw new AppError("The due date is before the billing month.");
    const { drafts, already, suspended } = await draftBills(ctx.buildingId, period, tx);
    const missing = drafts.filter((d) => d.problem);
    if (missing.length) throw new AppError(`No maintenance rate is set for ${fmtMonth(period)}${drafts.length > missing.length ? ` for flat ${missing.slice(0, 5).map((d) => d.number).join(", ")}` : ""}. Set the rate first.`);
    const todo = drafts.filter((d) => d.total.gt(0));
    if (!todo.length) throw new AppError(already ? `Bills for ${fmtMonth(period)} already exist for every flat. Nothing was generated.` : "There is nothing to bill.");
    const pos = new Map((await flatPositions(ctx.buildingId, maxDate(today(), period), { tx })).map((p) => [p.flatId, p]));
    const n = await nextNumber(tx, ctx.buildingId, `bill-run-${period}`);
    for (const d of todo) {
      const p = pos.get(d.flatId)!;
      await insertBill(tx, ctx, {
        flatId: d.flatId, flatNumber: d.number, ownerName: d.ownerName, kind: "MONTHLY", period, title: `${fmtMonth(period)} maintenance bill`, billDate: period, dueDate, items: d.items,
        numberKey: `${b.code}/${period.slice(0, 4)}${period.slice(5, 7)}/${d.number}${n > 1 ? `-${n}` : ""}`,
      }, p);
      if (b.autoAdjustAdvance && p.advance.gt(0)) await allocate(tx, d.flatId, period);
    }
    const total = sum(todo.map((d) => d.total));
    await audit(tx, ctx, { action: "GENERATE", entity: "MaintenanceBill", entityId: period, summary: `Generated ${todo.length} bills for ${fmtMonth(period)}, total ${inr(total)}`, after: { bills: todo.length, total, dueDate } });
    const users = await tx.owner.findMany({ where: { flatId: { in: todo.map((d) => d.flatId) }, endedOn: null, userId: { not: null } }, select: { userId: true } });
    await notify(tx, ctx.buildingId, users.map((u) => u.userId!), { type: "BILL", title: `${fmtMonth(period)} bill is ready`, body: `Due on ${fmtDate(dueDate)}.`, link: "/my" });
    return { created: todo.length, already, suspended, total: total.toFixed(2), period };
  });
}

/** One-time charges: raised as a separate bill, straight away. */
export async function raiseCharge(ctx: Ctx, input: { flatIds: string[] | "ALL"; type: ChargeType; title: string; amount: string; billDate: string; dueDate: string }) {
  need(ctx, "bills.generate");
  const amount = parseAmount(input.amount), title = clean(input.title), billDate = notFuture(input.billDate, "Charge date"), dueDate = parseDay(input.dueDate, "Due date");
  if (!title) throw new AppError("Give the charge a title.");
  if (dueDate < billDate) throw new AppError("The due date is before the charge date.");
  if (["LATE_FEE", "OPENING_DUES"].includes(input.type)) throw new AppError("Use the late fee or opening balance screen for this.");
  return locked(ctx, async (tx) => {
    await assertOpen(tx, ctx.buildingId, billDate);
    const count = await chargeFlats(tx, ctx, { ...input, title, amount, billDate, dueDate });
    return { created: count, total: amount.times(count).toFixed(2) };
  });
}

export async function chargeFlats(tx: Tx, ctx: Ctx, c: { flatIds: string[] | "ALL"; type: ChargeType; title: string; amount: Dec; billDate: ISODate; dueDate: ISODate; collectionId?: string; quiet?: boolean }) {
  const b = await tx.building.findUniqueOrThrow({ where: { id: ctx.buildingId } });
  const flats = await tx.flat.findMany({ where: { buildingId: ctx.buildingId, ...(c.flatIds === "ALL" ? { accountStatus: "ACTIVE" } : { id: { in: c.flatIds } }) }, include: { owners: { where: { endedOn: null } } }, orderBy: { number: "asc" } });
  if (!flats.length) throw new AppError("Choose at least one flat.");
  const pos = new Map((await flatPositions(ctx.buildingId, today(), { tx })).map((p) => [p.flatId, p]));
  for (const f of flats) {
    const n = await nextNumber(tx, ctx.buildingId, "extra-bill");
    const p = pos.get(f.id)!;
    await insertBill(tx, ctx, { flatId: f.id, flatNumber: f.number, ownerName: f.owners[0]?.name ?? "Owner not recorded", kind: "SUPPLEMENTARY", period: monthStart(c.billDate), title: c.title, billDate: c.billDate, dueDate: c.dueDate, items: [{ type: c.type, label: c.title, amount: c.amount }], numberKey: `${b.code}/X${String(n).padStart(4, "0")}/${f.number}`, collectionId: c.collectionId }, p);
    if (!c.collectionId && b.autoAdjustAdvance && p.advance.gt(0)) await allocate(tx, f.id, c.billDate);
  }
  await audit(tx, ctx, { action: "CHARGE", entity: "MaintenanceBill", entityId: c.title, summary: `${c.title}: ${inr(c.amount)} charged to ${flats.length} flat${flats.length > 1 ? "s" : ""}`, after: { type: c.type, amount: c.amount, flats: flats.map((f) => f.number), dueDate: c.dueDate } });
  if (c.quiet) return flats.length;
  const users = await tx.owner.findMany({ where: { flatId: { in: flats.map((f) => f.id) }, endedOn: null, userId: { not: null } }, select: { userId: true } });
  await notify(tx, ctx.buildingId, users.map((u) => u.userId!), { type: "BILL", title: `New charge: ${c.title}`, body: `${inr(c.amount)}, due on ${fmtDate(c.dueDate)}.`, link: "/my" });
  return flats.length;
}

export async function lateFeeCandidates(buildingId: string, tx: Tx = db) {
  const b = await tx.building.findUniqueOrThrow({ where: { id: buildingId } });
  if (b.lateFeeMode === "NONE" || b.lateFeeValue.lte(0)) return [];
  const cutoff = addDays(today(), -b.lateFeeGraceDays);
  const bills = await tx.maintenanceBill.findMany({
    where: { buildingId, kind: { in: ["MONTHLY", "SUPPLEMENTARY"] }, collectionId: null, cancelledOn: null, dueDate: { lt: day(cutoff) }, children: { none: { kind: "LATE_FEE", cancelledOn: null } } },
    include: { allocations: { where: { releasedOn: null } }, flat: { include: { owners: { where: { endedOn: null } } } } }, orderBy: { billDate: "asc" },
  });
  return bills.map((x) => {
    const due = x.total.minus(sum(x.allocations.map((a) => a.amount)));
    return { bill: x, due, fee: (b.lateFeeMode === "PERCENT" ? due.times(b.lateFeeValue).div(100) : b.lateFeeValue).toDecimalPlaces(2) };
  }).filter((x) => x.due.gt(0) && x.fee.gt(0));
}

export async function applyLateFees(ctx: Ctx) {
  need(ctx, "bills.generate");
  return locked(ctx, async (tx) => {
    const on = today();
    await assertOpen(tx, ctx.buildingId, on);
    const list = await lateFeeCandidates(ctx.buildingId, tx);
    if (!list.length) throw new AppError("No overdue bill needs a late fee.");
    const b = await tx.building.findUniqueOrThrow({ where: { id: ctx.buildingId } });
    const pos = new Map((await flatPositions(ctx.buildingId, on, { tx })).map((p) => [p.flatId, p]));
    for (const { bill, fee } of list) {
      const n = await nextNumber(tx, ctx.buildingId, "extra-bill");
      await insertBill(tx, ctx, { flatId: bill.flatId, flatNumber: bill.flat.number, ownerName: bill.flat.owners[0]?.name ?? bill.ownerName, kind: "LATE_FEE", period: monthStart(on), title: `Late fee on ${bill.title}`, billDate: on, dueDate: on, parentBillId: bill.id, items: [{ type: "LATE_FEE", label: `Late fee on ${bill.title}`, amount: fee }], numberKey: `${b.code}/X${String(n).padStart(4, "0")}/${bill.flat.number}` }, pos.get(bill.flatId)!);
    }
    const total = sum(list.map((l) => l.fee));
    await audit(tx, ctx, { action: "CHARGE", entity: "MaintenanceBill", entityId: "late-fees", summary: `Late fees of ${inr(total)} added to ${list.length} overdue bills`, after: { bills: list.map((l) => l.bill.number) } });
    return { created: list.length, total: total.toFixed(2) };
  });
}

export async function cancelBill(ctx: Ctx, billId: string, reasonIn: string) {
  need(ctx, "bills.cancel");
  return locked(ctx, (tx) => cancelIn(tx, ctx, billId, reasonIn));
}
export async function cancelIn(tx: Tx, ctx: Ctx, billId: string, reasonIn: string) {
  const reason = clean(reasonIn);
  if (!reason) throw new AppError("Give a reason.");
  const on = today();
  await assertOpen(tx, ctx.buildingId, on);
  const b = await tx.maintenanceBill.findFirstOrThrow({ where: { id: billId, buildingId: ctx.buildingId }, include: { children: { where: { cancelledOn: null } }, flat: true } });
  if (b.cancelledOn) throw new AppError("This bill is already cancelled.");
  if (b.children.length) throw new AppError("Cancel the late fee on this bill first.");
  await tx.paymentAllocation.updateMany({ where: { billId, releasedOn: null }, data: { releasedOn: day(on) } });
  await tx.maintenanceBill.update({ where: { id: billId }, data: { cancelledOn: day(on), cancelReason: reason } });
  await tx.ledgerEntry.create({ data: { buildingId: ctx.buildingId, flatId: b.flatId, date: day(on), type: "CHARGE_REVERSAL", description: `Cancelled: ${b.title}`, credit: b.total, billId, createdBy: ctx.userName } });
  await allocate(tx, b.flatId, on);
  await audit(tx, ctx, { action: "CANCEL", entity: "MaintenanceBill", entityId: billId, summary: `Bill ${b.number} (${inr(b.total)}) cancelled for flat ${b.flat.number}`, before: { status: "LIVE", total: b.total }, after: { status: "CANCELLED" }, reason });
}

/** In an "any amount" collection, what a flat gives becomes its share on that day. Returns the new bill. */
export async function chargeGift(tx: Tx, ctx: Ctx, c: { id: string; type: ChargeType; title: string }, flatId: string, amount: Dec, date: ISODate) {
  const had = (await tx.maintenanceBill.findMany({ where: { collectionId: c.id, flatId }, select: { id: true } })).map((x) => x.id);
  await chargeFlats(tx, ctx, { flatIds: [flatId], type: c.type, title: c.title, amount, billDate: date, dueDate: date, collectionId: c.id, quiet: true });
  return (await tx.maintenanceBill.findFirstOrThrow({ where: { collectionId: c.id, flatId, id: { notIn: had } } })).id;
}

/** Dues or advance a flat already had on the day the society started using this system. */
export async function setOpeningBalance(ctx: Ctx, input: { flatId: string; kind: "DUES" | "ADVANCE"; amount: string; date: string }, txIn?: Tx) {
  need(ctx, "accounts.manage");
  const amount = parseAmount(input.amount), date = notFuture(input.date);
  const run = async (tx: Tx) => {
    await assertOpen(tx, ctx.buildingId, date);
    const f = await tx.flat.findFirstOrThrow({ where: { id: input.flatId, buildingId: ctx.buildingId }, include: { owners: { where: { endedOn: null } }, building: true } });
    const done = await tx.maintenanceBill.findFirst({ where: { flatId: f.id, kind: "OPENING", cancelledOn: null } }) ?? await tx.payment.findFirst({ where: { flatId: f.id, kind: "OPENING_ADVANCE", status: "VERIFIED" } });
    if (done) throw new AppError(`Flat ${f.number} already has an opening balance. Cancel or reverse it first.`);
    const ownerName = f.owners[0]?.name ?? "Owner not recorded";
    if (input.kind === "DUES") {
      const pos = (await flatPositions(ctx.buildingId, today(), { flatId: f.id, tx }))[0];
      const n = await nextNumber(tx, ctx.buildingId, "extra-bill");
      await insertBill(tx, ctx, { flatId: f.id, flatNumber: f.number, ownerName, kind: "OPENING", period: monthStart(date), title: "Dues brought forward", billDate: date, dueDate: date, items: [{ type: "OPENING_DUES", label: "Dues brought forward", amount }], numberKey: `${f.building.code}/X${String(n).padStart(4, "0")}/${f.number}` }, pos);
    } else {
      await tx.payment.create({
        data: {
          buildingId: ctx.buildingId, flatId: f.id, kind: "OPENING_ADVANCE", amount, paymentDate: day(date), method: "OTHER", payerName: ownerName, notes: "Advance brought forward", createdBy: ctx.userName,
          ledger: { create: { buildingId: ctx.buildingId, flatId: f.id, date: day(date), type: "OPENING_ADVANCE", description: "Advance brought forward", credit: amount, createdBy: ctx.userName } },
        },
      });
    }
    await allocate(tx, f.id, date);
    await audit(tx, ctx, { action: "CREATE", entity: "OpeningBalance", entityId: f.id, summary: `Flat ${f.number}: opening ${input.kind === "DUES" ? "dues" : "advance"} ${inr(amount)}`, after: { ...input } });
  };
  return txIn ? run(txIn) : locked(ctx, run);
}

/** Uses held advance against unpaid bills now (for buildings that switch automatic adjustment off). */
export async function applyAdvance(ctx: Ctx, flatId: string) {
  need(ctx, "payment.record");
  return locked(ctx, async (tx) => {
    const f = await tx.flat.findFirstOrThrow({ where: { id: flatId, buildingId: ctx.buildingId } });
    await assertOpen(tx, ctx.buildingId, today());
    const rows = await allocate(tx, flatId, today(), { collections: true });
    if (!rows.length) throw new AppError("There is no advance to use, or nothing is due.");
    const total = sum(rows.map((r) => new Dec(r.amount as Dec)));
    await audit(tx, ctx, { action: "ADJUST", entity: "Flat", entityId: flatId, summary: `Advance of ${inr(total)} used against dues of flat ${f.number}` });
    return { total: total.toFixed(2) };
  });
}
