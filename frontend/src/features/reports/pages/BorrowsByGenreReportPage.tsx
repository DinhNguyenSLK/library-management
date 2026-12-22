import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, BarChart3, FileSpreadsheet, Printer } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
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
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  exportBorrowsByGenreXlsxApi,
  getBorrowsByGenreReportApi,
  type BorrowsByGenreReportResponse,
} from "@/features/reports/api/reports-api";
import { BorrowsByGenrePrintBM10_1 } from "@/features/reports/components/ReportPrintTemplates";
import { ApiError, triggerBrowserDownload } from "@/lib/api-client";
import {
  formatIntegerVN,
  formatPercentVN,
  getTodayIsoVN,
} from "@/lib/formatters";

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
 * MH17 — Borrowing Statistics by Genre
 * ("Màn hình Báo cáo thống kê tình hình mượn sách theo thể loại", BM10.1, Formula 2.12,
 * Tables 5.34–5.35).
 */
export function BorrowsByGenreReportPage() {
  const navigate = useNavigate();
  const rep = UI_STRINGS.reports;

  const initialPeriod = getCurrentMonthYearVN();
  const [monthInput, setMonthInput] = useState<string>(String(initialPeriod.month));
  const [yearInput, setYearInput] = useState<string>(String(initialPeriod.year));

  const [report, setReport] = useState<BorrowsByGenreReportResponse | null>(null);
  const [isPeriodDirty, setIsPeriodDirty] = useState<boolean>(true);
  const [isLoadingReport, setIsLoadingReport] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [banner, setBanner] = useState<BannerState>(null);

  const requestSeqRef = useRef(0);

  const runReport = useCallback(
    async (month: number, year: number) => {
      const reqId = ++requestSeqRef.current;
      setIsLoadingReport(true);
      setBanner(null);

      try {
        const data = await getBorrowsByGenreReportApi(month, year);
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
    void runReport(current.month, current.year);
    return () => {
      requestSeqRef.current += 1;
    };
  }, [runReport]);

  // Table 5.35 #2: Any change in `cboThang` or `numNam` immediately disables print & Excel export.
  function handleMonthChange(nextMonth: string) {
    setMonthInput(nextMonth);
    setIsPeriodDirty(true);
    setBanner(null);
  }

  function handleYearChange(nextYear: string) {
    setYearInput(nextYear);
    setIsPeriodDirty(true);
    setBanner(null);
  }

  // Table 5.35 #3: Validate period -> clear stale table/labels on invalid input -> fetch API.
  function handleGenerateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLoadingReport || isExporting) {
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

    const parsedYear = parseReportYear(yearInput);
    if (parsedYear === null) {
      requestSeqRef.current += 1;
      setReport(null);
      setIsPeriodDirty(true);
      setBanner({ variant: "error", message: rep.errors.yearInvalid });
      return;
    }

    void runReport(parsedMonth, parsedYear);
  }

  const canPrintOrExport =
    !isLoadingReport &&
    !isPeriodDirty &&
    report !== null &&
    report.items.length > 0 &&
    Number(monthInput) === report.month &&
    yearInput.trim() === String(report.year);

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
      const { blob, filename } = await exportBorrowsByGenreXlsxApi(
        report.month,
        report.year
      );
      const fallbackName = `BM10_1_MuonSachTheoTheLoai_${String(report.month).padStart(2, "0")}_${String(report.year).padStart(4, "0")}.xlsx`;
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
          badge="MH17 · BM10.1"
          actions={
            <>
              <Button
                id="butInBaoCao"
                data-testid="butInBaoCao"
                type="button"
                variant="outline"
                disabled={!canPrintOrExport}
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

        {/* Period Selection Card (`cboThang`, `numNam`, `butLapBaoCao`) */}
        <Card>
          <CardContent className="pt-6">
            <form
              onSubmit={handleGenerateSubmit}
              className="flex flex-wrap items-end gap-4"
              noValidate
            >
              <div className="w-full space-y-1.5 sm:w-44">
                <Label htmlFor="cboThang">{rep.monthLabel}</Label>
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

              <div className="w-full space-y-1.5 sm:w-40">
                <Label htmlFor="numNam">{rep.yearLabel}</Label>
                <Input
                  id="numNam"
                  data-testid="numNam"
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder={rep.yearPlaceholder}
                  className="tabular-nums"
                  value={yearInput}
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
            <div>
              <CardTitle className="text-base">{rep.bm10_1PrintTitle}</CardTitle>
              <p className="mt-1 text-sm text-slate-600">
                <span>{rep.reportPeriodLabel}: </span>
                <span
                  id="lblKyBaoCao"
                  data-testid="lblKyBaoCao"
                  className="font-semibold text-slate-900 tabular-nums"
                >
                  {report ? rep.formatReportPeriod(report.month, report.year) : "—"}
                </span>
              </p>
            </div>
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
                        {formatIntegerVN(item.borrow_count)}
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
                    <TableCell />
                  </TableRow>
                </TableFooter>
              ) : null}
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Browser Print View (BM10.1 — Stream D5) */}
      <BorrowsByGenrePrintBM10_1 report={canPrintOrExport ? report : null} />
    </>
  );
}
