import type { Metadata } from "next";
import { today } from "@/lib/dates";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { flatPositions } from "@/server/positions";
import { collection, owedItems } from "@/server/collections";
import { params, windowsOf, type SP } from "@/server/lists";
import { openCollections } from "@/server/received";
import { SOURCE } from "@/lib/labels";
import { Receive } from "@/components/receive";
export const metadata: Metadata = { title: "Add money" };
export default async function Page({ searchParams }: { searchParams: SP }) {
  const s = await requireSession("payment.record"), id = s.ctx.buildingId, q = await params(searchParams);
  const [pos, owed, open, accounts] = await Promise.all([flatPositions(id, today()), owedItems(id), openCollections(id), db.bankAccount.findMany({ where: { buildingId: id, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })]);
  const w = windowsOf(pos), flats = pos.map((p, i) => { const net = p.outstanding.minus(p.advance); return { ...w[i], mobile: p.mobile, due: net.gt(0) ? net.toFixed(2) : "0", items: owed.get(p.flatId) ?? [] }; });
  // "coll:<id>" comes from a collection's own page: any kind of money, all for that collection.
  const what = q.get("for"), coll = open.find((c) => what === `coll:${c.id}`), gifts = open.filter((c) => !c.amount).map((c) => ({ id: c.id, title: c.title })), from = q.get("from");
  // Opened from a collection, the building shows who has paid for that collection, not every due.
  const rows = coll && new Map((await collection(id, coll.id))!.rows.map((r) => [r.flatId, r])), shown = rows ? flats.map((f) => { const r = rows.get(f.id); return { ...f, status: !r ? ("NO_CHARGE" as const) : r.due.lte(0) ? ("PAID" as const) : r.paid.gt(0) ? ("PARTIAL" as const) : ("OUTSTANDING" as const), amount: r?.due.toNumber() ?? 0 }; }) : flats;
  return <div className="mx-auto max-w-2xl"><Receive key={`${q.get("flat")}${what}${from}`} open={open.map((c) => ({ id: c.id, title: c.title, gift: !c.amount }))} coll={coll?.id} from={from in SOURCE ? (from as "BUILDER") : undefined} building={s.building.name} today={today()} flats={shown} gifts={gifts} accounts={accounts} flatId={q.get("flat")} what={coll ? (coll.amount ? undefined : `gift:${coll.id}`) : what} /></div>;
}
