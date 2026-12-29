import Link from "next/link";
import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { fmtDate, fmtMonth, monthStart, today } from "@/lib/dates";
import { inr } from "@/lib/money";
import { requireSession } from "@/server/auth";
import { collections, maintenanceOf } from "@/server/collections";
import type { Dec } from "@/server/core";
import { RowLink, Rows, Simple } from "@/components/simple";
import { Button } from "@/components/ui/button";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
export const metadata: Metadata = { title: "Collections" };
const Left = ({ v }: { v: Dec }) => <span className="block text-right">{inr(v.abs())}<span className="block text-sm font-normal text-mute">{v.isNegative() ? "short" : "left"}</span></span>;
export default async function Page() {
  const lang = await currentLang(), T = (x: string) => t(lang, x);
  const { ctx } = await requireSession(), staff = can(ctx.role, "books.view"), month = monthStart(today()), [m, open, done] = await Promise.all([maintenanceOf(ctx.buildingId, month), collections(ctx.buildingId), collections(ctx.buildingId, true)]);
  return (
    <Simple title={T("Collections and events")} sub={T("Each one has its own page with all its money.")}>
      {can(ctx.role, "bills.generate") && <Button asChild className="h-16 !text-xl"><Link href="/collections/new">{T("New collection")}</Link></Button>}
      <Rows title={T("Running now")}>{staff && <RowLink href="/collections/maintenance" title={`${fmtMonth(month)} maintenance`} note={m.flats ? `${m.paidFlats} of ${m.flats} flats paid` : T("Not started yet")} value={inr(m.got)} />}{!staff && !open.length && <p className="px-5 py-6 text-center text-lg text-mute">{T("Nothing is running now.")}</p>}{open.map((c) => <RowLink key={c.id} href={`/collections/${c.id}`} title={c.title} note={`Received ${inr(c.received)}, spent ${inr(c.spent)}`} value={<Left v={c.left} />} />)}</Rows>
      {done.length > 0 && <Rows title={T("Finished")}>{done.map((c) => <RowLink key={c.id} href={`/collections/${c.id}`} title={c.title} note={`Received ${inr(c.received)}, spent ${inr(c.spent)}. Finished on ${fmtDate(c.closedOn)}`} value={<Left v={c.left} />} />)}</Rows>}
    </Simple>
  );
}
