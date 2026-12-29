import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/form";
import { signIn } from "@/app/actions";
import { getSession } from "@/server/auth";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import { LangSwitch } from "@/components/lang";
import { db } from "@/server/core";
export const metadata: Metadata = { title: "Sign in" };
export default async function Login() {
  const lang = await currentLang(), T = (x: string) => t(lang, x);
  if (await getSession()) redirect("/");
  if (!(await db.user.count())) redirect("/setup");
  return <><LangSwitch light className="mb-4 flex justify-end gap-1" /><h1 className="mb-1">{T("Sign in")}</h1><p className="mb-6 text-mute">{T("Use the login name the society gave you.")}</p><ActionForm action={signIn} submit={T("Sign in")} fields={[{ name: "username", label: T("Login name"), required: true, autoComplete: "username" }, { name: "password", label: T("Password"), type: "password", required: true, autoComplete: "current-password" }]} /><p className="mt-6 text-mute">{T("Forgot your password? Ask the society administrator to reset it.")}</p></>;
}
