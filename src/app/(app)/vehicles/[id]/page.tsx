import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can } from "@/lib/permissions";
import { fmtDate, iso, today } from "@/lib/dates";
import { opts, SLOT_OWNERSHIP, VEHICLE_CATEGORY, VEHICLE_STATUS } from "@/lib/labels";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { freeSlots } from "@/server/lists";
import { Empty, Figures, Page, Section, Status } from "@/components/bits";
import { FormDialog } from "@/components/form";
import { vehicleFields } from "@/components/vehicle-fields";
import * as A from "@/app/actions";
export const metadata: Metadata = { title: "Vehicle" };
export default async function VehiclePage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireSession("vehicles.view"), { id } = await params, may = can(ctx.role, "vehicles.manage"), now = today();
  const v = await db.vehicle.findFirst({ where: { id, buildingId: ctx.buildingId }, include: { flat: true, replacedBy: true, replaces: true, allocations: { include: { slot: true }, orderBy: { startedOn: "desc" } }, events: { orderBy: [{ date: "desc" }, { createdAt: "desc" }] } } });
  if (!v) notFound();
  const slots = may ? await freeSlots(ctx.buildingId) : [], on = v.status === "ACTIVE", cur = v.allocations.find((a) => !a.endedOn);
  return (
    <Page title={v.regNo} sub={<span className="inline-flex flex-wrap items-center gap-x-3">{v.makeModel}, <Link className="link" href={`/flats/${v.flatId}?tab=vehicles`}>flat {v.flat.number}</Link><Status tone={on ? "paid" : "none"}>{VEHICLE_STATUS[v.status]}</Status></span>} actions={may && <>
      {on && <FormDialog label={cur ? "Move to another slot" : "Give a parking slot"} variant="primary" title="Parking slot" action={A.allocateSlot} submit="Save" hidden={{ flatId: v.flatId, vehicleId: v.id }} fields={[{ name: "slotId", label: "Slot", type: "select", required: true, options: slots }, { name: "ownership", label: "Parking is", type: "select", required: true, value: cur?.ownership ?? "SOCIETY_ALLOCATED", options: opts(SLOT_OWNERSHIP), half: true }, { name: "startedOn", label: "From", type: "date", required: true, value: now, max: now, half: true }]} />}
      {on && <FormDialog label="Replace" title={`Replace ${v.regNo}`} description="The old vehicle stays in the history, linked to the new one." action={A.replaceVehicle} submit="Save new vehicle" hidden={{ id }} fields={[...vehicleFields({ category: v.category, vehicleType: v.vehicleType, ownerName: v.ownerName }), { name: "registeredOn", label: "From", type: "date", required: true, value: now, max: now, half: true }, ...(cur ? [{ name: "keepSlot", label: `Keep slot ${cur.slot.number} for the new vehicle`, type: "checkbox" as const, checked: true }] : [])]} />}
      <FormDialog label="Edit" title="Edit vehicle" action={A.editVehicle} hidden={{ id }} fields={[...vehicleFields(v), { name: "registeredOn", label: "Registered on", type: "date", required: true, value: iso(v.registeredOn), max: now, half: true }, { name: "notes", label: "Notes", value: v.notes ?? "", half: true }]} />
      <FormDialog label="Change status" title={`Status of ${v.regNo}`} description={on ? "The vehicle leaves its parking slot. The record is kept." : undefined} action={A.vehicleStatus} hidden={{ id }} fields={[{ name: "status", label: "Status", type: "select", required: true, options: opts(VEHICLE_STATUS).filter((x) => x.value !== v.status && x.value !== "REPLACED"), half: true }, { name: "date", label: "From", type: "date", required: true, value: now, max: now, half: true }, { name: "note", label: "Note" }]} /></>}>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Section title="Details"><Figures rows={[{ label: "Kind", value: `${VEHICLE_CATEGORY[v.category]}, ${v.vehicleType}` }, { label: "Colour", value: v.colour ?? "Not given" }, { label: "Vehicle owner", value: v.ownerName }, { label: "Registered on", value: fmtDate(v.registeredOn) }, v.removedOn ? { label: "Removed on", value: fmtDate(v.removedOn) } : null, v.replacedBy ? { label: "Replaced by", value: <Link className="link" href={`/vehicles/${v.replacedBy.id}`}>{v.replacedBy.regNo}</Link> } : null, v.replaces ? { label: "Replaced", value: <Link className="link" href={`/vehicles/${v.replaces.id}`}>{v.replaces.regNo}</Link> } : null, v.notes ? { label: "Notes", value: <span className="whitespace-normal">{v.notes}</span> } : null]} /></Section>
        <Section title="Parking" flush>{v.allocations.length ? <table className="tbl"><tbody>{v.allocations.map((a) => <tr key={a.id}><td><b className="font-semibold">Slot {a.slot.number}</b><span className="block text-sm text-mute">{a.slot.location}, {SLOT_OWNERSHIP[a.ownership].toLowerCase()}{a.temporary ? ", temporary" : ""}</span></td><td>{fmtDate(a.startedOn)} {a.endedOn ? `to ${fmtDate(a.endedOn)}` : "until now"}{a.endReason && <span className="block text-sm text-mute">{a.endReason}</span>}</td></tr>)}</tbody></table> : <Empty>No parking slot so far.</Empty>}</Section>
      </div>
      <Section title="History"><ul className="divide-y">{v.events.map((e) => <li key={e.id} className="flex gap-4 py-2"><span className="w-28 shrink-0 text-mute">{fmtDate(e.date)}</span><span>{e.detail}<span className="block text-sm text-mute">By {e.createdBy}</span></span></li>)}</ul></Section>
    </Page>
  );
}
