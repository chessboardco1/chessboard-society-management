import { can } from "@/lib/permissions";
import { api, deny, MIME, send } from "@/server/http";
import { db } from "@/server/core";
import { ownsFlat } from "@/server/payments";
import { otherReceiptPdf } from "@/server/reports/slips";
/** Receipt for money from the builder, a donor or a deposit. A flat's owner may open the ones that flat gave. */
export const GET = (_: Request, c: { params: Promise<{ id: string }> }) => api(null, async ({ ctx }) => {
  const r = await db.otherReceipt.findFirst({ where: { id: (await c.params).id, buildingId: ctx.buildingId } });
  if (!r || !(can(ctx.role, "books.view") || (r.flatId && (await ownsFlat(ctx, r.flatId))))) return deny(404, "Receipt not found.");
  const f = await otherReceiptPdf(r.id);
  return send(f.buffer, MIME.pdf, f.name, true);
});
