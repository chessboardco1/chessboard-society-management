import { Prisma } from "@/generated/prisma/client";
import { addDays, addMonths, fmtMonthShort, monthEnd, monthStart, type ISODate } from "@/lib/dates";
import { inr } from "@/lib/money";
import { Dec, ZERO, day, db } from "../core";
import { flatPositions } from "../positions";
import { CHARGE } from "@/lib/labels";

const n = (v: unknown) => (v == null ? ZERO : new Dec(String(v)));

/** What approved expenses were worth, and what had been paid for them, at the end of a day. */
export async function vendorDues(buildingId: string, asOf: ISODate) {
  const D = Prisma.sql`${asOf}::date`;
  const [r] = await db.$queryRaw<{ incurred: unknown; paid: unknown }[]>`
    SELECT (SELECT SUM(amount) FROM "Expense" WHERE "buildingId" = ${buildingId} AND status IN ('APPROVED','PAID','REVERSED') AND "expenseDate" <= ${D} AND ("reversedOn" IS NULL OR "reversedOn" > ${D})) AS incurred,
      (SELECT -SUM(amount) FROM "FinancialTransaction" WHERE "buildingId" = ${buildingId} AND type IN ('EXPENSE_PAYMENT','EXPENSE_PAYMENT_REVERSAL') AND date <= ${D}) AS paid`;
  return n(r.incurred).minus(n(r.paid));
}

/**
 * The society's figures for any span of days, always worked out from the underlying entries.
 * Money that moved (received, paid) and money that was earned or owed (billed, incurred) are kept apart.
 */
export async function statement(buildingId: string, from: ISODate, to: ISODate) {
  const A = Prisma.sql`${from}::date`, B = Prisma.sql`${to}::date`, id = buildingId;
  const [funds, moves, billed, credits, incurred, categories, vendors, start, end, duesStart, duesEnd, pending] = await Promise.all([
    db.$queryRaw<{ type: string; opening: unknown; closing: unknown }[]>`
      SELECT a.type::text, SUM(t.amount) FILTER (WHERE t.date < ${A}) AS opening, SUM(t.amount) FILTER (WHERE t.date <= ${B}) AS closing
      FROM "BankAccount" a LEFT JOIN "FinancialTransaction" t ON t."accountId" = a.id WHERE a."buildingId" = ${id} GROUP BY a.type`,
    db.$queryRaw<{ type: string; total: unknown }[]>`SELECT type::text, SUM(amount) AS total FROM "FinancialTransaction" WHERE "buildingId" = ${id} AND date BETWEEN ${A} AND ${B} GROUP BY type`,
    db.$queryRaw<{ type: string; total: unknown }[]>`
      SELECT i.type::text, SUM(CASE WHEN b."billDate" BETWEEN ${A} AND ${B} THEN i.amount ELSE 0 END - CASE WHEN b."cancelledOn" BETWEEN ${A} AND ${B} THEN i.amount ELSE 0 END) AS total
      FROM "BillItem" i JOIN "MaintenanceBill" b ON b.id = i."billId" WHERE b."buildingId" = ${id} AND b.kind <> 'OPENING' GROUP BY i.type`,
    db.$queryRaw<{ kind: string; total: unknown }[]>`
      SELECT kind::text, SUM(CASE WHEN "paymentDate" BETWEEN ${A} AND ${B} THEN amount ELSE 0 END - CASE WHEN "reversedOn" BETWEEN ${A} AND ${B} THEN amount ELSE 0 END) AS total
      FROM "Payment" WHERE "buildingId" = ${id} AND kind <> 'RECEIPT' GROUP BY kind`,
    db.$queryRaw<{ total: unknown }[]>`
      SELECT SUM(CASE WHEN "expenseDate" BETWEEN ${A} AND ${B} THEN amount ELSE 0 END - CASE WHEN "reversedOn" BETWEEN ${A} AND ${B} THEN amount ELSE 0 END) AS total
      FROM "Expense" WHERE "buildingId" = ${id} AND status IN ('APPROVED','PAID','REVERSED')`,
    db.$queryRaw<{ name: string; total: unknown }[]>`
      SELECT c.name, SUM(CASE WHEN e."expenseDate" BETWEEN ${A} AND ${B} THEN e.amount ELSE 0 END - CASE WHEN e."reversedOn" BETWEEN ${A} AND ${B} THEN e.amount ELSE 0 END) AS total
      FROM "Expense" e JOIN "ExpenseCategory" c ON c.id = e."categoryId" WHERE e."buildingId" = ${id} AND e.status IN ('APPROVED','PAID','REVERSED') GROUP BY c.name HAVING SUM(CASE WHEN e."expenseDate" BETWEEN ${A} AND ${B} THEN e.amount ELSE 0 END - CASE WHEN e."reversedOn" BETWEEN ${A} AND ${B} THEN e.amount ELSE 0 END) <> 0 ORDER BY 2 DESC`,
    db.$queryRaw<{ name: string; count: bigint; incurred: unknown; paid: unknown }[]>`
      SELECT COALESCE(v.name, 'No vendor named') AS name, COUNT(DISTINCT e.id) AS count,
        SUM(CASE WHEN e."expenseDate" BETWEEN ${A} AND ${B} THEN e.amount ELSE 0 END - CASE WHEN e."reversedOn" BETWEEN ${A} AND ${B} THEN e.amount ELSE 0 END) AS incurred,
        SUM(COALESCE((SELECT -SUM(t.amount) FROM "ExpensePayment" p JOIN "FinancialTransaction" t ON t."expensePaymentId" = p.id WHERE p."expenseId" = e.id AND t.date BETWEEN ${A} AND ${B}), 0)) AS paid
      FROM "Expense" e LEFT JOIN "Vendor" v ON v.id = e."vendorId" WHERE e."buildingId" = ${id} AND e.status IN ('APPROVED','PAID','REVERSED') AND (e."expenseDate" BETWEEN ${A} AND ${B} OR e."reversedOn" BETWEEN ${A} AND ${B} OR EXISTS (SELECT 1 FROM "ExpensePayment" p JOIN "FinancialTransaction" t ON t."expensePaymentId" = p.id WHERE p."expenseId" = e.id AND t.date BETWEEN ${A} AND ${B}))
      GROUP BY 1 ORDER BY 3 DESC`,
    flatPositions(id, addDays(from, -1)), flatPositions(id, to), vendorDues(id, addDays(from, -1)), vendorDues(id, to),
    db.expense.aggregate({ where: { buildingId: id, status: "PENDING_APPROVAL", expenseDate: { gte: day(from), lte: day(to) } }, _sum: { amount: true }, _count: true }),
  ]);
  const mv = (...t: string[]) => moves.filter((m) => t.includes(m.type)).reduce((s, m) => s.plus(n(m.total)), ZERO);
  const fund = (k: "opening" | "closing", ...t: string[]) => funds.filter((f) => t.includes(f.type)).reduce((s, f) => s.plus(n(f[k])), ZERO);
  const tot = (ps: typeof end, k: "outstanding" | "advance" | "overdue" | "monthBilled" | "monthSettled") => ps.reduce((s, p) => s.plus(p[k]), ZERO);

  const collected = mv("FLAT_COLLECTION", "FLAT_COLLECTION_REVERSAL"), otherIncome = mv("OTHER_INCOME", "OTHER_INCOME_REVERSAL"), held = mv("DEPOSIT_IN", "DEPOSIT_IN_REVERSAL", "DEPOSIT_OUT"), otherCollected = otherIncome.plus(held), paid = mv("EXPENSE_PAYMENT", "EXPENSE_PAYMENT_REVERSAL").negated();
  // A deposit is held for whoever gave it. It is owed back, so it is never income.
  const deposits = n(billed.find((b) => b.type === "DEPOSIT")?.total).plus(held);
  const billedTotal = billed.filter((b) => b.type !== "DEPOSIT").reduce((s, b) => s.plus(n(b.total)), ZERO), creditNotes = n(credits.find((c) => c.kind === "CREDIT_NOTE")?.total), expenses = n(incurred[0]?.total);
  const advanceStart = tot(start, "advance"), advanceEnd = tot(end, "advance"), openingAdvance = n(credits.find((c) => c.kind === "OPENING_ADVANCE")?.total);
  const earned = billedTotal.minus(creditNotes).plus(otherIncome);
  return {
    from, to,
    cash: {
      openingBank: fund("opening", "BANK", "UPI"), openingCash: fund("opening", "CASH"), introduced: mv("OPENING_BALANCE"),
      collected, otherCollected, received: collected.plus(otherCollected), paid,
      closingBank: fund("closing", "BANK", "UPI"), closingCash: fund("closing", "CASH"),
      opening: fund("opening", "BANK", "UPI", "CASH"), closing: fund("closing", "BANK", "UPI", "CASH"),
    },
    income: { billed: billedTotal, byType: billed.filter((b) => b.type !== "DEPOSIT").map((b) => ({ type: b.type, label: CHARGE[b.type], total: n(b.total) })).filter((b) => !b.total.isZero()).sort((x, y) => y.total.cmp(x.total)), creditNotes, other: otherIncome, earned, expenses, surplus: earned.minus(expenses) },
    dues: { outstandingStart: tot(start, "outstanding"), outstanding: tot(end, "outstanding"), overdue: tot(end, "overdue"), advanceStart, advance: advanceEnd, advanceChange: advanceEnd.minus(advanceStart).minus(openingAdvance), vendorStart: duesStart, vendor: duesEnd, deposits },
    expenses: { incurred: expenses, paid, categories: categories.map((c) => ({ name: c.name, total: n(c.total) })), vendors: vendors.map((v) => ({ name: v.name, count: Number(v.count), incurred: n(v.incurred), paid: n(v.paid) })), pendingApproval: pending._sum.amount ?? ZERO, pendingCount: pending._count },
    flats: end,
  };
}
export type Statement = Awaited<ReturnType<typeof statement>>;

export async function monthStatement(buildingId: string, period: ISODate) {
  const from = monthStart(period), s = await statement(buildingId, from, monthEnd(from));
  const billed = s.flats.reduce((t, p) => t.plus(p.monthBilled), ZERO), settled = s.flats.reduce((t, p) => t.plus(p.monthSettled), ZERO);
  return { ...s, period: from, month: { billed, settled, percent: billed.isZero() ? null : settled.div(billed).times(100).toDecimalPlaces(1).toNumber() } };
}
export type MonthStatement = Awaited<ReturnType<typeof monthStatement>>;

/** Month-by-month figures for the charts. Months before the first entry are left out. */
export async function trend(buildingId: string, upto: ISODate, months = 12) {
  const first = await db.$queryRaw<{ d: Date | null }[]>`SELECT LEAST((SELECT MIN(date) FROM "FinancialTransaction" WHERE "buildingId" = ${buildingId}), (SELECT MIN("billDate") FROM "MaintenanceBill" WHERE "buildingId" = ${buildingId}), (SELECT MIN("expenseDate") FROM "Expense" WHERE "buildingId" = ${buildingId})) AS d`;
  if (!first[0]?.d) return [];
  const last = monthStart(upto), begin = monthStart(first[0].d.toISOString().slice(0, 10)), out = [];
  const from = addMonths(last, 1 - months);
  for (let m = from < begin ? begin : from; m <= last; m = addMonths(m, 1)) {
    const s = await statement(buildingId, m, monthEnd(m));
    out.push({ month: m, label: fmtMonthShort(m), collected: s.cash.collected.toNumber(), received: s.cash.received.toNumber(), paid: s.cash.paid.toNumber(), billed: s.income.billed.toNumber(), incurred: s.expenses.incurred.toNumber(), outstanding: s.dues.outstanding.toNumber(), bank: s.cash.closingBank.toNumber(), funds: s.cash.closing.toNumber(), earned: s.income.earned.toNumber() });
  }
  return out;
}
export type Trend = Awaited<ReturnType<typeof trend>>;

/** Independent cross-checks of the books. Every difference must be zero. */
export async function integrity(buildingId: string, asOf: ISODate) {
  const id = buildingId, D = Prisma.sql`${asOf}::date`;
  const [pos, ledger, fund, life, opening, receipts, dupBills, other] = await Promise.all([
    flatPositions(id, asOf),
    db.$queryRaw<{ flatId: string; bal: unknown }[]>`SELECT "flatId", SUM(debit - credit) AS bal FROM "LedgerEntry" WHERE "buildingId" = ${id} AND date <= ${D} GROUP BY 1`,
    db.financialTransaction.aggregate({ where: { buildingId: id, date: { lte: day(asOf) } }, _sum: { amount: true } }),
    statement(id, "1900-01-01", asOf),
    db.$queryRaw<{ dues: unknown; adv: unknown; funds: unknown }[]>`SELECT
      (SELECT SUM(total) FROM "MaintenanceBill" WHERE "buildingId" = ${id} AND kind = 'OPENING' AND "billDate" <= ${D} AND ("cancelledOn" IS NULL OR "cancelledOn" > ${D})) AS dues,
      (SELECT SUM(amount) FROM "Payment" WHERE "buildingId" = ${id} AND kind = 'OPENING_ADVANCE' AND "paymentDate" <= ${D} AND ("reversedOn" IS NULL OR "reversedOn" > ${D})) AS adv,
      (SELECT SUM(amount) FROM "FinancialTransaction" WHERE "buildingId" = ${id} AND type = 'OPENING_BALANCE' AND date <= ${D}) AS funds`,
    db.$queryRaw<{ pay: unknown; txn: unknown; led: unknown; missing: bigint }[]>`SELECT
      (SELECT SUM(amount) FROM "Payment" WHERE "buildingId" = ${id} AND kind = 'RECEIPT' AND status = 'VERIFIED') AS pay,
      (SELECT SUM(amount) FROM "FinancialTransaction" WHERE "buildingId" = ${id} AND type IN ('FLAT_COLLECTION','FLAT_COLLECTION_REVERSAL')) AS txn,
      (SELECT SUM(credit - debit) FROM "LedgerEntry" WHERE "buildingId" = ${id} AND type IN ('PAYMENT','PAYMENT_REVERSAL')) AS led,
      (SELECT COUNT(*) FROM "Payment" p WHERE p."buildingId" = ${id} AND p.kind = 'RECEIPT' AND NOT EXISTS (SELECT 1 FROM "Receipt" r WHERE r."paymentId" = p.id)) AS missing`,
    db.$queryRaw<{ c: bigint }[]>`SELECT COUNT(*) AS c FROM (SELECT 1 FROM "MaintenanceBill" WHERE "buildingId" = ${id} AND kind = 'MONTHLY' AND "cancelledOn" IS NULL GROUP BY "flatId", period HAVING COUNT(*) > 1) x`,
    db.$queryRaw<{ slip: unknown; txn: unknown }[]>`SELECT (SELECT SUM(amount) FROM "OtherReceipt" WHERE "buildingId" = ${id} AND "cancelledOn" IS NULL AND "returnedOn" IS NULL) AS slip, (SELECT SUM(amount) FROM "FinancialTransaction" WHERE "buildingId" = ${id} AND "otherReceiptId" IS NOT NULL) AS txn`,
  ]);
  const lb = new Map(ledger.map((l) => [l.flatId, n(l.bal)]));
  const badFlats = pos.filter((p) => !p.outstanding.minus(p.advance).eq(lb.get(p.flatId) ?? ZERO));
  const funds = fund._sum.amount ?? ZERO, out = pos.reduce((s, p) => s.plus(p.outstanding), ZERO), adv = pos.reduce((s, p) => s.plus(p.advance), ZERO), vendor = life.dues.vendor;
  const started = n(opening[0].funds).plus(n(opening[0].dues)).minus(n(opening[0].adv));
  const assets = funds.plus(out), claims = adv.plus(vendor).plus(life.dues.deposits).plus(started).plus(life.income.surplus);
  const r = receipts[0];
  const checks = [
    { name: "Each flat's ledger equals its dues less its advance", ok: badFlats.length === 0, detail: badFlats.length ? `Differs for ${badFlats.map((f) => f.number).join(", ")}` : `${pos.length} flats checked` },
    { name: "Payments, flat ledgers and account entries show the same collections", ok: n(r.pay).eq(n(r.txn)) && n(r.pay).eq(n(r.led)), detail: [r.pay, r.led, r.txn].map((x) => inr(n(x))).join(", ") },
    { name: "Every verified payment has one receipt", ok: Number(r.missing) === 0, detail: `${r.missing} missing` },
    { name: "No flat has two bills for one month", ok: Number(dupBills[0].c) === 0, detail: `${dupBills[0].c} repeated` },
    { name: "Money from the builder, donors and deposits equals its receipts", ok: n(other[0].slip).eq(n(other[0].txn)), detail: [other[0].slip, other[0].txn].map((x) => inr(n(x))).join(", ") },
    { name: "Funds and dues equal advances, deposits, vendor dues and accumulated surplus", ok: assets.eq(claims), detail: `${inr(assets)} and ${inr(claims)}` },
  ];
  return { ok: checks.every((c) => c.ok), checks, position: { funds, outstanding: out, advance: adv, vendor, started, surplus: life.income.surplus, assets, claims } };
}
