import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/form";
import { setup } from "@/app/actions";
import { db } from "@/server/core";
export const metadata: Metadata = { title: "First-time setup" };
export default async function Setup({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  if (await db.user.count()) redirect("/login");
  const { code } = await searchParams;
  return <><h1 className="mb-1">Make your login</h1><p className="mb-6 text-mute">This is done once. You will be in charge of the app, and can give logins to others later.</p><ActionForm action={setup} submit="Create and sign in" fields={[
    { name: "name", label: "Your name", required: true, autoComplete: "name" }, { name: "username", label: "Login name", required: true, autoComplete: "username", hint: "Small letters and numbers, for example admin" },
    { name: "password", label: "Password", type: "password", required: true, autoComplete: "new-password", hint: "At least 10 characters" }, { name: "again", label: "Password again", type: "password", required: true, autoComplete: "new-password" },
    ...(code ? [] : [{ name: "code", label: "Setup code", required: true, hint: "The SETUP_CODE line in the .env file" }]),
  ]} hidden={code ? { code } : undefined} /></>;
}
