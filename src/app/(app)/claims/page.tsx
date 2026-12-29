import type { Metadata } from "next";
import { requireSession } from "@/server/auth";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import { ClaimsBoard } from "@/components/claims-board";
import { Simple } from "@/components/simple";
export const metadata: Metadata = { title: "Owner claims" };
/** Every sent claim in the building, newest first. Visible to everyone who can sign in. */
export default async function Claims() {
  const { ctx } = await requireSession(), lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  return (
    <Simple title={T("Owner claims")} sub={<span className="text-lg">{T("Who paid for what, and whether it is cleared.")}</span>}>
      <ClaimsBoard buildingId={ctx.buildingId} T={T} take={300} full />
    </Simple>
  );
}
