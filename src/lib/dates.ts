// Calendar dates travel as "YYYY-MM-DD" strings and are stored in DATE columns.
export type ISODate = string;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const isISODate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s + "T00:00:00Z").toISOString().startsWith(s);
export const toDate = (s: ISODate) => new Date(s + "T00:00:00Z");
const inIndia = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
/** DATE columns arrive as midnight UTC and are read as they are. A moment in time (createdAt and so on) gives its date in India. */
export const iso = (d: Date | string): ISODate => (typeof d === "string" ? d.slice(0, 10) : d.getTime() % 864e5 === 0 ? d.toISOString().slice(0, 10) : inIndia.format(d));

/** Today's date in India, whatever the server's time zone. */
let fixed: ISODate | null = null;
export const setTodayForTests = (d: ISODate | null) => { fixed = d; };
export const today = (): ISODate => fixed ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

export const monthStart = (s: ISODate): ISODate => s.slice(0, 7) + "-01";
export function addMonths(s: ISODate, n: number): ISODate {
  const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)) - 1 + n;
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
}
export function addDays(s: ISODate, n: number): ISODate {
  return iso(new Date(toDate(s).getTime() + n * 864e5));
}
export const monthEnd = (s: ISODate): ISODate => addDays(addMonths(s, 1), -1);
export const maxDate = (...d: ISODate[]) => d.reduce((a, b) => (a > b ? a : b));

/** 5 Jan 2027 */
export function fmtDate(d: Date | string | null | undefined) {
  if (!d) return "";
  const s = iso(d);
  return `${Number(s.slice(8, 10))} ${MON[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
}
/** January 2027 */
export function fmtMonth(d: Date | string) {
  const s = iso(d);
  return `${MONTH[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
}
export function fmtMonthShort(d: Date | string) {
  const s = iso(d);
  return `${MON[Number(s.slice(5, 7)) - 1]} ${s.slice(2, 4)}`;
}
/** 5 Jan 2027, 4:12 pm (India time) */
export function fmtDateTime(d: Date | string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(d));
}
/** Indian financial year, e.g. 2026-27 */
export function finYear(s: ISODate) {
  const y = Number(s.slice(0, 4)), start = Number(s.slice(5, 7)) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}
