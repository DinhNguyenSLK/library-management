import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "border-transparent bg-[#2D7A62] text-white",
        secondary: "border-slate-200/90 bg-slate-100/80 text-slate-700",
        available: "border-emerald-200/90 bg-emerald-50 text-emerald-700",
        borrowed: "border-sky-200/90 bg-sky-50 text-sky-700",
        retired: "border-slate-200 bg-slate-100 text-slate-500",
        warning: "border-amber-200/90 bg-amber-50 text-amber-800",
        danger: "border-red-200/90 bg-red-50 text-red-700",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
