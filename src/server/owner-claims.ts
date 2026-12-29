import { finYear } from "@/lib/dates";
import { inr } from "@/lib/money";
import { AppError, assertOpen, audit, clean, day, locked, nextNumber, notFuture, notify, parseAmount, staffIds, type Ctx } from "./core";
import { ownsFlat } from "./payments";

/** An owner logs something they paid for out of their own pocket. It waits as an expense until they send it as a claim. */
export async function logSpend(ctx: Ctx, input: { flatId: string; description: string; amount: string; date: string; categoryId: string; billFileId?: string | null }) {
  const amount = parseAmount(input.amount), date = notFuture(input.date), description = clean(input.description);
  if (!description) throw new AppError("Describe what you paid for.");
  return locked(ctx, async (tx) => {
    if (!(await ownsFlat(ctx, input.flatId, tx))) throw new AppError("You can only log spends for your own flat.");
    await assertOpen(tx, ctx.buildingId, date);
    const cat = await tx.expenseCategory.findFirst({ where: { id: input.categoryId, buildingId: ctx.buildingId, active: true } });
    if (!cat) throw new AppError("Choose a category.");
    const flat = await tx.flat.findUniqueOrThrow({ where: { id: input.flatId } });
    const fy = finYear(date), n = await nextNumber(tx, ctx.buildingId, `expense-${fy}`), number = `EXP/${fy}/${String(n).padStart(4, "0")}`;
    const e = await tx.expense.create({
      data: { buildingId: ctx.buildingId, number, expenseDate: day(date), categoryId: cat.id, description, amount, notes: `Claim from flat ${flat.number}. Paid by the owner.`, billFileId: input.billFileId || null, claimedById: ctx.userId, claimFlatId: flat.id, createdBy: ctx.userName },
    });
    await audit(tx, ctx, { action: "CREATE", entity: "Expense", entityId: e.id, summary: `${number}: spend logged by owner of flat ${flat.number}, ${inr(amount)}`, after: { date, amount, category: cat.name, description } });
    return e.id;
  });
}

/** Sends a logged spend to the treasurer and the admin as a claim to be paid back. */
export async function requestClaim(ctx: Ctx, id: string) {
  return locked(ctx, async (tx) => {
    const e = await tx.expense.findFirst({ where: { id, buildingId: ctx.buildingId, claimedById: ctx.userId } });
    if (!e) throw new AppError("That spend is not yours.");
    if (e.status !== "PENDING_APPROVAL") throw new AppError("This spend has already been decided.");
    if (e.claimRequestedOn) throw new AppError("The claim has already been sent.");
    await tx.expense.update({ where: { id }, data: { claimRequestedOn: new Date() } });
    const flat = e.claimFlatId ? await tx.flat.findUnique({ where: { id: e.claimFlatId } }) : null;
    await notify(tx, ctx.buildingId, await staffIds(tx, ctx.buildingId, ["SUPER_ADMIN", "TREASURER"]), { type: "EXPENSE", title: `Claim to approve: ${inr(e.amount)}`, body: `Flat ${flat?.number ?? ""}: ${e.description}`, link: `/expenses/${id}` });
    await audit(tx, ctx, { action: "UPDATE", entity: "Expense", entityId: id, summary: `${e.number}: claim sent to the treasurer and admin` });
  });
}
