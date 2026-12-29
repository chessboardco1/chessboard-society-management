import type { PaymentMethod } from "@/generated/prisma/client";
import { finYear, iso, today } from "@/lib/dates";
import { inr } from "@/lib/money";
import { AppError, ConfirmError, ZERO, assertOpen, audit, clean, day, diff, locked, need, nextNumber, notFuture, notify, parseAmount, staffIds, sum, type Ctx, type Dec, type Tx } from "./core";
import { can } from "@/lib/permissions";
import { defaultAccount } from "./payments";
import { collectionFor } from "./received";

export async function accountBalance(tx: Tx, accountId: string): Promise<Dec> {
  return (await tx.financialTransaction.aggregate({ where: { accountId }, _sum: { amount: true } }))._sum.amount ?? ZERO;
}

/** Cash in hand can never go below zero; an overdrawn bank account needs a confirmation. */
export async function checkFunds(tx: Tx, account: { id: string; name: string; type: string }, amount: Dec, confirmed?: boolean) {
  const bal = await accountBalance(tx, account.id);
  if (bal.gte(amount)) return;
  if (account.type === "CASH") throw new AppError(`${account.name} has only ${inr(bal)}. You cannot pay out ${inr(amount)}.`);
  if (!confirmed) throw new ConfirmError(`${account.name} has ${inr(bal)} in the books. Paying ${inr(amount)} will take it below zero. Continue?`);
}

export type ExpenseInput = {
  date: string; categoryId: string; vendorName?: string | null; vendorContact?: string | null; description: string; amount: string; invoiceNo?: string | null; notes?: string | null; billFileId?: string | null;
  /** Set when the money is already spent */ paid?: { method: PaymentMethod; accountId?: string | null; date: string; reference?: string | null } | null;
  /** The collection it was spent on; undefined leaves it as it is when editing */ collectionId?: string | null;
  approveNow?: boolean; idempotencyKey?: string | null; confirmed?: boolean;
};

async function vendorFor(tx: Tx, ctx: Ctx, name?: string | null, contact?: string | null) {
  const n = clean(name);
  if (!n) return null;
  const v = await tx.vendor.findFirst({ where: { buildingId: ctx.buildingId, name: { equals: n, mode: "insensitive" } } });
  if (v) { if (clean(contact) && clean(contact) !== v.contact) await tx.vendor.update({ where: { id: v.id }, data: { contact: clean(contact) } }); return v.id; }
  return (await tx.vendor.create({ data: { buildingId: ctx.buildingId, name: n, contact: clean(contact) } })).id;
}

async function prepaidFields(tx: Tx, ctx: Ctx, expenseDate: string, paid: ExpenseInput["paid"]) {
  if (!paid) return { prepaidAccountId: null, prepaidMethod: null, prepaidOn: null, prepaidReference: null };
  notFuture(paid.date, "Paid date");
  if (paid.date < expenseDate) throw new AppError("The paid date is before the expense date.");
  const acc = paid.accountId ? await tx.bankAccount.findFirst({ where: { id: paid.accountId, buildingId: ctx.buildingId, active: true } }) : await defaultAccount(tx, ctx.buildingId, paid.method);
  if (!acc) throw new AppError("Choose the account it was paid from.");
  if ((paid.method === "CASH") !== (acc.type === "CASH")) throw new AppError(paid.method === "CASH" ? "Cash expenses are paid from the cash account." : `Money from ${acc.name} can only be paid out as cash.`);
  return { prepaidAccountId: acc.id, prepaidMethod: paid.method, prepaidOn: day(paid.date), prepaidReference: clean(paid.reference) };
}

export async function createExpense(ctx: Ctx, input: ExpenseInput) {
  need(ctx, "expense.record");
  const amount = parseAmount(input.amount), date = notFuture(input.date), description = clean(input.description);
  if (!description) throw new AppError("Describe the expense.");
  return locked(ctx, async (tx) => {
    if (input.idempotencyKey) { const d = await tx.expense.findUnique({ where: { idempotencyKey: input.idempotencyKey } }); if (d) return { id: d.id, number: d.number, status: d.status }; }
    await assertOpen(tx, ctx.buildingId, date);
    const cat = await tx.expenseCategory.findFirst({ where: { id: input.categoryId, buildingId: ctx.buildingId, active: true } });
    if (!cat) throw new AppError("Choose a category.");
    const vendorId = await vendorFor(tx, ctx, input.vendorName, input.vendorContact), invoiceNo = clean(input.invoiceNo);
    if (vendorId && invoiceNo && !input.confirmed) {
      const twin = await tx.expense.findFirst({ where: { vendorId, invoiceNo: { equals: invoiceNo, mode: "insensitive" }, status: { notIn: ["REJECTED", "REVERSED"] } } });
      if (twin) throw new ConfirmError(`Invoice ${invoiceNo} from this vendor is already entered as ${twin.number} (${inr(twin.amount)}). Enter it again?`);
    }
    const c = await collectionFor(tx, ctx, input.collectionId);
    const fy = finYear(date), n = await nextNumber(tx, ctx.buildingId, `expense-${fy}`), number = `EXP/${fy}/${String(n).padStart(4, "0")}`;
    const e = await tx.expense.create({ data: { buildingId: ctx.buildingId, number, expenseDate: day(date), categoryId: cat.id, vendorId, collectionId: c?.id ?? null, description, amount, invoiceNo, notes: clean(input.notes), billFileId: input.billFileId || null, idempotencyKey: input.idempotencyKey || null, createdBy: ctx.userName, ...(await prepaidFields(tx, ctx, date, input.paid)) } });
    await audit(tx, ctx, { action: "CREATE", entity: "Expense", entityId: e.id, summary: `${number}: ${cat.name}, ${inr(amount)}`, after: { date, amount, category: cat.name, description, vendor: input.vendorName, invoiceNo, collection: c?.title } });
    if (input.approveNow && can(ctx.role, "expense.approve")) await decideIn(tx, ctx, e.id, "APPROVED", null, input.confirmed);
    else await notify(tx, ctx.buildingId, (await staffIds(tx, ctx.buildingId, ["SUPER_ADMIN"])).filter((u) => u !== ctx.userId), { type: "EXPENSE", title: `Expense to approve: ${inr(amount)}`, body: `${cat.name}: ${description}`, link: `/expenses/${e.id}` });
    const now = await tx.expense.findUniqueOrThrow({ where: { id: e.id } });
    return { id: e.id, number, status: now.status };
  });
}

export async function editExpense(ctx: Ctx, id: string, input: ExpenseInput & { reason?: string | null }) {
  need(ctx, "expense.record");
  const amount = parseAmount(input.amount), date = notFuture(input.date), description = clean(input.description);
  if (!description) throw new AppError("Describe the expense.");
  return locked(ctx, async (tx) => {
    await assertOpen(tx, ctx.buildingId, date);
    const e = await tx.expense.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } });
    if (!["PENDING_APPROVAL", "REJECTED"].includes(e.status)) throw new AppError("An approved expense cannot be edited. Reverse it and enter it again.");
    await tx.expenseCategory.findFirstOrThrow({ where: { id: input.categoryId, buildingId: ctx.buildingId } });
    const c = input.collectionId === undefined ? undefined : await collectionFor(tx, ctx, input.collectionId, e.collectionId);
    const data = { ...(c === undefined ? {} : { collectionId: c?.id ?? null }), expenseDate: day(date), amount, description, categoryId: input.categoryId, vendorId: await vendorFor(tx, ctx, input.vendorName, input.vendorContact), invoiceNo: clean(input.invoiceNo), notes: clean(input.notes), ...(input.billFileId ? { billFileId: input.billFileId } : {}), ...(await prepaidFields(tx, ctx, date, input.paid)) };
    const d = diff(e as unknown as Record<string, unknown>, data);
    await tx.expense.update({ where: { id }, data: { ...data, status: "PENDING_APPROVAL" } });
    await audit(tx, ctx, { action: "UPDATE", entity: "Expense", entityId: id, summary: `${e.number} edited${e.status === "REJECTED" ? " and sent for approval again" : ""}`, before: d.before, after: d.after, reason: input.reason });
  });
}

async function decideIn(tx: Tx, ctx: Ctx, id: string, decision: "APPROVED" | "REJECTED", comment?: string | null, confirmed?: boolean) {
  const e = await tx.expense.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId }, include: { category: true } });
  if (e.status !== "PENDING_APPROVAL") throw new AppError("This expense was already decided.");
  if (decision === "REJECTED" && !clean(comment)) throw new AppError("Give a reason for rejecting it.");
  await assertOpen(tx, ctx.buildingId, iso(e.expenseDate));
  await tx.expense.update({ where: { id }, data: { status: decision } });
  await tx.expenseApproval.create({ data: { expenseId: id, decision, comment: clean(comment), decidedBy: ctx.userName } });
  await audit(tx, ctx, { action: decision === "APPROVED" ? "APPROVE" : "REJECT", entity: "Expense", entityId: id, summary: `${e.number} ${decision === "APPROVED" ? "approved" : "rejected"} (${inr(e.amount)}, ${e.category.name})`, before: { status: e.status }, after: { status: decision }, reason: comment });
  await notify(tx, ctx.buildingId, (await staffIds(tx, ctx.buildingId, ["TREASURER"])).filter((u) => u !== ctx.userId), { type: "EXPENSE", title: `Expense ${decision === "APPROVED" ? "approved" : "rejected"}: ${e.number}`, body: `${e.category.name}, ${inr(e.amount)}.${clean(comment) ? ` ${comment}` : ""}`, link: `/expenses/${id}` });
  if (decision === "APPROVED" && e.prepaidAccountId) await payIn(tx, ctx, id, { amount: e.amount.toFixed(2), date: iso(e.prepaidOn!), method: e.prepaidMethod!, accountId: e.prepaidAccountId, reference: e.prepaidReference, confirmed });
}

export async function decideExpense(ctx: Ctx, id: string, decision: "APPROVED" | "REJECTED", comment?: string | null, confirmed?: boolean) {
  need(ctx, "expense.approve");
  return locked(ctx, (tx) => decideIn(tx, ctx, id, decision, comment, confirmed));
}

export type ExpensePayInput = { amount: string; date: string; method: PaymentMethod; accountId?: string | null; reference?: string | null; receiptFileId?: string | null; confirmed?: boolean };

async function payIn(tx: Tx, ctx: Ctx, id: string, input: ExpensePayInput) {
  const amount = parseAmount(input.amount), date = notFuture(input.date, "Paid date");
  await assertOpen(tx, ctx.buildingId, date);
  const e = await tx.expense.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId }, include: { payments: { where: { reversedOn: null } }, vendor: true, category: true } });
  if (e.status !== "APPROVED") throw new AppError(e.status === "PAID" ? "This expense is already fully paid." : "Only an approved expense can be paid.");
  if (date < iso(e.expenseDate)) throw new AppError("The paid date is before the expense date.");
  const left = e.amount.minus(sum(e.payments.map((p) => p.amount)));
  if (amount.gt(left)) throw new AppError(`Only ${inr(left)} is left to pay on ${e.number}.`);
  const acc = input.accountId ? await tx.bankAccount.findFirst({ where: { id: input.accountId, buildingId: ctx.buildingId, active: true } }) : await defaultAccount(tx, ctx.buildingId, input.method);
  if (!acc) throw new AppError("Choose the account it is paid from.");
  if ((input.method === "CASH") !== (acc.type === "CASH")) throw new AppError(input.method === "CASH" ? "Cash expenses are paid from the cash account." : `Money from ${acc.name} can only be paid out as cash.`);
  await checkFunds(tx, acc, amount, input.confirmed);
  const p = await tx.expensePayment.create({
    data: {
      expenseId: id, accountId: acc.id, amount, paidOn: day(date), method: input.method, reference: clean(input.reference), receiptFileId: input.receiptFileId || null, createdBy: ctx.userName,
      txns: { create: { buildingId: ctx.buildingId, accountId: acc.id, date: day(date), type: "EXPENSE_PAYMENT", amount: amount.negated(), description: `${e.number}: ${e.vendor?.name ?? e.category.name}, ${e.description}`, reference: clean(input.reference), createdBy: ctx.userName } },
    },
  });
  if (amount.eq(left)) await tx.expense.update({ where: { id }, data: { status: "PAID" } });
  await audit(tx, ctx, { action: "PAY", entity: "Expense", entityId: id, summary: `${inr(amount)} paid for ${e.number} from ${acc.name}`, after: { amount, date, method: input.method, reference: input.reference, account: acc.name } });
  return p.id;
}

export async function payExpense(ctx: Ctx, id: string, input: ExpensePayInput) {
  need(ctx, "expense.pay");
  return locked(ctx, (tx) => payIn(tx, ctx, id, input));
}

async function reversePaymentIn(tx: Tx, ctx: Ctx, paymentId: string, reason: string) {
  const on = today();
  const p = await tx.expensePayment.findFirstOrThrow({ where: { id: paymentId, expense: { buildingId: ctx.buildingId } }, include: { expense: true, txns: { where: { type: "EXPENSE_PAYMENT" } } } });
  if (p.reversedOn) throw new AppError("This payment is already reversed.");
  await tx.expensePayment.update({ where: { id: paymentId }, data: { reversedOn: day(on), reversalReason: reason } });
  for (const t of p.txns) await tx.financialTransaction.create({ data: { buildingId: ctx.buildingId, accountId: t.accountId, date: day(on), type: "EXPENSE_PAYMENT_REVERSAL", amount: t.amount.negated(), description: `Reversed: ${t.description}`, reference: t.reference, expensePaymentId: p.id, reversesId: t.id, createdBy: ctx.userName } });
  await audit(tx, ctx, { action: "REVERSE", entity: "ExpensePayment", entityId: paymentId, summary: `Payment of ${inr(p.amount)} for ${p.expense.number} reversed`, before: { amount: p.amount, paidOn: p.paidOn }, after: { reversedOn: on }, reason });
  return p;
}

export async function reverseExpensePayment(ctx: Ctx, paymentId: string, reasonIn: string) {
  need(ctx, "expense.reverse");
  const reason = clean(reasonIn);
  if (!reason) throw new AppError("Give a reason.");
  return locked(ctx, async (tx) => {
    await assertOpen(tx, ctx.buildingId, today());
    const p = await reversePaymentIn(tx, ctx, paymentId, reason);
    if (p.expense.status === "PAID") await tx.expense.update({ where: { id: p.expenseId }, data: { status: "APPROVED" } });
  });
}

/** Cancels an approved expense. Any money paid for it goes back into the account it came from. */
export async function reverseExpense(ctx: Ctx, id: string, reasonIn: string) {
  need(ctx, "expense.reverse");
  const reason = clean(reasonIn);
  if (!reason) throw new AppError("Give a reason.");
  return locked(ctx, async (tx) => {
    const on = today();
    await assertOpen(tx, ctx.buildingId, on);
    const e = await tx.expense.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId }, include: { payments: { where: { reversedOn: null } } } });
    if (!["APPROVED", "PAID"].includes(e.status)) throw new AppError("Only an approved expense can be reversed.");
    for (const p of e.payments) await reversePaymentIn(tx, ctx, p.id, reason);
    await tx.expense.update({ where: { id }, data: { status: "REVERSED", reversedOn: day(on), reversalReason: reason } });
    await audit(tx, ctx, { action: "REVERSE", entity: "Expense", entityId: id, summary: `${e.number} (${inr(e.amount)}) reversed`, before: { status: e.status }, after: { status: "REVERSED", moneyReturned: sum(e.payments.map((p) => p.amount)) }, reason });
  });
}

/** Attach or replace a bill copy after approval: the money fields stay frozen. */
export async function attachExpenseFile(ctx: Ctx, id: string, fileId: string, kind: "bill" | "receipt", paymentId?: string) {
  need(ctx, "expense.record");
  return locked(ctx, async (tx) => {
    const e = await tx.expense.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } });
    if (kind === "bill") await tx.expense.update({ where: { id }, data: { billFileId: fileId } });
    else await tx.expensePayment.update({ where: { id: paymentId!, expenseId: id }, data: { receiptFileId: fileId } });
    await audit(tx, ctx, { action: "UPDATE", entity: "Expense", entityId: id, summary: `${kind === "bill" ? "Bill" : "Payment receipt"} attached to ${e.number}`, before: { fileId: e.billFileId }, after: { fileId } });
  });
}

export async function addCategory(ctx: Ctx, name: string) {
  need(ctx, "settings.manage");
  const n = clean(name);
  if (!n) throw new AppError("Enter a category name.");
  return locked(ctx, async (tx) => {
    if (await tx.expenseCategory.findFirst({ where: { buildingId: ctx.buildingId, name: { equals: n, mode: "insensitive" } } })) throw new AppError("That category already exists.");
    const c = await tx.expenseCategory.create({ data: { buildingId: ctx.buildingId, name: n } });
    await audit(tx, ctx, { action: "CREATE", entity: "ExpenseCategory", entityId: c.id, summary: `Expense category added: ${n}` });
    return c.id;
  });
}
