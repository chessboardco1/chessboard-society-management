import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { fmtDate } from "@/lib/dates";
import { inr } from "@/lib/money";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import { ActionButton } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Rows, Simple } from "@/components/simple";
import { requestClaim } from "@/app/actions";
export const metadata: Metadata = { title: "My spends" };
export default async function MySpends() {
  const { ctx, flats } = await requireSession(), lang = await currentLang(), T = (x: string) => t(lang, x);
  if (!flats.length) redirect("/my");
  const items = await db.expense.findMany({ where: { buildingId: ctx.buildingId, claimedById: ctx.userId }, orderBy: { createdAt: "desc" }, take: 50 });
  return (
    <Simple title={T("My spends")} sub={<span className="text-lg">{T("Log what you paid for the society. Then send it as a claim.")}</span>}>
      <Button asChild className="h-16 !text-xl"><Link href="/my/spend/new"><Plus className="!size-6" />{T("Add spend")}</Link></Button>
      {items.length ? <Rows>{items.map((e) => {
        const state = e.status === "PENDING_APPROVAL" ? (e.claimRequestedOn ? T("Claim sent. Waiting for the treasurer.") : T("Saved. Not sent yet.")) : e.status === "APPROVED" ? T("Approved. The society will pay you.") : e.status === "PAID" ? T("Paid back to you.") : e.status === "REJECTED" ? T("Not approved") : T("Cancelled");
        return (
          <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div className="min-w-0 flex-1"><p className="text-lg font-medium">{e.description}</p><p className="text-base text-mute">{fmtDate(e.expenseDate)} · {inr(e.amount)}</p><p className="mt-1 text-base">{state}</p></div>
            {e.status === "PENDING_APPROVAL" && !e.claimRequestedOn && <ActionButton action={requestClaim} data={{ id: e.id }} variant="outline" className="h-12 !text-lg">{T("Request claim")}</ActionButton>}
          </div>
        );
      })}</Rows> : <p className="text-lg text-mute">{T("No spends yet.")}</p>}
    </Simple>
  );
}
