import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookUp,
  CalendarClock,
  Eye,
  Pencil,
  Printer,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePickerVN } from "@/components/ui/date-picker";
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
  getRenewalContextApi,
  listRenewalsApi,
  lookupReadersApi,
  readerDetailQueryKey,
  READERS_QUERY_KEY,
  RENEWALS_QUERY_KEY,
  renewReaderCardApi,
  type ReaderLookupItem,
  type RenewalContextResponse,
  type RenewalCreatePayload,
  type RenewalSlipResponse,
} from "@/features/readers/api/readers-api";
import { RenewalSlipDetailDialog } from "@/features/readers/components/RenewalSlipDetailDialog";
import {
  DeleteRenewalSlipDialog,
  EditRenewalSlipDialog,
} from "@/features/readers/components/RenewalSlipManageDialogs";
import { useReaderLiveLookup } from "@/features/readers/hooks/use-reader-live-lookup";
import { RenewalSlipPrintBM2 } from "@/features/readers/components/ReaderPrintTemplates";
import { getSettingsApi, SETTINGS_QUERY_KEY } from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import {
  addMonthsClamped,
  calculateCompletedAge,
  diffDaysIso,
  formatDateVN,
  formatIntegerVN,
  getTodayIsoVN,
  parseDateVN,
} from "@/lib/formatters";
import {
  matchesVietnameseSearch,
  normalizeReaderLookupQuery,
  parsePositiveIntId,
} from "@/lib/validation";

interface EarlyRenewalModalState {
  oldExpiryIso: string;
  renewalIso: string;
  newExpiryIso: string;
  daysLost: number;
}

/**
 * MH08 — Renew Reader Card ("Màn hình Gia hạn thẻ độc giả", BM2, "QĐ2", Tables 5.16–5.17).
 */
export function RenewReaderCardPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  const canSearchReaders = hasPermission(FUNCTION_IDS.MANAGE_READERS);
  const canBorrowBooks = hasPermission(FUNCTION_IDS.BORROW_BOOKS);
  const r = UI_STRINGS.readers;

  const settingsQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: getSettingsApi,
    retry: false,
  });

  const renewalsQuery = useQuery({
    queryKey: RENEWALS_QUERY_KEY,
    queryFn: listRenewalsApi,
    retry: false,
  });

  const todayIso = getTodayIsoVN();
  const [searchInput, setSearchInput] = useState("");
  const [suggestions, setSuggestions] = useState<ReaderLookupItem[]>([]);
  const [isLookingUp, setIsLookingUp] = useState(false);

  const [context, setContext] = useState<RenewalContextResponse | null>(null);
  const [renewalDateText, setRenewalDateText] = useState(() => formatDateVN(todayIso));
  const [savedSlip, setSavedSlip] = useState<RenewalSlipResponse | null>(null);
  const [viewingRenewalSlip, setViewingRenewalSlip] =
    useState<RenewalSlipResponse | null>(null);
  const [editingRenewalId, setEditingRenewalId] = useState<number | null>(null);
  const [deletingRenewalSlip, setDeletingRenewalSlip] =
    useState<RenewalSlipResponse | null>(null);
  const [historyFilter, setHistoryFilter] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [earlyModal, setEarlyModal] = useState<EarlyRenewalModalState | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
  } | null>(null);

  const lookupInputRef = useRef<HTMLInputElement>(null);

  const settings = settingsQuery.data;
  const activeParams = useMemo(() => {
    if (context) {
      return context.params;
    }
    if (settings) {
      return {
        min_age: settings.TuoiToiThieu,
        max_age: settings.TuoiToiDa,
        card_validity_months: settings.ThoiHanThe,
      };
    }
    return null;
  }, [context, settings]);

  const settingsError = settingsQuery.isError
    ? settingsQuery.error instanceof ApiError
      ? settingsQuery.error.message
      : UI_STRINGS.errors.unexpectedError
    : null;

  const isLocked = savedSlip !== null;

  const { cancelPendingLookup } = useReaderLiveLookup({
    query: searchInput,
    enabled: !isLocked && !isSubmitting && context === null,
    onResults: setSuggestions,
  });

  const validateRenewalDateForContext = useCallback(
    (
      nextDateText: string,
      targetContext: RenewalContextResponse | null,
      cardMonths: number | null,
      minAge: number | null,
      maxAge: number | null
    ): string | null => {
      const currentTodayIso = getTodayIsoVN();
      const renewalIso = parseDateVN(nextDateText);
      if (!nextDateText.trim() || !renewalIso) {
        return r.errors.renewalDateInvalid;
      }
      if (renewalIso > currentTodayIso) {
        return r.errors.renewalDateFuture;
      }
      if (targetContext) {
        if (renewalIso < targetContext.reader.card_created_date) {
          return r.errors.renewalDateBeforeCreated(
            formatDateVN(targetContext.reader.card_created_date)
          );
        }
        if (
          targetContext.last_renewal_date &&
          renewalIso < targetContext.last_renewal_date
        ) {
          return r.errors.renewalDateBeforeLast(
            formatDateVN(targetContext.last_renewal_date)
          );
        }
        if (minAge !== null && maxAge !== null && cardMonths !== null) {
          const age = calculateCompletedAge(
            targetContext.reader.birth_date,
            renewalIso
          );
          if (age !== null && (age < minAge || age > maxAge)) {
            return r.errors.ageOutOfRangeRenew(minAge, maxAge, age);
          }
        }
        if (cardMonths !== null) {
          const anchorIso =
            renewalIso > targetContext.reader.card_expiry_date
              ? renewalIso
              : targetContext.reader.card_expiry_date;
          const newExpiryIso = addMonthsClamped(anchorIso, cardMonths);
          if (newExpiryIso && newExpiryIso <= targetContext.reader.card_expiry_date) {
            return r.errors.renewalDoesNotExtendExpiry(
              formatDateVN(newExpiryIso),
              formatDateVN(targetContext.reader.card_expiry_date)
            );
          }
        }
      }
      return null;
    },
    [r.errors]
  );

  const loadReaderContext = useCallback(
    async (readerId: number, currentDateText: string) => {
      cancelPendingLookup();
      setIsLookingUp(true);
      try {
        const fetched = await getRenewalContextApi(readerId);
        setContext(fetched);
        setSuggestions([]);
        setSearchInput(`${fetched.reader.id} – ${fetched.reader.full_name}`);
        setSavedSlip(null);

        const earlyError = validateRenewalDateForContext(
          currentDateText,
          fetched,
          fetched.params.card_validity_months,
          fetched.params.min_age,
          fetched.params.max_age
        );
        if (earlyError) {
          setFeedback({ type: "error", message: earlyError });
        } else {
          setFeedback(null);
        }
      } catch (err) {
        setContext(null);
        setSuggestions([]);
        setFeedback({
          type: "error",
          message:
            err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
        });
      } finally {
        setIsLookingUp(false);
      }
    },
    [cancelPendingLookup, validateRenewalDateForContext]
  );

  // Auto-load `?readerId=:id` when navigated from MH04 `butGiaHan` (Table 5.17 #1).
  const initialReaderIdParam = searchParams.get("readerId");
  useEffect(() => {
    if (!initialReaderIdParam) {
      return;
    }
    const parsedId = parsePositiveIntId(initialReaderIdParam);
    if (parsedId === null) {
      setFeedback({ type: "error", message: r.notFoundMessage });
      return;
    }
    void loadReaderContext(parsedId, formatDateVN(getTodayIsoVN()));
  }, [initialReaderIdParam, loadReaderContext, r.notFoundMessage]);

  // Stacked renewal formula: `NgayHetHanMoi = max(NgayGiaHan, NgayHetHanCu) + ThoiHanThe`.
  const computedNewExpiryDisplay = useMemo(() => {
    if (savedSlip) {
      return formatDateVN(savedSlip.new_expiry_date);
    }
    if (!activeParams) {
      return "—";
    }
    const renewalIso = parseDateVN(renewalDateText);
    if (!renewalIso || renewalIso > getTodayIsoVN()) {
      return "—";
    }
    const oldExpiryIso = context?.reader.card_expiry_date ?? null;
    const anchorIso =
      oldExpiryIso && renewalIso <= oldExpiryIso ? oldExpiryIso : renewalIso;
    const newExpiryIso = addMonthsClamped(
      anchorIso,
      activeParams.card_validity_months
    );
    return newExpiryIso ? formatDateVN(newExpiryIso) : "—";
  }, [activeParams, context?.reader.card_expiry_date, renewalDateText, savedSlip]);

  const renewalAnchorHint = useMemo(() => {
    if (!context || !activeParams || isLocked) {
      return null;
    }
    const renewalIso = parseDateVN(renewalDateText);
    if (!renewalIso || renewalIso > getTodayIsoVN()) {
      return null;
    }
    const oldExpiryIso = context.reader.card_expiry_date;
    if (renewalIso <= oldExpiryIso) {
      return r.renewStackedHint(
        formatDateVN(oldExpiryIso),
        activeParams.card_validity_months
      );
    }
    return r.renewExpiredHint(
      formatDateVN(renewalIso),
      activeParams.card_validity_months
    );
  }, [activeParams, context, isLocked, r, renewalDateText]);

  const oldExpiryDisplay = savedSlip
    ? formatDateVN(savedSlip.old_expiry_date)
    : context
      ? formatDateVN(context.reader.card_expiry_date)
      : "—";

  const renewalValidationError = useMemo(() => {
    if (isLocked || !context || !activeParams) {
      return null;
    }
    return validateRenewalDateForContext(
      renewalDateText,
      context,
      activeParams.card_validity_months,
      activeParams.min_age,
      activeParams.max_age
    );
  }, [activeParams, context, isLocked, renewalDateText, validateRenewalDateForContext]);

  async function handleLookupReader() {
    if (isLocked || isLookingUp || isSubmitting) {
      return;
    }

    cancelPendingLookup(searchInput);
    const normalizedQuery = normalizeReaderLookupQuery(searchInput);
    if (!normalizedQuery) {
      setContext(null);
      setSuggestions([]);
      setFeedback({ type: "error", message: r.noMatchMessage });
      return;
    }

    setIsLookingUp(true);
    setFeedback(null);

    try {
      const res = await lookupReadersApi(normalizedQuery);
      if (res.items.length === 0) {
        setContext(null);
        setSuggestions([]);
        setFeedback({ type: "error", message: r.noMatchMessage });
        return;
      }
      if (res.items.length === 1) {
        await loadReaderContext(res.items[0].id, renewalDateText);
        return;
      }
      // Multiple matches: open suggestion list to disambiguate; keep `butGiaHan` disabled.
      setContext(null);
      setSuggestions(res.items);
      setFeedback({ type: "info", message: r.lookupDisambiguateHint });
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

  function handleRenewalDateChange(next: string) {
    setRenewalDateText(next);
    if (isLocked) {
      return;
    }
    const errMsg = validateRenewalDateForContext(
      next,
      context,
      activeParams?.card_validity_months ?? null,
      activeParams?.min_age ?? null,
      activeParams?.max_age ?? null
    );
    setFeedback(errMsg ? { type: "error", message: errMsg } : null);
  }

  async function submitRenewal(
    renewalIso: string,
    confirmed: boolean,
    expectedOldExpiryDate?: string
  ) {
    if (!context || isSubmitting || isLocked) {
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    try {
      const payload: RenewalCreatePayload = {
        renewal_date: renewalIso,
        confirmed,
      };
      if (expectedOldExpiryDate !== undefined) {
        payload.expected_old_expiry_date = expectedOldExpiryDate;
      }
      const slip = await renewReaderCardApi(context.reader.id, payload);
      setSavedSlip(slip);
      setContext((prev) =>
        prev
          ? {
              ...prev,
              last_renewal_date: slip.renewal_date,
              reader: {
                ...prev.reader,
                card_expiry_date: slip.new_expiry_date,
              },
            }
          : prev
      );
      setFeedback({ type: "success", message: r.renewSuccessMessage });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: RENEWALS_QUERY_KEY }),
      ]);
    } catch (err) {
      // Concurrent renewal pushed expiry date forward while `confirmed === false` (Table 5.17 #5).
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        err.code === "RENEWAL_CONFIRMATION_REQUIRED"
      ) {
        const latestOldExpiry =
          typeof err.details.old_expiry_date === "string"
            ? err.details.old_expiry_date
            : context.reader.card_expiry_date;
        const latestNewExpiry =
          typeof err.details.new_expiry_date === "string"
            ? err.details.new_expiry_date
            : (addMonthsClamped(renewalIso, context.params.card_validity_months) ??
              renewalIso);
        const daysLost =
          typeof err.details.days_lost === "number"
            ? err.details.days_lost
            : Math.max(0, diffDaysIso(renewalIso, latestOldExpiry) ?? 0);
        const latestLastRenewal =
          typeof err.details.last_renewal_date === "string"
            ? err.details.last_renewal_date
            : context.last_renewal_date;

        setContext((prev) =>
          prev
            ? {
                ...prev,
                last_renewal_date: latestLastRenewal,
                reader: {
                  ...prev.reader,
                  card_expiry_date: latestOldExpiry,
                },
              }
            : prev
        );
        if (latestNewExpiry <= latestOldExpiry) {
          setFeedback({
            type: "error",
            message: r.errors.renewalDoesNotExtendExpiry(
              formatDateVN(latestNewExpiry),
              formatDateVN(latestOldExpiry)
            ),
          });
          return;
        }
        setEarlyModal({
          oldExpiryIso: latestOldExpiry,
          renewalIso,
          newExpiryIso: latestNewExpiry,
          daysLost,
        });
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

  function handleClickRenew() {
    if (isLocked || isSubmitting || settingsError) {
      return;
    }
    if (!context || !activeParams) {
      setFeedback({ type: "error", message: r.errors.readerRequiredForRenewal });
      return;
    }

    const validationErr = validateRenewalDateForContext(
      renewalDateText,
      context,
      activeParams.card_validity_months,
      activeParams.min_age,
      activeParams.max_age
    );
    if (validationErr) {
      setFeedback({ type: "error", message: validationErr });
      return;
    }

    const renewalIso = parseDateVN(renewalDateText);
    if (!renewalIso) {
      setFeedback({ type: "error", message: r.errors.renewalDateInvalid });
      return;
    }

    const oldExpiryIso = context.reader.card_expiry_date;
    const anchorIso = renewalIso > oldExpiryIso ? renewalIso : oldExpiryIso;
    const newExpiryIso = addMonthsClamped(
      anchorIso,
      activeParams.card_validity_months
    );
    if (!newExpiryIso) {
      setFeedback({ type: "error", message: r.errors.renewalDateInvalid });
      return;
    }
    if (newExpiryIso <= oldExpiryIso) {
      setFeedback({
        type: "error",
        message: r.errors.renewalDoesNotExtendExpiry(
          formatDateVN(newExpiryIso),
          formatDateVN(oldExpiryIso)
        ),
      });
      return;
    }

    // Stacked renewal preserves remaining days when renewing early, so submit directly
    // with `expected_old_expiry_date` for optimistic concurrency safety.
    void submitRenewal(renewalIso, true, oldExpiryIso);
  }

  function handleCancelEarlyModal() {
    setEarlyModal(null);
    setFeedback({ type: "warning", message: r.renewCancelledMessage });
  }

  function handleConfirmEarlyModal() {
    if (!earlyModal) {
      return;
    }
    const targetRenewalIso = earlyModal.renewalIso;
    const targetOldExpiryIso = earlyModal.oldExpiryIso;
    setEarlyModal(null);
    void submitRenewal(targetRenewalIso, true, targetOldExpiryIso);
  }

  function handleResetForm() {
    const freshToday = formatDateVN(getTodayIsoVN());
    setSearchInput("");
    setSuggestions([]);
    setContext(null);
    setSavedSlip(null);
    setEarlyModal(null);
    setRenewalDateText(freshToday);
    setFeedback(null);
    setTimeout(() => {
      lookupInputRef.current?.focus();
    }, 0);
  }

  function handlePrintSlip() {
    if (!savedSlip) {
      return;
    }
    window.print();
  }

  function handleGoBack() {
    navigate(canSearchReaders ? "/readers" : "/");
  }

  const activeBanner = settingsError
    ? { type: "error" as const, message: settingsError }
    : feedback;

  const filteredRenewals = useMemo(() => {
    const items = renewalsQuery.data?.items ?? [];
    if (!historyFilter.trim()) {
      return items;
    }
    return items.filter((item) =>
      matchesVietnameseSearch(
        `#${item.id} #${item.reader_id} ${item.full_name} ${formatDateVN(item.renewal_date)}`,
        historyFilter
      )
    );
  }, [historyFilter, renewalsQuery.data?.items]);

  return (
    <>
      <div className="mx-auto max-w-5xl space-y-6 print:hidden">
        <PageHeader
          icon={<CalendarClock className="h-5 w-5" aria-hidden="true" />}
          title={r.renewTitle}
          subtitle={r.renewSubtitle}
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

        {activeParams ? (
          <Alert variant="info">
            {r.policyHintRenew(
              activeParams.min_age,
              activeParams.max_age,
              activeParams.card_validity_months
            )}
          </Alert>
        ) : null}

        <Card>
          <CardContent className="space-y-5 pt-6">
            {activeBanner ? (
              <Alert
                id="lblThongBao"
                data-testid="lblThongBao"
                variant={activeBanner.type}
              >
                {activeBanner.message}
              </Alert>
            ) : null}

            {/* Reader Searchable Lookup (`cboTimDocGia` + `butTimDocGia`) */}
            <RequiredFieldsLegend />
            <div className="space-y-2">
              <Label htmlFor="cboTimDocGia" required>{r.lookupLabel}</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  ref={lookupInputRef}
                  id="cboTimDocGia"
                  data-testid="cboTimDocGia"
                  type="text"
                  maxLength={100}
                  placeholder={r.lookupPlaceholder}
                  disabled={isLocked || isSubmitting}
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    if (context) {
                      setContext(null);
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
                  <span>{isLookingUp ? r.lookupLoading : r.lookupButton}</span>
                </Button>
              </div>

              {/* Realtime & Multi-match Suggestion Dropdown */}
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
                        onClick={() => void loadReaderContext(item.id, renewalDateText)}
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
                          {r.cardExpiryDateLabel}: {formatDateVN(item.card_expiry_date)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            {/* Selected Reader Summary (BM2 fields) */}
            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.readerIdLabel}
                </dt>
                <dd
                  id="lblMaDocGia"
                  data-testid="lblMaDocGia"
                  className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
                >
                  {context ? context.reader.id : "—"}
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
                  {context ? context.reader.full_name : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.birthDateLabel}
                </dt>
                <dd
                  id="lblNgaySinh"
                  data-testid="lblNgaySinh"
                  className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
                >
                  {context ? formatDateVN(context.reader.birth_date) : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.oldExpiryLabel}
                </dt>
                <dd
                  id="lblNgayHetHanCu"
                  data-testid="lblNgayHetHanCu"
                  className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
                >
                  {oldExpiryDisplay}
                </dd>
              </div>
            </dl>

            {/* Renewal Date & New Expiry Preview */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="dtpNgayGiaHan" required>{r.renewalDateLabel}</Label>
                <DatePickerVN
                  id="dtpNgayGiaHan"
                  data-testid="dtpNgayGiaHan"
                  disabled={isLocked || isSubmitting}
                  maxIso={todayIso}
                  value={renewalDateText}
                  onChange={handleRenewalDateChange}
                />
              </div>

              <div className="space-y-1.5">
                <Label>{r.newExpiryLabel}</Label>
                <div
                  id="lblNgayHetHanMoi"
                  data-testid="lblNgayHetHanMoi"
                  className="flex h-10 items-center rounded-lg border border-[#BFE0D4] bg-[#ECF6F2]/60 px-3.5 text-sm font-semibold text-[#1B4D3E] tabular-nums"
                >
                  {computedNewExpiryDisplay}
                </div>
              </div>
            </div>

            {renewalAnchorHint ? (
              <p
                id="lblGoiYGiaHan"
                data-testid="lblGoiYGiaHan"
                className="rounded-xl border border-[#BFE0D4]/80 bg-[#ECF6F2]/50 px-3.5 py-2.5 text-xs leading-relaxed text-[#1B4D3E]"
              >
                {renewalAnchorHint}
              </p>
            ) : null}

            {/* Action Buttons */}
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
                id="butInPhieu"
                data-testid="butInPhieu"
                type="button"
                variant="outline"
                disabled={!savedSlip}
                title={!savedSlip ? r.printRenewalBeforeSaveTooltip : undefined}
                onClick={handlePrintSlip}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>{r.printSlipButton}</span>
              </Button>
              {savedSlip && canBorrowBooks ? (
                <Button
                  id="butChuyenMuonSach"
                  data-testid="butChuyenMuonSach"
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    navigate(`/circulation/borrows/new?readerId=${savedSlip.reader_id}`)
                  }
                >
                  <BookUp className="h-4 w-4" aria-hidden="true" />
                  <span>{r.borrowNowAfterSaveButton}</span>
                </Button>
              ) : null}
              <Button
                id="butGiaHan"
                data-testid="butGiaHan"
                type="button"
                disabled={
                  !context ||
                  isLocked ||
                  isSubmitting ||
                  settingsQuery.isLoading ||
                  Boolean(settingsError) ||
                  Boolean(renewalValidationError)
                }
                title={
                  isSubmitting
                    ? undefined
                    : isLocked
                      ? r.renewalAlreadySavedTooltip
                      : settingsQuery.isLoading
                        ? UI_STRINGS.common.disabledReasons.loadingMetadata
                        : settingsError
                          ? settingsError
                          : !context
                            ? r.errors.readerRequiredForRenewal
                            : renewalValidationError ?? undefined
                }
                onClick={handleClickRenew}
              >
                <CalendarClock className="h-4 w-4" aria-hidden="true" />
                <span>{isSubmitting ? r.renewingButton : r.renewSubmitButton}</span>
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Renewal History Table (`tblLichSuGiaHan`) */}
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">{r.renewalHistorySectionTitle}</CardTitle>
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                id="txtLocLichSuGiaHan"
                data-testid="txtLocLichSuGiaHan"
                type="text"
                placeholder={UI_STRINGS.common.quickFilterPlaceholder}
                className="h-8 bg-white pl-8 text-xs"
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
              />
            </div>
          </CardHeader>
          <CardContent className="table-flush p-0">
            <Table id="tblLichSuGiaHan" data-testid="tblLichSuGiaHan">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 px-3 text-center">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead className="w-28 px-3 whitespace-normal leading-tight">
                    {r.colRenewalSlipId}
                  </TableHead>
                  <TableHead className="min-w-[180px] px-3">
                    {r.readerFullNameLabel}
                  </TableHead>
                  <TableHead className="w-28 px-3 whitespace-nowrap">
                    {r.renewalDateLabel}
                  </TableHead>
                  <TableHead className="w-28 px-3 whitespace-normal leading-tight">
                    {r.oldExpiryLabel}
                  </TableHead>
                  <TableHead className="w-28 px-3 whitespace-normal leading-tight">
                    {r.newExpiryLabel}
                  </TableHead>
                  <TableHead className="w-56 px-3 text-right whitespace-nowrap">
                    {UI_STRINGS.common.actions}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {renewalsQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-slate-500">
                      {UI_STRINGS.app.loading}
                    </TableCell>
                  </TableRow>
                ) : renewalsQuery.isError ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-red-700">
                      {renewalsQuery.error instanceof ApiError
                        ? renewalsQuery.error.message
                        : UI_STRINGS.errors.unexpectedError}
                    </TableCell>
                  </TableRow>
                ) : (renewalsQuery.data?.items ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-slate-500">
                      {r.renewalHistoryEmpty}
                    </TableCell>
                  </TableRow>
                ) : filteredRenewals.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-slate-500">
                      {UI_STRINGS.common.quickFilterEmpty}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredRenewals.map((item, idx) => {
                    const isLatest = item.is_latest ?? true;
                    const canEdit = item.can_edit ?? isLatest;
                    const canDelete = item.can_delete ?? isLatest;
                    const deleteTooltip = !isLatest
                      ? r.deleteRenewalNotLatestTooltip
                      : !canDelete
                        ? r.deleteRenewalBlockedByBorrowTooltip(
                            item.max_borrow_date
                              ? formatDateVN(item.max_borrow_date)
                              : "",
                            formatDateVN(item.old_expiry_date)
                          )
                        : undefined;
                    return (
                      <TableRow
                        key={item.id}
                        className={!isLatest ? "bg-slate-50/60 opacity-75" : undefined}
                      >
                        <TableCell className="px-3 text-center text-xs tabular-nums text-slate-400">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="px-3 font-mono text-sm font-medium text-slate-700 tabular-nums whitespace-nowrap">
                          #{item.id}
                        </TableCell>
                        <TableCell className="px-3">
                          <span className="font-mono text-xs text-[#2D7A62] tabular-nums">
                            #{item.reader_id}
                          </span>{" "}
                          <span className="font-medium text-slate-900">
                            {item.full_name}
                          </span>
                        </TableCell>
                        <TableCell className="px-3 tabular-nums whitespace-nowrap text-slate-700">
                          {formatDateVN(item.renewal_date)}
                        </TableCell>
                        <TableCell className="px-3 tabular-nums whitespace-nowrap text-slate-600">
                          {formatDateVN(item.old_expiry_date)}
                        </TableCell>
                        <TableCell className="px-3 tabular-nums whitespace-nowrap font-medium text-[#2D7A62]">
                          {formatDateVN(item.new_expiry_date)}
                        </TableCell>
                        <TableCell className="px-3 whitespace-nowrap text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Button
                              id={`butXemPhieuGiaHan-${item.id}`}
                              data-testid={`butXemPhieuGiaHan-${item.id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5 text-xs"
                              onClick={() => setViewingRenewalSlip(item)}
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{r.viewRenewalShortButton}</span>
                            </Button>
                            <Button
                              id={`butSuaPhieuGiaHan-${item.id}`}
                              data-testid={`butSuaPhieuGiaHan-${item.id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5 text-xs"
                              disabled={!canEdit}
                              title={!canEdit ? r.editRenewalNotLatestTooltip : undefined}
                              onClick={() => setEditingRenewalId(item.id)}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{r.editRenewalButton}</span>
                            </Button>
                            <Button
                              id={`butXoaPhieuGiaHan-${item.id}`}
                              data-testid={`butXoaPhieuGiaHan-${item.id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 border-red-200/90 px-2.5 text-xs text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800"
                              disabled={!canDelete}
                              title={deleteTooltip}
                              onClick={() => setDeletingRenewalSlip(item)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{r.deleteRenewalButton}</span>
                            </Button>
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

      {/* Early-Renewal Confirmation Modal (`dlgCanhBaoConHan`, Table 5.16 #13) */}
      <AlertDialog
        open={earlyModal !== null}
        onOpenChange={(open) => {
          if (!open && earlyModal !== null) {
            handleCancelEarlyModal();
          }
        }}
      >
        <AlertDialogContent
          id="dlgCanhBaoConHan"
          data-testid="dlgCanhBaoConHan"
          className="print:hidden"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{r.earlyRenewModalTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {r.earlyRenewModalDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {earlyModal ? (
            <dl className="grid grid-cols-2 gap-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
              <div>
                <dt className="text-xs font-medium text-amber-800">
                  {r.oldExpiryLabel}
                </dt>
                <dd className="mt-0.5 font-semibold text-amber-950 tabular-nums">
                  {formatDateVN(earlyModal.oldExpiryIso)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-amber-800">
                  {r.renewalDateLabel}
                </dt>
                <dd className="mt-0.5 font-semibold text-amber-950 tabular-nums">
                  {formatDateVN(earlyModal.renewalIso)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-amber-800">
                  {r.newExpiryLabel}
                </dt>
                <dd className="mt-0.5 font-semibold text-amber-950 tabular-nums">
                  {formatDateVN(earlyModal.newExpiryIso)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-amber-800">
                  {r.earlyRenewDaysLostLabel}
                </dt>
                <dd className="mt-0.5 font-semibold text-red-700 tabular-nums">
                  {formatIntegerVN(earlyModal.daysLost)} {r.earlyRenewDaysUnit}
                </dd>
              </div>
            </dl>
          ) : null}

          <AlertDialogFooter>
            <Button
              id="butHuyGiaHan"
              data-testid="butHuyGiaHan"
              type="button"
              variant="outline"
              onClick={handleCancelEarlyModal}
            >
              {r.earlyRenewCancelButton}
            </Button>
            <Button
              id="butXacNhanGiaHan"
              data-testid="butXacNhanGiaHan"
              type="button"
              onClick={handleConfirmEarlyModal}
            >
              {r.earlyRenewConfirmButton}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Historical Renewal Detail & BM2 Reprint Dialog */}
      <RenewalSlipDetailDialog
        slip={viewingRenewalSlip}
        onClose={() => setViewingRenewalSlip(null)}
        onReprint={() => {
          if (viewingRenewalSlip) {
            window.print();
          }
        }}
      />

      {/* Guarded Edit Renewal Slip Modal (latest slip per reader only) */}
      <EditRenewalSlipDialog
        slipId={editingRenewalId}
        onClose={() => setEditingRenewalId(null)}
        onConflictRefresh={() => {
          void queryClient.invalidateQueries({ queryKey: RENEWALS_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY });
        }}
        onUpdated={(updated) => {
          setEditingRenewalId(null);
          setFeedback({
            type: "success",
            message: r.editRenewalSuccessMessage(
              updated.id,
              formatDateVN(updated.new_expiry_date)
            ),
          });
          if (savedSlip && savedSlip.id === updated.id) {
            setSavedSlip(updated);
          }
          if (viewingRenewalSlip && viewingRenewalSlip.id === updated.id) {
            setViewingRenewalSlip(updated);
          }
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: RENEWALS_QUERY_KEY }),
            queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY }),
            queryClient.invalidateQueries({
              queryKey: readerDetailQueryKey(updated.reader_id),
            }),
          ]);
          if (context && context.reader.id === updated.reader_id) {
            void getRenewalContextApi(updated.reader_id)
              .then((refreshed) => setContext(refreshed))
              .catch(() => {});
          }
        }}
      />

      {/* Guarded Cancel Renewal Slip Confirmation Dialog */}
      <DeleteRenewalSlipDialog
        slip={deletingRenewalSlip}
        onClose={() => setDeletingRenewalSlip(null)}
        onConflictRefresh={() => {
          void queryClient.invalidateQueries({ queryKey: RENEWALS_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY });
        }}
        onDeleted={(deletedId, readerId) => {
          setDeletingRenewalSlip(null);
          if (viewingRenewalSlip && viewingRenewalSlip.id === deletedId) {
            setViewingRenewalSlip(null);
          }
          if (savedSlip && savedSlip.id === deletedId) {
            setSavedSlip(null);
          }
          setFeedback({
            type: "success",
            message: r.deleteRenewalSuccessMessage(deletedId),
          });
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: RENEWALS_QUERY_KEY }),
            queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY }),
            queryClient.invalidateQueries({
              queryKey: readerDetailQueryKey(readerId),
            }),
          ]);
          if (context && context.reader.id === readerId) {
            void getRenewalContextApi(readerId)
              .then((refreshed) => setContext(refreshed))
              .catch(() => {});
          }
        }}
      />

      {/* Browser Print View (BM2 — Card Renewal Slip) */}
      <RenewalSlipPrintBM2 slip={viewingRenewalSlip ?? savedSlip} />
    </>
  );
}
