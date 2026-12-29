import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { setTodayForTests } from "@/lib/dates";
import { inr, inrWords } from "@/lib/money";
import { db } from "@/server/core";
import { applyAdvance, applyLateFees, cancelBill, endRule, generateBills, raiseCharge, saveRule, setOpeningBalance } from "@/server/billing";
import { correctPayment, creditNote, editPaymentDetails, recordPayment, reversePayment } from "@/server/payments";
import { saveSettings, updateFlat } from "@/server/people";
import { ledgerRows } from "@/server/ledger";
import { fails, world } from "./helpers";

type W = Awaited<ReturnType<typeof world>>;
const settings = { dueDay: 10, lateFeeMode: "NONE" as const, lateFeeValue: "0", lateFeeGraceDays: 0, autoAdjustAdvance: true, autoGenerateBills: false, ownersSeeExpenseBills: true, ownersSeeVendorNames: true };
after(() => db.$disconnect());

describe("money format", () => {
  it("groups rupees the Indian way", () => {
    assert.equal(inr("100000"), "₹1,00,000"); assert.equal(inr("168000.00"), "₹1,68,000"); assert.equal(inr("12345678.5"), "₹1,23,45,678.50"); assert.equal(inr("999"), "₹999"); assert.equal(inr("-1500"), "−₹1,500"); assert.equal(inr("0"), "₹0"); assert.equal(inr("-0.00"), "₹0");
    assert.equal(inrWords("100500.50"), "Rupees One Lakh Five Hundred and Fifty Paise Only");
  });
});

describe("flats", () => {
  it("creates exactly the 56 flats 001 to 1304", async () => {
    setTodayForTests("2027-01-05");
    const w = await world();
    const got = (await db.flat.findMany({ where: { buildingId: w.b.id }, include: { floor: true } })).map((f) => `${f.floor.number}:${f.number}`).sort();
    const want = Array.from({ length: 14 }, (_, fl) => [1, 2, 3, 4].map((p) => `${fl}:${fl}0${p}`)).flat().sort();
    assert.equal(got.length, 56); assert.deepEqual(got, want);
    assert.ok(got.includes("0:001") && got.includes("13:1304"));
  });
});

describe("billing, payments and the ledger", () => {
  let w: W;
  before(async () => { setTodayForTests("2027-01-01"); w = await world({ rate: "3000", from: "2027-01-01" }); });

  it("bills all 56 flats in one go: ₹1,68,000", async () => {
    const r = await generateBills(w.admin, "2027-01-01");
    assert.equal(r.created, 56); assert.equal(r.total, "168000.00");
    const bill = await db.maintenanceBill.findFirstOrThrow({ where: { flatId: w.flat("001") } });
    assert.equal(bill.dueDate.toISOString().slice(0, 10), "2027-01-10"); await w.agree();
  });
  it("refuses a second bill for the same flat and month, in the app and in the database", async () => {
    await fails(generateBills(w.admin, "2027-01-01"), /already exist/);
    const b = await db.maintenanceBill.findFirstOrThrow({ where: { flatId: w.flat("001") } });
    await assert.rejects(db.maintenanceBill.create({ data: { ...b, id: "dup", number: "dup" } }));
    assert.equal(await db.maintenanceBill.count({ where: { buildingId: w.b.id } }), 56);
  });
  it("two people pressing Generate together still make one set of bills", async () => {
    setTodayForTests("2027-01-01"); const x = await world({ rate: "1000", from: "2027-01-01" });
    const r = await Promise.allSettled([1, 2, 3].map(() => generateBills(x.admin, "2027-01-01")));
    assert.equal(r.filter((y) => y.status === "fulfilled").length, 1); assert.equal(await db.maintenanceBill.count({ where: { buildingId: x.b.id } }), 56);
  });
  it("refuses a month that has not started, and a month with no rate", async () => {
    await fails(generateBills(w.admin, "2027-02-01"), /not started/); await fails(generateBills(w.admin, "2026-12-01"), /No maintenance rate/);
  });
  it("matches the worked ledger: 3000, paid; 3000, paid 2000, leaves 1000", async () => {
    setTodayForTests("2027-01-05"); await recordPayment(w.treasurer, { flatId: w.flat("001"), amount: "3000", date: "2027-01-05", method: "UPI", reference: "UPI1" });
    assert.deepEqual([(await w.pos("001")).due, (await w.pos("001")).adv], ["0.00", "0.00"]);
    setTodayForTests("2027-02-10"); await generateBills(w.admin, "2027-02-01");
    await recordPayment(w.treasurer, { flatId: w.flat("001"), amount: "2,000", date: "2027-02-10", method: "CASH" });
    const rows = await ledgerRows(w.flat("001"));
    assert.deepEqual(rows.map((r) => [r.date.toISOString().slice(0, 10), +r.debit, +r.credit, +r.balance]), [["2027-01-01", 3000, 0, 3000], ["2027-01-05", 0, 3000, 0], ["2027-02-01", 3000, 0, 3000], ["2027-02-10", 0, 2000, 1000]]);
    assert.equal((await w.pos("001")).due, "1000.00"); await w.agree();
  });
  it("keeps the surplus as advance: 5000 paid against 3000 leaves 2000", async () => {
    const f = w.flat("003"); await recordPayment(w.treasurer, { flatId: f, amount: "3000", date: "2027-02-10", method: "UPI", reference: "A1" });
    const r = await recordPayment(w.treasurer, { flatId: f, amount: "5000", date: "2027-02-10", method: "UPI", reference: "A2" });
    assert.equal(r.advance, "2000.00"); const p = await w.pos("003"); assert.deepEqual([p.due, p.adv], ["0.00", "2000.00"]);
  });
  it("uses the advance when the next bill is generated, not before", async () => {
    setTodayForTests("2027-03-02"); assert.equal((await w.pos("003")).adv, "2000.00");
    await generateBills(w.admin, "2027-03-01"); const p = await w.pos("003");
    assert.deepEqual([p.due, p.adv], ["1000.00", "0.00"]); assert.equal((await w.pos("003", "2027-02-28")).adv, "2000.00"); await w.agree();
  });
  it("one payment covers several months, oldest first", async () => {
    const f = w.flat("004"); await recordPayment(w.treasurer, { flatId: f, amount: "7000", date: "2027-03-02", method: "NEFT", reference: "N1" });
    const bills = await db.maintenanceBill.findMany({ where: { flatId: f }, orderBy: { period: "asc" }, include: { allocations: true } });
    assert.deepEqual(bills.map((b) => b.allocations.reduce((t, a) => t + +a.amount, 0)), [3000, 3000, 1000]); assert.equal((await w.pos("004")).due, "2000.00");
  });
  it("a payment can be put against a chosen month", async () => {
    const f = w.flat("101"), mar = await db.maintenanceBill.findFirstOrThrow({ where: { flatId: f, period: new Date("2027-03-01") } });
    await recordPayment(w.treasurer, { flatId: f, amount: "3000", date: "2027-03-02", method: "UPI", reference: "M1", billId: mar.id });
    assert.equal(+(await db.paymentAllocation.aggregate({ where: { billId: mar.id }, _sum: { amount: true } }))._sum.amount!, 3000);
    await fails(recordPayment(w.treasurer, { flatId: w.flat("102"), amount: "1", date: "2027-03-02", method: "CASH", billId: mar.id }), /does not belong/);
  });
  it("stops duplicate payments", async () => {
    const f = w.flat("103"), p = { flatId: f, amount: "3000", date: "2027-03-02", method: "UPI" as const, reference: "TXN 777-88" };
    await recordPayment(w.treasurer, p); await fails(recordPayment(w.treasurer, { ...p, reference: "txn77788" }), /already recorded/); await fails(recordPayment(w.treasurer, { ...p, reference: "txn77788", confirmed: true }), /already recorded/);
    await fails(recordPayment(w.treasurer, { ...p, flatId: w.flat("104") }), /already used for flat 103/);
    const c = { flatId: f, amount: "500", date: "2027-03-02", method: "CASH" as const }; await recordPayment(w.treasurer, c); await fails(recordPayment(w.treasurer, c), /already has a payment/);
    const k = { ...c, amount: "250", idempotencyKey: `k-${w.tag}` }, twice = await Promise.all([recordPayment(w.treasurer, k), recordPayment(w.treasurer, k)]);
    assert.equal(twice[0].id, twice[1].id); assert.equal(await db.payment.count({ where: { flatId: f } }), 3); await w.agree();
  });
  it("gives every payment its own receipt number, even when saved at the same moment", async () => {
    const rs = await Promise.all(["201", "202", "203", "204"].map((n) => recordPayment(w.treasurer, { flatId: w.flat(n), amount: "3000", date: "2027-03-02", method: "CASH" })));
    assert.equal(new Set(rs.map((r) => r.receipt)).size, 4);
  });
  it("rejects bad amounts and future dates", async () => {
    const p = { flatId: w.flat("001"), date: "2027-03-01", method: "CASH" as const };
    for (const amount of ["0", "-5", "abc", "10.555", "1e99"]) await assert.rejects(recordPayment(w.treasurer, { ...p, amount }));
    await fails(recordPayment(w.treasurer, { ...p, amount: "10", date: "2027-03-03" }), /future/); await fails(recordPayment(w.treasurer, { ...p, amount: "10", method: "UPI", accountId: w.cash }), /cannot go into the cash account/);
  });
  it("reversing a payment brings the dues back and keeps the trail", async () => {
    const r = await recordPayment(w.treasurer, { flatId: w.flat("301"), amount: "9000", date: "2027-03-02", method: "CHEQUE", reference: "CH1" }); assert.equal((await w.pos("301")).due, "0.00");
    await fails(reversePayment(w.treasurer, r.id, " "), /reason/); await reversePayment(w.treasurer, r.id, "Cheque bounced"); assert.equal((await w.pos("301")).due, "9000.00");
    await fails(reversePayment(w.treasurer, r.id, "again"), /already reversed/); assert.equal((await ledgerRows(w.flat("301"))).length, 5);
    const a = await db.auditLog.findFirstOrThrow({ where: { entityId: r.id, action: "REVERSE" } }); assert.equal(a.reason, "Cheque bounced"); await w.agree();
  });
  it("correcting a payment reverses it and records the right one", async () => {
    const r = await recordPayment(w.treasurer, { flatId: w.flat("302"), amount: "300", date: "2027-03-02", method: "UPI", reference: "C1" });
    const n = await correctPayment(w.treasurer, r.id, { flatId: w.flat("302"), amount: "3000", date: "2027-03-02", method: "UPI", reference: "C1", reason: "Typed 300" });
    assert.notEqual(n.receipt, r.receipt); assert.equal((await w.pos("302")).due, "6000.00"); await w.agree();
    await editPaymentDetails(w.treasurer, n.id, { reference: "C1X", notes: "checked", reason: "Typo in reference" });
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: n.id, action: "UPDATE" } }); assert.deepEqual([(log.before as Record<string, string>).reference, (log.after as Record<string, string>).reference], ["C1", "C1X"]);
  });
  it("the database itself refuses to alter or delete verified money records", async () => {
    const p = await db.payment.findFirstOrThrow({ where: { buildingId: w.b.id } });
    await assert.rejects(db.payment.update({ where: { id: p.id }, data: { amount: 1 } })); await assert.rejects(db.payment.delete({ where: { id: p.id } }));
    const l = await db.ledgerEntry.findFirstOrThrow({ where: { buildingId: w.b.id } }); await assert.rejects(db.ledgerEntry.update({ where: { id: l.id }, data: { debit: 1 } })); await assert.rejects(db.ledgerEntry.delete({ where: { id: l.id } }));
    const a = await db.auditLog.findFirstOrThrow({ where: { buildingId: w.b.id } }); await assert.rejects(db.auditLog.delete({ where: { id: a.id } })); await assert.rejects(db.auditLog.update({ where: { id: a.id }, data: { summary: "x" } }));
    const t = await db.financialTransaction.findFirstOrThrow({ where: { buildingId: w.b.id } }); await assert.rejects(db.financialTransaction.delete({ where: { id: t.id } }));
    const al = await db.paymentAllocation.findFirstOrThrow({ where: { releasedOn: null, payment: { buildingId: w.b.id } } }); await assert.rejects(db.paymentAllocation.create({ data: { paymentId: al.paymentId, billId: al.billId, amount: 999999, effectiveOn: new Date("2027-03-02") } }));
  });
  it("cancelling a bill returns its payment as advance, and the month can be billed again", async () => {
    const f = w.flat("201"), b = await db.maintenanceBill.findFirstOrThrow({ where: { flatId: f, period: new Date("2027-01-01") } });
    await cancelBill(w.admin, b.id, "Wrong rate"); const p = await w.pos("201"); assert.deepEqual([p.due, p.adv], ["3000.00", "0.00"]);
    const r = await generateBills(w.admin, "2027-01-01"); assert.equal(r.created, 1); assert.equal((await w.pos("201")).due, "6000.00"); await w.agree();
  });
  it("one-time charges, credit notes, opening balances and other rates", async () => {
    const r = await raiseCharge(w.admin, { flatIds: "ALL", type: "FESTIVAL", title: "Diwali contribution", amount: "500", billDate: "2027-03-02", dueDate: "2027-03-20" }); assert.deepEqual([r.created, r.total], [56, "28000.00"]);
    const before = +(await w.pos("401")).due; await creditNote(w.admin, { flatId: w.flat("401"), amount: "500", date: "2027-03-02", reason: "Waived by committee" }); assert.equal(+(await w.pos("401")).due, before - 500);
    await setOpeningBalance(w.admin, { flatId: w.flat("402"), kind: "DUES", amount: "4500", date: "2027-01-01" }); await setOpeningBalance(w.admin, { flatId: w.flat("403"), kind: "ADVANCE", amount: "1000", date: "2027-01-01" });
    assert.equal((await w.pos("402")).due, "14000.00"); assert.equal((await w.pos("403")).due, "8500.00"); await fails(setOpeningBalance(w.admin, { flatId: w.flat("402"), kind: "ADVANCE", amount: "1", date: "2027-01-01" }), /already has an opening/);
    await w.agree(); await w.agree("2027-01-31"); await w.agree("2027-02-28");
  });
  it("rate changes, flat-specific rates, extra monthly charges and suspended flats", async () => {
    setTodayForTests("2027-04-01");
    await saveRule(w.admin, { type: "MAINTENANCE", name: "Maintenance", amount: "3500", fromMonth: "2027-04-01" }); await saveRule(w.admin, { type: "MAINTENANCE", name: "Maintenance", amount: "4000", fromMonth: "2027-04-01", flatId: w.flat("1301") });
    await saveRule(w.admin, { type: "REPAIR_FUND", name: "Repair fund", amount: "200", fromMonth: "2027-04-01", toMonth: "2027-04-01" }); await updateFlat(w.admin, w.flat("1304"), { occupancy: "VACANT", accountStatus: "SUSPENDED" });
    const r = await generateBills(w.admin, "2027-04-01"); assert.equal(r.created, 55); assert.equal(r.suspended, 1);
    const t = async (n: string, m: string) => +(await db.maintenanceBill.findFirstOrThrow({ where: { flatId: w.flat(n), period: new Date(m), kind: "MONTHLY", cancelledOn: null } })).total;
    assert.deepEqual([await t("1201", "2027-03-01"), await t("1201", "2027-04-01"), await t("1301", "2027-04-01")], [3000, 3700, 4200]);
    setTodayForTests("2027-05-01"); await generateBills(w.admin, "2027-05-01"); assert.equal(await t("1201", "2027-05-01"), 3500);
    const rule = await db.maintenanceRule.findFirstOrThrow({ where: { flatId: w.flat("1301") } }); await endRule(w.admin, rule.id, "2027-05-01"); setTodayForTests("2027-06-01"); await generateBills(w.admin, "2027-06-01"); assert.equal(await t("1301", "2027-06-01"), 3500);
  });
  it("late fees: once per overdue bill, after the grace days", async () => {
    setTodayForTests("2027-01-01"); const x = await world({ rate: "3000", from: "2027-01-01" }); await saveSettings(x.admin, { ...settings, lateFeeMode: "PERCENT", lateFeeValue: "2", lateFeeGraceDays: 5 }); await generateBills(x.admin, "2027-01-01");
    setTodayForTests("2027-01-15"); await fails(applyLateFees(x.admin), /No overdue/); await recordPayment(x.admin, { flatId: x.flat("001"), amount: "3000", date: "2027-01-15", method: "CASH" });
    setTodayForTests("2027-01-16"); const r = await applyLateFees(x.admin); assert.deepEqual([r.created, r.total], [55, "3300.00"]); await fails(applyLateFees(x.admin), /No overdue/); assert.equal((await x.pos("002")).due, "3060.00"); await x.agree();
  });
  it("with automatic adjustment off, the advance waits until it is applied", async () => {
    setTodayForTests("2027-01-01"); const x = await world({ rate: "3000", from: "2027-01-01" }); await saveSettings(x.admin, { ...settings, autoAdjustAdvance: false }); await recordPayment(x.admin, { flatId: x.flat("001"), amount: "4000", date: "2027-01-01", method: "CASH" });
    await generateBills(x.admin, "2027-01-01"); let p = await x.pos("001"); assert.deepEqual([p.due, p.adv], ["3000.00", "4000.00"]); await applyAdvance(x.admin, x.flat("001")); p = await x.pos("001"); assert.deepEqual([p.due, p.adv], ["0.00", "1000.00"]); await x.agree();
  });
});
