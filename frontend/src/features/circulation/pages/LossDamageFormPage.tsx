import { useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, FileWarning, Printer } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  getLossRecordApi,
  type LossBookCondition,
} from "@/features/circulation/api/circulation-api";
import { LossRecordPrintBM9 } from "@/features/circulation/components/CirculationPrintTemplates";
import {
  readReturnFlowState,
  saveReturnFlowState,
  updateDraftLossCondition,
} from "@/features/circulation/lib/return-draft";
import { ApiError } from "@/lib/api-client";
import {
  calculateCompensationVnd,
  diffDaysIso,
  formatCompensationRatePercent,
  formatCurrencyVND,
  formatDateVN,
  parseDateVN,
} from "@/lib/formatters";
import { parsePositiveIntId } from "@/lib/validation";

/**
 * MH15 — Lost / Damaged Book Record Form ("Màn hình Phiếu ghi nhận sách mất, hư hỏng",
 * BM9 exact 9 fields, "QĐ9", Formula 2.11, Tables 5.30–5.31).
 *
 * Dual-mode route:
 * - Pre-save mode: `/circulation/returns/loss-form` (from MH14 draft context)
 * - Post-save mode: `/circulation/loss-records/:recordId` (persisted `PHIEUXULY` & `PHIEUTRA`)
 */
export function LossDamageFormPage() {
  const navigate = useNavigate();
  const { recordId: rawRecordId } = useParams<{ recordId?: string }>();

  const isPostSaveMode = rawRecordId !== undefined;
  const parsedRecordId = isPostSaveMode ? parsePositiveIntId(rawRecordId) : null;

  const c = UI_STRINGS.circulation;
  const b = UI_STRINGS.books;
  const r = UI_STRINGS.readers;
  const cond = UI_STRINGS.returnCondition;

  // Read pre-save draft context synchronously (null in post-save mode or direct URL access).
  const [draftFlow] = useState(() => (isPostSaveMode ? null : readReturnFlowState()));

  const draftTargetLoan = useMemo(() => {
    if (!draftFlow || draftFlow.savedSlip !== null || draftFlow.activeLossCopyId === null) {
      return null;
    }
    const loan = draftFlow.context.active_loans.find(
      (item) => item.copy_id === draftFlow.activeLossCopyId
    );
    const sel = draftFlow.rowSelections[draftFlow.activeLossCopyId];
    if (!loan || !sel?.checked) {
      return null;
    }
    if (sel.condition !== cond.lost && sel.condition !== cond.damaged) {
      return null;
    }
    const returnIso = parseDateVN(draftFlow.returnDateText);
    if (!returnIso || returnIso < loan.borrow_date) {
      return null;
    }
    return {
      loan,
      returnIso,
      initialCondition: sel.condition as LossBookCondition,
      initialDamageRate: sel.damageRate ?? null,
    };
  }, [cond.damaged, cond.lost, draftFlow]);

  const damageLevels = useMemo(
    () => draftFlow?.context.params.damage_levels ?? [],
    [draftFlow?.context.params.damage_levels]
  );

  const [selectedCondition, setSelectedCondition] = useState<LossBookCondition>(
    () => draftTargetLoan?.initialCondition ?? cond.lost
  );
  const [selectedDamageRate, setSelectedDamageRate] = useState<number | null>(() => {
    if (draftTargetLoan?.initialCondition === cond.damaged) {
      return (
        draftTargetLoan.initialDamageRate ??
        (damageLevels.length > 0 ? damageLevels[0].damage_rate : null)
      );
    }
    return null;
  });

  const savedRecordQuery = useQuery({
    queryKey: ["loss-records", parsedRecordId],
    queryFn: () => getLossRecordApi(parsedRecordId!),
    enabled: isPostSaveMode && parsedRecordId !== null,
    retry: false,
  });

  // Redirect to MH14 when post-save `:recordId` does not exist (HTTP 404, Table 5.31 #1).
  useEffect(() => {
    if (
      isPostSaveMode &&
      savedRecordQuery.isError &&
      savedRecordQuery.error instanceof ApiError &&
      savedRecordQuery.error.status === 404
    ) {
      navigate("/circulation/returns/new", { replace: true });
    }
  }, [isPostSaveMode, navigate, savedRecordQuery.error, savedRecordQuery.isError]);

  // Compute projected BM9 values in pre-save mode across the whole MH14 draft.
  const preSaveComputed = useMemo(() => {
    if (!draftFlow || !draftTargetLoan) {
      return null;
    }
    const {
      daily_fine_rate,
      compensation_rate,
      apply_late_fine = true,
      apply_compensation = true,
      damage_levels = [],
    } = draftFlow.context.params;
    const effectiveDailyFine = apply_late_fine ? daily_fine_rate : 0;
    const damageRateMap = new Map(
      damage_levels.map((lvl) => [lvl.damage_rate, lvl.compensation_rate])
    );

    const resolveCompRate = (
      rowCond: string,
      rowDamageRate: number | null | undefined
    ): number => {
      if (!apply_compensation) {
        return 0;
      }
      if (rowCond === cond.lost) {
        return compensation_rate;
      }
      if (rowCond === cond.damaged) {
        if (
          rowDamageRate !== undefined &&
          rowDamageRate !== null &&
          damageRateMap.has(rowDamageRate)
        ) {
          return damageRateMap.get(rowDamageRate)!;
        }
        return compensation_rate;
      }
      return 0;
    };

    const activeCompRate = resolveCompRate(selectedCondition, selectedDamageRate);
    const compAmount = calculateCompensationVnd(
      draftTargetLoan.loan.price,
      activeCompRate
    );

    let totalPeriodFine = 0;
    for (const loan of draftFlow.context.active_loans) {
      const sel = draftFlow.rowSelections[loan.copy_id];
      if (!sel?.checked) {
        continue;
      }
      const rawLate = diffDaysIso(loan.due_date, draftTargetLoan.returnIso);
      const lateDays = rawLate !== null ? Math.max(0, rawLate) : 0;
      totalPeriodFine += lateDays * effectiveDailyFine;

      const isActiveLoan = loan.copy_id === draftTargetLoan.loan.copy_id;
      const rowCond = isActiveLoan ? selectedCondition : sel.condition;
      const rowDamage = isActiveLoan ? selectedDamageRate : sel.damageRate;
      if (rowCond === cond.lost || rowCond === cond.damaged) {
        totalPeriodFine += calculateCompensationVnd(
          loan.price,
          resolveCompRate(rowCond, rowDamage)
        );
      }
    }

    return {
      copyId: draftTargetLoan.loan.copy_id,
      title: draftTargetLoan.loan.title,
      returnDateIso: draftTargetLoan.returnIso,
      readerFullName: draftFlow.context.reader.full_name,
      price: draftTargetLoan.loan.price,
      compRate: activeCompRate,
      damageRate: selectedCondition === cond.damaged ? selectedDamageRate : null,
      compAmount,
      projectedNewDebt: draftFlow.context.reader.total_debt + totalPeriodFine,
    };
  }, [
    cond.damaged,
    cond.lost,
    draftFlow,
    draftTargetLoan,
    selectedCondition,
    selectedDamageRate,
  ]);

  // Missing pre-save draft or invalid `:recordId` -> auto-redirect to MH14 (Table 5.31 #1).
  if (isPostSaveMode && parsedRecordId === null) {
    return <Navigate to="/circulation/returns/new" replace />;
  }
  if (!isPostSaveMode && !draftTargetLoan) {
    return <Navigate to="/circulation/returns/new" replace />;
  }

  const savedRecord = savedRecordQuery.data ?? null;

  const displayData = isPostSaveMode
    ? savedRecord
      ? {
          recordIdText: String(savedRecord.loss_record_id),
          copyId: savedRecord.copy_id,
          title: savedRecord.title,
          returnDateIso: savedRecord.return_date,
          bookCondition: savedRecord.book_condition,
          appliedDamageRate: savedRecord.applied_damage_rate ?? null,
          readerFullName: savedRecord.reader_full_name,
          appliedPrice: savedRecord.applied_price,
          appliedCompRate: savedRecord.applied_comp_rate,
          compensationAmount: savedRecord.compensation_amount,
          newTotalDebt: savedRecord.new_total_debt,
        }
      : null
    : preSaveComputed
      ? {
          recordIdText: c.lossRecordPendingLabel,
          copyId: preSaveComputed.copyId,
          title: preSaveComputed.title,
          returnDateIso: preSaveComputed.returnDateIso,
          bookCondition: selectedCondition,
          appliedDamageRate: preSaveComputed.damageRate,
          readerFullName: preSaveComputed.readerFullName,
          appliedPrice: preSaveComputed.price,
          appliedCompRate: preSaveComputed.compRate,
          compensationAmount: preSaveComputed.compAmount,
          newTotalDebt: preSaveComputed.projectedNewDebt,
        }
      : null;

  function handleConfirmPreSave() {
    if (isPostSaveMode || !draftTargetLoan) {
      return;
    }
    updateDraftLossCondition(
      draftTargetLoan.loan.copy_id,
      selectedCondition,
      selectedCondition === cond.damaged ? selectedDamageRate : null
    );
    navigate("/circulation/returns/new");
  }

  function handleGoBack() {
    // Preserve original MH14 state without applying unconfirmed pre-save edits (Table 5.31 #5).
    const stored = readReturnFlowState();
    if (stored) {
      saveReturnFlowState({ ...stored, activeLossCopyId: null, pendingRestore: true });
    }
    navigate("/circulation/returns/new");
  }

  function handlePrintBM9() {
    if (!isPostSaveMode || !savedRecord) {
      return;
    }
    window.print();
  }

  const loadError =
    isPostSaveMode && savedRecordQuery.isError
      ? savedRecordQuery.error instanceof ApiError
        ? savedRecordQuery.error.message
        : UI_STRINGS.errors.unexpectedError
      : null;

  return (
    <>
      <div className="mx-auto max-w-4xl space-y-6 print:hidden">
        <PageHeader
          icon={<FileWarning className="h-5 w-5" aria-hidden="true" />}
          title={c.lossFormTitle}
          subtitle={c.lossFormSubtitle}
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

        {loadError ? (
          <Alert id="lblThongBao" data-testid="lblThongBao" variant="error">
            {loadError}
          </Alert>
        ) : (
          <Alert variant={isPostSaveMode ? "success" : "warning"}>
            {isPostSaveMode ? c.lossSavedNotice : c.lossDraftNotice}
          </Alert>
        )}

        <Card>
          <CardContent className="space-y-5 pt-6">
            {isPostSaveMode && savedRecordQuery.isLoading ? (
              <p className="py-8 text-center text-sm text-slate-500">
                {UI_STRINGS.app.loading}
              </p>
            ) : displayData ? (
              <>
                {/* Header Row: MaPhieuXuLy & Mode Badge */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 px-4 py-3">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {c.lossRecordIdLabel}
                    </span>
                    <div
                      id="lblMaPhieuXuLy"
                      data-testid="lblMaPhieuXuLy"
                      className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums"
                    >
                      {displayData.recordIdText}
                    </div>
                  </div>
                  <Badge variant={isPostSaveMode ? "available" : "warning"}>
                    {isPostSaveMode ? c.lossModeSavedBadge : c.lossModeDraftBadge}
                  </Badge>
                </div>

                {/* Exact 9 BM9 Fields Grid (Table 2.13 & Table 5.30) */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                  <div className="space-y-1.5 sm:col-span-3">
                    <Label className="text-xs text-slate-500">{b.copyIdLabel}</Label>
                    <div
                      id="lblMaCuonSach"
                      data-testid="lblMaCuonSach"
                      className="flex min-h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 py-2 text-sm font-semibold text-slate-900 tabular-nums"
                    >
                      {displayData.copyId}
                    </div>
                  </div>

                  <div className="space-y-1.5 sm:col-span-6">
                    <Label className="text-xs text-slate-500">{b.colBookTitle}</Label>
                    <div
                      id="lblTenSach"
                      data-testid="lblTenSach"
                      className="flex min-h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 py-2 text-sm font-semibold text-slate-900"
                    >
                      {displayData.title}
                    </div>
                  </div>

                  <div className="space-y-1.5 sm:col-span-3">
                    <Label className="text-xs text-slate-500">{c.returnDateLabel}</Label>
                    <div
                      id="lblNgayTra"
                      data-testid="lblNgayTra"
                      className="flex min-h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 py-2 text-sm font-semibold text-slate-900 tabular-nums"
                    >
                      {formatDateVN(displayData.returnDateIso)}
                    </div>
                  </div>

                  <div className="space-y-1.5 sm:col-span-4">
                    <Label
                      htmlFor="cboTinhTrangSach"
                      className="text-xs text-slate-500"
                      required={!isPostSaveMode}
                    >
                      {c.lossBookConditionLabel}
                    </Label>
                    <Select
                      id="cboTinhTrangSach"
                      data-testid="cboTinhTrangSach"
                      disabled={isPostSaveMode}
                      className="disabled:border-slate-200/85 disabled:bg-slate-50/80 disabled:font-semibold disabled:text-slate-900 disabled:opacity-100"
                      value={displayData.bookCondition}
                      onChange={(e) => {
                        const nextCond = e.target.value as LossBookCondition;
                        setSelectedCondition(nextCond);
                        if (nextCond === cond.damaged) {
                          setSelectedDamageRate((prev) =>
                            prev ?? (damageLevels.length > 0 ? damageLevels[0].damage_rate : null)
                          );
                        } else {
                          setSelectedDamageRate(null);
                        }
                      }}
                    >
                      <option value={cond.lost}>{cond.lost}</option>
                      <option value={cond.damaged}>{cond.damaged}</option>
                    </Select>
                    {!isPostSaveMode &&
                    displayData.bookCondition === cond.damaged &&
                    damageLevels.length > 0 ? (
                      <>
                        <Select
                          id="cboMucHuHong"
                          data-testid="cboMucHuHong"
                          aria-label={c.damageLevelSelectLabel}
                          className="mt-1.5 h-9 border-amber-200/90 bg-amber-50/50 text-xs font-medium text-amber-900"
                          value={String(
                            selectedDamageRate ?? damageLevels[0].damage_rate
                          )}
                          onChange={(e) => setSelectedDamageRate(Number(e.target.value))}
                        >
                          {damageLevels.map((lvl) => (
                            <option key={lvl.id} value={String(lvl.damage_rate)}>
                              {c.damageLevelOptionLabel(
                                lvl.damage_rate,
                                formatCompensationRatePercent(lvl.compensation_rate),
                                lvl.description
                              )}
                            </option>
                          ))}
                        </Select>
                        {(() => {
                          const activeTier = damageLevels.find(
                            (lvl) =>
                              lvl.damage_rate ===
                              (selectedDamageRate ?? damageLevels[0].damage_rate)
                          );
                          const willRetire = activeTier?.retires_book ?? true;
                          return (
                            <p
                              className={
                                willRetire
                                  ? "mt-1 text-xs font-medium text-red-700"
                                  : "mt-1 text-xs font-medium text-[#1B4D3E]"
                              }
                            >
                              {willRetire
                                ? c.returnStatusWillRetire
                                : c.returnStatusWillStayAvailable}
                            </p>
                          );
                        })()}
                      </>
                    ) : !isPostSaveMode && displayData.bookCondition === cond.lost ? (
                      <p className="mt-1 text-xs font-medium text-red-700">
                        {c.returnStatusWillRetire}
                      </p>
                    ) : isPostSaveMode && displayData.appliedDamageRate !== null ? (
                      <p
                        id="lblMucHuHongApDung"
                        data-testid="lblMucHuHongApDung"
                        className="text-xs font-medium text-amber-800"
                      >
                        {c.damageLevelSelectLabel}: {displayData.appliedDamageRate}%
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5 sm:col-span-4">
                    <Label className="text-xs text-slate-500">{r.fullNameLabel}</Label>
                    <div
                      id="lblHoTenDocGia"
                      data-testid="lblHoTenDocGia"
                      className="flex min-h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 py-2 text-sm font-semibold text-slate-900"
                    >
                      {displayData.readerFullName}
                    </div>
                  </div>

                  <div className="space-y-1.5 sm:col-span-4">
                    <Label className="text-xs text-slate-500">
                      {c.lossBookPriceLabel}
                    </Label>
                    <div
                      id="lblTriGia"
                      data-testid="lblTriGia"
                      className="flex min-h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 py-2 text-sm font-semibold text-slate-900 tabular-nums"
                    >
                      {formatCurrencyVND(displayData.appliedPrice)}
                    </div>
                  </div>

                  <div className="space-y-1.5 sm:col-span-4">
                    <Label className="text-xs text-slate-500">
                      {c.lossCompRateLabel}
                    </Label>
                    <div
                      id="lblTiLeBoiThuong"
                      data-testid="lblTiLeBoiThuong"
                      className="flex min-h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 py-2 text-sm font-semibold text-slate-900 tabular-nums"
                    >
                      {formatCompensationRatePercent(displayData.appliedCompRate)}
                    </div>
                  </div>

                  <div className="space-y-1.5 sm:col-span-4">
                    <Label className="text-xs text-slate-500">
                      {c.lossCompAmountLabel}
                    </Label>
                    <div
                      id="lblTienBoiThuong"
                      data-testid="lblTienBoiThuong"
                      className="flex min-h-10 items-center rounded-lg border border-amber-200/90 bg-amber-50/90 px-3.5 py-2 text-sm font-bold text-amber-900 tabular-nums"
                    >
                      {formatCurrencyVND(displayData.compensationAmount)}
                    </div>
                  </div>

                  <div className="space-y-1.5 sm:col-span-4">
                    <Label className="text-xs text-slate-500">
                      {c.lossNewDebtLabel}
                    </Label>
                    <div
                      id="lblTongNoMoi"
                      data-testid="lblTongNoMoi"
                      className={
                        displayData.newTotalDebt > 0
                          ? "flex min-h-10 items-center rounded-lg border border-red-200/90 bg-red-50/80 px-3.5 py-2 text-sm font-bold text-red-700 tabular-nums"
                          : "flex min-h-10 items-center rounded-lg border border-[#BFE0D4] bg-[#ECF6F2]/60 px-3.5 py-2 text-sm font-bold text-[#1B4D3E] tabular-nums"
                      }
                    >
                      {formatCurrencyVND(displayData.newTotalDebt)}
                    </div>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-5">
                  <Button
                    id="butInBM9"
                    data-testid="butInBM9"
                    type="button"
                    variant={isPostSaveMode ? "default" : "outline"}
                    disabled={!isPostSaveMode || !savedRecord}
                    title={
                      !isPostSaveMode || !savedRecord
                        ? UI_STRINGS.common.disabledReasons.bm9PrintNeedsSavedReturn
                        : undefined
                    }
                    onClick={handlePrintBM9}
                  >
                    <Printer className="h-4 w-4" aria-hidden="true" />
                    <span>{c.lossPrintButton}</span>
                  </Button>
                  {!isPostSaveMode ? (
                    <Button
                      id="butXacNhanBM9"
                      data-testid="butXacNhanBM9"
                      type="button"
                      onClick={handleConfirmPreSave}
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>{c.lossConfirmButton}</span>
                    </Button>
                  ) : null}
                </div>
              </>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {/* Browser Print View (BM9 — Lost / Damaged Book Record) */}
      <LossRecordPrintBM9 record={savedRecord} />
    </>
  );
}
