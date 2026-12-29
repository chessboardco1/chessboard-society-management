import Link from "next/link";
import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { fmtDate } from "@/lib/dates";
import { SOURCE } from "@/lib/labels";
import { inr } from "@/lib/money";
import { requireSession } from "@/server/auth";
import { db, sum } from "@/server/core";
import { params, type SP } from "@/server/lists";
import { Downloads } from "@/components/bits";
import { RowLink, Rows, Simple } from "@/components/simple";
import { Button } from "@/components/ui/button";
export const metadata: Metadata = { title: "Builder, donations and deposits" };
/** All money that did not come from a flat's dues. Deposits still to be given back come first. */
export default async function Page({ searchParams }: { searchParams: SP }) {
  const { ctx } = await requireSession("books.view"), q = await params(searchParams), all = await db.otherReceipt.findMany({ where: { buildingId: ctx.buildingId }, include: { flat: true, collection: true }, orderBy: [{ receivedOn: "desc" }, { createdAt: "desc" }] });
  const held = all.filter((r) => r.source === "DEPOSIT" && !r.returnedOn && !r.cancelledOn), rest = all.filter((r) => !held.includes(r)), few = q.get("all") ? rest : rest.slice(0, 30);
  const row = (r: (typeof all)[number]) => <RowLink key={r.id} href={`/received/${r.id}`} title={`${r.payer}${r.flat ? `, flat ${r.flat.number}` : ""}`} note={`${fmtDate(r.receivedOn)}, ${r.purpose}${r.returnedOn ? `. Given back on ${fmtDate(r.returnedOn)}` : r.cancelledOn ? ". Cancelled" : r.source === "DEPOSIT" ? "" : r.payer === SOURCE[r.source] ? "" : ` (${SOURCE[r.source].toLowerCase()})`}`} value={<span className={r.cancelledOn ? "font-normal text-mute line-through" : ""}>{inr(r.amount)}</span>} />;
  return (
    <Simple title="Builder, donations and deposits" sub="Money that is not from a flat’s dues">
      {can(ctx.role, "payment.record") && <Button asChild className="h-16 !text-xl"><Link href="/receive?from=BUILDER">Add money received</Link></Button>}
      {held.length > 0 && <Rows title="Deposits to give back" side={<span className="num text-lg font-semibold">{inr(sum(held.map((r) => r.amount)))}</span>}>{held.map(row)}</Rows>}
      <Rows title={held.length ? "Everything else" : undefined}>{few.map(row)}{!rest.length && <p className="px-5 py-8 text-center text-lg text-mute">Nothing here yet.</p>}{rest.length > few.length && <Link href="/received?all=1" className="row justify-center text-lg font-medium text-adv">Show all {rest.length}</Link>}</Rows>
      {all.length > 0 && can(ctx.role, "reports.export") && <p className="flex items-center gap-3">Download the list <Downloads href="/api/reports/other-money" formats={["pdf", "xlsx"]} /></p>}
    </Simple>
  );
}
