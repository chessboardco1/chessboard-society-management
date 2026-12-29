import type { Metadata } from "next";
import { ROLE_LABEL, type RoleName } from "@/lib/permissions";
import { fmtDateTime } from "@/lib/dates";
import { opts } from "@/lib/labels";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { flatOptions } from "@/server/lists";
import { Empty, Page, Scroll, Section, Status } from "@/components/bits";
import { FormDialog } from "@/components/form";
import * as A from "@/app/actions";
export const metadata: Metadata = { title: "People and access" };
const WHAT: Record<RoleName, string> = { SUPER_ADMIN: "Everything: rates, bills, approvals, people, settings, backup", TREASURER: "Payments, expenses, bank and cash, reports. Cannot approve expenses, change rates or manage people", AUDITOR: "Sees and downloads everything about the accounts. Cannot change anything", OWNER: "Own flat only, plus the society's published accounts, notices and documents" };
export default async function Users() {
  const { ctx } = await requireSession("users.manage"), id = ctx.buildingId;
  const [roles, flats, missing] = await Promise.all([db.userRole.findMany({ where: { buildingId: id }, include: { user: { include: { owners: { where: { endedOn: null, flat: { buildingId: id } }, include: { flat: true } } } } } }), flatOptions(id), db.owner.count({ where: { endedOn: null, userId: null, flat: { buildingId: id } } })]);
  const order: RoleName[] = ["SUPER_ADMIN", "TREASURER", "AUDITOR", "OWNER"];
  roles.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role) || a.user.username.localeCompare(b.user.username));
  return (
    <Page title="People and access" actions={<><FormDialog label="Add a person" variant="primary" title="Add a person" description="They get a one-time password and choose their own when they first sign in." action={A.createUser} submit="Create login" fields={[{ name: "name", label: "Name", required: true, half: true }, { name: "username", label: "Login name", required: true, half: true, hint: "Small letters and numbers" }, { name: "role", label: "Role", type: "select", required: true, value: "TREASURER", options: opts(ROLE_LABEL) }, { name: "flatId", label: "Their flat", type: "flat", flats, hint: "Lets them see their own flat's account too" }, { name: "mobile", label: "Mobile", type: "tel", half: true }, { name: "email", label: "Email", type: "email", half: true }]} />{missing > 0 && <FormDialog label={`Create ${missing} owner logins`} title="Create owner logins" description="A login name and a one-time password are made for each recorded owner who has none." action={A.ownerLogins} submit="Create logins" fields={[]} />}</>}>
      <Section title="What each role can do"><dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">{order.map((r) => <div key={r}><dt className="font-semibold">{ROLE_LABEL[r]}</dt><dd className="text-mute">{WHAT[r]}</dd></div>)}</dl></Section>
      <Section flush>{roles.length ? <Scroll><table className="tbl"><thead><tr><th>Person</th><th>Role</th><th>Flat</th><th>Last signed in</th><th /></tr></thead><tbody>{roles.map(({ user: u, role }) => <tr key={u.id}><td><b className="font-semibold">{u.name}</b><span className="block text-sm text-mute">{u.username}</span></td><td>{ROLE_LABEL[role]}{!u.active && <span className="block"><Status tone="due">Blocked</Status></span>}</td><td className="num">{u.owners.map((o) => o.flat.number).join(", ") || <span className="text-mute">None</span>}</td><td>{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : <span className="text-mute">Never</span>}</td><td className="r">{u.id !== ctx.userId && <span className="inline-flex gap-1"><FormDialog label="Access" size="sm" variant="ghost" title={`Access of ${u.name}`} action={A.updateUser} hidden={{ id: u.id }} fields={[{ name: "role", label: "Role", type: "select", required: true, value: role, options: opts(ROLE_LABEL) }, { name: "active", label: "Can sign in", type: "checkbox", checked: u.active }]} /><FormDialog label="Reset password" size="sm" variant="ghost" title={`Reset the password of ${u.name}?`} description="Their present password stops working and you get a one-time password to give them." action={A.resetPassword} submit="Reset password" hidden={{ id: u.id }} fields={[]} /></span>}<FormDialog label="Flat" size="sm" variant="ghost" title={`Link ${u.name} to a flat`} description="The owner's name must be recorded on the flat first." action={A.linkFlat} hidden={{ id: u.id }} fields={[{ name: "flatId", label: "Flat", type: "flat", flats, value: u.owners[0]?.flatId }]} /></td></tr>)}</tbody></table></Scroll> : <Empty>No people yet.</Empty>}</Section>
    </Page>
  );
}
