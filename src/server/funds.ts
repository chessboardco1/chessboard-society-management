import { randomUUID } from "node:crypto";
import type { AccountType } from "@/generated/prisma/client";
import { addDays, fmtDate, iso, today, type ISODate } from "@/lib/dates";
import { inr } from "@/lib/money";
import { AppError, Dec, ZERO, assertOpen, audit, clean, day, db, locked, need, normRef, notFuture, parseAmount, type Ctx, type Tx } from "./core";
import { checkFunds } from "./expenses";

export async function accountBalances(buildingId: string, asOf?: ISODate, tx: Tx = db) {
  const [accounts, sums] = await Promise.all([
    tx.bankAccount.findMany({ where: { buildingId }, orderBy: [{ type: "asc" }, { createdAt: "asc" }] }),
    tx.financialTransaction.groupBy({ by: ["accountId"], where: { buildingId, ...(asOf ? { date: { lte: day(asOf) } } : {}) }, _sum: { amount: true } }),
  ]);
  const m = new Map(sums.map((s) => [s.accountId, s._sum.amount ?? ZERO]));
  return accounts.map((a) => ({ ...a, balance: m.get(a.id) ?? ZERO }));
}

export async function createAccount(ctx: Ctx, input: { name: string; type: AccountType; bankName?: string | null; last4?: string | null; openingBalance?: string | null; openingDate?: string | null; isDefault?: boolean }) {
  need(ctx, "accounts.manage");
  const name = clean(input.name), last4 = clean(input.last4);
  if (!name) throw new AppError("Give the account a name.");
  if (last4 && !/^\d{4}$/.test(last4)) throw new AppError("Enter only the last four digits of the account number.");
  return locked(ctx, async (tx) => {
    if (await tx.bankAccount.findFirst({ where: { buildingId: ctx.buildingId, name: { equals: name, mode: "insensitive" } } })) throw new AppError("An account with that name already exists.");
    if (input.isDefault) await tx.bankAccount.updateMany({ where: { buildingId: ctx.buildingId, isDefault: true }, data: { isDefault: false } });
    const a = await tx.bankAccount.create({ data: { buildingId: ctx.buildingId, name, type: input.type, bankName: clean(input.bankName), last4, isDefault: !!input.isDefault } });
    await audit(tx, ctx, { action: "CREATE", entity: "BankAccount", entityId: a.id, summary: `Account added: ${name}` });
    if (clean(input.openingBalance) && !new Dec(input.openingBalance!.replace(/[₹,\s]/g, "")).isZero()) await openingIn(tx, ctx, a, input.openingBalance!, input.openingDate || today());
    return a.id;
  });
}

async function openingIn(tx: Tx, ctx: Ctx, a: { id: string; name: string }, amountIn: string, dateIn: string) {
  const amount = parseAmount(amountIn, "Opening balance"), date = notFuture(dateIn, "Opening date");
  await assertOpen(tx, ctx.buildingId, date);
  const live = await tx.financialTransaction.findFirst({ where: { accountId: a.id, type: "OPENING_BALANCE", reversesId: null, reversedBy: null } });
  if (live) throw new AppError("This account already has an opening balance. Reverse it first to correct it.");
  await tx.financialTransaction.create({ data: { buildingId: ctx.buildingId, accountId: a.id, date: day(date), type: "OPENING_BALANCE", amount, description: "Opening balance", createdBy: ctx.userName } });
  await audit(tx, ctx, { action: "CREATE", entity: "OpeningBalance", entityId: a.id, summary: `${a.name}: opening balance ${inr(amount)} on ${fmtDate(date)}` });
}
export async function setAccountOpening(ctx: Ctx, accountId: string, amount: string, date: string) {
  need(ctx, "accounts.manage");
  return locked(ctx, async (tx) => openingIn(tx, ctx, await tx.bankAccount.findFirstOrThrow({ where: { id: accountId, buildingId: ctx.buildingId } }), amount, date));
}

export async function updateAccount(ctx: Ctx, id: string, input: { name: string; bankName?: string | null; last4?: string | null; isDefault?: boolean; active?: boolean }) {
  need(ctx, "accounts.manage");
  const name = clean(input.name), last4 = clean(input.last4);
  if (!name) throw new AppError("Give the account a name.");
  if (last4 && !/^\d{4}$/.test(last4)) throw new AppError("Enter only the last four digits of the account number.");
  return locked(ctx, async (tx) => {
    const a = await tx.bankAccount.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } });
    if (input.active === false) {
      const bal = (await tx.financialTransaction.aggregate({ where: { accountId: id }, _sum: { amount: true } }))._sum.amount ?? ZERO;
      if (!bal.isZero()) throw new AppError(`${a.name} still holds ${inr(bal)}. Transfer it out before closing the account.`);
    }
    if (input.isDefault) await tx.bankAccount.updateMany({ where: { buildingId: ctx.buildingId, isDefault: true }, data: { isDefault: false } });
    await tx.bankAccount.update({ where: { id }, data: { name, bankName: clean(input.bankName), last4, isDefault: !!input.isDefault && input.active !== false, active: input.active !== false } });
    await audit(tx, ctx, { action: "UPDATE", entity: "BankAccount", entityId: id, summary: `Account updated: ${name}`, before: { name: a.name, active: a.active, isDefault: a.isDefault }, after: { name, active: input.active !== false, isDefault: !!input.isDefault } });
  });
}

/** Between accounts: a cash deposit is cash → bank, a withdrawal is bank → cash. */
export async function transfer(ctx: Ctx, input: { fromId: string; toId: string; amount: string; date: string; reference?: string | null; notes?: string | null; confirmed?: boolean }) {
  need(ctx, "funds.transfer");
  const amount = parseAmount(input.amount), date = notFuture(input.date);
  if (input.fromId === input.toId) throw new AppError("Choose two different accounts.");
  return locked(ctx, async (tx) => {
    await assertOpen(tx, ctx.buildingId, date);
    const get = (id: string) => tx.bankAccount.findFirst({ where: { id, buildingId: ctx.buildingId, active: true } });
    const from = await get(input.fromId), to = await get(input.toId);
    if (!from || !to) throw new AppError("Choose both accounts.");
    await checkFunds(tx, from, amount, input.confirmed);
    const transferGroup = randomUUID(), base = { buildingId: ctx.buildingId, date: day(date), transferGroup, reference: clean(input.reference), createdBy: ctx.userName };
    const note = clean(input.notes) ? `, ${clean(input.notes)}` : "";
    await tx.financialTransaction.create({ data: { ...base, accountId: from.id, type: "TRANSFER_OUT", amount: amount.negated(), description: `To ${to.name}${note}` } });
    await tx.financialTransaction.create({ data: { ...base, accountId: to.id, type: "TRANSFER_IN", amount, description: `From ${from.name}${note}` } });
    await audit(tx, ctx, { action: "TRANSFER", entity: "FinancialTransaction", entityId: transferGroup, summary: `${inr(amount)} moved from ${from.name} to ${to.name}`, after: { amount, date } });
  });
}

/** Reverses other income, a transfer (both sides) or an opening balance. */
export async function reverseTxn(ctx: Ctx, id: string, reasonIn: string) {
  need(ctx, "funds.transfer");
  const reason = clean(reasonIn);
  if (!reason) throw new AppError("Give a reason.");
  return locked(ctx, async (tx) => {
    const t = await tx.financialTransaction.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId }, include: { reversedBy: true } });
    if (t.otherReceiptId) throw new AppError("Cancel this from its receipt.");
    if (!["OTHER_INCOME", "TRANSFER_IN", "TRANSFER_OUT", "OPENING_BALANCE"].includes(t.type)) throw new AppError("Reverse this from the payment or expense it belongs to.");
    if (t.reversedBy || t.reversesId) throw new AppError("This entry is already reversed.");
    if (t.type === "OPENING_BALANCE") need(ctx, "accounts.manage");
    // An opening balance is corrected on its own date so that no month shows a false movement.
    const on = t.type === "OPENING_BALANCE" ? iso(t.date) : today();
    await assertOpen(tx, ctx.buildingId, on);
    const parts = t.transferGroup ? await tx.financialTransaction.findMany({ where: { transferGroup: t.transferGroup, reversesId: null } }) : [t];
    const flip = { OTHER_INCOME: "OTHER_INCOME_REVERSAL", TRANSFER_IN: "TRANSFER_OUT", TRANSFER_OUT: "TRANSFER_IN", OPENING_BALANCE: "OPENING_BALANCE" } as const;
    for (const p of parts) await tx.financialTransaction.create({ data: { buildingId: ctx.buildingId, accountId: p.accountId, date: day(on), type: flip[p.type as keyof typeof flip], amount: p.amount.negated(), description: `Reversed: ${p.description}`, reference: p.reference, transferGroup: p.transferGroup, reversesId: p.id, createdBy: ctx.userName } });
    await audit(tx, ctx, { action: "REVERSE", entity: "FinancialTransaction", entityId: id, summary: `Reversed ${inr(t.amount.abs())}: ${t.description}`, before: { amount: t.amount, date: t.date }, after: { reversedOn: on }, reason });
  });
}

// ───────── Bank reconciliation ─────────

export type StatementLine = { date: string; description: string; reference?: string | null; amount: string };

export async function importStatement(ctx: Ctx, accountId: string, lines: StatementLine[]) {
  need(ctx, "funds.reconcile");
  return locked(ctx, async (tx) => {
    const acc = await tx.bankAccount.findFirstOrThrow({ where: { id: accountId, buildingId: ctx.buildingId } });
    if (acc.type === "CASH") throw new AppError("The cash account has no bank statement.");
    const seen = new Map<string, number>();
    const data = lines.map((l) => {
      const neg = l.amount.trim().startsWith("-"), amount = parseAmount(l.amount.replace("-", "")), signed = neg ? amount.negated() : amount;
      const key = [notFuture(l.date), signed.toFixed(2), normRef(l.reference) ?? "", (clean(l.description) ?? "").toUpperCase()].join("|"), n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      return { accountId, date: day(l.date), description: clean(l.description) ?? "", reference: clean(l.reference), amount: signed, importKey: `${key}|${n}`, createdBy: ctx.userName };
    });
    const r = await tx.bankStatementLine.createMany({ data, skipDuplicates: true });
    const matched = await autoMatchIn(tx, ctx, accountId);
    await audit(tx, ctx, { action: "IMPORT", entity: "BankStatementLine", entityId: accountId, summary: `${r.count} statement lines added to ${acc.name}, ${matched} matched`, after: { added: r.count, skipped: lines.length - r.count, matched } });
    return { added: r.count, skipped: lines.length - r.count, matched };
  });
}

/** Same reference and amount, or else the same amount within 3 days when exactly one entry fits. */
async function autoMatchIn(tx: Tx, ctx: Ctx, accountId: string) {
  const lines = await tx.bankStatementLine.findMany({ where: { accountId, txnId: null, ignored: false }, orderBy: { date: "asc" } });
  const open = await tx.financialTransaction.findMany({ where: { accountId, match: null, type: { not: "OPENING_BALANCE" } } });
  const taken = new Set<string>();
  let n = 0;
  const link = async (lineId: string, txnId: string) => { taken.add(txnId); n++; await tx.bankStatementLine.update({ where: { id: lineId }, data: { txnId, matchedBy: `${ctx.userName} (automatic)`, matchedAt: new Date() } }); };
  const left = [];
  for (const l of lines) {
    const ref = normRef(l.reference), text = normRef(`${l.reference ?? ""} ${l.description}`) ?? "";
    const hit = open.filter((t) => !taken.has(t.id) && t.amount.eq(l.amount) && normRef(t.reference) && (normRef(t.reference) === ref || (normRef(t.reference)!.length >= 8 && text.includes(normRef(t.reference)!))));
    if (hit.length === 1) await link(l.id, hit[0].id); else left.push(l);
  }
  for (const l of left) {
    const lo = addDays(iso(l.date), -3), hi = addDays(iso(l.date), 3);
    const near = open.filter((t) => !taken.has(t.id) && t.amount.eq(l.amount) && iso(t.date) >= lo && iso(t.date) <= hi);
    const rivals = left.filter((x) => x.amount.eq(l.amount) && Math.abs(x.date.getTime() - l.date.getTime()) <= 6 * 864e5);
    if (near.length === 1 && rivals.length === 1) await link(l.id, near[0].id);
  }
  return n;
}
export async function autoMatch(ctx: Ctx, accountId: string) {
  need(ctx, "funds.reconcile");
  return locked(ctx, async (tx) => { await tx.bankAccount.findFirstOrThrow({ where: { id: accountId, buildingId: ctx.buildingId } }); return autoMatchIn(tx, ctx, accountId); });
}

export async function matchLine(ctx: Ctx, lineId: string, txnId: string | null) {
  need(ctx, "funds.reconcile");
  return locked(ctx, async (tx) => {
    const l = await tx.bankStatementLine.findFirstOrThrow({ where: { id: lineId, account: { buildingId: ctx.buildingId } } });
    if (txnId) {
      const t = await tx.financialTransaction.findFirstOrThrow({ where: { id: txnId, accountId: l.accountId }, include: { match: true } });
      if (t.match) throw new AppError("That book entry is already matched.");
      if (!t.amount.eq(l.amount)) throw new AppError(`Amounts differ: the statement says ${inr(l.amount)}, the books say ${inr(t.amount)}.`);
    }
    await tx.bankStatementLine.update({ where: { id: lineId }, data: { txnId, matchedBy: txnId ? ctx.userName : null, matchedAt: txnId ? new Date() : null, ignored: false, ignoreNote: null } });
    await audit(tx, ctx, { action: txnId ? "MATCH" : "UNMATCH", entity: "BankStatementLine", entityId: lineId, summary: `Statement line ${inr(l.amount)} of ${fmtDate(l.date)} ${txnId ? "matched" : "unmatched"}` });
  });
}
export async function ignoreLine(ctx: Ctx, lineId: string, note: string) {
  need(ctx, "funds.reconcile");
  if (!clean(note)) throw new AppError("Say why this line is set aside.");
  return locked(ctx, async (tx) => {
    const l = await tx.bankStatementLine.findFirstOrThrow({ where: { id: lineId, txnId: null, account: { buildingId: ctx.buildingId } } });
    await tx.bankStatementLine.update({ where: { id: lineId }, data: { ignored: true, ignoreNote: clean(note) } });
    await audit(tx, ctx, { action: "IGNORE", entity: "BankStatementLine", entityId: lineId, summary: `Statement line ${inr(l.amount)} set aside`, reason: note });
  });
}

export async function reconciliation(buildingId: string, accountId: string) {
  const account = (await accountBalances(buildingId)).find((a) => a.id === accountId);
  if (!account) throw new AppError("Account not found.");
  const [lines, open, matched] = await Promise.all([
    db.bankStatementLine.findMany({ where: { accountId, txnId: null }, orderBy: { date: "desc" } }),
    db.financialTransaction.findMany({ where: { accountId, match: null, type: { not: "OPENING_BALANCE" } }, orderBy: [{ date: "desc" }, { seq: "desc" }] }),
    db.bankStatementLine.findMany({ where: { accountId, txnId: { not: null } }, include: { txn: true }, orderBy: { date: "desc" }, take: 100 }),
  ]);
  const inBooksOnly = open.reduce((t, x) => t.plus(x.amount), ZERO), live = lines.filter((l) => !l.ignored);
  const inBankOnly = live.reduce((t, x) => t.plus(x.amount), ZERO);
  // Books − entries the bank has not shown + bank lines not in the books = what the bank statement should say.
  return { account, lines: live, ignored: lines.filter((l) => l.ignored), open, matched, inBooksOnly, inBankOnly, expectedBank: account.balance.minus(inBooksOnly).plus(inBankOnly) };
}
