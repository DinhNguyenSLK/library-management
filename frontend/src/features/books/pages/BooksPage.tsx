import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Ban,
  BookOpen,
  BookPlus,
  Eye,
  PackagePlus,
  Printer,
  RotateCcw,
  Search,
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
  bookCopyDetailQueryKey,
  getBookCopyDetailApi,
  searchBookCopiesApi,
  type BookCopySearchParams,
  type BookCopyStatus,
} from "@/features/books/api/books-api";
import { BookCopyDetailDialog } from "@/features/books/components/BookCopyDetailDialog";
import { BookListPrintBM5 } from "@/features/books/components/BookPrintTemplates";
import { catalogQueryKey, listCatalogApi } from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import { useRouteFlash } from "@/lib/flash";
import { formatIntegerVN } from "@/lib/formatters";
import {
  BOOK_COPY_ID_PREFIXES,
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

/**
 * MH09 — Search Books ("Màn hình Tra cứu sách", BM5, YC5, Tables 5.18–5.19).
 */
export function BooksPage() {
  const navigate = useNavigate();
  const { hasPermission, hasAnyPermission } = useAuth();
  const [flash, setFlash] = useRouteFlash();

  const canReceiveBooks = hasPermission(FUNCTION_IDS.RECEIVE_BOOKS);
  const canHandleLostDamaged = hasPermission(FUNCTION_IDS.HANDLE_LOST_DAMAGED);
  const canViewBorrowerInfo = hasAnyPermission([
    FUNCTION_IDS.MANAGE_READERS,
    FUNCTION_IDS.BORROW_BOOKS,
    FUNCTION_IDS.RETURN_BOOKS,
  ]);

  // Draft filter inputs.
  const [copyIdInput, setCopyIdInput] = useState("");
  const [titleInput, setTitleInput] = useState("");
  const [genreInput, setGenreInput] = useState("");
  const [authorInput, setAuthorInput] = useState("");
  const [statusInput, setStatusInput] = useState<"" | BookCopyStatus>("");

  // Active filters sent to `GET /api/v1/books/copies`.
  const [activeFilters, setActiveFilters] = useState<BookCopySearchParams>({});
  const [validationError, setValidationError] = useState<string | null>(null);
  const [viewingCopyId, setViewingCopyId] = useState<number | null>(null);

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
    setFlash,
    statusInput,
    titleInput,
  ]);

  const genres = genresQuery.data?.items ?? [];
  const copies = copiesQuery.data?.items ?? [];
  const isQuerying = copiesQuery.isFetching;
  const b = UI_STRINGS.books;

  const authorOptions = useMemo(
    () =>
      (authorsQuery.data?.items ?? []).map((author) => ({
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
    setValidationError(null);
    setFlash(null);

    const hasActive = Object.keys(activeFilters).length > 0;
    if (hasActive) {
      setActiveFilters({});
    } else {
      void copiesQuery.refetch();
    }
  }

  function handlePrintList() {
    if (copies.length === 0) {
      return;
    }
    window.print();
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
                disabled={copies.length === 0 || isQuerying}
                onClick={handlePrintList}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>{b.printListButton}</span>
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
                  <span>{UI_STRINGS.common.refresh}</span>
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
                    return (
                      <TableRow key={copy.copy_id}>
                        <TableCell className="text-center text-xs tabular-nums text-slate-400">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="tabular-nums text-sm font-medium text-slate-700">
                          {copy.copy_id}
                        </TableCell>
                        <TableCell className="font-medium text-slate-900">
                          {copy.title}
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
      </div>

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
        onClose={() => setViewingCopyId(null)}
      />

      {/* Browser Print View (BM5 — 6 columns without "Thao tác") */}
      <BookListPrintBM5 copies={copies} />
    </>
  );
}
