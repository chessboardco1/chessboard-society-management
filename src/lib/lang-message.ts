import type { Lang } from "./lang";
import { inr } from "./money";
import { fmtDate } from "./dates";
import { billTitleL, fmtDateL } from "./lang-dates";

type Amount = Parameters<typeof inr>[0];

/** The words a reminder for owners is written with. The English reads exactly as it always did. */
const WORDS: Record<Lang, { dear: string; member: string; payBy: string; pleasePay: string; thanks: string; items: (n: number) => string; less: (a: string) => string }> = {
  en: { dear: "Dear", member: "member", payBy: "Please pay by", pleasePay: "Please pay.", thanks: "Thank you.", items: (n) => `${n} pending items`, less: (a) => `(less ${a} already paid ahead)` },
  hi: { dear: "प्रिय", member: "सदस्य", payBy: "कृपया", pleasePay: "कृपया भुगतान करें।", thanks: "धन्यवाद।", items: (n) => `${n} बकाया मदें`, less: (a) => `(${a} पहले से दिए गए घटाकर)` },
  gu: { dear: "પ્રિય", member: "સભ્ય", payBy: "કૃપા કરીને", pleasePay: "કૃપા કરીને ચુકવો.", thanks: "આભાર.", items: (n) => `${n} બાકી બાબતો`, less: (a) => `(${a} અગાઉથી ચૂકવેલા બાદ કરીને)` },
};

/** What is owed, e.g. "Repair ₹2,000, December 2026 maintenance ₹6,500 (less ₹500 already paid ahead)". `advance` is null when there is none. */
export function owedWhat(lang: Lang, items: { title: string; due: Amount }[], advance: Amount | null) {
  const w = WORDS[lang];
  const list = items.length > 4 ? w.items(items.length) : items.map((i) => (items.length > 1 ? `${billTitleL(lang, i.title)} ${inr(i.due)}` : billTitleL(lang, i.title))).join(", ");
  return `${list}${advance !== null ? ` ${w.less(inr(advance))}` : ""}`;
}

/** A ready WhatsApp message to one flat, in the language of the screen it is made on. */
export function payMessage(lang: Lang, o: { owner: string | null; number: string; building: string; what: string; due: Amount; by?: Date | null; pay?: string | null }) {
  const w = WORDS[lang], owner = o.owner ?? w.member, amount = inr(o.due), pay = o.pay ? ` ${o.pay}` : "";
  if (lang === "en") return `Dear ${owner}, ${amount} is pending for flat ${o.number}, ${o.building}: ${o.what}.${o.by ? ` Please pay by ${fmtDate(o.by)}.` : " Please pay."}${pay} Thank you.`;
  if (lang === "hi") return `${w.dear} ${owner}, ${o.building} में फ्लैट ${o.number} का ${amount} बकाया है: ${o.what}।${o.by ? ` ${w.payBy} ${fmtDateL(lang, o.by)} तक भुगतान करें।` : ` ${w.pleasePay}`}${pay} ${w.thanks}`;
  return `${w.dear} ${owner}, ${o.building} માં ફ્લેટ ${o.number} નું ${amount} બાકી છે: ${o.what}.${o.by ? ` ${w.payBy} ${fmtDateL(lang, o.by)} સુધી ચુકવો.` : ` ${w.pleasePay}`}${pay} ${w.thanks}`;
}
