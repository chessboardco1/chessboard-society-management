import type { Metadata } from "next";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { params, type SP } from "@/server/lists";
import { Names } from "@/components/names";
export const metadata: Metadata = { title: "Names and mobile numbers" };
export default async function Page({ searchParams }: { searchParams: SP }) {
  const { ctx } = await requireSession("flats.edit"), q = await params(searchParams);
  const f = await db.flat.findMany({ where: { buildingId: ctx.buildingId }, include: { floor: true, owners: { where: { endedOn: null } }, bills: { where: { kind: "OPENING", cancelledOn: null }, select: { total: true } } }, orderBy: [{ floor: { number: "asc" } }, { position: "asc" }] });
  return <Names first={!!q.get("first")} rows={f.map((x) => ({ id: x.id, number: x.number, name: x.owners[0]?.name ?? "", mobile: x.owners[0]?.mobile ?? "", old: x.bills[0]?.total.toFixed(2) ?? null }))} />;
}
