import { FOUR_TYPES, opts, TWO_TYPES, VEHICLE_CATEGORY } from "@/lib/labels";
import type { Field } from "./form";
type V = { category?: string | null; vehicleType?: string | null; makeModel?: string | null; regNo?: string | null; colour?: string | null; ownerName?: string | null; notes?: string | null };
const same = (a: string[]) => a.map((x) => ({ value: x, label: x }));
/** The few questions needed for a vehicle: number, kind, make, colour. The kind changes the list of types. */
export function vehicleFields(v: V = {}, withOwner = true): Field[] {
  const cat = v.category ?? "FOUR_WHEELER";
  return [
    { name: "category", label: "Kind", type: "select", required: true, value: cat, options: opts(VEHICLE_CATEGORY), half: true }, { name: "regNo", label: "Registration number", required: true, value: v.regNo ?? "", placeholder: "GJ 05 AB 1234", half: true },
    { name: "makeModel", label: "Make and model", required: true, value: v.makeModel ?? "", placeholder: "For example, Hyundai Creta", half: true }, { name: "colour", label: "Colour", value: v.colour ?? "", half: true },
    { name: "vehicleType", label: "Type", type: "select", required: true, value: v.vehicleType ?? "Car", options: [], optionsBy: { name: "category", map: { FOUR_WHEELER: same(FOUR_TYPES), TWO_WHEELER: same(TWO_TYPES) } }, half: true },
    ...(withOwner ? [{ name: "ownerName", label: "Vehicle owner", value: v.ownerName ?? "", placeholder: "Same as flat owner", half: true }] : []),
  ];
}
