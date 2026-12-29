import type { Metadata } from "next";
import { fmtDateTime } from "@/lib/dates";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { Page, Section } from "@/components/bits";
import { Button } from "@/components/ui/button";
export const metadata: Metadata = { title: "Backup" };
export default async function Backup() {
  const { ctx } = await requireSession("backup.manage"), last = await db.auditLog.findFirst({ where: { buildingId: ctx.buildingId, action: "BACKUP" }, orderBy: { seq: "desc" } });
  return <Page title="Backup" sub={last ? `Last downloaded ${fmtDateTime(last.at)} by ${last.userName}` : "No backup has been downloaded yet"}>
    <Section title="Download everything"><div className="max-w-[65ch]"><p className="py-2">One ZIP file with every record and every uploaded bill, proof and document, for all buildings. Keep it on another computer or drive: it holds owners’ names, mobile numbers and payment details, so treat it as private.</p><div className="py-2"><Button asChild><a href="/api/backup" download>Download backup</a></Button></div><p className="text-mute">Take one at least once a month, for example right after closing the books.</p></div></Section>
    <Section title="Restore"><p className="max-w-[65ch] py-2">A backup is restored into a new, empty copy of the system, so it can never overwrite live records. The steps are in the backup guide (docs/BACKUP.md). Everyone signs in with the password they had when the backup was made.</p></Section>
  </Page>;
}
