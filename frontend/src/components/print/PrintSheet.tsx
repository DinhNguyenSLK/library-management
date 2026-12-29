import type { ReactNode } from "react";
import { UI_STRINGS } from "@/constants/ui-strings";
import { formatDateVN, getTodayIsoVN } from "@/lib/formatters";

export interface PrintSheetProps {
  formCode: string;
  title: string;
  subtitle?: string;
  leftSignatureLabel?: string;
  rightSignatureLabel?: string;
  children: ReactNode;
}

/**
 * Shared browser print wrapper (`@media print` — Stream D5) used across printable forms BM1–BM10.2.
 * Hidden on screen (`hidden print:block`) and rendered cleanly on A4 paper.
 */
export function PrintSheet({
  formCode,
  title,
  subtitle,
  leftSignatureLabel,
  rightSignatureLabel,
  children,
}: PrintSheetProps) {
  const printedDateVN = formatDateVN(getTodayIsoVN());
  const hasSignatures = Boolean(leftSignatureLabel || rightSignatureLabel);

  return (
    <section
      data-form-code={formCode}
      className="hidden print:block bg-white text-black text-sm leading-normal"
    >
      <header className="mb-6 border-b border-black pb-3">
        <div className="flex items-start justify-between gap-4">
          <p className="text-xs font-semibold uppercase tracking-wide">
            {UI_STRINGS.app.printHeader}
          </p>
          <p className="text-[11px] italic tabular-nums">
            {UI_STRINGS.common.printDateLabel(printedDateVN)}
          </p>
        </div>
        <h1 className="mt-3 text-center text-lg font-bold uppercase">{title}</h1>
        {subtitle ? <p className="mt-1 text-center text-xs">{subtitle}</p> : null}
      </header>
      <div>{children}</div>
      {hasSignatures ? (
        <footer className="mt-8 grid grid-cols-2 gap-8 text-center text-xs break-inside-avoid">
          <div>
            {leftSignatureLabel ? (
              <>
                <p className="font-semibold">{leftSignatureLabel}</p>
                <p className="mt-0.5 italic text-neutral-700">
                  {UI_STRINGS.common.printSignatureHint}
                </p>
                <div className="h-16" />
              </>
            ) : null}
          </div>
          <div>
            {rightSignatureLabel ? (
              <>
                <p className="font-semibold">{rightSignatureLabel}</p>
                <p className="mt-0.5 italic text-neutral-700">
                  {UI_STRINGS.common.printSignatureHint}
                </p>
                <div className="h-16" />
              </>
            ) : null}
          </div>
        </footer>
      ) : null}
    </section>
  );
}
