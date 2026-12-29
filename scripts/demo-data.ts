// Fills kimf_demo with invented records through the same functions the app uses. Run it with: npm run demo:reset
import { writeFileSync } from "node:fs";
import PDFDocument from "pdfkit";
import { db, type Ctx } from "@/server/core";
import { createBuildingIn, createUser, saveOwner, saveSettings, updateFlat } from "@/server/people";
import { hashPassword, tempPassword } from "@/server/passwords";
import { createAccount, importStatement, transfer } from "@/server/funds";
import { receiveOther } from "@/server/received";
import { generateBills, raiseCharge, saveRule, setOpeningBalance } from "@/server/billing";
import { collection, createCollection, receiveGift } from "@/server/collections";
import { recordPayment, reversePayment, submitPayment } from "@/server/payments";
import { createExpense, decideExpense, payExpense } from "@/server/expenses";
import { addVehicle, allocateSlot, createSlots, openDispute, submitVehicleRequest } from "@/server/vehicles";
import { addDocument, openQuery, publishNotice } from "@/server/comms";
import { publishReport } from "@/server/publish";
import { storeFile } from "@/server/files";
import { integrity } from "@/server/reports/statement";
import { addDays, addMonths, monthStart, today } from "@/lib/dates";
import type { RoleName } from "@/lib/permissions";

if (!new URL(process.env.DATABASE_URL!).pathname.startsWith("/kimf_demo")) throw new Error("Sample records may only go into kimf_demo.");
const now = today(), m0 = monthStart(now), first = addMonths(m0, -6);
const b = await db.$transaction((tx) => createBuildingIn(tx, { name: "Kim F (practice)", code: "KFP", floors: 14, flatsPerFloor: 4 }), { timeout: 60_000 });
const admin: Ctx = { userId: "boot", userName: "Practice Admin", role: "SUPER_ADMIN", buildingId: b.id }, logins: string[] = [];
const person = async (username: string, name: string, role: RoleName, flatId?: string): Promise<Ctx> => { const u = await createUser(admin, { username, name, role, flatId }), pw = tempPassword(); await db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(pw), mustChangePassword: false } }); logins.push(`${username}\t${pw}`); return { userId: u.id, userName: name, role, buildingId: b.id }; };
admin.userId = (await person("admin", "Practice Admin", "SUPER_ADMIN")).userId;
const tr = await person("treasurer", "Practice Treasurer", "TREASURER"); await person("auditor", "Practice Auditor", "AUDITOR");
await saveSettings(admin, { address: "Practice address, not the real one", dueDay: 10, lateFeeMode: "FIXED", lateFeeValue: "100", lateFeeGraceDays: 5, autoAdjustAdvance: true, autoGenerateBills: false, ownersSeeExpenseBills: true, ownersSeeVendorNames: true, signatoryName: "Practice Treasurer", signatoryTitle: "Treasurer", paymentInstructions: "Practice copy: no real payment details here." });
const bank = await createAccount(admin, { name: "Society bank account", type: "BANK", bankName: "Sample Bank", last4: "0000", isDefault: true, openingBalance: "245000", openingDate: first });
const cash = (await db.bankAccount.findFirstOrThrow({ where: { buildingId: b.id, type: "CASH" } })).id;
await saveRule(admin, { type: "MAINTENANCE", name: "Maintenance", amount: "3000", fromMonth: first });
await saveRule(admin, { type: "REPAIR_FUND", name: "Repair fund", amount: "250", fromMonth: addMonths(m0, -2) });
const flats = await db.flat.findMany({ where: { buildingId: b.id }, orderBy: [{ floor: { number: "asc" } }, { position: "asc" }] }), id = (n: string) => flats.find((f) => f.number === n)!.id;
for (const [i, f] of flats.entries()) {
  if (f.number !== "1304") await saveOwner(admin, f.id, { name: `Sample Owner ${f.number}`, mobile: `90000${String(10000 + i)}`, ownedSince: "2024-04-01" });
  if (i % 9 === 4) await updateFlat(admin, f.id, { occupancy: "RENTED", tenantName: `Sample Tenant ${f.number}`, accountStatus: "ACTIVE" }); else if (i % 17 === 11) await updateFlat(admin, f.id, { occupancy: "VACANT", accountStatus: "ACTIVE" });
}
await setOpeningBalance(admin, { flatId: id("703"), kind: "DUES", amount: "6000", date: first }); await setOpeningBalance(admin, { flatId: id("402"), kind: "ADVANCE", amount: "9000", date: first });
const o101 = await person("owner101", "Sample Owner 101", "OWNER", id("101")), o302 = await person("owner302", "Sample Owner 302", "OWNER", id("302")); await person("newowner", "Unlinked Owner", "OWNER");
const bill = async (title: string, amount: number) => { const d = new PDFDocument({ size: "A5" }), parts: Buffer[] = []; d.on("data", (x) => parts.push(x)); const done = new Promise((r) => d.on("end", r)); d.fontSize(18).text("SAMPLE BILL").moveDown().fontSize(12).text(title).text(`Rs ${amount}`); d.end(); await done; return new File([new Uint8Array(Buffer.concat(parts))], "sample-bill.pdf", { type: "application/pdf" }); };
const cats = new Map((await db.expenseCategory.findMany({ where: { buildingId: b.id } })).map((c) => [c.name, c.id]));
const costs: [string, string, string, number, number][] = [["Security Guards", "Sample Security Agency", "Guards for the month", 52000, 2], ["Electricity", "Power company", "Common area and lift electricity", 31000, 8], ["Housekeeping", "Sample Cleaning", "Cleaning staff", 24000, 3], ["Lift Maintenance", "Sample Lifts", "Monthly lift service", 9500, 12], ["Water", "Water tanker supplier", "Water tankers", 7000, 18]];
for (let k = -6; k <= 0; k++) {
  const m = addMonths(m0, k), on = (d: number) => { const x = addDays(m, d - 1); return x > now ? now : x; };
  await generateBills(admin, m);
  if (k === -3) await raiseCharge(admin, { flatIds: "ALL", type: "FESTIVAL", title: "Festival contribution", amount: "500", billDate: on(5), dueDate: on(20) });
  for (const [i, f] of flats.entries()) {
    const late = ["703", "1102", "204"].includes(f.number) ? k > -5 : k === 0 && i % 5 === 3, part = k === 0 && i % 7 === 2;
    if (late || f.number === "402") continue;
    const amt = part ? 1500 : k === -3 ? 3500 : k >= -2 ? 3250 : 3000, method = i % 11 === 6 ? "CASH" as const : i % 3 ? "UPI" as const : "BANK_TRANSFER" as const;
    await recordPayment(tr, { flatId: f.id, amount: String(i % 19 === 7 && k === -1 ? amt * 3 : amt), date: on(2 + (i % 12)), method, accountId: method === "CASH" ? cash : bank, reference: method === "CASH" ? null : `S${k + 6}${String(i).padStart(3, "0")}7788`, confirmed: true });
  }
  for (const [c, v, d, a, day] of costs) { const amount = a + ((k + 6) * 137) % 900; const file = await storeFile(tr, await bill(d, amount), "EXPENSE_BILL"); const e = await createExpense(tr, { date: on(day), categoryId: cats.get(c)!, vendorName: v, description: d, amount: String(amount), invoiceNo: `INV-${k + 7}${day}`, billFileId: file, confirmed: true }); const eid = typeof e === "string" ? e : e.id; if (k === 0 && c === "Water") continue; await decideExpense(admin, eid, "APPROVED", null, true); if (!(k === 0 && c === "Lift Maintenance")) await payExpense(tr, eid, { amount: String(amount), date: on(day + 2), method: "NEFT", accountId: bank, reference: `EX${k + 6}${day}`, confirmed: true }); }
}
// Three collections, one of each kind: the same from every flat, a deposit from some, and any amount.
const holi = await createCollection(admin, { title: "Holi celebration", type: "FESTIVAL", amount: "500", flatIds: "ALL", dueDate: addDays(now, 15) });
const dep = await createCollection(admin, { title: "Hall deposit", type: "DEPOSIT", amount: "5000", flatIds: [id("302"), id("604"), id("1003")], dueDate: null });
const temple = await createCollection(admin, { title: "Temple fund", type: "OTHER", amount: null, flatIds: "ALL", dueDate: null });
for (const [c, some] of [[holi, 31], [dep, 2]] as const) for (const [i, r] of (await collection(b.id, c.id))!.rows.slice(0, some).entries()) await recordPayment(tr, { flatId: r.flatId, billId: r.billId, amount: r.total.toFixed(2), date: now, method: i % 4 ? "UPI" : "CASH", accountId: i % 4 ? bank : cash, reference: i % 4 ? `C${c === dep ? "D" : "H"}${1000 + i}` : null, confirmed: true });
for (const [n, a] of [["104", "1100"], ["501", "501"], ["1203", "2100"]]) await receiveGift(tr, temple.id, { flatId: id(n), amount: a, date: now, method: "CASH", accountId: cash });
await receiveOther(tr, { source: "OTHER", accountId: bank, amount: "2140", date: addMonths(m0, -1), method: "BANK_TRANSFER", payer: "Sample Bank", purpose: "Bank interest" });
await receiveOther(tr, { source: "DEPOSIT", amount: "2000", date: now, method: "UPI", flatId: id("101"), purpose: "Shifting" });
// Money that is not from a flat's dues, and one work with everything on its own page.
await receiveOther(tr, { source: "BUILDER", amount: "50000", date: m0, method: "BANK_TRANSFER", reference: "BLD9001", purpose: "sample quarter" });
await receiveOther(tr, { source: "DEPOSIT", amount: "10000", date: m0, method: "CASH", payer: "Sample Contractor", purpose: "Work on flat 702" });
await receiveOther(tr, { source: "DONATION", amount: "1100", date: now, method: "CASH", flatId: id("801"), purpose: "for the garden" });
const solar = await createCollection(admin, { title: "Solar installation", type: "REPAIR_FUND", amount: "6000", flatIds: "ALL", dueDate: addDays(now, 30), budget: "480000", details: "Sample details: 20 kW on the terrace, for the lift and the common lights." });
for (const [i, r] of (await collection(b.id, solar.id))!.rows.slice(0, 38).entries()) await recordPayment(tr, { flatId: r.flatId, billId: r.billId, amount: "6000", date: now, method: "UPI", accountId: bank, reference: `SOL${1000 + i}`, confirmed: true });
await receiveOther(tr, { source: "BUILDER", amount: "100000", date: now, method: "CHEQUE", reference: "004512", collectionId: solar.id });
await receiveOther(tr, { source: "DONATION", amount: "15000", date: now, method: "UPI", payer: "Sample Donor", collectionId: solar.id });
for (const [d, v, a, pay] of [["Solar panels, first part", "Sample Solar Company", 190000, true], ["Terrace stand and wiring", "Sample Fabricator", 46000, true], ["Net meter fees", "Power company", 8500, false]] as const) {
  const file = await storeFile(tr, await bill(d, a), "EXPENSE_BILL");
  await createExpense(admin, { date: now, categoryId: cats.get("Building Maintenance")!, vendorName: v, description: d, amount: String(a), billFileId: file, collectionId: solar.id, approveNow: true, confirmed: true, paid: pay ? { method: "BANK_TRANSFER", accountId: bank, date: now, reference: null } : null });
}
await transfer(tr, { fromId: cash, toId: bank, amount: "10000", date: now, reference: "Cash deposit", confirmed: true });
const wrong = await recordPayment(tr, { flatId: id("602"), amount: "300", date: now, method: "UPI", reference: "TYPO300", confirmed: true }); await reversePayment(tr, typeof wrong === "string" ? wrong : wrong.id, "Amount typed wrongly");
await submitPayment(o302, { flatId: id("302"), amount: "1750", date: now, method: "UPI", reference: "302UPI5521", notes: "Rest of December" });
await importStatement(tr, bank, [{ date: now, description: "CASH DEPOSIT", reference: "Cash deposit", amount: "10000" }, { date: now, description: "UPI/UNKNOWN/8841", reference: "8841", amount: "3250" }]);
await createSlots(admin, { number: "P-01", location: "Basement", type: "BASEMENT", category: "FOUR_WHEELER", capacity: 1, state: "IN_USE", count: 40 }); await createSlots(admin, { number: "T-01", location: "Ground, gate side", type: "OPEN", category: "TWO_WHEELER", capacity: 2, state: "IN_USE", count: 12 });
const slots = await db.parkingSlot.findMany({ where: { buildingId: b.id } }), slot = (n: string) => slots.find((s) => s.number === n)!.id, cars = ["Hyundai Creta", "Maruti Swift", "Tata Nexon", "Honda City"], bikes = ["Honda Activa", "TVS Jupiter", "Royal Enfield Classic"];
for (let i = 0; i < 34; i++) await addVehicle(admin, { flatId: flats[i].id, category: "FOUR_WHEELER", vehicleType: "Car", makeModel: cars[i % 4], regNo: `GJ05ZZ${1000 + i}`, colour: ["White", "Grey", "Red"][i % 3], registeredOn: first, slotId: i < 30 ? slot(`P-${String(i + 1).padStart(2, "0")}`) : null, ownership: i % 4 ? "SOCIETY_ALLOCATED" : "OWNED" });
for (let i = 0; i < 20; i++) await addVehicle(admin, { flatId: flats[i * 2].id, category: "TWO_WHEELER", vehicleType: i % 3 === 2 ? "Motorcycle" : "Scooter", makeModel: bikes[i % 3], regNo: `GJ05ZY${2000 + i}`, registeredOn: first, slotId: slot(`T-${String((i >> 1) + 1).padStart(2, "0")}`) });
await allocateSlot(admin, { slotId: slot("P-36"), flatId: id("1201"), ownership: "RENTED", monthlyRent: "500", startedOn: now, approvalRef: "Sample resolution 4", basis: "Request" });
await submitVehicleRequest(o101, { flatId: id("101"), type: "NEW_VEHICLE", category: "TWO_WHEELER", vehicleType: "Electric Scooter", makeModel: "Ather 450", regNo: "GJ05ZX4501", colour: "Green", details: "Bought this week" });
await openDispute(admin, { slotId: slot("P-12"), flatId: id("204"), title: "Another car parked in P-12", details: "Sample dispute for practice." });
await publishNotice(admin, { title: "Water tank cleaning on Sunday", body: "Water will be off from 10 am to 1 pm.\nPlease store what you need.", category: "Maintenance", pinned: true });
const doc = await storeFile(admin, await bill("Society rules (sample)", 0), "DOCUMENT"); await addDocument(admin, { title: "Society rules (sample)", category: "Society Rules", visibility: "OWNERS", fileId: doc! });
await openQuery(o101, { flatId: id("101"), subject: "Why did electricity go up?", body: "The November figure is higher than October." });
await publishReport(admin, addMonths(m0, -1), { notes: "All regular bills were paid on time.", closeBooks: false });
const check = await integrity(b.id, now); console.log(check.ok ? "Books agree." : check.checks);
writeFileSync(".data/demo-logins.txt", `Logins for the practice copy only (http://localhost:3100)\n${logins.join("\n")}\n`, { mode: 0o600 });
console.log("Practice records are ready. Logins are in .data/demo-logins.txt");
await db.$disconnect();
