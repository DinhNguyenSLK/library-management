import { useEffect, useMemo, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  deleteBookTitleApi,
  updateBookTitleApi,
  type AuthorRef,
  type BookTitleRecord,
} from "@/features/books/api/books-api";
import type { CatalogItem } from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import { normalizeCollapsedWhitespace } from "@/lib/validation";

interface EditBookTitleDialogProps {
  titleRecord: BookTitleRecord | null;
  genres: readonly CatalogItem[];
  authors: readonly CatalogItem[];
  onClose: () => void;
  onUpdated: (updated: BookTitleRecord) => void;
  onGone: (titleId: number) => void;
  onGenreLocked: (titleId: number) => void;
}

/**
 * Modal form for editing an existing `DAUSACH` record on MH11 without adding a 37th route.
 */
export function EditBookTitleDialog({
  titleRecord,
  genres,
  authors,
  onClose,
  onUpdated,
  onGone,
  onGenreLocked,
}: EditBookTitleDialogProps) {
  const b = UI_STRINGS.books;

  const [editTitle, setEditTitle] = useState("");
  const [editGenreId, setEditGenreId] = useState("");
  const [selectedAuthorIdInput, setSelectedAuthorIdInput] = useState("");
  const [selectedAuthors, setSelectedAuthors] = useState<AuthorRef[]>([]);
  const [genreLocked, setGenreLocked] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [dialogBanner, setDialogBanner] = useState<{
    type: "warning" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!titleRecord) {
      return;
    }
    setEditTitle(titleRecord.title);
    setEditGenreId(String(titleRecord.genre_id));
    setSelectedAuthorIdInput("");
    setSelectedAuthors(titleRecord.authors.map((a) => ({ id: a.id, name: a.name })));
    setGenreLocked(Boolean(titleRecord.has_borrows));
    setIsSaving(false);
    setDialogBanner(null);
  }, [titleRecord]);

  const authorOptions = useMemo(
    () =>
      authors.map((author) => ({
        value: String(author.id),
        label: author.name,
      })),
    [authors]
  );

  function handleAddAuthor() {
    if (!selectedAuthorIdInput) {
      return;
    }
    const authorId = Number(selectedAuthorIdInput);
    const authorObj = authors.find((a) => a.id === authorId);
    if (!authorObj) {
      return;
    }
    if (selectedAuthors.some((a) => a.id === authorObj.id)) {
      setDialogBanner({ type: "error", message: b.authorAlreadyAddedError });
      return;
    }
    setSelectedAuthors((prev) => [...prev, { id: authorObj.id, name: authorObj.name }]);
    setSelectedAuthorIdInput("");
    setDialogBanner(null);
  }

  function handleRemoveAuthor(authorId: number) {
    setSelectedAuthors((prev) => prev.filter((a) => a.id !== authorId));
    setDialogBanner(null);
  }

  async function handleSave() {
    if (!titleRecord || isSaving) {
      return;
    }

    const normalizedTitle = normalizeCollapsedWhitespace(editTitle);
    if (!normalizedTitle || normalizedTitle.length > 200) {
      setDialogBanner({ type: "error", message: b.errors.bookTitleInvalid });
      return;
    }
    if (!editGenreId) {
      setDialogBanner({ type: "error", message: b.errors.genreRequired });
      return;
    }
    if (selectedAuthors.length === 0) {
      setDialogBanner({ type: "error", message: b.errors.authorsRequired });
      return;
    }

    const nextGenreId = Number(editGenreId);
    const nextAuthorIds = [...selectedAuthors.map((a) => a.id)].sort((x, y) => x - y);
    const origAuthorIds = [...titleRecord.authors.map((a) => a.id)].sort((x, y) => x - y);

    const unchanged =
      normalizedTitle === titleRecord.title &&
      nextGenreId === titleRecord.genre_id &&
      nextAuthorIds.length === origAuthorIds.length &&
      nextAuthorIds.every((id, index) => id === origAuthorIds[index]);

    if (unchanged) {
      setDialogBanner({ type: "warning", message: b.editTitleNoChange });
      return;
    }

    setIsSaving(true);
    setDialogBanner(null);

    try {
      const updated = await updateBookTitleApi(titleRecord.id, {
        title: normalizedTitle,
        genre_id: nextGenreId,
        author_ids: selectedAuthors.map((a) => a.id),
      });
      onUpdated(updated);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 404) {
          onGone(titleRecord.id);
          return;
        }
        if (err.status === 409 && err.code === "BOOK_TITLE_GENRE_LOCKED") {
          setGenreLocked(true);
          setEditGenreId(String(titleRecord.genre_id));
          setDialogBanner({ type: "error", message: err.message });
          onGenreLocked(titleRecord.id);
          return;
        }
        setDialogBanner({ type: "error", message: err.message });
      } else {
        setDialogBanner({
          type: "error",
          message: UI_STRINGS.errors.unexpectedError,
        });
      }
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog
      open={titleRecord !== null}
      onOpenChange={(open) => {
        if (!open && !isSaving) {
          onClose();
        }
      }}
    >
      <DialogContent id="dlgSuaDauSach" data-testid="dlgSuaDauSach">
        <DialogHeader>
          <DialogTitle>{b.editTitleModalTitle}</DialogTitle>
          <DialogDescription>{b.editTitleModalDescription}</DialogDescription>
        </DialogHeader>

        {dialogBanner ? (
          <Alert
            id="lblThongBaoSuaDauSach"
            data-testid="lblThongBaoSuaDauSach"
            variant={dialogBanner.type}
          >
            {dialogBanner.message}
          </Alert>
        ) : null}

        {titleRecord ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>{b.bookTitleIdLabel}</Label>
                <div
                  id="lblSuaMaDauSach"
                  data-testid="lblSuaMaDauSach"
                  className="flex h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 text-sm font-semibold text-slate-900 tabular-nums"
                >
                  {titleRecord.id}
                </div>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="txtSuaTenDauSach" required>{b.bookTitleInputLabel}</Label>
                <Input
                  id="txtSuaTenDauSach"
                  data-testid="txtSuaTenDauSach"
                  type="text"
                  maxLength={200}
                  disabled={isSaving}
                  value={editTitle}
                  onChange={(e) => {
                    setEditTitle(e.target.value);
                    setDialogBanner(null);
                  }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cboSuaTheLoai" required>{b.genreSelectLabel}</Label>
              <Select
                id="cboSuaTheLoai"
                data-testid="cboSuaTheLoai"
                disabled={isSaving || genreLocked}
                value={editGenreId}
                onChange={(e) => {
                  setEditGenreId(e.target.value);
                  setDialogBanner(null);
                }}
              >
                <option value="">{b.genreSelectPlaceholder}</option>
                {genres.map((genre) => (
                  <option key={genre.id} value={String(genre.id)}>
                    {genre.name}
                  </option>
                ))}
              </Select>
              {genreLocked ? (
                <p
                  data-testid="lblKhoaTheLoai"
                  className="text-xs text-amber-800"
                >
                  {b.editTitleGenreLockedHint}
                </p>
              ) : null}
            </div>

            <div className="space-y-3 border-t border-slate-100 pt-4">
              <Label htmlFor="cboSuaChonTacGia" required>{b.chooseAuthorLabel}</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <SearchableCombobox
                  id="cboSuaChonTacGia"
                  data-testid="cboSuaChonTacGia"
                  className="flex-1"
                  options={authorOptions}
                  value={selectedAuthorIdInput}
                  placeholder={b.chooseAuthorPlaceholder}
                  disabled={isSaving}
                  onChange={(nextVal) => {
                    setSelectedAuthorIdInput(nextVal);
                    if (dialogBanner?.type === "error") {
                      setDialogBanner(null);
                    }
                  }}
                />
                <Button
                  id="butSuaThemTacGia"
                  data-testid="butSuaThemTacGia"
                  type="button"
                  variant="secondary"
                  className="shrink-0"
                  disabled={!selectedAuthorIdInput || isSaving}
                  title={
                    !selectedAuthorIdInput && !isSaving
                      ? UI_STRINGS.common.disabledReasons.authorSelectRequired
                      : undefined
                  }
                  onClick={handleAddAuthor}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>{b.addAuthorToListButton}</span>
                </Button>
              </div>

              <div className="table-flush overflow-hidden rounded-xl border border-slate-200/90 bg-white">
                <Table id="tblSuaTacGiaDaChon" data-testid="tblSuaTacGiaDaChon">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-14 text-center">
                        {UI_STRINGS.common.stt}
                      </TableHead>
                      <TableHead>{b.colAuthorName}</TableHead>
                      <TableHead className="w-28 text-right">
                        {UI_STRINGS.common.actions}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedAuthors.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={3}
                          className="py-4 text-center text-xs text-slate-500"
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
                              id={`butSuaXoaDongTG-${author.id}`}
                              data-testid={`butSuaXoaDongTG-${author.id}`}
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
        ) : null}

        <DialogFooter>
          <Button
            id="butHuySuaDauSach"
            data-testid="butHuySuaDauSach"
            type="button"
            variant="outline"
            disabled={isSaving}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butLuuSuaDauSach"
            data-testid="butLuuSuaDauSach"
            type="button"
            disabled={isSaving}
            onClick={() => void handleSave()}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>
              {isSaving ? UI_STRINGS.common.saving : UI_STRINGS.common.saveChanges}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface DeleteBookTitleDialogProps {
  titleRecord: BookTitleRecord | null;
  onClose: () => void;
  onDeleted: (titleId: number, message: string) => void;
  onGone: (titleId: number) => void;
  onInUse: (titleId: number) => void;
}

/**
 * Confirmation dialog for hard-deleting an unreferenced `DAUSACH` record on MH11.
 */
export function DeleteBookTitleDialog({
  titleRecord,
  onClose,
  onDeleted,
  onGone,
  onInUse,
}: DeleteBookTitleDialogProps) {
  const b = UI_STRINGS.books;

  const [isDeleting, setIsDeleting] = useState(false);
  const [blockedInUse, setBlockedInUse] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!titleRecord) {
      return;
    }
    setIsDeleting(false);
    setBlockedInUse((titleRecord.edition_count ?? 0) > 0);
    setErrorMessage(null);
  }, [titleRecord]);

  async function handleConfirmDelete() {
    if (!titleRecord || isDeleting || blockedInUse) {
      return;
    }

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const res = await deleteBookTitleApi(titleRecord.id);
      onDeleted(titleRecord.id, res.message || b.deleteTitleSuccessMessage);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 404) {
          onGone(titleRecord.id);
          return;
        }
        if (err.status === 409) {
          setBlockedInUse(true);
          setErrorMessage(err.message);
          onInUse(titleRecord.id);
          return;
        }
        setErrorMessage(err.message);
      } else {
        setErrorMessage(UI_STRINGS.errors.unexpectedError);
      }
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <AlertDialog
      open={titleRecord !== null}
      onOpenChange={(open) => {
        if (!open && !isDeleting) {
          onClose();
        }
      }}
    >
      <AlertDialogContent id="dlgXoaDauSach" data-testid="dlgXoaDauSach">
        <AlertDialogHeader>
          <AlertDialogTitle>{b.deleteTitleModalTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            {b.deleteTitleModalDescription}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {errorMessage ? (
          <Alert
            id="lblThongBaoXoaDauSach"
            data-testid="lblThongBaoXoaDauSach"
            variant="error"
          >
            {errorMessage}
          </Alert>
        ) : null}

        {titleRecord ? (
          <div className="space-y-1 rounded-lg border border-slate-200/90 bg-slate-50/80 p-3.5 text-sm">
            <p className="font-semibold text-slate-900">
              <span className="font-mono text-[#2D7A62] tabular-nums">
                #{titleRecord.id}
              </span>{" "}
              – {titleRecord.title}
            </p>
            <p className="text-xs text-slate-600">
              {b.colGenre}: {titleRecord.genre_name}
            </p>
            <p className="text-xs text-slate-600">
              {b.colAuthorList}: {titleRecord.authors.map((a) => a.name).join(", ")}
            </p>
          </div>
        ) : null}

        <AlertDialogFooter>
          <Button
            id="butHuyXoaDauSach"
            data-testid="butHuyXoaDauSach"
            type="button"
            variant="outline"
            disabled={isDeleting}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butXacNhanXoaDauSach"
            data-testid="butXacNhanXoaDauSach"
            type="button"
            variant="destructive"
            disabled={isDeleting || blockedInUse}
            title={
              blockedInUse && !isDeleting ? b.deleteTitleDisabledTooltip : undefined
            }
            onClick={() => void handleConfirmDelete()}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>
              {isDeleting
                ? UI_STRINGS.common.deleting
                : UI_STRINGS.common.confirmDelete}
            </span>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
