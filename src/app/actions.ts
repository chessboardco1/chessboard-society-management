"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma as P } from "@/generated/prisma/client";
import * as E from "@/generated/prisma/enums";
import { AppError, ConfirmError, db, type Ctx } from "@/server/core";
import { changePassword, getSession, login, logout, openSession, switchBuilding } from "@/server/auth";
import { discardFile, storeFile, type Purpose } from "@/server/files";
import * as billing from "@/server/billing";
import * as pay from "@/server/payments";
import * as exp from "@/server/expenses";
import * as funds from "@/server/funds";
import * as people from "@/server/people";
import * as owners from "@/server/owner-claims";
import * as veh from "@/server/vehicles";
import * as comms from "@/server/comms";
import * as pub from "@/server/publish";
import * as imp from "@/server/imports";
import * as begin from "@/server/start";
import * as col from "@/server/collections";
import * as got from "@/server/received";
import { inr } from "@/lib/money";
import { fmtMonth, today } from "@/lib/dates";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { currentLang } from "@/server/lang";

export type Result = { ok: true; message?: string; data?: unknown } | { ok: false; error?: string; confirm?: string };
type Out = string | void | { message?: string; data?: unknown };

class Form {
  files: string[] = [];
  constructor(private fd: FormData, private ctx?: Ctx) {}
  s(k: string) { const v = this.fd.get(k); return typeof v === "string" ? v.slice(0, 5000) : ""; }
  opt(k: string) { return this.s(k).trim() || null; }
  b(k: string) { return ["1", "on", "true"].includes(this.s(k)); }
  int(k: string, d = 0) { const n = Number(this.s(k) || d); if (!Number.isInteger(n)) throw new AppError("Enter a whole number."); return n; }
  all(k: string) { return this.fd.getAll(k).filter((x): x is string => typeof x === "string" && !!x); }
  month(k: string) { const v = this.s(k); return v ? `${v.slice(0, 7)}-01` : ""; }
  enum<T extends string>(k: string, e: Record<string, T>, label = "option"): T { const v = this.s(k); if (!(v in e)) throw new AppError(`Choose a valid ${label}.`); return v as T; }
  raw(k: string) { const v = this.fd.get(k); return v instanceof File && v.size ? v : null; }
  async file(k: string, p: Purpose, flatId?: string | null) { const id = await storeFile(this.ctx!, this.raw(k), p, flatId); if (id) this.files.push(id); return id; }
}

function explain(e: unknown): Result {
  if (e instanceof ConfirmError) return { ok: false, confirm: e.message };
  if (e instanceof AppError) return { ok: false, error: e.message };
  if (e instanceof P.PrismaClientKnownRequestError) {
    if (e.code === "P2002") return { ok: false, error: "This is already recorded. Refresh the page and check." };
    if (e.code === "P2025") return { ok: false, error: "That record was not found. Refresh the page." };
  }
  console.error(e);
  return { ok: false, error: "Something went wrong and nothing was saved. Try again." };
}
async function run(fd: FormData, fn: (ctx: Ctx, f: Form) => Promise<Out>): Promise<Result> {
  const s = await getSession();
  if (!s || s.user.mustChangePassword) return { ok: false, error: "Your session has ended. Sign in again." };
  const f = new Form(fd, s.ctx);
  try {
    const r = await fn(s.ctx, f);
    revalidatePath("/", "layout");
    return { ok: true, ...(typeof r === "string" ? { message: r } : r ?? {}) };
  } catch (e) {
    if (isRedirectError(e)) throw e;
    for (const id of f.files) await discardFile(id);
    return explain(e);
  }
}

// ── Sign in ──
export async function signIn(fd: FormData): Promise<Result> {
  const f = new Form(fd);
  try { await login(f.s("username"), f.s("password")); } catch (e) { return explain(e); }
  redirect("/");
}
export async function signOut() { await logout(); redirect("/login"); }
export async function setup(fd: FormData): Promise<Result> {
  const f = new Form(fd);
  try {
    if (!process.env.SETUP_CODE || process.env.SETUP_CODE === "change-me") throw new AppError("Set SETUP_CODE in the environment first.");
    if (f.s("code") !== process.env.SETUP_CODE) throw new AppError("The setup code is not right. It is the SETUP_CODE line in the .env file.");
    if (f.s("password") !== f.s("again")) throw new AppError("The two passwords are not the same.");
    const id = await people.firstAdmin({ username: f.s("username"), name: f.s("name"), password: f.s("password") });
    await openSession(id, (await db.building.findFirstOrThrow({ orderBy: { createdAt: "asc" } })).id);
  } catch (e) { return explain(e); }
  redirect("/");
}
export async function newPassword(fd: FormData): Promise<Result> {
  const f = new Form(fd);
  try { if (f.s("password") !== f.s("again")) throw new AppError("The two new passwords are not the same."); await changePassword(f.s("current"), f.s("password")); } catch (e) { return explain(e); }
  redirect("/");
}
export async function chooseBuilding(fd: FormData): Promise<Result> { return run(fd, async (_c, f) => { await switchBuilding(f.s("buildingId")); }); }

// ── First day ──
export const quickStart = async (fd: FormData) => run(fd, async (c, f) => begin.quickStart(c, { amount: f.s("amount"), month: f.month("month"), bank: f.s("bank"), cash: f.s("cash") }));
export const saveNames = async (fd: FormData) => run(fd, async (c, f) => { const n = await begin.saveNames(c, f.all("flat").map((id) => ({ flatId: id, name: f.s(`name-${id}`), mobile: f.s(`mobile-${id}`), dues: f.s(`dues-${id}`) }))); return n ? "Saved" : "Nothing was changed"; });

// ── Collections ──
export const createCollection = async (fd: FormData) => run(fd, async (c, f) => { const some = f.s("who") === "SOME", r = await col.createCollection(c, { title: f.s("title"), type: f.s("type") || "OTHER", amount: f.s("how") === "ANY" ? null : f.s("amount"), flatIds: some ? f.all("flatIds") : "ALL", dueDate: f.opt("dueDate"), budget: f.opt("budget"), details: f.opt("details") }); return { message: "Collection started", data: r }; });
export const addToCollection = async (fd: FormData) => run(fd, async (c, f) => { const n = await col.addToCollection(c, f.s("id"), f.all("flatIds")); return `${n} flat${n > 1 ? "s" : ""} added`; });
export const excuseFlat = async (fd: FormData) => run(fd, async (c, f) => { await col.excuse(c, f.s("id"), f.s("reason")); return "Done. This flat need not pay."; });
export const returnDeposit = async (fd: FormData) => run(fd, async (c, f) => col.returnDeposit(c, f.s("id")));
export const finishCollection = async (fd: FormData) => run(fd, async (c, f) => { await col.finishCollection(c, f.s("id"), f.b("open")); return f.b("open") ? "Opened again" : "Finished"; });
/** Money received: for everything due, for one chosen thing, or a free gift to a collection. */
export const receiveMoney = async (fd: FormData) => run(fd, async (c, f) => {
  // "Others": money from a flat that is not for any bill. Kept as other money, with what it is for.
  if (f.s("for") === "OTHERS") { const r = await got.receiveOther(c, { source: "OTHER", amount: f.s("amount"), date: f.s("date"), method: f.enum("method", E.PaymentMethod, "payment method"), flatId: f.s("flatId"), purpose: f.s("purpose"), accountId: f.opt("accountId"), reference: f.opt("reference"), notes: f.opt("notes"), idempotencyKey: f.opt("key"), confirmed: f.b("confirmed") }); return { data: { ...r, advance: "0", href: `/api/receipts/other/${r.id}` } }; }
  const what = f.s("for"), p = await payment(f, f.s("flatId"));
  const r = what.startsWith("gift:") ? await col.receiveGift(c, what.slice(5), p) : await pay.recordPayment(c, { ...p, billId: what || null });
  return { data: r };
});

/** Money from the builder's office, a donor, as a deposit, or from anyone else. */
export const receiveOther = async (fd: FormData) => run(fd, async (c, f) => { const flatId = f.opt("flatId"); return { data: await got.receiveOther(c, { source: f.enum("source", E.MoneySource, "kind of money"), amount: f.s("amount"), date: f.s("date"), method: f.enum("method", E.PaymentMethod, "payment method"), payer: f.opt("payer"), flatId, purpose: f.opt("purpose"), collectionId: f.opt("collectionId"), accountId: f.opt("accountId"), reference: f.opt("reference"), notes: f.opt("notes"), proofFileId: await f.file("proof", "PAYMENT_PROOF", flatId), idempotencyKey: f.opt("key"), confirmed: f.b("confirmed") }) }; });
export const giveBack = async (fd: FormData) => run(fd, async (c, f) => got.giveBack(c, f.s("id")));
export const cancelOther = async (fd: FormData) => run(fd, async (c, f) => { await got.cancelOther(c, f.s("id"), f.s("reason")); return "Cancelled. The money is taken out of the account."; });
export const putInCollection = async (fd: FormData) => run(fd, async (c, f) => got.putInCollection(c, f.s("kind") === "expense" ? "expense" : "received", f.s("id"), f.opt("collectionId")));
export const describeCollection = async (fd: FormData) => run(fd, async (c, f) => { await col.describeCollection(c, f.s("id"), { budget: f.opt("budget"), details: f.opt("details") }); return "Saved"; });

// ── Billing ──
export const saveRule = async (fd: FormData) => run(fd, async (c, f) => { await billing.saveRule(c, { type: f.enum("type", E.ChargeType, "charge type"), name: f.s("name") || "Maintenance", amount: f.s("amount").replace(/[₹,\s]/g, "") || "0", fromMonth: f.month("from"), toMonth: f.month("to") || null, flatId: f.opt("flatId") }); return "Rate saved"; });
export const endRule = async (fd: FormData) => run(fd, async (c, f) => { await billing.endRule(c, f.s("id"), f.month("last")); return "Charge ended"; });
export const generateBills = async (fd: FormData) => run(fd, async (c, f) => { const r = await billing.generateBills(c, f.month("month"), { dueDate: f.opt("dueDate") }); return { message: `${r.created} bills generated for ${fmtMonth(r.period)}, total ${inr(r.total)}`, data: r }; });
export const raiseCharge = async (fd: FormData) => run(fd, async (c, f) => { const r = await billing.raiseCharge(c, { flatIds: f.s("scope") === "ALL" ? "ALL" : f.all("flatIds"), type: f.enum("type", E.ChargeType, "charge type"), title: f.s("title"), amount: f.s("amount"), billDate: f.s("billDate"), dueDate: f.s("dueDate") }); return `Charged ${r.created} flat${r.created > 1 ? "s" : ""}, total ${inr(r.total)}`; });
export const lateFees = async (fd: FormData) => run(fd, async (c) => { const r = await billing.applyLateFees(c); return `Late fee added to ${r.created} bills, total ${inr(r.total)}`; });
export const cancelBill = async (fd: FormData) => run(fd, async (c, f) => { await billing.cancelBill(c, f.s("id"), f.s("reason")); return "Bill cancelled"; });
export const openingBalance = async (fd: FormData) => run(fd, async (c, f) => { await billing.setOpeningBalance(c, { flatId: f.s("flatId"), kind: f.enum("kind", { DUES: "DUES", ADVANCE: "ADVANCE" }), amount: f.s("amount"), date: f.s("date") }); return "Opening balance saved"; });
export const applyAdvance = async (fd: FormData) => run(fd, async (c, f) => `${inr((await billing.applyAdvance(c, f.s("flatId"))).total)} of advance used`);

// ── Payments ──
const payment = async (f: Form, flatId: string): Promise<pay.PaymentInput> => ({ flatId, amount: f.s("amount"), date: f.s("date"), method: f.enum("method", E.PaymentMethod, "payment method"), reference: f.opt("reference"), accountId: f.opt("accountId"), billId: f.opt("billId"), notes: f.opt("notes"), proofFileId: await f.file("proof", "PAYMENT_PROOF", flatId), idempotencyKey: f.opt("key"), confirmed: f.b("confirmed") });
export const recordPayment = async (fd: FormData) => run(fd, async (c, f) => { const r = await pay.recordPayment(c, await payment(f, f.s("flatId"))); return { message: `Saved. Receipt ${r.receipt}${+r.advance > 0 ? `, ${inr(r.advance)} kept as advance` : ""}`, data: r }; });
export const correctPayment = async (fd: FormData) => run(fd, async (c, f) => { const r = await pay.correctPayment(c, f.s("id"), { ...(await payment(f, f.s("flatId"))), reason: f.s("reason") }); return `Corrected. New receipt ${r.receipt}`; });
export const editPayment = async (fd: FormData) => run(fd, async (c, f) => { const p = await db.payment.findFirstOrThrow({ where: { id: f.s("id"), buildingId: c.buildingId } }); await pay.editPaymentDetails(c, p.id, { reference: f.opt("reference"), notes: f.opt("notes"), reason: f.s("reason"), proofFileId: await f.file("proof", "PAYMENT_PROOF", p.flatId) }); return "Details saved"; });
export const reversePayment = async (fd: FormData) => run(fd, async (c, f) => { await pay.reversePayment(c, f.s("id"), f.s("reason")); return "Payment reversed"; });
export const creditNote = async (fd: FormData) => run(fd, async (c, f) => { await pay.creditNote(c, { flatId: f.s("flatId"), amount: f.s("amount"), date: f.s("date"), reason: f.s("reason") }); return "Credit note saved"; });
export const submitPayment = async (fd: FormData) => run(fd, async (c, f) => { const flatId = f.s("flatId"); if (!(await pay.ownsFlat(c, flatId))) throw new AppError("You can only submit payments for your own flat."); await pay.submitPayment(c, { flatId, amount: f.s("amount"), date: f.s("date"), method: f.enum("method", E.PaymentMethod, "payment method"), reference: f.opt("reference"), notes: [f.opt("purpose"), f.opt("notes")].filter(Boolean).join(". ") || null, proofFileId: await f.file("proof", "PAYMENT_PROOF", flatId), billId: f.opt("for") }, f.opt("id") ?? undefined); return "Sent. You will be told when it is verified."; });
export const verifyPayment = async (fd: FormData) => run(fd, async (c, f) => { const r = await pay.verifySubmission(c, f.s("id"), { accountId: f.opt("accountId"), confirmed: f.b("confirmed") }); return `Verified. Receipt ${r.receipt}`; });
export const rejectPayment = async (fd: FormData) => run(fd, async (c, f) => { await pay.rejectSubmission(c, f.s("id"), f.s("reason")); return "Rejected. The owner has been told."; });
export const flagEntries = async (fd: FormData) => run(fd, async (c, f) => { const on = f.b("on"), n = await pay.flagForReview(c, f.s("entity") === "Expense" ? "Expense" : "Payment", f.all("ids"), on, f.opt("note")); return on ? `${n} marked for review` : `${n} cleared`; });

// ── Expenses ──
const expense = async (f: Form): Promise<exp.ExpenseInput> => ({ date: f.s("date"), categoryId: f.s("categoryId"), vendorName: f.opt("vendorName"), vendorContact: f.opt("vendorContact"), description: f.s("description"), amount: f.s("amount"), invoiceNo: f.opt("invoiceNo"), notes: f.opt("notes"), collectionId: f.opt("collectionId"), billFileId: await f.file("bill", "EXPENSE_BILL"), idempotencyKey: f.opt("key"), confirmed: f.b("confirmed"), approveNow: f.b("approveNow"), paid: f.b("isPaid") ? { method: f.enum("method", E.PaymentMethod, "payment method"), accountId: f.opt("accountId"), date: f.s("paidOn") || f.s("date"), reference: f.opt("reference") } : null });
export const createExpense = async (fd: FormData) => run(fd, async (c, f) => { const r = await exp.createExpense(c, await expense(f)); return { message: `${r.number} saved${r.status === "PENDING_APPROVAL" ? ", waiting for approval" : r.status === "PAID" ? ", approved and paid" : ", approved"}`, data: r }; });
export const editExpense = async (fd: FormData) => run(fd, async (c, f) => { await exp.editExpense(c, f.s("id"), { ...(await expense(f)), reason: f.opt("reason") }); return "Expense saved"; });
export const approveExpense = async (fd: FormData) => run(fd, async (c, f) => { await exp.decideExpense(c, f.s("id"), "APPROVED", f.opt("comment"), f.b("confirmed")); return "Expense approved"; });
export const rejectExpense = async (fd: FormData) => run(fd, async (c, f) => { await exp.decideExpense(c, f.s("id"), "REJECTED", f.s("reason")); return "Expense rejected"; });
export const payExpense = async (fd: FormData) => run(fd, async (c, f) => { await exp.payExpense(c, f.s("id"), { amount: f.s("amount"), date: f.s("date"), method: f.enum("method", E.PaymentMethod, "payment method"), accountId: f.opt("accountId"), reference: f.opt("reference"), receiptFileId: await f.file("receipt", "EXPENSE_RECEIPT"), confirmed: f.b("confirmed") }); return "Payment recorded"; });
export const reverseExpense = async (fd: FormData) => run(fd, async (c, f) => { await exp.reverseExpense(c, f.s("id"), f.s("reason")); return "Expense reversed"; });
export const reverseExpensePayment = async (fd: FormData) => run(fd, async (c, f) => { await exp.reverseExpensePayment(c, f.s("id"), f.s("reason")); return "Payment reversed"; });
export const attachBill = async (fd: FormData) => run(fd, async (c, f) => { const id = await f.file("bill", "EXPENSE_BILL"); if (!id) throw new AppError("Choose a file."); await exp.attachExpenseFile(c, f.s("id"), id, "bill"); return "Bill attached"; });
export const addCategory = async (fd: FormData) => run(fd, async (c, f) => { await exp.addCategory(c, f.s("name")); return "Category added"; });

// ── Bank and cash ──
export const createAccount = async (fd: FormData) => run(fd, async (c, f) => { await funds.createAccount(c, { name: f.s("name"), type: f.enum("type", E.AccountType, "account type"), bankName: f.opt("bankName"), last4: f.opt("last4"), openingBalance: f.opt("opening"), openingDate: f.opt("openingDate"), isDefault: f.b("isDefault") }); return "Account added"; });
export const updateAccount = async (fd: FormData) => run(fd, async (c, f) => { await funds.updateAccount(c, f.s("id"), { name: f.s("name"), bankName: f.opt("bankName"), last4: f.opt("last4"), isDefault: f.b("isDefault"), active: f.b("active") }); return "Account saved"; });
export const accountOpening = async (fd: FormData) => run(fd, async (c, f) => { await funds.setAccountOpening(c, f.s("id"), f.s("amount"), f.s("date")); return "Opening balance saved"; });
export const transferFunds = async (fd: FormData) => run(fd, async (c, f) => { await funds.transfer(c, { fromId: f.s("fromId"), toId: f.s("toId"), amount: f.s("amount"), date: f.s("date"), reference: f.opt("reference"), notes: f.opt("notes"), confirmed: f.b("confirmed") }); return "Transfer recorded"; });
export const reverseTxn = async (fd: FormData) => run(fd, async (c, f) => { await funds.reverseTxn(c, f.s("id"), f.s("reason")); return "Entry reversed"; });
export const autoMatch = async (fd: FormData) => run(fd, async (c, f) => `${await funds.autoMatch(c, f.s("accountId"))} lines matched`);
export const matchLine = async (fd: FormData) => run(fd, async (c, f) => { await funds.matchLine(c, f.s("lineId"), f.opt("txnId")); return f.opt("txnId") ? "Matched" : "Match removed"; });
export const ignoreLine = async (fd: FormData) => run(fd, async (c, f) => { await funds.ignoreLine(c, f.s("lineId"), f.s("reason")); return "Line set aside"; });
export const addStatementLine = async (fd: FormData) => run(fd, async (c, f) => { const r = await funds.importStatement(c, f.s("accountId"), [{ date: f.s("date"), description: f.s("description"), reference: f.opt("reference"), amount: `${f.s("direction") === "OUT" ? "-" : ""}${f.s("amount")}` }]); return r.added ? (r.matched ? "Added and matched" : "Added") : "That line is already there"; });

// ── Flats and people ──
export const updateFlat = async (fd: FormData) => run(fd, async (c, f) => { await people.updateFlat(c, f.s("id"), { occupancy: f.enum("occupancy", E.Occupancy, "occupancy"), tenantName: f.opt("tenantName"), tenantMobile: f.opt("tenantMobile"), notes: f.opt("notes"), accountStatus: f.enum("accountStatus", E.FlatAccountStatus, "status") }); return "Flat saved"; });
const owner = (f: Form) => ({ name: f.s("name"), coOwnerName: f.opt("coOwnerName"), mobile: f.opt("mobile"), email: f.opt("email"), ownedSince: f.opt("ownedSince") });
export const saveOwnerPhoto = async (fd: FormData) => run(fd, async (c, f) => { const file = f.raw("photo"); if (!file) throw new AppError("Choose a photo."); await people.setOwnerPhoto(c, f.s("flatId"), file); return "Photo saved"; });
export const saveOwner = async (fd: FormData) => run(fd, async (c, f) => { await people.saveOwner(c, f.s("flatId"), owner(f)); return "Owner saved"; });
export const changeOwner = async (fd: FormData) => run(fd, async (c, f) => { const r = await people.changeOwner(c, f.s("flatId"), { ...owner(f), transferDate: f.s("transferDate") }); return `Ownership transferred${r.activeVehicles ? `. ${r.activeVehicles} active vehicle records were kept; check them.` : ""}`; });
export const createUser = async (fd: FormData) => run(fd, async (c, f) => { const r = await people.createUser(c, { username: f.s("username"), name: f.s("name"), role: f.enum("role", E.Role, "role"), email: f.opt("email"), mobile: f.opt("mobile"), flatId: f.opt("flatId") }); return { message: "Login created", data: { logins: [{ flat: "", name: f.s("name"), ...r }] } }; });
export const ownerLogins = async (fd: FormData) => run(fd, async (c, f) => { const logins = await people.createOwnerLogins(c, f.opt("flatId") ?? undefined); return { message: `${logins.length} login${logins.length > 1 ? "s" : ""} created`, data: { logins } }; });
export const updateUser = async (fd: FormData) => run(fd, async (c, f) => { await people.updateUser(c, f.s("id"), { role: f.enum("role", E.Role, "role"), active: f.b("active") }); return "Access saved"; });
export const linkFlat = async (fd: FormData) => run(fd, async (c, f) => { await people.linkUserToFlat(c, f.s("id"), f.opt("flatId")); return "Saved"; });
export const resetPassword = async (fd: FormData) => run(fd, async (c, f) => { const r = await people.resetPassword(c, f.s("id")); return { message: "Password reset", data: { logins: [{ flat: "", name: "", ...r }] } }; });
export const createBuilding = async (fd: FormData) => run(fd, async (c, f) => { const id = await people.createBuilding(c, { name: f.s("name"), code: f.s("code"), address: f.opt("address"), floors: f.int("floors"), flatsPerFloor: f.int("flatsPerFloor") }); await switchBuilding(id); return "Building created. You are now working in it."; });
export const logSpend = async (fd: FormData) => run(fd, async (c, f) => { const flatId = f.s("flatId"); await owners.logSpend(c, { flatId, description: f.s("description"), amount: f.s("amount"), date: f.s("date"), categoryId: f.s("categoryId"), billFileId: await f.file("bill", "EXPENSE_BILL", flatId) }); return "Spend saved. Send it as a claim when you are ready."; });
export const requestClaim = async (fd: FormData) => run(fd, async (c, f) => { await owners.requestClaim(c, f.s("id")); return "Claim sent to the treasurer and admin."; });
export const renameBuilding = async (fd: FormData) => run(fd, async (c, f) => { await people.renameBuilding(c, f.s("name")); return "Name saved"; });
export const saveSettings = async (fd: FormData) => run(fd, async (c, f) => { await people.saveSettings(c, { address: f.opt("address"), dueDay: f.int("dueDay", 10), lateFeeMode: f.enum("lateFeeMode", { NONE: "NONE", FIXED: "FIXED", PERCENT: "PERCENT" }), lateFeeValue: f.s("lateFeeValue") || "0", lateFeeGraceDays: f.int("lateFeeGraceDays"), autoAdjustAdvance: f.b("autoAdjustAdvance"), autoGenerateBills: f.b("autoGenerateBills"), ownersSeeExpenseBills: f.b("ownersSeeExpenseBills"), ownersSeeVendorNames: f.b("ownersSeeVendorNames"), signatoryName: f.opt("signatoryName"), signatoryTitle: f.opt("signatoryTitle"), paymentInstructions: f.opt("paymentInstructions") }); return "Settings saved"; });

// ── Vehicles and parking ──
const vehicle = (f: Form) => ({ category: f.enum("category", E.VehicleCategory, "vehicle kind"), vehicleType: f.s("vehicleType"), makeModel: f.s("makeModel"), regNo: f.s("regNo"), colour: f.opt("colour"), ownerName: f.opt("ownerName"), registeredOn: f.s("registeredOn") || today(), notes: f.opt("notes"), slotId: f.opt("slotId"), ownership: f.opt("ownership") ? f.enum("ownership", E.SlotOwnership) : undefined });
export const addVehicle = async (fd: FormData) => run(fd, async (c, f) => { await veh.addVehicle(c, { ...vehicle(f), flatId: f.s("flatId") }); return "Vehicle registered"; });
export const editVehicle = async (fd: FormData) => run(fd, async (c, f) => { await veh.editVehicle(c, f.s("id"), vehicle(f)); return "Vehicle saved"; });
export const replaceVehicle = async (fd: FormData) => run(fd, async (c, f) => { await veh.replaceVehicle(c, f.s("id"), vehicle(f), f.b("keepSlot")); return "Vehicle replaced. The old record is kept in history."; });
export const vehicleStatus = async (fd: FormData) => run(fd, async (c, f) => { await veh.setVehicleStatus(c, f.s("id"), f.enum("status", E.VehicleStatus, "status"), f.s("date"), f.opt("note")); return "Status saved"; });
const slot = (f: Form) => ({ number: f.s("number"), location: f.s("location"), type: f.enum("type", E.ParkingType, "parking type"), category: f.enum("category", E.SlotCategory, "vehicle kind"), size: f.opt("size"), capacity: f.int("capacity", 1), state: f.enum("state", E.SlotState, "status"), notes: f.opt("notes") });
export const createSlots = async (fd: FormData) => run(fd, async (c, f) => { const n = await veh.createSlots(c, { ...slot(f), count: f.int("count", 1) }); return `${n} slot${n > 1 ? "s" : ""} added`; });
export const updateSlot = async (fd: FormData) => run(fd, async (c, f) => { await veh.updateSlot(c, f.s("id"), slot(f)); return "Slot saved"; });
export const allocateSlot = async (fd: FormData) => run(fd, async (c, f) => { await veh.allocateSlot(c, { slotId: f.s("slotId"), flatId: f.s("flatId"), vehicleId: f.opt("vehicleId"), ownership: f.enum("ownership", E.SlotOwnership, "ownership"), basis: f.opt("basis"), temporary: f.b("temporary"), expectedEnd: f.opt("expectedEnd"), monthlyRent: f.opt("monthlyRent"), allocationFee: f.opt("allocationFee"), approvalRef: f.opt("approvalRef"), startedOn: f.s("startedOn"), notes: f.opt("notes"), replaceExisting: f.b("replaceExisting") }); return "Slot allocated"; });
export const endAllocation = async (fd: FormData) => run(fd, async (c, f) => { await veh.endAllocation(c, f.s("id"), f.s("date"), f.s("reason")); return "Allocation ended. It stays in the history."; });
export const vehicleRequest = async (fd: FormData) => run(fd, async (c, f) => { const flatId = f.s("flatId"); if (!(await pay.ownsFlat(c, flatId))) throw new AppError("You can only send requests for your own flat."); await veh.submitVehicleRequest(c, { flatId, type: f.enum("type", E.VehicleRequestType, "request"), vehicleId: f.opt("vehicleId"), category: f.opt("category") ? f.enum("category", E.VehicleCategory) : null, vehicleType: f.opt("vehicleType"), makeModel: f.opt("makeModel"), regNo: f.opt("regNo"), colour: f.opt("colour"), ownerName: f.opt("ownerName"), details: f.opt("details"), docFileId: await f.file("doc", "VEHICLE_DOC", flatId) }); return "Request sent for approval"; });
export const reviewRequest = async (fd: FormData) => run(fd, async (c, f) => { await veh.reviewVehicleRequest(c, f.s("id"), { approve: f.b("approve"), note: f.opt("note"), slotId: f.opt("slotId") }); return f.b("approve") ? "Approved and added to the registry" : "Rejected. The owner has been told."; });
export const openDispute = async (fd: FormData) => run(fd, async (c, f) => { await veh.openDispute(c, { slotId: f.opt("slotId"), flatId: f.opt("flatId"), title: f.s("title"), details: f.s("details") }); return "Dispute recorded"; });
export const resolveDispute = async (fd: FormData) => run(fd, async (c, f) => { await veh.resolveDispute(c, f.s("id"), f.s("resolution")); return "Marked resolved"; });

// ── Notices, documents, queries, reminders ──
const notice = (f: Form) => ({ title: f.s("title"), body: f.s("body"), category: f.s("category") || "General", pinned: f.b("pinned"), archived: f.b("archived") });
export const publishNotice = async (fd: FormData) => run(fd, async (c, f) => { await comms.publishNotice(c, notice(f)); return "Notice published"; });
export const editNotice = async (fd: FormData) => run(fd, async (c, f) => { await comms.editNotice(c, f.s("id"), notice(f)); return "Notice saved"; });
export const addDocument = async (fd: FormData) => run(fd, async (c, f) => { const fileId = await f.file("file", "DOCUMENT"); if (!fileId) throw new AppError("Choose a file."); await comms.addDocument(c, { title: f.s("title"), category: f.s("category") || "Other", visibility: f.enum("visibility", E.DocVisibility, "visibility"), fileId, collectionId: f.opt("collectionId") }); return "Document added"; });
export const editDocument = async (fd: FormData) => run(fd, async (c, f) => { await comms.editDocument(c, f.s("id"), { title: f.s("title"), category: f.s("category") || "Other", visibility: f.enum("visibility", E.DocVisibility, "visibility"), archived: f.b("archived") }); return "Document saved"; });
export const openQuery = async (fd: FormData) => run(fd, async (c, f) => { await comms.openQuery(c, { flatId: f.s("flatId"), subject: f.s("subject"), body: f.s("body") }); return "Your question has been sent"; });
export const replyQuery = async (fd: FormData) => run(fd, async (c, f) => { await comms.replyQuery(c, f.s("id"), { body: f.opt("body"), close: f.b("close") }); return f.b("close") ? "Query closed" : "Reply sent"; });
export const sendReminders = async (fd: FormData) => run(fd, async (c, f) => { const r = await comms.sendReminders(c, f.all("flatIds"), await currentLang()); return `Reminder sent in the app to ${r.sent} flat${r.sent === 1 ? "" : "s"}${r.withoutLogin ? `. ${r.withoutLogin} have no login; use WhatsApp or the Excel list.` : ""}`; });
export const readNotifications = async (fd: FormData) => run(fd, async (c) => { await db.notification.updateMany({ where: { userId: c.userId, readAt: null }, data: { readAt: new Date() } }); });

// ── Reports ──
export const publishReport = async (fd: FormData) => run(fd, async (c, f) => { const v = await pub.publishReport(c, f.month("month"), { notes: f.opt("notes"), closeBooks: f.b("closeBooks") }); return `Report published${v > 1 ? ` as version ${v}` : ""}. Everyone with a login has been told.`; });
export const reopenBooks = async (fd: FormData) => run(fd, async (c, f) => { await pub.reopenBooks(c, f.month("month"), f.s("reason")); return "Books reopened"; });

// ── Excel import ──
export const importFile = async (fd: FormData) => run(fd, async (c, f) => {
  const file = f.raw("file"), kind = f.enum("kind", { payments: "payments", owners: "owners", statement: "statement" } as const, "import");
  if (!file) throw new AppError("Choose a file.");
  const commit = f.b("commit"), rows = await imp.readSheet(kind, file.name, new Uint8Array(await file.arrayBuffer()));
  const r = await imp.runImport(c, kind, rows, { commit, accountId: f.opt("accountId") ?? undefined, openingDate: f.opt("openingDate") ?? undefined });
  const st = r.result as { added?: number; matched?: number; skipped?: number } | null;
  return { message: commit ? (kind === "statement" && st ? `${st.added} lines added, ${st.matched} matched${st.skipped ? `, ${st.skipped} were already there` : ""}` : `${r.good} rows imported`) : undefined, data: { headings: r.headings, checked: r.checked, bad: r.bad, good: r.good, committed: commit } };
});
