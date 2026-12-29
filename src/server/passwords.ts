import { randomBytes, randomInt, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { AppError } from "./core";

const N = 32768, r = 8, p = 1, LEN = 32;
const derive = (pw: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scrypt(pw.normalize("NFKC"), salt, LEN, { N, r, p, maxmem: 128 * N * r * 2 }, (e, k) => (e ? no(e) : ok(k))));

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `scrypt$${N}$${salt.toString("base64")}$${(await derive(pw, salt)).toString("base64")}`;
}
export async function verifyPassword(pw: string, stored: string) {
  const [, , salt, key] = stored.split("$");
  const want = Buffer.from(key, "base64"), got = await derive(pw, Buffer.from(salt, "base64"));
  return want.length === got.length && timingSafeEqual(want, got);
}
export function checkStrength(pw: string) {
  if (pw.length < 10) throw new AppError("Use at least 10 characters.");
  if (/^(.)\1+$/.test(pw) || /^(password|1234567890|qwertyuiop)/i.test(pw)) throw new AppError("That password is too easy to guess.");
}
/** Readable one-time password: no 0/O, 1/l. */
export function tempPassword() {
  const A = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => A[randomInt(A.length)]).join("")).join("-");
}
export const newToken = () => randomBytes(32).toString("base64url");
export const sha256 = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
