import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Printer,
  ReceiptText,
  RotateCcw,
  Save,
  Search,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FUNCTION_IDS } from "@/constants/permissions";
import { UI_STRINGS } from "@/constants/ui-strings";
import { useAuth } from "@/features/auth/context/use-auth";
import {
  createFineReceiptApi,
  getFineContextApi,
  type FineContextResponse,
  type FineReceiptResponse,
} from "@/features/circulation/api/circulation-api";
import { FineReceiptPrintBM8 } from "@/features/circulation/components/CirculationPrintTemplates";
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
  normalizeReaderLookupQuery,
  parsePositiveIntId,
  parsePositiveVndInput,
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

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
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
      setFeedback({ type: "error", message: c.errors.fineAmountInvalid });
      return;
    }
    if (parsed > context.total_debt) {
      setFeedback({
        type: "error",
        message: c.errors.fineAmountExceedsDebt(formatCurrencyVND(context.total_debt)),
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
      await queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY });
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
      <div className="mx-auto max-w-4xl space-y-6 print:hidden">
        <PageHeader
          icon={<ReceiptText className="h-5 w-5" aria-hidden="true" />}
          title={c.fineTitle}
          subtitle={c.fineSubtitle}
          badge="MH16 · BM8"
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
              >
                {feedback.message}
              </Alert>
            ) : null}

            {/* Row 1: MaPhieuThu & NgayThu */}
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
              <Label htmlFor="cboTimDocGia">{c.lookupLabel}</Label>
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
                <Label htmlFor="numSoTienThu">{c.fineAmountLabel}</Label>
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
                    }
                  }}
                />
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
      </div>

      {/* Browser Print View (BM8 — Fine Collection Receipt) */}
      <FineReceiptPrintBM8 receipt={savedReceipt} />
    </>
  );
}
