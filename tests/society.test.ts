import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { setTodayForTests, monthEnd } from "@/lib/dates";
import { db } from "@/server/core";
import { generateBills, raiseCharge, cancelBill, saveRule, setOpeningBalance } from "@/server/billing";
import { recordPayment, rejectSubmission, reversePayment, submitPayment, verifySubmission } from "@/server/payments";
import { createExpense, decideExpense, editExpense, payExpense, reverseExpense, reverseExpensePayment } from "@/server/expenses";
import { accountBalances, createAccount, importStatement, matchLine, reconciliation, reverseTxn, transfer } from "@/server/funds";
import { receiveOther } from "@/server/received";
import { monthStatement, statement } from "@/server/reports/statement";
import { publishReport, reopenBooks, dailyJob } from "@/server/publish";
import { createUser, saveSettings, updateUser } from "@/server/people";
import { fileFor, storeFile } from "@/server/files";
import { openQuery, replyQuery, documentsFor, addDocument, publishNotice, sendReminders } from "@/server/comms";
import { fails, world } from "./helpers";

type W = Awaited<ReturnType<typeof world>>;
after(() => db.$disconnect());
const bal = async (w: W, id: string) => (await accountBalances(w.b.id)).find((a) => a.id === id)!.balance.toFixed(2);

describe("owner submissions", () => {
  let w: W; before(async () => { setTodayForTests("2027-01-05"); w = await world({ rate: "3000", from: "2027-01-01" }); await generateBills(w.admin, "2027-01-01"); });
  const sub = (ref: string) => ({ flatId: w.flat("001"), amount: "3000", date: "2027-01-05", method: "UPI" as const, reference: ref });
  it("counts nothing until verified, then updates ledger, receipt and funds once", async () => {
    const id = await submitPayment(w.owner1, sub("S1")); assert.equal((await monthStatement(w.b.id, "2027-01-01")).cash.collected.toFixed(2), "0.00"); assert.equal((await w.pos("001")).due, "3000.00");
    assert.ok(await db.notification.count({ where: { userId: w.treasurer.userId, type: "VERIFY" } }));
    const r = await Promise.allSettled([verifySubmission(w.treasurer, id), verifySubmission(w.admin, id)]); assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal((await w.pos("001")).due, "0.00"); assert.equal((await monthStatement(w.b.id, "2027-01-01")).cash.collected.toFixed(2), "3000.00"); assert.equal(await db.receipt.count({ where: { buildingId: w.b.id } }), 1); await w.agree();
  });
  it("rejection needs a reason, changes no balance, and can be sent again", async () => {
    const id = await submitPayment(w.owner1, sub("S2")); await fails(submitPayment(w.owner1, sub("s-2")), /already submitted/); await fails(rejectSubmission(w.treasurer, id, ""), /why/); await rejectSubmission(w.treasurer, id, "Not in bank"); assert.equal((await w.pos("001")).adv, "0.00");
    await fails(verifySubmission(w.treasurer, id), /already reviewed/); await submitPayment(w.owner1, { ...sub("S3"), amount: "2500" }, id); const s = await db.paymentSubmission.findUniqueOrThrow({ where: { id } }); assert.deepEqual([s.status, s.attempt], ["PENDING", 2]); await verifySubmission(w.treasurer, id); assert.equal((await w.pos("001")).adv, "2500.00");
  });
  it("owners cannot submit for, or resubmit from, another flat, nor reuse a recorded reference", async () => {
    await fails(submitPayment(w.owner2, sub("X")), /own flat/); await fails(submitPayment(w.owner1, sub("S1")), /already recorded/); const id = await submitPayment(w.owner1, sub("S9")); await rejectSubmission(w.admin, id, "no"); await fails(submitPayment(w.owner2, { ...sub("S9"), flatId: w.flat("002") }, id), /Only a rejected/);
  });
});

describe("roles", () => {
  let w: W; before(async () => { setTodayForTests("2027-01-05"); w = await world({ rate: "3000", from: "2027-01-01" }); });
  it("blocks everything a role may not do", async () => {
    const no = /does not allow/, pay = { flatId: w.flat("001"), amount: "1", date: "2027-01-05", method: "CASH" as const }, exp = { date: "2027-01-05", categoryId: await w.cat("Water"), description: "x", amount: "1" };
    for (const c of [w.auditor, w.owner1]) { await fails(recordPayment(c, pay), no); await fails(createExpense(c, exp), no); await fails(generateBills(c, "2027-01-01"), no); await fails(transfer(c, { fromId: w.bank, toId: w.cash, amount: "1", date: "2027-01-05" }), no); await fails(createUser(c, { username: "zzz", name: "z", role: "SUPER_ADMIN" }), no); await fails(publishReport(c, "2027-01-01", {}), no); await fails(publishNotice(c, { title: "a", body: "b", category: "General" }), no); await fails(sendReminders(c, []), no); }
    const e = await createExpense(w.treasurer, exp); await fails(decideExpense(w.treasurer, e.id, "APPROVED"), no); await fails(generateBills(w.treasurer, "2027-01-01"), no); await fails(updateUser(w.treasurer, w.treasurer.userId, { role: "SUPER_ADMIN", active: true }), no); await fails(saveRule(w.treasurer, { type: "MAINTENANCE", name: "m", amount: "1", fromMonth: "2027-01-01" }), no);
  });
  it("keeps buildings apart", async () => {
    const x = await world({ rate: "1000", from: "2027-01-01" }); await fails(recordPayment(w.admin, { flatId: x.flat("001"), amount: "1", date: "2027-01-05", method: "CASH" }), /Choose a flat/); await generateBills(x.admin, "2027-01-01"); const b = await db.maintenanceBill.findFirstOrThrow({ where: { buildingId: x.b.id } }); await assert.rejects(cancelBill(w.admin, b.id, "x")); await fails(submitPayment({ ...x.owner1, buildingId: w.b.id }, { flatId: x.flat("001"), amount: "1", date: "2027-01-05", method: "CASH" }), /own flat/);
  });
  it("never leaves the building without an administrator", async () => { await fails(updateUser(w.admin, w.admin.userId, { role: "OWNER", active: true }), /only super administrator/); });
  it("files, documents and queries open only for the right people", async () => {
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2])], "../../proof.png"), proof = (await storeFile(w.owner1, png, "PAYMENT_PROOF", w.flat("001")))!;
    assert.ok(await fileFor(w.owner1, proof)); assert.ok(await fileFor(w.auditor, proof)); assert.equal(await fileFor(w.owner2, proof), null); await fails(storeFile(w.owner1, new File(["<script>"], "a.png"), "PAYMENT_PROOF"), /PDF or a photo/);
    const doc = (await storeFile(w.admin, png, "DOCUMENT"))!; await addDocument(w.admin, { title: "Contract", category: "Vendor contract", visibility: "COMMITTEE", fileId: doc }); assert.equal(await fileFor(w.owner1, doc), null); assert.ok(await fileFor(w.treasurer, doc)); assert.equal((await documentsFor(w.owner1)).length, 0); assert.equal((await documentsFor(w.auditor)).length, 1);
    const q = await openQuery(w.owner1, { flatId: w.flat("001"), subject: "Bill", body: "Why?" }); await fails(replyQuery(w.owner2, q, { body: "x" }), /cannot reply/); await fails(replyQuery(w.auditor, q, { body: "x" }), /cannot reply/); await replyQuery(w.treasurer, q, { body: "Because" }); assert.equal((await db.financialQuery.findUniqueOrThrow({ where: { id: q } })).status, "ANSWERED"); await fails(openQuery(w.owner2, { flatId: w.flat("001"), subject: "a", body: "b" }), /own flat/);
  });
});

describe("expenses", () => {
  let w: W; before(async () => { setTodayForTests("2027-01-10"); w = await world({ opening: "50000", from: "2027-01-01" }); });
  const e = async (o = {}) => ({ date: "2027-01-10", categoryId: await w.cat("Lift Maintenance"), description: "Lift service", amount: "12000", vendorName: "Lift Co", ...o });
  it("approval and payment are separate, and only approved expenses count", async () => {
    const x = await createExpense(w.treasurer, await e({ invoiceNo: "INV-1" })); let s = await monthStatement(w.b.id, "2027-01-01"); assert.equal(s.expenses.incurred.toFixed(2), "0.00"); await fails(payExpense(w.treasurer, x.id, { amount: "12000", date: "2027-01-10", method: "UPI" }), /approved/);
    await decideExpense(w.admin, x.id, "APPROVED"); s = await monthStatement(w.b.id, "2027-01-01"); assert.deepEqual([s.expenses.incurred, s.expenses.paid, s.dues.vendor].map((d) => d.toFixed(2)), ["12000.00", "0.00", "12000.00"]); assert.equal(await bal(w, w.bank), "50000.00");
    await payExpense(w.treasurer, x.id, { amount: "5000", date: "2027-01-10", method: "NEFT" }); s = await monthStatement(w.b.id, "2027-01-01"); assert.equal(s.dues.vendor.toFixed(2), "7000.00"); await fails(payExpense(w.treasurer, x.id, { amount: "7001", date: "2027-01-10", method: "NEFT" }), /Only ₹7,000/); await payExpense(w.treasurer, x.id, { amount: "7000", date: "2027-01-10", method: "NEFT" });
    assert.equal((await db.expense.findUniqueOrThrow({ where: { id: x.id } })).status, "PAID"); assert.equal(await bal(w, w.bank), "38000.00"); await fails(createExpense(w.treasurer, await e({ invoiceNo: "inv-1" })), /already entered/); await w.agree();
  });
  it("money already spent is posted when the expense is approved", async () => {
    const x = await createExpense(w.treasurer, await e({ amount: "1000", paid: { method: "UPI", date: "2027-01-10" } })); assert.equal(await bal(w, w.bank), "38000.00"); await decideExpense(w.admin, x.id, "APPROVED"); assert.equal(await bal(w, w.bank), "37000.00");
    const y = await createExpense(w.admin, await e({ amount: "500", approveNow: true, paid: { method: "UPI", date: "2027-01-10" } })); assert.equal(y.status, "PAID");
  });
  it("cash cannot go below zero", async () => { await fails(createExpense(w.admin, await e({ amount: "10", approveNow: true, paid: { method: "CASH", date: "2027-01-10" } })), /has only ₹0/); });
  it("rejected expenses can be fixed; approved ones only reversed", async () => {
    const x = await createExpense(w.treasurer, await e({ amount: "900" })); await fails(decideExpense(w.admin, x.id, "REJECTED", ""), /reason/); await decideExpense(w.admin, x.id, "REJECTED", "No bill"); await editExpense(w.treasurer, x.id, await e({ amount: "950" })); await decideExpense(w.admin, x.id, "APPROVED"); await fails(editExpense(w.treasurer, x.id, await e({ amount: "1" })), /cannot be edited/); await assert.rejects(db.expense.update({ where: { id: x.id }, data: { amount: 5 } })); await assert.rejects(db.expense.delete({ where: { id: x.id } }));
    const before = await bal(w, w.bank); await payExpense(w.treasurer, x.id, { amount: "950", date: "2027-01-10", method: "UPI" }); const p = await db.expensePayment.findFirstOrThrow({ where: { expenseId: x.id } }); await reverseExpensePayment(w.treasurer, p.id, "Paid twice"); assert.equal(await bal(w, w.bank), before); await payExpense(w.treasurer, x.id, { amount: "950", date: "2027-01-10", method: "UPI" }); await reverseExpense(w.treasurer, x.id, "Refunded"); assert.equal(await bal(w, w.bank), before); await w.agree();
  });
});

describe("bank and cash", () => {
  let w: W; before(async () => { setTodayForTests("2027-01-10"); w = await world({ rate: "3000", from: "2027-01-01", opening: "50000" }); await generateBills(w.admin, "2027-01-01"); });
  it("transfers move money without creating income", async () => {
    await transfer(w.treasurer, { fromId: w.bank, toId: w.cash, amount: "5000", date: "2027-01-10" }); assert.deepEqual([await bal(w, w.bank), await bal(w, w.cash)], ["45000.00", "5000.00"]); await fails(transfer(w.treasurer, { fromId: w.cash, toId: w.bank, amount: "5001", date: "2027-01-10" }), /only ₹5,000/); const s = await monthStatement(w.b.id, "2027-01-01"); assert.equal(s.cash.received.toFixed(2), "0.00"); assert.equal(s.cash.closing.toFixed(2), "50000.00");
    const t = await db.financialTransaction.findFirstOrThrow({ where: { buildingId: w.b.id, type: "TRANSFER_IN" } }); await reverseTxn(w.treasurer, t.id, "Mistake"); assert.deepEqual([await bal(w, w.bank), await bal(w, w.cash)], ["50000.00", "0.00"]); await w.agree();
  });
  it("other income is income but not a flat payment", async () => { await receiveOther(w.treasurer, { source: "OTHER", accountId: w.bank, amount: "750", date: "2027-01-10", method: "BANK_TRANSFER", purpose: "Interest" }); const s = await monthStatement(w.b.id, "2027-01-01"); assert.deepEqual([s.cash.collected, s.cash.otherCollected, s.income.other].map((d) => d.toFixed(2)), ["0.00", "750.00", "750.00"]); });
  it("reconciles a statement: matches, spots what is missing, ignores repeats", async () => {
    await recordPayment(w.treasurer, { flatId: w.flat("001"), amount: "3000", date: "2027-01-08", method: "UPI", reference: "412345678901" }); await recordPayment(w.treasurer, { flatId: w.flat("002"), amount: "3000", date: "2027-01-09", method: "UPI", reference: "412345678902" });
    const lines = [{ date: "2027-01-08", description: "UPI/412345678901/OWNER", amount: "3000" }, { date: "2027-01-10", description: "INT CREDIT", amount: "750" }, { date: "2027-01-10", description: "SMS CHARGES", amount: "-17.70" }];
    const r = await importStatement(w.treasurer, w.bank, lines); assert.deepEqual([r.added, r.matched], [3, 2]); assert.equal((await importStatement(w.treasurer, w.bank, lines)).added, 0);
    const x = await reconciliation(w.b.id, w.bank); assert.equal(x.lines.length, 1); assert.deepEqual(x.open.filter((o) => o.type === "FLAT_COLLECTION").map((o) => o.reference), ["412345678902"]); assert.equal(x.expectedBank.toFixed(2), "53732.30"); await fails(matchLine(w.treasurer, x.lines[0].id, x.open.find((o) => o.type === "FLAT_COLLECTION")!.id), /Amounts differ/);
  });
});

describe("month end", () => {
  it("closes the books, refuses back-dated entries, and reopens with a reason", async () => {
    setTodayForTests("2027-01-20"); const w = await world({ rate: "3000", from: "2027-01-01" }); await generateBills(w.admin, "2027-01-01"); await recordPayment(w.admin, { flatId: w.flat("001"), amount: "3000", date: "2027-01-20", method: "CASH" }); await fails(publishReport(w.admin, "2027-01-01", { closeBooks: true }), /after the month is over/);
    setTodayForTests("2027-02-03"); await publishReport(w.admin, "2027-01-01", { closeBooks: true, notes: "ok" }); await fails(recordPayment(w.admin, { flatId: w.flat("002"), amount: "3000", date: "2027-01-31", method: "CASH" }), /closed up to 31 Jan 2027/); await fails(createExpense(w.admin, { date: "2027-01-31", categoryId: await w.cat("Water"), description: "x", amount: "1" }), /closed/);
    const before = JSON.stringify((await monthStatement(w.b.id, "2027-01-01")).cash); const p = await db.payment.findFirstOrThrow({ where: { buildingId: w.b.id } }); await reversePayment(w.admin, p.id, "Bounced"); assert.equal(JSON.stringify((await monthStatement(w.b.id, "2027-01-01")).cash), before, "a later reversal must not rewrite January"); assert.equal((await monthStatement(w.b.id, "2027-02-01")).cash.collected.toFixed(2), "-3000.00"); assert.equal((await w.pos("001", "2027-01-31")).due, "0.00"); assert.equal((await w.pos("001")).due, "3000.00");
    await reopenBooks(w.admin, "2027-01-01", "Missed entry"); await recordPayment(w.admin, { flatId: w.flat("002"), amount: "3000", date: "2027-01-31", method: "CASH" }); await w.agree("2027-01-31"); await w.agree();
  });
  it("the daily job bills once and reminds at most weekly", async () => {
    setTodayForTests("2027-01-15"); const w = await world({ rate: "3000", from: "2027-01-01" }); await saveSettings(w.admin, { dueDay: 10, lateFeeMode: "NONE", lateFeeValue: "0", lateFeeGraceDays: 0, autoAdjustAdvance: true, autoGenerateBills: true, ownersSeeExpenseBills: true, ownersSeeVendorNames: true });
    const mine = async () => (await dailyJob()).find((x) => x.building === w.b.name)!; const a = await mine(), b = await mine(); assert.deepEqual([a.bills, a.overdueReminders, b.bills, b.overdueReminders], [56, 2, 0, 0]);
  });
});

describe("random year", () => {
  it("the books agree after hundreds of mixed operations, on every month end", async () => {
    let seed = 20270101; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    setTodayForTests("2027-01-01"); const w = await world({ rate: "3000", from: "2027-01-01" }); const upi = await createAccount(w.admin, { name: "UPI", type: "UPI" }); await saveRule(w.admin, { type: "REPAIR_FUND", name: "Repair fund", amount: "150.50", fromMonth: "2027-02-01" });
    const nos = Array.from({ length: 12 }, (_, i) => `${i}0${1 + (i % 4)}`), cats = await db.expenseCategory.findMany({ where: { buildingId: w.b.id } }); await setOpeningBalance(w.admin, { flatId: w.flat(nos[5]), kind: "DUES", amount: "7777.77", date: "2027-01-01" }); await setOpeningBalance(w.admin, { flatId: w.flat(nos[6]), kind: "ADVANCE", amount: "3333.33", date: "2027-01-01" });
    let done = 0; const ends: string[] = [];
    for (let m = 1; m <= 6; m++) {
      const mm = `2027-0${m}`; setTodayForTests(`${mm}-01`); await generateBills(w.admin, `${mm}-01`);
      for (let i = 0; i < 40; i++) {
        const d = `${mm}-${String(1 + Math.floor((i * 27) / 40)).padStart(2, "0")}`; setTodayForTests(d); const f = w.flat(nos[rnd(12)]), amount = `${100 + rnd(6000)}.${10 + rnd(89)}`, k = rnd(12);
        try {
          if (k < 5) await recordPayment(w.treasurer, { flatId: f, amount, date: d, method: (["UPI", "CASH", "NEFT"] as const)[rnd(3)], reference: `R${m}-${i}`, accountId: null, confirmed: true });
          else if (k === 5) { const p = await db.payment.findMany({ where: { buildingId: w.b.id, status: "VERIFIED" }, orderBy: { createdAt: "asc" } }); if (p.length) await reversePayment(w.treasurer, p[rnd(p.length)].id, "test"); }
          else if (k < 8) await createExpense(w.admin, { date: d, categoryId: cats[rnd(cats.length)].id, description: "x", amount, vendorName: `V${rnd(4)}`, approveNow: rnd(4) > 0, paid: rnd(2) ? { method: "UPI", date: d, accountId: w.bank } : null, confirmed: true });
          else if (k === 8) { const e = await db.expense.findMany({ where: { buildingId: w.b.id, status: { in: ["APPROVED", "PAID"] } }, orderBy: { createdAt: "asc" } }); if (e.length) { const x = e[rnd(e.length)]; if (x.status === "APPROVED" && rnd(2)) await payExpense(w.admin, x.id, { amount: x.amount.div(2).toFixed(2), date: d, method: "UPI", accountId: w.bank, confirmed: true }); else await reverseExpense(w.admin, x.id, "test"); } }
          else if (k === 9) await transfer(w.admin, { fromId: [w.bank, w.cash, upi][rnd(3)], toId: [w.bank, w.cash, upi][rnd(3)], amount, date: d, confirmed: true });
          else if (k === 10) await raiseCharge(w.admin, { flatIds: [f], type: "SPECIAL", title: `S${i}`, amount, billDate: d, dueDate: d });
          else { const b = await db.maintenanceBill.findMany({ where: { buildingId: w.b.id, cancelledOn: null, flatId: f }, orderBy: { number: "asc" } }); if (b.length) await cancelBill(w.admin, b[rnd(b.length)].id, "test"); }
          done++;
        } catch (e) { assert.equal((e as Error).constructor.name, "AppError", String((e as Error).message)); }
      }
      ends.push(monthEnd(`${mm}-01`)); setTodayForTests(monthEnd(`${mm}-01`)); await w.agree();
    }
    assert.ok(done > 180, `only ${done} operations ran`); for (const d of ends) await w.agree(d);
    // Months add up to the whole: nothing is lost or counted twice between reports.
    const whole = await statement(w.b.id, "2027-01-01", "2027-06-30"), parts = await Promise.all(ends.map((d) => monthStatement(w.b.id, d))); const add = (g: (s: typeof whole) => { plus: unknown } & { toFixed(n: number): string }) => parts.reduce((t, p) => t + Math.round(Number(g(p).toFixed(2)) * 100), 0);
    for (const g of [(s: typeof whole) => s.cash.collected, (s: typeof whole) => s.cash.paid, (s: typeof whole) => s.income.billed, (s: typeof whole) => s.expenses.incurred, (s: typeof whole) => s.income.surplus]) assert.equal(add(g), Math.round(Number(g(whole).toFixed(2)) * 100));
    for (const p of parts) { assert.ok(p.cash.opening.plus(p.cash.introduced).plus(p.cash.received).minus(p.cash.paid).eq(p.cash.closing)); assert.ok(p.expenses.categories.reduce((t, c) => t.plus(c.total), p.income.expenses.times(0)).eq(p.expenses.incurred)); assert.ok(p.expenses.vendors.reduce((t, v) => t.plus(v.paid), p.income.expenses.times(0)).eq(p.expenses.paid)); }
    for (let i = 1; i < parts.length; i++) assert.ok(parts[i].cash.opening.eq(parts[i - 1].cash.closing));
  });
});
