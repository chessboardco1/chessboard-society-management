import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { today } from "@/lib/dates";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import { Simple } from "@/components/simple";
import { OwnerSpendForm } from "@/components/owner-spend-form";
export const metadata: Metadata = { title: "Add spend" };
export default async function NewSpend() {
  const { ctx, flats } = await requireSession(), lang = await currentLang(), T = (x: string) => t(lang, x);
  if (!flats.length) redirect("/my");
  const cats = await db.expenseCategory.findMany({ where: { buildingId: ctx.buildingId, active: true }, orderBy: { sortOrder: "asc" } });
  return (
    <Simple title={T("Add spend")} sub={<span className="text-lg">{T("Log what you paid for the society. Then send it as a claim.")}</span>}>
      <OwnerSpendForm flats={flats.map((f) => ({ value: f.id, label: `${T("Flat")} ${f.number}` }))} categories={cats.map((c) => ({ value: c.id, label: c.name }))} today={today()} />
    </Simple>
  );
}
