import { fmtDate } from "@/lib/dates";
import { inr } from "@/lib/money";
import { api, json } from "@/server/http";
import { db, normRef } from "@/server/core";
type Hit = { group: string; title: string; detail: string; href: string };
export const GET = (req: Request) => api("books.view", async ({ ctx }) => {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 60), buildingId = ctx.buildingId;
  if (!q) return json([]);
  const has = { contains: q, mode: "insensitive" as const }, digits = q.replace(/\D/g, ""), norm = normRef(q), padded = /^\d{1,2}$/.test(q) ? q.padStart(3, "0") : q;
  const [flats, pays, subs, vehicles, expenses, others] = await Promise.all([
    db.flat.findMany({ where: { buildingId, OR: [{ number: { startsWith: q } }, { number: padded }, { tenantName: has }, { owners: { some: { endedOn: null, OR: [{ name: has }, { coOwnerName: has }, ...(digits.length >= 4 ? [{ mobile: { contains: digits } }] : [])] } } }, ...(digits.length >= 4 ? [{ tenantMobile: { contains: digits } }] : [])] }, include: { owners: { where: { endedOn: null } } }, orderBy: [{ floor: { number: "asc" } }, { position: "asc" }], take: 8 }),
    db.payment.findMany({ where: { buildingId, OR: [{ receipt: { number: has } }, ...(norm && norm.length >= 3 ? [{ referenceNorm: { contains: norm } }] : [])] }, include: { flat: true, receipt: true }, orderBy: { paymentDate: "desc" }, take: 8 }),
    norm && norm.length >= 3 ? db.paymentSubmission.findMany({ where: { buildingId, status: { not: "VERIFIED" }, reference: has }, include: { flat: true }, take: 4 }) : [],
    norm && norm.length >= 3 ? db.vehicle.findMany({ where: { buildingId, OR: [{ regNorm: { contains: norm } }, { makeModel: has }] }, include: { flat: true }, take: 6 }) : [],
    q.length >= 3 ? db.expense.findMany({ where: { buildingId, OR: [{ number: has }, { invoiceNo: has }, { vendor: { name: has } }, { description: has }] }, include: { vendor: true }, orderBy: { expenseDate: "desc" }, take: 6 }) : [],
    q.length >= 3 ? db.otherReceipt.findMany({ where: { buildingId, OR: [{ number: has }, { payer: has }, { purpose: has }, { reference: has }] }, orderBy: { receivedOn: "desc" }, take: 6 }) : [],
  ]);
  const out: Hit[] = [
    ...flats.map((f) => ({ group: "Flats", title: `Flat ${f.number}`, detail: [f.owners[0]?.name ?? "Owner not recorded", f.owners[0]?.mobile].filter(Boolean).join(", "), href: `/flats/${f.id}` })),
    ...pays.map((p) => ({ group: "Payments", title: `${p.receipt?.number ?? "Credit"}, ${inr(p.amount)}`, detail: `Flat ${p.flat.number}, ${fmtDate(p.paymentDate)}${p.reference ? `, ref ${p.reference}` : ""}${p.status === "REVERSED" ? ", reversed" : ""}`, href: `/payments/${p.id}` })),
    ...subs.map((p) => ({ group: "Payments", title: `${inr(p.amount)}, ${p.status === "PENDING" ? "waiting for verification" : "rejected"}`, detail: `Flat ${p.flat.number}, ref ${p.reference}`, href: "/payments?tab=verify" })),
    ...others.map((r) => ({ group: "Payments", title: `${r.number}, ${inr(r.amount)}`, detail: `${r.payer}, ${r.purpose}${r.cancelledOn ? ", cancelled" : ""}`, href: `/received/${r.id}` })),
    ...expenses.map((e) => ({ group: "Expenses", title: `${e.number}, ${inr(e.amount)}`, detail: [e.vendor?.name, e.description].filter(Boolean).join(", "), href: `/expenses/${e.id}` })),
    ...vehicles.map((v) => ({ group: "Vehicles", title: v.regNo, detail: `${v.makeModel}, flat ${v.flat.number}`, href: `/vehicles/${v.id}` })),
  ];
  return json(out);
});
