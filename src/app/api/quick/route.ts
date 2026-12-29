import { today } from "@/lib/dates";
import { inr } from "@/lib/money";
import { can } from "@/lib/permissions";
import { api, json } from "@/server/http";
import { db } from "@/server/core";
import { flatPositions } from "@/server/positions";
/** Everything the quick payment and quick expense forms need, fetched when one is opened. */
export const GET = () => api("books.view", async ({ ctx }) => {
  const buildingId = ctx.buildingId;
  const [building, pos, accounts, categories, vendors] = await Promise.all([db.building.findUniqueOrThrow({ where: { id: buildingId }, select: { name: true } }), flatPositions(buildingId, today()), db.bankAccount.findMany({ where: { buildingId, active: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true, type: true, isDefault: true } }), db.expenseCategory.findMany({ where: { buildingId, active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }), db.vendor.findMany({ where: { buildingId, active: true }, orderBy: { name: "asc" }, select: { name: true } })]);
  return json({ today: today(), building: building.name, canApprove: can(ctx.role, "expense.approve"), accounts, categories, vendors: vendors.map((v) => v.name), flats: pos.map((p) => { const net = p.outstanding.minus(p.advance); return { id: p.flatId, number: p.number, owner: p.owner, mobile: p.mobile, due: net.gt(0) ? net.toFixed(2) : "0", advance: p.advance.toFixed(2), dueText: p.outstanding.gt(0) ? `${inr(p.outstanding)} due` : p.advance.gt(0) ? `${inr(p.advance)} advance` : "No dues" }; }) });
});
