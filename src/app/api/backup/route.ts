import { fmtDateTime } from "@/lib/dates";
import { api, deny, MIME, send } from "@/server/http";
import { audit, db } from "@/server/core";
import { makeBackup } from "@/server/backup";
export const maxDuration = 300;
export const GET = () => api("backup.manage", async ({ ctx }) => {
  // The file holds every building, so the person must be an administrator of each one.
  if ((await db.building.count()) !== (await db.userRole.count({ where: { userId: ctx.userId, role: "SUPER_ADMIN" } }))) return deny(403, "Only someone who manages every building can download the full backup.");
  const b = await makeBackup();
  await db.$transaction((tx) => audit(tx, ctx, { action: "BACKUP", entity: "Building", entityId: ctx.buildingId, summary: `Backup downloaded (${(b.length / 1e6).toFixed(1)} MB)` }));
  return send(b, MIME.zip, `kim-f-backup-${fmtDateTime(new Date()).replace(/[^\w]+/g, "-")}.zip`);
});
