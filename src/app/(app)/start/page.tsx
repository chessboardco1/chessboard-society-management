import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { addMonths, monthStart, today } from "@/lib/dates";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { Start } from "@/components/start";
export const metadata: Metadata = { title: "Start" };
export default async function Page() {
  const { ctx } = await requireSession("settings.manage");
  if (await db.maintenanceRule.count({ where: { buildingId: ctx.buildingId, type: "MAINTENANCE" } })) redirect("/");
  const now = monthStart(today());
  return <Start now={now} next={addMonths(now, 1)} />;
}
