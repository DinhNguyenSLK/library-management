import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Ban,
  Eye,
  Lock,
  Printer,
  ReceiptText,
  RotateCcw,
  Save,
  Search,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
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
  createFineReceiptApi,
  FINES_QUERY_KEY,
  getFineContextApi,
  listFineReceiptsApi,
  RETURNS_QUERY_KEY,
  type FineContextResponse,
  type FineReceiptResponse,
} from "@/features/circulation/api/circulation-api";
import { FineReceiptPrintBM8 } from "@/features/circulation/components/CirculationPrintTemplates";
import { FineReceiptDetailDialog } from "@/features/circulation/components/CirculationSlipDetailDialogs";
import { VoidFineReceiptDialog } from "@/features/circulation/components/ReturnAndFineManageDialogs";
import {
  lookupReadersApi,
  READERS_QUERY_KEY,
  type ReaderLookupItem,
} from "@/features/readers/api/readers-api";
import { useReaderLiveLookup } from "@/features/readers/hooks/use-reader-live-lookup";
import { ApiError } from "@/lib/api-client";
import {
  formatCurrencyVND,
  formatDateVN,
  getTodayIsoVN,
} from "@/lib/formatters";
import {
  matchesVietnameseSearch,
  normalizeReaderLookupQuery,
  parsePositiveIntId,
  parsePositiveVndInput,
  preventNonIntegerKeyDown,
} from "@/lib/validation";

/**
 * MH16 — Create Fine Receipt ("Màn hình Lập phiếu thu tiền phạt", BM8, "QĐ8", Formula 2.10,
 * Tables 5.32–5.33).
 */
export function CreateFineReceiptPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  const canSearchReaders = hasPermission(FUNCTION_IDS.MANAGE_READERS);
  const c = UI_STRINGS.circulation;
  const r = UI_STRINGS.readers;

  const [searchInput, setSearchInput] = useState("");
  const [suggestions, setSuggestions] = useState<ReaderLookupItem[]>([]);
  const [isLookingUp, setIsLookingUp] = useState(false);

  const [context, setContext] = useState<FineContextResponse | null>(null);
  const [amountInput, setAmountInput] = useState("");
  const [savedReceipt, setSavedReceipt] = useState<FineReceiptResponse | null>(null);
  const [viewingFineReceipt, setViewingFineReceipt] =
    useState<FineReceiptResponse | null>(null);
  const [voidingFineReceipt, setVoidingFineReceipt] =
    useState<FineReceiptResponse | null>(null);
  const [historyFilter, setHistoryFilter] = useState("");

  const finesQuery = useQuery({
    queryKey: FINES_QUERY_KEY,
    queryFn: listFineReceiptsApi,
    retry: false,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
    silentToast?: boolean;
  } | null>(null);

  const lookupInputRef = useRef<HTMLInputElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);

  const isLocked = savedReceipt !== null;
  const fromSource = searchParams.get("from");
  const initialReaderIdParam = searchParams.get("readerId");

  const { cancelPendingLookup } = useReaderLiveLookup({
    query: searchInput,
    enabled: !isLocked && !isSubmitting && context === null,
    onResults: setSuggestions,
  });

  const loadFineContext = useCallback(
    async (readerId: number) => {
      cancelPendingLookup();
      setIsLookingUp(true);
      try {
        const fetched = await getFineContextApi(readerId);
        setContext(fetched);
        setSuggestions([]);
        setSearchInput(`${fetched.reader_id} – ${fetched.full_name}`);
        setAmountInput("");
        setSavedReceipt(null);

        if (fetched.total_debt === 0) {
          setFeedback({ type: "info", message: c.fineNoDebtMessage });
        } else {
          setFeedback(null);
          setTimeout(() => amountInputRef.current?.focus(), 0);
        }
      } catch (err) {
        setContext(null);
        setSuggestions([]);
        setAmountInput("");
        setSavedReceipt(null);
        setFeedback({
          type: "error",
          message:
            err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
        });
      } finally {
        setIsLookingUp(false);
      }
    },
    [c.fineNoDebtMessage, cancelPendingLookup]
  );

  // Auto-load `?readerId=:id` when opened from MH04 or MH14 (Table 5.33 #1).
  useEffect(() => {
    if (!initialReaderIdParam) {
      return;
    }
    const parsedId = parsePositiveIntId(initialReaderIdParam);
    if (parsedId === null) {
      setFeedback({ type: "error", message: r.notFoundMessage });
      return;
    }
    void loadFineContext(parsedId);
  }, [initialReaderIdParam, loadFineContext, r.notFoundMessage]);

  const parsedAmount = parsePositiveVndInput(amountInput);

  // Formula (2.10): `ConLai = TongNo - SoTienThu`.
  const remainingBalance = useMemo(() => {
    if (savedReceipt) {
      return savedReceipt.remaining_debt;
    }
    if (!context) {
      return null;
    }
    if (context.total_debt === 0) {
      return 0;
    }
    if (!amountInput.trim()) {
      return context.total_debt;
    }
    if (parsedAmount === null || parsedAmount > context.total_debt) {
      return null;
    }
    return context.total_debt - parsedAmount;
  }, [amountInput, context, parsedAmount, savedReceipt]);

  const remainingDisplay =
    remainingBalance !== null ? formatCurrencyVND(remainingBalance) : "—";

  const debtDisplay = savedReceipt
    ? formatCurrencyVND(savedReceipt.debt_before)
    : context
      ? formatCurrencyVND(context.total_debt)
      : "—";

  const collectionDateDisplay = savedReceipt
    ? formatDateVN(savedReceipt.collection_date)
    : context
      ? formatDateVN(context.collection_date)
      : formatDateVN(getTodayIsoVN());

  const canEnterAmount =
    !isLocked && !isSubmitting && context !== null && context.total_debt > 0;

  const canSubmitFine =
    canEnterAmount &&
    context !== null &&
    parsedAmount !== null &&
    parsedAmount > 0 &&
    parsedAmount <= context.total_debt;

  const filteredFines = useMemo(() => {
    const items = finesQuery.data?.items ?? [];
    if (!historyFilter.trim()) {
      return items;
    }
    return items.filter((item) =>
      matchesVietnameseSearch(
        `#${item.fine_receipt_id} #${item.reader_id} ${item.full_name} ${formatDateVN(item.collection_date)}`,
        historyFilter
      )
    );
  }, [finesQuery.data?.items, historyFilter]);

  async function handleLookupReader() {
    if (isLocked || isLookingUp || isSubmitting) {
      return;
    }
    cancelPendingLookup(searchInput);
    const normalizedQuery = normalizeReaderLookupQuery(searchInput);
    if (!normalizedQuery) {
      setContext(null);
      setSuggestions([]);
      setAmountInput("");
      setFeedback({ type: "error", message: c.readerNoMatch });
      return;
    }

    setIsLookingUp(true);
    setFeedback(null);

    try {
      const res = await lookupReadersApi(normalizedQuery);
      if (res.items.length === 0) {
        setContext(null);
        setSuggestions([]);
        setAmountInput("");
        setFeedback({ type: "error", message: c.readerNoMatch });
        return;
      }
      if (res.items.length === 1) {
        await loadFineContext(res.items[0].id);
        return;
      }
      setContext(null);
      setAmountInput("");
      setSuggestions(res.items);
      setFeedback({ type: "info", message: c.lookupDisambiguateHint });
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsLookingUp(false);
    }
  }

  function handleAmountChange(nextRaw: string) {
    setAmountInput(nextRaw);
    if (!context || isLocked) {
      return;
    }
    const trimmed = nextRaw.trim();
    if (!trimmed) {
      setFeedback(null);
      return;
    }
    const parsed = parsePositiveVndInput(trimmed);
    if (parsed === null) {
      setFeedback({
        type: "error",
        message: c.errors.fineAmountInvalid,
        silentToast: true,
      });
      return;
    }
    if (parsed > context.total_debt) {
      setFeedback({
        type: "error",
        message: c.errors.fineAmountExceedsDebt(formatCurrencyVND(context.total_debt)),
        silentToast: true,
      });
      return;
    }
    setFeedback(null);
  }

  async function handleSubmitFine() {
    if (!canSubmitFine || !context || parsedAmount === null) {
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    try {
      const created = await createFineReceiptApi({
        reader_id: context.reader_id,
        amount_collected: parsedAmount,
      });
      setSavedReceipt(created);
      setContext((prev) =>
        prev ? { ...prev, total_debt: created.remaining_debt } : prev
      );
      setFeedback({ type: "success", message: c.fineSuccessMessage });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: FINES_QUERY_KEY }),
      ]);
    } catch (err) {
      // Handle concurrent debt update (`409 FINE_DEBT_CHANGED`, Table 5.33 #4.5).
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        err.code === "FINE_DEBT_CHANGED" &&
        typeof err.details.current_debt === "number"
      ) {
        const latestDebt = err.details.current_debt;
        setContext((prev) => (prev ? { ...prev, total_debt: latestDebt } : prev));
        if (latestDebt === 0) {
          setAmountInput("");
        }
        setFeedback({ type: "error", message: err.message });
        return;
      }

      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function handlePrintReceipt() {
    if (!savedReceipt) {
      return;
    }
    window.print();
  }

  function handleResetForm() {
    setSearchInput("");
    setSuggestions([]);
    setContext(null);
    setAmountInput("");
    setSavedReceipt(null);
    setFeedback(null);
    setTimeout(() => lookupInputRef.current?.focus(), 0);
  }

  function handleGoBack() {
    if (fromSource === "returns") {
      navigate("/circulation/returns/new");
      return;
    }
    if (fromSource === "readers" && canSearchReaders) {
      navigate("/readers");
      return;
    }
    navigate("/");
  }

  return (
    <>
      <div className="mx-auto max-w-5xl space-y-6 print:hidden">
        <PageHeader
          icon={<ReceiptText className="h-5 w-5" aria-hidden="true" />}
          title={c.fineTitle}
          subtitle={c.fineSubtitle}
          actions={
            <Button
              id="butQuayLai"
              data-testid="butQuayLai"
              type="button"
              variant="outline"
              onClick={handleGoBack}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{UI_STRINGS.common.back}</span>
            </Button>
          }
        />

        <Card>
          <CardContent className="space-y-5 pt-6">
            {feedback ? (
              <Alert
                id="lblThongBao"
                data-testid="lblThongBao"
                variant={feedback.type}
                silentToast={feedback.silentToast}
              >
                {feedback.message}
              </Alert>
            ) : null}

            {/* Row 1: MaPhieuThu & NgayThu */}
            <RequiredFieldsLegend />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{c.fineSlipIdLabel}</Label>
                <div
                  id="lblMaPhieuThu"
                  data-testid="lblMaPhieuThu"
                  className={
                    savedReceipt !== null
                      ? "flex h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 text-sm font-semibold text-slate-900 tabular-nums"
                      : "flex h-10 items-center rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 text-xs italic text-slate-500"
                  }
                >
                  {savedReceipt !== null
                    ? savedReceipt.fine_receipt_id
                    : UI_STRINGS.common.autoAssignedPlaceholder}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>{c.fineDateLabel}</Label>
                <div
                  id="lblNgayThu"
                  data-testid="lblNgayThu"
                  className="flex h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 text-sm font-semibold text-slate-800 tabular-nums"
                >
                  {collectionDateDisplay}
                </div>
              </div>
            </div>

            {/* Row 2: Reader Searchable Lookup (`cboTimDocGia` + `butTimDocGia`) */}
            <div className="space-y-2">
              <Label htmlFor="cboTimDocGia" required>{c.lookupLabel}</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  ref={lookupInputRef}
                  id="cboTimDocGia"
                  data-testid="cboTimDocGia"
                  type="text"
                  maxLength={100}
                  placeholder={c.lookupPlaceholder}
                  disabled={isLocked || isSubmitting}
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    if (context) {
                      setContext(null);
                      setAmountInput("");
                    }
                    setSuggestions([]);
                    if (feedback?.type === "error" || feedback?.type === "info") {
                      setFeedback(null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleLookupReader();
                    } else if (e.key === "Escape") {
                      cancelPendingLookup(searchInput);
                      setSuggestions([]);
                    }
                  }}
                />
                <Button
                  id="butTimDocGia"
                  data-testid="butTimDocGia"
                  type="button"
                  variant="secondary"
                  className="shrink-0"
                  disabled={isLocked || isLookingUp || isSubmitting}
                  onClick={() => void handleLookupReader()}
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <span>{isLookingUp ? c.lookupLoading : c.lookupButton}</span>
                </Button>
              </div>

              {suggestions.length > 0 && !context && !isLocked ? (
                <ul
                  role="listbox"
                  data-testid="lstGoiYDocGia"
                  className="flat-popover max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200/90 bg-white p-1"
                >
                  {suggestions.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        data-testid={`optDocGia-${item.id}`}
                        className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-[#ECF6F2]/75 cursor-pointer"
                        onClick={() => void loadFineContext(item.id)}
                      >
                        <div className="flex flex-col">
                          <span className="font-medium text-slate-900">
                            <span className="font-mono text-[#2D7A62] tabular-nums">
                              #{item.id}
                            </span>{" "}
                            – {item.full_name}
                          </span>
                          <span className="text-xs text-slate-500 tabular-nums">
                            {formatDateVN(item.birth_date)} · {item.email}
                          </span>
                        </div>
                        <span className="text-xs text-slate-600 tabular-nums">
                          {r.totalDebtLabel}: {formatCurrencyVND(item.total_debt)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            {/* Selected Reader Summary */}
            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-3">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.readerIdLabel}
                </dt>
                <dd
                  id="lblMaDocGia"
                  data-testid="lblMaDocGia"
                  className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
                >
                  {context ? context.reader_id : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.fullNameLabel}
                </dt>
                <dd
                  id="lblHoTenDocGia"
                  data-testid="lblHoTenDocGia"
                  className="mt-1 text-sm font-semibold text-slate-900"
                >
                  {context ? context.full_name : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.fineDebtBeforeLabel}
                </dt>
                <dd
                  id="lblTongNo"
                  data-testid="lblTongNo"
                  className="mt-1 text-sm font-bold text-red-700 tabular-nums"
                >
                  {debtDisplay}
                </dd>
              </div>
            </dl>

            {/* Amount Collected & Remaining Balance (BM8, Formula 2.10) */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="numSoTienThu" required>{c.fineAmountLabel}</Label>
                <div className="flex items-center gap-2">
                  <Input
                    ref={amountInputRef}
                    id="numSoTienThu"
                    data-testid="numSoTienThu"
                    type="text"
                    inputMode="numeric"
                    maxLength={15}
                    placeholder={c.fineAmountPlaceholder}
                    className="tabular-nums"
                    disabled={!canEnterAmount}
                    value={amountInput}
                    onChange={(e) => handleAmountChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && canSubmitFine) {
                        e.preventDefault();
                        void handleSubmitFine();
                        return;
                      }
                      preventNonIntegerKeyDown(e, { allowDotSeparator: true });
                    }}
                  />
                  <Button
                    id="butThuToanBo"
                    data-testid="butThuToanBo"
                    type="button"
                    variant="outline"
                    className="shrink-0 border-[#BFE0D4] bg-[#ECF6F2]/65 text-xs font-medium text-[#1B4D3E] hover:border-[#2D7A62] hover:bg-[#ECF6F2]"
                    disabled={!canEnterAmount}
                    title={
                      canEnterAmount || isSubmitting
                        ? undefined
                        : isLocked
                          ? UI_STRINGS.common.disabledReasons.alreadySavedRefresh
                          : context === null
                            ? UI_STRINGS.common.disabledReasons.fineNeedsReader
                            : context.total_debt <= 0
                              ? UI_STRINGS.common.disabledReasons.fineNoDebt
                              : undefined
                    }
                    onClick={() => {
                      if (context && context.total_debt > 0) {
                        handleAmountChange(String(context.total_debt));
                      }
                    }}
                  >
                    {c.collectFullDebtButton}
                  </Button>
                </div>
                {parsedAmount !== null ? (
                  <p className="text-xs text-slate-500 tabular-nums">
                    {formatCurrencyVND(parsedAmount)}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label>{c.fineRemainingLabel}</Label>
                <div
                  id="lblConLai"
                  data-testid="lblConLai"
                  className={
                    remainingBalance === 0
                      ? "flex h-10 items-center rounded-lg border border-[#BFE0D4] bg-[#ECF6F2]/70 px-3.5 text-sm font-bold text-[#1B4D3E] tabular-nums"
                      : "flex h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 text-sm font-bold text-slate-900 tabular-nums"
                  }
                >
                  {remainingDisplay}
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-5">
              <Button
                id="butLamMoi"
                data-testid="butLamMoi"
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={handleResetForm}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>{UI_STRINGS.common.refresh}</span>
              </Button>
              <Button
                id="butInPhieuThu"
                data-testid="butInPhieuThu"
                type="button"
                variant="outline"
                disabled={!savedReceipt}
                title={
                  !savedReceipt
                    ? UI_STRINGS.common.disabledReasons.saveBeforePrint
                    : undefined
                }
                onClick={handlePrintReceipt}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>{c.printFineButton}</span>
              </Button>
              <Button
                id="butLapPhieuThu"
                data-testid="butLapPhieuThu"
                type="button"
                disabled={!canSubmitFine}
                title={
                  canSubmitFine || isSubmitting
                    ? undefined
                    : isLocked
                      ? UI_STRINGS.common.disabledReasons.alreadySavedRefresh
                      : context === null
                        ? UI_STRINGS.common.disabledReasons.fineNeedsReader
                        : context.total_debt <= 0
                          ? UI_STRINGS.common.disabledReasons.fineNoDebt
                          : UI_STRINGS.common.disabledReasons.fineAmountRequired
                }
                onClick={() => void handleSubmitFine()}
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isSubmitting ? c.submittingFineButton : c.submitFineButton}
                </span>
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Fine Receipt History Table (`tblLichSuPhieuThu`) */}
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <CardTitle className="text-base">{c.fineHistorySectionTitle}</CardTitle>
              <p className="flex items-center gap-1.5 text-xs text-slate-500">
                <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span>{c.fineHistoryAuditNotice}</span>
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                id="txtLocLichSuPhieuThu"
                data-testid="txtLocLichSuPhieuThu"
                type="text"
                placeholder={UI_STRINGS.common.quickFilterPlaceholder}
                className="h-8 bg-white pl-8 text-xs"
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
              />
            </div>
          </CardHeader>
          <CardContent className="table-flush p-0">
            <Table id="tblLichSuPhieuThu" data-testid="tblLichSuPhieuThu">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 px-2.5 text-center">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead className="w-24 px-2.5 whitespace-normal leading-tight">
                    {c.colFineReceiptId}
                  </TableHead>
                  <TableHead className="min-w-[160px] px-2.5">
                    {r.readerFullNameLabel}
                  </TableHead>
                  <TableHead className="w-24 px-2.5 whitespace-nowrap">
                    {c.fineDateLabel}
                  </TableHead>
                  <TableHead className="w-28 px-2.5 text-right whitespace-nowrap">
                    {c.fineDebtBeforeLabel}
                  </TableHead>
                  <TableHead className="w-28 px-2.5 text-right whitespace-normal leading-tight">
                    {c.fineAmountLabel}
                  </TableHead>
                  <TableHead className="w-28 px-2.5 text-right whitespace-nowrap">
                    {c.fineRemainingLabel}
                  </TableHead>
                  <TableHead className="w-44 px-2.5 text-right whitespace-nowrap">
                    {UI_STRINGS.common.actions}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {finesQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-6 text-center text-slate-500">
                      {UI_STRINGS.app.loading}
                    </TableCell>
                  </TableRow>
                ) : finesQuery.isError ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-6 text-center text-red-700">
                      {finesQuery.error instanceof ApiError
                        ? finesQuery.error.message
                        : UI_STRINGS.errors.unexpectedError}
                    </TableCell>
                  </TableRow>
                ) : (finesQuery.data?.items ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-6 text-center text-slate-500">
                      {c.fineHistoryEmpty}
                    </TableCell>
                  </TableRow>
                ) : filteredFines.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-6 text-center text-slate-500">
                      {UI_STRINGS.common.quickFilterEmpty}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredFines.map((item, idx) => {
                    const isVoided = Boolean(item.is_voided);
                    return (
                      <TableRow
                        key={item.fine_receipt_id}
                        className={isVoided ? "bg-slate-50/70 opacity-65" : undefined}
                      >
                        <TableCell className="px-2.5 text-center text-xs tabular-nums text-slate-400">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="px-2.5 font-mono text-sm font-medium text-slate-700 tabular-nums whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className={isVoided ? "line-through" : undefined}>
                              #{item.fine_receipt_id}
                            </span>
                            {isVoided ? (
                              <Badge variant="danger" className="text-[10px]">
                                {c.fineVoidedBadge}
                              </Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="px-2.5">
                          <div>
                            <span className="font-mono text-xs text-[#2D7A62] tabular-nums">
                              #{item.reader_id}
                            </span>{" "}
                            <span className="font-medium text-slate-900">
                              {item.full_name}
                            </span>
                          </div>
                          {isVoided && item.void_reason ? (
                            <div className="mt-0.5 text-[11px] text-red-700">
                              {item.void_reason}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="px-2.5 tabular-nums whitespace-nowrap text-slate-700">
                          {formatDateVN(item.collection_date)}
                        </TableCell>
                        <TableCell className="px-2.5 text-right text-xs tabular-nums whitespace-nowrap text-slate-700">
                          {formatCurrencyVND(item.debt_before)}
                        </TableCell>
                        <TableCell
                          className={
                            isVoided
                              ? "px-2.5 text-right text-xs tabular-nums whitespace-nowrap font-semibold text-slate-500 line-through"
                              : "px-2.5 text-right text-xs tabular-nums whitespace-nowrap font-semibold text-[#2D7A62]"
                          }
                        >
                          {formatCurrencyVND(item.amount_collected)}
                        </TableCell>
                        <TableCell
                          className={
                            item.remaining_debt > 0
                              ? "px-2.5 text-right text-xs tabular-nums whitespace-nowrap font-semibold text-red-700"
                              : "px-2.5 text-right text-xs tabular-nums whitespace-nowrap text-slate-600"
                          }
                        >
                          {formatCurrencyVND(item.remaining_debt)}
                        </TableCell>
                        <TableCell className="px-2.5 whitespace-nowrap text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Button
                              id={`butXemPhieuThu-${item.fine_receipt_id}`}
                              data-testid={`butXemPhieuThu-${item.fine_receipt_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 px-2 text-xs"
                              onClick={() => setViewingFineReceipt(item)}
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{c.viewSlipShortButton}</span>
                            </Button>
                            {!isVoided ? (
                              <Button
                                id={`butHuyPhieuThu-${item.fine_receipt_id}`}
                                data-testid={`butHuyPhieuThu-${item.fine_receipt_id}`}
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 border-red-200/90 px-2 text-xs text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800"
                                onClick={() => setVoidingFineReceipt(item)}
                              >
                                <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{c.voidFineButton}</span>
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Historical Fine Receipt Detail & BM8 Reprint Dialog */}
      <FineReceiptDetailDialog
        receipt={viewingFineReceipt}
        onClose={() => setViewingFineReceipt(null)}
        onReprint={() => {
          if (viewingFineReceipt) {
            window.print();
          }
        }}
      />

      {/* Void Fine Receipt Modal (`dlgHuyPhieuThu`) */}
      <VoidFineReceiptDialog
        receipt={voidingFineReceipt}
        onClose={() => setVoidingFineReceipt(null)}
        onVoided={(voided) => {
          setVoidingFineReceipt(null);
          if (viewingFineReceipt?.fine_receipt_id === voided.fine_receipt_id) {
            setViewingFineReceipt(voided);
          }
          if (savedReceipt?.fine_receipt_id === voided.fine_receipt_id) {
            setSavedReceipt(null);
          }
          setFeedback({
            type: "success",
            message: c.fineVoidSuccessMessage(
              voided.fine_receipt_id,
              formatCurrencyVND(voided.amount_collected)
            ),
          });
          if (context?.reader_id === voided.reader_id) {
            void loadFineContext(voided.reader_id);
          }
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] }),
            queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY }),
            queryClient.invalidateQueries({ queryKey: FINES_QUERY_KEY }),
            queryClient.invalidateQueries({ queryKey: RETURNS_QUERY_KEY }),
          ]);
        }}
      />

      {/* Browser Print View (BM8 — Fine Collection Receipt) */}
      <FineReceiptPrintBM8 receipt={viewingFineReceipt ?? savedReceipt} />
    </>
  );
}
