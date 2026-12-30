import { useEffect, useMemo, useRef, useState } from "react";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DatePickerVN } from "@/components/ui/date-picker";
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
  getBookCopyDetailApi,
  type BookCopyLookupItem,
  type BookCopyStatus,
} from "@/features/books/api/books-api";
import { useBookCopyLiveLookup } from "@/features/books/hooks/use-book-copy-live-lookup";
import {
  deleteBorrowSlipApi,
  getBorrowContextApi,
  getBorrowSlipDetailApi,
  updateBorrowSlipApi,
  type BorrowContextResponse,
  type BorrowSlipDetailResponse,
  type BorrowSlipSummary,
} from "@/features/circulation/api/circulation-api";
import { ApiError } from "@/lib/api-client";
import {
  addDaysIso,
  formatDateVN,
  getTodayIsoVN,
  parseDateVN,
} from "@/lib/formatters";
import {
  BOOK_COPY_ID_PREFIXES,
  parsePrefixedPositiveIntId,
} from "@/lib/validation";

interface EditableBorrowCopyRow {
  copy_id: number;
  title: string;
  genre_name: string;
  authors: string[];
}

function getCopyBadgeVariant(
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

interface EditBorrowSlipDialogProps {
  slipId: number | null;
  onClose: () => void;
  onUpdated: (updated: BorrowSlipDetailResponse) => void;
}

/**
 * Modal for editing an existing borrow slip with zero returned copies (MH13, YC6).
 */
export function EditBorrowSlipDialog({
  slipId,
  onClose,
  onUpdated,
}: EditBorrowSlipDialogProps) {
  const c = UI_STRINGS.circulation;
  const b = UI_STRINGS.books;
  const r = UI_STRINGS.readers;

  const [detail, setDetail] = useState<BorrowSlipDetailResponse | null>(null);
  const [borrowContext, setBorrowContext] = useState<BorrowContextResponse | null>(
    null
  );
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [borrowDateText, setBorrowDateText] = useState("");
  const [rows, setRows] = useState<EditableBorrowCopyRow[]>([]);
  const [copyInput, setCopyInput] = useState("");
  const [copySuggestions, setCopySuggestions] = useState<BookCopyLookupItem[]>([]);
  const [isLookingUpCopy, setIsLookingUpCopy] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [banner, setBanner] = useState<{
    type: "warning" | "error";
    message: string;
  } | null>(null);

  const copyInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (slipId === null) {
      setDetail(null);
      setBorrowContext(null);
      setLoadError(null);
      setBanner(null);
      setCopyInput("");
      setCopySuggestions([]);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);
    setBanner(null);
    setCopyInput("");
    setCopySuggestions([]);

    void (async () => {
      try {
        const fetchedDetail = await getBorrowSlipDetailApi(slipId);
        const fetchedContext = await getBorrowContextApi(fetchedDetail.reader_id);
        if (cancelled) {
          return;
        }
        setDetail(fetchedDetail);
        setBorrowContext(fetchedContext);
        setBorrowDateText(formatDateVN(fetchedDetail.borrow_date));
        setRows(
          fetchedDetail.items.map((item) => ({
            copy_id: item.copy_id,
            title: item.title,
            genre_name: item.genre_name,
            authors: item.authors,
          }))
        );
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [slipId]);

  const originalCopyIds = useMemo(
    () => new Set(detail?.items.map((item) => item.copy_id) ?? []),
    [detail]
  );

  const originalByCopyId = useMemo(() => {
    const map = new Map<number, EditableBorrowCopyRow>();
    for (const item of detail?.items ?? []) {
      map.set(item.copy_id, {
        copy_id: item.copy_id,
        title: item.title,
        genre_name: item.genre_name,
        authors: item.authors,
      });
    }
    return map;
  }, [detail]);

  const otherOpenLoansCount = useMemo(() => {
    if (!borrowContext) {
      return 0;
    }
    return borrowContext.active_loans.filter(
      (loan) => !originalCopyIds.has(loan.copy_id)
    ).length;
  }, [borrowContext, originalCopyIds]);

  const maxBooks = borrowContext?.params.max_borrow_books ?? 0;
  const maxDays = borrowContext?.params.max_borrow_days ?? 0;
  const parsedBorrowIso = parseDateVN(borrowDateText);

  const dueDateDisplay = useMemo(() => {
    if (!parsedBorrowIso || maxDays <= 0) {
      return "—";
    }
    const dueIso = addDaysIso(parsedBorrowIso, maxDays);
    return dueIso ? formatDateVN(dueIso) : "—";
  }, [maxDays, parsedBorrowIso]);

  const isQuotaFull = maxBooks > 0 && otherOpenLoansCount + rows.length >= maxBooks;

  const { cancelPendingLookup } = useBookCopyLiveLookup({
    query: copyInput,
    enabled: slipId !== null && !isLoading && !isSaving && detail !== null && !isQuotaFull,
    onResults: setCopySuggestions,
  });

  async function addCopyById(copyId: number) {
    if (rows.some((row) => row.copy_id === copyId)) {
      setBanner({ type: "error", message: c.errors.borrowCopyDuplicate });
      return;
    }
    if (maxBooks > 0 && otherOpenLoansCount + rows.length >= maxBooks) {
      setBanner({ type: "error", message: c.errors.borrowQuotaReached(maxBooks) });
      return;
    }

    // Allow re-adding a copy that originally belonged to this slip before clicking Save.
    const restoredOriginal = originalByCopyId.get(copyId);
    if (restoredOriginal) {
      cancelPendingLookup();
      setRows((prev) => [...prev, restoredOriginal]);
      setCopyInput("");
      setCopySuggestions([]);
      setBanner(null);
      return;
    }

    cancelPendingLookup();
    setIsLookingUpCopy(true);
    setBanner(null);
    try {
      const copyDetail = await getBookCopyDetailApi(copyId);
      if (copyDetail.status !== UI_STRINGS.bookCopyStatus.available) {
        setBanner({
          type: "error",
          message: c.errors.borrowCopyUnavailable(copyDetail.copy_id, copyDetail.status),
        });
        return;
      }
      setRows((prev) => [
        ...prev,
        {
          copy_id: copyDetail.copy_id,
          title: copyDetail.title,
          genre_name: copyDetail.genre_name,
          authors: copyDetail.authors,
        },
      ]);
      setCopyInput("");
      setCopySuggestions([]);
      setTimeout(() => copyInputRef.current?.focus(), 0);
    } catch (err) {
      setBanner({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsLookingUpCopy(false);
    }
  }

  async function handleAddCopyFromInput() {
    const trimmed = copyInput.trim();
    if (!trimmed) {
      return;
    }
    const parsedId = parsePrefixedPositiveIntId(trimmed, BOOK_COPY_ID_PREFIXES);
    if (parsedId !== null) {
      await addCopyById(parsedId);
      return;
    }
    if (copySuggestions.length === 1) {
      await addCopyById(copySuggestions[0].copy_id);
      return;
    }
    setBanner({ type: "error", message: c.errors.borrowCopyIdInvalid });
  }

  function handleRemoveRow(copyId: number) {
    setRows((prev) => prev.filter((row) => row.copy_id !== copyId));
    setBanner(null);
  }

  async function handleSave() {
    if (!detail || isSaving) {
      return;
    }
    if (!parsedBorrowIso) {
      setBanner({ type: "error", message: c.errors.borrowDateInvalid });
      return;
    }
    if (parsedBorrowIso > getTodayIsoVN()) {
      setBanner({ type: "error", message: c.errors.borrowDateFuture });
      return;
    }
    if (rows.length === 0) {
      setBanner({ type: "error", message: c.errors.borrowCopiesRequired });
      return;
    }

    const nextIds = [...rows.map((row) => row.copy_id)].sort((a, bVal) => a - bVal);
    const origIds = [...detail.items.map((item) => item.copy_id)].sort(
      (a, bVal) => a - bVal
    );
    const unchanged =
      parsedBorrowIso === detail.borrow_date &&
      nextIds.length === origIds.length &&
      nextIds.every((id, index) => id === origIds[index]);

    if (unchanged) {
      setBanner({ type: "warning", message: c.editBorrowNoChange });
      return;
    }

    setIsSaving(true);
    setBanner(null);
    try {
      const updated = await updateBorrowSlipApi(detail.borrow_slip_id, {
        borrow_date: parsedBorrowIso,
        copy_ids: rows.map((row) => row.copy_id),
      });
      onUpdated(updated);
    } catch (err) {
      setBanner({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog
      open={slipId !== null}
      onOpenChange={(open) => {
        if (!open && !isSaving) {
          onClose();
        }
      }}
    >
      <DialogContent
        id="dlgSuaPhieuMuon"
        data-testid="dlgSuaPhieuMuon"
        className="max-w-3xl print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {slipId !== null ? c.editBorrowModalTitle(slipId) : ""}
          </DialogTitle>
          <DialogDescription>{c.editBorrowModalDescription}</DialogDescription>
        </DialogHeader>

        {loadError ? (
          <Alert
            id="lblThongBaoSuaPhieuMuon"
            data-testid="lblThongBaoSuaPhieuMuon"
            variant="error"
          >
            {loadError}
          </Alert>
        ) : isLoading || !detail || !borrowContext ? (
          <div className="py-8 text-center text-sm text-slate-500">
            {UI_STRINGS.app.loading}
          </div>
        ) : (
          <div className="min-w-0 space-y-4">
            {banner ? (
              <Alert
                id="lblThongBaoSuaPhieuMuon"
                data-testid="lblThongBaoSuaPhieuMuon"
                variant={banner.type}
              >
                {banner.message}
              </Alert>
            ) : null}

            {/* Reader & Date Metadata */}
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-3">
              <div>
                <Label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.readerFullNameLabel}
                </Label>
                <div className="mt-1.5 text-sm font-semibold text-slate-900">
                  <span className="font-mono text-xs text-[#2D7A62] tabular-nums">
                    #{detail.reader_id}
                  </span>{" "}
                  {detail.full_name}
                </div>
                <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {c.readerExpiryShort}: {formatDateVN(borrowContext.reader.card_expiry_date)}
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="dtpSuaNgayMuon" required>
                  {c.borrowDateLabel}
                </Label>
                <DatePickerVN
                  id="dtpSuaNgayMuon"
                  data-testid="dtpSuaNgayMuon"
                  disabled={isSaving}
                  value={borrowDateText}
                  onChange={(next) => {
                    setBorrowDateText(next);
                    setBanner(null);
                  }}
                />
              </div>

              <div>
                <Label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.dueDateLabel}
                </Label>
                <div
                  id="lblSuaHanTra"
                  data-testid="lblSuaHanTra"
                  className="mt-1.5 flex h-10 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-[#2D7A62] tabular-nums"
                >
                  {dueDateDisplay}
                </div>
              </div>
            </div>

            {/* Quota summary */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                {c.editBorrowQuotaSummary(otherOpenLoansCount, rows.length, maxBooks)}
              </span>
              {isQuotaFull ? (
                <Badge variant="warning">{c.readerQuotaFullBadge}</Badge>
              ) : null}
            </div>

            {/* Add copy input */}
            <div className="space-y-1.5">
              <Label htmlFor="txtSuaMaCuonSachMuon">{c.copyCodeInputLabel}</Label>
              <div className="flex gap-2">
                <Input
                  ref={copyInputRef}
                  id="txtSuaMaCuonSachMuon"
                  data-testid="txtSuaMaCuonSachMuon"
                  type="text"
                  placeholder={c.copyCodeInputPlaceholder}
                  disabled={isSaving || isLookingUpCopy || isQuotaFull}
                  value={copyInput}
                  onChange={(e) => {
                    setCopyInput(e.target.value);
                    setBanner(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleAddCopyFromInput();
                    }
                  }}
                />
                <Button
                  id="butThemSachSuaPhieuMuon"
                  data-testid="butThemSachSuaPhieuMuon"
                  type="button"
                  variant="secondary"
                  disabled={
                    isSaving || isLookingUpCopy || isQuotaFull || !copyInput.trim()
                  }
                  title={
                    isSaving || isLookingUpCopy
                      ? undefined
                      : isQuotaFull
                        ? c.errors.borrowQuotaReached(maxBooks)
                        : !copyInput.trim()
                          ? UI_STRINGS.common.disabledReasons.borrowCopyInputRequired
                          : undefined
                  }
                  onClick={() => void handleAddCopyFromInput()}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>{c.addBookButton}</span>
                </Button>
              </div>

              {copySuggestions.length > 0 ? (
                <ul
                  id="lstGoiYSachSuaPhieuMuon"
                  data-testid="lstGoiYSachSuaPhieuMuon"
                  className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-sm divide-y divide-slate-100"
                >
                  {copySuggestions.map((item) => {
                    const alreadyInList = rows.some(
                      (row) => row.copy_id === item.copy_id
                    );
                    const isRestorable = originalCopyIds.has(item.copy_id);
                    const selectable =
                      !alreadyInList &&
                      (item.status === UI_STRINGS.bookCopyStatus.available ||
                        isRestorable);
                    return (
                      <li key={item.copy_id}>
                        <button
                          type="button"
                          disabled={!selectable}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[#ECF6F2]/70 disabled:cursor-not-allowed disabled:opacity-55"
                          onClick={() => void addCopyById(item.copy_id)}
                        >
                          <div className="min-w-0">
                            <span className="font-mono font-semibold text-[#2D7A62] tabular-nums">
                              #{item.copy_id}
                            </span>{" "}
                            <span className="font-medium text-slate-900">
                              {item.title}
                            </span>
                            <div className="truncate text-[11px] text-slate-500">
                              {item.genre_name} · {item.authors.join(", ")}
                            </div>
                          </div>
                          <div className="shrink-0">
                            {alreadyInList ? (
                              <Badge variant="secondary">{c.copyAlreadyQueuedBadge}</Badge>
                            ) : (
                              <Badge variant={getCopyBadgeVariant(item.status)}>
                                {item.status}
                              </Badge>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>

            {/* Editable Copies Table */}
            <div className="table-flush min-w-0 overflow-hidden rounded-xl border border-slate-200/90 bg-white">
              <Table id="tblSuaSachMuon" data-testid="tblSuaSachMuon">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12 text-center">
                      {UI_STRINGS.common.stt}
                    </TableHead>
                    <TableHead className="w-24">{b.colCopyId}</TableHead>
                    <TableHead>{b.colBookTitle}</TableHead>
                    <TableHead className="w-28 text-center">{b.colGenre}</TableHead>
                    <TableHead className="w-24 text-right">
                      {UI_STRINGS.common.actions}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-6 text-center text-sm text-slate-500"
                      >
                        {c.errors.borrowCopiesRequired}
                      </TableCell>
                    </TableRow>
                  ) : (
                    rows.map((row, idx) => (
                      <TableRow key={row.copy_id}>
                        <TableCell className="text-center text-xs tabular-nums text-slate-400">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="font-mono text-sm font-medium text-slate-700 tabular-nums">
                          {row.copy_id}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-slate-900">{row.title}</div>
                          <div className="text-xs text-slate-500">
                            {row.authors.join(", ")}
                          </div>
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge variant="secondary">{row.genre_name}</Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            id={`butGoSachSuaPhieuMuon-${row.copy_id}`}
                            data-testid={`butGoSachSuaPhieuMuon-${row.copy_id}`}
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isSaving}
                            className="h-7 border-red-200/90 px-2 text-xs text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800"
                            onClick={() => handleRemoveRow(row.copy_id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{c.removeBorrowRowButton}</span>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button
            id="butDongSuaPhieuMuon"
            data-testid="butDongSuaPhieuMuon"
            type="button"
            variant="outline"
            disabled={isSaving}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butLuuSuaPhieuMuon"
            data-testid="butLuuSuaPhieuMuon"
            type="button"
            disabled={isLoading || isSaving || !detail || Boolean(loadError)}
            onClick={() => void handleSave()}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>
              {isSaving ? c.editBorrowSavingButton : c.editBorrowSaveButton}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface DeleteBorrowSlipDialogProps {
  slip: BorrowSlipSummary | null;
  onClose: () => void;
  onDeleted: (slipId: number, message: string) => void;
}

/**
 * Confirmation dialog for cancelling an unreturned borrow slip (MH13, YC6).
 */
export function DeleteBorrowSlipDialog({
  slip,
  onClose,
  onDeleted,
}: DeleteBorrowSlipDialogProps) {
  const c = UI_STRINGS.circulation;
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setErrorMsg(null);
    setIsDeleting(false);
  }, [slip]);

  async function handleConfirmDelete() {
    if (!slip || isDeleting) {
      return;
    }
    setIsDeleting(true);
    setErrorMsg(null);
    try {
      const res = await deleteBorrowSlipApi(slip.borrow_slip_id);
      onDeleted(slip.borrow_slip_id, res.message);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
      );
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <AlertDialog
      open={slip !== null}
      onOpenChange={(open) => {
        if (!open && !isDeleting) {
          onClose();
        }
      }}
    >
      <AlertDialogContent
        id="dlgXoaPhieuMuon"
        data-testid="dlgXoaPhieuMuon"
        className="print:hidden"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {slip ? c.deleteBorrowModalTitle(slip.borrow_slip_id) : ""}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {slip
              ? c.deleteBorrowModalDescription(slip.full_name, slip.total_books)
              : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {errorMsg ? (
          <Alert
            id="lblThongBaoXoaPhieuMuon"
            data-testid="lblThongBaoXoaPhieuMuon"
            variant="error"
          >
            {errorMsg}
          </Alert>
        ) : null}

        <AlertDialogFooter>
          <Button
            id="butHuyXoaPhieuMuon"
            data-testid="butHuyXoaPhieuMuon"
            type="button"
            variant="outline"
            disabled={isDeleting}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butXacNhanXoaPhieuMuon"
            data-testid="butXacNhanXoaPhieuMuon"
            type="button"
            variant="destructive"
            disabled={isDeleting}
            onClick={() => void handleConfirmDelete()}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>
              {isDeleting
                ? c.deleteBorrowDeletingButton
                : c.deleteBorrowConfirmButton}
            </span>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
