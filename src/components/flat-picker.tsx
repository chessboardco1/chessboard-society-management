"use client";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";

export type FlatOption = { id: string; number: string; owner: string | null; due?: string; dueText?: string };

/** Type a flat number or a name; Enter picks the first match. */
export function FlatPicker({ name = "flatId", flats, value, onPick, autoFocus, required }: { name?: string; flats: FlatOption[]; value?: string; onPick?: (f: FlatOption | null) => void; autoFocus?: boolean; required?: boolean }) {
  const [picked, setPicked] = useState(() => flats.find((f) => f.id === value) ?? null);
  const [q, setQ] = useState(picked ? label(picked) : ""), [open, setOpen] = useState(false), [hi, setHi] = useState(0);
  const id = useId(), box = useRef<HTMLDivElement>(null);
  const t = q.trim().toLowerCase();
  // Digits mean a flat number, and an exact number always wins over anything highlighted, so Enter can never pick a lookalike.
  const exact = /^\d+$/.test(t) ? flats.find((f) => f.number === t) ?? flats.find((f) => f.number.replace(/^0+/, "") === t.replace(/^0+/, "") && t.length < 3) : undefined;
  const found = /^\d+$/.test(t) ? flats.filter((f) => f !== exact && f.number.startsWith(t)) : flats.filter((f) => f.number.startsWith(t) || f.owner?.toLowerCase().includes(t));
  const list = picked && q === label(picked) ? flats : exact ? [exact, ...found] : found;
  const pick = (f: FlatOption | null) => { setPicked(f); setQ(f ? label(f) : ""); setOpen(false); onPick?.(f); };
  useEffect(() => { const h = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener("mousedown", h); return () => document.removeEventListener("mousedown", h); }, []);
  return (
    <div ref={box} className="relative">
      <input type="hidden" name={name} value={picked?.id ?? ""} />
      <input className="field" role="combobox" aria-expanded={open} aria-controls={id} aria-label="Flat" autoComplete="off" placeholder="Flat number or owner's name" value={q} autoFocus={autoFocus} required={required}
        onFocus={(e) => { setOpen(true); e.target.select(); }} onChange={(e) => { setQ(e.target.value); setHi(0); setOpen(true); if (picked) { setPicked(null); onPick?.(null); } }}
        onBlur={() => { if (!picked) { if (exact) pick(exact); } }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, list.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if ((e.key === "Enter" || e.key === "Tab") && !picked && t && (exact || list[hi])) { if (e.key === "Enter") e.preventDefault(); pick(list[hi] ?? exact!); }
          else if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); }
        }} />
      {open && (
        <ul id={id} role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-rule2 bg-paper shadow-lg">
          {list.map((f, i) => (
            <li key={f.id} role="option" aria-selected={f.id === picked?.id} onMouseDown={(e) => { e.preventDefault(); pick(f); }} className={cn("flex cursor-pointer items-baseline gap-3 px-3 py-2 hover:bg-wash", i === hi && "bg-wash")}>
              <b className="num w-12 font-semibold">{f.number}</b><span className="flex-1 truncate">{f.owner ?? <span className="text-mute">Owner not recorded</span>}</span>{f.dueText && <span className="num text-sm text-mute">{f.dueText}</span>}
            </li>
          ))}
          {!list.length && <li className="px-3 py-3 text-mute">No flat matches.</li>}
        </ul>
      )}
    </div>
  );
}
const label = (f: FlatOption) => (f.owner ? `${f.number}, ${f.owner}` : f.number);
