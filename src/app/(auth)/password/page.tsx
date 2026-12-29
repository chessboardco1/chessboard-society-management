import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/form";
import { newPassword } from "@/app/actions";
import { getSession } from "@/server/auth";
export const metadata: Metadata = { title: "Change password" };
export default async function Password() {
  const s = await getSession();
  if (!s) redirect("/login");
  const first = s.user.mustChangePassword;
  return <><h1 className="mb-1">{first ? "Choose your password" : "Change password"}</h1><p className="mb-6 text-mute">{first ? "Your one-time password worked. Now choose one that only you know." : "Other devices will be signed out."}</p><ActionForm action={newPassword} submit="Save password" fields={[
    { name: "current", label: first ? "One-time password" : "Current password", type: "password", required: true, autoComplete: "current-password" }, { name: "password", label: "New password", type: "password", required: true, autoComplete: "new-password", hint: "At least 10 characters" }, { name: "again", label: "New password again", type: "password", required: true, autoComplete: "new-password" },
  ]} />{!first && <Link href="/" className="link mt-6 inline-block">Back</Link>}</>;
}
