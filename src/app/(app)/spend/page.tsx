import type { Metadata } from "next";
import { today } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { openCollections } from "@/server/received";
import { params, type SP } from "@/server/lists";
import { Spend } from "@/components/spend";
export const metadata: Metadata = { title: "Add expense" };
export default async function Page({ searchParams }: { searchParams: SP }) {
  const q = await params(searchParams);
  const { ctx } = await requireSession("expense.record"), where = { buildingId: ctx.buildingId, active: true };
  const [categories, vendors, open] = await Promise.all([db.expenseCategory.findMany({ where, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }), db.vendor.findMany({ where, orderBy: { name: "asc" }, select: { name: true } }), openCollections(ctx.buildingId)]);
  return <div className="mx-auto max-w-2xl"><Spend key={q.get("for")} open={open.map((c) => ({ id: c.id, title: c.title, type: c.type }))} coll={open.some((c) => c.id === q.get("for")) ? q.get("for") : undefined} today={today()} canApprove={can(ctx.role, "expense.approve")} categories={categories} vendors={vendors.map((v) => v.name)} /></div>;
}
