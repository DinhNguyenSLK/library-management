import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookCheck,
  BookOpenCheck,
  CalendarClock,
  Eye,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
  BOOK_COPIES_QUERY_KEY,
  getBookCopyDetailApi,
  type BookCopyLookupItem,
  type BookCopyStatus,
} from "@/features/books/api/books-api";
import { useBookCopyLiveLookup } from "@/features/books/hooks/use-book-copy-live-lookup";
import {
  borrowDetailQueryKey,
  BORROWS_QUERY_KEY,
  createBorrowSlipApi,
  getBorrowContextApi,
  getBorrowSlipDetailApi,
  listBorrowSlipsApi,
  type BorrowContextResponse,
  type BorrowSlipResponse,
  type BorrowSlipSummary,
} from "@/features/circulation/api/circulation-api";
import {
  DeleteBorrowSlipDialog,
  EditBorrowSlipDialog,
} from "@/features/circulation/components/BorrowSlipManageDialogs";
import { BorrowSlipPrintBM6 } from "@/features/circulation/components/CirculationPrintTemplates";
import { BorrowSlipDetailDialog } from "@/features/circulation/components/CirculationSlipDetailDialogs";
import {
  lookupReadersApi,
  READERS_QUERY_KEY,
  type ReaderLookupItem,
} from "@/features/readers/api/readers-api";
import { useReaderLiveLookup } from "@/features/readers/hooks/use-reader-live-lookup";
import { getSettingsApi, SETTINGS_QUERY_KEY } from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import {
  addDaysIso,
  formatDateVN,
  formatIntegerVN,
  getTodayIsoVN,
  parseDateVN,
} from "@/lib/formatters";
import {
  BOOK_COPY_ID_PREFIXES,
  matchesVietnameseSearch,
  normalizeReaderLookupQuery,
  parsePositiveIntId,
  parsePrefixedPositiveIntId,
} from "@/lib/validation";

interface BorrowDraftRow {
  copy_id: number;
  title: string;
  genre_name: string;
  authors: string[];
  receipt_date: string;
  last_return_date: string | null;
}

function getCopyStatusBadgeVariant(
  status: BookCopyStatus
): "available" | "borrowed" | "retired" {
  if (status === UI_STRINGS.bookCopyStatus.available) {
    return "available";
  }
  if (status === UI_STRINGS.bookCopyStatus.borrowed) {
    return "borrowed";
  }
  return "retired";
}

function getCopyBorrowDateViolation(
  row: BorrowDraftRow,
  borrowIso: string | null
): string | null {
  if (!borrowIso) {
    return null;
  }
  const err = UI_STRINGS.circulation.errors;
  if (borrowIso < row.receipt_date) {
    return err.borrowDateBeforeReceipt(row.copy_id, formatDateVN(row.receipt_date));
  }
  if (row.last_return_date && borrowIso < row.last_return_date) {
    return err.borrowDateBeforeLastReturn(
      row.copy_id,
      formatDateVN(row.last_return_date)
    );
  }
  return null;
}

/**
 * MH13 — Create Borrow Slip ("Màn hình Lập phiếu mượn sách", BM6, "QĐ6", Formula 2.4,
 * Tables 5.26–5.27).
 */
export function CreateBorrowSlipPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  const canRenewReader = hasPermission(FUNCTION_IDS.RENEW_READER);
  const canReturnBooks = hasPermission(FUNCTION_IDS.RETURN_BOOKS);

  const c = UI_STRINGS.circulation;
  const b = UI_STRINGS.books;
  const r = UI_STRINGS.readers;

  const settingsQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: getSettingsApi,
    retry: false,
  });

  const borrowsQuery = useQuery({
    queryKey: BORROWS_QUERY_KEY,
    queryFn: listBorrowSlipsApi,
    retry: false,
  });

  const todayIso = getTodayIsoVN();
  const [searchInput, setSearchInput] = useState("");
  const [suggestions, setSuggestions] = useState<ReaderLookupItem[]>([]);
  const [isLookingUpReader, setIsLookingUpReader] = useState(false);

  const [context, setContext] = useState<BorrowContextResponse | null>(null);
  const lastLoadedReaderIdRef = useRef<number | null>(null);
  const [borrowDateText, setBorrowDateText] = useState(() => formatDateVN(todayIso));
  const [copyIdInput, setCopyIdInput] = useState("");
  const [copySuggestions, setCopySuggestions] = useState<BookCopyLookupItem[]>([]);
  const [isLookingUpCopy, setIsLookingUpCopy] = useState(false);
  const [rows, setRows] = useState<BorrowDraftRow[]>([]);

  const [savedSlip, setSavedSlip] = useState<BorrowSlipResponse | null>(null);
  const [viewingBorrowId, setViewingBorrowId] = useState<number | null>(null);
  const [editingBorrowId, setEditingBorrowId] = useState<number | null>(null);
  const [deletingBorrowSlip, setDeletingBorrowSlip] =
    useState<BorrowSlipSummary | null>(null);
  const [historyFilter, setHistoryFilter] = useState("");

  const borrowDetailQuery = useQuery({
    queryKey: borrowDetailQueryKey(viewingBorrowId ?? 0),
    queryFn: () => getBorrowSlipDetailApi(viewingBorrowId!),
    enabled: viewingBorrowId !== null,
    retry: false,
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
  } | null>(null);

  const lookupInputRef = useRef<HTMLInputElement>(null);
  const copyInputRef = useRef<HTMLInputElement>(null);

  const isLocked = savedSlip !== null;
  const settings = settingsQuery.data;

  const { cancelPendingLookup } = useReaderLiveLookup({
    query: searchInput,
    enabled: !isLocked && !isSubmitting && context === null,
    onResults: setSuggestions,
  });

  const activeParams = useMemo(() => {
    if (context) {
      return context.params;
    }
    if (settings) {
      return {
        max_borrow_books: settings.SoSachMuonToiDa,
        max_borrow_days: settings.SoNgayMuonToiDa,
      };
    }
    return null;
  }, [context, settings]);

  const settingsError = settingsQuery.isError
    ? settingsQuery.error instanceof ApiError
      ? settingsQuery.error.message
      : UI_STRINGS.errors.unexpectedError
    : null;

  const parsedBorrowIso = parseDateVN(borrowDateText);
  const borrowDateError = useMemo(() => {
    if (isLocked) {
      return null;
    }
    if (!borrowDateText.trim() || !parsedBorrowIso) {
      return c.errors.borrowDateInvalid;
    }
    if (parsedBorrowIso > getTodayIsoVN()) {
      return c.errors.borrowDateFuture;
    }
    return null;
  }, [borrowDateText, c.errors.borrowDateFuture, c.errors.borrowDateInvalid, isLocked, parsedBorrowIso]);

  // Formula (2.4): live `HanTra = NgayMuon + SoNgayMuonToiDa`.
  const dueDateDisplay = useMemo(() => {
    if (savedSlip) {
      return formatDateVN(savedSlip.due_date);
    }
    if (!activeParams || borrowDateError || !parsedBorrowIso) {
      return "—";
    }
    const dueIso = addDaysIso(parsedBorrowIso, activeParams.max_borrow_days);
    return dueIso ? formatDateVN(dueIso) : "—";
  }, [activeParams, borrowDateError, parsedBorrowIso, savedSlip]);

  // Evaluate reader eligibility under "QĐ6" at `parsedBorrowIso`.
  const readerEligibility = useMemo(() => {
    if (!context || !activeParams) {
      return {
        eligible: false,
        reason: null as string | null,
        expired: false,
        overdueCount: 0,
        quotaFull: false,
      };
    }
    if (isLocked) {
      return {
        eligible: true,
        reason: null as string | null,
        expired: false,
        overdueCount: 0,
        quotaFull: false,
      };
    }
    if (borrowDateError || !parsedBorrowIso) {
      return {
        eligible: false,
        reason: borrowDateError,
        expired: false,
        overdueCount: 0,
        quotaFull: false,
      };
    }
    if (parsedBorrowIso < context.reader.card_created_date) {
      return {
        eligible: false,
        reason: c.errors.borrowDateBeforeCreated(
          formatDateVN(context.reader.card_created_date)
        ),
        expired: false,
        overdueCount: 0,
        quotaFull: false,
      };
    }
    if (parsedBorrowIso > context.reader.card_expiry_date) {
      return {
        eligible: false,
        reason: c.errors.borrowCardExpired(
          formatDateVN(context.reader.card_expiry_date)
        ),
        expired: true,
        overdueCount: 0,
        quotaFull: false,
      };
    }
    const overdueCount = context.active_loans.filter(
      (loan) => loan.due_date < parsedBorrowIso
    ).length;
    if (overdueCount > 0) {
      return {
        eligible: false,
        reason: c.errors.borrowReaderOverdue(overdueCount),
        expired: false,
        overdueCount,
        quotaFull: false,
      };
    }
    if (context.active_loans.length >= activeParams.max_borrow_books) {
      return {
        eligible: false,
        reason: c.errors.borrowQuotaReached(activeParams.max_borrow_books),
        expired: false,
        overdueCount: 0,
        quotaFull: true,
      };
    }
    return {
      eligible: true,
      reason: null as string | null,
      expired: false,
      overdueCount: 0,
      quotaFull: false,
    };
  }, [activeParams, borrowDateError, c.errors, context, isLocked, parsedBorrowIso]);

  // Per-row date violations when `dtpNgayMuon` changes (Table 5.27 #3).
  const rowViolations = useMemo(() => {
    const map = new Map<number, string>();
    if (isLocked || borrowDateError || !parsedBorrowIso) {
      return map;
    }
    for (const row of rows) {
      const violation = getCopyBorrowDateViolation(row, parsedBorrowIso);
      if (violation) {
        map.set(row.copy_id, violation);
      }
    }
    return map;
  }, [borrowDateError, isLocked, parsedBorrowIso, rows]);

  const activeLoanCount = context?.active_loans.length ?? 0;
  const maxBooks = activeParams?.max_borrow_books ?? 0;
  const totalCountOnSlip = isLocked
    ? activeLoanCount
    : activeLoanCount + rows.length;
  const isQuotaReachedWithSlip =
    activeParams !== null && activeLoanCount + rows.length >= activeParams.max_borrow_books;

  const canEnterCopy =
    !isLocked &&
    !isSubmitting &&
    !settingsError &&
    context !== null &&
    readerEligibility.eligible &&
    !isQuotaReachedWithSlip;

  const { cancelPendingLookup: cancelPendingCopyLookup } = useBookCopyLiveLookup({
    query: copyIdInput,
    enabled: canEnterCopy,
    onResults: setCopySuggestions,
  });

  const canSubmitBorrow =
    !isLocked &&
    !isSubmitting &&
    !settingsError &&
    context !== null &&
    readerEligibility.eligible &&
    borrowDateError === null &&
    rows.length > 0 &&
    rowViolations.size === 0;

  const evaluateContextMessage = useCallback(
    (
      nextContext: BorrowContextResponse,
      nextBorrowIso: string | null,
      nextRows: BorrowDraftRow[]
    ): string | null => {
      if (!nextBorrowIso) {
        return c.errors.borrowDateInvalid;
      }
      if (nextBorrowIso > getTodayIsoVN()) {
        return c.errors.borrowDateFuture;
      }
      if (nextBorrowIso < nextContext.reader.card_created_date) {
        return c.errors.borrowDateBeforeCreated(
          formatDateVN(nextContext.reader.card_created_date)
        );
      }
      if (nextBorrowIso > nextContext.reader.card_expiry_date) {
        return c.errors.borrowCardExpired(
          formatDateVN(nextContext.reader.card_expiry_date)
        );
      }
      const overdue = nextContext.active_loans.filter(
        (loan) => loan.due_date < nextBorrowIso
      ).length;
      if (overdue > 0) {
        return c.errors.borrowReaderOverdue(overdue);
      }
      if (nextContext.active_loans.length >= nextContext.params.max_borrow_books) {
        return c.errors.borrowQuotaReached(nextContext.params.max_borrow_books);
      }
      if (nextRows.some((row) => getCopyBorrowDateViolation(row, nextBorrowIso) !== null)) {
        return c.errors.borrowHasViolatingRows;
      }
      return null;
    },
    [c.errors]
  );

  const loadReaderContext = useCallback(
    async (readerId: number) => {
      cancelPendingLookup();
      cancelPendingCopyLookup();
      setCopySuggestions([]);
      setIsLookingUpReader(true);
      try {
        const fetched = await getBorrowContextApi(readerId);
        const switchingReader =
          lastLoadedReaderIdRef.current !== null &&
          lastLoadedReaderIdRef.current !== fetched.reader.id;
        const nextRows = switchingReader ? [] : rows;
        if (switchingReader) {
          setRows([]);
        }
        lastLoadedReaderIdRef.current = fetched.reader.id;
        setContext(fetched);
        setSuggestions([]);
        setSearchInput(`${fetched.reader.id} – ${fetched.reader.full_name}`);
        setSavedSlip(null);

        const currentBorrowIso = parseDateVN(borrowDateText);
        const errMsg = evaluateContextMessage(fetched, currentBorrowIso, nextRows);
        if (errMsg) {
          setFeedback({ type: "error", message: errMsg });
        } else {
          setFeedback(null);
          setTimeout(() => copyInputRef.current?.focus(), 0);
        }
      } catch (err) {
        lastLoadedReaderIdRef.current = null;
        setContext(null);
        setSuggestions([]);
        setRows([]);
        setCopyIdInput("");
        setFeedback({
          type: "error",
          message:
            err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
        });
      } finally {
        setIsLookingUpReader(false);
      }
    },
    [
      borrowDateText,
      cancelPendingCopyLookup,
      cancelPendingLookup,
      evaluateContextMessage,
      rows,
    ]
  );

  async function handleLookupReader() {
    if (isLocked || isLookingUpReader || isSubmitting) {
      return;
    }
    cancelPendingLookup(searchInput);
    cancelPendingCopyLookup();
    setCopySuggestions([]);
    const normalizedQuery = normalizeReaderLookupQuery(searchInput);
    if (!normalizedQuery) {
      lastLoadedReaderIdRef.current = null;
      setContext(null);
      setSuggestions([]);
      setRows([]);
      setCopyIdInput("");
      setFeedback({ type: "error", message: c.readerNoMatch });
      return;
    }

    setIsLookingUpReader(true);
    setFeedback(null);

    try {
      const res = await lookupReadersApi(normalizedQuery);
      if (res.items.length === 0) {
        lastLoadedReaderIdRef.current = null;
        setContext(null);
        setSuggestions([]);
        setRows([]);
        setCopyIdInput("");
        setFeedback({ type: "error", message: c.readerNoMatch });
        return;
      }
      if (res.items.length === 1) {
        await loadReaderContext(res.items[0].id);
        return;
      }
      lastLoadedReaderIdRef.current = null;
      setContext(null);
      setRows([]);
      setCopyIdInput("");
      setSuggestions(res.items);
      setFeedback({ type: "info", message: c.lookupDisambiguateHint });
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsLookingUpReader(false);
    }
  }

  function handleBorrowDateChange(nextText: string) {
    setBorrowDateText(nextText);
    if (isLocked) {
      return;
    }
    const nextIso = parseDateVN(nextText);
    if (!nextText.trim() || !nextIso) {
      setFeedback({ type: "error", message: c.errors.borrowDateInvalid });
      return;
    }
    if (nextIso > getTodayIsoVN()) {
      setFeedback({ type: "error", message: c.errors.borrowDateFuture });
      return;
    }
    if (context) {
      const errMsg = evaluateContextMessage(context, nextIso, rows);
      setFeedback(errMsg ? { type: "error", message: errMsg } : null);
    } else {
      setFeedback(null);
    }
  }

  async function handleAddBook(explicitCopyId?: number) {
    if (!canEnterCopy || isLookingUpCopy || !context || !activeParams || !parsedBorrowIso) {
      return;
    }

    cancelPendingCopyLookup(copyIdInput);

    const parsedCopyId =
      explicitCopyId ??
      parsePrefixedPositiveIntId(copyIdInput, BOOK_COPY_ID_PREFIXES);
    if (parsedCopyId === null) {
      setFeedback({ type: "error", message: c.errors.borrowCopyIdInvalid });
      return;
    }

    if (rows.some((row) => row.copy_id === parsedCopyId)) {
      setFeedback({ type: "error", message: c.errors.borrowCopyDuplicate });
      return;
    }

    if (context.active_loans.length + rows.length + 1 > activeParams.max_borrow_books) {
      setFeedback({
        type: "error",
        message: c.errors.borrowQuotaReached(activeParams.max_borrow_books),
      });
      return;
    }

    setIsLookingUpCopy(true);
    setFeedback(null);

    try {
      const detail = await getBookCopyDetailApi(parsedCopyId);
      if (detail.status !== UI_STRINGS.bookCopyStatus.available) {
        setFeedback({
          type: "error",
          message: c.errors.borrowCopyUnavailable(detail.copy_id, detail.status),
        });
        return;
      }

      const candidateRow: BorrowDraftRow = {
        copy_id: detail.copy_id,
        title: detail.title,
        genre_name: detail.genre_name,
        authors: detail.authors,
        receipt_date: detail.receipt_date,
        last_return_date: detail.last_return_date,
      };
      const dateViolation = getCopyBorrowDateViolation(candidateRow, parsedBorrowIso);
      if (dateViolation) {
        setFeedback({ type: "error", message: dateViolation });
        return;
      }

      const nextRows = [...rows, candidateRow];
      setRows(nextRows);
      setCopyIdInput("");
      setCopySuggestions([]);

      const anyRemainingViolation = nextRows.some(
        (row) => getCopyBorrowDateViolation(row, parsedBorrowIso) !== null
      );
      if (!anyRemainingViolation) {
        setFeedback(null);
      }
      if (context.active_loans.length + nextRows.length < activeParams.max_borrow_books) {
        setTimeout(() => copyInputRef.current?.focus(), 0);
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsLookingUpCopy(false);
    }
  }

  function handleRemoveRow(copyId: number) {
    if (isLocked || isSubmitting) {
      return;
    }
    const nextRows = rows.filter((row) => row.copy_id !== copyId);
    setRows(nextRows);
    if (context && parsedBorrowIso && !borrowDateError) {
      const errMsg = evaluateContextMessage(context, parsedBorrowIso, nextRows);
      setFeedback(errMsg ? { type: "error", message: errMsg } : null);
    }
  }

  async function handleSubmitBorrow() {
    if (!canSubmitBorrow || !context || !parsedBorrowIso) {
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    try {
      const created = await createBorrowSlipApi({
        reader_id: context.reader.id,
        borrow_date: parsedBorrowIso,
        copy_ids: rows.map((row) => row.copy_id),
      });
      setSavedSlip(created);
      setContext((prev) =>
        prev
          ? {
              ...prev,
              active_loans: [
                ...prev.active_loans,
                ...created.items.map((item, idx) => ({
                  borrow_detail_id: -(idx + 1),
                  copy_id: item.copy_id,
                  title: item.title,
                  borrow_date: created.borrow_date,
                  due_date: created.due_date,
                })),
              ],
            }
          : prev
      );
      setFeedback({
        type: "success",
        message: c.borrowSuccessMessage(
          created.borrow_slip_id,
          formatDateVN(created.due_date)
        ),
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] }),
        queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: BORROWS_QUERY_KEY }),
      ]);
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleResetForm() {
    const freshToday = formatDateVN(getTodayIsoVN());
    cancelPendingLookup();
    cancelPendingCopyLookup();
    lastLoadedReaderIdRef.current = null;
    setSearchInput("");
    setSuggestions([]);
    setContext(null);
    setBorrowDateText(freshToday);
    setCopyIdInput("");
    setCopySuggestions([]);
    setRows([]);
    setSavedSlip(null);
    setFeedback(null);
    setTimeout(() => lookupInputRef.current?.focus(), 0);
  }

  function handlePrintSlip() {
    if (!savedSlip) {
      return;
    }
    window.print();
  }

  const activeBanner = settingsError
    ? { type: "error" as const, message: settingsError }
    : feedback;

  // Auto-load `?readerId=:id` once when navigated from MH04/MH05/MH08.
  const initialReaderIdParam = searchParams.get("readerId");
  const appliedReaderParamRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      !initialReaderIdParam ||
      appliedReaderParamRef.current === initialReaderIdParam
    ) {
      return;
    }
    appliedReaderParamRef.current = initialReaderIdParam;
    const parsedId = parsePositiveIntId(initialReaderIdParam);
    if (parsedId === null) {
      setFeedback({ type: "error", message: r.notFoundMessage });
      return;
    }
    void loadReaderContext(parsedId);
  }, [initialReaderIdParam, loadReaderContext, r.notFoundMessage]);

  const overdueLoansAtBorrowDate = useMemo(() => {
    if (!context || !parsedBorrowIso || isLocked) {
      return [];
    }
    return context.active_loans.filter((loan) => loan.due_date < parsedBorrowIso);
  }, [context, isLocked, parsedBorrowIso]);

  const filteredBorrows = useMemo(() => {
    const items = borrowsQuery.data?.items ?? [];
    if (!historyFilter.trim()) {
      return items;
    }
    return items.filter((item) =>
      matchesVietnameseSearch(
        `#${item.borrow_slip_id} #${item.reader_id} ${item.full_name} ${formatDateVN(item.borrow_date)}`,
        historyFilter
      )
    );
  }, [borrowsQuery.data?.items, historyFilter]);

  return (
    <>
      <div className="space-y-6 print:hidden">
        <PageHeader
          icon={<BookOpenCheck className="h-5 w-5" aria-hidden="true" />}
          title={c.borrowTitle}
          subtitle={c.borrowSubtitle}
          actions={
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
          }
        />

        {activeParams ? (
          <Alert variant="info">
            {c.borrowPolicyHint(
              activeParams.max_borrow_books,
              activeParams.max_borrow_days
            )}
          </Alert>
        ) : null}

        {activeBanner ? (
          <Alert
            id="lblThongBao"
            data-testid="lblThongBao"
            variant={activeBanner.type}
          >
            {activeBanner.message}
          </Alert>
        ) : null}

        {/* Borrow Header & Reader Lookup Card */}
        <Card>
          <CardContent className="space-y-5 pt-6">
            <RequiredFieldsLegend />
            {/* Row 1: Slip ID, Borrow Date, Due Date */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>{c.borrowSlipIdLabel}</Label>
                <div
                  id="lblMaPhieuMuon"
                  data-testid="lblMaPhieuMuon"
                  className={
                    savedSlip !== null
                      ? "flex h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 text-sm font-semibold text-slate-900 tabular-nums"
                      : "flex h-10 items-center rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 text-xs italic text-slate-500"
                  }
                >
                  {savedSlip !== null
                    ? savedSlip.borrow_slip_id
                    : UI_STRINGS.common.autoAssignedPlaceholder}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dtpNgayMuon" required>{c.borrowDateLabel}</Label>
                <DatePickerVN
                  id="dtpNgayMuon"
                  data-testid="dtpNgayMuon"
                  disabled={isLocked || isSubmitting}
                  maxIso={todayIso}
                  value={borrowDateText}
                  onChange={handleBorrowDateChange}
                />
              </div>

              <div className="space-y-1.5">
                <Label>{c.dueDateLabel}</Label>
                <div
                  id="lblHanTra"
                  data-testid="lblHanTra"
                  className="flex h-10 items-center rounded-lg border border-[#BFE0D4] bg-[#ECF6F2]/60 px-3.5 text-sm font-semibold text-[#1B4D3E] tabular-nums"
                >
                  {dueDateDisplay}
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
                      lastLoadedReaderIdRef.current = null;
                      setContext(null);
                      setRows([]);
                      setCopyIdInput("");
                      setCopySuggestions([]);
                      cancelPendingCopyLookup();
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
                  disabled={isLocked || isLookingUpReader || isSubmitting}
                  onClick={() => void handleLookupReader()}
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <span>{isLookingUpReader ? c.lookupLoading : c.lookupButton}</span>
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
                        onClick={() => void loadReaderContext(item.id)}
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

            {/* Reader Status Summary (`lblMaDocGia`, `lblHoTenDocGia`, `lblTinhTrangDocGia`) */}
            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-4">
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
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.readerStatusLabel}
                </dt>
                <dd
                  id="lblTinhTrangDocGia"
                  data-testid="lblTinhTrangDocGia"
                  className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-900 tabular-nums"
                >
                  {context ? (
                    <>
                      <span>
                        {c.readerExpiryShort}:{" "}
                        <strong>{formatDateVN(context.reader.card_expiry_date)}</strong>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span>
                        {c.readerQuotaShort}:{" "}
                        <strong>
                          {totalCountOnSlip} / {maxBooks}
                        </strong>
                      </span>
                      {readerEligibility.expired ? (
                        <Badge variant="danger">{c.readerExpiredBadge}</Badge>
                      ) : readerEligibility.overdueCount > 0 ? (
                        <Badge variant="danger">{c.readerOverdueBadge}</Badge>
                      ) : isQuotaReachedWithSlip && !isLocked ? (
                        <Badge variant="warning">{c.readerQuotaFullBadge}</Badge>
                      ) : readerEligibility.eligible ? (
                        <Badge variant="available">{c.readerEligibleBadge}</Badge>
                      ) : null}
                    </>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
            </dl>

            {/* Contextual Quick Resolution Callouts (Slide 22) */}
            {!isLocked && context && readerEligibility.expired && canRenewReader ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200/90 bg-red-50/55 px-4 py-3 text-xs text-red-800">
                <span>
                  {c.errors.borrowCardExpired(
                    formatDateVN(context.reader.card_expiry_date)
                  )}
                </span>
                <Button
                  id="butChuyenGiaHanNgay"
                  data-testid="butChuyenGiaHanNgay"
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 border-red-200 bg-white text-xs text-red-700 hover:bg-red-50"
                  onClick={() =>
                    navigate(`/readers/renew?readerId=${context.reader.id}`)
                  }
                >
                  <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{c.quickRenewExpiredButton}</span>
                </Button>
              </div>
            ) : null}

            {!isLocked && context && overdueLoansAtBorrowDate.length > 0 ? (
              <div
                id="secSachQuaHanChanMuon"
                data-testid="secSachQuaHanChanMuon"
                className="space-y-2 rounded-xl border border-red-200/90 bg-red-50/55 p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-red-800">
                    {c.overdueBlockingListTitle}
                  </p>
                  {canReturnBooks ? (
                    <Button
                      id="butChuyenTraSachNgay"
                      data-testid="butChuyenTraSachNgay"
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 border-red-200 bg-white text-xs text-red-700 hover:bg-red-50"
                      onClick={() =>
                        navigate(`/circulation/returns/new?readerId=${context.reader.id}`)
                      }
                    >
                      <BookCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{c.quickGoToReturnButton}</span>
                    </Button>
                  ) : null}
                </div>
                <ul className="space-y-1 text-red-900">
                  {overdueLoansAtBorrowDate.map((loan) => (
                    <li key={loan.copy_id} className="tabular-nums">
                      <span className="font-mono font-semibold">#{loan.copy_id}</span> –{" "}
                      <span className="font-medium">{loan.title}</span> ({c.dueDateLabel}:{" "}
                      {formatDateVN(loan.due_date)})
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {!isLocked &&
            context &&
            readerEligibility.eligible &&
            context.active_loans.length > 0 ? (
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/65 px-3.5 py-2.5 text-xs text-slate-600">
                <span className="font-semibold text-slate-700">
                  {c.activeHoldingListTitle(
                    formatIntegerVN(context.active_loans.length)
                  )}{" "}
                </span>
                <span>
                  {context.active_loans
                    .map((loan) => `#${loan.copy_id} ${loan.title}`)
                    .join(" · ")}
                </span>
              </div>
            ) : null}

            {/* Book Copy Entry (`txtMaCuonSach` + `butThemSach`) */}
            <div className="space-y-1.5">
              <Label htmlFor="txtMaCuonSach" required>{c.copyCodeInputLabel}</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  ref={copyInputRef}
                  id="txtMaCuonSach"
                  data-testid="txtMaCuonSach"
                  type="text"
                  placeholder={c.copyCodeInputPlaceholder}
                  disabled={!canEnterCopy || isLookingUpCopy}
                  value={copyIdInput}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setCopyIdInput(nextVal);
                    if (!nextVal.trim()) {
                      setCopySuggestions([]);
                    }
                    if (feedback?.type === "error" && rowViolations.size === 0 && readerEligibility.eligible) {
                      setFeedback(null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleAddBook();
                    } else if (e.key === "Escape") {
                      cancelPendingCopyLookup(copyIdInput);
                      setCopySuggestions([]);
                    }
                  }}
                />
                <Button
                  id="butThemSach"
                  data-testid="butThemSach"
                  type="button"
                  variant="secondary"
                  className="shrink-0"
                  disabled={!canEnterCopy || isLookingUpCopy}
                  title={
                    canEnterCopy || isSubmitting || isLookingUpCopy
                      ? undefined
                      : isLocked
                        ? UI_STRINGS.common.disabledReasons.alreadySavedRefresh
                        : settingsError
                          ? settingsError
                          : context === null
                            ? UI_STRINGS.common.disabledReasons.borrowNeedsReader
                            : !readerEligibility.eligible && readerEligibility.reason
                              ? readerEligibility.reason
                              : isQuotaReachedWithSlip && activeParams
                                ? c.errors.borrowQuotaReached(
                                    activeParams.max_borrow_books
                                  )
                                : undefined
                  }
                  onClick={() => void handleAddBook()}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>{isLookingUpCopy ? c.addingBookButton : c.addBookButton}</span>
                </Button>
              </div>

              {/* Realtime Book Copy Autocomplete Dropdown (`lstGoiYCuonSach`) */}
              {copySuggestions.length > 0 && canEnterCopy ? (
                <ul
                  role="listbox"
                  data-testid="lstGoiYCuonSach"
                  className="flat-popover max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200/90 bg-white p-1"
                >
                  {copySuggestions.map((item) => {
                    const isAvailable =
                      item.status === UI_STRINGS.bookCopyStatus.available;
                    const alreadyQueued = rows.some(
                      (row) => row.copy_id === item.copy_id
                    );
                    const isDisabled = !isAvailable || alreadyQueued || isLookingUpCopy;
                    return (
                      <li key={item.copy_id}>
                        <button
                          type="button"
                          data-testid={`optCuonSach-${item.copy_id}`}
                          disabled={isDisabled}
                          className={
                            isDisabled
                              ? "flex w-full flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm opacity-70 cursor-not-allowed"
                              : "flex w-full flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-[#ECF6F2]/75 cursor-pointer"
                          }
                          onClick={() => void handleAddBook(item.copy_id)}
                        >
                          <div className="flex flex-col">
                            <span className="font-medium text-slate-900">
                              <span className="font-mono text-[#2D7A62] tabular-nums">
                                #{item.copy_id}
                              </span>{" "}
                              – {item.title}
                            </span>
                            <span className="text-xs text-slate-500 tabular-nums">
                              {item.genre_name} · {item.authors.join(", ")} ·{" "}
                              {item.publisher} ({item.publish_year})
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {alreadyQueued ? (
                              <Badge variant="secondary">
                                {c.copyAlreadyQueuedBadge}
                              </Badge>
                            ) : null}
                            <Badge variant={getCopyStatusBadgeVariant(item.status)}>
                              {item.status}
                            </Badge>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          </CardContent>
        </Card>

        {/* Borrowed Books Table (`tblSachMuon`, BM6) */}
        <Card className="overflow-hidden">
          <CardHeader className="border-b border-slate-100 pb-3">
            <CardTitle className="text-base">{c.borrowTableTitle}</CardTitle>
          </CardHeader>
          <CardContent className="table-flush p-0">
            <Table id="tblSachMuon" data-testid="tblSachMuon">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 text-center">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead className="w-28">{b.colCopyId}</TableHead>
                  <TableHead>{b.colBookTitle}</TableHead>
                  <TableHead className="w-24 text-center">{b.colGenre}</TableHead>
                  <TableHead>{b.colAuthors}</TableHead>
                  <TableHead className="w-24 text-right">
                    {UI_STRINGS.common.actions}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-slate-500">
                      {c.borrowTableEmpty}
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((row, idx) => {
                    const violation = rowViolations.get(row.copy_id) ?? null;
                    return (
                      <TableRow
                        key={row.copy_id}
                        data-testid={`rowSachMuon-${row.copy_id}`}
                        className={violation ? "bg-red-50/70" : undefined}
                      >
                        <TableCell className="text-center text-xs tabular-nums text-slate-400">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="text-sm font-medium text-slate-700 tabular-nums">
                          {row.copy_id}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-slate-900">{row.title}</div>
                          {violation ? (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <Badge variant="danger">{c.borrowViolatingRowBadge}</Badge>
                              <span className="text-xs text-red-700">{violation}</span>
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge variant="secondary">{row.genre_name}</Badge>
                        </TableCell>
                        <TableCell className="text-slate-700">
                          {row.authors.join(", ")}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            id={`butXoaSachMuon-${row.copy_id}`}
                            data-testid={`butXoaSachMuon-${row.copy_id}`}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="border-red-200/90 text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800"
                            disabled={isLocked || isSubmitting}
                            onClick={() => handleRemoveRow(row.copy_id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{c.removeBorrowRowButton}</span>
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-6 py-4">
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
                id="butInPhieuMuon"
                data-testid="butInPhieuMuon"
                type="button"
                variant="outline"
                disabled={!savedSlip}
                title={
                  !savedSlip
                    ? UI_STRINGS.common.disabledReasons.saveBeforePrint
                    : undefined
                }
                onClick={handlePrintSlip}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>{c.printBorrowButton}</span>
              </Button>
              <Button
                id="butLapPhieuMuon"
                data-testid="butLapPhieuMuon"
                type="button"
                disabled={!canSubmitBorrow}
                title={
                  canSubmitBorrow || isSubmitting
                    ? undefined
                    : isLocked
                      ? UI_STRINGS.common.disabledReasons.alreadySavedRefresh
                      : settingsError
                        ? settingsError
                        : context === null
                          ? UI_STRINGS.common.disabledReasons.borrowNeedsReader
                          : borrowDateError
                            ? borrowDateError
                            : !readerEligibility.eligible && readerEligibility.reason
                              ? readerEligibility.reason
                              : rows.length === 0
                                ? UI_STRINGS.common.disabledReasons.borrowNeedsCopies
                                : rowViolations.size > 0
                                  ? UI_STRINGS.common.disabledReasons.borrowHasRowViolations
                                  : undefined
                }
                onClick={() => void handleSubmitBorrow()}
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isSubmitting ? c.submittingBorrowButton : c.submitBorrowButton}
                </span>
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Borrow Slip History Table (`tblLichSuPhieuMuon`) */}
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">{c.borrowHistorySectionTitle}</CardTitle>
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                id="txtLocLichSuPhieuMuon"
                data-testid="txtLocLichSuPhieuMuon"
                type="text"
                placeholder={UI_STRINGS.common.quickFilterPlaceholder}
                className="h-8 bg-white pl-8 text-xs"
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
              />
            </div>
          </CardHeader>
          <CardContent className="table-flush p-0">
            <Table id="tblLichSuPhieuMuon" data-testid="tblLichSuPhieuMuon">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 text-center">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead className="w-32">{c.colBorrowSlipId}</TableHead>
                  <TableHead>{r.readerFullNameLabel}</TableHead>
                  <TableHead className="w-28">{c.borrowDateLabel}</TableHead>
                  <TableHead className="w-28">{c.dueDateLabel}</TableHead>
                  <TableHead className="w-36 text-center">
                    {c.colBorrowProgress}
                  </TableHead>
                  <TableHead className="w-56 text-right">
                    {UI_STRINGS.common.actions}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {borrowsQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-slate-500">
                      {UI_STRINGS.app.loading}
                    </TableCell>
                  </TableRow>
                ) : borrowsQuery.isError ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-red-700">
                      {borrowsQuery.error instanceof ApiError
                        ? borrowsQuery.error.message
                        : UI_STRINGS.errors.unexpectedError}
                    </TableCell>
                  </TableRow>
                ) : (borrowsQuery.data?.items ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-slate-500">
                      {c.borrowHistoryEmpty}
                    </TableCell>
                  </TableRow>
                ) : filteredBorrows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-slate-500">
                      {UI_STRINGS.common.quickFilterEmpty}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredBorrows.map((item, idx) => {
                    const allReturned =
                      item.total_books > 0 && item.returned_books >= item.total_books;
                    const hasReturns = item.returned_books > 0;
                    return (
                      <TableRow
                        key={item.borrow_slip_id}
                        className={allReturned ? "bg-slate-50/60 opacity-75" : undefined}
                      >
                        <TableCell className="text-center text-xs tabular-nums text-slate-400">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="font-mono text-sm font-medium text-slate-700 tabular-nums">
                          #{item.borrow_slip_id}
                        </TableCell>
                        <TableCell>
                          <span className="font-mono text-xs text-[#2D7A62] tabular-nums">
                            #{item.reader_id}
                          </span>{" "}
                          <span className="font-medium text-slate-900">
                            {item.full_name}
                          </span>
                        </TableCell>
                        <TableCell className="tabular-nums text-slate-700">
                          {formatDateVN(item.borrow_date)}
                        </TableCell>
                        <TableCell className="tabular-nums text-slate-700">
                          {formatDateVN(item.due_date)}
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge variant={allReturned ? "available" : "borrowed"}>
                            {c.borrowProgressRatio(
                              item.returned_books,
                              item.total_books
                            )}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Button
                              id={`butXemPhieuMuon-${item.borrow_slip_id}`}
                              data-testid={`butXemPhieuMuon-${item.borrow_slip_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5 text-xs"
                              onClick={() => setViewingBorrowId(item.borrow_slip_id)}
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{c.viewSlipShortButton}</span>
                            </Button>
                            <Button
                              id={`butSuaPhieuMuon-${item.borrow_slip_id}`}
                              data-testid={`butSuaPhieuMuon-${item.borrow_slip_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5 text-xs"
                              disabled={hasReturns}
                              title={hasReturns ? c.editBorrowLockedTooltip : undefined}
                              onClick={() => setEditingBorrowId(item.borrow_slip_id)}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{c.editBorrowButton}</span>
                            </Button>
                            <Button
                              id={`butXoaPhieuMuon-${item.borrow_slip_id}`}
                              data-testid={`butXoaPhieuMuon-${item.borrow_slip_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 border-red-200/90 px-2.5 text-xs text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800"
                              disabled={hasReturns}
                              title={hasReturns ? c.editBorrowLockedTooltip : undefined}
                              onClick={() => setDeletingBorrowSlip(item)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{c.deleteBorrowButton}</span>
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

      {/* Historical Borrow Slip Detail & BM6 Reprint Dialog */}
      <BorrowSlipDetailDialog
        slipId={viewingBorrowId}
        detail={borrowDetailQuery.data ?? null}
        isLoading={borrowDetailQuery.isLoading}
        errorMessage={
          borrowDetailQuery.isError
            ? borrowDetailQuery.error instanceof ApiError
              ? borrowDetailQuery.error.message
              : UI_STRINGS.errors.unexpectedError
            : null
        }
        onClose={() => setViewingBorrowId(null)}
        onReprint={() => {
          if (borrowDetailQuery.data) {
            window.print();
          }
        }}
      />

      {/* Edit Borrow Slip Modal (only for slips with 0 returned copies) */}
      <EditBorrowSlipDialog
        slipId={editingBorrowId}
        onClose={() => setEditingBorrowId(null)}
        onUpdated={(updated) => {
          setEditingBorrowId(null);
          setFeedback({
            type: "success",
            message: c.editBorrowSuccessMessage(
              updated.borrow_slip_id,
              formatDateVN(updated.due_date)
            ),
          });
          if (savedSlip && savedSlip.borrow_slip_id === updated.borrow_slip_id) {
            setSavedSlip(updated);
          }
          void queryClient.invalidateQueries({ queryKey: BORROWS_QUERY_KEY });
          void queryClient.invalidateQueries({
            queryKey: borrowDetailQueryKey(updated.borrow_slip_id),
          });
          void queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY });
          if (context && context.reader.id === updated.reader_id) {
            void getBorrowContextApi(updated.reader_id)
              .then((refreshed) => setContext(refreshed))
              .catch(() => {});
          }
        }}
      />

      {/* Cancel Borrow Slip Confirmation Dialog */}
      <DeleteBorrowSlipDialog
        slip={deletingBorrowSlip}
        onClose={() => setDeletingBorrowSlip(null)}
        onDeleted={(deletedId) => {
          const affectedReaderId = deletingBorrowSlip?.reader_id ?? null;
          setDeletingBorrowSlip(null);
          if (viewingBorrowId === deletedId) {
            setViewingBorrowId(null);
          }
          if (savedSlip && savedSlip.borrow_slip_id === deletedId) {
            setSavedSlip(null);
          }
          setFeedback({
            type: "success",
            message: c.deleteBorrowSuccessMessage(deletedId),
          });
          void queryClient.invalidateQueries({ queryKey: BORROWS_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY });
          if (context && affectedReaderId !== null && context.reader.id === affectedReaderId) {
            void getBorrowContextApi(affectedReaderId)
              .then((refreshed) => setContext(refreshed))
              .catch(() => {});
          }
        }}
      />

      {/* Browser Print View (BM6 — Book Borrow Slip) */}
      <BorrowSlipPrintBM6
        slip={viewingBorrowId !== null ? (borrowDetailQuery.data ?? null) : savedSlip}
      />
    </>
  );
}
