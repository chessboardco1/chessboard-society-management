"use client";
import { useState } from "react";
import { matchLine } from "@/app/actions";
import { Button } from "./ui/button";
import { Trouble, useSubmit } from "./form";
/** Choose which book entry a bank line belongs to. Only entries of the same amount are offered. */
export function MatchPick({ lineId, options }: { lineId: string; options: { id: string; label: string }[] }) {
  const [v, setV] = useState(options.length === 1 ? options[0].id : ""), s = useSubmit(matchLine);
  if (!options.length) return <span className="text-mute">No book entry with this amount</span>;
  return <span className="grid gap-2"><span className="flex gap-2"><select aria-label="Book entry" className="field !h-9 min-w-40" value={v} onChange={(e) => setV(e.target.value)}><option value="">Choose the book entry</option>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select><Button size="sm" variant="outline" disabled={!v || s.pending} onClick={() => { const fd = new FormData(); fd.set("lineId", lineId); fd.set("txnId", v); s.send(fd); }}>Match</Button></span><Trouble {...s} /></span>;
}
