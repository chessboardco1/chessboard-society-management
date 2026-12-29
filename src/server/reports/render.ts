import PDFDocument from "pdfkit";
import ExcelJS from "exceljs";
import { join } from "node:path";
import { fmtDate, today } from "@/lib/dates";
import { inr, inrShort } from "@/lib/money";
import type { Cell, Column, ReportDoc, Section } from "./doc";

const FONTS = join(process.cwd(), "assets", "fonts");
export const INK = "#1B2A41", MUTE = "#5B6779", RULE = "#D5DAE1", BAND = "#F3F5F8", BLUE = "#1F5FA8", ORANGE = "#C46A1B";
export type Pdf = InstanceType<typeof PDFDocument>;

export function newPdf(o: { landscape?: boolean; title: string; margin?: number }) {
  const d = new PDFDocument({ size: "A4", layout: o.landscape ? "landscape" : "portrait", margin: o.margin ?? 42, bufferPages: true, info: { Title: o.title } });
  for (const [n, f] of [["r", "400Regular"], ["m", "500Medium"], ["s", "600SemiBold"], ["b", "700Bold"]]) d.registerFont(n, join(FONTS, `AnekLatin_${f}.ttf`));
  // Joined letters (fl, fi) are copied and searched as one character in many PDF readers, so they are turned off.
  for (const n of ["r", "m", "s", "b"]) {
    const f = (d.font(n) as unknown as { _font: { font: { layout: (t: string, x?: unknown, ...r: unknown[]) => unknown } } })._font.font, plain = f.layout.bind(f);
    f.layout = (t, x, ...r) => plain(t, { liga: false, clig: false, ...Object.fromEntries((Array.isArray(x) ? x : []).map((k: string) => [k, true])) }, ...r);
  }
  return d.font("r").fillColor(INK);
}
export function toBuffer(d: Pdf): Promise<Buffer> {
  return new Promise((ok, no) => { const c: Buffer[] = []; d.on("data", (x: Buffer) => c.push(x)); d.on("end", () => ok(Buffer.concat(c))); d.on("error", no); d.end(); });
}
/** The next round figure above n, so the chart scale reads ₹0, ₹1L, ₹2L. */
const niceTop = (n: number) => { const p = 10 ** Math.floor(Math.log10(n)); return [1, 2, 4, 5, 6, 8, 10].map((k) => k * p).find((k) => k >= n)!; };
const show = (v: Cell, t?: string) => (v == null || v === "" ? "" : t === "money" ? inr(String(v)) : t === "date" ? fmtDate(String(v)) : String(v));

export async function renderPdf(r: ReportDoc): Promise<Buffer> {
  const d = newPdf({ landscape: r.landscape, title: `${r.building}: ${r.title}, ${r.period}` });
  const L = 42, W = d.page.width - 84, bottom = () => d.page.height - 60;
  const room = (h: number) => { if (d.y + h > bottom()) d.addPage(); };
  d.font("b").fontSize(20).text(r.building, L, 40);
  if (r.address) d.font("r").fontSize(9).fillColor(MUTE).text(r.address, { width: W * 0.7 });
  d.fillColor(INK).font("s").fontSize(13).text(`${r.title}, ${r.period}`, L, d.y + 4);
  d.font("r").fontSize(9).fillColor(MUTE).text(`Prepared on ${fmtDate(today())}`);
  d.moveTo(L, d.y + 6).lineTo(L + W, d.y + 6).lineWidth(1.5).strokeColor(INK).stroke();
  d.y += 14;
  const heading = (t: string, need: number) => { room(need + 26); d.font("s").fontSize(11.5).fillColor(INK).text(t, L, d.y + 6); d.y += 4; };

  for (const s of r.sections) {
    if (s.kind === "facts") {
      heading(s.title, 36);
      const w = Math.min(W, 380);
      for (const x of s.rows) {
        d.font(x.strong ? "s" : "r").fontSize(10);
        const val = x.type === "money" ? inr(x.value, { paise: true }) : x.value, vw = x.type === "money" ? 110 : w * 0.62, h = Math.max(d.heightOfString(val, { width: vw }), d.heightOfString(x.label, { width: w - vw - 8 })) + 5;
        room(h);
        const y = d.y;
        d.fillColor(x.strong ? INK : MUTE).text(x.label, L, y, { width: w - vw - 8 });
        d.fillColor(INK).text(val, L + w - vw, y, { width: vw, align: "right", features: ["tnum"] });
        d.moveTo(L, y + h - 2.5).lineTo(L + w, y + h - 2.5).lineWidth(0.5).strokeColor(RULE).stroke();
        d.y = y + h;
      }
      d.y += 6;
    } else if (s.kind === "table") pdfTable(d, s, L, W, bottom, heading);
    else if (s.kind === "bars") {
      if (!s.rows.length) continue;
      heading(s.title, 30);
      const max = Math.max(...s.rows.map((x) => Number(x.value)), 1), lw = 150, bw = W - lw - 90;
      for (const x of s.rows) {
        room(18);
        const y = d.y, len = Math.max((Math.max(Number(x.value), 0) / max) * bw, 1);
        d.font("r").fontSize(9.5).fillColor(INK).text(x.label, L, y, { width: lw - 8, lineBreak: false, ellipsis: true });
        d.rect(L + lw, y + 1, len, 9).fill(BLUE);
        d.fillColor(INK).text(inr(x.value), L + lw + len + 6, y, { lineBreak: false, features: ["tnum"] });
        d.y = y + 17;
      }
      d.y += 4;
    } else if (s.kind === "compare") {
      if (!s.rows.length) continue;
      heading(s.title, 150);
      const top = d.y + 18, H = 100, max = niceTop(Math.max(...s.rows.flatMap((x) => [x.a, x.b]), 1)), slot = Math.min((W - 40) / s.rows.length, 80), bw = Math.min(20, slot * 0.32), x0 = L + 40;
      [[s.series[0], BLUE], [s.series[1], ORANGE]].forEach(([n, c], i) => { d.rect(L + i * 90, d.y + 2, 8, 8).fill(c); d.font("r").fontSize(9).fillColor(INK).text(n, L + 12 + i * 90, d.y, { lineBreak: false }); d.y = top - 18; });
      for (const f of [0, 0.5, 1]) { const y = top + H - H * f; d.moveTo(x0, y).lineTo(x0 + slot * s.rows.length, y).lineWidth(0.5).strokeColor(RULE).stroke(); d.font("r").fontSize(8).fillColor(MUTE).text(inrShort(max * f), L, y - 5, { width: 36, align: "right", lineBreak: false }); }
      s.rows.forEach((x, i) => {
        const cx = x0 + slot * i + slot / 2;
        for (const [v, c, o] of [[x.a, BLUE, -bw - 1], [x.b, ORANGE, 1]] as const) { const h = Math.max((v / max) * H, 0); if (h > 0) d.rect(cx + o, top + H - h, bw, h).fill(c); }
        d.font("r").fontSize(8).fillColor(MUTE).text(x.label, cx - slot / 2, top + H + 4, { width: slot, align: "center", lineBreak: false });
      });
      d.x = L; d.y = top + H + 20;
    } else { heading(s.title, 30); d.font("r").fontSize(9.5).fillColor(INK).text(s.text, L, d.y, { width: W }); d.y += 6; }
  }
  if (r.signatory) {
    room(96); d.y += 54;
    const y = d.y;
    d.moveTo(L + W - 190, y).lineTo(L + W, y).lineWidth(0.8).strokeColor(INK).stroke();
    d.font("s").fontSize(10).fillColor(INK).text(r.signatory.name ?? "Authorised signatory", L + W - 190, y + 5, { width: 190, align: "center" });
    d.font("r").fontSize(9).fillColor(MUTE).text(r.signatory.title ?? `For ${r.building}`, L + W - 190, d.y, { width: 190, align: "center" });
  }
  footer(d, `${r.building}, ${r.title}, ${r.period}`);
  return toBuffer(d);
}
export function footer(d: Pdf, text: string) {
  const p = d.bufferedPageRange();
  for (let i = 0; i < p.count; i++) {
    d.switchToPage(p.start + i);
    const mb = d.page.margins.bottom; d.page.margins.bottom = 0;
    d.font("r").fontSize(8).fillColor(MUTE).text(text, 42, d.page.height - 34, { width: d.page.width - 180, lineBreak: false });
    d.text(`Page ${i + 1} of ${p.count}`, d.page.width - 142, d.page.height - 34, { width: 100, align: "right", lineBreak: false });
    d.page.margins.bottom = mb;
  }
}
function pdfTable(d: Pdf, s: Extract<Section, { kind: "table" }>, L: number, W: number, bottom: () => number, heading: (t: string, n: number) => void) {
  heading(s.title, 48);
  if (!s.rows.length) { d.font("r").fontSize(10).fillColor(MUTE).text(s.empty ?? "Nothing to show.", L, d.y); d.y += 8; return; }
  const units = s.columns.reduce((t, c) => t + (c.width ?? 1), 0), ws = s.columns.map((c) => ((c.width ?? 1) / units) * W), size = s.columns.length > 8 ? 8 : 9;
  const right = (c: Column) => c.type === "money" || c.type === "int";
  const line = (cells: Cell[], font: string, o: { head?: boolean; band?: boolean; rule?: boolean }) => {
    d.font(font).fontSize(size);
    const txt = cells.map((v, i) => (o.head ? String(v ?? "") : show(v, i === 0 && font === "s" ? undefined : s.columns[i].type)));
    const h = Math.max(...txt.map((t, i) => d.heightOfString(t || " ", { width: ws[i] - 8 }))) + 6;
    if (d.y + h > bottom()) { d.addPage(); if (!o.head) line(s.columns.map((c) => c.label), "s", { head: true, band: true }); d.font(font).fontSize(size); }
    const y = d.y;
    if (o.band) d.rect(L, y, W, h).fill(BAND);
    let x = L;
    txt.forEach((t, i) => { d.fillColor(INK).text(t, x + 4, y + 3, { width: ws[i] - 8, align: right(s.columns[i]) ? "right" : "left", features: right(s.columns[i]) ? ["tnum"] : [] }); x += ws[i]; });
    d.moveTo(L, y + h).lineTo(L + W, y + h).lineWidth(o.rule ? 1 : 0.5).strokeColor(o.rule ? INK : RULE).stroke();
    d.x = L; d.y = y + h;
  };
  line(s.columns.map((c) => c.label), "s", { head: true, band: true });
  for (const r of s.rows) line(r, "r", {});
  if (s.totals) line(s.totals, "s", { rule: true });
  d.y += 10;
}

const RUPEE = '[>=10000000]"₹"##\\,##\\,##\\,##0.00;[>=100000]"₹"##\\,##\\,##0.00;"₹"#,##0.00';
/** In a CSV, text that starts like a formula is marked as text, so a typed-in name can never run in Excel. The .xlsx file stores text as text already. */
const safe = (v: Cell) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export async function renderXlsx(r: ReportDoc): Promise<Buffer> {
  const wb = new ExcelJS.Workbook(); wb.creator = r.building; wb.created = new Date();
  const used = new Set<string>();
  const sheet = (name: string) => { const base = name.replace(/[\\/?*[\]:']/g, " ").slice(0, 28); let n = base, i = 2; while (used.has(n.toLowerCase())) n = `${base} ${i++}`; used.add(n.toLowerCase()); return wb.addWorksheet(n); };
  const title = (ws: ExcelJS.Worksheet) => { ws.addRow([r.building]).font = { bold: true, size: 14 }; ws.addRow([`${r.title}, ${r.period}`]).font = { bold: true }; ws.addRow([`Prepared on ${fmtDate(today())}`]).font = { color: { argb: "FF5B6779" } }; ws.addRow([]); };
  const facts = r.sections.filter((s) => s.kind !== "table");
  if (facts.length) {
    const ws = sheet("Summary"); title(ws); ws.getColumn(1).width = 46; ws.getColumn(2).width = 22; ws.getColumn(3).width = 22;
    for (const s of facts) {
      ws.addRow([s.title]).font = { bold: true, size: 12 };
      if (s.kind === "facts") for (const x of s.rows) { const row = ws.addRow([x.label, x.type === "money" ? Number(x.value) : x.value]); if (x.type === "money") row.getCell(2).numFmt = Number(x.value) < 0 ? '"₹"#,##0.00' : RUPEE; if (x.strong) row.font = { bold: true }; }
      else if (s.kind === "bars") for (const x of s.rows) ws.addRow([x.label, Number(x.value)]).getCell(2).numFmt = RUPEE;
      else if (s.kind === "compare") { ws.addRow(["Month", ...s.series]).font = { bold: true }; for (const x of s.rows) { const row = ws.addRow([x.label, x.a, x.b]); row.getCell(2).numFmt = RUPEE; row.getCell(3).numFmt = RUPEE; } }
      else ws.addRow([s.text]);
      ws.addRow([]);
    }
  }
  for (const s of r.sections) if (s.kind === "table") {
    const ws = sheet(s.title); title(ws);
    const h = ws.addRow(s.columns.map((c) => c.label)); h.font = { bold: true }; h.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8ECF2" } }; });
    const put = (cells: Cell[], bold = false) => { const row = ws.addRow(cells.map((v, i) => (v == null || v === "" ? null : s.columns[i].type === "money" ? Number(v) : s.columns[i].type === "date" && /^\d{4}-/.test(String(v)) ? new Date(`${v}T00:00:00Z`) : v))); s.columns.forEach((c, i) => { if (c.type === "money") row.getCell(i + 1).numFmt = Number(cells[i]) < 0 ? '"₹"#,##0.00' : RUPEE; if (c.type === "date") row.getCell(i + 1).numFmt = "d mmm yyyy"; }); if (bold) row.font = { bold: true }; };
    for (const x of s.rows) put(x); if (s.totals && s.rows.length) put(s.totals, true); if (!s.rows.length) ws.addRow([s.empty ?? "Nothing to show."]);
    s.columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.type === "money" ? 17 : c.type === "date" ? 14 : Math.max(10, Math.round((c.width ?? 1) * 12)); });
    ws.views = [{ state: "frozen", ySplit: 5 }]; ws.pageSetup = { orientation: r.landscape ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function renderCsv(r: ReportDoc): Buffer {
  const q = (v: Cell) => { const s = typeof v === "number" || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)) ? String(v) : String(safe(v) ?? ""); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const out: Cell[][] = [[r.building], [`${r.title}, ${r.period}`], []];
  for (const s of r.sections) {
    out.push([s.title]);
    if (s.kind === "facts") for (const x of s.rows) out.push([x.label, x.value]);
    else if (s.kind === "table") { out.push(s.columns.map((c) => c.label), ...s.rows); if (s.totals && s.rows.length) out.push(s.totals); }
    else if (s.kind === "bars") for (const x of s.rows) out.push([x.label, x.value]);
    else if (s.kind === "compare") { out.push(["Month", ...s.series]); for (const x of s.rows) out.push([x.label, x.a.toFixed(2), x.b.toFixed(2)]); }
    else out.push([s.text]);
    out.push([]);
  }
  return Buffer.from("\uFEFF" + out.map((x) => x.map(q).join(",")).join("\r\n"), "utf8");
}
