import type { Metadata } from "next";
import { today } from "@/lib/dates";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { NewCollection } from "@/components/new-collection";
export const metadata: Metadata = { title: "New collection" };
export default async function Page() {
  const { ctx } = await requireSession("bills.generate"), f = await db.flat.findMany({ where: { buildingId: ctx.buildingId }, include: { floor: true }, orderBy: [{ floor: { number: "asc" } }, { position: "asc" }] });
  return <NewCollection today={today()} active={f.filter((x) => x.accountStatus === "ACTIVE").length} flats={f.map((x) => ({ id: x.id, number: x.number, floor: x.floor.number }))} />;
}
