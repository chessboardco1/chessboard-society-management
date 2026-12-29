import Link from "next/link";
import { fmtDate } from "@/lib/dates";
import { inr } from "@/lib/money";
import { db } from "@/server/core";
import type { Tr } from "./elevation";

/** Donations given to the society: who gave, from which flat, how much, and when. Everyone can see it. */
export async function DonationsBoard({ buildingId, T, take = 12, full = false }: { buildingId: string; T: Tr; take?: number; /** The whole list, on its own page */ full?: boolean }) {
  const items = await db.otherReceipt.findMany({
    where: { buildingId, source: "DONATION", cancelledOn: null },
    orderBy: [{ receivedOn: "desc" }, { createdAt: "desc" }], take, select: { id: true, payer: true, purpose: true, amount: true, receivedOn: true, flat: { select: { number: true } } },
  });
  return (
    <section>
      {!full && <div className="mb-2 flex items-end justify-between gap-3"><h2>{T("Donations")}</h2><Link href="/donations" className="link text-[0.95rem]">{T("All donations")}</Link></div>}
      <div className="panel p-5">
        {items.length ? <ul className="grid gap-4">{items.map((e) => (
          <li key={e.id} className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-lg font-semibold leading-snug">{e.payer}</p>
              <p className="text-base text-mute">{e.flat ? `${T("Flat {number}", { number: e.flat.number })}, ` : ""}{e.purpose}, {fmtDate(e.receivedOn)}</p>
            </div>
            <span className="num shrink-0 text-lg font-semibold">{inr(e.amount)}</span>
          </li>
        ))}</ul> : <p className="text-mute">{T("No donations yet.")}</p>}
      </div>
    </section>
  );
}
