import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookPlus,
  CheckCircle2,
  Copy,
  CopyPlus,
  Eye,
  Minus,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Sparkles,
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePickerVN } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
import { SearchableCombobox } from "@/components/ui/searchable-combobox";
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
  BOOK_COPIES_QUERY_KEY,
  BOOK_EDITIONS_QUERY_KEY,
  BOOK_RECEIPTS_QUERY_KEY,
  BOOK_TITLES_QUERY_KEY,
  bookReceiptDetailQueryKey,
  createBookReceiptApi,
  getBookReceiptDetailApi,
  listBookEditionsApi,
  listBookReceiptsApi,
  listBookTitlesApi,
  type BookEditionInventoryItem,
  type BookReceiptRecord,
  type BookReceiptSummary,
} from "@/features/books/api/books-api";
import { BookReceiptPrintBM4 } from "@/features/books/components/BookPrintTemplates";
import { BookReceiptDetailDialog } from "@/features/books/components/BookReceiptDetailDialog";
import {
  DeleteBookReceiptDialog,
  EditBookReceiptDialog,
} from "@/features/books/components/BookReceiptManageDialogs";
import { PublisherAutocompleteInput } from "@/features/books/components/PublisherAutocompleteInput";
import { getSettingsApi, SETTINGS_QUERY_KEY } from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
  getTodayIsoVN,
  parseDateVN,
} from "@/lib/formatters";
import {
  compareVietnameseAlpha,
  matchesVietnameseSearch,
  normalizeCollapsedWhitespace,
  parsePositiveIntId,
  parsePositiveVndInput,
  preventNonIntegerKeyDown,
} from "@/lib/validation";

const RECEIPT_DRAFT_STORAGE_KEY = "library_mh12_receipt_draft";

interface ReceiptDraftLine {
  key: string;
  book_title_id: number;
  title: string;
  genre_name: string;
  authors: string[];
  publisher: string;
  publish_year: number;
  price: number;
  quantity: number;
  edition_id?: number;
  copy_ids?: number[];
}

interface StoredReceiptDraft {
  receiptDateText: string;
  lines: ReceiptDraftLine[];
}

function makeEditionTupleKey(
  bookTitleId: number,
  normalizedPublisher: string,
  publishYear: number,
  price: number
): string {
  const canonicalPublisher = normalizeCollapsedWhitespace(
    normalizedPublisher
  ).toLowerCase();
  return `${bookTitleId}|${canonicalPublisher}|${publishYear}|${price}`;
}

function getPublishYearViolation(
  publishYear: number,
  receiptIso: string | null,
  maxGap: number | null
): string | null {
  if (!receiptIso || maxGap === null) {
    return null;
  }
  const receiptYear = Number(receiptIso.slice(0, 4));
  if (publishYear > receiptYear) {
    return UI_STRINGS.books.errors.publishYearAfterReceipt(publishYear, receiptYear);
  }
  if (receiptYear - publishYear > maxGap) {
    return UI_STRINGS.books.errors.publishYearGapExceeded(
      publishYear,
      receiptYear,
      maxGap
    );
  }
  return null;
}

function readStoredDraft(): StoredReceiptDraft | null {
  try {
    const raw = window.sessionStorage.getItem(RECEIPT_DRAFT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredReceiptDraft>;
    if (typeof parsed.receiptDateText === "string" && Array.isArray(parsed.lines)) {
      return {
        receiptDateText: parsed.receiptDateText,
        lines: parsed.lines,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function clearStoredDraft() {
  try {
    window.sessionStorage.removeItem(RECEIPT_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted browser environments.
  }
}

/**
 * MH12 — Create Book Receipt ("Màn hình Lập phiếu nhập sách", BM4, "QĐ4", Formula 2.3,
 * Tables 5.24–5.25).
 */
export function CreateBookReceiptPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  const canSearchBooks = hasPermission(FUNCTION_IDS.SEARCH_BOOKS);
  const b = UI_STRINGS.books;

  const todayIso = getTodayIsoVN();

  // Restore any draft saved before hopping to MH11 (`butThemDauSachNhanh`).
  // Keep `useState` initializer pure so React 19 `<StrictMode>` double-invocation preserves it;
  // clear storage in `useEffect` once mounted.
  const [initialDraft] = useState<StoredReceiptDraft | null>(() => readStoredDraft());

  useEffect(() => {
    if (initialDraft !== null) {
      clearStoredDraft();
    }
  }, [initialDraft]);

  const [receiptDateText, setReceiptDateText] = useState(
    () => initialDraft?.receiptDateText ?? formatDateVN(todayIso)
  );
  const [lines, setLines] = useState<ReceiptDraftLine[]>(
    () => initialDraft?.lines ?? []
  );

  // Line-entry inputs.
  const [selectedTitleId, setSelectedTitleId] = useState("");
  const [publisherInput, setPublisherInput] = useState("");
  const [publishYearInput, setPublishYearInput] = useState("");
  const [priceInput, setPriceInput] = useState("");
  const [quantityInput, setQuantityInput] = useState("1");

  const [savedReceipt, setSavedReceipt] = useState<BookReceiptRecord | null>(null);
  const [viewingReceiptId, setViewingReceiptId] = useState<number | null>(null);
  const [editingReceiptId, setEditingReceiptId] = useState<number | null>(null);
  const [deletingReceipt, setDeletingReceipt] = useState<BookReceiptSummary | null>(
    null
  );
  const [cloningReceiptId, setCloningReceiptId] = useState<number | null>(null);
  const [pendingCloneReceiptId, setPendingCloneReceiptId] = useState<number | null>(
    null
  );
  const [historyFilter, setHistoryFilter] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const formCardRef = useRef<HTMLDivElement>(null);
  const publishYearInputRef = useRef<HTMLInputElement>(null);
  const quantityInputRef = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
  } | null>(() =>
    initialDraft && initialDraft.lines.length > 0
      ? { type: "info", message: b.draftRestoredNotice }
      : null
  );

  const settingsQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: getSettingsApi,
    retry: false,
  });

  const titlesQuery = useQuery({
    queryKey: BOOK_TITLES_QUERY_KEY,
    queryFn: () => listBookTitlesApi(),
    retry: false,
  });

  const receiptsQuery = useQuery({
    queryKey: BOOK_RECEIPTS_QUERY_KEY,
    queryFn: listBookReceiptsApi,
    retry: false,
  });

  const editionsQuery = useQuery({
    queryKey: BOOK_EDITIONS_QUERY_KEY,
    queryFn: async () => (await listBookEditionsApi()) ?? { items: [], total: 0 },
    retry: false,
  });

  const receiptDetailQuery = useQuery({
    queryKey: bookReceiptDetailQueryKey(viewingReceiptId ?? 0),
    queryFn: () => getBookReceiptDetailApi(viewingReceiptId!),
    enabled: viewingReceiptId !== null,
    retry: false,
  });

  const titles = useMemo(() => titlesQuery.data?.items ?? [], [titlesQuery.data?.items]);
  const allEditions = useMemo(
    () => editionsQuery.data?.items ?? [],
    [editionsQuery.data?.items]
  );
  const maxPublishYearGap = settingsQuery.data?.KhoangCachNamXuatBanToiDa ?? null;
  const isLocked = savedReceipt !== null;

  // Pre-select `?titleId=:id` (and optional `&editionId=:id` from MH09 Tab 2 restock).
  const initialTitleIdParam = searchParams.get("titleId");
  const initialEditionIdParam = searchParams.get("editionId");
  const appliedTitleParamRef = useRef<string | null>(null);
  const appliedEditionParamRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      !initialTitleIdParam ||
      appliedTitleParamRef.current === initialTitleIdParam ||
      isLocked ||
      titles.length === 0
    ) {
      return;
    }
    const parsedId = parsePositiveIntId(initialTitleIdParam);
    if (parsedId !== null && titles.some((t) => t.id === parsedId)) {
      appliedTitleParamRef.current = initialTitleIdParam;
      setSelectedTitleId(String(parsedId));
    }
  }, [initialTitleIdParam, isLocked, titles]);

  useEffect(() => {
    if (
      !initialEditionIdParam ||
      appliedEditionParamRef.current === initialEditionIdParam ||
      isLocked ||
      allEditions.length === 0
    ) {
      return;
    }
    const parsedEditionId = parsePositiveIntId(initialEditionIdParam);
    const matched =
      parsedEditionId !== null
        ? allEditions.find((e) => e.edition_id === parsedEditionId)
        : undefined;
    if (matched) {
      appliedEditionParamRef.current = initialEditionIdParam;
      setSelectedTitleId(String(matched.book_title_id));
      setPublisherInput(matched.publisher);
      setPublishYearInput(String(matched.publish_year));
      setPriceInput(String(matched.price));
    }
  }, [allEditions, initialEditionIdParam, isLocked]);

  const titleOptions = useMemo(
    () =>
      [...titles]
        .sort((a, b) => compareVietnameseAlpha(a.title, b.title))
        .map((t) => {
          const authorNames = t.authors.map((a) => a.name).join(", ");
          return {
            value: String(t.id),
            label: `#${t.id} – ${t.title}`,
            sublabel: `${t.genre_name} · ${authorNames}`,
            searchText: `${t.title} ${t.genre_name} ${authorNames}`,
          };
        }),
    [titles]
  );

  const loadError = settingsQuery.isError
    ? settingsQuery.error instanceof ApiError
      ? settingsQuery.error.message
      : UI_STRINGS.errors.unexpectedError
    : titlesQuery.isError
      ? titlesQuery.error instanceof ApiError
        ? titlesQuery.error.message
        : UI_STRINGS.errors.unexpectedError
      : null;

  // Live date validation and per-row Formula (2.3) validation (Table 5.25 #3).
  const parsedReceiptIso = parseDateVN(receiptDateText);
  const receiptDateError = useMemo(() => {
    if (isLocked) {
      return null;
    }
    if (!receiptDateText.trim() || !parsedReceiptIso) {
      return b.errors.receiptDateInvalid;
    }
    if (parsedReceiptIso > getTodayIsoVN()) {
      return b.errors.receiptDateFuture;
    }
    return null;
  }, [b.errors.receiptDateFuture, b.errors.receiptDateInvalid, isLocked, parsedReceiptIso, receiptDateText]);

  const rowViolations = useMemo(() => {
    const map = new Map<string, string>();
    if (isLocked || receiptDateError || !parsedReceiptIso || maxPublishYearGap === null) {
      return map;
    }
    for (const line of lines) {
      const violation = getPublishYearViolation(
        line.publish_year,
        parsedReceiptIso,
        maxPublishYearGap
      );
      if (violation) {
        map.set(line.key, violation);
      }
    }
    return map;
  }, [isLocked, lines, maxPublishYearGap, parsedReceiptIso, receiptDateError]);

  const hasViolatingRows = rowViolations.size > 0;
  const parsedPricePreview = parsePositiveVndInput(priceInput);
  const parsedQuantityPreview = parsePositiveIntId(quantityInput);
  const parsedPublishYearPreview = parsePositiveIntId(publishYearInput);

  const editionByTupleKey = useMemo(() => {
    const map = new Map<string, BookEditionInventoryItem>();
    for (const ed of allEditions) {
      const key = makeEditionTupleKey(
        ed.book_title_id,
        ed.publisher,
        ed.publish_year,
        ed.price
      );
      if (!map.has(key)) {
        map.set(key, ed);
      }
    }
    return map;
  }, [allEditions]);

  const draftTupleKeys = useMemo(
    () =>
      new Set(
        lines.map((l) =>
          makeEditionTupleKey(l.book_title_id, l.publisher, l.publish_year, l.price)
        )
      ),
    [lines]
  );

  const selectedTitleNumericId = parsePositiveIntId(selectedTitleId);

  const selectedTitleEditions = useMemo(() => {
    if (selectedTitleNumericId === null) {
      return [];
    }
    return allEditions
      .filter((ed) => ed.book_title_id === selectedTitleNumericId)
      .sort(
        (a, c) =>
          c.publish_year - a.publish_year || c.edition_id - a.edition_id
      );
  }, [allEditions, selectedTitleNumericId]);

  const allKnownPublishers = useMemo(() => {
    const list: string[] = [];
    for (const ed of allEditions) {
      list.push(ed.publisher);
    }
    for (const line of lines) {
      list.push(line.publisher);
    }
    return list;
  }, [allEditions, lines]);

  const preferredPublishersForTitle = useMemo(() => {
    if (selectedTitleNumericId === null) {
      return [];
    }
    const list = selectedTitleEditions.map((ed) => ed.publisher);
    for (const line of lines) {
      if (line.book_title_id === selectedTitleNumericId) {
        list.push(line.publisher);
      }
    }
    return list;
  }, [lines, selectedTitleEditions, selectedTitleNumericId]);

  const liveEditionMatch = useMemo<
    | { kind: "existing"; edition: BookEditionInventoryItem }
    | { kind: "new" }
    | null
  >(() => {
    if (isLocked || selectedTitleNumericId === null) {
      return null;
    }
    const normPub = normalizeCollapsedWhitespace(publisherInput);
    if (!normPub || parsedPublishYearPreview === null || parsedPricePreview === null) {
      return null;
    }
    const key = makeEditionTupleKey(
      selectedTitleNumericId,
      normPub,
      parsedPublishYearPreview,
      parsedPricePreview
    );
    const existing = editionByTupleKey.get(key);
    return existing ? { kind: "existing", edition: existing } : { kind: "new" };
  }, [
    editionByTupleKey,
    isLocked,
    parsedPricePreview,
    parsedPublishYearPreview,
    publisherInput,
    selectedTitleNumericId,
  ]);

  const validPublishYearRange = useMemo(() => {
    if (!parsedReceiptIso || receiptDateError || maxPublishYearGap === null) {
      return null;
    }
    const maxYear = Number(parsedReceiptIso.slice(0, 4));
    const minYear = Math.max(1, maxYear - maxPublishYearGap);
    return { minYear, maxYear };
  }, [maxPublishYearGap, parsedReceiptIso, receiptDateError]);

  const totalDraftCopies = useMemo(
    () => lines.reduce((sum, item) => sum + item.quantity, 0),
    [lines]
  );

  const totalDraftValue = useMemo(
    () => lines.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [lines]
  );

  const filteredReceipts = useMemo(() => {
    const items = receiptsQuery.data?.items ?? [];
    if (!historyFilter.trim()) {
      return items;
    }
    return items.filter((item) =>
      matchesVietnameseSearch(
        `#${item.receipt_id} ${formatDateVN(item.receipt_date)} ${formatCurrencyVND(item.total_value)}`,
        historyFilter
      )
    );
  }, [historyFilter, receiptsQuery.data?.items]);

  function handleReceiptDateChange(nextText: string) {
    setReceiptDateText(nextText);
    if (isLocked) {
      return;
    }
    const nextIso = parseDateVN(nextText);
    if (!nextText.trim() || !nextIso) {
      setFeedback({ type: "error", message: b.errors.receiptDateInvalid });
      return;
    }
    if (nextIso > getTodayIsoVN()) {
      setFeedback({ type: "error", message: b.errors.receiptDateFuture });
      return;
    }
    if (lines.length > 0 && maxPublishYearGap !== null) {
      const anyInvalid = lines.some(
        (line) =>
          getPublishYearViolation(line.publish_year, nextIso, maxPublishYearGap) !== null
      );
      if (anyInvalid) {
        setFeedback({ type: "error", message: b.errors.receiptHasInvalidRows });
        return;
      }
    }
    setFeedback(null);
  }

  function handleQuickAddTitle() {
    if (!isLocked) {
      try {
        const draft: StoredReceiptDraft = {
          receiptDateText,
          lines,
        };
        window.sessionStorage.setItem(
          RECEIPT_DRAFT_STORAGE_KEY,
          JSON.stringify(draft)
        );
      } catch {
        // Ignore storage errors.
      }
    }
    navigate("/books/titles/new?from=receipt");
  }

  function handleAddLine() {
    if (isLocked || isSubmitting || Boolean(loadError) || maxPublishYearGap === null) {
      return;
    }

    if (receiptDateError || !parsedReceiptIso) {
      setFeedback({
        type: "error",
        message: receiptDateError ?? b.errors.receiptDateInvalid,
      });
      return;
    }

    if (!selectedTitleId) {
      setFeedback({ type: "error", message: b.errors.bookTitleRequired });
      return;
    }
    const chosenTitle = titles.find((t) => String(t.id) === selectedTitleId);
    if (!chosenTitle) {
      setFeedback({ type: "error", message: b.errors.bookTitleRequired });
      return;
    }

    const normalizedPublisher = normalizeCollapsedWhitespace(publisherInput);
    if (!normalizedPublisher || normalizedPublisher.length > 100) {
      setFeedback({ type: "error", message: b.errors.publisherInvalid });
      return;
    }

    const publishYear = parsePositiveIntId(publishYearInput);
    if (publishYear === null) {
      setFeedback({ type: "error", message: b.errors.publishYearInvalid });
      return;
    }

    const yearViolation = getPublishYearViolation(
      publishYear,
      parsedReceiptIso,
      maxPublishYearGap
    );
    if (yearViolation) {
      setFeedback({ type: "error", message: yearViolation });
      return;
    }

    const price = parsePositiveVndInput(priceInput);
    if (price === null) {
      setFeedback({ type: "error", message: b.errors.priceInvalid });
      return;
    }

    const quantity = parsePositiveIntId(quantityInput);
    if (quantity === null) {
      setFeedback({ type: "error", message: b.errors.quantityInvalid });
      return;
    }

    const tupleKey = makeEditionTupleKey(
      chosenTitle.id,
      normalizedPublisher,
      publishYear,
      price
    );
    if (
      lines.some(
        (existing) =>
          makeEditionTupleKey(
            existing.book_title_id,
            existing.publisher,
            existing.publish_year,
            existing.price
          ) === tupleKey
      )
    ) {
      setFeedback({ type: "error", message: b.errors.duplicateEditionLine });
      return;
    }

    const newLine: ReceiptDraftLine = {
      key: tupleKey,
      book_title_id: chosenTitle.id,
      title: chosenTitle.title,
      genre_name: chosenTitle.genre_name,
      authors: chosenTitle.authors.map((a) => a.name),
      publisher: normalizedPublisher,
      publish_year: publishYear,
      price,
      quantity,
    };

    setLines((prev) => [...prev, newLine]);
    setSelectedTitleId("");
    setPublisherInput("");
    setPublishYearInput("");
    setPriceInput("");
    setQuantityInput("1");
    setFeedback(null);
  }

  function handleAdjustLineQuantity(lineKey: string, delta: number) {
    if (isLocked || isSubmitting) {
      return;
    }
    setLines((prev) =>
      prev.map((item) => {
        if (item.key !== lineKey) {
          return item;
        }
        const nextQty = Math.max(1, item.quantity + delta);
        return { ...item, quantity: nextQty };
      })
    );
  }

  function handleLineEntryKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      handleAddLine();
    }
  }

  function handleRemoveLine(lineKey: string) {
    if (isLocked || isSubmitting) {
      return;
    }
    const nextLines = lines.filter((item) => item.key !== lineKey);
    setLines(nextLines);
    if (
      !receiptDateError &&
      parsedReceiptIso &&
      maxPublishYearGap !== null &&
      nextLines.every(
        (l) =>
          getPublishYearViolation(l.publish_year, parsedReceiptIso, maxPublishYearGap) ===
          null
      )
    ) {
      setFeedback(null);
    }
  }

  function handleApplyExistingEdition(ed: BookEditionInventoryItem) {
    if (isLocked || isSubmitting) {
      return;
    }
    setPublisherInput(ed.publisher);
    setPublishYearInput(String(ed.publish_year));
    setPriceInput(String(ed.price));
    if (!quantityInput.trim()) {
      setQuantityInput("1");
    }
    if (feedback?.type === "error" && !receiptDateError && !hasViolatingRows) {
      setFeedback(null);
    }
    const yearViolation = getPublishYearViolation(
      ed.publish_year,
      parsedReceiptIso,
      maxPublishYearGap
    );
    if (yearViolation) {
      setFeedback({ type: "warning", message: yearViolation });
      setTimeout(() => {
        publishYearInputRef.current?.focus();
        publishYearInputRef.current?.select();
      }, 0);
    } else {
      setTimeout(() => {
        quantityInputRef.current?.focus();
        quantityInputRef.current?.select();
      }, 0);
    }
  }

  function handleReuseDraftLine(line: ReceiptDraftLine, rowNumber: number) {
    if (isLocked || isSubmitting) {
      return;
    }
    setSelectedTitleId(String(line.book_title_id));
    setPublisherInput(line.publisher);
    setPublishYearInput(String(line.publish_year));
    setPriceInput(String(line.price));
    setQuantityInput(String(line.quantity));
    setFeedback({
      type: "info",
      message: b.reuseLineLoadedNotice(rowNumber, line.title),
    });
    setTimeout(() => {
      publishYearInputRef.current?.focus();
      publishYearInputRef.current?.select();
    }, 0);
  }

  function handleRequestCloneReceipt(receiptId: number) {
    if (isSubmitting || cloningReceiptId !== null) {
      return;
    }
    if (!isLocked && lines.length > 0) {
      setPendingCloneReceiptId(receiptId);
      return;
    }
    void executeCloneReceipt(receiptId);
  }

  async function executeCloneReceipt(receiptId: number) {
    setPendingCloneReceiptId(null);
    setCloningReceiptId(receiptId);
    try {
      const fetched = await getBookReceiptDetailApi(receiptId);
      const nextTodayIso = getTodayIsoVN();
      const clonedLines: ReceiptDraftLine[] = fetched.items.map((item) => ({
        key: makeEditionTupleKey(
          item.book_title_id,
          item.publisher,
          item.publish_year,
          item.price
        ),
        book_title_id: item.book_title_id,
        title: item.title,
        genre_name: item.genre_name,
        authors: item.authors,
        publisher: item.publisher,
        publish_year: item.publish_year,
        price: item.price,
        quantity: item.quantity,
      }));

      clearStoredDraft();
      setSavedReceipt(null);
      setReceiptDateText(formatDateVN(nextTodayIso));
      setLines(clonedLines);
      setSelectedTitleId("");
      setPublisherInput("");
      setPublishYearInput("");
      setPriceInput("");
      setQuantityInput("1");

      const violatingCount =
        maxPublishYearGap !== null
          ? clonedLines.filter(
              (l) =>
                getPublishYearViolation(
                  l.publish_year,
                  nextTodayIso,
                  maxPublishYearGap
                ) !== null
            ).length
          : 0;

      if (violatingCount > 0) {
        setFeedback({
          type: "warning",
          message: b.cloneReceiptViolationsNotice(
            receiptId,
            clonedLines.length,
            violatingCount
          ),
        });
      } else {
        setFeedback({
          type: "info",
          message: b.cloneReceiptSuccessNotice(receiptId, clonedLines.length),
        });
      }

      formCardRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setCloningReceiptId(null);
    }
  }

  async function handleSaveReceipt() {
    if (isLocked || isSubmitting || Boolean(loadError)) {
      return;
    }
    if (receiptDateError || !parsedReceiptIso) {
      setFeedback({
        type: "error",
        message: receiptDateError ?? b.errors.receiptDateInvalid,
      });
      return;
    }
    if (lines.length === 0) {
      setFeedback({ type: "error", message: b.errors.receiptLinesRequired });
      return;
    }
    if (hasViolatingRows) {
      setFeedback({ type: "error", message: b.errors.receiptHasInvalidRows });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    try {
      const created = await createBookReceiptApi({
        receipt_date: parsedReceiptIso,
        items: lines.map((line) => ({
          book_title_id: line.book_title_id,
          publisher: line.publisher,
          publish_year: line.publish_year,
          price: line.price,
          quantity: line.quantity,
        })),
      });

      clearStoredDraft();
      setSavedReceipt(created);
      setLines(
        created.items.map((item) => ({
          key: makeEditionTupleKey(
            item.book_title_id,
            item.publisher,
            item.publish_year,
            item.price
          ),
          book_title_id: item.book_title_id,
          title: item.title,
          genre_name: item.genre_name,
          authors: item.authors,
          publisher: item.publisher,
          publish_year: item.publish_year,
          price: item.price,
          quantity: item.quantity,
          edition_id: item.edition_id,
          copy_ids: item.copy_ids,
        }))
      );
      setFeedback({
        type: "success",
        message: b.receiptSuccessMessage(
          created.receipt_id,
          formatIntegerVN(created.total_copies_created)
        ),
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: BOOK_EDITIONS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: BOOK_TITLES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: BOOK_RECEIPTS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] }),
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
    clearStoredDraft();
    setSavedReceipt(null);
    setReceiptDateText(formatDateVN(getTodayIsoVN()));
    setLines([]);
    setSelectedTitleId("");
    setPublisherInput("");
    setPublishYearInput("");
    setPriceInput("");
    setQuantityInput("1");
    setFeedback(null);
  }

  function handlePrintReceipt() {
    if (!savedReceipt) {
      return;
    }
    window.print();
  }

  function handleGoBack() {
    navigate(canSearchBooks ? "/books" : "/");
  }

  const canSaveReceipt =
    !isLocked &&
    !isSubmitting &&
    !loadError &&
    !receiptDateError &&
    lines.length > 0 &&
    !hasViolatingRows &&
    maxPublishYearGap !== null;

  const activeBanner = loadError
    ? { type: "error" as const, message: loadError }
    : feedback;

  return (
    <>
      <div className="space-y-6 print:hidden">
        <PageHeader
          icon={<PackagePlus className="h-5 w-5" aria-hidden="true" />}
          title={b.createReceiptPageTitle}
          subtitle={b.createReceiptPageSubtitle}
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

        {maxPublishYearGap !== null ? (
          <Alert variant="info">{b.receiptPolicyHint(maxPublishYearGap)}</Alert>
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

        {/* Receipt Header & Line Entry Card */}
        <Card ref={formCardRef}>
          <CardHeader className="flex flex-col gap-1 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">{b.lineEntrySectionTitle}</CardTitle>
            <RequiredFieldsLegend />
          </CardHeader>
          <CardContent className="space-y-5">
            {/* Header Row: MaPhieuNhap & NgayNhap */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{b.receiptIdLabel}</Label>
                <div
                  id="lblMaPhieuNhap"
                  data-testid="lblMaPhieuNhap"
                  className={
                    savedReceipt !== null
                      ? "flex h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 text-sm font-semibold text-slate-900 tabular-nums"
                      : "flex h-10 items-center rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 text-xs italic text-slate-500"
                  }
                >
                  {savedReceipt !== null
                    ? savedReceipt.receipt_id
                    : UI_STRINGS.common.autoAssignedPlaceholder}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dtpNgayNhap" required>{b.receiptDateLabel}</Label>
                <DatePickerVN
                  id="dtpNgayNhap"
                  data-testid="dtpNgayNhap"
                  disabled={isLocked || isSubmitting}
                  maxIso={todayIso}
                  value={receiptDateText}
                  onChange={handleReceiptDateChange}
                />
              </div>
            </div>

            {/* Book Title Selector + Quick Add Button */}
            <div className="space-y-1.5">
              <Label htmlFor="cboDauSach" required>{b.selectBookTitleLabel}</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <SearchableCombobox
                  id="cboDauSach"
                  data-testid="cboDauSach"
                  className="flex-1"
                  options={titleOptions}
                  value={selectedTitleId}
                  placeholder={b.selectBookTitlePlaceholder}
                  disabled={isLocked || isSubmitting}
                  onChange={(nextVal) => {
                    setSelectedTitleId(nextVal);
                    if (feedback?.type === "error" && !receiptDateError && !hasViolatingRows) {
                      setFeedback(null);
                    }
                  }}
                />
                <Button
                  id="butThemDauSachNhanh"
                  data-testid="butThemDauSachNhanh"
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  disabled={isLocked || isSubmitting}
                  onClick={handleQuickAddTitle}
                >
                  <BookPlus className="h-4 w-4" aria-hidden="true" />
                  <span>{b.quickAddTitleButton}</span>
                </Button>
              </div>

              {/* Existing Editions Suggestion Strip for Selected Book Title */}
              {!isLocked && selectedTitleNumericId !== null ? (
                selectedTitleEditions.length > 0 ? (
                  <div
                    id="secGoiYAnBan"
                    data-testid="secGoiYAnBan"
                    className="rounded-xl border border-[#BFE0D4]/80 bg-[#ECF6F2]/45 px-3.5 py-2.5"
                  >
                    <p className="mb-2 text-xs font-medium text-[#1B4D3E]">
                      {b.existingEditionsLabel}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {selectedTitleEditions.map((ed) => {
                        const tupleKey = makeEditionTupleKey(
                          ed.book_title_id,
                          ed.publisher,
                          ed.publish_year,
                          ed.price
                        );
                        const isSelectedInForm =
                          liveEditionMatch?.kind === "existing" &&
                          liveEditionMatch.edition.edition_id === ed.edition_id;
                        const isAlreadyOnSlip = draftTupleKeys.has(tupleKey);
                        const isOutOfRange =
                          getPublishYearViolation(
                            ed.publish_year,
                            parsedReceiptIso,
                            maxPublishYearGap
                          ) !== null;
                        return (
                          <button
                            key={ed.edition_id}
                            id={`chipAnBan-${ed.edition_id}`}
                            data-testid={`chipAnBan-${ed.edition_id}`}
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleApplyExistingEdition(ed)}
                            className={
                              isSelectedInForm
                                ? "inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-[#2D7A62] bg-[#ECF6F2] px-2.5 py-1.5 text-left text-xs font-medium text-[#1B4D3E] shadow-xs transition-colors cursor-pointer"
                                : "inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1.5 text-left text-xs text-slate-700 transition-colors hover:border-[#2D7A62]/60 hover:bg-[#ECF6F2]/60 cursor-pointer"
                            }
                          >
                            <span className="font-mono font-semibold text-[#2D7A62] tabular-nums">
                              #{ed.edition_id}
                            </span>
                            <span className="font-medium text-slate-900">
                              {ed.publisher}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="tabular-nums">{ed.publish_year}</span>
                            <span className="text-slate-300">·</span>
                            <span className="tabular-nums font-medium">
                              {formatCurrencyVND(ed.price)}
                            </span>
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              ({b.existingEditionStockTag(ed.available_copies, ed.total_copies)})
                            </span>
                            {isAlreadyOnSlip ? (
                              <Badge variant="borrowed" className="text-[10px]">
                                {b.existingEditionOnSlipBadge}
                              </Badge>
                            ) : null}
                            {isOutOfRange ? (
                              <Badge variant="danger" className="text-[10px]">
                                {b.existingEditionOutOfRangeBadge}
                              </Badge>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : !editionsQuery.isLoading ? (
                  <p
                    id="lblDauSachChuaCoAnBan"
                    data-testid="lblDauSachChuaCoAnBan"
                    className="text-xs italic text-slate-500"
                  >
                    {b.existingEditionsEmptyHint}
                  </p>
                ) : null
              ) : null}
            </div>

            {/* Edition Fields Row — weighted 12-col grid prevents publisher placeholder clipping */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
              <div className="space-y-1.5 lg:col-span-5">
                <Label htmlFor="txtNhaXuatBan" required>{b.publisherLabel}</Label>
                <PublisherAutocompleteInput
                  id="txtNhaXuatBan"
                  data-testid="txtNhaXuatBan"
                  maxLength={100}
                  placeholder={b.publisherPlaceholder}
                  disabled={isLocked || isSubmitting}
                  value={publisherInput}
                  preferredPublishers={preferredPublishersForTitle}
                  allPublishers={allKnownPublishers}
                  onKeyDown={handleLineEntryKeyDown}
                  onChange={(nextVal) => {
                    setPublisherInput(nextVal);
                    if (feedback?.type === "error" && !receiptDateError && !hasViolatingRows) {
                      setFeedback(null);
                    }
                  }}
                />
              </div>

              <div className="space-y-1.5 lg:col-span-2">
                <Label htmlFor="numNamXuatBan" required>{b.publishYearLabel}</Label>
                <Input
                  ref={publishYearInputRef}
                  id="numNamXuatBan"
                  data-testid="numNamXuatBan"
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder={b.publishYearPlaceholder}
                  className="tabular-nums"
                  disabled={isLocked || isSubmitting}
                  value={publishYearInput}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddLine();
                      return;
                    }
                    preventNonIntegerKeyDown(e);
                  }}
                  onChange={(e) => {
                    setPublishYearInput(e.target.value);
                    if (feedback?.type === "error" && !receiptDateError && !hasViolatingRows) {
                      setFeedback(null);
                    }
                  }}
                />
                {validPublishYearRange ? (
                  <p className="text-xs text-slate-500 tabular-nums">
                    {b.publishYearRangeHint(
                      validPublishYearRange.minYear,
                      validPublishYearRange.maxYear
                    )}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5 lg:col-span-3">
                <Label htmlFor="numTriGia" required>{b.priceLabel}</Label>
                <Input
                  id="numTriGia"
                  data-testid="numTriGia"
                  type="text"
                  inputMode="numeric"
                  maxLength={15}
                  placeholder={b.pricePlaceholder}
                  className="tabular-nums"
                  disabled={isLocked || isSubmitting}
                  value={priceInput}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddLine();
                      return;
                    }
                    preventNonIntegerKeyDown(e, { allowDotSeparator: true });
                  }}
                  onChange={(e) => {
                    setPriceInput(e.target.value);
                    if (feedback?.type === "error" && !receiptDateError && !hasViolatingRows) {
                      setFeedback(null);
                    }
                  }}
                />
                {parsedPricePreview !== null ? (
                  <p className="text-xs text-slate-600 tabular-nums">
                    {parsedQuantityPreview !== null
                      ? b.lineSubtotalPreview(
                          formatCurrencyVND(parsedPricePreview),
                          formatCurrencyVND(
                            parsedPricePreview * parsedQuantityPreview
                          )
                        )
                      : formatCurrencyVND(parsedPricePreview)}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5 lg:col-span-2">
                <Label htmlFor="numSoLuongNhap" required>{b.quantityLabel}</Label>
                <Input
                  ref={quantityInputRef}
                  id="numSoLuongNhap"
                  data-testid="numSoLuongNhap"
                  type="text"
                  inputMode="numeric"
                  maxLength={7}
                  className="tabular-nums"
                  disabled={isLocked || isSubmitting}
                  value={quantityInput}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddLine();
                      return;
                    }
                    preventNonIntegerKeyDown(e);
                  }}
                  onChange={(e) => {
                    setQuantityInput(e.target.value);
                    if (feedback?.type === "error" && !receiptDateError && !hasViolatingRows) {
                      setFeedback(null);
                    }
                  }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="min-w-0">
                {liveEditionMatch ? (
                  liveEditionMatch.kind === "existing" ? (
                    <div
                      id="lblTrangThaiAnBanNhap"
                      data-testid="lblTrangThaiAnBanNhap"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#BFE0D4] bg-[#ECF6F2]/75 px-3 py-1.5 text-xs font-medium text-[#1B4D3E]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#2D7A62]" aria-hidden="true" />
                      <span>
                        {b.editionMatchExistingBadge(
                          liveEditionMatch.edition.edition_id,
                          liveEditionMatch.edition.available_copies,
                          liveEditionMatch.edition.total_copies
                        )}
                      </span>
                    </div>
                  ) : (
                    <div
                      id="lblTrangThaiAnBanNhap"
                      data-testid="lblTrangThaiAnBanNhap"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200/90 bg-sky-50/75 px-3 py-1.5 text-xs font-medium text-sky-900"
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-600" aria-hidden="true" />
                      <span>{b.editionMatchNewBadge}</span>
                    </div>
                  )
                ) : null}
              </div>
              <Button
                id="butThemDongNhap"
                data-testid="butThemDongNhap"
                type="button"
                variant="outline"
                className="border-[#2D7A62]/55 bg-[#ECF6F2]/60 text-[#1B4D3E] hover:border-[#2D7A62] hover:bg-[#ECF6F2]"
                disabled={
                  isLocked ||
                  isSubmitting ||
                  Boolean(loadError) ||
                  settingsQuery.isLoading ||
                  titlesQuery.isLoading
                }
                onClick={handleAddLine}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{b.addLineButton}</span>
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Receipt Detail Table (`tblChiTietNhap`) */}
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-col gap-2 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">{b.receiptLinesSectionTitle}</CardTitle>
            {lines.length > 0 ? (
              <span
                id="lblTomTatPhieuNhap"
                data-testid="lblTomTatPhieuNhap"
                className="inline-flex w-fit items-center rounded-full border border-[#BFE0D4] bg-[#ECF6F2]/75 px-3 py-1 text-xs font-semibold text-[#1B4D3E] tabular-nums"
              >
                {b.receiptSummaryPill(
                  formatIntegerVN(lines.length),
                  formatIntegerVN(totalDraftCopies),
                  formatCurrencyVND(totalDraftValue)
                )}
              </span>
            ) : null}
          </CardHeader>
          <CardContent className="table-flush space-y-0 p-0">
            <Table id="tblChiTietNhap" data-testid="tblChiTietNhap">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 px-3 text-center">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead className="px-3">{b.colBookTitleMeta}</TableHead>
                  <TableHead className="w-32 px-3">{b.colPublisher}</TableHead>
                  <TableHead className="w-20 px-2.5 text-center">{b.colPublishYear}</TableHead>
                  <TableHead className="w-28 px-3 text-right">{b.colPrice}</TableHead>
                  <TableHead className="w-32 px-2.5 text-right">{b.colQuantity}</TableHead>
                  <TableHead className="w-32 px-3 text-right">{b.colLineTotal}</TableHead>
                  <TableHead className="w-40 px-3">{b.colEditionAndCopies}</TableHead>
                  <TableHead className="w-44 px-3 text-right">
                    {UI_STRINGS.common.actions}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-8 text-center text-slate-500">
                      {b.receiptLinesEmpty}
                    </TableCell>
                  </TableRow>
                ) : (
                  lines.map((line, idx) => {
                    const rowError = rowViolations.get(line.key) ?? null;
                    const lineTotal = line.price * line.quantity;
                    return (
                      <TableRow
                        key={line.key}
                        data-testid={`rowChiTietNhap-${idx + 1}`}
                        className={rowError ? "bg-red-50/70" : undefined}
                      >
                        <TableCell className="text-center tabular-nums text-slate-500">
                          {idx + 1}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-slate-900">
                            {line.title}
                          </div>
                          <div className="text-xs text-slate-500">
                            {line.genre_name} · {line.authors.join(", ")}
                          </div>
                          {rowError ? (
                            <div className="mt-1 flex items-center gap-1.5">
                              <Badge variant="danger">{b.violatingRowBadge}</Badge>
                              <span className="text-xs text-red-700">{rowError}</span>
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell>{line.publisher}</TableCell>
                        <TableCell className="text-center tabular-nums whitespace-nowrap">
                          {line.publish_year}
                        </TableCell>
                        <TableCell className="text-right tabular-nums whitespace-nowrap">
                          {formatCurrencyVND(line.price)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-medium whitespace-nowrap">
                          {isLocked ? (
                            formatIntegerVN(line.quantity)
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                id={`butGiamSL-${idx + 1}`}
                                data-testid={`butGiamSL-${idx + 1}`}
                                type="button"
                                aria-label={b.decreaseQtyAria}
                                disabled={isSubmitting || line.quantity <= 1}
                                onClick={() => handleAdjustLineQuantity(line.key, -1)}
                                className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                              >
                                <Minus className="h-3 w-3" aria-hidden="true" />
                              </button>
                              <span className="min-w-[24px] text-center">
                                {formatIntegerVN(line.quantity)}
                              </span>
                              <button
                                id={`butTangSL-${idx + 1}`}
                                data-testid={`butTangSL-${idx + 1}`}
                                type="button"
                                aria-label={b.increaseQtyAria}
                                disabled={isSubmitting}
                                onClick={() => handleAdjustLineQuantity(line.key, 1)}
                                className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {formatCurrencyVND(lineTotal)}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums text-slate-700">
                          {line.edition_id !== undefined && line.copy_ids ? (
                            <div>
                              <div className="font-semibold text-[#2D7A62]">
                                {b.editionIdPrefix}: #{line.edition_id}
                              </div>
                              <div className="text-slate-600">
                                {b.copyIdsPrefix}: {line.copy_ids.join(", ")}
                              </div>
                            </div>
                          ) : (() => {
                              const matchedEdition = editionByTupleKey.get(
                                makeEditionTupleKey(
                                  line.book_title_id,
                                  line.publisher,
                                  line.publish_year,
                                  line.price
                                )
                              );
                              return matchedEdition ? (
                                <Badge variant="available" className="font-sans text-[11px]">
                                  {b.editionLineExistingTag(matchedEdition.edition_id)}
                                </Badge>
                              ) : (
                                <Badge variant="borrowed" className="font-sans text-[11px]">
                                  {b.editionLineNewTag}
                                </Badge>
                              );
                            })()}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Button
                              id={`butDungLaiDongNhap-${idx + 1}`}
                              data-testid={`butDungLaiDongNhap-${idx + 1}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isLocked || isSubmitting}
                              title={
                                isLocked
                                  ? b.reuseLineDisabledTooltip
                                  : b.reuseLineTooltip
                              }
                              className="h-8 border-[#BFE0D4] px-2 text-xs text-[#1B4D3E] hover:border-[#2D7A62]/60 hover:bg-[#ECF6F2]"
                              onClick={() => handleReuseDraftLine(line, idx + 1)}
                            >
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{b.reuseLineButton}</span>
                            </Button>
                            <Button
                              id={`butXoaDongNhap-${idx + 1}`}
                              data-testid={`butXoaDongNhap-${idx + 1}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isLocked || isSubmitting}
                              title={
                                isLocked
                                  ? b.reuseLineDisabledTooltip
                                  : undefined
                              }
                              className="h-8 border-red-200/90 px-2 text-xs text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800"
                              onClick={() => handleRemoveLine(line.key)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{b.removeRowButton}</span>
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
              {lines.length > 0 ? (
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={5} className="text-right font-semibold text-slate-700">
                      {b.receiptGrandTotalLabel}:
                    </TableCell>
                    <TableCell
                      id="lblTongSoCuonNhap"
                      data-testid="lblTongSoCuonNhap"
                      className="text-right font-bold tabular-nums text-[#1B4D3E] whitespace-nowrap"
                    >
                      {formatIntegerVN(totalDraftCopies)}
                    </TableCell>
                    <TableCell
                      id="lblTongTienPhieuNhap"
                      data-testid="lblTongTienPhieuNhap"
                      className="text-right font-bold tabular-nums text-[#1B4D3E] whitespace-nowrap"
                    >
                      {formatCurrencyVND(totalDraftValue)}
                    </TableCell>
                    <TableCell colSpan={2} />
                  </TableRow>
                </TableFooter>
              ) : null}
            </Table>

            {/* Bottom Slip Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-6 py-4">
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
                id="butInPhieuNhap"
                data-testid="butInPhieuNhap"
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
                <span>{b.printReceiptButton}</span>
              </Button>
              <Button
                id="butLuuPhieuNhap"
                data-testid="butLuuPhieuNhap"
                type="button"
                disabled={!canSaveReceipt}
                title={
                  canSaveReceipt || isSubmitting
                    ? undefined
                    : isLocked
                      ? UI_STRINGS.common.disabledReasons.alreadySavedRefresh
                      : loadError
                        ? loadError
                        : maxPublishYearGap === null
                          ? UI_STRINGS.common.disabledReasons.loadingMetadata
                          : receiptDateError
                            ? receiptDateError
                            : lines.length === 0
                              ? UI_STRINGS.common.disabledReasons.receiptNeedsLines
                              : hasViolatingRows
                                ? UI_STRINGS.common.disabledReasons.receiptHasViolations
                                : undefined
                }
                onClick={() => void handleSaveReceipt()}
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isSubmitting ? b.savingReceiptButton : b.saveReceiptButton}
                </span>
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Book Receipt History Table (`tblLichSuPhieuNhap`) */}
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">{b.receiptHistorySectionTitle}</CardTitle>
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                id="txtLocLichSuPhieuNhap"
                data-testid="txtLocLichSuPhieuNhap"
                type="text"
                placeholder={UI_STRINGS.common.quickFilterPlaceholder}
                className="h-8 bg-white pl-8 text-xs"
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
              />
            </div>
          </CardHeader>
          <CardContent className="table-flush p-0">
            <Table id="tblLichSuPhieuNhap" data-testid="tblLichSuPhieuNhap">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16 text-center">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead className="w-36">{b.colReceiptId}</TableHead>
                  <TableHead className="w-36">{b.colReceiptDate}</TableHead>
                  <TableHead className="w-28 text-right">{b.colEditionCount}</TableHead>
                  <TableHead className="w-32 text-right">{b.colTotalCopies}</TableHead>
                  <TableHead className="text-right">{b.colTotalValue}</TableHead>
                  <TableHead className="w-80 text-right">
                    {UI_STRINGS.common.actions}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {receiptsQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-slate-500">
                      {UI_STRINGS.app.loading}
                    </TableCell>
                  </TableRow>
                ) : receiptsQuery.isError ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-red-700">
                      {receiptsQuery.error instanceof ApiError
                        ? receiptsQuery.error.message
                        : UI_STRINGS.errors.unexpectedError}
                    </TableCell>
                  </TableRow>
                ) : (receiptsQuery.data?.items ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-slate-500">
                      {b.receiptHistoryEmpty}
                    </TableCell>
                  </TableRow>
                ) : filteredReceipts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-slate-500">
                      {UI_STRINGS.common.quickFilterEmpty}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredReceipts.map((item, idx) => {
                    const lockedCopies = item.locked_copies ?? 0;
                    const canDelete = item.can_delete ?? lockedCopies === 0;
                    return (
                      <TableRow key={item.receipt_id}>
                        <TableCell className="text-center text-xs tabular-nums text-slate-400">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="font-mono text-sm font-medium text-slate-700 tabular-nums">
                          #{item.receipt_id}
                        </TableCell>
                        <TableCell className="tabular-nums text-slate-800">
                          {formatDateVN(item.receipt_date)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-slate-700">
                          {formatIntegerVN(item.edition_count)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <div className="font-medium text-[#2D7A62]">
                            {formatIntegerVN(item.total_copies)}
                          </div>
                          {lockedCopies > 0 ? (
                            <div className="text-[11px] text-amber-700">
                              {b.receiptLockedCopiesSubline(lockedCopies)}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {formatCurrencyVND(item.total_value)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Button
                              id={`butXemPhieuNhap-${item.receipt_id}`}
                              data-testid={`butXemPhieuNhap-${item.receipt_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5 text-xs"
                              onClick={() => setViewingReceiptId(item.receipt_id)}
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{b.viewReceiptShortButton}</span>
                            </Button>
                            <Button
                              id={`butSuaPhieuNhap-${item.receipt_id}`}
                              data-testid={`butSuaPhieuNhap-${item.receipt_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5 text-xs"
                              onClick={() => setEditingReceiptId(item.receipt_id)}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{b.editReceiptButton}</span>
                            </Button>
                            <Button
                              id={`butNhapTuongTu-${item.receipt_id}`}
                              data-testid={`butNhapTuongTu-${item.receipt_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isSubmitting || cloningReceiptId !== null}
                              title={b.cloneReceiptTooltip}
                              className="h-8 border-[#BFE0D4] px-2.5 text-xs text-[#1B4D3E] hover:border-[#2D7A62]/60 hover:bg-[#ECF6F2]"
                              onClick={() =>
                                handleRequestCloneReceipt(item.receipt_id)
                              }
                            >
                              <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {cloningReceiptId === item.receipt_id
                                  ? b.cloneReceiptLoadingButton
                                  : b.cloneReceiptButton}
                              </span>
                            </Button>
                            <Button
                              id={`butXoaPhieuNhap-${item.receipt_id}`}
                              data-testid={`butXoaPhieuNhap-${item.receipt_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 border-red-200/90 px-2.5 text-xs text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800"
                              disabled={!canDelete}
                              title={
                                !canDelete
                                  ? b.deleteReceiptLockedTooltip(lockedCopies)
                                  : undefined
                              }
                              onClick={() => setDeletingReceipt(item)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{b.deleteReceiptButton}</span>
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

      {/* Historical Receipt Detail & BM4 Reprint Dialog */}
      <BookReceiptDetailDialog
        receiptId={viewingReceiptId}
        detail={receiptDetailQuery.data ?? null}
        isLoading={receiptDetailQuery.isLoading}
        errorMessage={
          receiptDetailQuery.isError
            ? receiptDetailQuery.error instanceof ApiError
              ? receiptDetailQuery.error.message
              : UI_STRINGS.errors.unexpectedError
            : null
        }
        onClose={() => setViewingReceiptId(null)}
        onReprint={() => {
          if (receiptDetailQuery.data) {
            window.print();
          }
        }}
      />

      {/* Edit Book Receipt Modal (increase or reduce unused copies) */}
      <EditBookReceiptDialog
        receiptId={editingReceiptId}
        allPublishers={allKnownPublishers}
        editions={allEditions}
        onClose={() => setEditingReceiptId(null)}
        onUpdated={(updated) => {
          setEditingReceiptId(null);
          if (savedReceipt && savedReceipt.receipt_id === updated.receipt_id) {
            setSavedReceipt(updated);
          }
          setFeedback({
            type: "success",
            message: b.editReceiptSuccessMessage(
              updated.receipt_id,
              formatIntegerVN(updated.total_copies_created)
            ),
          });
          void queryClient.invalidateQueries({ queryKey: BOOK_RECEIPTS_QUERY_KEY });
          void queryClient.invalidateQueries({
            queryKey: bookReceiptDetailQueryKey(updated.receipt_id),
          });
          void queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: BOOK_EDITIONS_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: BOOK_TITLES_QUERY_KEY });
        }}
      />

      {/* Cancel Book Receipt Confirmation Dialog */}
      <DeleteBookReceiptDialog
        receipt={deletingReceipt}
        onClose={() => setDeletingReceipt(null)}
        onDeleted={(deletedId) => {
          setDeletingReceipt(null);
          if (viewingReceiptId === deletedId) {
            setViewingReceiptId(null);
          }
          if (savedReceipt && savedReceipt.receipt_id === deletedId) {
            setSavedReceipt(null);
          }
          setFeedback({
            type: "success",
            message: b.deleteReceiptSuccessMessage(deletedId),
          });
          void queryClient.invalidateQueries({ queryKey: BOOK_RECEIPTS_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: BOOK_EDITIONS_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: BOOK_TITLES_QUERY_KEY });
        }}
      />

      {/* Confirm Overwriting Unsaved Draft When Cloning an Historical Receipt */}
      <AlertDialog
        open={pendingCloneReceiptId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingCloneReceiptId(null);
          }
        }}
      >
        <AlertDialogContent
          id="dlgXacNhanNhapTuongTu"
          data-testid="dlgXacNhanNhapTuongTu"
          className="print:hidden"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingCloneReceiptId !== null
                ? b.cloneReceiptConfirmTitle(pendingCloneReceiptId)
                : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingCloneReceiptId !== null
                ? b.cloneReceiptConfirmDescription(
                    lines.length,
                    pendingCloneReceiptId
                  )
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              id="butBoQuaNhapTuongTu"
              data-testid="butBoQuaNhapTuongTu"
              type="button"
              variant="outline"
              onClick={() => setPendingCloneReceiptId(null)}
            >
              {UI_STRINGS.common.cancel}
            </Button>
            <Button
              id="butXacNhanNhapTuongTu"
              data-testid="butXacNhanNhapTuongTu"
              type="button"
              onClick={() => {
                if (pendingCloneReceiptId !== null) {
                  void executeCloneReceipt(pendingCloneReceiptId);
                }
              }}
            >
              <CopyPlus className="h-4 w-4" aria-hidden="true" />
              <span>{b.cloneReceiptConfirmButton}</span>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Browser Print View (BM4 — prints open history detail if viewing, else newly saved receipt) */}
      <BookReceiptPrintBM4
        receipt={
          viewingReceiptId !== null ? (receiptDetailQuery.data ?? null) : savedReceipt
        }
      />
    </>
  );
}
