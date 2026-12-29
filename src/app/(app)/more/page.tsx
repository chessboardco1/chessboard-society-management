import Link from "next/link";
import type { Metadata } from "next";
import { can, ROLE_LABEL } from "@/lib/permissions";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { RowLink, Rows, Simple } from "@/components/simple";
import { BuildingPicker, GlobalSearch } from "@/components/search";
import { signOut } from "@/app/actions";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import { LangSwitch } from "@/components/lang";
export const metadata: Metadata = { title: "Menu" };
type Item = [href: string, title: string, note?: string, count?: number] | false | 0;
export default async function More() {
  const lang = await currentLang(), T = (x: string) => t(lang, x);
  const s = await requireSession(), { role, buildingId, userId } = s.ctx, ok = (p: Parameters<typeof can>[1]) => can(role, p), staff = ok("books.view");
  const [unread, queries, cars] = await Promise.all([db.notification.count({ where: { userId, buildingId, readAt: null } }), ok("queries.answer") ? db.financialQuery.count({ where: { buildingId, status: "OPEN" } }) : 0, ok("vehicles.manage") ? db.vehicleRequest.count({ where: { buildingId, status: "PENDING" } }) : 0]);
  const list = (items: Item[], title?: string) => <Rows title={title && T(title)}>{items.filter((x) => !!x).map((x) => { const [href, t, note, count] = x as Exclude<Item, false | 0>; return <RowLink key={href} href={href} title={T(t)} note={note && T(note)} value={count ? <span className="rounded-md bg-part-w px-2">{count}</span> : undefined} />; })}</Rows>;
  return (
    <Simple title={T("Menu")} sub={`${s.user.name}, ${ROLE_LABEL[role].toLowerCase()}`}>
      <LangSwitch light className="-mt-2 flex flex-wrap gap-2" />
      {staff && <GlobalSearch />}
      {s.buildings.length > 1 && <BuildingPicker current={buildingId} list={s.buildings} />}
      {staff ? <>
        {list([
          ["/notifications", "Messages for me", undefined, unread], s.flats.length > 0 && ["/my", "My own flat"], ok("flats.edit") && ["/names", "Names and mobile numbers"], ["/collections", "All collections", "Also the finished ones"], ["/received", "Builder, donations and deposits", "Money that is not from a flat’s dues"],
          ["/notices", "Notices"], ["/claims", "Owner claims"], ["/donations", "Donations"], ["/vehicles", "Vehicles", undefined, cars], ["/parking", "Parking"], ["/queries", "Questions from owners", undefined, queries], ok("users.manage") && ["/users", "People and passwords", "Give someone a login"], ok("backup.manage") && ["/backup", "Backup", "Keep a safe copy"],
        ])}
        {list([
          ["/reports", "Reports", "PDF and Excel"], ["/payments", "All payments"], ["/expenses", "All expenses"], ["/billing", "Monthly bills"], ["/funds", "Bank and cash book", "Match with the bank statement"], ["/flats", "All flats"], ["/documents", "Documents"], ok("audit.view") && ["/audit", "Change history", "Who changed what"], ok("settings.manage") && ["/settings", "Settings"],
        ], T("For the accountant"))}
      </> : list([["/notifications", "Messages for me", undefined, unread], ["/notices", "Notices"], ["/claims", "Owner claims"], ["/donations", "Donations"], ["/society", "Society account"], ["/collections", "Collections and events", "What came in and what was spent"], s.flats.length > 0 && ["/my/vehicles", "My vehicles"], s.flats.length > 0 && ["/my/queries", "Ask a question"], ["/documents", "Documents"]])}
      <Rows><Link href="/password" className="row text-lg font-medium">{T("Change my password")}</Link><form action={signOut}><button className="row text-lg font-medium">{T("Sign out")}</button></form></Rows>
    </Simple>
  );
}
