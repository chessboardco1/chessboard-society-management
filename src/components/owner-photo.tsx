import { Camera } from "lucide-react";
import { cn } from "@/lib/cn";
import { saveOwnerPhoto } from "@/app/actions";
import { FormDialog } from "./form";

/** The owner's photo, or initials in a pine circle until one is added. */
export function OwnerPhoto({ fileId, name, size = "lg" }: { fileId?: string | null; name?: string | null; size?: "sm" | "lg" }) {
  const box = cn("shrink-0 rounded-full object-cover ring-2 ring-navy ring-offset-2 ring-offset-paper", size === "lg" ? "size-24 text-3xl" : "size-14 text-xl");
  if (fileId) {
    // eslint-disable-next-line @next/next/no-img-element -- a stored file served by this app, not a remote image
    return <img src={`/api/files/${fileId}`} alt={name ? `Photo of ${name}` : "Owner's photo"} className={box} />;
  }
  const initials = (name ?? "").trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join("").toUpperCase() || "?";
  return <span aria-hidden className={cn(box, "flex items-center justify-center bg-navy font-semibold text-paper")}>{initials}</span>;
}

/** Opens a small form to choose the owner's photo. Only people who may edit the flat see it. */
export function OwnerPhotoButton({ flatId, name, hasPhoto, T = (x: string) => x }: { flatId: string; name: string; hasPhoto: boolean; T?: (x: string) => string }) {
  return (
    <FormDialog
      label={hasPhoto ? T("Change photo") : T("Add photo")}
      icon={<Camera />}
      size="sm"
      title={name}
      description={T("A clear photo of the owner. JPG, PNG or WebP, up to 8 MB.")}
      action={saveOwnerPhoto}
      hidden={{ flatId }}
      fields={[{ name: "photo", label: T("Photo"), type: "file", required: true, accept: "image/jpeg,image/png,image/webp" }]}
      submit={T("Save photo")}
    />
  );
}
