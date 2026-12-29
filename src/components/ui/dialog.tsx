"use client";
import { Dialog as D } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export function DialogContent({ title, description, children, wide, keep }: { title: string; description?: string; children: React.ReactNode; wide?: boolean; /** Only the close button closes it */ keep?: boolean }) {
  return (
    <D.Portal>
      <D.Overlay className="fade fixed inset-0 z-50 bg-ink/45" />
      <D.Content
        aria-describedby={undefined}
        // With a keyboard, start in the first field. On a phone, do not throw up the on-screen keyboard.
        onOpenAutoFocus={(e) => { const box = e.currentTarget as HTMLElement, f = matchMedia("(pointer: fine)").matches && box.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea"); e.preventDefault(); (f || box).focus(); }}
        // Escape first closes an open list; a stray click outside never throws away a half-filled form.
        onEscapeKeyDown={(e) => { if (keep || document.activeElement?.getAttribute("aria-expanded") === "true") e.preventDefault(); }}
        onPointerDownOutside={(e) => { if (keep || (e.currentTarget as HTMLElement | null)?.querySelector("form")) e.preventDefault(); }}
        className={cn("rise fixed z-50 bg-paper outline-none shadow-xl overflow-y-auto overscroll-contain inset-x-0 bottom-0 max-h-[92dvh] rounded-t-xl sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-[6vh] sm:max-h-[88vh] sm:-translate-x-1/2 sm:rounded-md sm:w-[calc(100vw-2rem)]", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 bg-paper px-5 pt-5 pb-3">
          <div>
            <D.Title className="text-xl font-semibold leading-tight">{title}</D.Title>
            {description && <p className="mt-1 text-mute">{description}</p>}
          </div>
          <D.Close className="-mr-2 -mt-1 grid size-10 place-items-center rounded-md hover:bg-wash" aria-label="Close"><X className="size-5" /></D.Close>
        </div>
        <div className="px-5 pb-6">{children}</div>
      </D.Content>
    </D.Portal>
  );
}
