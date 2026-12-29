import { t } from "@/lib/lang";
import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { addMonths, toDate, fmtMonth, monthStart, today } from "@/lib/dates";
import { inr } from "@/lib/money";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { maintenanceOf, monthTitle } from "@/server/collections";
import { params, type SP } from "@/server/lists";
import { CollectionView } from "@/components/collection-view";
import { currentLang } from "@/server/lang";
import { billTitleL } from "@/lib/lang-dates";
import { ActionButton, FormDialog } from "@/components/form";
import { MonthNav } from "@/components/month-nav";
import { Rows } from "@/components/simple";
import { generateBills, saveRule } from "@/app/actions";
export const metadata: Metadata = { title: "Monthly maintenance" };
export default async function Page({ searchParams }: { searchParams: SP }) {
  const { ctx } = await requireSession("books.view"), q = await params(searchParams), month = q.month() ?? monthStart(today()), id = ctx.buildingId;
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  const [m, b, rate] = await Promise.all([maintenanceOf(id, month), db.building.findUniqueOrThrow({ where: { id } }), db.maintenanceRule.findFirst({ where: { buildingId: id, flatId: null, type: "MAINTENANCE", effectiveFrom: { lte: toDate(month) } }, orderBy: { effectiveFrom: "desc" } })]);
  return <CollectionView T={T} lang={lang} title={billTitleL(lang, monthTitle(month))} data={m} building={b.name} pay={b.paymentInstructions} by={m.rows.find((r) => r.due.gt(0)) ? undefined : null} may={{ receive: can(ctx.role, "payment.record"), refund: false }}
    top={<MonthNav month={month} href={(x) => `/collections/maintenance?month=${x}`} />}
    tools={can(ctx.role, "rates.manage") && <Rows title={T("Change something")}>
      {!m.flats && rate && month <= monthStart(today()) && <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"><span>Nobody has been asked for {fmtMonth(month)} yet.</span><ActionButton action={generateBills} data={{ month: month.slice(0, 7) }}>Start {fmtMonth(month)}</ActionButton></div>}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"><span>{rate ? <>{T("Each flat pays")} <b className="font-semibold">{inr(rate.amount)}</b> a month</> : "No monthly amount is set"}</span><FormDialog label={T("Change amount")} title={T("Change the monthly amount")} description={T("Months already started stay as they are.")} action={saveRule} hidden={{ type: "MAINTENANCE", name: "Maintenance" }} fields={[{ name: "amount", label: "New amount for each flat", type: "money", required: true }, { name: "from", label: "Starting from", type: "month", required: true, value: addMonths(monthStart(today()), 1).slice(0, 7) }]} /></div>
    </Rows>} />;
}
