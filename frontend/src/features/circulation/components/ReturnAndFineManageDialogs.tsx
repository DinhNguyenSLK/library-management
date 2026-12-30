import { useEffect, useMemo, useState } from "react";
import { Ban, Save, Trash2 } from "lucide-react";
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
import { Checkbox } from "@/components/ui/checkbox";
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
  deleteReturnSlipApi,
  getReturnSlipEditContextApi,
  updateReturnSlipApi,
  voidFineReceiptApi,
  type FineReceiptResponse,
  type ReturnCondition,
  type ReturnEditContextResponse,
  type ReturnSlipResponse,
  type ReturnSlipSummary,
} from "@/features/circulation/api/circulation-api";
import { ApiError } from "@/lib/api-client";
import {
  calculateCompensationVnd,
  diffDaysIso,
  formatCompensationRatePercent,
  formatCurrencyVND,
  formatDateVN,
  getTodayIsoVN,
  parseDateVN,
} from "@/lib/formatters";
import { normalizeCollapsedWhitespace } from "@/lib/validation";

interface EditReturnRowState {
  checked: boolean;
  condition: ReturnCondition;
  damageRate: number | null;
}

interface EditReturnSlipDialogProps {
  slipId: number | null;
  canHandleLostDamaged: boolean;
  onClose: () => void;
  onUpdated: (updated: ReturnSlipResponse) => void;
}

/**
 * Guarded Edit Return Slip modal (MH14, YC7 + optional YC9).
 * Shows both copies currently on the return slip (checked) and other open loans (unchecked),
 * allowing librarians to fix mis-checked copies (e.g., swap B -> A), return date, or condition.
 */
export function EditReturnSlipDialog({
  slipId,
  canHandleLostDamaged,
  onClose,
  onUpdated,
}: EditReturnSlipDialogProps) {
  const c = UI_STRINGS.circulation;
  const b = UI_STRINGS.books;
  const cond = UI_STRINGS.returnCondition;

  const [ctx, setCtx] = useState<ReturnEditContextResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [returnDateText, setReturnDateText] = useState("");
  const [rows, setRows] = useState<Record<number, EditReturnRowState>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [banner, setBanner] = useState<{
    type: "warning" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (slipId === null) {
      setCtx(null);
      setLoadError(null);
      setBanner(null);
      setRows({});
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);
    setBanner(null);

    void (async () => {
      try {
        const fetched = await getReturnSlipEditContextApi(slipId);
        if (cancelled) {
          return;
        }
        setCtx(fetched);
        setReturnDateText(formatDateVN(fetched.return_date));
        const initRows: Record<number, EditReturnRowState> = {};
        for (const item of fetched.items) {
          initRows[item.copy_id] = {
            checked: item.initially_selected,
            condition: item.return_condition,
            damageRate: item.applied_damage_rate ?? null,
          };
        }
        setRows(initRows);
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

  const damageLevels = useMemo(
    () => ctx?.params.damage_levels ?? [],
    [ctx?.params.damage_levels]
  );

  const parsedReturnIso = useMemo(
    () => parseDateVN(returnDateText),
    [returnDateText]
  );

  const liveMetrics = useMemo(() => {
    const map = new Map<
      number,
      { lateDays: number; lateFine: number; compAmount: number }
    >();
    let totalFine = 0;
    if (!ctx) {
      return { map, totalFine, projectedDebt: 0 };
    }
    const {
      daily_fine_rate,
      compensation_rate,
      apply_late_fine = true,
      apply_compensation = true,
    } = ctx.params;
    const effectiveDailyFine = apply_late_fine ? daily_fine_rate : 0;
    const damageRateMap = new Map(
      damageLevels.map((lvl) => [lvl.damage_rate, lvl.compensation_rate])
    );

    for (const item of ctx.items) {
      const sel = rows[item.copy_id];
      if (!sel?.checked) {
        map.set(item.copy_id, { lateDays: 0, lateFine: 0, compAmount: 0 });
        continue;
      }
      const rawLate = parsedReturnIso
        ? diffDaysIso(item.due_date, parsedReturnIso)
        : 0;
      const lateDays = rawLate !== null ? Math.max(0, rawLate) : 0;
      const lateFine = lateDays * effectiveDailyFine;

      let compRate = 0;
      if (apply_compensation) {
        if (sel.condition === cond.lost) {
          compRate = compensation_rate;
        } else if (sel.condition === cond.damaged) {
          compRate =
            sel.damageRate !== null && damageRateMap.has(sel.damageRate)
              ? damageRateMap.get(sel.damageRate)!
              : compensation_rate;
        }
      }
      const compAmount =
        sel.condition === cond.lost || sel.condition === cond.damaged
          ? calculateCompensationVnd(item.price, compRate)
          : 0;

      totalFine += lateFine + compAmount;
      map.set(item.copy_id, { lateDays, lateFine, compAmount });
    }

    return {
      map,
      totalFine,
      projectedDebt: ctx.base_debt_without_slip + totalFine,
    };
  }, [cond.damaged, cond.lost, ctx, damageLevels, parsedReturnIso, rows]);

  function toggleRow(copyId: number, checked: boolean) {
    setRows((prev) => ({
      ...prev,
      [copyId]: checked
        ? {
            checked: true,
            condition: prev[copyId]?.condition ?? cond.normal,
            damageRate: prev[copyId]?.damageRate ?? null,
          }
        : {
            checked: false,
            condition: cond.normal,
            damageRate: null,
          },
    }));
    setBanner(null);
  }

  function changeCondition(copyId: number, nextCond: ReturnCondition) {
    setRows((prev) => {
      const current = prev[copyId];
      if (!current?.checked) {
        return prev;
      }
      const nextDamage =
        nextCond === cond.damaged
          ? current.damageRate ??
            (damageLevels.length > 0 ? damageLevels[0].damage_rate : null)
          : null;
      return {
        ...prev,
        [copyId]: {
          checked: true,
          condition: nextCond,
          damageRate: nextDamage,
        },
      };
    });
    setBanner(null);
  }

  function changeDamageRate(copyId: number, damageRate: number) {
    setRows((prev) => {
      const current = prev[copyId];
      if (!current?.checked || current.condition !== cond.damaged) {
        return prev;
      }
      return {
        ...prev,
        [copyId]: { ...current, damageRate },
      };
    });
    setBanner(null);
  }

  async function handleSave() {
    if (!ctx || !ctx.can_modify || isSaving) {
      return;
    }

    if (!parsedReturnIso) {
      setBanner({ type: "error", message: c.errors.returnDateInvalid });
      return;
    }
    if (parsedReturnIso > getTodayIsoVN()) {
      setBanner({ type: "error", message: c.errors.returnDateFuture });
      return;
    }

    const selectedItems = ctx.items.filter((it) => rows[it.copy_id]?.checked);
    if (selectedItems.length === 0) {
      setBanner({ type: "error", message: c.errors.returnItemsRequired });
      return;
    }

    for (const item of selectedItems) {
      if (parsedReturnIso < item.borrow_date) {
        setBanner({
          type: "error",
          message: c.errors.returnDateBeforeBorrow(
            item.copy_id,
            formatDateVN(item.borrow_date)
          ),
        });
        return;
      }
    }

    const unchanged =
      parsedReturnIso === ctx.return_date &&
      ctx.items.every((item) => {
        const sel = rows[item.copy_id];
        if (Boolean(sel?.checked) !== item.initially_selected) {
          return false;
        }
        if (!item.initially_selected) {
          return true;
        }
        return (
          sel.condition === item.return_condition &&
          (sel.damageRate ?? null) === (item.applied_damage_rate ?? null)
        );
      });
    if (unchanged) {
      setBanner({ type: "warning", message: c.editReturnNoChange });
      return;
    }

    setIsSaving(true);
    setBanner(null);
    try {
      const updated = await updateReturnSlipApi(ctx.return_slip_id, {
        return_date: parsedReturnIso,
        items: selectedItems.map((item) => {
          const sel = rows[item.copy_id]!;
          const dmg =
            sel.condition === cond.damaged && sel.damageRate !== null
              ? sel.damageRate
              : undefined;
          return dmg !== undefined
            ? {
                copy_id: item.copy_id,
                return_condition: sel.condition,
                damage_rate: dmg,
              }
            : { copy_id: item.copy_id, return_condition: sel.condition };
        }),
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
        id="dlgSuaPhieuTra"
        data-testid="dlgSuaPhieuTra"
        className="max-w-5xl print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {slipId !== null ? c.editReturnModalTitle(slipId) : ""}
          </DialogTitle>
          <DialogDescription>{c.editReturnModalDescription}</DialogDescription>
        </DialogHeader>

        {loadError ? (
          <Alert
            id="lblThongBaoSuaPhieuTra"
            data-testid="lblThongBaoSuaPhieuTra"
            variant="error"
          >
            {loadError}
          </Alert>
        ) : isLoading || !ctx ? (
          <div className="py-8 text-center text-sm text-slate-500">
            {UI_STRINGS.app.loading}
          </div>
        ) : (
          <div className="min-w-0 space-y-4">
            {!ctx.can_modify && ctx.lock_reason ? (
              <Alert variant="warning">{ctx.lock_reason}</Alert>
            ) : null}

            {banner ? (
              <Alert
                id="lblThongBaoSuaPhieuTra"
                data-testid="lblThongBaoSuaPhieuTra"
                variant={banner.type}
              >
                {banner.message}
              </Alert>
            ) : null}

            <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-4">
              <div>
                <Label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {UI_STRINGS.readers.readerFullNameLabel}
                </Label>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  <span className="font-mono text-xs text-[#2D7A62] tabular-nums">
                    #{ctx.reader_id}
                  </span>{" "}
                  {ctx.full_name}
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="dtpSuaNgayTra" required>
                  {c.returnDateLabel}
                </Label>
                <DatePickerVN
                  id="dtpSuaNgayTra"
                  data-testid="dtpSuaNgayTra"
                  disabled={!ctx.can_modify || isSaving}
                  value={returnDateText}
                  onChange={(next) => {
                    setReturnDateText(next);
                    setBanner(null);
                  }}
                />
              </div>

              <div>
                <Label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.editReturnNewPeriodFineLabel}
                </Label>
                <div className="mt-1 text-sm font-semibold text-amber-800 tabular-nums">
                  {formatCurrencyVND(liveMetrics.totalFine)}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {c.editReturnBaseDebtLabel}:{" "}
                  {formatCurrencyVND(ctx.base_debt_without_slip)}
                </div>
              </div>

              <div>
                <Label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.editReturnProjectedDebtLabel}
                </Label>
                <div
                  className={
                    liveMetrics.projectedDebt > 0
                      ? "mt-1 text-sm font-bold text-red-700 tabular-nums"
                      : "mt-1 text-sm font-bold text-[#1B4D3E] tabular-nums"
                  }
                >
                  {formatCurrencyVND(liveMetrics.projectedDebt)}
                </div>
              </div>
            </div>

            <div className="table-flush min-w-0 overflow-hidden rounded-xl border border-slate-200/90 bg-white">
              <Table id="tblSuaChiTietPhieuTra" data-testid="tblSuaChiTietPhieuTra">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12 px-2 text-center">
                      {c.colSelectReturn}
                    </TableHead>
                    <TableHead className="w-20 px-2">{b.colCopyId}</TableHead>
                    <TableHead className="min-w-[180px] px-2.5">
                      {b.colBookTitle}
                    </TableHead>
                    <TableHead className="w-24 px-2 text-center">
                      {c.colBorrowDate}
                    </TableHead>
                    <TableHead className="w-48 px-2.5">
                      {c.colReturnCondition}
                    </TableHead>
                    <TableHead className="w-24 px-2 text-right">
                      {c.colLateFine}
                    </TableHead>
                    <TableHead className="w-28 px-2.5 text-right">
                      {c.colCompensation}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ctx.items.map((item) => {
                    const sel = rows[item.copy_id] ?? {
                      checked: false,
                      condition: cond.normal,
                      damageRate: null,
                    };
                    const metrics = liveMetrics.map.get(item.copy_id) ?? {
                      lateDays: 0,
                      lateFine: 0,
                      compAmount: 0,
                    };
                    const activeTier =
                      sel.condition === cond.damaged && damageLevels.length > 0
                        ? damageLevels.find(
                            (lvl) =>
                              lvl.damage_rate ===
                              (sel.damageRate ?? damageLevels[0].damage_rate)
                          )
                        : null;
                    const willRetire =
                      sel.condition === cond.lost ||
                      (sel.condition === cond.damaged &&
                        (activeTier?.retires_book ?? true));

                    return (
                      <TableRow
                        key={item.copy_id}
                        className={sel.checked ? "bg-[#ECF6F2]/55" : undefined}
                      >
                        <TableCell className="px-2 py-2.5 text-center">
                          <div className="flex justify-center">
                            <Checkbox
                              id={`chkSuaTra-${item.copy_id}`}
                              data-testid={`chkSuaTra-${item.copy_id}`}
                              checked={sel.checked}
                              disabled={!ctx.can_modify || isSaving}
                              onChange={(e) =>
                                toggleRow(item.copy_id, e.target.checked)
                              }
                            />
                          </div>
                        </TableCell>
                        <TableCell className="px-2 py-2.5 font-mono text-sm font-medium text-slate-700 tabular-nums">
                          #{item.copy_id}
                        </TableCell>
                        <TableCell className="px-2.5 py-2.5">
                          <div className="font-medium leading-snug text-slate-900">
                            {item.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                            {c.bookPriceSubline(formatCurrencyVND(item.price))}
                            {!item.initially_selected ? (
                              <Badge variant="borrowed" className="ml-1.5 text-[10px]">
                                {c.borrowCopyBorrowingBadge}
                              </Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="px-2 py-2.5 text-center text-xs tabular-nums text-slate-700">
                          <div>{formatDateVN(item.borrow_date)}</div>
                          <div className="text-[11px] text-slate-400">
                            Hạn: {formatDateVN(item.due_date)}
                          </div>
                        </TableCell>
                        <TableCell className="min-w-[184px] px-2.5 py-2.5">
                          <div className="space-y-1.5">
                            <Select
                              id={`cboSuaTinhTrangTra-${item.copy_id}`}
                              data-testid={`cboSuaTinhTrangTra-${item.copy_id}`}
                              className="h-8 min-w-[172px] py-0 pl-2.5 pr-8 text-xs"
                              disabled={!ctx.can_modify || !sel.checked || isSaving}
                              value={sel.condition}
                              onChange={(e) =>
                                changeCondition(
                                  item.copy_id,
                                  e.target.value as ReturnCondition
                                )
                              }
                            >
                              <option value={cond.normal}>{cond.normal}</option>
                              <option
                                value={cond.lost}
                                disabled={!canHandleLostDamaged}
                              >
                                {cond.lost}
                              </option>
                              <option
                                value={cond.damaged}
                                disabled={!canHandleLostDamaged}
                              >
                                {cond.damaged}
                              </option>
                            </Select>
                            {sel.checked &&
                            sel.condition === cond.damaged &&
                            damageLevels.length > 0 ? (
                              <Select
                                id={`cboSuaMucHuHong-${item.copy_id}`}
                                data-testid={`cboSuaMucHuHong-${item.copy_id}`}
                                className="h-8 min-w-[172px] border-amber-200/90 bg-amber-50/50 py-0 pl-2.5 pr-8 text-xs font-medium text-amber-900"
                                disabled={!ctx.can_modify || isSaving}
                                value={String(
                                  sel.damageRate ?? damageLevels[0].damage_rate
                                )}
                                onChange={(e) =>
                                  changeDamageRate(
                                    item.copy_id,
                                    Number(e.target.value)
                                  )
                                }
                              >
                                {damageLevels.map((lvl) => (
                                  <option key={lvl.id} value={String(lvl.damage_rate)}>
                                    {c.damageLevelShortOption(
                                      lvl.damage_rate,
                                      formatCompensationRatePercent(
                                        lvl.compensation_rate
                                      )
                                    )}
                                  </option>
                                ))}
                              </Select>
                            ) : null}
                            {sel.checked && sel.condition !== cond.normal ? (
                              <p
                                className={
                                  willRetire
                                    ? "text-[11px] font-medium text-red-700"
                                    : "text-[11px] font-medium text-[#1B4D3E]"
                                }
                              >
                                {willRetire
                                  ? c.returnStatusWillRetire
                                  : c.returnStatusWillStayAvailable}
                              </p>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="px-2 py-2.5 text-right text-xs tabular-nums text-slate-800">
                          {formatCurrencyVND(metrics.lateFine)}
                        </TableCell>
                        <TableCell className="px-2.5 py-2.5 text-right text-xs tabular-nums text-slate-800">
                          {formatCurrencyVND(metrics.compAmount)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button
            id="butDongSuaPhieuTra"
            data-testid="butDongSuaPhieuTra"
            type="button"
            variant="outline"
            disabled={isSaving}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butLuuSuaPhieuTra"
            data-testid="butLuuSuaPhieuTra"
            type="button"
            disabled={!ctx || !ctx.can_modify || isSaving}
            title={
              ctx && !ctx.can_modify && !isSaving
                ? (ctx.lock_reason ?? UI_STRINGS.common.disabledReasons.returnEditLocked)
                : undefined
            }
            onClick={() => void handleSave()}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>
              {isSaving ? c.editReturnSavingButton : c.editReturnSaveButton}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface DeleteReturnSlipDialogProps {
  slip: ReturnSlipSummary | null;
  onClose: () => void;
  onDeleted: (returnSlipId: number) => void;
}

/**
 * Confirmation modal for undoing/cancelling a return slip (MH14, YC7).
 */
export function DeleteReturnSlipDialog({
  slip,
  onClose,
  onDeleted,
}: DeleteReturnSlipDialogProps) {
  const c = UI_STRINGS.circulation;
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setErrorMessage(null);
    setIsDeleting(false);
  }, [slip]);

  async function handleConfirmDelete() {
    if (!slip || isDeleting) {
      return;
    }
    setIsDeleting(true);
    setErrorMessage(null);
    try {
      await deleteReturnSlipApi(slip.return_slip_id);
      onDeleted(slip.return_slip_id);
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
      open={slip !== null}
      onOpenChange={(open) => {
        if (!open && !isDeleting) {
          onClose();
        }
      }}
    >
      <AlertDialogContent
        id="dlgHuyPhieuTra"
        data-testid="dlgHuyPhieuTra"
        className="print:hidden"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {slip ? c.deleteReturnModalTitle(slip.return_slip_id) : ""}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {slip
              ? c.deleteReturnModalDescription(
                  slip.full_name,
                  slip.total_books,
                  formatCurrencyVND(slip.period_fine_total)
                )
              : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {errorMessage ? (
          <Alert
            id="lblThongBaoHuyPhieuTra"
            data-testid="lblThongBaoHuyPhieuTra"
            variant="error"
          >
            {errorMessage}
          </Alert>
        ) : null}

        <AlertDialogFooter>
          <Button
            id="butBoQuaHuyPhieuTra"
            data-testid="butBoQuaHuyPhieuTra"
            type="button"
            variant="outline"
            disabled={isDeleting}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butXacNhanHuyPhieuTra"
            data-testid="butXacNhanHuyPhieuTra"
            type="button"
            variant="destructive"
            disabled={isDeleting || !slip}
            onClick={() => void handleConfirmDelete()}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>
              {isDeleting
                ? c.deleteReturnDeletingButton
                : c.deleteReturnConfirmButton}
            </span>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface VoidFineReceiptDialogProps {
  receipt: FineReceiptResponse | null;
  onClose: () => void;
  onVoided: (voided: FineReceiptResponse) => void;
}

/**
 * Audit-preserving Void/Reversal dialog for fine receipts (MH16, YC8).
 */
export function VoidFineReceiptDialog({
  receipt,
  onClose,
  onVoided,
}: VoidFineReceiptDialogProps) {
  const c = UI_STRINGS.circulation;
  const [reason, setReason] = useState("");
  const [isVoiding, setIsVoiding] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setReason("");
    setErrorMessage(null);
    setIsVoiding(false);
  }, [receipt]);

  async function handleConfirmVoid() {
    if (!receipt || isVoiding) {
      return;
    }
    const cleaned = normalizeCollapsedWhitespace(reason);
    if (cleaned.length < 3 || cleaned.length > 255) {
      setErrorMessage(c.fineVoidReasonInvalid);
      return;
    }

    setIsVoiding(true);
    setErrorMessage(null);
    try {
      const updated = await voidFineReceiptApi(receipt.fine_receipt_id, {
        reason: cleaned,
      });
      onVoided(updated);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
      );
    } finally {
      setIsVoiding(false);
    }
  }

  return (
    <Dialog
      open={receipt !== null}
      onOpenChange={(open) => {
        if (!open && !isVoiding) {
          onClose();
        }
      }}
    >
      <DialogContent
        id="dlgHuyPhieuThu"
        data-testid="dlgHuyPhieuThu"
        className="max-w-lg print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {receipt ? c.fineVoidModalTitle(receipt.fine_receipt_id) : ""}
          </DialogTitle>
          <DialogDescription>
            {receipt
              ? c.fineVoidModalDescription(
                  receipt.full_name,
                  formatCurrencyVND(receipt.amount_collected)
                )
              : ""}
          </DialogDescription>
        </DialogHeader>

        {errorMessage ? (
          <Alert
            id="lblThongBaoHuyPhieuThu"
            data-testid="lblThongBaoHuyPhieuThu"
            variant="error"
          >
            {errorMessage}
          </Alert>
        ) : null}

        <div className="space-y-2">
          <Label htmlFor="txtLyDoHuyPhieuThu" required>
            {c.fineVoidReasonLabel}
          </Label>
          <Input
            id="txtLyDoHuyPhieuThu"
            data-testid="txtLyDoHuyPhieuThu"
            type="text"
            maxLength={255}
            placeholder={c.fineVoidReasonPlaceholder}
            disabled={isVoiding}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setErrorMessage(null);
            }}
          />
        </div>

        <DialogFooter>
          <Button
            id="butBoQuaHuyPhieuThu"
            data-testid="butBoQuaHuyPhieuThu"
            type="button"
            variant="outline"
            disabled={isVoiding}
            onClick={onClose}
          >
            {UI_STRINGS.common.cancel}
          </Button>
          <Button
            id="butXacNhanHuyPhieuThu"
            data-testid="butXacNhanHuyPhieuThu"
            type="button"
            variant="destructive"
            disabled={isVoiding || !receipt}
            onClick={() => void handleConfirmVoid()}
          >
            <Ban className="h-4 w-4" aria-hidden="true" />
            <span>
              {isVoiding ? c.fineVoidConfirmingButton : c.fineVoidConfirmButton}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
