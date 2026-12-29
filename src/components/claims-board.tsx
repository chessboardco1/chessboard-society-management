import Link from "next/link";
import { fmtDate } from "@/lib/dates";
import { inr } from "@/lib/money";
import { cn } from "@/lib/cn";
import { db, sum } from "@/server/core";
import type { Tr } from "./elevation";

/** Owner claims that have been sent: who paid for what, and whether the society has paid them back. Everyone can see it. Spends an owner has not sent yet are not shown. */
export async function ClaimsBoard({ buildingId, T, take = 12, full = false }: { buildingId: string; T: Tr; take?: number; /** The whole list, on its own page */ full?: boolean }) {
  const items = await db.expense.findMany({
    where: { buildingId, claimedById: { not: null }, claimRequestedOn: { not: null } },
    orderBy: { claimRequestedOn: "desc" }, take, include: { payments: { where: { reversedOn: null } } },
  });
  const [people, flats] = await Promise.all([
    db.user.findMany({ where: { id: { in: items.map((e) => e.claimedById!) } }, select: { id: true, name: true } }),
    db.flat.findMany({ where: { id: { in: items.map((e) => e.claimFlatId).filter((x): x is string => !!x) } }, select: { id: true, number: true } }),
  ]);
  const name = new Map(people.map((p) => [p.id, p.name])), number = new Map(flats.map((f) => [f.id, f.number]));
  return (
    <section>
      {!full && <div className="mb-2 flex items-end justify-between gap-3"><h2>{T("Owner claims")}</h2><Link href="/claims" className="link text-[0.95rem]">{T("All claims")}</Link></div>}
      <div className="panel p-5">
        {!full && <p className="mb-3 text-mute">{T("Who paid for what, and whether it is cleared.")}</p>}
        {items.length ? <ul className="grid gap-4">{items.map((e) => {
          const paid = sum(e.payments.map((p) => p.amount)), left = e.amount.minus(paid);
          const [label, tone] = e.status === "PAID" ? [T("Cleared"), "bg-paid-w text-paid"]
            : e.status === "APPROVED" && paid.gt(0) ? [T("{amount} still to pay back", { amount: inr(left) }), "bg-part-w text-part"]
            : e.status === "APPROVED" ? [T("Approved, waiting for payment"), "bg-adv-w text-adv"]
            : e.status === "PENDING_APPROVAL" ? [T("Waiting for approval"), "bg-part-w text-part"]
            : e.status === "REJECTED" ? [T("Not approved"), "bg-due-w text-due"]
            : [T("Cancelled"), "bg-none-w text-mute"];
          return (
            <li key={e.id}>
              <p className="text-lg font-semibold leading-snug">{e.description}</p>
              <p className="text-base text-mute">{T("Flat {number}", { number: number.get(e.claimFlatId ?? "") ?? "" })}, {name.get(e.claimedById ?? "") ?? ""}, {fmtDate(e.expenseDate)} · <span className="num">{inr(e.amount)}</span></p>
              <span className={cn("mt-1 inline-block rounded-[3px] px-2 py-0.5 text-[0.92rem] font-semibold", tone)}>{label}</span>
            </li>
          );
        })}</ul> : <p className="text-mute">{T("No claims yet.")}</p>}
      </div>
    </section>
  );
}
