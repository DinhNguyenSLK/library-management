import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, Save, Trash2 } from "lucide-react";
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
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  deleteBookReceiptApi,
  getBookReceiptDetailApi,
  updateBookReceiptApi,
  type BookEditionInventoryItem,
  type BookReceiptRecord,
  type BookReceiptSummary,
} from "@/features/books/api/books-api";
import { PublisherAutocompleteInput } from "@/features/books/components/PublisherAutocompleteInput";
import { ApiError } from "@/lib/api-client";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
  getTodayIsoVN,
  parseDateVN,
} from "@/lib/formatters";
import {
  normalizeCollapsedWhitespace,
  parsePositiveIntId,
  parsePositiveVndInput,
  preventNonIntegerKeyDown,
} from "@/lib/validation";

interface EditBookReceiptDialogProps {
  receiptId: number | null;
  allPublishers?: string[];
  editions?: BookEditionInventoryItem[];
  onClose: () => void;
  onUpdated: (updated: BookReceiptRecord) => void;
}

/**
 * Modal for adjusting book receipt intake date and per-edition quantities (MH12, YC4).
 */
export function EditBookReceiptDialog({
  receiptId,
  allPublishers = [],
  editions = [],
  onClose,
  onUpdated,
}: EditBookReceiptDialogProps) {
  const b = UI_STRINGS.books;

  const [detail, setDetail] = useState<BookReceiptRecord | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [receiptDateText, setReceiptDateText] = useState("");
  const [qtyInputs, setQtyInputs] = useState<Record<number, string>>({});
  const [pubInputs, setPubInputs] = useState<Record<number, string>>({});
  const [yearInputs, setYearInputs] = useState<Record<number, string>>({});
  const [priceInputs, setPriceInputs] = useState<Record<number, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [banner, setBanner] = useState<{
    type: "warning" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (receiptId === null) {
      setDetail(null);
      setLoadError(null);
      setBanner(null);
      setQtyInputs({});
      setPubInputs({});
      setYearInputs({});
      setPriceInputs({});
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);
    setBanner(null);

    void (async () => {
      try {
        const fetched = await getBookReceiptDetailApi(receiptId);
        if (cancelled) {
          return;
        }
        setDetail(fetched);
        setReceiptDateText(formatDateVN(fetched.receipt_date));
        const nextQty: Record<number, string> = {};
        const nextPub: Record<number, string> = {};
        const nextYear: Record<number, string> = {};
        const nextPrice: Record<number, string> = {};
        for (const item of fetched.items) {
          nextQty[item.edition_id] = String(item.quantity);
          nextPub[item.edition_id] = item.publisher;
          nextYear[item.edition_id] = String(item.publish_year);
          nextPrice[item.edition_id] = String(item.price);
        }
        setQtyInputs(nextQty);
        setPubInputs(nextPub);
        setYearInputs(nextYear);
        setPriceInputs(nextPrice);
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
  }, [receiptId]);

  const parsedQuantities = useMemo(() => {
    const map = new Map<number, number | null>();
    if (!detail) {
      return map;
    }
    for (const item of detail.items) {
      const raw = (qtyInputs[item.edition_id] ?? "").trim();
      if (!/^\d+$/.test(raw)) {
        map.set(item.edition_id, null);
      } else {
        const parsed = Number(raw);
        map.set(item.edition_id, Number.isSafeInteger(parsed) ? parsed : null);
      }
    }
    return map;
  }, [detail, qtyInputs]);

  const summaryStats = useMemo(() => {
    if (!detail) {
      return { totalCopies: 0, totalValue: 0, deltaCopies: 0, positiveLineCount: 0 };
    }
    let totalCopies = 0;
    let totalValue = 0;
    let positiveLineCount = 0;
    for (const item of detail.items) {
      const qty = parsedQuantities.get(item.edition_id) ?? 0;
      const effectivePrice =
        parsePositiveVndInput(priceInputs[item.edition_id] ?? "") ?? item.price;
      totalCopies += qty;
      totalValue += qty * effectivePrice;
      if (qty > 0) {
        positiveLineCount += 1;
      }
    }
    return {
      totalCopies,
      totalValue,
      deltaCopies: totalCopies - detail.total_copies_created,
      positiveLineCount,
    };
  }, [detail, parsedQuantities, priceInputs]);

  function setLineQty(editionId: number, nextQty: number) {
    setQtyInputs((prev) => ({
      ...prev,
      [editionId]: String(Math.max(0, nextQty)),
    }));
    setBanner(null);
  }

  async function handleSave() {
    if (!detail || isSaving) {
      return;
    }

    const parsedDate = parseDateVN(receiptDateText);
    if (!parsedDate) {
      setBanner({ type: "error", message: b.errors.receiptDateInvalid });
      return;
    }
    if (parsedDate > getTodayIsoVN()) {
      setBanner({ type: "error", message: b.errors.receiptDateFuture });
      return;
    }

    const itemsPayload: {
      edition_id: number;
      quantity: number;
      publisher?: string;
      publish_year?: number;
      price?: number;
    }[] = [];
    let anyMetaChanged = false;

    for (const item of detail.items) {
      const qty = parsedQuantities.get(item.edition_id);
      const lockedCount = item.locked_copy_count ?? 0;
      if (qty === null || qty === undefined || qty < 0) {
        setBanner({ type: "error", message: b.errors.quantityInvalid });
        return;
      }
      if (qty < lockedCount) {
        setBanner({
          type: "error",
          message: `Ấn bản #${item.edition_id} (${item.title}) đã có ${lockedCount} cuốn sử dụng, số lượng tối thiểu phải là ${lockedCount}`,
        });
        return;
      }

      if (qty === 0) {
        itemsPayload.push({ edition_id: item.edition_id, quantity: 0 });
        continue;
      }

      const normPub = normalizeCollapsedWhitespace(
        pubInputs[item.edition_id] ?? item.publisher
      );
      if (!normPub || normPub.length > 100) {
        setBanner({ type: "error", message: b.errors.publisherInvalid });
        return;
      }
      const parsedYear = parsePositiveIntId(
        yearInputs[item.edition_id] ?? String(item.publish_year)
      );
      if (parsedYear === null) {
        setBanner({ type: "error", message: b.errors.publishYearInvalid });
        return;
      }
      const parsedPrice = parsePositiveVndInput(
        priceInputs[item.edition_id] ?? String(item.price)
      );
      if (parsedPrice === null) {
        setBanner({ type: "error", message: b.errors.priceInvalid });
        return;
      }

      const metaChanged =
        normPub !== item.publisher ||
        parsedYear !== item.publish_year ||
        parsedPrice !== item.price;
      if (metaChanged) {
        anyMetaChanged = true;
      }
      itemsPayload.push(
        metaChanged
          ? {
              edition_id: item.edition_id,
              quantity: qty,
              publisher: normPub,
              publish_year: parsedYear,
              price: parsedPrice,
            }
          : { edition_id: item.edition_id, quantity: qty }
      );
    }

    if (!itemsPayload.some((it) => it.quantity > 0)) {
      setBanner({ type: "error", message: b.errors.receiptLinesRequired });
      return;
    }

    const unchanged =
      parsedDate === detail.receipt_date &&
      !anyMetaChanged &&
      detail.items.every(
        (item) => parsedQuantities.get(item.edition_id) === item.quantity
      );
    if (unchanged) {
      setBanner({ type: "warning", message: b.editReceiptNoChange });
      return;
    }

    setIsSaving(true);
    setBanner(null);
    try {
      const updated = await updateBookReceiptApi(detail.receipt_id, {
        receipt_date: parsedDate,
        items: itemsPayload,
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
      open={receiptId !== null}
      onOpenChange={(open) => {
        if (!open && !isSaving) {
          onClose();
        }
      }}
    >
      <DialogContent
        id="dlgSuaPhieuNhap"
        data-testid="dlgSuaPhieuNhap"
        className="max-w-5xl print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {receiptId !== null ? b.editReceiptModalTitle(receiptId) : ""}
          </DialogTitle>
          <DialogDescription>{b.editReceiptModalDescription}</DialogDescription>
        </DialogHeader>

        {loadError ? (
          <Alert
            id="lblThongBaoSuaPhieuNhap"
            data-testid="lblThongBaoSuaPhieuNhap"
            variant="error"
          >
            {loadError}
          </Alert>
        ) : isLoading || !detail ? (
          <div className="py-8 text-center text-sm text-slate-500">
            {UI_STRINGS.app.loading}
          </div>
        ) : (
          <div className="min-w-0 space-y-4">
            {banner ? (
              <Alert
                id="lblThongBaoSuaPhieuNhap"
                data-testid="lblThongBaoSuaPhieuNhap"
                variant={banner.type}
              >
                {banner.message}
              </Alert>
            ) : null}

            <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-3">
              <div>
                <Label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {b.receiptIdLabel}
                </Label>
                <div className="mt-1.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  #{detail.receipt_id}
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="dtpSuaNgayNhap" required>
                  {b.receiptDateLabel}
                </Label>
                <DatePickerVN
                  id="dtpSuaNgayNhap"
                  data-testid="dtpSuaNgayNhap"
                  disabled={isSaving}
                  value={receiptDateText}
                  onChange={(next) => {
                    setReceiptDateText(next);
                    setBanner(null);
                  }}
                />
              </div>

              <div>
                <Label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {b.colTotalCopies}
                </Label>
                <div className="mt-1.5 flex items-center gap-2 text-sm font-semibold tabular-nums">
                  <span className="text-[#1B4D3E]">
                    {formatIntegerVN(summaryStats.totalCopies)}
                  </span>
                  {summaryStats.deltaCopies !== 0 ? (
                    <Badge
                      variant={
                        summaryStats.deltaCopies > 0 ? "available" : "warning"
                      }
                    >
                      {summaryStats.deltaCopies > 0
                        ? `+${summaryStats.deltaCopies}`
                        : summaryStats.deltaCopies}
                    </Badge>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="table-flush min-w-0 overflow-hidden rounded-xl border border-slate-200/90 bg-white">
              <Table id="tblSuaChiTietPhieuNhap" data-testid="tblSuaChiTietPhieuNhap">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 px-2.5 text-center">
                      {UI_STRINGS.common.stt}
                    </TableHead>
                    <TableHead className="min-w-[160px] px-2.5">
                      {b.colBookTitleMeta}
                    </TableHead>
                    <TableHead className="w-36 px-2">{b.colPublisher}</TableHead>
                    <TableHead className="w-20 px-2 text-center">
                      {b.publishYearShortLabel}
                    </TableHead>
                    <TableHead className="w-28 px-2 text-right">{b.colPrice}</TableHead>
                    <TableHead className="w-20 px-2 text-center">
                      {b.editReceiptColLocked}
                    </TableHead>
                    <TableHead className="w-36 px-2 text-center">
                      {b.colQuantity}
                    </TableHead>
                    <TableHead className="w-28 px-2.5 text-right">
                      {b.colLineTotal}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.items.map((item, idx) => {
                    const lockedCount = item.locked_copy_count ?? 0;
                    const currentVal = parsedQuantities.get(item.edition_id) ?? 0;
                    const minAllowed =
                      lockedCount > 0
                        ? lockedCount
                        : summaryStats.positiveLineCount <= 1 && currentVal > 0
                          ? 1
                          : 0;
                    const effectivePrice =
                      parsePositiveVndInput(priceInputs[item.edition_id] ?? "") ??
                      item.price;
                    const lineTotal = currentVal * effectivePrice;
                    const sharedCount = item.shared_receipt_count ?? 1;

                    return (
                      <TableRow
                        key={item.edition_id}
                        className={currentVal === 0 ? "bg-slate-50/70 opacity-60" : undefined}
                      >
                        <TableCell className="px-2.5 py-2.5 text-center text-xs tabular-nums text-slate-400">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="px-2.5 py-2.5">
                          <div className="font-medium leading-snug text-slate-900">
                            {item.title}
                          </div>
                          <div className="text-xs text-slate-500">
                            #{item.edition_id} · {item.genre_name}
                          </div>
                          {sharedCount > 1 ? (
                            <div className="mt-0.5 text-[10px] font-medium text-amber-700">
                              {b.editReceiptSharedEditionHint(sharedCount)}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="px-2 py-2.5">
                          <PublisherAutocompleteInput
                            id={`txtNXBSuaNhap-${item.edition_id}`}
                            data-testid={`txtNXBSuaNhap-${item.edition_id}`}
                            maxLength={100}
                            disabled={isSaving || currentVal === 0}
                            className="h-8 px-2 text-xs"
                            value={pubInputs[item.edition_id] ?? ""}
                            preferredPublishers={editions
                              .filter((ed) => ed.book_title_id === item.book_title_id)
                              .map((ed) => ed.publisher)}
                            allPublishers={allPublishers}
                            onChange={(nextVal) => {
                              setPubInputs((prev) => ({
                                ...prev,
                                [item.edition_id]: nextVal,
                              }));
                              setBanner(null);
                            }}
                          />
                        </TableCell>
                        <TableCell className="px-2 py-2.5">
                          <Input
                            id={`txtNamXBSuaNhap-${item.edition_id}`}
                            data-testid={`txtNamXBSuaNhap-${item.edition_id}`}
                            type="text"
                            inputMode="numeric"
                            disabled={isSaving || currentVal === 0}
                            className="h-8 px-2 text-center text-xs tabular-nums"
                            value={yearInputs[item.edition_id] ?? ""}
                            onKeyDown={preventNonIntegerKeyDown}
                            onChange={(e) => {
                              setYearInputs((prev) => ({
                                ...prev,
                                [item.edition_id]: e.target.value,
                              }));
                              setBanner(null);
                            }}
                          />
                        </TableCell>
                        <TableCell className="px-2 py-2.5">
                          <Input
                            id={`txtTriGiaSuaNhap-${item.edition_id}`}
                            data-testid={`txtTriGiaSuaNhap-${item.edition_id}`}
                            type="text"
                            inputMode="numeric"
                            disabled={isSaving || currentVal === 0}
                            className="h-8 px-2 text-right text-xs tabular-nums"
                            value={priceInputs[item.edition_id] ?? ""}
                            onKeyDown={preventNonIntegerKeyDown}
                            onChange={(e) => {
                              setPriceInputs((prev) => ({
                                ...prev,
                                [item.edition_id]: e.target.value,
                              }));
                              setBanner(null);
                            }}
                          />
                        </TableCell>
                        <TableCell className="px-2.5 py-2.5 text-center whitespace-nowrap">
                          {lockedCount > 0 ? (
                            <Badge variant="warning">
                              {b.editReceiptLockedCount(lockedCount)}
                            </Badge>
                          ) : (
                            <Badge variant="available">{b.editReceiptLockedNone}</Badge>
                          )}
                        </TableCell>
                        <TableCell className="px-2.5 py-2.5">
                          <div className="flex items-center justify-center gap-1">
                            <Button
                              id={`butGiamSLSuaNhap-${item.edition_id}`}
                              data-testid={`butGiamSLSuaNhap-${item.edition_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 w-8 p-0"
                              disabled={isSaving || currentVal <= minAllowed}
                              title={
                                !isSaving && currentVal <= minAllowed
                                  ? lockedCount > 0
                                    ? UI_STRINGS.common.disabledReasons.receiptQtyMinLocked(
                                        lockedCount
                                      )
                                    : UI_STRINGS.common.disabledReasons.receiptQtyMinOne
                                  : undefined
                              }
                              aria-label={b.decreaseQtyAria}
                              onClick={() =>
                                setLineQty(
                                  item.edition_id,
                                  Math.max(minAllowed, currentVal - 1)
                                )
                              }
                            >
                              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Input
                              id={`txtSLSuaNhap-${item.edition_id}`}
                              data-testid={`txtSLSuaNhap-${item.edition_id}`}
                              type="number"
                              min={lockedCount}
                              step={1}
                              disabled={isSaving}
                              className="h-8 w-16 px-2 text-center text-sm tabular-nums"
                              value={qtyInputs[item.edition_id] ?? ""}
                              onKeyDown={preventNonIntegerKeyDown}
                              onChange={(e) => {
                                setQtyInputs((prev) => ({
                                  ...prev,
                                  [item.edition_id]: e.target.value,
                                }));
                                setBanner(null);
                              }}
                            />
                            <Button
                              id={`butTangSLSuaNhap-${item.edition_id}`}
                              data-testid={`butTangSLSuaNhap-${item.edition_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 w-8 p-0"
                              disabled={isSaving}
                              aria-label={b.increaseQtyAria}
                              onClick={() =>
                                setLineQty(item.edition_id, currentVal + 1)
                              }
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                          {lockedCount > 0 ? (
                            <div className="mt-1 text-center text-[11px] text-amber-700">
                              {b.editReceiptMinQtyHint(lockedCount)}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="px-3 py-2.5 text-right text-xs font-semibold tabular-nums whitespace-nowrap text-slate-900">
                          {formatCurrencyVND(lineTotal)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={6} className="px-3 py-2.5 text-right font-semibold">
                      {b.receiptGrandTotalLabel}:
                    </TableCell>
                    <TableCell className="px-2.5 py-2.5 text-center font-bold tabular-nums text-[#1B4D3E]">
                      {formatIntegerVN(summaryStats.totalCopies)}
                    </TableCell>
                    <TableCell className="px-3 py-2.5 text-right font-bold tabular-nums text-[#1B4D3E] whitespace-nowrap">
                      {formatCurrencyVND(summaryStats.totalValue)}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button
            id="butDongSuaPhieuNhap"
            data-testid="butDongSuaPhieuNhap"
            type="button"
            variant="outline"
            disabled={isSaving}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butLuuSuaPhieuNhap"
            data-testid="butLuuSuaPhieuNhap"
            type="button"
            disabled={isLoading || isSaving || !detail || Boolean(loadError)}
            onClick={() => void handleSave()}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>
              {isSaving ? b.editReceiptSavingButton : b.editReceiptSaveButton}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface DeleteBookReceiptDialogProps {
  receipt: BookReceiptSummary | null;
  onClose: () => void;
  onDeleted: (receiptId: number, message: string) => void;
}

/**
 * Confirmation dialog for cancelling an unused book intake receipt (MH12, YC4).
 */
export function DeleteBookReceiptDialog({
  receipt,
  onClose,
  onDeleted,
}: DeleteBookReceiptDialogProps) {
  const b = UI_STRINGS.books;
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setErrorMsg(null);
    setIsDeleting(false);
  }, [receipt]);

  async function handleConfirmDelete() {
    if (!receipt || isDeleting) {
      return;
    }
    setIsDeleting(true);
    setErrorMsg(null);
    try {
      const res = await deleteBookReceiptApi(receipt.receipt_id);
      onDeleted(receipt.receipt_id, res.message);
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
      open={receipt !== null}
      onOpenChange={(open) => {
        if (!open && !isDeleting) {
          onClose();
        }
      }}
    >
      <AlertDialogContent
        id="dlgXoaPhieuNhap"
        data-testid="dlgXoaPhieuNhap"
        className="print:hidden"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {receipt ? b.deleteReceiptModalTitle(receipt.receipt_id) : ""}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {receipt
              ? b.deleteReceiptModalDescription(
                  formatIntegerVN(receipt.total_copies)
                )
              : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {errorMsg ? (
          <Alert
            id="lblThongBaoXoaPhieuNhap"
            data-testid="lblThongBaoXoaPhieuNhap"
            variant="error"
          >
            {errorMsg}
          </Alert>
        ) : null}

        <AlertDialogFooter>
          <Button
            id="butHuyXoaPhieuNhap"
            data-testid="butHuyXoaPhieuNhap"
            type="button"
            variant="outline"
            disabled={isDeleting}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butXacNhanXoaPhieuNhap"
            data-testid="butXacNhanXoaPhieuNhap"
            type="button"
            variant="destructive"
            disabled={isDeleting}
            onClick={() => void handleConfirmDelete()}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>
              {isDeleting
                ? b.deleteReceiptDeletingButton
                : b.deleteReceiptConfirmButton}
            </span>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
