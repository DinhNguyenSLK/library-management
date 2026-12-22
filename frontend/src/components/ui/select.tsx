import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

/**
 * Styled native `<select>` with consistent Flat 2.0 border, focus ring, and Lucide chevron
 * so every dropdown across MH01–MH36 matches `<Input>` and `<SearchableCombobox>`.
 */
export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, children, disabled, ...props }, ref) => (
    <div className="relative w-full">
      <select
        ref={ref}
        disabled={disabled}
        className={cn(
          "flex h-10 w-full appearance-none rounded-lg border border-slate-200/95 bg-white pl-3.5 pr-9 py-2 text-sm text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition-all hover:border-slate-300 focus-visible:border-[#2D7A62] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D7A62]/20 disabled:cursor-not-allowed disabled:border-slate-200/80 disabled:bg-slate-50 disabled:text-slate-500",
          className
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className={cn(
          "pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400",
          disabled && "opacity-55"
        )}
        aria-hidden="true"
      />
    </div>
  )
);
Select.displayName = "Select";
