import Link from "next/link";
import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { requireSession } from "@/server/auth";
import { sum } from "@/server/core";
import { reminderList } from "@/server/comms";
import { inr } from "@/lib/money";
import { Downloads } from "@/components/bits";
import { RemindAll } from "@/components/reminders";
import { Rows, Simple, WhatsApp } from "@/components/simple";
import { Button } from "@/components/ui/button";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import { billTitleL } from "@/lib/lang-dates";
export const metadata: Metadata = { title: "Who has not paid" };
export default async function Dues() {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  const { ctx } = await requireSession("books.view"), list = (await reminderList(ctx.buildingId, lang)).filter((r) => r.net.gt(0)), take = can(ctx.role, "payment.record");
  if (!list.length) return <Simple title={T("Who has not paid")}><p className="panel px-5 py-10 text-center text-xl">{T("Everyone has paid.")}</p></Simple>;
  return (
    <Simple title={T("Who has not paid")} sub={<span className="text-lg">{T(list.length > 1 ? "{n} flats" : "{n} flat", { n: list.length })}, <b className="num font-semibold text-ink">{inr(sum(list.map((l) => l.net)))}</b> {T("in all")}</span>}>
      <Rows>{list.map((r) => <div key={r.flatId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
        <Link href={`/flats/${r.flatId}`} className="min-w-0 flex-1 basis-40 hover:underline"><b className="num text-lg font-semibold">{r.number}</b> <span className="text-lg">{r.owner ?? <span className="text-mute">{T("No name yet")}</span>}</span><span className="block text-mute">{r.items.length > 2 ? T("{n} things: {list}", { n: r.items.length, list: r.items.map((i) => billTitleL(lang, i.title)).join(", ") }) : r.items.map((i) => billTitleL(lang, i.title)).join(", ")}</span></Link>
        <span className="num text-xl font-semibold text-due">{inr(r.net)}</span>
        <span className="flex gap-2 max-sm:w-full [&>*]:max-sm:flex-1"><WhatsApp mobile={r.mobile} text={r.message}>{T("Remind")}</WhatsApp>{take && <Button asChild variant="outline" className="h-12"><Link href={`/receive?flat=${r.flatId}`}>{T("Has paid")}</Link></Button>}</span>
      </div>)}</Rows>
      <p className="text-mute">{T("Remind opens WhatsApp with the message already written. You only press send. If no mobile number is saved, WhatsApp asks whom to send it to.")}</p>
      <details className="border-y py-3"><summary className="text-lg text-adv">{T("More")}</summary><div className="grid justify-items-start gap-4 pt-4">{can(ctx.role, "reminders.send") && <RemindAll ids={list.map((r) => r.flatId)} />}<div className="flex flex-wrap items-center gap-3"><span>{T("This list as a file")}</span><Downloads href="/api/reports/reminders" /></div></div></details>
    </Simple>
  );
}
