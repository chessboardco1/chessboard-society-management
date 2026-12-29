import type { Metadata } from "next";
import { requireSession } from "@/server/auth";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import { DonationsBoard } from "@/components/donations-board";
import { Simple } from "@/components/simple";
export const metadata: Metadata = { title: "Donations" };
/** Every donation given to the society, newest first. Visible to everyone who can sign in. */
export default async function Donations() {
  const { ctx } = await requireSession(), lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  return (
    <Simple title={T("Donations")}>
      <DonationsBoard buildingId={ctx.buildingId} T={T} take={300} full />
    </Simple>
  );
}
