import type { PaymentMethod } from "@/generated/prisma/client";
import { finYear, fmtDate, iso, today } from "@/lib/dates";
import { inr } from "@/lib/money";
import { METHOD } from "@/lib/labels";
import { AppError, ConfirmError, assertOpen, audit, clean, day, db, diff, locked, need, nextNumber, normRef, notFuture, notify, ownerUserIds, parseAmount, staffIds, sum, type Ctx, type Tx } from "./core";
import { allocate, cancelIn, chargeGift } from "./billing";

export type PaymentInput = {
  flatId: string; amount: string; date: string; method: PaymentMethod; reference?: string | null; accountId?: string | null; billId?: string | null;
  notes?: string | null; proofFileId?: string | null; idempotencyKey?: string | null; confirmed?: boolean;
};

export async function defaultAccount(tx: Tx, buildingId: string, method: PaymentMethod) {
  const accts = await tx.bankAccount.findMany({ where: { buildingId, active: true }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
  if (method === "CASH") return accts.find((a) => a.type === "CASH") ?? null;
  return (method === "UPI" ? accts.find((a) => a.type === "UPI") : null) ?? accts.find((a) => a.type === "BANK") ?? accts.find((a) => a.type === "UPI") ?? null;
}

async function checkDuplicates(tx: Tx, ctx: Ctx, p: { flatId: string; referenceNorm: string | null; amount: ReturnType<typeof parseAmount>; date: string; confirmed?: boolean }) {
  if (p.referenceNorm) {
    const same = await tx.payment.findMany({ where: { buildingId: ctx.buildingId, referenceNorm: p.referenceNorm, status: "VERIFIED" }, include: { flat: true, receipt: true } });
    const own = same.find((s) => s.flatId === p.flatId);
    if (own) throw new AppError(`This reference is already recorded for flat ${own.flat.number} on ${fmtDate(own.paymentDate)} (receipt ${own.receipt?.number}). The payment was not added again.`);
    if (same.length && !p.confirmed) throw new ConfirmError(`This reference is already used for flat ${same[0].flat.number} (${inr(same[0].amount)}, ${fmtDate(same[0].paymentDate)}). Continue only if one transfer paid for both flats.`);
  } else if (!p.confirmed) {
    const twin = await tx.payment.findFirst({ where: { flatId: p.flatId, status: "VERIFIED", kind: "RECEIPT", amount: p.amount, paymentDate: day(p.date) }, include: { flat: true, receipt: true } });
    if (twin) throw new ConfirmError(`Flat ${twin.flat.number} already has a payment of ${inr(twin.amount)} on ${fmtDate(twin.paymentDate)} (receipt ${twin.receipt?.number}). Record another one?`);
  }
}

export async function post(tx: Tx, ctx: Ctx, input: PaymentInput) {
  const amount = parseAmount(input.amount), date = notFuture(input.date, "Payment date");
  const flat = await tx.flat.findFirst({ where: { id: input.flatId, buildingId: ctx.buildingId }, include: { owners: { where: { endedOn: null } }, building: true } });
  if (!flat) throw new AppError("Choose a flat.");
  await assertOpen(tx, ctx.buildingId, date);
  const account = input.accountId
    ? await tx.bankAccount.findFirst({ where: { id: input.accountId, buildingId: ctx.buildingId, active: true } })
    : await defaultAccount(tx, ctx.buildingId, input.method);
  if (!account) throw new AppError(input.method === "CASH" ? "Add a cash account in Bank and cash first." : "Add a bank or UPI account in Bank and cash first.");
  if (input.method !== "CASH" && account.type === "CASH") throw new AppError(`A ${METHOD[input.method]} payment cannot go into the cash account.`);
  if (input.billId) {
    const bill = await tx.maintenanceBill.findFirst({ where: { id: input.billId, flatId: flat.id, cancelledOn: null } });
    if (!bill) throw new AppError("The chosen bill does not belong to this flat.");
  }
  const referenceNorm = normRef(input.reference);
  await checkDuplicates(tx, ctx, { flatId: flat.id, referenceNorm, amount, date, confirmed: input.confirmed });

  const fy = finYear(date);
  const n = await nextNumber(tx, ctx.buildingId, `receipt-${fy}`);
  const number = `${flat.building.code}/${fy}/${String(n).padStart(4, "0")}`;
  const payer = flat.owners[0]?.name ?? "Owner not recorded";
  const base = { buildingId: ctx.buildingId, createdBy: ctx.userName, date: day(date) };
  const p = await tx.payment.create({
    data: {
      buildingId: ctx.buildingId, flatId: flat.id, amount, paymentDate: day(date), method: input.method, reference: clean(input.reference), referenceNorm, accountId: account.id,
      notes: clean(input.notes), proofFileId: input.proofFileId || null, payerName: payer, idempotencyKey: input.idempotencyKey || null, createdBy: ctx.userName,
      receipt: { create: { buildingId: ctx.buildingId, number, issuedBy: ctx.userName } },
      ledger: { create: { ...base, flatId: flat.id, type: "PAYMENT", description: `Payment, ${METHOD[input.method]}, receipt ${number}`, credit: amount } },
      txns: { create: { ...base, accountId: account.id, type: "FLAT_COLLECTION", amount, description: `Flat ${flat.number}, ${payer}`, reference: clean(input.reference) } },
    },
  });
  const rows = await allocate(tx, flat.id, date, { paymentId: p.id, firstBillIds: input.billId ? [input.billId] : [] });
  const used = sum(rows.map((r) => r.amount as typeof amount));
  await audit(tx, ctx, { action: "CREATE", entity: "Payment", entityId: p.id, summary: `Payment of ${inr(amount)} from flat ${flat.number}, receipt ${number}`, after: { amount, date, method: input.method, reference: p.reference, account: account.name, usedForDues: used, heldAsAdvance: amount.minus(used) } });
  await notify(tx, ctx.buildingId, await ownerUserIds(tx, flat.id), { type: "PAYMENT", title: `Payment of ${inr(amount)} received`, body: `Receipt ${number} is ready to download.`, link: "/my" });
  return { id: p.id, receipt: number, flat: flat.number, amount: amount.toFixed(2), used: used.toFixed(2), advance: amount.minus(used).toFixed(2) };
}

export async function recordPayment(ctx: Ctx, input: PaymentInput) {
  need(ctx, "payment.record");
  return locked(ctx, async (tx) => {
    if (input.idempotencyKey) {
      const dup = await tx.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { receipt: true, flat: true, allocations: true } });
      if (dup) { const used = sum(dup.allocations.map((a) => a.amount)); return { id: dup.id, receipt: dup.receipt!.number, flat: dup.flat.number, amount: dup.amount.toFixed(2), used: used.toFixed(2), advance: dup.amount.minus(used).toFixed(2) }; }
    }
    return post(tx, ctx, input);
  });
}

/** Many payments at once (Excel import): all are saved or none. */
export async function recordPayments(ctx: Ctx, list: PaymentInput[]) {
  need(ctx, "payment.record"); need(ctx, "import.run");
  return locked(ctx, async (tx) => { const out = []; for (const i of list) out.push(await post(tx, ctx, i)); return out; });
}

async function reverseIn(tx: Tx, ctx: Ctx, paymentId: string, reasonIn: string) {
  const reason = clean(reasonIn);
  if (!reason) throw new AppError("Give a reason.");
  const on = today();
  await assertOpen(tx, ctx.buildingId, on);
  const p = await tx.payment.findFirstOrThrow({ where: { id: paymentId, buildingId: ctx.buildingId }, include: { flat: true, receipt: true, txns: { where: { type: "FLAT_COLLECTION" } } } });
  if (p.status === "REVERSED") throw new AppError("This payment is already reversed.");
  const was = (await tx.paymentAllocation.findMany({ where: { paymentId, releasedOn: null }, include: { bill: { include: { collection: true } } }, orderBy: { createdAt: "asc" } })).map((a) => a.bill);
  await tx.paymentAllocation.updateMany({ where: { paymentId, releasedOn: null }, data: { releasedOn: day(on) } });
  await tx.payment.update({ where: { id: paymentId }, data: { status: "REVERSED", reversedOn: day(on), reversalReason: reason } });
  const label = p.kind === "RECEIPT" ? `Reversed: receipt ${p.receipt?.number}` : p.kind === "CREDIT_NOTE" ? "Credit note cancelled" : "Opening advance cancelled";
  await tx.ledgerEntry.create({ data: { buildingId: ctx.buildingId, flatId: p.flatId, date: day(on), type: p.kind === "RECEIPT" ? "PAYMENT_REVERSAL" : "CREDIT_REVERSAL", description: label, debit: p.amount, paymentId, createdBy: ctx.userName } });
  for (const t of p.txns) await tx.financialTransaction.create({ data: { buildingId: ctx.buildingId, accountId: t.accountId, date: day(on), type: "FLAT_COLLECTION_REVERSAL", amount: t.amount.negated(), description: `Reversed: flat ${p.flat.number}, receipt ${p.receipt?.number}`, reference: t.reference, paymentId, reversesId: t.id, createdBy: ctx.userName } });
  await audit(tx, ctx, { action: "REVERSE", entity: "Payment", entityId: paymentId, summary: `${label} (${inr(p.amount)}) for flat ${p.flat.number}`, before: { status: "VERIFIED", amount: p.amount }, after: { status: "REVERSED" }, reason });
  // A free gift is asked of nobody, so when its payment goes, the flat must not be left owing it.
  for (const b of was) if (b.collection && !b.collection.amount) await cancelIn(tx, ctx, b.id, reason);
  return { p, on, reason, was };
}

export { reverseIn };
export async function reversePayment(ctx: Ctx, paymentId: string, reason: string) {
  need(ctx, "payment.reverse");
  return locked(ctx, async (tx) => {
    const { p, on } = await reverseIn(tx, ctx, paymentId, reason);
    await allocate(tx, p.flatId, on);
    await notify(tx, ctx.buildingId, await ownerUserIds(tx, p.flatId), { type: "PAYMENT", title: `Payment of ${inr(p.amount)} was reversed`, body: reason, link: "/my" });
  });
}

/** Wrong amount, date, flat, method or account: reverse the entry and record the right one, in one step. */
export async function correctPayment(ctx: Ctx, paymentId: string, input: PaymentInput & { reason: string }) {
  need(ctx, "payment.reverse"); need(ctx, "payment.record");
  return locked(ctx, async (tx) => {
    const { p, on, was } = await reverseIn(tx, ctx, paymentId, input.reason);
    if (p.kind !== "RECEIPT") throw new AppError("Only a received payment can be corrected this way.");
    // The corrected payment goes to the same thing the wrong one was for.
    let billId: string | null = input.billId ?? null;
    const c = was[0]?.collection;
    if (!billId && c && !c.amount) billId = await chargeGift(tx, ctx, c, input.flatId, parseAmount(input.amount), notFuture(input.date, "Payment date"));
    else if (!billId && c && input.flatId !== p.flatId) billId = (await tx.maintenanceBill.findFirst({ where: { collectionId: c.id, flatId: input.flatId, cancelledOn: null } }))?.id ?? null;
    else if (!billId && input.flatId === p.flatId) billId = was[0]?.id ?? null;
    const r = await post(tx, ctx, { ...input, billId, proofFileId: input.proofFileId ?? p.proofFileId, confirmed: true });
    await allocate(tx, p.flatId, on);
    return r;
  });
}

/** Details that do not change any balance. */
export async function editPaymentDetails(ctx: Ctx, paymentId: string, input: { reference?: string | null; notes?: string | null; proofFileId?: string | null; reason: string }) {
  need(ctx, "payment.reverse");
  if (!clean(input.reason)) throw new AppError("Give a reason for the change.");
  return locked(ctx, async (tx) => {
    const p = await tx.payment.findFirstOrThrow({ where: { id: paymentId, buildingId: ctx.buildingId }, include: { receipt: true } });
    const data = { reference: clean(input.reference), referenceNorm: normRef(input.reference), notes: clean(input.notes), ...(input.proofFileId ? { proofFileId: input.proofFileId } : {}) };
    const d = diff(p as unknown as Record<string, unknown>, data);
    if (!d.changed) throw new AppError("Nothing was changed.");
    if (data.referenceNorm && data.referenceNorm !== p.referenceNorm) {
      const other = await tx.payment.findFirst({ where: { buildingId: ctx.buildingId, referenceNorm: data.referenceNorm, status: "VERIFIED", id: { not: p.id } }, include: { receipt: true } });
      if (other) throw new AppError(`That reference is already on receipt ${other.receipt?.number}.`);
    }
    await tx.payment.update({ where: { id: paymentId }, data });
    await audit(tx, ctx, { action: "UPDATE", entity: "Payment", entityId: paymentId, summary: `Details changed on receipt ${p.receipt?.number}`, before: d.before, after: d.after, reason: input.reason });
  });
}

export async function creditNote(ctx: Ctx, input: { flatId: string; amount: string; date: string; reason: string }) {
  need(ctx, "bills.cancel");
  const amount = parseAmount(input.amount), date = notFuture(input.date), reason = clean(input.reason);
  if (!reason) throw new AppError("Give a reason.");
  return locked(ctx, async (tx) => {
    await assertOpen(tx, ctx.buildingId, date);
    const f = await tx.flat.findFirstOrThrow({ where: { id: input.flatId, buildingId: ctx.buildingId }, include: { owners: { where: { endedOn: null } } } });
    const p = await tx.payment.create({
      data: {
        buildingId: ctx.buildingId, flatId: f.id, kind: "CREDIT_NOTE", amount, paymentDate: day(date), method: "OTHER", payerName: f.owners[0]?.name ?? "Owner not recorded", notes: reason, createdBy: ctx.userName,
        ledger: { create: { buildingId: ctx.buildingId, flatId: f.id, date: day(date), type: "CREDIT_NOTE", description: `Credit note: ${reason}`, credit: amount, createdBy: ctx.userName } },
      },
    });
    await allocate(tx, f.id, date);
    await audit(tx, ctx, { action: "CREATE", entity: "CreditNote", entityId: p.id, summary: `Credit note of ${inr(amount)} for flat ${f.number}`, after: { amount, date }, reason });
  });
}

// ───────── Owner submissions ─────────

export async function ownsFlat(ctx: Ctx, flatId: string, tx: Tx = db) {
  return !!(await tx.owner.findFirst({ where: { flatId, userId: ctx.userId, endedOn: null, flat: { buildingId: ctx.buildingId } } }));
}

export type SubmissionInput = { flatId: string; amount: string; date: string; method: PaymentMethod; reference?: string | null; notes?: string | null; proofFileId?: string | null; billId?: string | null };

export async function submitPayment(ctx: Ctx, input: SubmissionInput, resubmitId?: string) {
  const amount = parseAmount(input.amount), date = notFuture(input.date, "Payment date"), referenceNorm = normRef(input.reference);
  return locked(ctx, async (tx) => {
    if (!(await ownsFlat(ctx, input.flatId, tx))) throw new AppError("You can only submit payments for your own flat.");
    if (input.method !== "CASH" && !referenceNorm && !input.proofFileId) throw new AppError("Add a photo of the payment, or write its UPI or reference number.");
    const flat = await tx.flat.findUniqueOrThrow({ where: { id: input.flatId } });
    if (referenceNorm) {
      const paid = await tx.payment.findFirst({ where: { flatId: input.flatId, referenceNorm, status: "VERIFIED" }, include: { receipt: true } });
      if (paid) throw new AppError(`This payment is already recorded. Your receipt is ${paid.receipt?.number}.`);
      const waiting = (await tx.paymentSubmission.findMany({ where: { flatId: input.flatId, status: "PENDING", id: { not: resubmitId ?? "" } } })).find((s) => normRef(s.reference) === referenceNorm);
      if (waiting) throw new AppError("You already submitted this payment. It is waiting for verification.");
    }
    const data = { amount, paymentDate: day(date), method: input.method, reference: clean(input.reference), notes: clean(input.notes), proofFileId: input.proofFileId || null, billId: input.billId && (await tx.maintenanceBill.count({ where: { id: input.billId, flatId: input.flatId } })) ? input.billId : null };
    let id = resubmitId;
    if (id) {
      const s = await tx.paymentSubmission.findFirst({ where: { id, flatId: input.flatId, userId: ctx.userId, status: "REJECTED" } });
      if (!s) throw new AppError("Only a rejected submission can be sent again.");
      await tx.paymentSubmission.update({ where: { id }, data: { ...data, proofFileId: data.proofFileId ?? s.proofFileId, status: "PENDING", attempt: { increment: 1 }, rejectionReason: null, reviewedBy: null, reviewedAt: null } });
      await audit(tx, ctx, { action: "RESUBMIT", entity: "PaymentSubmission", entityId: id, summary: `Flat ${flat.number} sent a corrected payment of ${inr(amount)}`, before: s, after: data });
    } else {
      id = (await tx.paymentSubmission.create({ data: { ...data, buildingId: ctx.buildingId, flatId: input.flatId, userId: ctx.userId } })).id;
      await audit(tx, ctx, { action: "SUBMIT", entity: "PaymentSubmission", entityId: id, summary: `Flat ${flat.number} submitted a payment of ${inr(amount)}`, after: data });
    }
    await notify(tx, ctx.buildingId, await staffIds(tx, ctx.buildingId, ["SUPER_ADMIN", "TREASURER"]), { type: "VERIFY", title: `Flat ${flat.number}: payment to verify`, body: `${inr(amount)} by ${METHOD[input.method]} on ${fmtDate(date)}.`, link: "/check" });
    return id;
  });
}

export async function verifySubmission(ctx: Ctx, id: string, opts: { accountId?: string | null; billId?: string | null; confirmed?: boolean } = {}) {
  need(ctx, "payment.verify");
  return locked(ctx, async (tx) => {
    const s = await tx.paymentSubmission.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } });
    if (s.status !== "PENDING") throw new AppError("This submission was already reviewed.");
    if (s.userId === ctx.userId && ctx.role !== "SUPER_ADMIN") throw new AppError("Someone else must verify your own payment.");
    const said = s.billId ? await tx.maintenanceBill.findFirst({ where: { id: s.billId, flatId: s.flatId, cancelledOn: null } }) : null;
    const r = await post(tx, ctx, { flatId: s.flatId, amount: s.amount.toFixed(2), date: iso(s.paymentDate), method: s.method, reference: s.reference, notes: s.notes, proofFileId: s.proofFileId, accountId: opts.accountId, billId: opts.billId ?? said?.id, idempotencyKey: `sub-${s.id}`, confirmed: opts.confirmed });
    await tx.paymentSubmission.update({ where: { id }, data: { status: "VERIFIED", reviewedBy: ctx.userName, reviewedAt: new Date(), paymentId: r.id } });
    await audit(tx, ctx, { action: "VERIFY", entity: "PaymentSubmission", entityId: id, summary: `Verified payment of ${inr(s.amount)} from flat ${r.flat}`, before: { status: "PENDING" }, after: { status: "VERIFIED", receipt: r.receipt } });
    return r;
  });
}

export async function rejectSubmission(ctx: Ctx, id: string, reasonIn: string) {
  need(ctx, "payment.verify");
  const reason = clean(reasonIn);
  if (!reason) throw new AppError("Tell the owner why it was rejected.");
  return locked(ctx, async (tx) => {
    const s = await tx.paymentSubmission.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId }, include: { flat: true } });
    if (s.status !== "PENDING") throw new AppError("This submission was already reviewed.");
    await tx.paymentSubmission.update({ where: { id }, data: { status: "REJECTED", rejectionReason: reason, reviewedBy: ctx.userName, reviewedAt: new Date() } });
    await audit(tx, ctx, { action: "REJECT", entity: "PaymentSubmission", entityId: id, summary: `Rejected payment of ${inr(s.amount)} from flat ${s.flat.number}`, before: { status: "PENDING" }, after: { status: "REJECTED" }, reason });
    await notify(tx, ctx.buildingId, [s.userId], { type: "PAYMENT", title: `Your payment of ${inr(s.amount)} was not accepted`, body: `${reason} You can correct it and send it again.`, link: "/my/pay" });
  });
}

export async function flagForReview(ctx: Ctx, entity: "Payment" | "Expense", ids: string[], on: boolean, note?: string | null) {
  need(ctx, entity === "Payment" ? "payment.record" : "expense.record");
  if (!ids.length) throw new AppError("Select at least one entry.");
  return locked(ctx, async (tx) => {
    const where = { id: { in: ids }, buildingId: ctx.buildingId }, data = { reviewFlag: on, reviewNote: on ? clean(note) : null };
    const r = entity === "Payment" ? await tx.payment.updateMany({ where, data }) : await tx.expense.updateMany({ where, data });
    await audit(tx, ctx, { action: on ? "FLAG" : "UNFLAG", entity, entityId: ids.length === 1 ? ids[0] : "bulk", summary: `${r.count} ${entity.toLowerCase()} entries ${on ? "marked for review" : "cleared from review"}`, after: { ids }, reason: note });
    return r.count;
  });
}
