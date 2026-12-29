"use client";
import { sendReminders } from "@/app/actions";
import { Button } from "./ui/button";
import { Trouble, useSubmit } from "./form";
import { useT } from "./lang";
/** One message in the app to every owner who has a login and dues. */
export function RemindAll({ ids }: { ids: string[] }) {
  const s = useSubmit(sendReminders), T = useT();
  return <div className="grid justify-items-start gap-2"><Button variant="outline" className="h-12" disabled={s.pending} onClick={() => { const fd = new FormData(); for (const i of ids) fd.append("flatIds", i); s.send(fd); }}>{s.pending ? T("Sending…") : T("Remind everyone inside this app")}</Button><p className="text-mute">{T("Reaches only the owners who have a login.")}</p><Trouble {...s} /></div>;
}
