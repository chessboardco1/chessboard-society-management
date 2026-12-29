import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { fmtDate } from "@/lib/dates";
import { REQUEST_STATUS, REQUEST_TYPE, SLOT_OWNERSHIP, VEHICLE_CATEGORY, VEHICLE_STATUS } from "@/lib/labels";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { params, type SP } from "@/server/lists";
import { Empty, Figures, Page, REQUEST_TONE, Section, Status } from "@/components/bits";
import { FormDialog } from "@/components/form";
import { vehicleFields } from "@/components/vehicle-fields";
import { FlatChoice, chooseFlat } from "@/components/flat-choice";
import { vehicleRequest } from "@/app/actions";
export const metadata: Metadata = { title: "My vehicles" };
export default async function MyVehicles({ searchParams }: { searchParams: SP }) {
  const { flats } = await requireSession(), q = await params(searchParams);
  if (!flats.length) redirect("/my");
  const flat = chooseFlat(flats, q.get("flat")), [vs, slots, reqs] = await Promise.all([db.vehicle.findMany({ where: { flatId: flat.id }, include: { allocations: { where: { endedOn: null }, include: { slot: true } } }, orderBy: [{ status: "asc" }, { registeredOn: "desc" }] }), db.parkingAllocation.findMany({ where: { flatId: flat.id, endedOn: null, vehicleId: null }, include: { slot: true } }), db.vehicleRequest.findMany({ where: { flatId: flat.id }, orderBy: { createdAt: "desc" }, take: 20 })]);
  const on = vs.filter((v) => v.status === "ACTIVE"), old = vs.filter((v) => v.status !== "ACTIVE"), mine = on.map((v) => ({ value: v.id, label: `${v.regNo}, ${v.makeModel}` })), doc = { name: "doc", label: "RC book or other proof", type: "file" as const };
  return (
    <Page title="Vehicles" sub={`Flat ${flat.number}. Changes are added after the administrator approves them.`} actions={<><FlatChoice flats={flats} current={flat.id} base="/my/vehicles" /><FormDialog label="Add a vehicle" variant="primary" action={vehicleRequest} submit="Send request" hidden={{ flatId: flat.id, type: "NEW_VEHICLE" }} fields={[...vehicleFields(), doc, { name: "details", label: "Message" }]} />{on.length > 0 && <FormDialog label="Replace a vehicle" action={vehicleRequest} submit="Send request" hidden={{ flatId: flat.id, type: "REPLACE_VEHICLE" }} fields={[{ name: "vehicleId", label: "Vehicle that is going", type: "select", required: true, options: mine }, ...vehicleFields(), doc]} />}<FormDialog label="Ask about parking" title="Parking request" action={vehicleRequest} submit="Send request" hidden={{ flatId: flat.id, type: "PARKING_CHANGE" }} fields={[{ name: "vehicleId", label: "For which vehicle", type: "select", options: mine }, { name: "details", label: "What do you need", type: "textarea", required: true }]} /></>}>
      {on.length || slots.length ? <div className="grid gap-4 md:grid-cols-2">{on.map((v) => <section key={v.id} className="panel p-5"><p className="num inline-block rounded-md border-2 border-ink px-3 py-1 text-xl font-semibold tracking-wide">{v.regNo}</p><p className="mt-2 text-lg">{v.makeModel}{v.colour && `, ${v.colour}`}</p><Figures rows={[{ label: "Kind", value: `${VEHICLE_CATEGORY[v.category]}, ${v.vehicleType}` }, { label: "Parking slot", value: v.allocations[0] ? `${v.allocations[0].slot.number}, ${v.allocations[0].slot.location}` : "None" }, v.allocations[0] ? { label: "Parking is", value: SLOT_OWNERSHIP[v.allocations[0].ownership] } : null]} /></section>)}{slots.map((a) => <section key={a.id} className="panel p-5"><h2>Slot {a.slot.number}</h2><p className="text-mute">{a.slot.location}. {SLOT_OWNERSHIP[a.ownership]}. No vehicle is registered for it.</p></section>)}</div> : <section className="panel"><Empty>No vehicles registered for your flat.</Empty></section>}
      {reqs.length > 0 && <Section title="Your requests" flush><table className="tbl"><tbody>{reqs.map((r) => <tr key={r.id}><td>{REQUEST_TYPE[r.type]}<span className="block text-sm text-mute">{fmtDate(r.createdAt)}</span></td><td>{r.regNo ? `${r.regNo}, ${r.makeModel}` : r.details}{r.adminNote && <span className="block text-sm text-mute">Reply: {r.adminNote}</span>}</td><td><Status tone={REQUEST_TONE[r.status]}>{REQUEST_STATUS[r.status]}</Status></td></tr>)}</tbody></table></Section>}
      {old.length > 0 && <Section title="Earlier vehicles" flush><table className="tbl"><tbody>{old.map((v) => <tr key={v.id}><td>{v.regNo}</td><td>{v.makeModel}</td><td>{VEHICLE_STATUS[v.status]}{v.removedOn && `, ${fmtDate(v.removedOn)}`}</td></tr>)}</tbody></table></Section>}
    </Page>
  );
}
