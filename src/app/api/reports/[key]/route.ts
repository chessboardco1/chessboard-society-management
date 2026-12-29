import { isISODate } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { api, deny, MIME, send } from "@/server/http";
import { db } from "@/server/core";
import { ownsFlat } from "@/server/payments";
import { annualReport, collectionReport, ledgerReport, LIBRARY, monthlyReport } from "@/server/reports/library";
import { renderCsv, renderPdf, renderXlsx } from "@/server/reports/render";
/** One address for every report, in PDF, Excel or CSV. Owners get the owners' version of the monthly and annual reports and their own ledger only. */
export const GET = (req: Request, c: { params: Promise<{ key: string }> }) => api(null, async ({ ctx }) => {
  const q = new URL(req.url).searchParams, { key } = await c.params, staff = can(ctx.role, "books.view"), id = ctx.buildingId, full = staff && q.get("audience") !== "owners", d = (k: string) => { const v = q.get(k); return v && isISODate(v) ? v : undefined; };
  const format = (q.get("format") ?? "pdf") as "pdf" | "xlsx" | "csv";
  if (!["pdf", "xlsx", "csv"].includes(format)) return deny(400, "Choose PDF, Excel or CSV.");
  let doc;
  if (key === "monthly") { const m = q.get("month") ?? ""; if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(m)) return deny(400, "Choose a month."); const pub = await db.monthlyReport.findFirst({ where: { buildingId: id, period: new Date(`${m}-01`) }, orderBy: { version: "desc" } }); doc = await monthlyReport(id, `${m}-01`, full ? "full" : "owners", pub?.notes); }
  else if (key === "annual") { const y = Number(q.get("year")); if (!(y >= 2000 && y < 2100 && Number.isInteger(y))) return deny(400, "Choose a year."); doc = await annualReport(id, y, full ? "full" : "owners"); }
  else if (key === "collection") { doc = await collectionReport(id, q.get("id") ?? "", full ? "full" : "owners"); if (!doc) return deny(404, "Not found."); }
  else if (key === "ledger") { const f = q.get("flatId") ?? ""; if (!staff && !(await ownsFlat(ctx, f))) return deny(404, "Not found."); doc = await ledgerReport(id, f, { from: d("from"), to: d("to"), type: q.get("type") ?? undefined }); }
  else { if (!staff || !can(ctx.role, "reports.export")) return deny(403, "Your role does not allow this."); if (!Object.hasOwn(LIBRARY, key)) return deny(404, "There is no such report."); doc = await LIBRARY[key].run(id, { from: d("from"), to: d("to") }); }
  const body = format === "pdf" ? await renderPdf(doc) : format === "xlsx" ? await renderXlsx(doc) : renderCsv(doc);
  return send(body, MIME[format], `${doc.fileName}.${format}`);
});
