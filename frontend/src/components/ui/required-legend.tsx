import { UI_STRINGS } from "@/constants/ui-strings";
import { cn } from "@/lib/utils";

export function RequiredFieldsLegend({ className }: { className?: string }) {
  return (
    <p className={cn("text-xs text-slate-500", className)}>
      {UI_STRINGS.common.requiredFieldsPrefix}{" "}
      <span className="font-semibold text-red-600" aria-hidden="true">
        *
      </span>{" "}
      {UI_STRINGS.common.requiredFieldsSuffix}
    </p>
  );
}
