import { PrintSheet } from "@/components/print/PrintSheet";
import { UI_STRINGS } from "@/constants/ui-strings";
import type {
  BorrowsByGenreReportResponse,
  OverdueBooksReportResponse,
} from "@/features/reports/api/reports-api";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
  formatPercentVN,
} from "@/lib/formatters";

/**
 * Browser print template for Form BM10.1 — Borrowing Statistics by Genre
 * ("Báo Cáo Thống Kê Tình Hình Mượn Sách Theo Thể Loại", MH17, Table 2.14).
 */
export function BorrowsByGenrePrintBM10_1({
  report,
}: {
  report: BorrowsByGenreReportResponse | null;
}) {
  if (!report || report.items.length === 0) {
    return null;
  }
  const rep = UI_STRINGS.reports;

  const subtitle =
    report.period_label ||
    (report.period_type === "year"
      ? rep.formatYearPeriod(report.year)
      : report.period_type === "range"
        ? rep.formatRangePeriod(
            report.start_month ?? report.month,
            report.end_month ?? report.month,
            report.year
          )
        : rep.formatReportPeriod(report.month, report.year));

  return (
    <PrintSheet
      formCode="BM10.1"
      title={rep.bm10_1PrintTitle}
      subtitle={subtitle}
      rightSignatureLabel={UI_STRINGS.common.printPreparedByLabel}
    >
      <table className="w-full border-collapse border border-black text-xs">
        <thead>
          <tr>
            <th className="w-14 border border-black px-2 py-1.5 text-center font-semibold">
              {UI_STRINGS.common.stt}
            </th>
            <th className="border border-black px-2 py-1.5 text-left font-semibold">
              {rep.colGenreName}
            </th>
            <th className="w-36 border border-black px-2 py-1.5 text-right font-semibold">
              {rep.colBorrowCount}
            </th>
            <th className="w-28 border border-black px-2 py-1.5 text-right font-semibold">
              {rep.colRatio}
            </th>
          </tr>
        </thead>
        <tbody>
          {report.items.map((item, idx) => (
            <tr key={item.genre_id}>
              <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                {idx + 1}
              </td>
              <td className="border border-black px-2 py-1.5">{item.genre_name}</td>
              <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                {formatIntegerVN(item.borrow_count)}
              </td>
              <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                {formatPercentVN(item.ratio)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td
              colSpan={2}
              className="border border-black px-2 py-2 text-right font-semibold"
            >
              {rep.totalBorrowsLabel}:
            </td>
            <td className="border border-black px-2 py-2 text-right font-bold tabular-nums">
              {formatIntegerVN(report.total_borrows)}
            </td>
            <td className="border border-black px-2 py-2 text-right font-bold tabular-nums">
              {formatPercentVN(report.total_borrows > 0 ? 100 : 0)}
            </td>
          </tr>
        </tfoot>
      </table>
    </PrintSheet>
  );
}

/**
 * Browser print template for Form BM10.2 — Daily Overdue Books Report
 * ("Báo Cáo Thống Kê Sách Trả Trễ", MH18, Table 2.15).
 */
export function OverdueBooksPrintBM10_2({
  report,
}: {
  report: OverdueBooksReportResponse | null;
}) {
  if (!report || report.items.length === 0) {
    return null;
  }
  const rep = UI_STRINGS.reports;
  const isPeriodMode =
    report.period_type === "month" || report.period_type === "year";
  const subtitle =
    report.period_label || rep.bm10_2PrintDatePrefix(formatDateVN(report.report_date));

  return (
    <PrintSheet
      formCode="BM10.2"
      title={rep.bm10_2PrintTitle}
      subtitle={subtitle}
      rightSignatureLabel={UI_STRINGS.common.printPreparedByLabel}
    >
      <table className="w-full border-collapse border border-black text-xs">
        <thead>
          <tr>
            <th className="w-14 border border-black px-2 py-1.5 text-center font-semibold">
              {UI_STRINGS.common.stt}
            </th>
            <th className="border border-black px-2 py-1.5 text-left font-semibold">
              {rep.colBookTitle}
            </th>
            <th className="w-28 border border-black px-2 py-1.5 text-center font-semibold">
              {rep.colBorrowDate}
            </th>
            {isPeriodMode ? (
              <th className="w-36 border border-black px-2 py-1.5 text-center font-semibold">
                {rep.overdueColStatusReturn}
              </th>
            ) : null}
            <th className="w-32 border border-black px-2 py-1.5 text-right font-semibold">
              {rep.colOverdueDays}
            </th>
            {isPeriodMode ? (
              <th className="w-28 border border-black px-2 py-1.5 text-right font-semibold">
                {rep.overdueColLateFine}
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {report.items.map((item, idx) => (
            <tr key={`${item.copy_id}-${item.borrow_date}-${idx}`}>
              <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                {idx + 1}
              </td>
              <td className="border border-black px-2 py-1.5">{item.title}</td>
              <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                {formatDateVN(item.borrow_date)}
              </td>
              {isPeriodMode ? (
                <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                  {item.is_returned && item.return_date
                    ? rep.overdueReturnedLateBadge(formatDateVN(item.return_date))
                    : rep.overdueStillOpenBadge}
                </td>
              ) : null}
              <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                {formatIntegerVN(item.overdue_days)}
              </td>
              {isPeriodMode ? (
                <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                  {formatCurrencyVND(item.late_fine ?? 0)}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-right text-xs font-semibold tabular-nums">
        {rep.overdueCountSummary(formatIntegerVN(report.total_overdue))}
        {isPeriodMode && (report.total_late_fine ?? 0) > 0
          ? ` · ${rep.overduePeriodSummaryFine}: ${formatCurrencyVND(report.total_late_fine ?? 0)}`
          : ""}
      </p>
    </PrintSheet>
  );
}
