import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import Link from "next/link";
import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { today } from "@/lib/dates";
import { FLAT_STATUS, OCCUPANCY, type FlatStatus } from "@/lib/labels";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { flatPositions, flatStatus } from "@/server/positions";
import { countStatus, params, windowsOf, type SP } from "@/server/lists";
import { Downloads, Empty, Filters, FlatStatusTag, Money, Page, Scroll, Section } from "@/components/bits";
import { Elevation, Legend } from "@/components/elevation";
import { ImportPanel } from "@/components/import-panel";
import { ownerLogins } from "@/app/actions";
import { FormDialog } from "@/components/form";
export const metadata: Metadata = { title: "Flats and owners" };

export default async function Flats({ searchParams }: { searchParams: SP }) {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  const { ctx } = await requireSession("flats.view"), q = await params(searchParams), id = ctx.buildingId;
  const status = (q.get("status") in FLAT_STATUS ? q.get("status") : undefined) as FlatStatus | undefined, floor = q.get("floor"), occ = q.get("occupancy"), text = q.get("q").toLowerCase();
  const [pos, flats, noLogin] = await Promise.all([flatPositions(id, today()), db.flat.findMany({ where: { buildingId: id }, include: { owners: { where: { endedOn: null } } } }), db.owner.count({ where: { endedOn: null, userId: null, flat: { buildingId: id } } })]);
  const by = new Map(flats.map((f) => [f.id, f])), w = windowsOf(pos), floors = [...new Set(pos.map((p) => p.floor))];
  const rows = pos.filter((p) => { const f = by.get(p.flatId)!, o = f.owners[0]; return (!status || flatStatus(p) === status) && (!floor || String(p.floor) === floor) && (!occ || f.occupancy === occ) && (!text || [p.number, o?.name, o?.coOwnerName, o?.mobile, f.tenantName].some((x) => x?.toLowerCase().includes(text))); });
  return (
    <Page title={T("Flats and owners")} sub={T("{n} flats on {floors} floors", { n: pos.length, floors: floors.length })} actions={<Downloads href="/api/reports/owners" />}>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <Section title={T("Payment status")} sub={T("Choose a status to pick out its flats.")}><Elevation windows={w} filter={status} T={T} /><div className="mt-4"><Legend T={T} counts={countStatus(w)} current={status} href={(s) => (s ? `/flats?status=${s}` : "/flats")} /></div></Section>
        <div className="grid gap-4">
          <Filters clear={status || floor || occ || text ? "/flats" : undefined}>
            <label>{T("Find")}<input name="q" defaultValue={q.get("q")} className="field !w-44" placeholder={T("Name or mobile")} /></label>
            <label>{T("Status")}<select name="status" defaultValue={status ?? ""} className="field"><option value="">{T("All")}</option>{Object.entries(FLAT_STATUS).map(([k, l]) => <option key={k} value={k}>{T(l)}</option>)}</select></label>
            <label>{T("Floor")}<select name="floor" defaultValue={floor} className="field"><option value="">{T("All")}</option>{floors.map((f) => <option key={f} value={f}>{f === 0 ? T("Ground") : f}</option>)}</select></label>
            <label>{T("Occupancy")}<select name="occupancy" defaultValue={occ} className="field"><option value="">{T("All")}</option>{Object.entries(OCCUPANCY).map(([k, l]) => <option key={k} value={k}>{T(l)}</option>)}</select></label>
          </Filters>
          <Section flush>{rows.length ? <Scroll><table className="tbl"><thead><tr><th>{T("Flat")}</th><th>{T("Owner")}</th><th>{T("Status")}</th><th className="r">{T("Due")}</th><th className="r max-sm:hidden">{T("Advance")}</th><th className="max-md:hidden">{T("Occupancy")}</th></tr></thead><tbody>{rows.map((p) => { const f = by.get(p.flatId)!, o = f.owners[0]; return <tr key={p.flatId}><td><Link className="link num font-semibold" href={`/flats/${p.flatId}`}>{p.number}</Link></td><td>{o ? <>{o.name}{o.coOwnerName && <span className="text-mute"> and {o.coOwnerName}</span>}{o.mobile && <span className="num block text-sm text-mute">{o.mobile}</span>}</> : <span className="text-mute">{T("Not recorded")}</span>}</td><td><FlatStatusTag s={flatStatus(p)} T={T} /></td><td className="r"><Money v={p.outstanding} tone="due" /></td><td className="r max-sm:hidden"><Money v={p.advance} tone="adv" /></td><td className="max-md:hidden">{T(OCCUPANCY[f.occupancy])}{f.tenantName && <span className="block text-sm text-mute">{f.tenantName}</span>}{f.accountStatus === "SUSPENDED" && <span className="block text-sm text-due">{T("Account suspended")}</span>}</td></tr>; })}</tbody></table></Scroll> : <Empty>{T("No flat matches these filters.")}</Empty>}</Section>
          {can(ctx.role, "import.run") && <div id="import" className="scroll-mt-20"><ImportPanel kind="owners" title={T("Add all owners from Excel")} text="Download the template, which already lists every flat. Fill in names, mobiles and any opening dues or advance, then upload it. Nothing is saved until you have checked the rows." openingDate={today()} /></div>}
          {can(ctx.role, "users.manage") && noLogin > 0 && <Section title={T("Owner logins")} sub={`${noLogin} recorded owner${noLogin > 1 ? "s have" : " has"} no login yet.`}><FormDialog label={T("Create all missing logins")} title={T("Create owner logins")} description={T("A login name and a one-time password are made for each owner who has none. You can download the list to hand out.")} action={ownerLogins} fields={[]} submit={T("Create logins")} /></Section>}
        </div>
      </div>
    </Page>
  );
}
