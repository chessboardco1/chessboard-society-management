import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { iso, today } from "@/lib/dates";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { flatPositions } from "@/server/positions";
import { owedItems } from "@/server/collections";
import { params, type SP } from "@/server/lists";
import { FlatChoice, chooseFlat } from "@/components/flat-choice";
import { IPaid } from "@/components/i-paid";
import { Simple } from "@/components/simple";
export const metadata: Metadata = { title: "I have paid" };
export default async function Pay({ searchParams }: { searchParams: SP }) {
  const { ctx, flats } = await requireSession(), q = await params(searchParams);
  if (!flats.length) redirect("/my");
  const flat = chooseFlat(flats, q.get("flat")), [[p], owed, fix] = await Promise.all([flatPositions(ctx.buildingId, today(), { flatId: flat.id }), owedItems(ctx.buildingId, flat.id), q.get("fix") ? db.paymentSubmission.findFirst({ where: { id: q.get("fix"), flatId: flat.id, userId: ctx.userId, status: "REJECTED" } }) : null]), net = p.outstanding.minus(p.advance);
  const allCols = (await db.collection.findMany({ where: { buildingId: ctx.buildingId }, orderBy: { createdAt: "desc" }, select: { id: true, title: true, amount: true, closedOn: true } })).map((c) => ({ id: c.id, title: c.title, amount: c.amount?.toFixed(2) ?? null, closed: !!c.closedOn }));
  return (
    <Simple title="I have paid" sub={<span className="text-lg">Flat {flat.number}. Pay first, then tell us here.</span>}>
      <FlatChoice flats={flats} current={flat.id} base="/my/pay" />
      {fix && <p className="rounded-md bg-due-w/50 px-4 py-3 text-lg">Not accepted last time: {fix.rejectionReason}</p>}
      <IPaid key={flat.id + (fix?.id ?? "")} flat={{ id: flat.id, number: flat.number }} today={today()} due={net.gt(0) ? net.toFixed(2) : "0"} items={owed.get(flat.id) ?? []} collections={allCols} fix={fix ? { id: fix.id, amount: fix.amount.toFixed(2), date: iso(fix.paymentDate), method: fix.method, reference: fix.reference ?? "" } : undefined} />
    </Simple>
  );
}
