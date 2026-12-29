"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { chooseBuilding } from "@/app/actions";
import { cn } from "@/lib/cn";
import { useT } from "./lang";

export function BuildingPicker({ current, list }: { current: string; list: { id: string; name: string }[] }) {
  const router = useRouter(), T = useT();
  return <label className="grid gap-1.5"><span className="text-sm font-semibold uppercase tracking-[0.08em] text-mute">{T("Switch building")}</span><select aria-label={T("Switch building")} className="field " value={current} onChange={async (e) => { const fd = new FormData(); fd.set("buildingId", e.target.value); await chooseBuilding(fd); router.push("/"); router.refresh(); }}>{list.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>;
}

type Hit = { group: string; title: string; detail: string; href: string };
export function GlobalSearch() {
  const [q, setQ] = useState(""), [hits, setHits] = useState<Hit[] | null>(null), [open, setOpen] = useState(false), [hi, setHi] = useState(0), router = useRouter(), box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!q.trim()) { setHits(null); return; }
    const c = new AbortController(), t = setTimeout(() => fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: c.signal }).then((r) => (r.ok ? r.json() : [])).then((h) => { setHits(h); setHi(0); }).catch(() => {}), 180);
    return () => { clearTimeout(t); c.abort(); };
  }, [q]);
  useEffect(() => {
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); input.current?.focus(); } };
    document.addEventListener("mousedown", out); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", key); };
  }, []);
  const go = (h: Hit) => { setOpen(false); setQ(""); input.current?.blur(); router.push(h.href); };
  return (
    <div ref={box} className="relative w-full">
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4.5 -translate-y-1/2 text-mute" />
      <input ref={input} type="search" role="combobox" aria-expanded={open && !!hits} aria-controls="search-hits" aria-label="Search" placeholder="Find a flat, name or receipt" className="field pl-10" value={q} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, (hits?.length ?? 1) - 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); } else if (e.key === "Enter" && hits?.[hi]) go(hits[hi]); else if (e.key === "Escape") setOpen(false); }} />
      {open && hits && (
        <div id="search-hits" role="listbox" className="absolute inset-x-0 top-full z-40 mt-1 max-h-[70vh] overflow-y-auto rounded-md border border-rule2 bg-paper py-1 shadow-lg max-sm:fixed max-sm:inset-x-3 max-sm:top-15">
          {hits.map((h, i) => <div key={h.href + i}>{h.group !== hits[i - 1]?.group && <p className="px-3 pt-2 pb-1 text-sm text-mute">{h.group}</p>}<button role="option" aria-selected={i === hi} onClick={() => go(h)} className={cn("block w-full px-3 py-1.5 text-left hover:bg-wash", i === hi && "bg-wash")}><span className="font-medium">{h.title}</span><span className="block truncate text-[0.95rem] text-mute">{h.detail}</span></button></div>)}
          {!hits.length && <p className="px-3 py-3 text-mute">Nothing matches “{q}”.</p>}
        </div>
      )}
    </div>
  );
}
