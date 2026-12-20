import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";

export interface PageHeaderProps {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  badge?: string;
  actions?: ReactNode;
}

/**
 * Shared screen header with deep library navy icon container, Vietnamese title, optional code badge,
 * and right-aligned navigation/action controls.
 */
export function PageHeader({ icon, title, subtitle, badge, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#1E3A5F] text-white shadow-xs">
          {icon}
        </div>
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">{title}</h1>
            {badge ? (
              <Badge variant="secondary" className="font-mono text-[11px]">
                {badge}
              </Badge>
            ) : null}
          </div>
          {subtitle ? <p className="text-sm text-slate-500">{subtitle}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
