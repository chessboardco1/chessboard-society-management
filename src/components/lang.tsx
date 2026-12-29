"use client";
import { createContext, useContext } from "react";
import { useRouter } from "next/navigation";
import { LANG_COOKIE, LANGS, t as translate, type Lang } from "@/lib/lang";

const Ctx = createContext<Lang>("en");
export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) { return <Ctx.Provider value={lang}>{children}</Ctx.Provider>; }
/** Text for the screen in the chosen language. */
export function useT() { const lang = useContext(Ctx); return (text: string, vars?: Record<string, string | number>) => translate(lang, text, vars); }
export function useLang() { return useContext(Ctx); }

/** Three buttons at the top: English, Hindi, Gujarati. The choice is kept on this device. */
export function LangSwitch({ className, light }: { className?: string; light?: boolean }) {
  const lang = useLang(), router = useRouter(), T = useT();
  const pick = (code: Lang) => { document.cookie = `${LANG_COOKIE}=${code}; path=/; max-age=31536000; samesite=lax`; router.refresh(); };
  return (
    <div role="group" aria-label={T("Language")} className={className}>
      {LANGS.map((l) => <button key={l.code} type="button" onClick={() => pick(l.code)} aria-pressed={lang === l.code} lang={l.code} className={`h-10 rounded-md px-3 text-base font-semibold ${light ? (lang === l.code ? "bg-navy text-white" : "text-navy hover:bg-navy/10") : lang === l.code ? "bg-white text-navy" : "text-white hover:bg-white/10"}`}>{l.name}</button>)}
    </div>
  );
}
