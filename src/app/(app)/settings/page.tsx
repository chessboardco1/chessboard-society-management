import type { Metadata } from "next";
import { Pencil } from "lucide-react";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { Figures, Page, Section } from "@/components/bits";
import { ActionForm, FormDialog } from "@/components/form";
import { createBuilding, renameBuilding, saveSettings } from "@/app/actions";
export const metadata: Metadata = { title: "Settings" };
export default async function SettingsPage() {
  const { ctx, buildings } = await requireSession("settings.manage"), b = await db.building.findUniqueOrThrow({ where: { id: ctx.buildingId }, include: { _count: { select: { flats: true } } } });
  return (
    <Page title="Settings">
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Section title="Bills, late fees and owner access"><ActionForm action={saveSettings} submit="Save settings" fields={[
          { name: "dueDay", label: "Bills are due on day", type: "number", required: true, value: String(b.dueDay), min: "1", max: "28", half: true, hint: "Day of the month, 1 to 28" },
          { name: "lateFeeMode", label: "Late fee", type: "select", required: true, value: b.lateFeeMode, options: [{ value: "NONE", label: "No late fee" }, { value: "FIXED", label: "Fixed amount per bill" }, { value: "PERCENT", label: "Percentage of unpaid amount" }], half: true },
          { name: "lateFeeValue", label: "Late fee amount or percentage", required: true, value: b.lateFeeValue.toString(), half: true, when: { name: "lateFeeMode", is: ["FIXED", "PERCENT"] } }, { name: "lateFeeGraceDays", label: "Days allowed after the due date", type: "number", required: true, value: String(b.lateFeeGraceDays), min: "0", max: "90", half: true, when: { name: "lateFeeMode", is: ["FIXED", "PERCENT"] } },
          { name: "autoAdjustAdvance", label: "Use a flat's advance for new bills by itself", type: "checkbox", checked: b.autoAdjustAdvance }, { name: "autoGenerateBills", label: "Generate bills by itself on the 1st of each month", type: "checkbox", checked: b.autoGenerateBills, hint: "Needs the daily job described in the deployment guide" },
          { name: "ownersSeeExpenseBills", label: "Owners can open expense bills", type: "checkbox", checked: b.ownersSeeExpenseBills }, { name: "ownersSeeVendorNames", label: "Owners can see vendor names", type: "checkbox", checked: b.ownersSeeVendorNames },
          { name: "paymentInstructions", label: "How owners should pay", type: "textarea", value: b.paymentInstructions ?? "", hint: "Shown to owners, on bills and in reminders. For example the UPI ID or bank details" },
          { name: "address", label: "Address", type: "textarea", rows: 2, value: b.address ?? "", hint: "Printed on receipts and reports" }, { name: "signatoryName", label: "Report signed by", value: b.signatoryName ?? "", half: true }, { name: "signatoryTitle", label: "Their position", value: b.signatoryTitle ?? "", placeholder: "Treasurer", half: true },
        ]} /></Section>
        <Section title="Building"><Figures rows={[{ label: "Name", value: b.name }, { label: "Type", value: b.type }, { label: "Floors", value: `${b.totalFloors} (0 to ${b.totalFloors - 1})` }, { label: "Flats on a floor", value: b.flatsPerFloor }, { label: "Flats", value: b._count.flats }, { label: "Number prefix", value: b.code }]} />
          <FormDialog label="Change name" icon={<Pencil />} size="sm" title="Change name" description="The name is printed on bills and reports. The short code, floors and flats are set when the building is created." action={renameBuilding} fields={[{ name: "name", label: "Building name", required: true, value: b.name }]} submit="Save name" />
          <p className="mt-4 mb-2 text-mute">{buildings.length > 1 ? "Switch buildings on the Menu page." : "Another building can be added later. Its accounts stay separate."}</p><FormDialog label="Add a building" action={createBuilding} submit="Create building" description="All its flats are created at once, numbered by floor." fields={[{ name: "name", label: "Building name", required: true }, { name: "code", label: "Short code", required: true, hint: "2 to 5 letters, printed on its bills and receipts", half: true }, { name: "floors", label: "Floors, with ground", type: "number", required: true, min: "1", max: "60", half: true }, { name: "flatsPerFloor", label: "Flats on each floor", type: "number", required: true, min: "1", max: "40", half: true }, { name: "address", label: "Address", type: "textarea", rows: 2 }]} /></Section>
      </div>
    </Page>
  );
}
