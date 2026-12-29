import { can } from "@/lib/permissions";
import { api, deny, MIME, send } from "@/server/http";
import { template, type ImportKind } from "@/server/imports";
export const GET = (_: Request, c: { params: Promise<{ kind: string }> }) => api("books.view", async ({ ctx }) => {
  const { kind } = await c.params;
  if (!["payments", "owners", "statement"].includes(kind) || !can(ctx.role, kind === "statement" ? "funds.reconcile" : "import.run")) return deny(404, "There is no such template.");
  return send(await template(kind as ImportKind, ctx.buildingId), MIME.xlsx, `${kind}-template.xlsx`);
});
