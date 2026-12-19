import type { ReactNode } from "react";
import { UI_STRINGS } from "@/constants/ui-strings";

export interface PrintSheetProps {
  formCode: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
}

/**
 * Shared browser print wrapper (`@media print` — Stream D5) used across printable forms BM1–BM10.2.
 * Hidden on screen (`hidden print:block`) and rendered cleanly on A4 paper.
 */
export function PrintSheet({ formCode, title, subtitle, children }: PrintSheetProps) {
  return (
    <section className="hidden print:block bg-white text-black text-sm leading-normal">
      <header className="mb-6 border-b border-black pb-3">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide">
              {UI_STRINGS.app.printHeader}
            </p>
          </div>
          <p className="text-xs font-semibold">{formCode}</p>
        </div>
        <h1 className="mt-3 text-center text-lg font-bold uppercase">{title}</h1>
        {subtitle ? <p className="mt-1 text-center text-xs">{subtitle}</p> : null}
      </header>
      <div>{children}</div>
    </section>
  );
}
