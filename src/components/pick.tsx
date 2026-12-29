"use client";
import { cn } from "@/lib/cn";
/** Big either-or buttons: everything is visible, nothing drops down. */
export function Pick<T extends string>({ label, options, value, onChange, cols = 2 }: { label: string; options: { value: T; label: string; note?: string; /** Takes the whole row */ wide?: boolean }[]; value: T | ""; onChange: (v: T) => void; cols?: 1 | 2 | 3 }) {
  return (
    <div role="radiogroup" aria-label={label}><p className="mb-2 text-lg font-medium">{label}</p>
      <div className={cn("grid gap-2", cols === 2 && "grid-cols-2", cols === 3 && "grid-cols-2 sm:grid-cols-3")}>{options.map((o) => { const on = o.value === value; return <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)} className={cn("flex min-h-14 items-center gap-3 rounded-md border px-4 py-2 text-left text-lg leading-snug", o.wide && "col-span-full", on ? "border-navy bg-navy text-white" : "border-rule2 bg-paper hover:border-ink")}><span aria-hidden className={cn("grid size-5 shrink-0 place-items-center rounded-full border-2", on ? "border-white" : "border-rule2")}>{on && <span className="size-2.5 rounded-full bg-white" />}</span><span className="min-w-0 flex-1">{o.label}</span>{o.note && <span className="num font-semibold">{o.note}</span>}</button>; })}</div>
    </div>
  );
}
export function Amount({ value, onChange, inputRef, label = "Amount", name = "amount" }: { value: string; onChange: (v: string) => void; inputRef?: React.Ref<HTMLInputElement>; label?: string; name?: string }) {
  return <label className="block"><span className="mb-2 block text-lg font-medium">{label}</span><span className="relative block"><span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl text-mute">₹</span><input ref={inputRef} name={name} required inputMode="decimal" autoComplete="off" className="field num !h-16 !pl-11 !text-3xl font-semibold" value={value} onChange={(e) => onChange(e.target.value)} /></span></label>;
}
export const plain = (s: string) => s.replace(/\.00$/, "");
export const digits = (s: string) => s.replace(/[₹,\s]/g, "");
export const HOW = [{ value: "CASH", label: "Cash" }, { value: "UPI", label: "UPI" }, { value: "BANK_TRANSFER", label: "Bank transfer" }, { value: "CHEQUE", label: "Cheque" }] as const;
export type How = (typeof HOW)[number]["value"];
