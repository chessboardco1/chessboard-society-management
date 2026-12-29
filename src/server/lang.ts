import { cookies } from "next/headers";
import { isLang, LANG_COOKIE, type Lang } from "@/lib/lang";
/** The language this person chose, from the cookie. English when nothing is chosen. */
export async function currentLang(): Promise<Lang> { const v = (await cookies()).get(LANG_COOKIE)?.value; return isLang(v) ? v : "en"; }
