import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { can, type Permission, type RoleName } from "@/lib/permissions";
import { AppError, audit, db, type Ctx } from "./core";
import { checkStrength, hashPassword, newToken, sha256, verifyPassword } from "./passwords";

const COOKIE = "kimf_session", DAYS = 60;

async function client() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0].trim() ?? h.get("x-real-ip"), ua: h.get("user-agent")?.slice(0, 200) ?? null, https: h.get("x-forwarded-proto")?.split(",")[0] === "https" };
}

export const getSession = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const s = await db.session.findUnique({ where: { id: sha256(token) }, include: { user: { include: { roles: { include: { building: { select: { id: true, name: true, code: true } } } }, owners: { where: { endedOn: null }, include: { flat: { select: { id: true, number: true, buildingId: true } } } } } } } });
  if (!s || s.expiresAt < new Date() || !s.user.active) return null;
  const role = s.user.roles.find((r) => r.buildingId === s.buildingId) ?? s.user.roles[0];
  if (!role) return null;
  const ctx: Ctx = { userId: s.userId, userName: s.user.name, role: role.role as RoleName, buildingId: role.buildingId, ip: (await client()).ip };
  return { id: s.id, ctx, user: { username: s.user.username, name: s.user.name, mustChangePassword: s.user.mustChangePassword }, building: role.building, buildings: s.user.roles.map((r) => r.building), flats: s.user.owners.map((o) => o.flat).filter((f) => f.buildingId === role.buildingId) };
});

export async function requireSession(p?: Permission) {
  const s = await getSession();
  if (!s) redirect("/login");
  if (s.user.mustChangePassword) redirect("/password");
  if (p && !can(s.ctx.role, p)) redirect(s.flats.length ? "/my" : "/");
  return s;
}

const FAKE = "scrypt$32768$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export async function login(usernameIn: string, password: string) {
  const username = usernameIn.trim().toLowerCase(), c = await client(), since = new Date(Date.now() - 15 * 60_000);
  const byUser = `u:${username.slice(0, 80)}`, byIp = `ip:${c.ip ?? "local"}`;
  const [a, b] = await Promise.all([db.loginAttempt.count({ where: { key: byUser, at: { gt: since } } }), db.loginAttempt.count({ where: { key: byIp, at: { gt: since } } })]);
  if (a >= 8 || b >= 40) throw new AppError("Too many attempts. Wait 15 minutes and try again.");
  const u = await db.user.findUnique({ where: { username }, include: { roles: true } });
  const ok = await verifyPassword(password, u?.passwordHash ?? FAKE);
  if (!u || !ok || !u.active || !u.roles.length) {
    await db.loginAttempt.createMany({ data: [{ key: byUser }, { key: byIp }] });
    throw new AppError("The login name or password is not right.");
  }
  await db.loginAttempt.deleteMany({ where: { key: byUser } });
  await openSession(u.id, u.roles[0].buildingId);
  await db.$transaction(async (tx) => { await tx.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } }); await audit(tx, { userId: u.id, userName: u.name, role: u.roles[0].role as RoleName, buildingId: u.roles[0].buildingId, ip: c.ip }, { action: "LOGIN", entity: "User", entityId: u.id, summary: `${u.username} signed in` }); });
}

export async function openSession(userId: string, buildingId: string) {
  const token = newToken(), c = await client(), expiresAt = new Date(Date.now() + DAYS * 864e5);
  await db.session.create({ data: { id: sha256(token), userId, buildingId, expiresAt, ip: c.ip, userAgent: c.ua } });
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: c.https, path: "/", expires: expiresAt });
}
export async function logout() {
  const jar = await cookies(), token = jar.get(COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { id: sha256(token) } });
  jar.delete(COOKIE);
}
export async function switchBuilding(buildingId: string) {
  const s = await getSession();
  if (!s || !s.buildings.some((b) => b.id === buildingId)) throw new AppError("You do not have access to that building.");
  await db.session.update({ where: { id: s.id }, data: { buildingId } });
}
export async function changePassword(current: string, next: string) {
  const s = await getSession();
  if (!s) throw new AppError("Sign in again.");
  checkStrength(next);
  const u = await db.user.findUniqueOrThrow({ where: { id: s.ctx.userId } });
  if (!(await verifyPassword(current, u.passwordHash))) throw new AppError("The current password is not right.");
  if (current === next) throw new AppError("Choose a new password.");
  await db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(next), mustChangePassword: false } });
  await db.session.deleteMany({ where: { userId: u.id, id: { not: s.id } } });
  await db.$transaction((tx) => audit(tx, s.ctx, { action: "PASSWORD", entity: "User", entityId: u.id, summary: `${u.username} changed their password` }));
}
