import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/cn";

export const buttonVariants = cva("inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-colors disabled:opacity-55 disabled:pointer-events-none [&_svg]:size-[1.05em] [&_svg]:shrink-0", {
  variants: {
    variant: {
      primary: "bg-navy text-white hover:bg-navy2",
      outline: "bg-paper border border-rule2 text-ink hover:border-ink",
      ghost: "text-ink hover:bg-none-w/60",
      danger: "bg-due text-white hover:bg-due/90",
      link: "text-adv underline decoration-adv/35 underline-offset-[3px] hover:decoration-adv !h-auto !px-0",
    },
    size: { md: "h-11 px-4", sm: "h-9 px-3 text-[0.95rem]", lg: "h-12 px-5 text-lg" },
  },
  defaultVariants: { variant: "primary", size: "md" },
});
export type ButtonProps = React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean };
export function Button({ className, variant, size, asChild, ...p }: ButtonProps) {
  const C = asChild ? Slot.Root : "button";
  return <C className={cn(buttonVariants({ variant, size }), className)} {...p} />;
}
