import { can } from "@/lib/permissions";
import { api, deny, MIME, send } from "@/server/http";
import { db } from "@/server/core";
import { ownsFlat } from "@/server/payments";
import { receiptPdf } from "@/server/reports/slips";
export const GET = (_: Request, c: { params: Promise<{ id: string }> }) => api(null, async ({ ctx }) => {
  const p = await db.payment.findFirst({ where: { id: (await c.params).id, buildingId: ctx.buildingId }, include: { receipt: true } });
  if (!p?.receipt || !(can(ctx.role, "books.view") || (await ownsFlat(ctx, p.flatId)))) return deny(404, "Receipt not found.");
  const f = await receiptPdf(p.id);
  return f ? send(f.buffer, MIME.pdf, f.name, true) : deny(404, "Receipt not found.");
});
