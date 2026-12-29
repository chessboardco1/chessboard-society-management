import { can } from "@/lib/permissions";
import { api, deny, MIME, send } from "@/server/http";
import { db } from "@/server/core";
import { ownsFlat } from "@/server/payments";
import { billPdf } from "@/server/reports/slips";
export const GET = (_: Request, c: { params: Promise<{ id: string }> }) => api(null, async ({ ctx }) => {
  const b = await db.maintenanceBill.findFirst({ where: { id: (await c.params).id, buildingId: ctx.buildingId } });
  if (!b || !(can(ctx.role, "books.view") || (await ownsFlat(ctx, b.flatId)))) return deny(404, "Bill not found.");
  const f = await billPdf(b.id);
  return send(f.buffer, MIME.pdf, f.name, true);
});
