import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookCheck,
  CalendarClock,
  Eye,
  FileSpreadsheet,
  Printer,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePickerVN } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FUNCTION_IDS } from "@/constants/permissions";
import { UI_STRINGS } from "@/constants/ui-strings";
import { useAuth } from "@/features/auth/context/use-auth";
import {
  bookCopyDetailQueryKey,
  getBookCopyDetailApi,
} from "@/features/books/api/books-api";
import { BookCopyDetailDialog } from "@/features/books/components/BookCopyDetailDialog";
import {
  exportOverdueBooksXlsxApi,
  getOverdueBooksReportApi,
  type OverdueBooksReportResponse,
  type OverdueReportPeriodType,
} from "@/features/reports/api/reports-api";
import { OverdueBooksPrintBM10_2 } from "@/features/reports/components/ReportPrintTemplates";
import { ApiError, triggerBrowserDownload } from "@/lib/api-client";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
  getTodayIsoVN,
  parseDateVN,
} from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { preventNonIntegerKeyDown } from "@/lib/validation";

const MIN_REPORT_YEAR = 1900;
const MAX_REPORT_YEAR = 2100;
const MONTH_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

type BannerState = {
  variant: "info" | "success" | "warning" | "error";
  message: string;
} | null;

function getCurrentMonthYearVN(): { month: number; year: number } {
  const [yStr, mStr] = getTodayIsoVN().split("-");
  return {
    month: Number(mStr),
    year: Number(yStr),
  };
}

function parseReportYear(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d{4}$/.test(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < MIN_REPORT_YEAR || num > MAX_REPORT_YEAR) {
    return null;
  }
  return num;
}

/**
 * MH18 — Overdue Books Report
 * ("Màn hình Báo cáo thống kê sách trả trễ", BM10.2, Formula 2.13,
 * supporting point-in-time daily snapshots and monthly/yearly overdue summaries).
 */
export function OverdueBooksReportPage() {
  const navigate = useNavigate();
  const { hasPermission, hasAnyPermission } = useAuth();
  const rep = UI_STRINGS.reports;

  const canSearchBooks = hasPermission(FUNCTION_IDS.SEARCH_BOOKS);
  const canBorrowBooks = hasPermission(FUNCTION_IDS.BORROW_BOOKS);
  const canReturnBooks = hasPermission(FUNCTION_IDS.RETURN_BOOKS);
  const canViewBorrowerInfo = hasAnyPermission([
    FUNCTION_IDS.MANAGE_READERS,
    FUNCTION_IDS.BORROW_BOOKS,
    FUNCTION_IDS.RETURN_BOOKS,
  ]);
  const showActionsColumn = canSearchBooks || canReturnBooks;

  const initialPeriod = getCurrentMonthYearVN();
  const [periodType, setPeriodType] = useState<OverdueReportPeriodType>("day");
  const [reportDateInput, setReportDateInput] = useState<string>(() =>
    formatDateVN(getTodayIsoVN())
  );
  const [monthInput, setMonthInput] = useState<string>(String(initialPeriod.month));
  const [yearInput, setYearInput] = useState<string>(String(initialPeriod.year));

  const [report, setReport] = useState<OverdueBooksReportResponse | null>(null);
  const [isDateDirty, setIsDateDirty] = useState<boolean>(true);
  const [isLoadingReport, setIsLoadingReport] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [banner, setBanner] = useState<BannerState>(null);
  const [viewingCopyId, setViewingCopyId] = useState<number | null>(null);

  const requestSeqRef = useRef(0);

  const copyDetailQuery = useQuery({
    queryKey: bookCopyDetailQueryKey(viewingCopyId ?? 0),
    queryFn: () => getBookCopyDetailApi(viewingCopyId!),
    enabled: viewingCopyId !== null && canSearchBooks,
    retry: false,
  });

  const runReport = useCallback(
    async (
      nextType: OverdueReportPeriodType,
      reportDateIso: string,
      month?: number,
      year?: number
    ) => {
      const reqId = ++requestSeqRef.current;
      setIsLoadingReport(true);
      setBanner(null);

      try {
        const data =
          nextType === "day"
            ? await getOverdueBooksReportApi(reportDateIso)
            : await getOverdueBooksReportApi(reportDateIso, {
                periodType: nextType,
                month,
                year,
              });
        if (reqId !== requestSeqRef.current) {
          return;
        }
        setReport(data);
        setIsDateDirty(false);
        if (data.items.length === 0) {
          setBanner({ variant: "info", message: rep.noOverdueBooksMessage });
        } else {
          setBanner({
            variant: "info",
            message: rep.overdueCountSummary(formatIntegerVN(data.total_overdue)),
          });
        }
      } catch (err) {
        if (reqId !== requestSeqRef.current) {
          return;
        }
        setReport(null);
        setIsDateDirty(true);
        const msg =
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError;
        setBanner({ variant: "error", message: msg });
      } finally {
        if (reqId === requestSeqRef.current) {
          setIsLoadingReport(false);
        }
      }
    },
    [rep]
  );

  // Table 5.37 #1: Default to today and auto-run report on load.
  useEffect(() => {
    void runReport("day", getTodayIsoVN());
    return () => {
      requestSeqRef.current += 1;
    };
  }, [runReport]);

  function handlePeriodTypeChange(nextType: OverdueReportPeriodType) {
    setPeriodType(nextType);
    setIsDateDirty(true);
    setBanner(null);
  }

  function handleDateChange(nextValue: string) {
    setReportDateInput(nextValue);
    setIsDateDirty(true);
    setBanner(null);
  }

  function handleMonthChange(nextMonth: string) {
    setMonthInput(nextMonth);
    setIsDateDirty(true);
    setBanner(null);
  }

  function handleYearChange(nextYear: string) {
    setYearInput(nextYear);
    setIsDateDirty(true);
    setBanner(null);
  }

  function handleGenerateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLoadingReport || isExporting) {
      return;
    }

    if (periodType === "day") {
      const parsedIso = parseDateVN(reportDateInput);
      if (!parsedIso) {
        requestSeqRef.current += 1;
        setReport(null);
        setIsDateDirty(true);
        setBanner({ variant: "error", message: rep.errors.reportDateInvalid });
        return;
      }
      void runReport("day", parsedIso);
      return;
    }

    const parsedYear = parseReportYear(yearInput);
    if (parsedYear === null) {
      requestSeqRef.current += 1;
      setReport(null);
      setIsDateDirty(true);
      setBanner({ variant: "error", message: rep.errors.yearInvalid });
      return;
    }

    if (periodType === "month") {
      const parsedMonth = Number(monthInput);
      if (!Number.isInteger(parsedMonth) || parsedMonth < 1 || parsedMonth > 12) {
        requestSeqRef.current += 1;
        setReport(null);
        setIsDateDirty(true);
        setBanner({ variant: "error", message: rep.errors.monthInvalid });
        return;
      }
      void runReport("month", getTodayIsoVN(), parsedMonth, parsedYear);
      return;
    }

    void runReport("year", getTodayIsoVN(), undefined, parsedYear);
  }

  const parsedCurrentIso = parseDateVN(reportDateInput);
  const reportPeriodType: OverdueReportPeriodType = report?.period_type ?? "day";
  const isPeriodMode = reportPeriodType === "month" || reportPeriodType === "year";

  const matchesCurrentInputs = (() => {
    if (!report || periodType !== reportPeriodType) {
      return false;
    }
    if (periodType === "day") {
      return parsedCurrentIso === report.report_date;
    }
    if (periodType === "month") {
      return (
        Number(monthInput) === report.month && yearInput.trim() === String(report.year)
      );
    }
    return yearInput.trim() === String(report.year);
  })();

  const canPrintOrExport =
    !isLoadingReport &&
    !isDateDirty &&
    report !== null &&
    report.items.length > 0 &&
    matchesCurrentInputs;

  const todayIso = getTodayIsoVN();
  const currentPeriod = getCurrentMonthYearVN();
  const dateStatus = (() => {
    if (!report) {
      return null;
    }
    if (reportPeriodType === "day") {
      if (report.report_date < todayIso) {
        return {
          label: rep.overdueStatusHistorical,
          hint: rep.overdueStatusHistoricalHint,
          variant: "available" as const,
        };
      }
      if (report.report_date === todayIso) {
        return {
          label: rep.overdueStatusToday,
          hint: rep.overdueStatusTodayHint,
          variant: "warning" as const,
        };
      }
      return {
        label: rep.overdueStatusProjected,
        hint: rep.overdueStatusProjectedHint,
        variant: "secondary" as const,
      };
    }

    const rYear = report.year ?? currentPeriod.year;
    const rMonth = reportPeriodType === "month" ? (report.month ?? 1) : 12;
    const rStartMonth = reportPeriodType === "month" ? (report.month ?? 1) : 1;
    if (rYear < currentPeriod.year || (rYear === currentPeriod.year && rMonth < currentPeriod.month)) {
      return {
        label: rep.periodStatusOfficial,
        hint: rep.periodStatusOfficialHint,
        variant: "available" as const,
      };
    }
    if (
      rYear > currentPeriod.year ||
      (rYear === currentPeriod.year && rStartMonth > currentPeriod.month)
    ) {
      return {
        label: rep.periodStatusFuture,
        hint: rep.periodStatusFutureHint,
        variant: "secondary" as const,
      };
    }
    return {
      label: rep.periodStatusProvisional,
      hint: rep.periodStatusProvisionalHint,
      variant: "warning" as const,
    };
  })();

  const resolvedHeaderValue = report
    ? reportPeriodType === "day"
      ? formatDateVN(report.report_date)
      : report.period_label ||
        (reportPeriodType === "month" && report.month && report.year
          ? rep.formatReportPeriod(report.month, report.year)
          : report.year
            ? rep.formatYearPeriod(report.year)
            : formatDateVN(report.report_date))
    : "—";

  const colSpanCount = (isPeriodMode ? 7 : 5) + (showActionsColumn ? 1 : 0);

  function handlePrintReport() {
    if (!canPrintOrExport) {
      return;
    }
    window.print();
  }

  async function handleExportExcel() {
    if (!canPrintOrExport || !report || isExporting) {
      return;
    }
    const reqId = requestSeqRef.current;
    setIsExporting(true);
    setBanner(null);
    try {
      const { blob, filename } =
        reportPeriodType === "day"
          ? await exportOverdueBooksXlsxApi(report.report_date)
          : await exportOverdueBooksXlsxApi(report.report_date, {
              periodType: reportPeriodType,
              month: report.month ?? undefined,
              year: report.year ?? undefined,
            });
      const dateTokens = formatDateVN(report.report_date).replace(/\//g, "_");
      const fallbackName =
        reportPeriodType === "year" && report.year
          ? `BM10_2_SachTraTre_Nam_${String(report.year).padStart(4, "0")}.xlsx`
          : reportPeriodType === "month" && report.month && report.year
            ? `BM10_2_SachTraTre_T${String(report.month).padStart(2, "0")}_${String(report.year).padStart(4, "0")}.xlsx`
            : `BM10_2_SachTraTre_${dateTokens}.xlsx`;
      const resolvedName = filename || fallbackName;
      triggerBrowserDownload(blob, resolvedName);
      if (reqId === requestSeqRef.current) {
        setBanner({
          variant: "success",
          message: rep.exportSuccessMessage(resolvedName),
        });
      }
    } catch (err) {
      if (reqId === requestSeqRef.current) {
        const msg =
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError;
        setBanner({ variant: "error", message: msg });
      }
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <>
      <div className="space-y-6 print:hidden">
        <PageHeader
          icon={<CalendarClock className="h-5 w-5" aria-hidden="true" />}
          title={rep.overdueReportTitle}
          subtitle={rep.overdueReportSubtitle}
          actions={
            <>
              <Button
                id="butInBaoCao"
                data-testid="butInBaoCao"
                type="button"
                variant="outline"
                disabled={!canPrintOrExport}
                title={
                  canPrintOrExport || isLoadingReport
                    ? undefined
                    : isDateDirty || !matchesCurrentInputs
                      ? UI_STRINGS.common.disabledReasons.reportDirtyRecompute
                      : UI_STRINGS.common.disabledReasons.reportEmptyNoExport
                }
                onClick={handlePrintReport}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>{rep.printReportButton}</span>
              </Button>
              <Button
                id="butXuatExcel"
                data-testid="butXuatExcel"
                type="button"
                variant="outline"
                disabled={!canPrintOrExport || isExporting}
                title={
                  canPrintOrExport || isLoadingReport || isExporting
                    ? undefined
                    : isDateDirty || !matchesCurrentInputs
                      ? UI_STRINGS.common.disabledReasons.reportDirtyRecompute
                      : UI_STRINGS.common.disabledReasons.reportEmptyNoExport
                }
                onClick={() => void handleExportExcel()}
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isExporting ? rep.exportingExcelButton : rep.exportExcelButton}
                </span>
              </Button>
              <Button
                id="butQuayLai"
                data-testid="butQuayLai"
                type="button"
                variant="outline"
                onClick={() => navigate("/")}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>{UI_STRINGS.common.back}</span>
              </Button>
            </>
          }
        />

        {/* Period Selection Card */}
        <Card>
          <CardContent className="pt-6">
            <form
              onSubmit={handleGenerateSubmit}
              className="flex flex-wrap items-end gap-4"
              noValidate
            >
              <div className="w-full space-y-1.5 sm:w-44">
                <Label htmlFor="cboLoaiKyBaoCao">{rep.periodTypeLabel}</Label>
                <Select
                  id="cboLoaiKyBaoCao"
                  data-testid="cboLoaiKyBaoCao"
                  value={periodType}
                  onChange={(e) =>
                    handlePeriodTypeChange(e.target.value as OverdueReportPeriodType)
                  }
                >
                  <option value="day">{rep.periodTypeDay}</option>
                  <option value="month">{rep.periodTypeMonth}</option>
                  <option value="year">{rep.periodTypeYear}</option>
                </Select>
              </div>

              {periodType === "day" ? (
                <div className="w-full space-y-1.5 sm:w-56">
                  <Label htmlFor="dtpNgayBaoCao" required>
                    {rep.reportDateInputLabel}
                  </Label>
                  <DatePickerVN
                    id="dtpNgayBaoCao"
                    data-testid="dtpNgayBaoCao"
                    value={reportDateInput}
                    onChange={handleDateChange}
                  />
                </div>
              ) : (
                <>
                  {periodType === "month" ? (
                    <div className="w-full space-y-1.5 sm:w-40">
                      <Label htmlFor="cboThang" required>
                        {rep.monthLabel}
                      </Label>
                      <Select
                        id="cboThang"
                        data-testid="cboThang"
                        value={monthInput}
                        onChange={(e) => handleMonthChange(e.target.value)}
                      >
                        {MONTH_VALUES.map((m) => (
                          <option key={m} value={String(m)}>
                            {rep.monthOptionLabel(m)}
                          </option>
                        ))}
                      </Select>
                    </div>
                  ) : null}

                  <div className="w-full space-y-1.5 sm:w-36">
                    <Label htmlFor="numNam" required>
                      {rep.yearLabel}
                    </Label>
                    <Input
                      id="numNam"
                      data-testid="numNam"
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      placeholder={rep.yearPlaceholder}
                      className="tabular-nums"
                      value={yearInput}
                      onKeyDown={(e) => preventNonIntegerKeyDown(e)}
                      onChange={(e) => handleYearChange(e.target.value)}
                    />
                  </div>
                </>
              )}

              <div className="flex items-center">
                <Button
                  id="butLapBaoCao"
                  data-testid="butLapBaoCao"
                  type="submit"
                  disabled={isLoadingReport || isExporting}
                >
                  <CalendarClock className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isLoadingReport ? rep.generatingButton : rep.generateButton}
                  </span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {banner && banner.variant !== "info" ? (
          <Alert id="lblThongBao" data-testid="lblThongBao" variant={banner.variant}>
            {banner.message}
          </Alert>
        ) : null}

        {/* BM10.2 Report Card (`lblNgayBaoCao`, `tblSachTraTre`) */}
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">{rep.bm10_2PrintTitle}</CardTitle>
                {dateStatus ? (
                  <Badge
                    id="lblTrangThaiBaoCao"
                    data-testid="lblTrangThaiBaoCao"
                    variant={dateStatus.variant}
                    title={dateStatus.hint}
                  >
                    {dateStatus.label}
                  </Badge>
                ) : null}
              </div>
              <p className="text-sm text-slate-600">
                <span>
                  {reportPeriodType === "day"
                    ? rep.reportDateHeaderLabel
                    : rep.reportPeriodLabel}
                  :{" "}
                </span>
                <span
                  id="lblNgayBaoCao"
                  data-testid="lblNgayBaoCao"
                  className="font-semibold text-slate-900 tabular-nums"
                >
                  {resolvedHeaderValue}
                </span>
              </p>
              {dateStatus ? (
                <p className="text-xs text-slate-500">{dateStatus.hint}</p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {isPeriodMode && report && report.total_overdue > 0 ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-lg border border-red-200/80 bg-red-50/70 px-2.5 py-1 font-medium text-red-700 tabular-nums">
                    {rep.overduePeriodSummaryStillOpen}:{" "}
                    {formatIntegerVN(report.still_overdue_count ?? 0)}
                  </span>
                  <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700 tabular-nums">
                    {rep.overduePeriodSummaryReturned}:{" "}
                    {formatIntegerVN(report.returned_late_count ?? 0)}
                  </span>
                  <span className="rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1 font-semibold text-amber-900 tabular-nums">
                    {rep.overduePeriodSummaryFine}:{" "}
                    {formatCurrencyVND(report.total_late_fine ?? 0)}
                  </span>
                </div>
              ) : null}
              {banner && banner.variant === "info" ? (
                <div
                  id="lblThongBao"
                  data-testid="lblThongBao"
                  className={
                    report && report.total_overdue > 0
                      ? "rounded-xl border border-red-200/85 bg-red-50/75 px-4 py-2.5 text-right text-sm font-semibold text-red-700 tabular-nums"
                      : "rounded-xl border border-[#BFE0D4] bg-[#ECF6F2]/70 px-4 py-2.5 text-right text-sm font-semibold text-[#1B4D3E] tabular-nums"
                  }
                >
                  {banner.message}
                </div>
              ) : null}
            </div>
          </CardHeader>

          <CardContent className="table-flush p-0">
            <Table id="tblSachTraTre" data-testid="tblSachTraTre">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16 text-center">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead className="w-32">{rep.colCopyId}</TableHead>
                  <TableHead>{rep.colBookTitle}</TableHead>
                  <TableHead className="w-36 text-center">
                    {rep.colBorrowDate}
                  </TableHead>
                  {isPeriodMode ? (
                    <TableHead className="w-44 text-center">
                      {rep.overdueColStatusReturn}
                    </TableHead>
                  ) : null}
                  <TableHead className="w-36 text-right">
                    {rep.colOverdueDays}
                  </TableHead>
                  {isPeriodMode ? (
                    <TableHead className="w-32 text-right">
                      {rep.overdueColLateFine}
                    </TableHead>
                  ) : null}
                  {showActionsColumn ? (
                    <TableHead className="w-48 text-right">
                      {UI_STRINGS.common.actions}
                    </TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoadingReport ? (
                  <TableRow>
                    <TableCell
                      colSpan={colSpanCount}
                      className="py-8 text-center text-slate-500"
                    >
                      {UI_STRINGS.app.loading}
                    </TableCell>
                  </TableRow>
                ) : !report ? (
                  <TableRow>
                    <TableCell
                      colSpan={colSpanCount}
                      className="py-8 text-center text-slate-500"
                    >
                      {rep.noReportDataYet}
                    </TableCell>
                  </TableRow>
                ) : report.items.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={colSpanCount}
                      className="py-8 text-center text-slate-500"
                    >
                      {rep.noOverdueBooksMessage}
                    </TableCell>
                  </TableRow>
                ) : (
                  report.items.map((item, idx) => {
                    const isReturnedLate = Boolean(item.is_returned);
                    return (
                      <TableRow
                        key={`${item.copy_id}-${item.borrow_date}-${idx}`}
                        className={cn(
                          isReturnedLate
                            ? "bg-slate-50/70 opacity-80 hover:opacity-100"
                            : "bg-red-50/25 hover:bg-red-50/45"
                        )}
                      >
                        <TableCell className="text-center tabular-nums text-slate-500">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="font-mono text-sm font-medium text-slate-700 tabular-nums whitespace-nowrap">
                          {item.copy_id}
                        </TableCell>
                        <TableCell className="font-medium text-slate-900">
                          {canSearchBooks ? (
                            <button
                              type="button"
                              onClick={() => setViewingCopyId(item.copy_id)}
                              className="text-left font-medium text-slate-900 underline-offset-4 hover:text-[#1B4D3E] hover:underline cursor-pointer"
                            >
                              {item.title}
                            </button>
                          ) : (
                            <span>{item.title}</span>
                          )}
                          {item.reader_name ? (
                            <div className="mt-0.5 text-xs font-normal text-slate-500">
                              {rep.drillDownColReader}:{" "}
                              <span className="font-medium text-slate-700">
                                {item.reader_name}
                              </span>
                              {item.reader_id ? (
                                <span className="ml-1 font-mono text-[11px] text-slate-400">
                                  (#{item.reader_id})
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-center tabular-nums text-slate-700">
                          {formatDateVN(item.borrow_date)}
                        </TableCell>
                        {isPeriodMode ? (
                          <TableCell className="text-center">
                            {isReturnedLate && item.return_date ? (
                              <Badge variant="secondary" className="text-[11px]">
                                {rep.overdueReturnedLateBadge(
                                  formatDateVN(item.return_date)
                                )}
                              </Badge>
                            ) : (
                              <Badge variant="danger" className="text-[11px]">
                                {rep.overdueStillOpenBadge}
                              </Badge>
                            )}
                          </TableCell>
                        ) : null}
                        <TableCell className="text-right tabular-nums">
                          <Badge
                            variant={isReturnedLate ? "warning" : "danger"}
                            className="tabular-nums font-semibold"
                          >
                            {formatIntegerVN(item.overdue_days)}
                          </Badge>
                        </TableCell>
                        {isPeriodMode ? (
                          <TableCell className="text-right text-sm font-medium tabular-nums text-slate-800 whitespace-nowrap">
                            {formatCurrencyVND(item.late_fine ?? 0)}
                          </TableCell>
                        ) : null}
                        {showActionsColumn ? (
                          <TableCell className="whitespace-nowrap text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {canSearchBooks ? (
                                <Button
                                  id={`butXemSachQuaHan-${item.copy_id}`}
                                  data-testid={`butXemSachQuaHan-${item.copy_id}`}
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 gap-1 px-2 text-[11px]"
                                  onClick={() => setViewingCopyId(item.copy_id)}
                                >
                                  <Eye className="h-3 w-3" aria-hidden="true" />
                                  <span>{rep.overdueViewCopyAction}</span>
                                </Button>
                              ) : null}
                              {!isReturnedLate && canReturnBooks && item.reader_id ? (
                                <Button
                                  id={`butNhanTraQuaHan-${item.copy_id}`}
                                  data-testid={`butNhanTraQuaHan-${item.copy_id}`}
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 gap-1 border-[#BFE0D4] bg-[#ECF6F2]/70 px-2 text-[11px] text-[#1B4D3E] hover:border-[#2D7A62] hover:bg-[#ECF6F2]"
                                  onClick={() =>
                                    navigate(
                                      `/circulation/returns/new?readerId=${item.reader_id}`
                                    )
                                  }
                                >
                                  <BookCheck className="h-3 w-3" aria-hidden="true" />
                                  <span>{rep.overdueReceiveReturnAction}</span>
                                </Button>
                              ) : null}
                            </div>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Direct Book Copy Drill-Down Dialog (MH18) */}
      {canSearchBooks ? (
        <BookCopyDetailDialog
          copyId={viewingCopyId}
          detail={copyDetailQuery.data ?? null}
          isLoading={copyDetailQuery.isLoading}
          errorMessage={
            copyDetailQuery.isError
              ? copyDetailQuery.error instanceof ApiError
                ? copyDetailQuery.error.message
                : UI_STRINGS.errors.unexpectedError
              : null
          }
          canViewBorrowerInfo={canViewBorrowerInfo}
          canBorrowBooks={canBorrowBooks}
          canReturnBooks={canReturnBooks}
          onQuickBorrow={() => {
            setViewingCopyId(null);
            navigate("/circulation/borrows/new");
          }}
          onQuickReturn={(readerId) => {
            setViewingCopyId(null);
            navigate(`/circulation/returns/new?readerId=${readerId}`);
          }}
          onClose={() => setViewingCopyId(null)}
        />
      ) : null}

      {/* Browser Print View (BM10.2 — Stream D5) */}
      <OverdueBooksPrintBM10_2 report={canPrintOrExport ? report : null} />
    </>
  );
}
