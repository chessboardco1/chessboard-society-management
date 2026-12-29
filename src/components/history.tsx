import { fmtDateTime } from "@/lib/dates";
import { db } from "@/server/core";
/** Who changed what on one record. */
export async function History({ buildingId, ids }: { buildingId: string; ids: string[] }) {
  const a = await db.auditLog.findMany({ where: { buildingId, entityId: { in: ids } }, orderBy: { seq: "desc" }, take: 40 });
  return <ul className="divide-y">{a.map((x) => <li key={x.id} className="py-2"><p>{x.summary}</p><p className="text-sm text-mute">{x.userName}, {fmtDateTime(x.at)}{x.reason ? `. Reason: ${x.reason}` : ""}</p></li>)}</ul>;
}
export function Attachment({ id, children }: { id: string; children: React.ReactNode }) { return <a className="link" href={`/api/files/${id}`} target="_blank" rel="noreferrer">{children}</a>; }
