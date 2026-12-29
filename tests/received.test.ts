import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { setTodayForTests } from "@/lib/dates";
import { db } from "@/server/core";
import { applyAdvance, generateBills } from "@/server/billing";
import { creditNote, recordPayment, reversePayment } from "@/server/payments";
import { addToCollection, cameIn, collection, collectionBook, collections, createCollection, describeCollection, finishCollection, receiveGift, returnDeposit } from "@/server/collections";
import { cancelOther, giveBack, putInCollection, receiveOther, type OtherInput } from "@/server/received";
import { createExpense, decideExpense, editExpense, reverseExpense } from "@/server/expenses";
import { accountBalances, reverseTxn } from "@/server/funds";
import { monthStatement } from "@/server/reports/statement";
import { collectionReport, LIBRARY } from "@/server/reports/library";
import { otherReceiptPdf } from "@/server/reports/slips";
import { renderPdf, renderXlsx } from "@/server/reports/render";
import { fails, world } from "./helpers";

type W = Awaited<ReturnType<typeof world>>;
after(() => db.$disconnect());
const money = (o: Partial<OtherInput> = {}): OtherInput => ({ source: "BUILDER", amount: "50000", date: "2027-01-05", method: "BANK_TRANSFER", ...o });
/** The list of what came in must always equal the statement. */
const came = async (w: W, m: string) => { const c = await cameIn(w.b.id, m), total = [...c.values()].reduce((s, x) => s + x.toNumber(), 0); assert.equal(total.toFixed(2), (await monthStatement(w.b.id, m)).cash.received.toFixed(2)); return Object.fromEntries([...c].filter(([, v]) => !v.isZero()).map(([k, v]) => [k, v.toFixed(0)])); };
const book = async (w: W, id: string) => { const k = await collectionBook(w.b.id, id), row = [...(await collections(w.b.id)), ...(await collections(w.b.id, true))].find((c) => c.id === id)!; assert.equal(row.left.toFixed(2), k.left.toFixed(2), "the list and the page show the same balance"); return { k, sums: [k.received, k.spent, k.back, k.left].map((d) => d.toFixed(0)) }; };

describe("money that is not from flats", () => {
  let w: W; before(async () => { setTodayForTests("2027-01-05"); w = await world({ rate: "3000", from: "2027-01-01" }); await generateBills(w.admin, "2027-01-01"); });
  it("the builder's office pays for common maintenance: income, with a receipt in the same series", async () => {
    const flat = await recordPayment(w.treasurer, { flatId: w.flat("001"), amount: "3000", date: "2027-01-05", method: "CASH" }), r = await receiveOther(w.treasurer, money({ idempotencyKey: "b1" })), again = await receiveOther(w.treasurer, money({ idempotencyKey: "b1" }));
    assert.equal(r.id, again.id); assert.deepEqual([r.payer, r.purpose], ["Builder office", "Common maintenance"]);
    const no = (s: string) => Number(s.split("/").at(-1)); assert.equal(no(r.receipt), no(flat.receipt) + 1);
    const s = await monthStatement(w.b.id, "2027-01-01"); assert.deepEqual([s.income.other, s.cash.otherCollected, s.cash.collected].map((d) => d.toFixed(0)), ["50000", "50000", "3000"]);
    assert.equal((await w.pos("001")).due, "0.00"); await w.agree();
  });
  it("only the treasurer and administrator can record it, and mistakes in the form are refused", async () => {
    for (const who of [w.auditor, w.owner1]) { await fails(receiveOther(who, money()), /./); await fails(giveBack(who, "x"), /./); await fails(cancelOther(who, "x", "y"), /./); }
    await fails(receiveOther(w.treasurer, money({ amount: "0" })), /./); await fails(receiveOther(w.treasurer, money({ date: "2027-01-06" })), /future/i); await fails(receiveOther(w.treasurer, money({ source: "OTHER" })), /what the money is for/);
    await fails(receiveOther(w.treasurer, money({ source: "DEPOSIT", purpose: "Hall" })), /who gave the deposit/); await fails(receiveOther(w.treasurer, money({ accountId: w.cash })), /cash account/); await fails(receiveOther(w.treasurer, money({ collectionId: "nope" })), /not found/); await fails(receiveOther(w.treasurer, money()), /already saved/);
  });
  it("a deposit is never income, is owed back, and goes back once", async () => {
    const before = (await monthStatement(w.b.id, "2027-01-01")).income.earned.toFixed(2), r = await receiveOther(w.treasurer, money({ source: "DEPOSIT", amount: "10000", method: "CASH", payer: "Contractor", purpose: "Work in 702" })); await w.agree();
    const s = await monthStatement(w.b.id, "2027-01-01"); assert.equal(s.income.earned.toFixed(2), before); assert.equal(s.dues.deposits.toFixed(0), "10000");
    await fails(giveBack(w.treasurer, (await receiveOther(w.treasurer, money({ source: "DONATION", amount: "501", method: "CASH", payer: "A donor" }))).id), /Only a deposit/);
    setTodayForTests("2027-02-10"); await giveBack(w.treasurer, r.id); await fails(giveBack(w.treasurer, r.id), /already given back/); await fails(cancelOther(w.treasurer, r.id, "x"), /already given back/);
    assert.equal((await accountBalances(w.b.id)).find((a) => a.type === "CASH")!.balance.toFixed(0), "3501"); await w.agree(); await w.agree("2027-01-31");
    assert.deepEqual(await came(w, "2027-01-01"), { "January 2027 maintenance": "3000", "Builder office": "50000", Deposits: "10000", Donations: "501" }); assert.deepEqual(await came(w, "2027-02-01"), { "Deposits, given back": "-10000" }); setTodayForTests("2027-01-05");
  });
  it("a cancelled entry leaves the account, and only through its own receipt", async () => {
    const x = await world(), r = await receiveOther(x.treasurer, money({ source: "OTHER", amount: "750", payer: "Bank", purpose: "Bank interest" })), t = await db.financialTransaction.findFirstOrThrow({ where: { otherReceiptId: r.id } });
    assert.deepEqual(await came(x, "2027-01-01"), { "Bank interest": "750" }); await fails(reverseTxn(x.treasurer, t.id, "x"), /from its receipt/); await fails(cancelOther(x.treasurer, r.id, " "), /wrong/);
    await cancelOther(x.treasurer, r.id, "Typed twice"); await fails(cancelOther(x.treasurer, r.id, "again"), /already cancelled/); assert.deepEqual(await came(x, "2027-01-01"), {}); assert.equal((await monthStatement(x.b.id, "2027-01-01")).income.other.toFixed(0), "0"); await x.agree();
    const late = await receiveOther(x.treasurer, money({ amount: "900" })); setTodayForTests("2027-02-10"); await cancelOther(x.treasurer, late.id, "Cheque bounced"); assert.deepEqual([await came(x, "2027-01-01"), await came(x, "2027-02-01")], [{ "Entries corrected later": "900" }, { "Corrected entries": "-900" }]); await x.agree(); setTodayForTests("2027-01-05");
  });
  it("the database itself refuses to change or delete the money", async () => {
    const r = await receiveOther(w.treasurer, money({ amount: "111" })); await assert.rejects(db.otherReceipt.update({ where: { id: r.id }, data: { amount: "999" } })); await assert.rejects(db.otherReceipt.delete({ where: { id: r.id } })); await assert.rejects(db.otherReceipt.update({ where: { id: r.id }, data: { returnedOn: new Date("2027-01-05") } }));
  });
  it("a flat that gives a deposit or donation owes nothing more and nothing less", async () => {
    const was = await w.pos("002"), r = await receiveOther(w.treasurer, money({ source: "DEPOSIT", amount: "2000", flatId: w.flat("002"), purpose: "Shifting" })), now = await w.pos("002"); assert.equal(r.payer, "Owner Two"); assert.deepEqual([now.due, now.adv], [was.due, was.adv]); assert.equal(await db.notification.count({ where: { userId: w.owner2.userId, title: { contains: "2,000" } } }), 1);
  });
});

describe("donations are their own line on the statement", () => {
  it("a donation entered as a flat payment is not money paid ahead", async () => {
    setTodayForTests("2027-01-05"); const x = await world();
    await recordPayment(x.treasurer, { flatId: x.flat("101"), amount: "700", date: "2027-01-05", method: "CASH", notes: "Donation for the garden" });
    await recordPayment(x.treasurer, { flatId: x.flat("101"), amount: "300", date: "2027-01-05", method: "CASH", notes: "Advance" });
    await receiveOther(x.treasurer, money({ source: "DONATION", amount: "1000", method: "CASH", purpose: "Hall" }));
    assert.deepEqual(await came(x, "2027-01-01"), { "Paid ahead by flats": "300", Donations: "1700" }); await x.agree();
  });
});

describe("one page for each collection", () => {
  let w: W, id: string; before(async () => { setTodayForTests("2027-01-05"); w = await world(); id = (await createCollection(w.admin, { title: "Solar installation", type: "REPAIR_FUND", amount: "5000", flatIds: [w.flat("001"), w.flat("002"), w.flat("101")], dueDate: null, budget: "60,000", details: "20 kW" })).id; });
  const spend = async (amount: string, o = {}) => createExpense(w.admin, { date: "2027-01-05", categoryId: await w.cat("Building Maintenance"), description: "Panels", vendorName: "Solar Co", amount, collectionId: id, approveNow: true, paid: { method: "BANK_TRANSFER", date: "2027-01-05" }, ...o });
  it("adds up flats, builder, donations and spending", async () => {
    for (const n of ["001", "002"]) await recordPayment(w.treasurer, { flatId: w.flat(n), billId: (await collection(w.b.id, id))!.rows.find((r) => r.number === n)!.billId, amount: "5000", date: "2027-01-05", method: "UPI", reference: `S${n}` });
    await receiveOther(w.treasurer, money({ amount: "30000", collectionId: id })); await receiveOther(w.treasurer, money({ source: "DONATION", amount: "1000", method: "CASH", collectionId: id })); await spend("25000"); const { k, sums } = await book(w, id);
    assert.deepEqual(sums, ["41000", "25000", "0", "16000"]); assert.deepEqual(k.parts.map((p) => [p.from, p.total.toFixed(0)]), [["FLAT", "10000"], ["BUILDER", "30000"], ["DONATION", "1000"]]); assert.equal(k.list.length, 5);
    // The statement shows donations on their own line, even when given towards a collection.
    assert.deepEqual(await came(w, "2027-01-01"), { "Solar installation": "40000", Donations: "1000" }); await w.agree();
  });
  it("leaves out what is waiting, unpaid, reversed or cancelled, and shows it apart", async () => {
    const wait = await createExpense(w.treasurer, { date: "2027-01-05", categoryId: await w.cat("Painting"), description: "Paint", amount: "700", collectionId: id, paid: { method: "BANK_TRANSFER", date: "2027-01-05" } }), later = await spend("900", { description: "Meter", paid: null }), a = await book(w, id);
    assert.deepEqual(a.sums, ["41000", "25000", "0", "16000"]); assert.deepEqual([a.k.waiting.map((x) => x.id), a.k.unpaid.map((x) => x.id)], [[wait.id], [later.id]]);
    await decideExpense(w.admin, wait.id, "APPROVED"); assert.equal((await book(w, id)).sums[1], "25700"); await reverseExpense(w.admin, wait.id, "Wrong"); assert.equal((await book(w, id)).sums[1], "25000");
    const r = await receiveOther(w.treasurer, money({ amount: "77", collectionId: id })); await cancelOther(w.treasurer, r.id, "Wrong"); const p = await recordPayment(w.treasurer, { flatId: w.flat("101"), amount: "5000", date: "2027-01-05", method: "CASH", billId: (await collection(w.b.id, id))!.rows.find((x) => x.number === "101")!.billId }); assert.equal((await book(w, id)).sums[0], "46000"); await reversePayment(w.treasurer, p.id, "Wrong"); assert.deepEqual((await book(w, id)).sums, ["41000", "25000", "0", "16000"]); await w.agree();
  });
  it("a waiver settles the flat but is not counted as money", async () => {
    await creditNote(w.admin, { flatId: w.flat("101"), amount: "5000", date: "2027-01-05", reason: "Waived" }); await applyAdvance(w.treasurer, w.flat("101")); const c = (await collection(w.b.id, id))!; assert.equal(c.paidFlats, 3); assert.equal((await book(w, id)).sums[0], "41000"); await w.agree();
  });
  it("entries can be moved in and out without touching the money", async () => {
    const e = await spend("400", { collectionId: null, description: "Bolts" }), r = await receiveOther(w.treasurer, money({ amount: "600" })), before = (await accountBalances(w.b.id)).map((a) => a.balance.toFixed(2));
    await putInCollection(w.treasurer, "expense", e.id, id); await putInCollection(w.treasurer, "received", r.id, id); assert.deepEqual((await book(w, id)).sums, ["41600", "25400", "0", "16200"]); await fails(putInCollection(w.auditor, "expense", e.id, null), /./);
    await putInCollection(w.treasurer, "expense", e.id, null); await putInCollection(w.treasurer, "received", r.id, null); assert.deepEqual((await book(w, id)).sums, ["41000", "25000", "0", "16000"]); assert.deepEqual((await accountBalances(w.b.id)).map((a) => a.balance.toFixed(2)), before);
    const d = await createExpense(w.treasurer, { date: "2027-01-05", categoryId: await w.cat("Painting"), description: "Draft", amount: "5", collectionId: id }), at = async () => (await db.expense.findUniqueOrThrow({ where: { id: d.id } })).collectionId, base = { date: "2027-01-05", categoryId: await w.cat("Painting"), description: "Draft 2", amount: "6" };
    await editExpense(w.treasurer, d.id, base); assert.equal(await at(), id); await editExpense(w.treasurer, d.id, { ...base, collectionId: null }); assert.equal(await at(), null);
  });
  it("deposits of a collection show both coming in and going back", async () => {
    const d = (await createCollection(w.admin, { title: "Hall deposit", type: "DEPOSIT", amount: "2000", flatIds: [w.flat("201")], dueDate: null })).id; await addToCollection(w.admin, d, [w.flat("202")]);
    for (const r of (await collection(w.b.id, d))!.rows) await recordPayment(w.treasurer, { flatId: r.flatId, billId: r.billId, amount: "2000", date: "2027-01-05", method: "CASH" });
    await returnDeposit(w.admin, (await collection(w.b.id, d))!.rows[0].billId); const o = await receiveOther(w.treasurer, money({ source: "DEPOSIT", amount: "300", method: "CASH", payer: "Caterer", collectionId: d })); await giveBack(w.treasurer, o.id);
    const { k, sums } = await book(w, d); assert.deepEqual(sums, ["4300", "0", "2300", "2000"]); let bal = 0; for (const e of k.list) { bal += (e.from === "BACK" ? -1 : 1) * e.amount.toNumber(); assert.ok(bal >= 0); } await w.agree();
  });
  it("can spend more than it has, and a finished one takes nothing new", async () => {
    const g = (await createCollection(w.admin, { title: "Garden", type: "OTHER", amount: null, flatIds: "ALL", dueDate: null })).id; await receiveGift(w.treasurer, g, { flatId: w.flat("301"), amount: "500", date: "2027-01-05", method: "CASH" }); const e = await spend("800", { collectionId: g }); assert.deepEqual((await book(w, g)).sums, ["500", "800", "0", "-300"]);
    await fails(describeCollection(w.treasurer, g, { budget: null, details: "x" }), /./); await describeCollection(w.admin, g, { budget: "900", details: "Roses" }); await finishCollection(w.admin, g, false); assert.deepEqual((await book(w, g)).sums, ["500", "800", "0", "-300"]);
    await fails(receiveOther(w.treasurer, money({ amount: "5", collectionId: g })), /finished/); await fails(spend("5", { collectionId: g }), /finished/); await fails(putInCollection(w.treasurer, "expense", e.id, null), /finished/); await w.agree();
  });
  it("prints: everything for the committee, no other flat's name for owners", async () => {
    const full = JSON.stringify(await collectionReport(w.b.id, id, "full")), own = JSON.stringify(await collectionReport(w.b.id, id, "owners")); assert.match(full, /Owner One/); assert.match(full, /Solar Co/); assert.doesNotMatch(own, /Owner One|Owner Two|Flat 00/); assert.match(own, /41000\.00/); assert.equal(await collectionReport((await world()).b.id, id, "full"), null);
    const pdf = await renderPdf((await collectionReport(w.b.id, id, "full"))!), x = await renderXlsx((await collectionReport(w.b.id, id, "owners"))!); assert.equal(pdf.subarray(0, 5).toString(), "%PDF-"); assert.equal(x.subarray(0, 2).toString(), "PK");
    const r = await db.otherReceipt.findFirstOrThrow({ where: { buildingId: w.b.id, source: "DONATION" } }); assert.equal((await otherReceiptPdf(r.id)).buffer.subarray(0, 5).toString(), "%PDF-"); for (const k of ["other-money", "collections", "expenses"]) assert.ok((await LIBRARY[k].run(w.b.id, {})).sections.length);
  });
});
