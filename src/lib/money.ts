// Rupee formatting. Values arrive as decimal strings so no float is ever involved in a sum.
type Moneyish = string | number | { toFixed(n: number): string };

function group(intPart: string) {
  if (intPart.length <= 3) return intPart;
  const last3 = intPart.slice(-3);
  return intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3;
}

/** ₹1,00,000 (paise only when there are any) */
export function inr(v: Moneyish, opts: { symbol?: boolean; paise?: boolean } = {}) {
  let s = typeof v === "string" ? v : v.toFixed(2);
  const neg = s.startsWith("-");
  if (neg) s = s.slice(1);
  const [i, f = ""] = s.split(".");
  const paise = (f + "00").slice(0, 2);
  const zero = /^0*$/.test(i) && paise === "00";
  return (neg && !zero ? "−" : "") + (opts.symbol === false ? "" : "₹") + group(i.replace(/^0+(?=\d)/, "")) + (opts.paise || paise !== "00" ? "." + paise : "");
}

/** ₹1.7L, ₹2.4Cr: for chart axes only */
export function inrShort(n: number) {
  const a = Math.abs(n), s = n < 0 ? "−" : "";
  const t = (x: number) => String(Math.round(x * 10) / 10);
  if (a >= 1e7) return `${s}₹${t(a / 1e7)}Cr`;
  if (a >= 1e5) return `${s}₹${t(a / 1e5)}L`;
  if (a >= 1e3) return `${s}₹${t(a / 1e3)}K`;
  return `${s}₹${t(a)}`;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const two = (n: number) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : ""));
function words(n: number): string {
  const out: string[] = [];
  if (n >= 1e7) { out.push(words(Math.floor(n / 1e7)) + " Crore"); n %= 1e7; }
  if (n >= 1e5) { out.push(two(Math.floor(n / 1e5)) + " Lakh"); n %= 1e5; }
  if (n >= 1e3) { out.push(two(Math.floor(n / 1e3)) + " Thousand"); n %= 1e3; }
  if (n >= 100) { out.push(ONES[Math.floor(n / 100)] + " Hundred"); n %= 100; }
  if (n) out.push(two(n));
  return out.join(" ");
}
export function inrWords(v: Moneyish) {
  const [i, f = "00"] = (typeof v === "string" ? v : v.toFixed(2)).split(".");
  const paise = Number((f + "00").slice(0, 2));
  return `Rupees ${words(Number(i)) || "Zero"}${paise ? ` and ${two(paise)} Paise` : ""} Only`;
}
