import { useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  BookPlus,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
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
  BOOK_TITLES_QUERY_KEY,
  createBookTitleApi,
  listBookTitlesApi,
  type AuthorRef,
  type BookTitleRecord,
} from "@/features/books/api/books-api";
import {
  DeleteBookTitleDialog,
  EditBookTitleDialog,
} from "@/features/books/components/BookTitleManageDialogs";
import {
  catalogQueryKey,
  createCatalogItemApi,
  listCatalogApi,
} from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import {
  compareVietnameseAlpha,
  matchesVietnameseSearch,
  normalizeCollapsedWhitespace,
} from "@/lib/validation";

/**
 * MH11 — Add Book Title ("Màn hình Thêm mới đầu sách", BM4 title part, "QĐ4", Tables 5.22–5.23).
 */
export function AddBookTitlePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  const canSearchBooks = hasPermission(FUNCTION_IDS.SEARCH_BOOKS);
  const openedFromReceipt = searchParams.get("from") === "receipt";
  const b = UI_STRINGS.books;

  const titleInputRef = useRef<HTMLInputElement>(null);

  const [titleInput, setTitleInput] = useState("");
  const [genreIdInput, setGenreIdInput] = useState("");
  const [selectedAuthorIdInput, setSelectedAuthorIdInput] = useState("");
  const [selectedAuthors, setSelectedAuthors] = useState<AuthorRef[]>([]);
  const [showQuickAddAuthor, setShowQuickAddAuthor] = useState(false);
  const [quickAuthorName, setQuickAuthorName] = useState("");
  const [isCreatingQuickAuthor, setIsCreatingQuickAuthor] = useState(false);

  const [createdTitleId, setCreatedTitleId] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
  } | null>(null);

  // Optimistic local fallback list if background reload fails after 201 (Table 5.23 #6 step 5).
  const [locallyAddedTitles, setLocallyAddedTitles] = useState<BookTitleRecord[]>([]);
  const [editingTitle, setEditingTitle] = useState<BookTitleRecord | null>(null);
  const [deletingTitle, setDeletingTitle] = useState<BookTitleRecord | null>(null);
  const [titleFilter, setTitleFilter] = useState("");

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

  const titlesQuery = useQuery({
    queryKey: BOOK_TITLES_QUERY_KEY,
    queryFn: () => listBookTitlesApi(),
    retry: false,
  });

  const genres = useMemo(
    () =>
      [...(genresQuery.data?.items ?? [])].sort((a, b) =>
        compareVietnameseAlpha(a.name, b.name)
      ),
    [genresQuery.data?.items]
  );
  const authors = useMemo(() => authorsQuery.data?.items ?? [], [authorsQuery.data?.items]);

  const existingTitles = useMemo(() => {
    const serverItems = titlesQuery.data?.items ?? [];
    if (locallyAddedTitles.length === 0) {
      return serverItems;
    }
    const existingIds = new Set(serverItems.map((t) => t.id));
    const missingLocal = locallyAddedTitles.filter((t) => !existingIds.has(t.id));
    return [...serverItems, ...missingLocal];
  }, [locallyAddedTitles, titlesQuery.data?.items]);

  const filteredExistingTitles = useMemo(() => {
    if (!titleFilter.trim()) {
      return existingTitles;
    }
    return existingTitles.filter((t) =>
      matchesVietnameseSearch(
        `#${t.id} ${t.title} ${t.genre_name} ${t.authors.map((a) => a.name).join(" ")}`,
        titleFilter
      )
    );
  }, [existingTitles, titleFilter]);

  const authorOptions = useMemo(
    () =>
      [...authors]
        .sort((a, b) => compareVietnameseAlpha(a.name, b.name))
        .map((author) => ({
          value: String(author.id),
          label: author.name,
        })),
    [authors]
  );

  const initialLoadError =
    genresQuery.isError
      ? genresQuery.error instanceof ApiError
        ? genresQuery.error.message
        : UI_STRINGS.errors.unexpectedError
      : authorsQuery.isError
        ? authorsQuery.error instanceof ApiError
          ? authorsQuery.error.message
          : UI_STRINGS.errors.unexpectedError
        : titlesQuery.isError && createdTitleId === null
          ? titlesQuery.error instanceof ApiError
            ? titlesQuery.error.message
            : UI_STRINGS.errors.unexpectedError
          : null;

  /**
   * Any edit after a successful save resets `lblMaDauSach`, clears the cached created ID,
   * and re-enables `butLuuDauSach` (Table 5.23 #2, #4, #5).
   */
  function clearSavedSnapshotOnEdit() {
    if (createdTitleId !== null) {
      setCreatedTitleId(null);
    }
    if (feedback) {
      setFeedback(null);
    }
  }

  function handleAddAuthorToList() {
    if (!selectedAuthorIdInput) {
      return;
    }
    const authorId = Number(selectedAuthorIdInput);
    const authorObj = authors.find((a) => a.id === authorId);
    if (!authorObj) {
      return;
    }
    if (selectedAuthors.some((a) => a.id === authorObj.id)) {
      setFeedback({ type: "error", message: b.authorAlreadyAddedError });
      return;
    }

    clearSavedSnapshotOnEdit();
    setSelectedAuthors((prev) => [...prev, { id: authorObj.id, name: authorObj.name }]);
    setSelectedAuthorIdInput("");
  }

  function handleRemoveAuthor(authorId: number) {
    clearSavedSnapshotOnEdit();
    setSelectedAuthors((prev) => prev.filter((a) => a.id !== authorId));
  }

  async function handleCreateQuickAuthor() {
    if (isCreatingQuickAuthor || isSaving) {
      return;
    }
    const normalized = normalizeCollapsedWhitespace(quickAuthorName);
    if (!normalized || normalized.length > 100) {
      setFeedback({ type: "error", message: b.quickAddAuthorInvalid });
      return;
    }

    setIsCreatingQuickAuthor(true);
    setFeedback(null);
    try {
      const created = await createCatalogItemApi("authors", normalized);
      await queryClient.invalidateQueries({ queryKey: catalogQueryKey("authors") });
      clearSavedSnapshotOnEdit();
      setSelectedAuthors((prev) =>
        prev.some((a) => a.id === created.id)
          ? prev
          : [...prev, { id: created.id, name: created.name }]
      );
      setQuickAuthorName("");
      setShowQuickAddAuthor(false);
      setFeedback({
        type: "success",
        message: b.quickAddAuthorSuccess(created.name),
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsCreatingQuickAuthor(false);
    }
  }

  async function handleSaveTitle() {
    if (isSaving || createdTitleId !== null || Boolean(initialLoadError)) {
      return;
    }

    const normalizedTitle = normalizeCollapsedWhitespace(titleInput);
    if (!normalizedTitle || normalizedTitle.length > 200) {
      setFeedback({ type: "error", message: b.errors.bookTitleInvalid });
      return;
    }
    if (!genreIdInput) {
      setFeedback({ type: "error", message: b.errors.genreRequired });
      return;
    }
    if (selectedAuthors.length === 0) {
      setFeedback({ type: "error", message: b.errors.authorsRequired });
      return;
    }

    setIsSaving(true);
    setFeedback(null);

    try {
      const created = await createBookTitleApi({
        title: normalizedTitle,
        genre_id: Number(genreIdInput),
        author_ids: selectedAuthors.map((a) => a.id),
      });
      setTitleInput(created.title);
      setCreatedTitleId(created.id);
      setLocallyAddedTitles((prev) => [...prev, created]);
      setFeedback({
        type: "success",
        message: b.addTitleSuccessMessage(created.id),
      });

      // Reload `tblDanhSachDauSach` silently; keep success result even if reload fails.
      void queryClient
        .invalidateQueries({ queryKey: BOOK_TITLES_QUERY_KEY })
        .catch(() => undefined);
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsSaving(false);
    }
  }

  function handleResetForm() {
    setTitleInput("");
    setGenreIdInput("");
    setSelectedAuthorIdInput("");
    setSelectedAuthors([]);
    setCreatedTitleId(null);
    setFeedback(null);
    setTimeout(() => {
      titleInputRef.current?.focus();
    }, 0);
  }

  function refreshBookTitleCaches() {
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: BOOK_TITLES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY }),
    ]).catch(() => undefined);
  }

  function handleTitleUpdated(updated: BookTitleRecord) {
    setEditingTitle(null);
    setLocallyAddedTitles((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item))
    );
    setFeedback({
      type: "success",
      message: b.editTitleSuccessMessage(updated.id),
    });
    refreshBookTitleCaches();
  }

  function handleTitleDeleted(titleId: number, message: string) {
    setDeletingTitle(null);
    setLocallyAddedTitles((prev) => prev.filter((item) => item.id !== titleId));
    if (createdTitleId === titleId) {
      setCreatedTitleId(null);
    }
    setFeedback({ type: "success", message });
    refreshBookTitleCaches();
  }

  function handleTitleGone(titleId: number) {
    setEditingTitle(null);
    setDeletingTitle(null);
    setLocallyAddedTitles((prev) => prev.filter((item) => item.id !== titleId));
    if (createdTitleId === titleId) {
      setCreatedTitleId(null);
    }
    setFeedback({ type: "error", message: b.titleGoneMessage });
    refreshBookTitleCaches();
  }

  function handleTitleReferenceChanged() {
    refreshBookTitleCaches();
  }

  function handleGoToReceipt() {
    if (createdTitleId !== null) {
      navigate(`/books/receipts/new?titleId=${createdTitleId}`);
    } else {
      navigate("/books/receipts/new");
    }
  }

  function handleGoBack() {
    if (openedFromReceipt) {
      if (createdTitleId !== null) {
        navigate(`/books/receipts/new?titleId=${createdTitleId}`);
      } else {
        navigate("/books/receipts/new");
      }
      return;
    }
    navigate(canSearchBooks ? "/books" : "/");
  }

  const activeBanner =
    feedback ??
    (initialLoadError
      ? { type: "error" as const, message: initialLoadError }
      : null);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<BookPlus className="h-5 w-5" aria-hidden="true" />}
        title={b.addTitlePageTitle}
        subtitle={b.addTitlePageSubtitle}
        actions={
          <>
            <Button
              id="butChuyenLapPhieuNhap"
              data-testid="butChuyenLapPhieuNhap"
              type="button"
              variant={createdTitleId !== null ? "default" : "outline"}
              onClick={handleGoToReceipt}
            >
              <span>{b.goToReceiptButton}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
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
          </>
        }
      />

      {/* New Book Title Form Card */}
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

          <RequiredFieldsLegend />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label>{b.bookTitleIdLabel}</Label>
              <div
                id="lblMaDauSach"
                data-testid="lblMaDauSach"
                className={
                  createdTitleId !== null
                    ? "flex h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 text-sm font-semibold text-slate-900 tabular-nums"
                    : "flex h-10 items-center rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 text-xs italic text-slate-500"
                }
              >
                {createdTitleId !== null
                  ? createdTitleId
                  : UI_STRINGS.common.autoAssignedPlaceholder}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="txtTenDauSach" required>{b.bookTitleInputLabel}</Label>
              <Input
                ref={titleInputRef}
                id="txtTenDauSach"
                data-testid="txtTenDauSach"
                type="text"
                maxLength={200}
                autoFocus
                placeholder={b.bookTitleInputPlaceholder}
                disabled={isSaving}
                value={titleInput}
                onChange={(e) => {
                  setTitleInput(e.target.value);
                  clearSavedSnapshotOnEdit();
                }}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cboTheLoai" required>{b.genreSelectLabel}</Label>
              <Select
                id="cboTheLoai"
                data-testid="cboTheLoai"
                disabled={isSaving}
                value={genreIdInput}
                onChange={(e) => {
                  setGenreIdInput(e.target.value);
                  clearSavedSnapshotOnEdit();
                }}
              >
                <option value="">{b.genreSelectPlaceholder}</option>
                {genres.map((genre) => (
                  <option key={genre.id} value={String(genre.id)}>
                    {genre.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {/* Multi-Author Picker (`cboChonTacGia` + `butThemTacGiaVaoDS`) — clean single border layer */}
          <div className="space-y-3 border-t border-slate-100 pt-5">
            <Label htmlFor="cboChonTacGia" required>{b.chooseAuthorLabel}</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <SearchableCombobox
                id="cboChonTacGia"
                data-testid="cboChonTacGia"
                className="flex-1"
                options={authorOptions}
                value={selectedAuthorIdInput}
                placeholder={b.chooseAuthorPlaceholder}
                disabled={isSaving}
                onChange={(nextVal) => {
                  setSelectedAuthorIdInput(nextVal);
                  if (feedback?.type === "error") {
                    setFeedback(null);
                  }
                }}
              />
              <Button
                id="butThemTacGiaVaoDS"
                data-testid="butThemTacGiaVaoDS"
                type="button"
                variant="secondary"
                className="shrink-0"
                disabled={!selectedAuthorIdInput || isSaving}
                title={
                  !selectedAuthorIdInput && !isSaving
                    ? UI_STRINGS.common.disabledReasons.authorSelectRequired
                    : undefined
                }
                onClick={handleAddAuthorToList}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{b.addAuthorToListButton}</span>
              </Button>
              <Button
                id="butThemNhanhTacGia"
                data-testid="butThemNhanhTacGia"
                type="button"
                variant="outline"
                className="shrink-0"
                disabled={isSaving || isCreatingQuickAuthor}
                onClick={() => {
                  setShowQuickAddAuthor((prev) => !prev);
                  setQuickAuthorName("");
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{b.quickAddAuthorButton}</span>
              </Button>
            </div>

            {showQuickAddAuthor ? (
              <div className="flex flex-col gap-2 rounded-xl border border-[#BFE0D4] bg-[#ECF6F2]/45 p-3 sm:flex-row sm:items-center">
                <Input
                  id="txtTenTacGiaNhanh"
                  data-testid="txtTenTacGiaNhanh"
                  type="text"
                  maxLength={100}
                  placeholder={b.quickAddAuthorPlaceholder}
                  className="flex-1 bg-white"
                  disabled={isCreatingQuickAuthor}
                  value={quickAuthorName}
                  onChange={(e) => setQuickAuthorName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleCreateQuickAuthor();
                    }
                  }}
                />
                <div className="flex items-center gap-2">
                  <Button
                    id="butLuuTacGiaNhanh"
                    data-testid="butLuuTacGiaNhanh"
                    type="button"
                    size="sm"
                    disabled={isCreatingQuickAuthor}
                    onClick={() => void handleCreateQuickAuthor()}
                  >
                    <span>
                      {isCreatingQuickAuthor
                        ? b.quickAddAuthorSavingButton
                        : b.quickAddAuthorSaveButton}
                    </span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isCreatingQuickAuthor}
                    onClick={() => {
                      setShowQuickAddAuthor(false);
                      setQuickAuthorName("");
                    }}
                  >
                    {UI_STRINGS.common.cancel}
                  </Button>
                </div>
              </div>
            ) : null}

            {/* Selected Authors List (`tblTacGiaDaChon`) */}
            <div className="pt-2">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                {b.selectedAuthorsTitle}
              </p>
              <div className="table-flush overflow-hidden rounded-xl border border-slate-200/90 bg-white">
                <Table id="tblTacGiaDaChon" data-testid="tblTacGiaDaChon">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-16 text-center">
                        {UI_STRINGS.common.stt}
                      </TableHead>
                      <TableHead>{b.colAuthorName}</TableHead>
                      <TableHead className="w-32 text-right">
                        {UI_STRINGS.common.actions}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedAuthors.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={3}
                          className="py-5 text-center text-xs text-slate-500"
                        >
                          {b.selectedAuthorsEmpty}
                        </TableCell>
                      </TableRow>
                    ) : (
                      selectedAuthors.map((author, idx) => (
                        <TableRow key={author.id}>
                          <TableCell className="text-center tabular-nums text-slate-500">
                            {idx + 1}
                          </TableCell>
                          <TableCell className="font-medium text-slate-900">
                            {author.name}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              id={`butXoaDongTG-${author.id}`}
                              data-testid={`butXoaDongTG-${author.id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isSaving}
                              className="border-red-200/90 text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800"
                              onClick={() => handleRemoveAuthor(author.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{b.removeRowButton}</span>
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-5">
            <Button
              id="butLamMoi"
              data-testid="butLamMoi"
              type="button"
              variant="outline"
              disabled={isSaving}
              onClick={handleResetForm}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>{UI_STRINGS.common.refresh}</span>
            </Button>
            <Button
              id="butLuuDauSach"
              data-testid="butLuuDauSach"
              type="button"
              disabled={
                isSaving ||
                createdTitleId !== null ||
                genresQuery.isLoading ||
                authorsQuery.isLoading ||
                Boolean(initialLoadError)
              }
              title={
                isSaving
                  ? undefined
                  : createdTitleId !== null
                    ? UI_STRINGS.common.disabledReasons.titleAlreadyCreated
                    : genresQuery.isLoading || authorsQuery.isLoading
                      ? UI_STRINGS.common.disabledReasons.loadingMetadata
                      : initialLoadError ?? undefined
              }
              onClick={() => void handleSaveTitle()}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{isSaving ? b.savingTitleButton : b.saveTitleButton}</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Existing Book Titles Reference Table (`tblDanhSachDauSach`) */}
      <Card className="overflow-hidden">
        <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">{b.existingTitlesSectionTitle}</CardTitle>
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <Input
              id="txtLocDauSach"
              data-testid="txtLocDauSach"
              type="text"
              placeholder={b.filterExistingTitlesPlaceholder}
              className="h-8 bg-white pl-8 text-xs"
              value={titleFilter}
              onChange={(e) => setTitleFilter(e.target.value)}
            />
          </div>
        </CardHeader>
        <CardContent className="table-flush p-0">
          <Table id="tblDanhSachDauSach" data-testid="tblDanhSachDauSach">
            <TableHeader>
              <TableRow>
                <TableHead className="w-16 text-center">
                  {UI_STRINGS.common.stt}
                </TableHead>
                <TableHead className="w-28">{b.colTitleId}</TableHead>
                <TableHead>{b.colTitleName}</TableHead>
                <TableHead className="w-28">{b.colGenre}</TableHead>
                <TableHead>{b.colAuthorList}</TableHead>
                <TableHead className="w-40 text-right">
                  {UI_STRINGS.common.actions}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {titlesQuery.isLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-slate-500">
                    {UI_STRINGS.app.loading}
                  </TableCell>
                </TableRow>
              ) : existingTitles.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-slate-500">
                    {b.existingTitlesEmpty}
                  </TableCell>
                </TableRow>
              ) : filteredExistingTitles.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-slate-500">
                    {UI_STRINGS.common.quickFilterEmpty}
                  </TableCell>
                </TableRow>
              ) : (
                filteredExistingTitles.map((title, idx) => {
                  const hasEditions = (title.edition_count ?? 0) > 0;
                  return (
                    <TableRow key={title.id}>
                      <TableCell className="text-center text-xs tabular-nums text-slate-400">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="tabular-nums text-sm font-medium text-slate-700">
                        {title.id}
                      </TableCell>
                      <TableCell className="font-medium text-slate-900">
                        {title.title}
                      </TableCell>
                      <TableCell>{title.genre_name}</TableCell>
                      <TableCell className="text-slate-700">
                        {title.authors.map((a) => a.name).join(", ")}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <div className="inline-flex flex-nowrap items-center justify-end gap-1.5">
                          <Button
                            id={`butSuaDauSach-${title.id}`}
                            data-testid={`butSuaDauSach-${title.id}`}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 px-2.5 text-xs"
                            onClick={() => setEditingTitle(title)}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{UI_STRINGS.common.edit}</span>
                          </Button>
                          <Button
                            id={`butXoaDauSach-${title.id}`}
                            data-testid={`butXoaDauSach-${title.id}`}
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={hasEditions}
                            title={
                              hasEditions ? b.deleteTitleDisabledTooltip : undefined
                            }
                            className="h-8 border-slate-200 px-2.5 text-xs text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:border-slate-200/75 disabled:bg-slate-50 disabled:text-slate-400"
                            onClick={() => setDeletingTitle(title)}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{UI_STRINGS.common.delete}</span>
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

      <EditBookTitleDialog
        titleRecord={editingTitle}
        genres={genres}
        authors={authors}
        onClose={() => setEditingTitle(null)}
        onUpdated={handleTitleUpdated}
        onGone={handleTitleGone}
        onGenreLocked={handleTitleReferenceChanged}
      />

      <DeleteBookTitleDialog
        titleRecord={deletingTitle}
        onClose={() => setDeletingTitle(null)}
        onDeleted={handleTitleDeleted}
        onGone={handleTitleGone}
        onInUse={handleTitleReferenceChanged}
      />
    </div>
  );
}
