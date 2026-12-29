"use client";
import { useRouter } from "next/navigation";
import { logSpend } from "@/app/actions";
import { useT } from "./lang";
import { ActionForm } from "./form";

/** The owner's form for something they paid for. Saving takes them to their list, where the claim button waits. */
export function OwnerSpendForm({ flats, categories, today }: { flats: { value: string; label: string }[]; categories: { value: string; label: string }[]; today: string }) {
  const router = useRouter(), T = useT();
  return (
    <ActionForm
      action={logSpend}
      submit={T("Save spend")}
      onDone={() => router.push("/my/spend")}
      fields={[
        { name: "flatId", label: T("Flat"), type: "select", required: true, options: flats, value: flats[0]?.value },
        { name: "description", label: T("What did you pay for?"), required: true, placeholder: "Plumber for the tank pipe" },
        { name: "amount", label: T("Amount paid"), type: "money", required: true, half: true },
        { name: "date", label: T("Date paid"), type: "date", required: true, value: today, half: true },
        { name: "categoryId", label: T("Category"), type: "select", required: true, options: categories },
        { name: "bill", label: T("Bill or receipt photo (optional)"), type: "file", accept: "image/jpeg,image/png,image/webp,application/pdf" },
      ]}
    />
  );
}
