import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { db, type Ctx } from "@/server/core";
import { createBuildingIn, createUser, saveOwner } from "@/server/people";
import { createAccount } from "@/server/funds";
import { saveRule } from "@/server/billing";
import { flatPositions } from "@/server/positions";
import { integrity } from "@/server/reports/statement";
import { today } from "@/lib/dates";
import type { RoleName } from "@/lib/permissions";

/** A fresh 56-flat building with a bank account, a cash account and one user per role. */
export async function world(opts: { rate?: string; from?: string; opening?: string } = {}) {
  const tag = randomBytes(3).toString("hex");
  const b = await db.$transaction((tx) => createBuildingIn(tx, { name: `Test ${tag}`, code: `T${tag.slice(0, 5)}`, floors: 14, flatsPerFloor: 4 }), { timeout: 60_000 });
  const admin: Ctx = { userId: "boot", userName: "Admin", role: "SUPER_ADMIN", buildingId: b.id };
  const mk = async (role: RoleName, n = ""): Promise<Ctx> => ({ userId: (await createUser(admin, { username: `${role.toLowerCase()}${n}-${tag}`, name: role, role })).id, userName: role, role, buildingId: b.id });
  admin.userId = (await mk("SUPER_ADMIN")).userId;
  const treasurer = await mk("TREASURER"), auditor = await mk("AUDITOR"), owner1 = await mk("OWNER"), owner2 = await mk("OWNER", "2");
  const bank = await createAccount(admin, { name: "Main bank", type: "BANK", isDefault: true, openingBalance: opts.opening ?? "100000", openingDate: opts.from ?? today() });
  const cash = (await db.bankAccount.findFirstOrThrow({ where: { buildingId: b.id, type: "CASH" } })).id;
  if (opts.rate) await saveRule(admin, { type: "MAINTENANCE", name: "Maintenance", amount: opts.rate, fromMonth: opts.from ?? today() });
  const flats = new Map((await db.flat.findMany({ where: { buildingId: b.id } })).map((f) => [f.number, f.id]));
  const flat = (n: string) => { const id = flats.get(n); assert.ok(id, `flat ${n}`); return id!; };
  await saveOwner(admin, flat("001"), { name: "Owner One" }); await saveOwner(admin, flat("002"), { name: "Owner Two" });
  await db.owner.updateMany({ where: { flatId: flat("001") }, data: { userId: owner1.userId } }); await db.owner.updateMany({ where: { flatId: flat("002") }, data: { userId: owner2.userId } });
  const pos = async (n: string, asOf = today()) => { const [p] = await flatPositions(b.id, asOf, { flatId: flat(n) }); return { due: p.outstanding.toFixed(2), adv: p.advance.toFixed(2), p }; };
  const agree = async (asOf = today()) => { const r = await integrity(b.id, asOf); assert.ok(r.ok, `${asOf}: ${JSON.stringify(r.checks.filter((c) => !c.ok))}`); return r; };
  const cat = async (name: string) => (await db.expenseCategory.findFirstOrThrow({ where: { buildingId: b.id, name } })).id;
  return { b, admin, treasurer, auditor, owner1, owner2, bank, cash, flat, pos, agree, cat, tag };
}
export const fails = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: Error) => { assert.match(e.message, re); return true; });
