import { useEffect, useState } from "react";
import { Save, Trash2 } from "lucide-react";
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
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  deleteBookEditionApi,
  updateBookEditionApi,
  type BookEditionInventoryItem,
} from "@/features/books/api/books-api";
import { PublisherAutocompleteInput } from "@/features/books/components/PublisherAutocompleteInput";
import { ApiError } from "@/lib/api-client";
import { formatCurrencyVND, formatDateVN } from "@/lib/formatters";
import {
  normalizeCollapsedWhitespace,
  parsePositiveIntId,
  parsePositiveVndInput,
  preventNonIntegerKeyDown,
} from "@/lib/validation";

interface EditBookEditionDialogProps {
  edition: BookEditionInventoryItem | null;
  allPublishers?: string[];
  preferredPublishers?: string[];
  onClose: () => void;
  onUpdated: (updated: BookEditionInventoryItem) => void;
}

/**
 * Modal for editing published `SACH` edition metadata (publisher, publish_year, price) on MH09.
 */
export function EditBookEditionDialog({
  edition,
  allPublishers = [],
  preferredPublishers = [],
  onClose,
  onUpdated,
}: EditBookEditionDialogProps) {
  const b = UI_STRINGS.books;

  const [publisherInput, setPublisherInput] = useState("");
  const [publishYearInput, setPublishYearInput] = useState("");
  const [priceInput, setPriceInput] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [banner, setBanner] = useState<{
    type: "warning" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!edition) {
      return;
    }
    setPublisherInput(edition.publisher);
    setPublishYearInput(String(edition.publish_year));
    setPriceInput(String(edition.price));
    setIsSaving(false);
    setBanner(null);
  }, [edition]);

  const parsedPricePreview = parsePositiveVndInput(priceInput);

  async function handleSave() {
    if (!edition || isSaving) {
      return;
    }

    const normalizedPublisher = normalizeCollapsedWhitespace(publisherInput);
    if (!normalizedPublisher || normalizedPublisher.length > 100) {
      setBanner({ type: "error", message: b.errors.publisherInvalid });
      return;
    }

    const publishYear = parsePositiveIntId(publishYearInput);
    if (publishYear === null) {
      setBanner({ type: "error", message: b.errors.publishYearInvalid });
      return;
    }

    const price = parsePositiveVndInput(priceInput);
    if (price === null) {
      setBanner({ type: "error", message: b.errors.priceInvalid });
      return;
    }

    const unchanged =
      normalizedPublisher === edition.publisher &&
      publishYear === edition.publish_year &&
      price === edition.price;
    if (unchanged) {
      setBanner({ type: "warning", message: b.editEditionNoChange });
      return;
    }

    setIsSaving(true);
    setBanner(null);
    try {
      const updated = await updateBookEditionApi(edition.edition_id, {
        publisher: normalizedPublisher,
        publish_year: publishYear,
        price,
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
      open={edition !== null}
      onOpenChange={(open) => {
        if (!open && !isSaving) {
          onClose();
        }
      }}
    >
      <DialogContent
        id="dlgSuaAnBan"
        data-testid="dlgSuaAnBan"
        className="max-w-xl print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {edition ? b.editEditionModalTitle(edition.edition_id) : ""}
          </DialogTitle>
          <DialogDescription>{b.editEditionModalDescription}</DialogDescription>
        </DialogHeader>

        {banner ? (
          <Alert
            id="lblThongBaoSuaAnBan"
            data-testid="lblThongBaoSuaAnBan"
            variant={banner.type}
          >
            {banner.message}
          </Alert>
        ) : null}

        {edition ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200/85 bg-slate-50/80 p-3.5 text-sm">
              <div className="font-semibold text-slate-900">{edition.title}</div>
              <div className="mt-0.5 text-xs text-slate-500">
                {edition.genre_name} · {edition.authors.join(", ")}
                {edition.earliest_receipt_date
                  ? ` · ${b.editEditionEarliestReceiptLabel}: ${formatDateVN(
                      edition.earliest_receipt_date
                    )}`
                  : ""}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="txtSuaNhaXuatBan" required>
                {b.publisherLabel}
              </Label>
              <PublisherAutocompleteInput
                id="txtSuaNhaXuatBan"
                data-testid="txtSuaNhaXuatBan"
                maxLength={100}
                disabled={isSaving}
                value={publisherInput}
                preferredPublishers={preferredPublishers}
                allPublishers={allPublishers}
                onChange={(nextVal) => {
                  setPublisherInput(nextVal);
                  setBanner(null);
                }}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="txtSuaNamXuatBan" required>
                  {b.publishYearLabel}
                </Label>
                <Input
                  id="txtSuaNamXuatBan"
                  data-testid="txtSuaNamXuatBan"
                  type="text"
                  inputMode="numeric"
                  className="tabular-nums"
                  disabled={isSaving}
                  value={publishYearInput}
                  onKeyDown={preventNonIntegerKeyDown}
                  onChange={(e) => {
                    setPublishYearInput(e.target.value);
                    setBanner(null);
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="txtSuaTriGia" required>
                  {b.priceLabel}
                </Label>
                <Input
                  id="txtSuaTriGia"
                  data-testid="txtSuaTriGia"
                  type="text"
                  inputMode="numeric"
                  className="tabular-nums"
                  disabled={isSaving}
                  value={priceInput}
                  onKeyDown={preventNonIntegerKeyDown}
                  onChange={(e) => {
                    setPriceInput(e.target.value);
                    setBanner(null);
                  }}
                />
                {parsedPricePreview !== null ? (
                  <p className="text-xs font-medium text-[#2D7A62] tabular-nums">
                    {formatCurrencyVND(parsedPricePreview)}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        <DialogFooter>
          <Button
            id="butDongSuaAnBan"
            data-testid="butDongSuaAnBan"
            type="button"
            variant="outline"
            disabled={isSaving}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butLuuSuaAnBan"
            data-testid="butLuuSuaAnBan"
            type="button"
            disabled={isSaving || !edition}
            onClick={() => void handleSave()}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>
              {isSaving ? b.editEditionSavingButton : b.editEditionSaveButton}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface DeleteBookEditionDialogProps {
  edition: BookEditionInventoryItem | null;
  onClose: () => void;
  onDeleted: (editionId: number) => void;
}

/**
 * Guarded delete confirmation modal for an untouched `SACH` edition on MH09 Tab 2 (YC4).
 */
export function DeleteBookEditionDialog({
  edition,
  onClose,
  onDeleted,
}: DeleteBookEditionDialogProps) {
  const b = UI_STRINGS.books;
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setErrorMessage(null);
    setIsDeleting(false);
  }, [edition]);

  async function handleConfirmDelete() {
    if (!edition || isDeleting) {
      return;
    }
    setIsDeleting(true);
    setErrorMessage(null);
    try {
      await deleteBookEditionApi(edition.edition_id);
      onDeleted(edition.edition_id);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
      );
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <AlertDialog
      open={edition !== null}
      onOpenChange={(open) => {
        if (!open && !isDeleting) {
          onClose();
        }
      }}
    >
      <AlertDialogContent
        id="dlgXoaAnBan"
        data-testid="dlgXoaAnBan"
        className="print:hidden"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {edition ? b.deleteEditionModalTitle(edition.edition_id) : ""}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {edition
              ? b.deleteEditionModalDescription(
                  edition.title,
                  edition.total_copies
                )
              : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {errorMessage ? (
          <Alert
            id="lblThongBaoXoaAnBan"
            data-testid="lblThongBaoXoaAnBan"
            variant="error"
          >
            {errorMessage}
          </Alert>
        ) : null}

        <AlertDialogFooter>
          <Button
            id="butBoQuaXoaAnBan"
            data-testid="butBoQuaXoaAnBan"
            type="button"
            variant="outline"
            disabled={isDeleting}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butXacNhanXoaAnBan"
            data-testid="butXacNhanXoaAnBan"
            type="button"
            variant="destructive"
            disabled={isDeleting || !edition}
            onClick={() => void handleConfirmDelete()}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>
              {isDeleting
                ? b.deleteEditionDeletingButton
                : b.deleteEditionConfirmButton}
            </span>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
