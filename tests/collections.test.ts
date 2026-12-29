import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { setTodayForTests } from "@/lib/dates";
import { db } from "@/server/core";
import { generateBills, lateFeeCandidates } from "@/server/billing";
import { correctPayment, recordPayment, reversePayment, submitPayment, verifySubmission } from "@/server/payments";
import { addToCollection, cameIn, collection, createCollection, excuse, finishCollection, maintenanceOf, owedItems, receiveGift, returnDeposit } from "@/server/collections";
import { monthStatement } from "@/server/reports/statement";
import { reminderList } from "@/server/comms";
import { quickStart, saveNames } from "@/server/start";
import { fails, world } from "./helpers";

type W = Awaited<ReturnType<typeof world>>;
after(() => db.$disconnect());
const cash = (flatId: string, amount: string, extra = {}) => ({ flatId, amount, date: "2027-01-05", method: "CASH" as const, ...extra });
const make = (w: W, o: Partial<Parameters<typeof createCollection>[1]> = {}) => createCollection(w.admin, { title: "Diwali 2027", type: "FESTIVAL", amount: "500", flatIds: "ALL", dueDate: "2027-01-20", ...o });
const billOf = async (id: string, n: string, w: W) => (await collection(w.b.id, id))!.rows.find((r) => r.flatId === w.flat(n))!;

describe("collections", () => {
  let w: W; before(async () => { setTodayForTests("2027-01-05"); w = await world({ rate: "3000", from: "2027-01-01" }); await generateBills(w.admin, "2027-01-01"); });
  it("asks every flat, shows who paid, and leaves maintenance alone", async () => {
    const { id, flats } = await make(w); assert.equal(flats, 56);
    await fails(make(w), /already there/); await fails(createCollection(w.treasurer, { title: "X", type: "OTHER", amount: "1", flatIds: "ALL", dueDate: null }), /./);
    await fails(make(w, { title: "Y", type: "MAINTENANCE" }), /what it is for/); await fails(make(w, { title: "Z", flatIds: [] }), /at least one/); await fails(make(w, { title: "Q", dueDate: "2027-01-01" }), /passed/);
    const b = await billOf(id, "001", w); await recordPayment(w.treasurer, cash(w.flat("001"), "500", { billId: b.billId }));
    const c = (await collection(w.b.id, id))!, m = await maintenanceOf(w.b.id, "2027-01-01");
    assert.deepEqual([c.paidFlats, c.got.toFixed(2), c.asked.toFixed(2)], [1, "500.00", "28000.00"]); assert.deepEqual([m.paidFlats, m.flats, m.got.toFixed(2)], [0, 56, "0.00"]);
    assert.deepEqual((await owedItems(w.b.id, w.flat("001"))).get(w.flat("001")), [{ billId: m.rows.find((r) => r.flatId === w.flat("001"))!.billId, collectionId: null, title: "January 2027 maintenance", due: "3000.00" }]);
    assert.match((await reminderList(w.b.id)).find((r) => r.number === "002")!.message, /3,500 is pending.*January 2027 maintenance ₹3,000, Diwali 2027 ₹500/); await w.agree();
  });
  it("never spends money paid ahead for maintenance on a festival", async () => {
    await recordPayment(w.treasurer, cash(w.flat("101"), "4500")); // 3000 maintenance, 500 Diwali, 1000 ahead
    const { id } = await make(w, { title: "Painting fund", type: "REPAIR_FUND", amount: "800", dueDate: null }), p = await w.pos("101");
    assert.deepEqual([p.due, p.adv], ["800.00", "1000.00"]); assert.equal((await billOf(id, "101", w)).paid.toFixed(2), "0.00"); await w.agree();
  });
  it("can ask only some flats, add more, and excuse one", async () => {
    const { id } = await make(w, { title: "Club deposit", type: "DEPOSIT", amount: "2000", flatIds: [w.flat("201"), w.flat("202")] });
    assert.equal(await addToCollection(w.admin, id, [w.flat("202"), w.flat("203")]), 1); await fails(addToCollection(w.admin, id, [w.flat("202")]), /already/);
    await excuse(w.admin, (await billOf(id, "203", w)).billId, ""); assert.equal((await collection(w.b.id, id))!.flats, 2); await w.agree();
  });
  it("keeps a deposit out of income and gives it back", async () => {
    const before = (await monthStatement(w.b.id, "2027-01-01")).income.earned.toFixed(2), { id } = await make(w, { title: "Move-in deposit", type: "DEPOSIT", amount: "10000", flatIds: [w.flat("301"), w.flat("302")] });
    assert.equal((await monthStatement(w.b.id, "2027-01-01")).income.earned.toFixed(2), before);
    const a = await billOf(id, "301", w), b = await billOf(id, "302", w); await fails(returnDeposit(w.admin, a.billId), /not paid/);
    await recordPayment(w.treasurer, cash(w.flat("301"), "10000", { billId: a.billId })); await recordPayment(w.treasurer, cash(w.flat("302"), "13500", { billId: b.billId })); await w.agree();
    await fails(returnDeposit(w.treasurer, a.billId), /./); await fails(returnDeposit(w.admin, b.billId), /together with other money/); await returnDeposit(w.admin, a.billId); await fails(returnDeposit(w.admin, a.billId), /./);
    assert.equal((await collection(w.b.id, id))!.rows.length, 1); assert.equal((await w.pos("301")).due, "4300.00"); await w.agree();
  });
  it("takes any amount as a gift, and leaves no dues when it is corrected or reversed", async () => {
    const { id } = await make(w, { title: "Ganesh fund", amount: null }), start = (await w.pos("401")).due; assert.equal((await collection(w.b.id, id))!.rows.length, 0);
    const p = await receiveGift(w.treasurer, id, cash(w.flat("401"), "1100", { idempotencyKey: "g1" })), again = await receiveGift(w.treasurer, id, cash(w.flat("401"), "1100", { idempotencyKey: "g1" }));
    assert.equal(p.id, again.id); assert.equal((await w.pos("401")).due, start); assert.equal((await collection(w.b.id, id))!.got.toFixed(2), "1100.00");
    const fixed = await correctPayment(w.treasurer, p.id, { ...cash(w.flat("402"), "1001"), reason: "Wrong flat" }), c = (await collection(w.b.id, id))!;
    assert.deepEqual([c.rows.length, c.rows[0].number, c.got.toFixed(2)], [1, "402", "1001.00"]); assert.equal((await w.pos("401")).due, start); await w.agree();
    await reversePayment(w.treasurer, fixed.id, "Not received"); assert.equal((await collection(w.b.id, id))!.rows.length, 0); assert.equal((await w.pos("402")).due, start);
    await finishCollection(w.admin, id, false); await fails(receiveGift(w.treasurer, id, cash(w.flat("401"), "5")), /finished/); await w.agree();
  });
  it("a corrected payment stays on the same collection", async () => {
    const { id } = await make(w, { title: "Water tank", type: "OTHER", amount: "700" }), b = await billOf(id, "501", w), p = await recordPayment(w.treasurer, cash(w.flat("501"), "70", { billId: b.billId }));
    await correctPayment(w.treasurer, p.id, { ...cash(w.flat("501"), "700"), reason: "Typed wrong" }); assert.equal((await billOf(id, "501", w)).due.toFixed(2), "0.00"); await w.agree();
  });
  it("puts an owner's payment where the owner said", async () => {
    const { id } = await make(w, { title: "Garden", type: "OTHER", amount: "250" }), b = await billOf(id, "001", w);
    await fails(submitPayment(w.owner1, { flatId: w.flat("001"), amount: "250", date: "2027-01-05", method: "UPI" }), /photo/);
    const s = await submitPayment(w.owner1, { flatId: w.flat("001"), amount: "250", date: "2027-01-05", method: "UPI", reference: "GRD1", billId: b.billId }); await verifySubmission(w.treasurer, s);
    assert.equal((await billOf(id, "001", w)).due.toFixed(2), "0.00"); await w.agree();
  });
  it("adds no late fee to a collection", async () => {
    await db.building.update({ where: { id: w.b.id }, data: { lateFeeMode: "FIXED", lateFeeValue: "100", lateFeeGraceDays: 0 } }); setTodayForTests("2027-02-25");
    assert.ok((await lateFeeCandidates(w.b.id)).every((x) => !x.bill.collectionId)); setTodayForTests("2027-01-05");
  });
});

describe("first day", () => {
  it("three answers make the society ready, and sending them twice changes nothing", async () => {
    setTodayForTests("2027-01-05"); const w = await world(), a = { amount: "3,000", month: "2027-01-01", bank: "5,00,000", cash: "2500" };
    await fails(quickStart(w.treasurer, a), /./); await fails(quickStart(w.admin, { ...a, amount: "0" }), /./); await quickStart(w.admin, a);
    const s = await monthStatement(w.b.id, "2027-01-01"); assert.equal(s.cash.closingCash.toFixed(2), "2500.00"); assert.equal((await maintenanceOf(w.b.id, "2027-01-01")).asked.toFixed(2), "168000.00");
    await quickStart(w.admin, a).catch(() => {}); const t = await monthStatement(w.b.id, "2027-01-01"); assert.equal(t.cash.closing.toFixed(2), s.cash.closing.toFixed(2)); assert.equal((await maintenanceOf(w.b.id, "2027-01-01")).flats, 56); await w.agree();
  });
  it("saves the names list, keeps other details, and names the flat with a mistake", async () => {
    const w = await world(), r = (n: string, name: string, mobile = "", dues = "") => ({ flatId: w.flat(n), name, mobile, dues });
    await db.owner.updateMany({ where: { flatId: w.flat("001") }, data: { coOwnerName: "Second" } });
    assert.equal(await saveNames(w.admin, [r("001", "Owner First", "9876543210"), r("003", "New Person", "", "4500"), r("004", "")]), 2);
    const o = await db.owner.findFirstOrThrow({ where: { flatId: w.flat("001"), endedOn: null } }); assert.deepEqual([o.name, o.coOwnerName], ["Owner First", "Second"]); assert.equal((await w.pos("003")).due, "4500.00");
    await fails(saveNames(w.admin, [r("101", "Fine"), r("102", "Bad", "12")]), /Flat 102/); assert.equal(await db.owner.count({ where: { flatId: w.flat("101") } }), 0); await fails(saveNames(w.admin, [r("103", "", "9876543210")]), /Flat 103: write the name/); await w.agree();
  });
});

describe("what the month's money was for", () => {
  it("adds up to the statement in both months when a deposit goes back later", async () => {
    setTodayForTests("2027-01-05"); const w = await world({ rate: "3000", from: "2027-01-01" }); await generateBills(w.admin, "2027-01-01");
    const list = async (m: string) => { const c = await cameIn(w.b.id, m), total = [...c.values()].reduce((s, x) => s + x.toNumber(), 0); assert.equal(total.toFixed(2), (await monthStatement(w.b.id, m)).cash.received.toFixed(2)); return Object.fromEntries([...c].map(([k, v]) => [k, v.toFixed(0)])); };
    const { id } = await make(w, { title: "Hall deposit", type: "DEPOSIT", amount: "5000", flatIds: [w.flat("301")] }), a = await billOf(id, "301", w);
    await recordPayment(w.treasurer, cash(w.flat("301"), "5000", { billId: a.billId })); await recordPayment(w.treasurer, cash(w.flat("101"), "3500"));
    const wrong = await recordPayment(w.treasurer, cash(w.flat("102"), "3000")); await reversePayment(w.admin, wrong.id, "Typed twice");
    assert.deepEqual(await list("2027-01-01"), { "Hall deposit": "5000", "January 2027 maintenance": "3000", "Paid ahead by flats": "500" });
    const late = await recordPayment(w.treasurer, cash(w.flat("103"), "3000")); setTodayForTests("2027-02-10"); await returnDeposit(w.admin, a.billId); await reversePayment(w.admin, late.id, "Cheque bounced");
    assert.deepEqual(await list("2027-01-01"), { "Hall deposit": "5000", "January 2027 maintenance": "3000", "Paid ahead by flats": "500", "Entries corrected later": "3000" });
    assert.deepEqual(await list("2027-02-01"), { "Hall deposit, given back": "-5000", "Corrected entries": "-3000" });
    const c = (await collection(w.b.id, id))!; assert.deepEqual([c.rows.length, c.returned.length, c.returned[0].number], [0, 1, "301"]); await w.agree();
  });
});
