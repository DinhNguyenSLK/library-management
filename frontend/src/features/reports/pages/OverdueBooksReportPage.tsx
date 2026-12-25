import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, CalendarClock, FileSpreadsheet, Printer } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePickerVN } from "@/components/ui/date-picker";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  exportOverdueBooksXlsxApi,
  getOverdueBooksReportApi,
  type OverdueBooksReportResponse,
} from "@/features/reports/api/reports-api";
import { OverdueBooksPrintBM10_2 } from "@/features/reports/components/ReportPrintTemplates";
import { ApiError, triggerBrowserDownload } from "@/lib/api-client";
import {
  formatDateVN,
  formatIntegerVN,
  getTodayIsoVN,
  parseDateVN,
} from "@/lib/formatters";

type BannerState = {
  variant: "info" | "success" | "warning" | "error";
  message: string;
} | null;

/**
 * MH18 — Daily Overdue Books Report
 * ("Màn hình Báo cáo thống kê sách trả trễ", BM10.2, Formula 2.13, Tables 5.36–5.37).
 */
export function OverdueBooksReportPage() {
  const navigate = useNavigate();
  const rep = UI_STRINGS.reports;

  const [reportDateInput, setReportDateInput] = useState<string>(() =>
    formatDateVN(getTodayIsoVN())
  );

  const [report, setReport] = useState<OverdueBooksReportResponse | null>(null);
  const [isDateDirty, setIsDateDirty] = useState<boolean>(true);
  const [isLoadingReport, setIsLoadingReport] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [banner, setBanner] = useState<BannerState>(null);

  const requestSeqRef = useRef(0);

  const runReport = useCallback(
    async (reportDateIso: string) => {
      const reqId = ++requestSeqRef.current;
      setIsLoadingReport(true);
      setBanner(null);

      try {
        const data = await getOverdueBooksReportApi(reportDateIso);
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
    void runReport(getTodayIsoVN());
    return () => {
      requestSeqRef.current += 1;
    };
  }, [runReport]);

  // Table 5.37 #2: Changing `dtpNgayBaoCao` clears old errors and disables print/export until re-run.
  function handleDateChange(nextValue: string) {
    setReportDateInput(nextValue);
    setIsDateDirty(true);
    setBanner(null);
  }

  // Table 5.37 #3: Validate calendar date -> clear stale table/label on invalid input -> fetch API.
  function handleGenerateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLoadingReport || isExporting) {
      return;
    }

    const parsedIso = parseDateVN(reportDateInput);
    if (!parsedIso) {
      requestSeqRef.current += 1;
      setReport(null);
      setIsDateDirty(true);
      setBanner({ variant: "error", message: rep.errors.reportDateInvalid });
      return;
    }

    void runReport(parsedIso);
  }

  const parsedCurrentIso = parseDateVN(reportDateInput);
  const canPrintOrExport =
    !isLoadingReport &&
    !isDateDirty &&
    report !== null &&
    report.items.length > 0 &&
    parsedCurrentIso === report.report_date;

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
      const { blob, filename } = await exportOverdueBooksXlsxApi(report.report_date);
      const dateTokens = formatDateVN(report.report_date).replace(/\//g, "_");
      const fallbackName = `BM10_2_SachTraTre_${dateTokens}.xlsx`;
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

        {/* Report Date Selection Card (`dtpNgayBaoCao`, `butLapBaoCao`) */}
        <Card>
          <CardContent className="pt-6">
            <form
              onSubmit={handleGenerateSubmit}
              className="flex flex-wrap items-end gap-4"
              noValidate
            >
              <div className="w-full space-y-1.5 sm:w-56">
                <Label htmlFor="dtpNgayBaoCao" required>{rep.reportDateInputLabel}</Label>
                <DatePickerVN
                  id="dtpNgayBaoCao"
                  data-testid="dtpNgayBaoCao"
                  value={reportDateInput}
                  onChange={handleDateChange}
                />
              </div>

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
            <div>
              <CardTitle className="text-base">{rep.bm10_2PrintTitle}</CardTitle>
              <p className="mt-1 text-sm text-slate-600">
                <span>{rep.reportDateHeaderLabel}: </span>
                <span
                  id="lblNgayBaoCao"
                  data-testid="lblNgayBaoCao"
                  className="font-semibold text-slate-900 tabular-nums"
                >
                  {report ? formatDateVN(report.report_date) : "—"}
                </span>
              </p>
            </div>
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
                  <TableHead className="w-40 text-center">
                    {rep.colBorrowDate}
                  </TableHead>
                  <TableHead className="w-44 text-right">
                    {rep.colOverdueDays}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoadingReport ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-slate-500">
                      {UI_STRINGS.app.loading}
                    </TableCell>
                  </TableRow>
                ) : !report ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-slate-500">
                      {rep.noReportDataYet}
                    </TableCell>
                  </TableRow>
                ) : report.items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-slate-500">
                      {rep.noOverdueBooksMessage}
                    </TableCell>
                  </TableRow>
                ) : (
                  report.items.map((item, idx) => (
                    <TableRow key={`${item.copy_id}-${item.borrow_date}-${idx}`}>
                      <TableCell className="text-center tabular-nums text-slate-500">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="font-mono text-sm font-medium text-slate-700 tabular-nums whitespace-nowrap">
                        {item.copy_id}
                      </TableCell>
                      <TableCell className="font-medium text-slate-900">
                        {item.title}
                      </TableCell>
                      <TableCell className="text-center tabular-nums text-slate-700">
                        {formatDateVN(item.borrow_date)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Badge variant="danger" className="tabular-nums font-semibold">
                          {formatIntegerVN(item.overdue_days)}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Browser Print View (BM10.2 — Stream D5) */}
      <OverdueBooksPrintBM10_2 report={canPrintOrExport ? report : null} />
    </>
  );
}
