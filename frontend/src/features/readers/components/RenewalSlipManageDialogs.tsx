import { useCallback, useEffect, useMemo, useState } from "react";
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
import { Label } from "@/components/ui/label";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  deleteRenewalSlipApi,
  getRenewalDetailApi,
  updateRenewalSlipApi,
  type RenewalDetailResponse,
  type RenewalSlipResponse,
} from "@/features/readers/api/readers-api";
import { ApiError } from "@/lib/api-client";
import {
  addMonthsClamped,
  calculateCompletedAge,
  formatDateVN,
  getTodayIsoVN,
  parseDateVN,
} from "@/lib/formatters";

interface EditRenewalSlipDialogProps {
  slipId: number | null;
  onClose: () => void;
  onUpdated: (updated: RenewalSlipResponse) => void;
  onConflictRefresh?: () => void;
}

/**
 * Modal for guarded editing of the latest card renewal slip on MH08 (YC2, BM2).
 */
export function EditRenewalSlipDialog({
  slipId,
  onClose,
  onUpdated,
  onConflictRefresh,
}: EditRenewalSlipDialogProps) {
  const r = UI_STRINGS.readers;
  const todayIso = getTodayIsoVN();

  const [detail, setDetail] = useState<RenewalDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [renewalDateText, setRenewalDateText] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [banner, setBanner] = useState<{
    type: "warning" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (slipId === null) {
      setDetail(null);
      setLoadError(null);
      setBanner(null);
      setRenewalDateText("");
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);
    setBanner(null);

    void (async () => {
      try {
        const fetched = await getRenewalDetailApi(slipId);
        if (cancelled) {
          return;
        }
        setDetail(fetched);
        setRenewalDateText(formatDateVN(fetched.renewal_date));
        if (fetched.can_edit === false) {
          setBanner({
            type: "error",
            message: r.editRenewalNotLatestTooltip,
          });
        }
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
  }, [r.editRenewalNotLatestTooltip, slipId]);

  const parsedRenewalIso = parseDateVN(renewalDateText);
  const isDateChanged =
    detail !== null && parsedRenewalIso !== null && parsedRenewalIso !== detail.renewal_date;
  const isEditLocked = detail !== null && detail.can_edit === false;

  const computeExpiryPreview = useCallback(
    (targetDetail: RenewalDetailResponse, dateIso: string | null) => {
      if (!dateIso || dateIso > getTodayIsoVN()) {
        return null;
      }
      if (dateIso === targetDetail.renewal_date) {
        return {
          newExpiryIso: targetDetail.new_expiry_date,
          anchorIso:
            dateIso > targetDetail.old_expiry_date
              ? dateIso
              : targetDetail.old_expiry_date,
          isStacked: dateIso <= targetDetail.old_expiry_date,
          recalculated: false,
        };
      }
      const isStacked = dateIso <= targetDetail.old_expiry_date;
      const anchorIso = isStacked ? targetDetail.old_expiry_date : dateIso;
      const newExpiryIso = addMonthsClamped(
        anchorIso,
        targetDetail.params.card_validity_months
      );
      if (!newExpiryIso) {
        return null;
      }
      return {
        newExpiryIso,
        anchorIso,
        isStacked,
        recalculated: true,
      };
    },
    []
  );

  const preview = useMemo(() => {
    if (!detail) {
      return null;
    }
    return computeExpiryPreview(detail, parsedRenewalIso);
  }, [computeExpiryPreview, detail, parsedRenewalIso]);

  const validateRenewalInput = useCallback(
    (nextText: string, targetDetail: RenewalDetailResponse): string | null => {
      const currentTodayIso = getTodayIsoVN();
      const iso = parseDateVN(nextText);
      if (!nextText.trim() || !iso) {
        return r.errors.renewalDateInvalid;
      }
      if (iso > currentTodayIso) {
        return r.errors.renewalDateFuture;
      }
      if (iso === targetDetail.renewal_date) {
        return null;
      }
      if (iso < targetDetail.card_created_date) {
        return r.errors.renewalDateBeforeCreated(
          formatDateVN(targetDetail.card_created_date)
        );
      }
      if (
        targetDetail.previous_renewal_date &&
        iso < targetDetail.previous_renewal_date
      ) {
        return r.errors.renewalDateBeforePrevious(
          formatDateVN(targetDetail.previous_renewal_date)
        );
      }
      const age = calculateCompletedAge(targetDetail.birth_date, iso);
      if (
        age !== null &&
        (age < targetDetail.params.min_age || age > targetDetail.params.max_age)
      ) {
        return r.errors.ageOutOfRangeRenew(
          targetDetail.params.min_age,
          targetDetail.params.max_age,
          age
        );
      }
      const calc = computeExpiryPreview(targetDetail, iso);
      if (!calc) {
        return r.errors.renewalDateInvalid;
      }
      if (calc.newExpiryIso <= targetDetail.old_expiry_date) {
        return r.errors.renewalDoesNotExtendExpiry(
          formatDateVN(calc.newExpiryIso),
          formatDateVN(targetDetail.old_expiry_date)
        );
      }
      if (
        targetDetail.max_borrow_date &&
        calc.newExpiryIso < targetDetail.max_borrow_date
      ) {
        return r.errors.renewalExpiryBeforeBorrow(
          formatDateVN(calc.newExpiryIso),
          formatDateVN(targetDetail.max_borrow_date)
        );
      }
      return null;
    },
    [computeExpiryPreview, r.errors]
  );

  function handleDateChange(next: string) {
    setRenewalDateText(next);
    if (!detail || isEditLocked) {
      return;
    }
    const errMsg = validateRenewalInput(next, detail);
    setBanner(errMsg ? { type: "error", message: errMsg } : null);
  }

  async function handleSave() {
    if (!detail || isSaving || isEditLocked) {
      return;
    }

    const iso = parseDateVN(renewalDateText);
    if (!renewalDateText.trim() || !iso) {
      setBanner({ type: "error", message: r.errors.renewalDateInvalid });
      return;
    }

    if (iso === detail.renewal_date) {
      setBanner({ type: "warning", message: r.editRenewalNoChangeWarning });
      return;
    }

    const errMsg = validateRenewalInput(renewalDateText, detail);
    if (errMsg) {
      setBanner({ type: "error", message: errMsg });
      return;
    }

    setIsSaving(true);
    setBanner(null);
    try {
      const updated = await updateRenewalSlipApi(detail.id, {
        renewal_date: iso,
      });
      onUpdated(updated);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.code === "RENEWAL_NOT_LATEST") {
        setDetail((prev) =>
          prev
            ? {
                ...prev,
                is_latest: false,
                can_edit: false,
                can_delete: false,
              }
            : prev
        );
        onConflictRefresh?.();
      } else if (
        err instanceof ApiError &&
        err.status === 400 &&
        err.code === "RENEWAL_EXPIRY_BEFORE_BORROW" &&
        typeof err.details.max_borrow_date === "string"
      ) {
        const latestBorrowDate = err.details.max_borrow_date;
        setDetail((prev) =>
          prev
            ? {
                ...prev,
                max_borrow_date: latestBorrowDate,
                can_delete: latestBorrowDate <= prev.old_expiry_date,
              }
            : prev
        );
        onConflictRefresh?.();
      } else if (err instanceof ApiError && err.status === 404) {
        onConflictRefresh?.();
      }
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
        id="dlgSuaPhieuGiaHan"
        data-testid="dlgSuaPhieuGiaHan"
        className="max-w-xl print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {slipId !== null ? r.editRenewalModalTitle(slipId) : ""}
          </DialogTitle>
          <DialogDescription>{r.editRenewalModalDescription}</DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="py-8 text-center text-sm text-slate-500">
            {UI_STRINGS.app.loading}
          </div>
        ) : loadError ? (
          <Alert
            id="lblThongBaoSuaPhieuGiaHan"
            data-testid="lblThongBaoSuaPhieuGiaHan"
            variant="error"
          >
            {loadError}
          </Alert>
        ) : detail ? (
          <div className="space-y-4">
            {banner ? (
              <Alert
                id="lblThongBaoSuaPhieuGiaHan"
                data-testid="lblThongBaoSuaPhieuGiaHan"
                variant={banner.type}
              >
                {banner.message}
              </Alert>
            ) : null}

            {/* Read-only Reader & Historical Context */}
            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 text-sm sm:grid-cols-2">
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.readerFullNameLabel}
                </dt>
                <dd className="mt-1 font-semibold text-slate-900">
                  <span className="font-mono text-[#2D7A62] tabular-nums">
                    #{detail.reader_id}
                  </span>{" "}
                  – {detail.full_name}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.birthDateLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-800 tabular-nums">
                  {formatDateVN(detail.birth_date)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.cardCreatedDateLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-800 tabular-nums">
                  {formatDateVN(detail.card_created_date)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.oldExpiryLabel}
                </dt>
                <dd
                  id="lblNgayHetHanCuSua"
                  data-testid="lblNgayHetHanCuSua"
                  className="mt-1 font-semibold text-slate-900 tabular-nums"
                >
                  {formatDateVN(detail.old_expiry_date)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.editRenewalPreviousLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-700 tabular-nums">
                  {detail.previous_renewal_date
                    ? formatDateVN(detail.previous_renewal_date)
                    : r.editRenewalPreviousNone}
                </dd>
              </div>
            </dl>

            {detail.max_borrow_date ? (
              <Alert variant="info">
                {r.editRenewalBorrowGuardHint(formatDateVN(detail.max_borrow_date))}
              </Alert>
            ) : null}

            {/* Editable Renewal Date & Live New Expiry Preview */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="dtpNgayGiaHanSua" required>
                  {r.renewalDateLabel}
                </Label>
                <DatePickerVN
                  id="dtpNgayGiaHanSua"
                  data-testid="dtpNgayGiaHanSua"
                  disabled={isSaving || isEditLocked}
                  maxIso={todayIso}
                  value={renewalDateText}
                  onChange={handleDateChange}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label>{r.newExpiryLabel}</Label>
                  {isDateChanged && preview?.recalculated ? (
                    <Badge variant="secondary" className="text-[10px]">
                      {r.editRenewalRecalcTag}
                    </Badge>
                  ) : null}
                </div>
                <div
                  id="lblNgayHetHanMoiSua"
                  data-testid="lblNgayHetHanMoiSua"
                  className="flex h-10 items-center rounded-lg border border-[#BFE0D4] bg-[#ECF6F2]/60 px-3.5 text-sm font-semibold text-[#1B4D3E] tabular-nums"
                >
                  {preview ? formatDateVN(preview.newExpiryIso) : "—"}
                </div>
              </div>
            </div>

            {preview ? (
              <p
                id="lblGoiYSuaPhieuGiaHan"
                data-testid="lblGoiYSuaPhieuGiaHan"
                className="rounded-xl border border-[#BFE0D4]/80 bg-[#ECF6F2]/50 px-3.5 py-2.5 text-xs leading-relaxed text-[#1B4D3E]"
              >
                {preview.recalculated
                  ? r.editRenewalRecalcHint(
                      formatDateVN(preview.anchorIso),
                      detail.params.card_validity_months,
                      preview.isStacked
                    )
                  : r.editRenewalPreservedHint}
              </p>
            ) : null}
          </div>
        ) : null}

        <DialogFooter>
          <Button
            id="butDongSuaPhieuGiaHan"
            data-testid="butDongSuaPhieuGiaHan"
            type="button"
            variant="outline"
            disabled={isSaving}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butLuuSuaPhieuGiaHan"
            data-testid="butLuuSuaPhieuGiaHan"
            type="button"
            disabled={
              isLoading || isSaving || !detail || Boolean(loadError) || isEditLocked
            }
            title={
              isSaving || isLoading
                ? undefined
                : loadError
                  ? loadError
                  : isEditLocked
                    ? r.editRenewalNotLatestTooltip
                    : undefined
            }
            onClick={() => void handleSave()}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>
              {isSaving ? r.editRenewalSavingButton : r.editRenewalSaveButton}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface DeleteRenewalSlipDialogProps {
  slip: RenewalSlipResponse | null;
  onClose: () => void;
  onDeleted: (slipId: number, readerId: number, message: string) => void;
  onConflictRefresh?: () => void;
}

/**
 * Confirmation dialog for cancelling the latest card renewal slip on MH08 (YC2).
 */
export function DeleteRenewalSlipDialog({
  slip,
  onClose,
  onDeleted,
  onConflictRefresh,
}: DeleteRenewalSlipDialogProps) {
  const r = UI_STRINGS.readers;
  const [isDeleting, setIsDeleting] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setErrorMsg(null);
    setIsDeleting(false);
    setIsBlocked(false);
  }, [slip]);

  async function handleConfirmDelete() {
    if (!slip || isDeleting || isBlocked) {
      return;
    }
    setIsDeleting(true);
    setErrorMsg(null);
    try {
      const res = await deleteRenewalSlipApi(slip.id);
      onDeleted(slip.id, slip.reader_id, res.message);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
        setIsBlocked(true);
        onConflictRefresh?.();
      }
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
        id="dlgXoaPhieuGiaHan"
        data-testid="dlgXoaPhieuGiaHan"
        className="print:hidden"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {slip ? r.deleteRenewalModalTitle(slip.id) : ""}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {slip
              ? r.deleteRenewalModalDescription(
                  slip.full_name,
                  formatDateVN(slip.old_expiry_date),
                  formatDateVN(slip.new_expiry_date)
                )
              : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {slip ? (
          <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-3.5 text-sm">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.renewalDateLabel}
              </dt>
              <dd className="mt-0.5 font-medium text-slate-900 tabular-nums">
                {formatDateVN(slip.renewal_date)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.oldExpiryLabel}
              </dt>
              <dd className="mt-0.5 font-semibold text-amber-800 tabular-nums">
                {formatDateVN(slip.old_expiry_date)}
              </dd>
            </div>
          </dl>
        ) : null}

        {errorMsg ? (
          <Alert
            id="lblThongBaoXoaPhieuGiaHan"
            data-testid="lblThongBaoXoaPhieuGiaHan"
            variant="error"
          >
            {errorMsg}
          </Alert>
        ) : null}

        <AlertDialogFooter>
          <Button
            id="butHuyXoaPhieuGiaHan"
            data-testid="butHuyXoaPhieuGiaHan"
            type="button"
            variant="outline"
            disabled={isDeleting}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butXacNhanXoaPhieuGiaHan"
            data-testid="butXacNhanXoaPhieuGiaHan"
            type="button"
            variant="destructive"
            disabled={isDeleting || isBlocked}
            title={isBlocked ? (errorMsg ?? undefined) : undefined}
            onClick={() => void handleConfirmDelete()}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>
              {isDeleting
                ? r.deleteRenewalDeletingButton
                : r.deleteRenewalConfirmButton}
            </span>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
