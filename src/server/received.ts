import type { MoneySource, PaymentMethod } from "@/generated/prisma/client";
import { finYear, fmtDate, iso, today } from "@/lib/dates";
import { METHOD, SOURCE } from "@/lib/labels";
import { inr } from "@/lib/money";
import { AppError, ConfirmError, assertOpen, audit, clean, day, db, locked, need, nextNumber, normRef, notFuture, notify, ownerUserIds, parseAmount, type Ctx, type Tx } from "./core";
import { accountBalance } from "./expenses";
import { defaultAccount } from "./payments";

export type OtherInput = { source: MoneySource; amount: string; date: string; method: PaymentMethod; payer?: string | null; flatId?: string | null; purpose?: string | null; collectionId?: string | null; accountId?: string | null; reference?: string | null; notes?: string | null; proofFileId?: string | null; idempotencyKey?: string | null; confirmed?: boolean };
const done = (r: { id: string; number: string; payer: string; purpose: string; amount: { toFixed(n: number): string } }) => ({ id: r.id, receipt: r.number, payer: r.payer, purpose: r.purpose, amount: r.amount.toFixed(2) });

/** The collection an entry is put in. A finished one takes nothing new, unless the entry is already there. */
export async function collectionFor(tx: Tx, ctx: Ctx, id: string | null | undefined, now?: string | null) {
  if (!id) return null;
  const c = await tx.collection.findFirst({ where: { id, buildingId: ctx.buildingId } });
  if (!c) throw new AppError("That collection was not found. Refresh the page.");
  if (c.closedOn && c.id !== now) throw new AppError(`${c.title} is finished. Open it again first.`);
  return c;
}

/** Money that does not settle a flat's bill: from the builder's office, a donor, as a deposit, or anything else. */
export async function receiveOther(ctx: Ctx, i: OtherInput) {
  need(ctx, "payment.record");
  const amount = parseAmount(i.amount), date = notFuture(i.date, "The date");
  return locked(ctx, async (tx) => {
    if (i.idempotencyKey) { const d = await tx.otherReceipt.findUnique({ where: { idempotencyKey: i.idempotencyKey } }); if (d) return done(d); }
    await assertOpen(tx, ctx.buildingId, date);
    const c = await collectionFor(tx, ctx, i.collectionId), flat = i.flatId ? await tx.flat.findFirst({ where: { id: i.flatId, buildingId: ctx.buildingId }, include: { owners: { where: { endedOn: null } } } }) : null;
    if (i.flatId && !flat) throw new AppError("Choose a flat.");
    const payer = clean(i.payer) ?? (flat ? flat.owners[0]?.name ?? `Flat ${flat.number}` : i.source === "BUILDER" ? "Builder office" : null);
    if (!payer && i.source === "DEPOSIT") throw new AppError("Write who gave the deposit, so that it can be given back.");
    const purpose = [c?.title ?? (i.source === "BUILDER" ? "Common maintenance" : i.source === "DONATION" ? "Donation to the society" : null), clean(i.purpose)].filter(Boolean).join(", ");
    if (!purpose) throw new AppError(i.source === "DEPOSIT" ? "Write what the deposit is for." : "Write what the money is for.");
    const acc = i.accountId ? await tx.bankAccount.findFirst({ where: { id: i.accountId, buildingId: ctx.buildingId, active: true } }) : await defaultAccount(tx, ctx.buildingId, i.method);
    if (!acc) throw new AppError(i.method === "CASH" ? "Add a cash account in Bank and cash first." : "Add a bank or UPI account in Bank and cash first.");
    if (i.method !== "CASH" && acc.type === "CASH") throw new AppError(`A ${METHOD[i.method]} payment cannot go into the cash account.`);
    if (!i.confirmed) {
      const ref = normRef(i.reference), same = await tx.otherReceipt.findMany({ where: { buildingId: ctx.buildingId, cancelledOn: null, source: i.source, amount } });
      const twin = same.find((x) => (ref ? normRef(x.reference) === ref : iso(x.receivedOn) === date && x.payer === (payer ?? "Name not given")));
      if (twin) throw new ConfirmError(`${inr(twin.amount)} from ${twin.payer} on ${fmtDate(twin.receivedOn)} is already saved (receipt ${twin.number}). Save another one?`);
    }
    // One series of receipt numbers for all the money the society receives.
    const b = await tx.building.findUniqueOrThrow({ where: { id: ctx.buildingId } }), fy = finYear(date), number = `${b.code}/${fy}/${String(await nextNumber(tx, ctx.buildingId, `receipt-${fy}`)).padStart(4, "0")}`;
    const from = `${payer ?? "Name not given"}${flat ? `, flat ${flat.number}` : ""}`;
    const r = await tx.otherReceipt.create({ data: {
      buildingId: ctx.buildingId, number, source: i.source, payer: payer ?? "Name not given", flatId: flat?.id ?? null, purpose, collectionId: c?.id ?? null, accountId: acc.id, amount, receivedOn: day(date), method: i.method, reference: clean(i.reference), notes: clean(i.notes), proofFileId: i.proofFileId || null, idempotencyKey: i.idempotencyKey || null, createdBy: ctx.userName,
      txns: { create: { buildingId: ctx.buildingId, accountId: acc.id, date: day(date), type: i.source === "DEPOSIT" ? "DEPOSIT_IN" : "OTHER_INCOME", amount, description: `${from === SOURCE[i.source] ? "" : `${SOURCE[i.source]}: `}${from}, ${purpose}`, reference: clean(i.reference), createdBy: ctx.userName } },
    } });
    await audit(tx, ctx, { action: "CREATE", entity: "OtherReceipt", entityId: r.id, summary: `${inr(amount)} received from ${from}: ${purpose}, receipt ${number}`, after: { source: i.source, amount, date, method: i.method, account: acc.name, collection: c?.title } });
    if (flat) await notify(tx, ctx.buildingId, await ownerUserIds(tx, flat.id), { type: "PAYMENT", title: `${inr(amount)} received`, body: `${purpose}. Receipt ${number} is ready.`, link: "/my" });
    return done(r);
  });
}

const live = async (tx: Tx, ctx: Ctx, id: string) => {
  const r = await tx.otherReceipt.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId }, include: { account: true, txns: { where: { type: { in: ["OTHER_INCOME", "DEPOSIT_IN"] } } } } });
  if (r.cancelledOn) throw new AppError("This entry is already cancelled.");
  if (r.returnedOn) throw new AppError("This deposit is already given back.");
  return r;
};

/** Gives a deposit back, dated today, from the account it came into. */
export async function giveBack(ctx: Ctx, id: string) {
  need(ctx, "payment.reverse");
  return locked(ctx, async (tx) => {
    const now = today(); await assertOpen(tx, ctx.buildingId, now);
    const r = await live(tx, ctx, id);
    if (r.source !== "DEPOSIT") throw new AppError("Only a deposit is given back.");
    const bal = await accountBalance(tx, r.accountId);
    if (r.amount.gt(bal)) throw new AppError(`${r.account.name} has only ${inr(bal)}.`);
    await tx.otherReceipt.update({ where: { id }, data: { returnedOn: day(now) } });
    await tx.financialTransaction.create({ data: { buildingId: ctx.buildingId, accountId: r.accountId, date: day(now), type: "DEPOSIT_OUT", amount: r.amount.negated(), description: `Deposit given back: ${r.payer}, ${r.purpose}`, otherReceiptId: id, createdBy: ctx.userName } });
    await audit(tx, ctx, { action: "RETURN", entity: "OtherReceipt", entityId: id, summary: `Deposit of ${inr(r.amount)} given back to ${r.payer}`, after: { returnedOn: now } });
    return `${inr(r.amount)} given back to ${r.payer}`;
  });
}

/** Takes out an entry made by mistake. The receipt stays on record, marked as cancelled. */
export async function cancelOther(ctx: Ctx, id: string, reasonIn: string) {
  need(ctx, "payment.reverse");
  const reason = clean(reasonIn);
  if (!reason) throw new AppError("Write what was wrong.");
  return locked(ctx, async (tx) => {
    const now = today(); await assertOpen(tx, ctx.buildingId, now);
    const r = await live(tx, ctx, id);
    await tx.otherReceipt.update({ where: { id }, data: { cancelledOn: day(now), cancelReason: reason } });
    for (const t of r.txns) await tx.financialTransaction.create({ data: { buildingId: ctx.buildingId, accountId: t.accountId, date: day(now), type: t.type === "DEPOSIT_IN" ? "DEPOSIT_IN_REVERSAL" : "OTHER_INCOME_REVERSAL", amount: t.amount.negated(), description: `Reversed: ${t.description}`, reference: t.reference, otherReceiptId: id, reversesId: t.id, createdBy: ctx.userName } });
    await audit(tx, ctx, { action: "REVERSE", entity: "OtherReceipt", entityId: id, summary: `Receipt ${r.number} (${inr(r.amount)} from ${r.payer}) cancelled`, before: { amount: r.amount, date: r.receivedOn }, after: { cancelledOn: now }, reason });
  });
}

/** Puts an entry in a collection, moves it, or takes it out. No money moves: only the page it is shown on. */
export async function putInCollection(ctx: Ctx, kind: "received" | "expense", id: string, collectionId: string | null) {
  need(ctx, kind === "received" ? "payment.record" : "expense.record");
  return locked(ctx, async (tx) => {
    const where = { id, buildingId: ctx.buildingId }, include = { collection: true };
    const x = kind === "received" ? await tx.otherReceipt.findFirstOrThrow({ where, include }) : await tx.expense.findFirstOrThrow({ where, include });
    const c = await collectionFor(tx, ctx, collectionId, x.collectionId);
    if (x.collection?.closedOn && x.collectionId !== (c?.id ?? null)) throw new AppError(`${x.collection.title} is finished. Open it again first.`);
    const data = { collectionId: c?.id ?? null };
    if (kind === "received") await tx.otherReceipt.update({ where: { id }, data }); else await tx.expense.update({ where: { id }, data });
    await audit(tx, ctx, { action: "UPDATE", entity: kind === "received" ? "OtherReceipt" : "Expense", entityId: id, summary: `${x.number}: ${c ? `put in ${c.title}` : "taken out of its collection"}`, before: { collection: x.collection?.title ?? null }, after: { collection: c?.title ?? null } });
    return c ? `Now in ${c.title}` : "Taken out of the collection";
  });
}

export const openCollections = (buildingId: string) => db.collection.findMany({ where: { buildingId, closedOn: null }, select: { id: true, title: true, type: true, amount: true }, orderBy: { createdAt: "desc" } });
