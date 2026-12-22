import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface PageHeaderProps {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  badge?: string;
  tone?: "default" | "danger" | "warning";
  actions?: ReactNode;
}

const ICON_TONE_CLASSES = {
  default: "border-[#BFE0D4] bg-[#ECF6F2] text-[#2D7A62]",
  danger: "border-red-200/90 bg-red-50 text-red-600",
  warning: "border-amber-200/90 bg-amber-50 text-amber-700",
} as const;

/**
 * Shared Flat 2.0 screen header with semantic icon tile, crisp Vietnamese title,
 * inline screen/form code badge, and right-aligned action buttons.
 */
export function PageHeader({
  icon,
  title,
  subtitle,
  badge,
  tone = "default",
  actions,
}: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-4 pb-1 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border",
            ICON_TONE_CLASSES[tone]
          )}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[21px] font-bold leading-snug tracking-tight text-slate-900">
              {title}
            </h1>
            {badge ? (
              <Badge
                variant="secondary"
                className="shrink-0 border-slate-200/90 bg-white font-mono text-[11px] font-semibold text-slate-600"
              >
                {badge}
              </Badge>
            ) : null}
          </div>
          {subtitle ? (
            <p className="text-sm leading-relaxed text-slate-500">{subtitle}</p>
          ) : null}
        </div>
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}
