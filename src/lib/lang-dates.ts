import type { Lang } from "./lang";
import { fmtDate, iso } from "./dates";

/** Month names for the Hindi and Gujarati screens. Index 0 is January. */
const MONTH_NAMES: Record<Lang, string[] | null> = {
  en: null,
  hi: ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"],
  gu: ["જાન્યુઆરી", "ફેબ્રુઆરી", "માર્ચ", "એપ્રિલ", "મે", "જૂન", "જુલાઈ", "ઓગસ્ટ", "સપ્ટેમ્બર", "ઓક્ટોબર", "નવેમ્બર", "ડિસેમ્બર"],
};
const ENGLISH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** 26 Jan 2027, or 26 जनवरी 2027 in Hindi. */
export function fmtDateL(lang: Lang, d: Date | string | null | undefined) {
  const names = MONTH_NAMES[lang];
  if (!names || !d) return fmtDate(d);
  const s = iso(d);
  return `${Number(s.slice(8, 10))} ${names[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
}

/** December 2026, or दिसंबर 2026 in Hindi. */
export function fmtMonthL(lang: Lang, d: Date | string) {
  const names = MONTH_NAMES[lang], s = iso(d);
  return `${names ? names[Number(s.slice(5, 7)) - 1] : ENGLISH[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
}

/** Turns the stored title "December 2026 maintenance" into the chosen language. Other titles are left as typed. */
export function billTitleL(lang: Lang, title: string) {
  const m = /^(January|February|March|April|May|June|July|August|September|October|November|December) (\d{4}) maintenance$/.exec(title);
  if (!m || lang === "en") return title;
  const names = MONTH_NAMES[lang]!, name = names[ENGLISH.indexOf(m[1])];
  return lang === "hi" ? `${name} ${m[2]} का रखरखाव` : `${name} ${m[2]} નિભાવ`;
}
