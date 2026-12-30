import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  BarChart3,
  ChevronRight,
  FileSpreadsheet,
  Printer,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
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
  exportBorrowsByGenreXlsxApi,
  getBorrowsByGenreDetailsApi,
  getBorrowsByGenreReportApi,
  type BorrowsByGenreReportResponse,
  type GenreReportPeriodType,
} from "@/features/reports/api/reports-api";
import { GenreBorrowDrillDownDialog } from "@/features/reports/components/GenreBorrowDrillDownDialog";
import { BorrowsByGenrePrintBM10_1 } from "@/features/reports/components/ReportPrintTemplates";
import { ApiError, triggerBrowserDownload } from "@/lib/api-client";
import {
  formatIntegerVN,
  formatPercentVN,
  getTodayIsoVN,
} from "@/lib/formatters";
import { preventNonIntegerKeyDown } from "@/lib/validation";

const MIN_REPORT_YEAR = 1900;
const MAX_REPORT_YEAR = 2100;
const MONTH_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const QUARTERS = [
  { q: 1, start: 1, end: 3 },
  { q: 2, start: 4, end: 6 },
  { q: 3, start: 7, end: 9 },
  { q: 4, start: 10, end: 12 },
] as const;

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
 * MH17 — Borrowing Statistics by Genre
 * ("Màn hình Báo cáo thống kê tình hình mượn sách theo thể loại", BM10.1, Formula 2.12,
 * supporting monthly, month-range/quarterly, and yearly periods).
 */
export function BorrowsByGenreReportPage() {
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

  const initialPeriod = getCurrentMonthYearVN();
  const [periodType, setPeriodType] = useState<GenreReportPeriodType>("month");
  const [monthInput, setMonthInput] = useState<string>(String(initialPeriod.month));
  const [startMonthInput, setStartMonthInput] = useState<string>("1");
  const [endMonthInput, setEndMonthInput] = useState<string>(
    String(initialPeriod.month)
  );
  const [yearInput, setYearInput] = useState<string>(String(initialPeriod.year));

  const [report, setReport] = useState<BorrowsByGenreReportResponse | null>(null);
  const [isPeriodDirty, setIsPeriodDirty] = useState<boolean>(true);
  const [isLoadingReport, setIsLoadingReport] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [banner, setBanner] = useState<BannerState>(null);

  const [drillDownTarget, setDrillDownTarget] = useState<{
    periodType: GenreReportPeriodType;
    month: number;
    startMonth: number;
    endMonth: number;
    year: number;
    periodLabel: string;
    genreId: number | null;
    genreName: string | null;
  } | null>(null);
  const [viewingCopyId, setViewingCopyId] = useState<number | null>(null);

  const requestSeqRef = useRef(0);

  const drillDownQuery = useQuery({
    queryKey: [
      "reports",
      "borrows-by-genre",
      "details",
      drillDownTarget?.periodType ?? "month",
      drillDownTarget?.year ?? 0,
      drillDownTarget?.startMonth ?? 0,
      drillDownTarget?.endMonth ?? 0,
      drillDownTarget?.genreId ?? "all",
    ],
    queryFn: () =>
      drillDownTarget!.periodType === "month"
        ? getBorrowsByGenreDetailsApi(
            drillDownTarget!.month,
            drillDownTarget!.year,
            drillDownTarget!.genreId
          )
        : getBorrowsByGenreDetailsApi(
            drillDownTarget!.month,
            drillDownTarget!.year,
            drillDownTarget!.genreId,
            {
              periodType: drillDownTarget!.periodType,
              startMonth: drillDownTarget!.startMonth,
              endMonth: drillDownTarget!.endMonth,
            }
          ),
    enabled: drillDownTarget !== null,
    retry: false,
  });

  const copyDetailQuery = useQuery({
    queryKey: bookCopyDetailQueryKey(viewingCopyId ?? 0),
    queryFn: () => getBookCopyDetailApi(viewingCopyId!),
    enabled: viewingCopyId !== null && canSearchBooks,
    retry: false,
  });

  const runReport = useCallback(
    async (
      nextPeriodType: GenreReportPeriodType,
      month: number,
      year: number,
      startMonth: number,
      endMonth: number
    ) => {
      const reqId = ++requestSeqRef.current;
      setIsLoadingReport(true);
      setBanner(null);

      try {
        const data =
          nextPeriodType === "month"
            ? await getBorrowsByGenreReportApi(month, year)
            : await getBorrowsByGenreReportApi(month, year, {
                periodType: nextPeriodType,
                startMonth,
                endMonth,
              });
        if (reqId !== requestSeqRef.current) {
          return;
        }
        setReport(data);
        setIsPeriodDirty(false);
        if (data.items.length === 0) {
          setBanner({ variant: "info", message: rep.emptyGenresMessage });
        } else {
          setBanner(null);
        }
      } catch (err) {
        if (reqId !== requestSeqRef.current) {
          return;
        }
        setReport(null);
        setIsPeriodDirty(true);
        const msg =
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError;
        setBanner({ variant: "error", message: msg });
      } finally {
        if (reqId === requestSeqRef.current) {
          setIsLoadingReport(false);
        }
      }
    },
    [rep.emptyGenresMessage]
  );

  // Table 5.35 #1: Auto-generate report for current month/year on screen load.
  useEffect(() => {
    const current = getCurrentMonthYearVN();
    void runReport("month", current.month, current.year, current.month, current.month);
    return () => {
      requestSeqRef.current += 1;
    };
  }, [runReport]);

  function handlePeriodTypeChange(nextType: GenreReportPeriodType) {
    setPeriodType(nextType);
    setIsPeriodDirty(true);
    setBanner(null);
  }

  function handleMonthChange(nextMonth: string) {
    setMonthInput(nextMonth);
    setIsPeriodDirty(true);
    setBanner(null);
  }

  function handleStartMonthChange(nextStart: string) {
    setStartMonthInput(nextStart);
    setIsPeriodDirty(true);
    setBanner(null);
  }

  function handleEndMonthChange(nextEnd: string) {
    setEndMonthInput(nextEnd);
    setIsPeriodDirty(true);
    setBanner(null);
  }

  function handleApplyQuarter(start: number, end: number) {
    setPeriodType("range");
    setStartMonthInput(String(start));
    setEndMonthInput(String(end));
    setIsPeriodDirty(true);
    setBanner(null);
  }

  function handleYearChange(nextYear: string) {
    setYearInput(nextYear);
    setIsPeriodDirty(true);
    setBanner(null);
  }

  function handleGenerateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLoadingReport || isExporting) {
      return;
    }

    const parsedYear = parseReportYear(yearInput);
    if (parsedYear === null) {
      requestSeqRef.current += 1;
      setReport(null);
      setIsPeriodDirty(true);
      setBanner({ variant: "error", message: rep.errors.yearInvalid });
      return;
    }

    if (periodType === "year") {
      void runReport("year", 1, parsedYear, 1, 12);
      return;
    }

    if (periodType === "range") {
      const sMonth = Number(startMonthInput);
      const eMonth = Number(endMonthInput);
      if (
        !Number.isInteger(sMonth) ||
        sMonth < 1 ||
        sMonth > 12 ||
        !Number.isInteger(eMonth) ||
        eMonth < 1 ||
        eMonth > 12
      ) {
        requestSeqRef.current += 1;
        setReport(null);
        setIsPeriodDirty(true);
        setBanner({ variant: "error", message: rep.errors.monthInvalid });
        return;
      }
      if (sMonth > eMonth) {
        requestSeqRef.current += 1;
        setReport(null);
        setIsPeriodDirty(true);
        setBanner({ variant: "error", message: rep.errors.monthRangeInvalid });
        return;
      }
      void runReport("range", sMonth, parsedYear, sMonth, eMonth);
      return;
    }

    const parsedMonth = Number(monthInput);
    if (!Number.isInteger(parsedMonth) || parsedMonth < 1 || parsedMonth > 12) {
      requestSeqRef.current += 1;
      setReport(null);
      setIsPeriodDirty(true);
      setBanner({ variant: "error", message: rep.errors.monthInvalid });
      return;
    }

    void runReport("month", parsedMonth, parsedYear, parsedMonth, parsedMonth);
  }

  const reportPeriodType: GenreReportPeriodType = report?.period_type ?? "month";
  const reportStartMonth = report?.start_month ?? report?.month ?? 1;
  const reportEndMonth =
    report?.end_month ?? (reportPeriodType === "year" ? 12 : report?.month ?? 1);
  const resolvedPeriodLabel = report
    ? report.period_label ||
      (reportPeriodType === "year"
        ? rep.formatYearPeriod(report.year)
        : reportPeriodType === "range"
          ? rep.formatRangePeriod(reportStartMonth, reportEndMonth, report.year)
          : rep.formatReportPeriod(report.month, report.year))
    : "—";

  const matchesCurrentInputs = (() => {
    if (!report || yearInput.trim() !== String(report.year)) {
      return false;
    }
    if (periodType !== reportPeriodType) {
      return false;
    }
    if (periodType === "year") {
      return true;
    }
    if (periodType === "range") {
      return (
        Number(startMonthInput) === reportStartMonth &&
        Number(endMonthInput) === reportEndMonth
      );
    }
    return Number(monthInput) === report.month;
  })();

  const canPrintOrExport =
    !isLoadingReport &&
    !isPeriodDirty &&
    report !== null &&
    report.items.length > 0 &&
    matchesCurrentInputs;

  const currentPeriod = getCurrentMonthYearVN();
  const periodStatus = report
    ? report.year < currentPeriod.year ||
      (report.year === currentPeriod.year && reportEndMonth < currentPeriod.month)
      ? {
          label: rep.periodStatusOfficial,
          hint: rep.periodStatusOfficialHint,
          variant: "available" as const,
        }
      : report.year > currentPeriod.year ||
          (report.year === currentPeriod.year && reportStartMonth > currentPeriod.month)
        ? {
            label: rep.periodStatusFuture,
            hint: rep.periodStatusFutureHint,
            variant: "secondary" as const,
          }
        : {
            label: rep.periodStatusProvisional,
            hint: rep.periodStatusProvisionalHint,
            variant: "warning" as const,
          }
    : null;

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
        reportPeriodType === "month"
          ? await exportBorrowsByGenreXlsxApi(report.month, report.year)
          : await exportBorrowsByGenreXlsxApi(report.month, report.year, {
              periodType: reportPeriodType,
              startMonth: reportStartMonth,
              endMonth: reportEndMonth,
            });
      const fallbackName =
        reportPeriodType === "year"
          ? `BM10_1_MuonSachTheoTheLoai_Nam_${String(report.year).padStart(4, "0")}.xlsx`
          : reportPeriodType === "range" && reportStartMonth !== reportEndMonth
            ? `BM10_1_MuonSachTheoTheLoai_T${String(reportStartMonth).padStart(2, "0")}_T${String(reportEndMonth).padStart(2, "0")}_${String(report.year).padStart(4, "0")}.xlsx`
            : `BM10_1_MuonSachTheoTheLoai_${String(report.month).padStart(2, "0")}_${String(report.year).padStart(4, "0")}.xlsx`;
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
          icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
          title={rep.genreReportTitle}
          subtitle={rep.genreReportSubtitle}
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
                    : isPeriodDirty || !matchesCurrentInputs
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
                    : isPeriodDirty || !matchesCurrentInputs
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
          <CardContent className="space-y-3 pt-6">
            <form
              onSubmit={handleGenerateSubmit}
              className="flex flex-wrap items-end gap-4"
              noValidate
            >
              <div className="w-full space-y-1.5 sm:w-48">
                <Label htmlFor="cboLoaiKyBaoCao">{rep.periodTypeLabel}</Label>
                <Select
                  id="cboLoaiKyBaoCao"
                  data-testid="cboLoaiKyBaoCao"
                  value={periodType}
                  onChange={(e) =>
                    handlePeriodTypeChange(e.target.value as GenreReportPeriodType)
                  }
                >
                  <option value="month">{rep.periodTypeMonth}</option>
                  <option value="range">{rep.periodTypeRange}</option>
                  <option value="year">{rep.periodTypeYear}</option>
                </Select>
              </div>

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

              {periodType === "range" ? (
                <>
                  <div className="w-full space-y-1.5 sm:w-36">
                    <Label htmlFor="cboTuThang" required>
                      {rep.startMonthLabel}
                    </Label>
                    <Select
                      id="cboTuThang"
                      data-testid="cboTuThang"
                      value={startMonthInput}
                      onChange={(e) => handleStartMonthChange(e.target.value)}
                    >
                      {MONTH_VALUES.map((m) => (
                        <option key={m} value={String(m)}>
                          {rep.monthOptionLabel(m)}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="w-full space-y-1.5 sm:w-36">
                    <Label htmlFor="cboDenThang" required>
                      {rep.endMonthLabel}
                    </Label>
                    <Select
                      id="cboDenThang"
                      data-testid="cboDenThang"
                      value={endMonthInput}
                      onChange={(e) => handleEndMonthChange(e.target.value)}
                    >
                      {MONTH_VALUES.map((m) => (
                        <option key={m} value={String(m)}>
                          {rep.monthOptionLabel(m)}
                        </option>
                      ))}
                    </Select>
                  </div>
                </>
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

              <div className="flex items-center">
                <Button
                  id="butLapBaoCao"
                  data-testid="butLapBaoCao"
                  type="submit"
                  disabled={isLoadingReport || isExporting}
                >
                  <BarChart3 className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isLoadingReport ? rep.generatingButton : rep.generateButton}
                  </span>
                </Button>
              </div>
            </form>

            {periodType === "range" ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {QUARTERS.map((item) => {
                  const isActive =
                    Number(startMonthInput) === item.start &&
                    Number(endMonthInput) === item.end;
                  return (
                    <Button
                      key={item.q}
                      type="button"
                      size="sm"
                      variant={isActive ? "default" : "outline"}
                      className="h-7 px-2.5 text-xs"
                      onClick={() => handleApplyQuarter(item.start, item.end)}
                    >
                      {rep.quarterLabel(item.q)} (T{item.start}–T{item.end})
                    </Button>
                  );
                })}
              </div>
            ) : null}
          </CardContent>
        </Card>

        {banner ? (
          <Alert id="lblThongBao" data-testid="lblThongBao" variant={banner.variant}>
            {banner.message}
          </Alert>
        ) : null}

        {/* BM10.1 Report Card (`lblKyBaoCao`, `tblBaoCaoTheLoai`, `lblTongSoLuotMuon`) */}
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">{rep.bm10_1PrintTitle}</CardTitle>
                {periodStatus ? (
                  <Badge
                    id="lblTrangThaiBaoCao"
                    data-testid="lblTrangThaiBaoCao"
                    variant={periodStatus.variant}
                    title={periodStatus.hint}
                  >
                    {periodStatus.label}
                  </Badge>
                ) : null}
              </div>
              <p className="text-sm text-slate-600">
                <span>{rep.reportPeriodLabel}: </span>
                <span
                  id="lblKyBaoCao"
                  data-testid="lblKyBaoCao"
                  className="font-semibold text-slate-900 tabular-nums"
                >
                  {resolvedPeriodLabel}
                </span>
              </p>
              {periodStatus ? (
                <p className="text-xs text-slate-500">{periodStatus.hint}</p>
              ) : null}
            </div>
            {report && report.total_borrows > 0 ? (
              <button
                id="butXemTatCaLuotMuon"
                data-testid="butXemTatCaLuotMuon"
                type="button"
                title={rep.drillDownAllHint}
                onClick={() =>
                  setDrillDownTarget({
                    periodType: reportPeriodType,
                    month: report.month,
                    startMonth: reportStartMonth,
                    endMonth: reportEndMonth,
                    year: report.year,
                    periodLabel: resolvedPeriodLabel,
                    genreId: null,
                    genreName: null,
                  })
                }
                className="group rounded-xl border border-[#BFE0D4] bg-[#ECF6F2]/70 px-4 py-2.5 text-right transition-colors hover:border-[#2D7A62] hover:bg-[#ECF6F2] cursor-pointer"
              >
                <p className="flex items-center justify-end gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#23614E]">
                  <span>{rep.totalBorrowsLabel}</span>
                  <ChevronRight
                    className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </p>
                <p
                  id="lblTongSoLuotMuon"
                  data-testid="lblTongSoLuotMuon"
                  className="text-xl font-bold text-[#1B4D3E] tabular-nums"
                >
                  {formatIntegerVN(report.total_borrows)}
                </p>
              </button>
            ) : (
              <div className="rounded-xl border border-[#BFE0D4] bg-[#ECF6F2]/70 px-4 py-2.5 text-right">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#23614E]">
                  {rep.totalBorrowsLabel}
                </p>
                <p
                  id="lblTongSoLuotMuon"
                  data-testid="lblTongSoLuotMuon"
                  className="text-xl font-bold text-[#1B4D3E] tabular-nums"
                >
                  {report ? formatIntegerVN(report.total_borrows) : "—"}
                </p>
              </div>
            )}
          </CardHeader>

          <CardContent className="table-flush p-0">
            <Table id="tblBaoCaoTheLoai" data-testid="tblBaoCaoTheLoai">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16 text-center">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead>{rep.colGenreName}</TableHead>
                  <TableHead className="w-44 text-right">
                    {rep.colBorrowCount}
                  </TableHead>
                  <TableHead className="w-60 text-right">{rep.colRatio}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoadingReport ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-slate-500">
                      {UI_STRINGS.app.loading}
                    </TableCell>
                  </TableRow>
                ) : !report ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-slate-500">
                      {rep.noReportDataYet}
                    </TableCell>
                  </TableRow>
                ) : report.items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-slate-500">
                      {rep.emptyGenresMessage}
                    </TableCell>
                  </TableRow>
                ) : (
                  report.items.map((item, idx) => (
                    <TableRow key={item.genre_id}>
                      <TableCell className="text-center tabular-nums text-slate-500">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="font-medium text-slate-900">
                        {item.genre_name}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-medium text-slate-800">
                        {item.borrow_count > 0 ? (
                          <button
                            id={`butXemChiTietTheLoai-${item.genre_id}`}
                            data-testid={`butXemChiTietTheLoai-${item.genre_id}`}
                            type="button"
                            title={rep.drillDownGenreHint(
                              item.genre_name,
                              formatIntegerVN(item.borrow_count)
                            )}
                            onClick={() =>
                              setDrillDownTarget({
                                periodType: reportPeriodType,
                                month: report.month,
                                startMonth: reportStartMonth,
                                endMonth: reportEndMonth,
                                year: report.year,
                                periodLabel: resolvedPeriodLabel,
                                genreId: item.genre_id,
                                genreName: item.genre_name,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold text-[#1B4D3E] underline decoration-[#2D7A62]/45 underline-offset-4 transition-colors hover:bg-[#ECF6F2] hover:decoration-[#1B4D3E] cursor-pointer"
                          >
                            <span>{formatIntegerVN(item.borrow_count)}</span>
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="text-slate-400">
                            {formatIntegerVN(item.borrow_count)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-slate-700">
                        <div className="inline-flex items-center justify-end gap-3">
                          <div
                            className="hidden h-2 w-24 overflow-hidden rounded-full bg-slate-100 sm:block"
                            aria-hidden="true"
                          >
                            <div
                              className="h-full rounded-full bg-[#2D7A62]"
                              style={{
                                width: `${Math.min(100, Math.max(0, item.ratio))}%`,
                              }}
                            />
                          </div>
                          <span className="min-w-[56px] font-medium">
                            {formatPercentVN(item.ratio)}
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
              {report && report.items.length > 0 ? (
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={2} className="text-right font-semibold">
                      {rep.totalBorrowsLabel}
                    </TableCell>
                    <TableCell className="text-right font-bold tabular-nums text-[#1B4D3E]">
                      {formatIntegerVN(report.total_borrows)}
                    </TableCell>
                    <TableCell className="text-right font-bold tabular-nums text-[#1B4D3E]">
                      {formatPercentVN(report.total_borrows > 0 ? 100 : 0)}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              ) : null}
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Interactive Drill-Down Dialog (MH17) */}
      <GenreBorrowDrillDownDialog
        open={drillDownTarget !== null}
        periodLabel={drillDownTarget?.periodLabel ?? ""}
        targetGenreName={drillDownTarget?.genreName ?? null}
        data={drillDownQuery.data ?? null}
        isLoading={drillDownQuery.isLoading}
        errorMessage={
          drillDownQuery.isError
            ? drillDownQuery.error instanceof ApiError
              ? drillDownQuery.error.message
              : UI_STRINGS.errors.unexpectedError
            : null
        }
        canInspectCopy={canSearchBooks}
        onInspectCopy={(copyId) => setViewingCopyId(copyId)}
        onClose={() => setDrillDownTarget(null)}
      />

      {/* Quick Book Copy Inspection from Drill-Down */}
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
            setDrillDownTarget(null);
            navigate("/circulation/borrows/new");
          }}
          onQuickReturn={(readerId) => {
            setViewingCopyId(null);
            setDrillDownTarget(null);
            navigate(`/circulation/returns/new?readerId=${readerId}`);
          }}
          onClose={() => setViewingCopyId(null)}
        />
      ) : null}

      {/* Browser Print View (BM10.1 — Stream D5) */}
      <BorrowsByGenrePrintBM10_1 report={canPrintOrExport ? report : null} />
    </>
  );
}
