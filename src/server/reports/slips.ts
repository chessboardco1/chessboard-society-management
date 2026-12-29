import { fmtDate, fmtMonth } from "@/lib/dates";
import { inr, inrWords } from "@/lib/money";
import { METHOD, SOURCE } from "@/lib/labels";
import { ZERO, db, sum } from "../core";
import { INK, MUTE, RULE, newPdf, toBuffer, type Pdf } from "./render";

const L = 48, W = 595.28 - 96;
function top(d: Pdf, building: string, address: string | null, title: string, number: string) {
  d.font("b").fontSize(20).fillColor(INK).text(building, L, 46);
  if (address) d.font("r").fontSize(9.5).fillColor(MUTE).text(address, { width: W * 0.62 });
  const y = Math.max(d.y, 74);
  d.font("s").fontSize(13).fillColor(INK).text(title, L, 48, { width: W, align: "right" });
  d.font("r").fontSize(10).fillColor(MUTE).text(number, L, 66, { width: W, align: "right" });
  d.moveTo(L, y + 10).lineTo(L + W, y + 10).lineWidth(1.5).strokeColor(INK).stroke();
  d.y = y + 22;
}
function pair(d: Pdf, label: string, value: string, strong = false) {
  const y = d.y; d.font("r").fontSize(10.5);
  const h = Math.max(d.font(strong ? "s" : "r").heightOfString(value, { width: W - 170 }), 14) + 7;
  d.font("r").fillColor(MUTE).text(label, L, y, { width: 160 });
  d.font(strong ? "s" : "r").fillColor(INK).text(value, L + 170, y, { width: W - 170 });
  d.moveTo(L, y + h - 3).lineTo(L + W, y + h - 3).lineWidth(0.5).strokeColor(RULE).stroke(); d.y = y + h;
}
function rows(d: Pdf, items: [string, string, boolean?][]) {
  for (const [a, b, strong] of items) {
    const y = d.y; d.font(strong ? "s" : "r").fontSize(10.5).fillColor(INK).text(a, L, y, { width: W - 130 }); const h = Math.max(d.y - y, 14) + 6;
    d.text(b, L + W - 120, y, { width: 120, align: "right", features: ["tnum"] });
    d.moveTo(L, y + h - 3).lineTo(L + W, y + h - 3).lineWidth(strong ? 1 : 0.5).strokeColor(strong ? INK : RULE).stroke(); d.y = y + h;
  }
}

export async function receiptPdf(paymentId: string) {
  const p = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { receipt: true, flat: true, building: true, account: true, allocations: { where: { releasedOn: null }, include: { bill: true }, orderBy: { bill: { billDate: "asc" } } } } });
  if (!p.receipt) return null;
  const d = newPdf({ title: `Receipt ${p.receipt.number}` });
  top(d, p.building.name, p.building.address, "Payment receipt", p.receipt.number);
  if (p.status === "REVERSED") { d.font("s").fontSize(12).fillColor("#A32020").text(`This receipt was cancelled on ${fmtDate(p.reversedOn)}. Reason: ${p.reversalReason}`, L, d.y, { width: W }); d.y += 8; }
  d.font("r").fontSize(10.5).fillColor(MUTE).text("Amount received", L, d.y);
  d.font("b").fontSize(26).fillColor(INK).text(inr(p.amount, { paise: true }), L, d.y - 1);
  d.font("r").fontSize(10.5).text(inrWords(p.amount)); d.y += 10;
  pair(d, "Received from", p.payerName, true); pair(d, "Flat", p.flat.number, true); pair(d, "Payment date", fmtDate(p.paymentDate)); pair(d, "Method", METHOD[p.method]);
  if (p.reference) pair(d, "Reference", p.reference);
  pair(d, "Receipt issued", `${fmtDate(new Date(p.receipt.issuedAt.getTime() + 19800000))} by ${p.receipt.issuedBy}`);
  if (p.status === "VERIFIED") {
    d.y += 8; d.font("s").fontSize(11.5).fillColor(INK).text("Used for", L, d.y); d.y += 5;
    const used = sum(p.allocations.map((a) => a.amount)), adv = p.amount.minus(used);
    rows(d, [...p.allocations.map((a) => [`${a.bill.title} (${a.bill.number})`, inr(a.amount, { paise: true })] as [string, string]), ...(adv.gt(0) ? [["Held as advance for future bills", inr(adv, { paise: true })] as [string, string]] : []), ["Total", inr(p.amount, { paise: true }), true]]);
  }
  sign(d, p.building); return { buffer: await toBuffer(d), name: `receipt-${p.receipt.number.replace(/\//g, "-")}.pdf` };
}
/** The same receipt for money from the builder's office, a donor or a deposit. */
export async function otherReceiptPdf(id: string) {
  const r = await db.otherReceipt.findUniqueOrThrow({ where: { id }, include: { flat: true, building: true } }), d = newPdf({ title: `Receipt ${r.number}` });
  top(d, r.building.name, r.building.address, r.source === "DEPOSIT" ? "Deposit receipt" : r.source === "DONATION" ? "Donation receipt" : "Receipt", r.number);
  if (r.cancelledOn) { d.font("s").fontSize(12).fillColor("#A32020").text(`This receipt was cancelled on ${fmtDate(r.cancelledOn)}. Reason: ${r.cancelReason}`, L, d.y, { width: W }); d.y += 8; }
  d.font("r").fontSize(10.5).fillColor(MUTE).text("Amount received", L, d.y);
  d.font("b").fontSize(26).fillColor(INK).text(inr(r.amount, { paise: true }), L, d.y - 1);
  d.font("r").fontSize(10.5).text(inrWords(r.amount)); d.y += 10;
  pair(d, "Received from", r.payer, true); if (r.flat) pair(d, "Flat", r.flat.number, true); pair(d, "For", r.purpose, true); pair(d, "Kind", SOURCE[r.source]); pair(d, "Date", fmtDate(r.receivedOn)); pair(d, "Method", METHOD[r.method]);
  if (r.reference) pair(d, "Reference", r.reference);
  pair(d, "Receipt issued", `${fmtDate(new Date(r.createdAt.getTime() + 19800000))} by ${r.createdBy}`);
  if (r.source === "DEPOSIT" && !r.cancelledOn) pair(d, r.returnedOn ? "Given back" : "Please note", r.returnedOn ? `On ${fmtDate(r.returnedOn)}` : "This is a deposit. The society holds it and will return it.");
  sign(d, r.building); return { buffer: await toBuffer(d), name: `receipt-${r.number.replace(/\//g, "-")}.pdf` };
}
function sign(d: Pdf, b: { name: string; signatoryName: string | null; signatoryTitle: string | null }) {
  const y = d.y + 70;
  d.moveTo(L + W - 190, y).lineTo(L + W, y).lineWidth(0.8).strokeColor(INK).stroke();
  d.font("s").fontSize(10).fillColor(INK).text(b.signatoryName ?? "Authorised signatory", L + W - 190, y + 5, { width: 190, align: "center" });
  d.font("r").fontSize(9).fillColor(MUTE).text(b.signatoryTitle ?? `For ${b.name}`, L + W - 190, d.y, { width: 190, align: "center" });
}

export async function billPdf(billId: string) {
  const b = await db.maintenanceBill.findUniqueOrThrow({ where: { id: billId }, include: { items: true, flat: true, building: true, allocations: { where: { releasedOn: null }, include: { payment: { include: { receipt: true } } } } } });
  const settled = b.allocations.reduce((t, a) => t.plus(a.amount), ZERO), due = b.cancelledOn ? ZERO : b.total.minus(settled);
  const d = newPdf({ title: `Bill ${b.number}` });
  top(d, b.building.name, b.building.address, b.kind === "MONTHLY" ? "Maintenance bill" : "Bill", b.number);
  if (b.cancelledOn) { d.font("s").fontSize(12).fillColor("#A32020").text(`This bill was cancelled on ${fmtDate(b.cancelledOn)}. Reason: ${b.cancelReason}`, L, d.y, { width: W }); d.y += 8; }
  pair(d, "Flat", b.flat.number, true); pair(d, "Owner", b.ownerName, true); pair(d, "Billing month", fmtMonth(b.period)); pair(d, "Bill date", fmtDate(b.billDate)); pair(d, "Due date", fmtDate(b.dueDate), true);
  d.y += 8; d.font("s").fontSize(11.5).fillColor(INK).text("Charges", L, d.y); d.y += 5;
  const payable = b.total.plus(b.prevBalance).minus(b.advanceBefore);
  rows(d, [...b.items.map((i) => [i.label, inr(i.amount, { paise: true })] as [string, string]), ["Total of this bill", inr(b.total, { paise: true }), true],
    ...(b.prevBalance.gt(0) ? [["Outstanding before this bill", inr(b.prevBalance, { paise: true })] as [string, string]] : []), ...(b.advanceBefore.gt(0) ? [["Less advance held", inr(b.advanceBefore.negated(), { paise: true })] as [string, string]] : []),
    [payable.gte(0) ? "Amount payable when billed" : "Advance left when billed", inr(payable.abs(), { paise: true }), true]]);
  d.y += 8; d.font("s").fontSize(11.5).text("Paid towards this bill", L, d.y); d.y += 5;
  rows(d, [...b.allocations.map((a) => [a.payment.receipt ? `Receipt ${a.payment.receipt.number}, ${fmtDate(a.payment.paymentDate)}` : a.payment.kind === "CREDIT_NOTE" ? "Credit note" : "Advance brought forward", inr(a.amount, { paise: true })] as [string, string]), ...(b.allocations.length ? [] : [["Nothing paid so far", inr("0", { paise: true })] as [string, string]]), ["Still to pay on this bill", inr(due, { paise: true }), true]]);
  if (b.building.paymentInstructions) { d.y += 10; d.font("s").fontSize(10.5).text("How to pay", L, d.y); d.font("r").text(b.building.paymentInstructions, { width: W }); }
  return { buffer: await toBuffer(d), name: `bill-${b.number.replace(/\//g, "-")}.pdf` };
}
