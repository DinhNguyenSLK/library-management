import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Ban,
  BookOpen,
  BookPlus,
  Eye,
  FileSpreadsheet,
  Layers,
  List,
  PackagePlus,
  Pencil,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableCombobox } from "@/components/ui/searchable-combobox";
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
  BOOK_COPIES_QUERY_KEY,
  BOOK_EDITIONS_QUERY_KEY,
  bookCopyDetailQueryKey,
  exportBookCopiesXlsxApi,
  getBookCopyDetailApi,
  listBookEditionsApi,
  searchBookCopiesApi,
  type BookCopySearchParams,
  type BookCopyStatus,
  type BookEditionInventoryItem,
  type BookEditionSearchParams,
  type BookStockStatusFilter,
} from "@/features/books/api/books-api";
import { BookCopyDetailDialog } from "@/features/books/components/BookCopyDetailDialog";
import {
  DeleteBookEditionDialog,
  EditBookEditionDialog,
} from "@/features/books/components/BookEditionManageDialog";
import { BookListPrintBM5 } from "@/features/books/components/BookPrintTemplates";
import { catalogQueryKey, listCatalogApi } from "@/features/settings/api/settings-api";
import { ApiError, triggerBrowserDownload } from "@/lib/api-client";
import { useRouteFlash } from "@/lib/flash";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
  getTodayIsoVN,
} from "@/lib/formatters";
import { cn } from "@/lib/utils";
import {
  BOOK_COPY_ID_PREFIXES,
  compareVietnameseAlpha,
  normalizeTrimmedText,
  parsePrefixedPositiveIntId,
} from "@/lib/validation";

function getStatusBadgeVariant(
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

const FILTER_DEBOUNCE_MS = 250;

const VALID_COPY_STATUSES: ReadonlySet<string> = new Set([
  UI_STRINGS.bookCopyStatus.available,
  UI_STRINGS.bookCopyStatus.borrowed,
  UI_STRINGS.bookCopyStatus.retired,
]);

function parseStatusParam(raw: string | null): "" | BookCopyStatus {
  if (!raw) {
    return "";
  }
  const normalized = normalizeTrimmedText(raw);
  return VALID_COPY_STATUSES.has(normalized) ? (normalized as BookCopyStatus) : "";
}

/**
 * MH09 — Search Books ("Màn hình Tra cứu sách", BM5, YC5, Tables 5.18–5.19).
 */
export function BooksPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasPermission, hasAnyPermission } = useAuth();
  const [flash, setFlash] = useRouteFlash();

  const canReceiveBooks = hasPermission(FUNCTION_IDS.RECEIVE_BOOKS);
  const canHandleLostDamaged = hasPermission(FUNCTION_IDS.HANDLE_LOST_DAMAGED);
  const canBorrowBooks = hasPermission(FUNCTION_IDS.BORROW_BOOKS);
  const canReturnBooks = hasPermission(FUNCTION_IDS.RETURN_BOOKS);
  const canViewBorrowerInfo = hasAnyPermission([
    FUNCTION_IDS.MANAGE_READERS,
    FUNCTION_IDS.BORROW_BOOKS,
    FUNCTION_IDS.RETURN_BOOKS,
  ]);

  const initialStatusFromUrl = parseStatusParam(searchParams.get("status"));

  const [viewMode, setViewMode] = useState<"copies" | "editions">("copies");

  // Draft filter inputs (Tab 1: Copies BM5).
  const [copyIdInput, setCopyIdInput] = useState("");
  const [titleInput, setTitleInput] = useState("");
  const [genreInput, setGenreInput] = useState("");
  const [authorInput, setAuthorInput] = useState("");
  const [statusInput, setStatusInput] = useState<"" | BookCopyStatus>(
    () => initialStatusFromUrl
  );
  const [selectedEditionFilter, setSelectedEditionFilter] = useState<{
    editionId: number;
    title: string;
  } | null>(null);

  // Draft filter inputs (Tab 2: Editions Stock Inventory).
  const [editionIdInput, setEditionIdInput] = useState("");
  const [editionTitleInput, setEditionTitleInput] = useState("");
  const [editionGenreInput, setEditionGenreInput] = useState("");
  const [editionAuthorInput, setEditionAuthorInput] = useState("");
  const [stockStatusInput, setStockStatusInput] = useState<"" | BookStockStatusFilter>(
    ""
  );
  const [activeEditionFilters, setActiveEditionFilters] =
    useState<BookEditionSearchParams>({});
  const [editionValidationError, setEditionValidationError] = useState<string | null>(
    null
  );
  const [editingEdition, setEditingEdition] =
    useState<BookEditionInventoryItem | null>(null);
  const [deletingEdition, setDeletingEdition] =
    useState<BookEditionInventoryItem | null>(null);

  // Active filters sent to `GET /api/v1/books/copies`.
  const [activeFilters, setActiveFilters] = useState<BookCopySearchParams>(() =>
    initialStatusFromUrl ? { status: initialStatusFromUrl } : {}
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [viewingCopyId, setViewingCopyId] = useState<number | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const genresQuery = useQuery({
    queryKey: catalogQueryKey("genres"),
    queryFn: () => listCatalogApi("genres"),
    retry: false,
  });

  const authorsQuery = useQuery({
    queryKey: catalogQueryKey("authors"),
    queryFn: () => listCatalogApi("authors"),
    retry: false,
  });

  const copiesQuery = useQuery({
    queryKey: [...BOOK_COPIES_QUERY_KEY, activeFilters],
    queryFn: () => searchBookCopiesApi(activeFilters),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const editionsQuery = useQuery({
    queryKey: [...BOOK_EDITIONS_QUERY_KEY, activeEditionFilters],
    queryFn: () => listBookEditionsApi(activeEditionFilters),
    enabled: viewMode === "editions",
    placeholderData: keepPreviousData,
    retry: false,
  });

  const copyDetailQuery = useQuery({
    queryKey: bookCopyDetailQueryKey(viewingCopyId ?? 0),
    queryFn: () => getBookCopyDetailApi(viewingCopyId!),
    enabled: viewingCopyId !== null,
    staleTime: 0,
    retry: false,
  });

  // Realtime debounced filtering: updates BM5 results automatically while preserving `butTimKiem`.
  useEffect(() => {
    const trimmedId = normalizeTrimmedText(copyIdInput);
    let parsedId: number | undefined;
    if (trimmedId) {
      const validId = parsePrefixedPositiveIntId(trimmedId, BOOK_COPY_ID_PREFIXES);
      if (validId === null) {
        return;
      }
      parsedId = validId;
    }

    const trimmedTitle = normalizeTrimmedText(titleInput);
    if (trimmedTitle.length > 200) {
      return;
    }

    const nextFilters: BookCopySearchParams = {};
    if (parsedId !== undefined) {
      nextFilters.copy_id = parsedId;
    }
    if (selectedEditionFilter !== null) {
      nextFilters.edition_id = selectedEditionFilter.editionId;
    }
    if (trimmedTitle) {
      nextFilters.title = trimmedTitle;
    }
    if (genreInput) {
      nextFilters.genre_id = Number(genreInput);
    }
    if (authorInput) {
      nextFilters.author_id = Number(authorInput);
    }
    if (statusInput) {
      nextFilters.status = statusInput;
    }

    if (JSON.stringify(nextFilters) === JSON.stringify(activeFilters)) {
      return;
    }

    const timerId = window.setTimeout(() => {
      setValidationError(null);
      setFlash(null);
      setActiveFilters(nextFilters);
    }, FILTER_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [
    activeFilters,
    authorInput,
    copyIdInput,
    genreInput,
    selectedEditionFilter,
    setFlash,
    statusInput,
    titleInput,
  ]);

  // Realtime debounced filtering for Tab 2 (Editions Stock Inventory).
  useEffect(() => {
    if (viewMode !== "editions") {
      return;
    }
    const trimmedId = normalizeTrimmedText(editionIdInput);
    let parsedId: number | undefined;
    if (trimmedId) {
      const validId = parsePrefixedPositiveIntId(trimmedId, BOOK_COPY_ID_PREFIXES);
      if (validId === null) {
        return;
      }
      parsedId = validId;
    }
    const trimmedTitle = normalizeTrimmedText(editionTitleInput);
    if (trimmedTitle.length > 200) {
      return;
    }

    const nextFilters: BookEditionSearchParams = {};
    if (parsedId !== undefined) {
      nextFilters.edition_id = parsedId;
    }
    if (trimmedTitle) {
      nextFilters.title = trimmedTitle;
    }
    if (editionGenreInput) {
      nextFilters.genre_id = Number(editionGenreInput);
    }
    if (editionAuthorInput) {
      nextFilters.author_id = Number(editionAuthorInput);
    }
    if (stockStatusInput) {
      nextFilters.stock_status = stockStatusInput;
    }

    if (JSON.stringify(nextFilters) === JSON.stringify(activeEditionFilters)) {
      return;
    }

    const timerId = window.setTimeout(() => {
      setEditionValidationError(null);
      setActiveEditionFilters(nextFilters);
    }, FILTER_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [
    activeEditionFilters,
    editionAuthorInput,
    editionGenreInput,
    editionIdInput,
    editionTitleInput,
    stockStatusInput,
    viewMode,
  ]);

  const genres = useMemo(
    () =>
      [...(genresQuery.data?.items ?? [])].sort((a, b) =>
        compareVietnameseAlpha(a.name, b.name)
      ),
    [genresQuery.data?.items]
  );
  const copies = copiesQuery.data?.items ?? [];
  const isQuerying = copiesQuery.isFetching;
  const b = UI_STRINGS.books;

  const authorOptions = useMemo(
    () =>
      [...(authorsQuery.data?.items ?? [])]
        .sort((a, b) => compareVietnameseAlpha(a.name, b.name))
        .map((author) => ({
          value: String(author.id),
          label: author.name,
        })),
    [authorsQuery.data?.items]
  );

  const apiError = copiesQuery.isError
    ? copiesQuery.error instanceof ApiError
      ? copiesQuery.error.message
      : UI_STRINGS.errors.unexpectedError
    : genresQuery.isError
      ? genresQuery.error instanceof ApiError
        ? genresQuery.error.message
        : UI_STRINGS.errors.unexpectedError
      : authorsQuery.isError
        ? authorsQuery.error instanceof ApiError
          ? authorsQuery.error.message
          : UI_STRINGS.errors.unexpectedError
        : null;

  function clearTransientErrors() {
    setValidationError(null);
  }

  function handleCopyIdChange(next: string) {
    setCopyIdInput(next);
    clearTransientErrors();
    const trimmed = normalizeTrimmedText(next);
    if (trimmed && parsePrefixedPositiveIntId(trimmed, BOOK_COPY_ID_PREFIXES) === null) {
      setValidationError(b.errors.copyIdInvalid);
    }
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedId = normalizeTrimmedText(copyIdInput);
    let parsedId: number | undefined;
    if (trimmedId) {
      const validId = parsePrefixedPositiveIntId(trimmedId, BOOK_COPY_ID_PREFIXES);
      if (validId === null) {
        setValidationError(b.errors.copyIdInvalid);
        return;
      }
      parsedId = validId;
    }

    const trimmedTitle = normalizeTrimmedText(titleInput);
    if (trimmedTitle.length > 200) {
      setValidationError(b.errors.titleFilterTooLong);
      return;
    }

    setValidationError(null);
    setFlash(null);

    const nextFilters: BookCopySearchParams = {};
    if (parsedId !== undefined) {
      nextFilters.copy_id = parsedId;
    }
    if (selectedEditionFilter !== null) {
      nextFilters.edition_id = selectedEditionFilter.editionId;
    }
    if (trimmedTitle) {
      nextFilters.title = trimmedTitle;
    }
    if (genreInput) {
      nextFilters.genre_id = Number(genreInput);
    }
    if (authorInput) {
      nextFilters.author_id = Number(authorInput);
    }
    if (statusInput) {
      nextFilters.status = statusInput;
    }

    const filtersChanged =
      JSON.stringify(nextFilters) !== JSON.stringify(activeFilters);
    if (filtersChanged) {
      setActiveFilters(nextFilters);
    } else if (!isQuerying) {
      void copiesQuery.refetch();
    }
  }

  function handleResetFilters() {
    setCopyIdInput("");
    setTitleInput("");
    setGenreInput("");
    setAuthorInput("");
    setStatusInput("");
    setSelectedEditionFilter(null);
    setValidationError(null);
    setFlash(null);

    const hasActive = Object.keys(activeFilters).length > 0;
    if (hasActive) {
      setActiveFilters({});
    } else {
      void copiesQuery.refetch();
    }
  }

  function handleEditionSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedId = normalizeTrimmedText(editionIdInput);
    let parsedId: number | undefined;
    if (trimmedId) {
      const validId = parsePrefixedPositiveIntId(trimmedId, BOOK_COPY_ID_PREFIXES);
      if (validId === null) {
        setEditionValidationError(b.errors.copyIdInvalid);
        return;
      }
      parsedId = validId;
    }
    const trimmedTitle = normalizeTrimmedText(editionTitleInput);
    if (trimmedTitle.length > 200) {
      setEditionValidationError(b.errors.titleFilterTooLong);
      return;
    }
    setEditionValidationError(null);

    const nextFilters: BookEditionSearchParams = {};
    if (parsedId !== undefined) {
      nextFilters.edition_id = parsedId;
    }
    if (trimmedTitle) {
      nextFilters.title = trimmedTitle;
    }
    if (editionGenreInput) {
      nextFilters.genre_id = Number(editionGenreInput);
    }
    if (editionAuthorInput) {
      nextFilters.author_id = Number(editionAuthorInput);
    }
    if (stockStatusInput) {
      nextFilters.stock_status = stockStatusInput;
    }

    if (JSON.stringify(nextFilters) !== JSON.stringify(activeEditionFilters)) {
      setActiveEditionFilters(nextFilters);
    } else if (!editionsQuery.isFetching) {
      void editionsQuery.refetch();
    }
  }

  function handleResetEditionFilters() {
    setEditionIdInput("");
    setEditionTitleInput("");
    setEditionGenreInput("");
    setEditionAuthorInput("");
    setStockStatusInput("");
    setEditionValidationError(null);
    if (Object.keys(activeEditionFilters).length > 0) {
      setActiveEditionFilters({});
    } else {
      void editionsQuery.refetch();
    }
  }

  function handleViewCopiesOfEdition(edition: BookEditionInventoryItem) {
    setSelectedEditionFilter({
      editionId: edition.edition_id,
      title: edition.title,
    });
    setCopyIdInput("");
    setTitleInput("");
    setGenreInput("");
    setAuthorInput("");
    setStatusInput("");
    setValidationError(null);
    setActiveFilters({ edition_id: edition.edition_id });
    setViewMode("copies");
  }

  function handleClearEditionFilter() {
    setSelectedEditionFilter(null);
    setActiveFilters((prev) => {
      const next = { ...prev };
      delete next.edition_id;
      return next;
    });
  }

  function handlePrintList() {
    if (copies.length === 0) {
      return;
    }
    window.print();
  }

  async function handleExportExcel() {
    if (copies.length === 0 || isQuerying || isExporting) {
      return;
    }
    setIsExporting(true);
    setValidationError(null);
    try {
      const { blob, filename } = await exportBookCopiesXlsxApi(activeFilters);
      const dateTokens = formatDateVN(getTodayIsoVN()).replace(/\//g, "_");
      const resolvedName = filename || `BM5_DanhSachSach_${dateTokens}.xlsx`;
      triggerBrowserDownload(blob, resolvedName);
      setFlash({
        type: "success",
        message: UI_STRINGS.common.exportSuccessMessage(resolvedName),
      });
    } catch (err) {
      setValidationError(
        err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
      );
    } finally {
      setIsExporting(false);
    }
  }

  // Banner state for `lblThongBao` (Table 5.18 #13 & Table 5.19 #1).
  let bannerVariant: "info" | "success" | "warning" | "error" | null = null;
  let bannerText: string | null = null;

  if (validationError) {
    bannerVariant = "error";
    bannerText = validationError;
  } else if (apiError) {
    bannerVariant = "error";
    bannerText = apiError;
  } else if (flash) {
    bannerVariant = flash.type;
    bannerText = flash.message;
  } else if (!copiesQuery.isLoading) {
    if (copies.length === 0) {
      bannerVariant = "info";
      bannerText = b.noMatchMessage;
    } else {
      bannerVariant = "info";
      bannerText = b.searchCountSummary(formatIntegerVN(copies.length));
    }
  }

  const colCount = 7;

  return (
    <>
      <div className="space-y-6 print:hidden">
        <PageHeader
          icon={<BookOpen className="h-5 w-5" aria-hidden="true" />}
          title={b.searchTitle}
          subtitle={b.searchSubtitle}
          actions={
            <>
              {canReceiveBooks ? (
                <>
                  <Button
                    id="butThemDauSach"
                    data-testid="butThemDauSach"
                    type="button"
                    variant="outline"
                    onClick={() => navigate("/books/titles/new")}
                  >
                    <BookPlus className="h-4 w-4" aria-hidden="true" />
                    <span>{b.addTitleButton}</span>
                  </Button>
                  <Button
                    id="butLapPhieuNhap"
                    data-testid="butLapPhieuNhap"
                    type="button"
                    variant="outline"
                    className="border-[#BFE0D4] bg-[#ECF6F2]/70 text-[#1B4D3E] hover:border-[#2D7A62]/60 hover:bg-[#ECF6F2]"
                    onClick={() => navigate("/books/receipts/new")}
                  >
                    <PackagePlus className="h-4 w-4" aria-hidden="true" />
                    <span>{b.createReceiptButton}</span>
                  </Button>
                </>
              ) : null}
              <Button
                id="butInDanhSach"
                data-testid="butInDanhSach"
                type="button"
                variant="outline"
                disabled={copies.length === 0 || isQuerying || isExporting}
                title={
                  copies.length === 0 && !isQuerying
                    ? UI_STRINGS.common.disabledReasons.noRowsToPrint
                    : undefined
                }
                onClick={handlePrintList}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>{b.printListButton}</span>
              </Button>
              <Button
                id="butXuatExcel"
                data-testid="butXuatExcel"
                type="button"
                variant="outline"
                disabled={copies.length === 0 || isQuerying || isExporting}
                title={
                  copies.length === 0 && !isQuerying
                    ? UI_STRINGS.common.disabledReasons.noRowsToExport
                    : undefined
                }
                onClick={() => void handleExportExcel()}
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isExporting
                    ? UI_STRINGS.common.exportingExcel
                    : UI_STRINGS.common.exportExcel}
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

        {/* View Mode Switcher: BM5 Physical Copies vs. Book Edition Stock Inventory */}
        <div
          role="tablist"
          aria-label={b.searchTitle}
          className="inline-flex rounded-xl border border-slate-200/90 bg-slate-100/80 p-1"
        >
          <button
            id="tabDanhSachCuonSach"
            data-testid="tabDanhSachCuonSach"
            type="button"
            role="tab"
            aria-selected={viewMode === "copies"}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all",
              viewMode === "copies"
                ? "bg-white text-[#1B4D3E] shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
            onClick={() => setViewMode("copies")}
          >
            <List className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{b.viewModeCopiesTab}</span>
          </button>
          <button
            id="tabTonKhoAnBan"
            data-testid="tabTonKhoAnBan"
            type="button"
            role="tab"
            aria-selected={viewMode === "editions"}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all",
              viewMode === "editions"
                ? "bg-white text-[#1B4D3E] shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
            onClick={() => setViewMode("editions")}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{b.viewModeEditionsTab}</span>
          </button>
        </div>

        {viewMode === "copies" ? (
          <>
            {selectedEditionFilter ? (
              <div
                id="barLocTheoAnBan"
                data-testid="barLocTheoAnBan"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#BFE0D4] bg-[#ECF6F2]/75 px-4 py-2.5 text-xs font-medium text-[#1B4D3E]"
              >
                <span>
                  {b.activeEditionFilterBanner(
                    selectedEditionFilter.editionId,
                    selectedEditionFilter.title
                  )}
                </span>
                <Button
                  id="butBoLocAnBan"
                  data-testid="butBoLocAnBan"
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 border-[#BFE0D4] bg-white px-2.5 text-xs text-[#1B4D3E] hover:bg-[#ECF6F2]"
                  onClick={handleClearEditionFilter}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{b.clearEditionFilterButton}</span>
                </Button>
              </div>
            ) : null}

            {/* 5 AND Filters Card */}
            <Card>
          <CardContent className="pt-6">
            <form onSubmit={handleSearchSubmit} className="space-y-4" noValidate>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <div className="space-y-1.5">
                  <Label htmlFor="txtMaCuonSach">{b.filterCopyIdLabel}</Label>
                  <Input
                    id="txtMaCuonSach"
                    data-testid="txtMaCuonSach"
                    type="text"
                    placeholder={b.filterCopyIdPlaceholder}
                    value={copyIdInput}
                    onChange={(e) => handleCopyIdChange(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="txtTenSach">{b.filterTitleLabel}</Label>
                  <Input
                    id="txtTenSach"
                    data-testid="txtTenSach"
                    type="text"
                    maxLength={200}
                    placeholder={b.filterTitlePlaceholder}
                    value={titleInput}
                    onChange={(e) => {
                      setTitleInput(e.target.value);
                      clearTransientErrors();
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cboTheLoai">{b.filterGenreLabel}</Label>
                  <Select
                    id="cboTheLoai"
                    data-testid="cboTheLoai"
                    value={genreInput}
                    onChange={(e) => {
                      setGenreInput(e.target.value);
                      clearTransientErrors();
                    }}
                  >
                    <option value="">{UI_STRINGS.common.all}</option>
                    {genres.map((genre) => (
                      <option key={genre.id} value={String(genre.id)}>
                        {genre.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cboTacGia">{b.filterAuthorLabel}</Label>
                  <SearchableCombobox
                    id="cboTacGia"
                    data-testid="cboTacGia"
                    options={authorOptions}
                    value={authorInput}
                    allOptionLabel={UI_STRINGS.common.all}
                    placeholder={b.filterAuthorPlaceholder}
                    onChange={(nextVal) => {
                      setAuthorInput(nextVal);
                      clearTransientErrors();
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cboTinhTrang">{b.filterStatusLabel}</Label>
                  <Select
                    id="cboTinhTrang"
                    data-testid="cboTinhTrang"
                    value={statusInput}
                    onChange={(e) => {
                      setStatusInput(e.target.value as "" | BookCopyStatus);
                      clearTransientErrors();
                    }}
                  >
                    <option value="">{UI_STRINGS.common.all}</option>
                    <option value={UI_STRINGS.bookCopyStatus.available}>
                      {UI_STRINGS.bookCopyStatus.available}
                    </option>
                    <option value={UI_STRINGS.bookCopyStatus.borrowed}>
                      {UI_STRINGS.bookCopyStatus.borrowed}
                    </option>
                    <option value={UI_STRINGS.bookCopyStatus.retired}>
                      {UI_STRINGS.bookCopyStatus.retired}
                    </option>
                  </Select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <Button
                  id="butLamMoi"
                  data-testid="butLamMoi"
                  type="button"
                  variant="outline"
                  onClick={handleResetFilters}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>{UI_STRINGS.common.clearFilters}</span>
                </Button>
                <Button
                  id="butTimKiem"
                  data-testid="butTimKiem"
                  type="submit"
                  disabled={isQuerying}
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isQuerying ? UI_STRINGS.common.searching : UI_STRINGS.common.search}
                  </span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {bannerText && bannerVariant && bannerVariant !== "info" ? (
          <Alert id="lblThongBao" data-testid="lblThongBao" variant={bannerVariant}>
            {bannerText}
          </Alert>
        ) : null}

        {/* BM5 Results Table */}
        <Card className="overflow-hidden">
          {bannerText && bannerVariant === "info" ? (
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/60 px-5 py-3">
              <p
                id="lblThongBao"
                data-testid="lblThongBao"
                className="text-xs font-medium text-slate-600 tabular-nums"
              >
                {bannerText}
              </p>
            </div>
          ) : null}
          <CardContent className="table-flush p-0">
            <Table id="tblDanhSachSach" data-testid="tblDanhSachSach">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 text-center">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead className="w-28">{b.colCopyId}</TableHead>
                  <TableHead>{b.colBookTitle}</TableHead>
                  <TableHead className="w-24 text-center">{b.colGenre}</TableHead>
                  <TableHead>{b.colAuthors}</TableHead>
                  <TableHead className="w-36">{b.colStatus}</TableHead>
                  <TableHead className="w-auto text-right">
                    {UI_STRINGS.common.actions}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {copiesQuery.isLoading ? (
                  <TableRow>
                    <TableCell
                      colSpan={colCount}
                      className="py-8 text-center text-slate-500"
                    >
                      {UI_STRINGS.app.loading}
                    </TableCell>
                  </TableRow>
                ) : copies.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={colCount}
                      className="py-8 text-center text-slate-500"
                    >
                      {b.noMatchMessage}
                    </TableCell>
                  </TableRow>
                ) : (
                  copies.map((copy, idx) => {
                    const isAvailable =
                      copy.status === UI_STRINGS.bookCopyStatus.available;
                    const isBorrowed =
                      copy.status === UI_STRINGS.bookCopyStatus.borrowed;
                    const isRetired =
                      copy.status === UI_STRINGS.bookCopyStatus.retired;
                    return (
                      <TableRow
                        key={copy.copy_id}
                        className={cn(
                          isRetired &&
                            "bg-slate-50/80 opacity-60 transition-opacity hover:opacity-95",
                          isBorrowed && "bg-sky-50/25"
                        )}
                      >
                        <TableCell className="text-center text-xs tabular-nums text-slate-400">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="tabular-nums text-sm font-medium text-slate-700">
                          {copy.copy_id}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "font-medium",
                            isRetired
                              ? "text-slate-500 line-through decoration-slate-400/70"
                              : "text-slate-900"
                          )}
                        >
                          <span
                            title={`${copy.publisher} (${copy.publish_year}) · ${formatCurrencyVND(copy.price)}`}
                          >
                            {copy.title}
                          </span>
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge variant="secondary">{copy.genre_name}</Badge>
                        </TableCell>
                        <TableCell className="text-slate-700">
                          {copy.authors.join(", ")}
                        </TableCell>
                        <TableCell>
                          <Badge variant={getStatusBadgeVariant(copy.status)}>
                            {copy.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          <div
                            className={
                              canHandleLostDamaged
                                ? "inline-flex min-w-[252px] flex-nowrap items-center justify-start gap-1.5"
                                : "inline-flex flex-nowrap items-center justify-end gap-1.5"
                            }
                          >
                            <Button
                              id={`butXemChiTiet-${copy.copy_id}`}
                              data-testid={`butXemChiTiet-${copy.copy_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5 text-xs"
                              onClick={() => setViewingCopyId(copy.copy_id)}
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{b.viewCopyDetailButton}</span>
                            </Button>
                            {canHandleLostDamaged ? (
                              isAvailable ? (
                                <Button
                                  id={`butNgungLuuHanh-${copy.copy_id}`}
                                  data-testid={`butNgungLuuHanh-${copy.copy_id}`}
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-8 border-amber-200/90 px-2.5 text-xs text-amber-800 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900"
                                  onClick={() =>
                                    navigate(`/books/${copy.copy_id}/retire`)
                                  }
                                >
                                  <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{b.retireActionButton}</span>
                                </Button>
                              ) : isBorrowed ? (
                                <Button
                                  id={`butNgungLuuHanh-${copy.copy_id}`}
                                  data-testid={`butNgungLuuHanh-${copy.copy_id}`}
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled
                                  className="h-8 px-2.5 text-xs disabled:border-slate-200/75 disabled:bg-slate-50 disabled:text-slate-400"
                                  title={b.borrowedRetireTooltip}
                                >
                                  <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{b.retireActionButton}</span>
                                </Button>
                              ) : null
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
          </>
        ) : (
          <>
            {/* Tab 2: Book Edition Stock Inventory (`SACH`) */}
            {editionsQuery.data ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {b.editionKpiEditions}
                  </div>
                  <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                    {formatIntegerVN(editionsQuery.data.total_editions)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {b.editionKpiTotal}
                  </div>
                  <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                    {formatIntegerVN(editionsQuery.data.total_copies)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#BFE0D4] bg-[#ECF6F2]/60 px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#1B4D3E]">
                    {b.editionKpiAvailable}
                  </div>
                  <div
                    data-testid="lblKpiTonSan"
                    className="mt-1 text-lg font-bold text-[#1B4D3E] tabular-nums"
                  >
                    {formatIntegerVN(editionsQuery.data.total_available)}
                  </div>
                </div>
                <div className="rounded-xl border border-sky-200/80 bg-sky-50/50 px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-800">
                    {b.editionKpiBorrowed}
                  </div>
                  <div className="mt-1 text-lg font-bold text-sky-800 tabular-nums">
                    {formatIntegerVN(editionsQuery.data.total_borrowed)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {b.editionKpiRetired}
                  </div>
                  <div className="mt-1 text-lg font-bold text-slate-600 tabular-nums">
                    {formatIntegerVN(editionsQuery.data.total_retired)}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Edition Inventory Filters */}
            <Card>
              <CardContent className="pt-6">
                <form
                  onSubmit={handleEditionSearchSubmit}
                  className="space-y-4"
                  noValidate
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="space-y-1.5">
                      <Label htmlFor="txtMaAnBan">{b.filterEditionIdLabel}</Label>
                      <Input
                        id="txtMaAnBan"
                        data-testid="txtMaAnBan"
                        type="text"
                        placeholder={b.filterEditionIdPlaceholder}
                        value={editionIdInput}
                        onChange={(e) => {
                          setEditionIdInput(e.target.value);
                          setEditionValidationError(null);
                        }}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="txtTenSachAnBan">{b.filterTitleLabel}</Label>
                      <Input
                        id="txtTenSachAnBan"
                        data-testid="txtTenSachAnBan"
                        type="text"
                        maxLength={200}
                        placeholder={b.filterTitlePlaceholder}
                        value={editionTitleInput}
                        onChange={(e) => {
                          setEditionTitleInput(e.target.value);
                          setEditionValidationError(null);
                        }}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="cboTheLoaiAnBan">{b.filterGenreLabel}</Label>
                      <Select
                        id="cboTheLoaiAnBan"
                        data-testid="cboTheLoaiAnBan"
                        value={editionGenreInput}
                        onChange={(e) => setEditionGenreInput(e.target.value)}
                      >
                        <option value="">{UI_STRINGS.common.all}</option>
                        {genres.map((genre) => (
                          <option key={genre.id} value={String(genre.id)}>
                            {genre.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="cboTacGiaAnBan">{b.filterAuthorLabel}</Label>
                      <SearchableCombobox
                        id="cboTacGiaAnBan"
                        data-testid="cboTacGiaAnBan"
                        options={authorOptions}
                        value={editionAuthorInput}
                        allOptionLabel={UI_STRINGS.common.all}
                        placeholder={b.filterAuthorPlaceholder}
                        onChange={setEditionAuthorInput}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="cboTrangThaiTon">
                        {b.filterStockStatusLabel}
                      </Label>
                      <Select
                        id="cboTrangThaiTon"
                        data-testid="cboTrangThaiTon"
                        value={stockStatusInput}
                        onChange={(e) =>
                          setStockStatusInput(
                            e.target.value as "" | BookStockStatusFilter
                          )
                        }
                      >
                        <option value="">{UI_STRINGS.common.all}</option>
                        <option value="in_stock">{b.stockStatusInStock}</option>
                        <option value="out_of_stock">{b.stockStatusOutOfStock}</option>
                      </Select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <Button
                      id="butLamMoiAnBan"
                      data-testid="butLamMoiAnBan"
                      type="button"
                      variant="outline"
                      onClick={handleResetEditionFilters}
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span>{UI_STRINGS.common.clearFilters}</span>
                    </Button>
                    <Button
                      id="butTimKiemAnBan"
                      data-testid="butTimKiemAnBan"
                      type="submit"
                      disabled={editionsQuery.isFetching}
                    >
                      <Search className="h-4 w-4" aria-hidden="true" />
                      <span>{UI_STRINGS.common.search}</span>
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            {editionValidationError ? (
              <Alert variant="error">{editionValidationError}</Alert>
            ) : flash ? (
              <Alert variant={flash.type}>{flash.message}</Alert>
            ) : editionsQuery.isError ? (
              <Alert variant="error">
                {editionsQuery.error instanceof ApiError
                  ? editionsQuery.error.message
                  : UI_STRINGS.errors.unexpectedError}
              </Alert>
            ) : null}

            {/* Editions Stock Table */}
            <Card className="overflow-hidden">
              {editionsQuery.data ? (
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/60 px-5 py-3">
                  <p
                    id="lblThongBaoTonKho"
                    data-testid="lblThongBaoTonKho"
                    className="text-xs font-medium text-slate-600 tabular-nums"
                  >
                    {editionsQuery.data.items.length === 0
                      ? b.editionInventoryEmpty
                      : b.editionInventorySummary(
                          formatIntegerVN(editionsQuery.data.total_editions),
                          formatIntegerVN(editionsQuery.data.total_available),
                          formatIntegerVN(editionsQuery.data.total_copies)
                        )}
                  </p>
                </div>
              ) : null}
              <CardContent className="table-flush p-0">
                <Table id="tblTonKhoAnBan" data-testid="tblTonKhoAnBan">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-9 px-2 text-center">
                        {UI_STRINGS.common.stt}
                      </TableHead>
                      <TableHead className="w-16 px-2 whitespace-normal leading-tight">
                        {b.colEditionIdShort}
                      </TableHead>
                      <TableHead className="min-w-[165px] px-2.5">
                        {b.colBookTitle}
                      </TableHead>
                      <TableHead className="w-28 px-2 whitespace-normal leading-tight">
                        {b.colPubAndYear}
                      </TableHead>
                      <TableHead className="w-24 px-2 text-right whitespace-nowrap">
                        {b.colPrice}
                      </TableHead>
                      <TableHead className="w-12 px-1.5 text-right whitespace-normal leading-tight">
                        {b.colStockTotal}
                      </TableHead>
                      <TableHead className="w-16 px-1.5 text-right whitespace-normal leading-tight">
                        {b.colStockAvailable}
                      </TableHead>
                      <TableHead className="w-14 px-1.5 text-right whitespace-normal leading-tight">
                        {b.colStockBorrowed}
                      </TableHead>
                      <TableHead className="w-14 px-1.5 text-right whitespace-normal leading-tight">
                        {b.colStockRetired}
                      </TableHead>
                      <TableHead className="w-56 px-2.5 text-right whitespace-nowrap">
                        {UI_STRINGS.common.actions}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {editionsQuery.isLoading ? (
                      <TableRow>
                        <TableCell
                          colSpan={10}
                          className="py-8 text-center text-slate-500"
                        >
                          {UI_STRINGS.app.loading}
                        </TableCell>
                      </TableRow>
                    ) : (editionsQuery.data?.items ?? []).length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={10}
                          className="py-8 text-center text-slate-500"
                        >
                          {b.editionInventoryEmpty}
                        </TableCell>
                      </TableRow>
                    ) : (
                      (editionsQuery.data?.items ?? []).map((item, idx) => {
                        const isOutOfStock = item.available_copies === 0;
                        return (
                          <TableRow
                            key={item.edition_id}
                            data-testid={`rowAnBan-${item.edition_id}`}
                            className={
                              isOutOfStock ? "bg-red-50/35" : undefined
                            }
                          >
                            <TableCell className="px-2 text-center text-xs tabular-nums text-slate-400">
                              {idx + 1}
                            </TableCell>
                            <TableCell className="px-2 font-mono text-sm font-medium text-slate-700 tabular-nums whitespace-nowrap">
                              #{item.edition_id}
                            </TableCell>
                            <TableCell className="px-2.5">
                              <div className="font-medium leading-snug text-slate-900">
                                {item.title}
                              </div>
                              <div className="mt-0.5 text-xs text-slate-500">
                                {item.genre_name} · {item.authors.join(", ")}
                              </div>
                            </TableCell>
                            <TableCell className="px-2 text-xs text-slate-700">
                              <div className="leading-snug">{item.publisher}</div>
                              <div className="text-slate-500 tabular-nums">
                                {item.publish_year}
                              </div>
                            </TableCell>
                            <TableCell className="px-2 text-right text-xs font-medium text-slate-800 tabular-nums whitespace-nowrap">
                              {formatCurrencyVND(item.price)}
                            </TableCell>
                            <TableCell className="px-1.5 text-right text-sm font-semibold text-slate-700 tabular-nums">
                              {formatIntegerVN(item.total_copies)}
                            </TableCell>
                            <TableCell className="px-1.5 text-right tabular-nums whitespace-nowrap">
                              {isOutOfStock ? (
                                <Badge variant="danger">{b.outOfStockBadge}</Badge>
                              ) : (
                                <Badge variant="available">
                                  {formatIntegerVN(item.available_copies)}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="px-1.5 text-right text-sm font-medium text-sky-700 tabular-nums">
                              {formatIntegerVN(item.borrowed_copies)}
                            </TableCell>
                            <TableCell className="px-1.5 text-right text-sm text-slate-500 tabular-nums">
                              {formatIntegerVN(item.retired_copies)}
                            </TableCell>
                            <TableCell className="px-2.5 whitespace-nowrap text-right">
                              <div className="inline-flex items-center justify-end gap-1">
                                <Button
                                  id={`butXemCuonTheoAnBan-${item.edition_id}`}
                                  data-testid={`butXemCuonTheoAnBan-${item.edition_id}`}
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 gap-1 px-2 text-xs"
                                  title={b.viewEditionCopiesTooltip}
                                  onClick={() => handleViewCopiesOfEdition(item)}
                                >
                                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{b.viewEditionCopiesButton}</span>
                                </Button>
                                {canReceiveBooks ? (
                                  <>
                                    <Button
                                      id={`butSuaAnBan-${item.edition_id}`}
                                      data-testid={`butSuaAnBan-${item.edition_id}`}
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 gap-1 px-2 text-xs"
                                      onClick={() => setEditingEdition(item)}
                                    >
                                      <Pencil
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>{b.editEditionButton}</span>
                                    </Button>
                                    <Button
                                      id={`butNhapThemAnBan-${item.edition_id}`}
                                      data-testid={`butNhapThemAnBan-${item.edition_id}`}
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 gap-1 border-[#BFE0D4] px-2 text-xs text-[#1B4D3E] hover:bg-[#ECF6F2]"
                                      title={b.restockEditionTooltip}
                                      onClick={() =>
                                        navigate(
                                          `/books/receipts/new?titleId=${item.book_title_id}&editionId=${item.edition_id}`
                                        )
                                      }
                                    >
                                      <PackagePlus
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>{b.restockEditionButton}</span>
                                    </Button>
                                    <Button
                                      id={`butXoaAnBan-${item.edition_id}`}
                                      data-testid={`butXoaAnBan-${item.edition_id}`}
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 gap-1 border-red-200/90 px-2 text-xs text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800 disabled:border-slate-200 disabled:text-slate-400"
                                      disabled={item.can_delete === false}
                                      title={
                                        item.can_delete === false
                                          ? b.deleteEditionDisabledTooltip
                                          : undefined
                                      }
                                      onClick={() => setDeletingEdition(item)}
                                    >
                                      <Trash2
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>{b.deleteEditionButton}</span>
                                    </Button>
                                  </>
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
          </>
        )}
      </div>

      {/* Edit Book Edition Modal (`dlgSuaAnBan`, YC4) */}
      <EditBookEditionDialog
        edition={editingEdition}
        allPublishers={(editionsQuery.data?.items ?? []).map((e) => e.publisher)}
        preferredPublishers={
          editingEdition
            ? (editionsQuery.data?.items ?? [])
                .filter((e) => e.book_title_id === editingEdition.book_title_id)
                .map((e) => e.publisher)
            : []
        }
        onClose={() => setEditingEdition(null)}
        onUpdated={(updated) => {
          setEditingEdition(null);
          setFlash({
            type: "success",
            message: b.editEditionSuccessMessage(updated.edition_id),
          });
          void queryClient.invalidateQueries({ queryKey: BOOK_EDITIONS_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY });
        }}
      />

      {/* Delete Book Edition Modal (`dlgXoaAnBan`, YC4) */}
      <DeleteBookEditionDialog
        edition={deletingEdition}
        onClose={() => setDeletingEdition(null)}
        onDeleted={(deletedId) => {
          setDeletingEdition(null);
          setFlash({
            type: "success",
            message: b.deleteEditionSuccessMessage(deletedId),
          });
          void queryClient.invalidateQueries({ queryKey: BOOK_EDITIONS_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY });
        }}
      />

      {/* Book Copy Detail Dialog (`dlgChiTietCuonSach`) */}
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

      {/* Browser Print View (BM5 — 6 columns without "Thao tác") */}
      <BookListPrintBM5 copies={copies} />
    </>
  );
}
