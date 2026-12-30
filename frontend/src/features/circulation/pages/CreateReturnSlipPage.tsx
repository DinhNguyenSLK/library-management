import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookDown,
  Eye,
  FileWarning,
  Lock,
  Pencil,
  Printer,
  ReceiptText,
  RotateCcw,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePickerVN } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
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
import { BOOK_COPIES_QUERY_KEY } from "@/features/books/api/books-api";
import {
  BORROWS_QUERY_KEY,
  createReturnSlipApi,
  getReturnContextApi,
  getReturnSlipDetailApi,
  listReturnSlipsApi,
  returnDetailQueryKey,
  RETURNS_QUERY_KEY,
  type ReturnCondition,
  type ReturnContextActiveLoan,
  type ReturnContextResponse,
  type ReturnSlipResponse,
  type ReturnSlipSummary,
} from "@/features/circulation/api/circulation-api";
import { ReturnSlipPrintBM7 } from "@/features/circulation/components/CirculationPrintTemplates";
import { ReturnSlipDetailDialog } from "@/features/circulation/components/CirculationSlipDetailDialogs";
import {
  DeleteReturnSlipDialog,
  EditReturnSlipDialog,
} from "@/features/circulation/components/ReturnAndFineManageDialogs";
import {
  clearReturnFlowState,
  readReturnFlowState,
  saveReturnFlowState,
  type ReturnRowSelection,
  type StoredReturnFlowState,
} from "@/features/circulation/lib/return-draft";
import {
  lookupReadersApi,
  READERS_QUERY_KEY,
  type ReaderLookupItem,
} from "@/features/readers/api/readers-api";
import { useReaderLiveLookup } from "@/features/readers/hooks/use-reader-live-lookup";
import { getSettingsApi, SETTINGS_QUERY_KEY } from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import {
  calculateCompensationVnd,
  diffDaysIso,
  formatCompensationRatePercent,
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
  getTodayIsoVN,
  parseDateVN,
} from "@/lib/formatters";
import {
  matchesVietnameseSearch,
  normalizeReaderLookupQuery,
  parsePositiveIntId,
} from "@/lib/validation";

interface ComputedRowMetrics {
  borrowDays: number | null;
  lateDays: number;
  lateFine: number;
  compensationAmount: number;
  lossRecordId: number | null;
}

function buildDefaultSelections(
  loans: ReturnContextActiveLoan[]
): Record<number, ReturnRowSelection> {
  const selections: Record<number, ReturnRowSelection> = {};
  for (const loan of loans) {
    selections[loan.copy_id] = {
      checked: false,
      condition: UI_STRINGS.returnCondition.normal,
    };
  }
  return selections;
}

/**
 * MH14 — Create Return Slip ("Màn hình Lập phiếu trả sách", BM7, "QĐ7", "QĐ9",
 * Formulas 2.5–2.9 & 2.11, Tables 5.28–5.29).
 */
export function CreateReturnSlipPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  const canCollectFines = hasPermission(FUNCTION_IDS.COLLECT_FINES);
  const canHandleLostDamaged = hasPermission(FUNCTION_IDS.HANDLE_LOST_DAMAGED);

  const c = UI_STRINGS.circulation;
  const b = UI_STRINGS.books;
  const r = UI_STRINGS.readers;
  const cond = UI_STRINGS.returnCondition;

  const settingsQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: getSettingsApi,
    retry: false,
  });

  const returnsQuery = useQuery({
    queryKey: RETURNS_QUERY_KEY,
    queryFn: listReturnSlipsApi,
    retry: false,
  });

  const [viewingReturnId, setViewingReturnId] = useState<number | null>(null);
  const [historyFilter, setHistoryFilter] = useState("");

  const returnDetailQuery = useQuery({
    queryKey: returnDetailQueryKey(viewingReturnId ?? 0),
    queryFn: () => getReturnSlipDetailApi(viewingReturnId!),
    enabled: viewingReturnId !== null,
    retry: false,
  });

  // Restore MH14 context when returning from MH15 (Table 5.29 #1).
  // Keep `useState` initializer pure so React 19 `<StrictMode>` double-invocation preserves it;
  // clear storage in `useEffect` once mounted.
  const [restoredFlow] = useState<StoredReturnFlowState | null>(() => {
    const stored = readReturnFlowState();
    if (stored && stored.pendingRestore) {
      return stored;
    }
    return null;
  });

  useEffect(() => {
    if (restoredFlow !== null) {
      clearReturnFlowState();
    }
  }, [restoredFlow]);

  const todayIso = getTodayIsoVN();
  const [searchInput, setSearchInput] = useState(() => restoredFlow?.searchInput ?? "");
  const [suggestions, setSuggestions] = useState<ReaderLookupItem[]>([]);
  const [isLookingUp, setIsLookingUp] = useState(false);

  const [context, setContext] = useState<ReturnContextResponse | null>(
    () => restoredFlow?.context ?? null
  );
  const [returnDateText, setReturnDateText] = useState(
    () => restoredFlow?.returnDateText ?? formatDateVN(todayIso)
  );
  const [rowSelections, setRowSelections] = useState<Record<number, ReturnRowSelection>>(
    () => restoredFlow?.rowSelections ?? {}
  );
  const [savedSlip, setSavedSlip] = useState<ReturnSlipResponse | null>(
    () => restoredFlow?.savedSlip ?? null
  );
  const [editingReturnId, setEditingReturnId] = useState<number | null>(null);
  const [deletingReturnSlip, setDeletingReturnSlip] =
    useState<ReturnSlipSummary | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
    silentToast?: boolean;
  } | null>(() => {
    if (restoredFlow?.savedSlip) {
      const lossIds = restoredFlow.savedSlip.items
        .map((item) => item.loss_record_id)
        .filter((id): id is number => id !== null);
      return {
        type: "success",
        message: c.returnSuccessMessage(restoredFlow.savedSlip.return_slip_id, lossIds),
        silentToast: true,
      };
    }
    return null;
  });

  const lookupInputRef = useRef<HTMLInputElement>(null);

  const isLocked = savedSlip !== null;
  const settings = settingsQuery.data;

  const { cancelPendingLookup } = useReaderLiveLookup({
    query: searchInput,
    enabled: !isLocked && !isSubmitting && context === null,
    onResults: setSuggestions,
  });

  const activeParams = useMemo(() => {
    if (context) {
      return {
        daily_fine_rate: context.params.daily_fine_rate,
        compensation_rate: context.params.compensation_rate,
        apply_late_fine: context.params.apply_late_fine ?? true,
        apply_compensation: context.params.apply_compensation ?? true,
        damage_levels: context.params.damage_levels ?? [],
      };
    }
    if (settings) {
      return {
        daily_fine_rate: settings.MucPhatMoiNgay,
        compensation_rate: settings.TiLeBoiThuong,
        apply_late_fine: settings.ApDungPhatTraTre ?? true,
        apply_compensation: settings.ApDungBoiThuong ?? true,
        damage_levels: [],
      };
    }
    return null;
  }, [context, settings]);

  const damageLevels = useMemo(
    () => activeParams?.damage_levels ?? [],
    [activeParams?.damage_levels]
  );

  const damageCompMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const lvl of damageLevels) {
      map.set(lvl.damage_rate, lvl.compensation_rate);
    }
    return map;
  }, [damageLevels]);

  const settingsError = settingsQuery.isError
    ? settingsQuery.error instanceof ApiError
      ? settingsQuery.error.message
      : UI_STRINGS.errors.unexpectedError
    : null;

  const activeLoans = useMemo(() => context?.active_loans ?? [], [context?.active_loans]);
  const parsedReturnIso = parseDateVN(returnDateText);

  const checkedLoans = useMemo(
    () =>
      activeLoans.filter((loan) => Boolean(rowSelections[loan.copy_id]?.checked)),
    [activeLoans, rowSelections]
  );

  // Validate `dtpNgayTra <= today` and `>= NgayMuon` of every checked loan (Table 5.29 #3.2).
  const returnDateError = useMemo(() => {
    if (isLocked) {
      return null;
    }
    if (!returnDateText.trim() || !parsedReturnIso) {
      return c.errors.returnDateInvalid;
    }
    if (parsedReturnIso > getTodayIsoVN()) {
      return c.errors.returnDateFuture;
    }
    for (const loan of checkedLoans) {
      if (parsedReturnIso < loan.borrow_date) {
        return c.errors.returnDateBeforeBorrow(
          loan.copy_id,
          formatDateVN(loan.borrow_date)
        );
      }
    }
    return null;
  }, [
    c.errors,
    checkedLoans,
    isLocked,
    parsedReturnIso,
    returnDateText,
  ]);

  // Compute live per-row Formulas (2.5)–(2.7), (2.11) or read persisted values after save.
  const rowMetrics = useMemo(() => {
    const map = new Map<number, ComputedRowMetrics>();

    if (savedSlip) {
      const savedByCopy = new Map(savedSlip.items.map((item) => [item.copy_id, item]));
      for (const loan of activeLoans) {
        const savedItem = savedByCopy.get(loan.copy_id);
        if (savedItem) {
          map.set(loan.copy_id, {
            borrowDays: savedItem.borrow_days,
            lateDays: savedItem.late_days,
            lateFine: savedItem.late_fine,
            compensationAmount: savedItem.compensation_amount,
            lossRecordId: savedItem.loss_record_id,
          });
        } else {
          map.set(loan.copy_id, {
            borrowDays: null,
            lateDays: 0,
            lateFine: 0,
            compensationAmount: 0,
            lossRecordId: null,
          });
        }
      }
      return map;
    }

    const effectiveDailyFineRate = activeParams?.apply_late_fine
      ? activeParams.daily_fine_rate
      : 0;
    const applyComp = activeParams?.apply_compensation ?? true;
    const defaultCompRate = applyComp ? (activeParams?.compensation_rate ?? 0) : 0;

    for (const loan of activeLoans) {
      const selection = rowSelections[loan.copy_id];
      if (!selection?.checked || returnDateError !== null || !parsedReturnIso) {
        map.set(loan.copy_id, {
          borrowDays: null,
          lateDays: 0,
          lateFine: 0,
          compensationAmount: 0,
          lossRecordId: null,
        });
        continue;
      }

      const borrowDays = diffDaysIso(loan.borrow_date, parsedReturnIso);
      const rawLateDays = diffDaysIso(loan.due_date, parsedReturnIso);
      const lateDays = rawLateDays !== null ? Math.max(0, rawLateDays) : 0;
      const lateFine = lateDays * effectiveDailyFineRate;
      const isLossOrDamaged =
        selection.condition === cond.lost || selection.condition === cond.damaged;

      let lineCompRate = 0;
      if (selection.condition === cond.lost) {
        lineCompRate = defaultCompRate;
      } else if (selection.condition === cond.damaged) {
        if (!applyComp) {
          lineCompRate = 0;
        } else if (
          selection.damageRate !== undefined &&
          selection.damageRate !== null &&
          damageCompMap.has(selection.damageRate)
        ) {
          lineCompRate = damageCompMap.get(selection.damageRate)!;
        } else {
          lineCompRate = defaultCompRate;
        }
      }

      const compensationAmount = isLossOrDamaged
        ? calculateCompensationVnd(loan.price, lineCompRate)
        : 0;

      map.set(loan.copy_id, {
        borrowDays: borrowDays !== null && borrowDays >= 0 ? borrowDays : null,
        lateDays,
        lateFine,
        compensationAmount,
        lossRecordId: null,
      });
    }
    return map;
  }, [
    activeLoans,
    activeParams,
    cond.damaged,
    cond.lost,
    damageCompMap,
    parsedReturnIso,
    returnDateError,
    rowSelections,
    savedSlip,
  ]);

  // Formula (2.8) & (2.9) totals.
  const currentDebt = context?.reader.total_debt ?? 0;
  const periodFineTotal = useMemo(() => {
    if (savedSlip) {
      return savedSlip.period_fine_total;
    }
    if (returnDateError !== null) {
      return 0;
    }
    let sum = 0;
    for (const metrics of rowMetrics.values()) {
      sum += metrics.lateFine + metrics.compensationAmount;
    }
    return sum;
  }, [returnDateError, rowMetrics, savedSlip]);

  const newTotalDebt = savedSlip
    ? savedSlip.new_total_debt
    : currentDebt + periodFineTotal;

  const canSubmitReturn =
    !isLocked &&
    !isSubmitting &&
    !settingsError &&
    context !== null &&
    checkedLoans.length > 0 &&
    returnDateError === null;

  const canGoToFine =
    savedSlip !== null && savedSlip.new_total_debt > 0 && canCollectFines;

  const loadReaderContext = useCallback(
    async (readerId: number) => {
      cancelPendingLookup();
      setIsLookingUp(true);
      try {
        clearReturnFlowState();
        const fetched = await getReturnContextApi(readerId);
        setContext(fetched);
        setSuggestions([]);
        setSearchInput(`${fetched.reader.id} – ${fetched.reader.full_name}`);
        setRowSelections(buildDefaultSelections(fetched.active_loans));
        setSavedSlip(null);

        if (fetched.active_loans.length === 0) {
          setFeedback({ type: "info", message: c.readerNoActiveLoans });
        } else {
          setFeedback(null);
        }
      } catch (err) {
        setContext(null);
        setSuggestions([]);
        setRowSelections({});
        setSavedSlip(null);
        setFeedback({
          type: "error",
          message:
            err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
        });
      } finally {
        setIsLookingUp(false);
      }
    },
    [c.readerNoActiveLoans, cancelPendingLookup]
  );

  // Auto-load `?readerId=:id` once when navigated from MH04/MH09/MH13 (skip if restoring MH15 draft).
  const initialReaderIdParam = searchParams.get("readerId");
  const appliedReaderParamRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      restoredFlow !== null ||
      !initialReaderIdParam ||
      appliedReaderParamRef.current === initialReaderIdParam
    ) {
      return;
    }
    appliedReaderParamRef.current = initialReaderIdParam;
    const parsedId = parsePositiveIntId(initialReaderIdParam);
    if (parsedId === null) {
      setFeedback({ type: "error", message: r.notFoundMessage });
      return;
    }
    void loadReaderContext(parsedId);
  }, [initialReaderIdParam, loadReaderContext, r.notFoundMessage, restoredFlow]);

  const allLoansChecked =
    activeLoans.length > 0 && checkedLoans.length === activeLoans.length;

  function handleToggleCheckAll(checked: boolean) {
    if (isLocked || isSubmitting || activeLoans.length === 0) {
      return;
    }
    const nextSelections: Record<number, ReturnRowSelection> = {};
    for (const loan of activeLoans) {
      nextSelections[loan.copy_id] = checked
        ? {
            checked: true,
            condition: rowSelections[loan.copy_id]?.condition ?? cond.normal,
          }
        : {
            checked: false,
            condition: cond.normal,
          };
    }
    setRowSelections(nextSelections);
    const errMsg = validateDateAgainstSelections(returnDateText, nextSelections);
    setFeedback(errMsg ? { type: "error", message: errMsg } : null);
  }

  const filteredReturns = useMemo(() => {
    const items = returnsQuery.data?.items ?? [];
    if (!historyFilter.trim()) {
      return items;
    }
    return items.filter((item) =>
      matchesVietnameseSearch(
        `#${item.return_slip_id} #${item.reader_id} ${item.full_name} ${formatDateVN(item.return_date)}`,
        historyFilter
      )
    );
  }, [historyFilter, returnsQuery.data?.items]);

  async function handleLookupReader() {
    if (isLocked || isLookingUp || isSubmitting) {
      return;
    }
    cancelPendingLookup(searchInput);
    const normalizedQuery = normalizeReaderLookupQuery(searchInput);
    if (!normalizedQuery) {
      clearReturnFlowState();
      setContext(null);
      setSuggestions([]);
      setRowSelections({});
      setFeedback({ type: "error", message: c.readerNoMatch });
      return;
    }

    setIsLookingUp(true);
    setFeedback(null);

    try {
      const res = await lookupReadersApi(normalizedQuery);
      if (res.items.length === 0) {
        clearReturnFlowState();
        setContext(null);
        setSuggestions([]);
        setRowSelections({});
        setFeedback({ type: "error", message: c.readerNoMatch });
        return;
      }
      if (res.items.length === 1) {
        await loadReaderContext(res.items[0].id);
        return;
      }
      setContext(null);
      setRowSelections({});
      setSuggestions(res.items);
      setFeedback({ type: "info", message: c.lookupDisambiguateHint });
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsLookingUp(false);
    }
  }

  function validateDateAgainstSelections(
    nextDateText: string,
    nextSelections: Record<number, ReturnRowSelection>
  ): string | null {
    const nextIso = parseDateVN(nextDateText);
    if (!nextDateText.trim() || !nextIso) {
      return c.errors.returnDateInvalid;
    }
    if (nextIso > getTodayIsoVN()) {
      return c.errors.returnDateFuture;
    }
    for (const loan of activeLoans) {
      if (nextSelections[loan.copy_id]?.checked && nextIso < loan.borrow_date) {
        return c.errors.returnDateBeforeBorrow(
          loan.copy_id,
          formatDateVN(loan.borrow_date)
        );
      }
    }
    return null;
  }

  function handleReturnDateChange(nextText: string) {
    setReturnDateText(nextText);
    if (isLocked) {
      return;
    }
    const errMsg = validateDateAgainstSelections(nextText, rowSelections);
    setFeedback(errMsg ? { type: "error", message: errMsg } : null);
  }

  function handleToggleCheck(copyId: number, checked: boolean) {
    if (isLocked || isSubmitting) {
      return;
    }
    const nextSelections: Record<number, ReturnRowSelection> = {
      ...rowSelections,
      [copyId]: checked
        ? {
            checked: true,
            condition: rowSelections[copyId]?.condition ?? cond.normal,
          }
        : {
            checked: false,
            condition: cond.normal,
          },
    };
    setRowSelections(nextSelections);
    const errMsg = validateDateAgainstSelections(returnDateText, nextSelections);
    setFeedback(errMsg ? { type: "error", message: errMsg } : null);
  }

  function handleConditionChange(copyId: number, nextCondition: ReturnCondition) {
    if (isLocked || isSubmitting) {
      return;
    }
    if (
      !canHandleLostDamaged &&
      (nextCondition === cond.lost || nextCondition === cond.damaged)
    ) {
      return;
    }
    const current = rowSelections[copyId];
    if (!current?.checked) {
      return;
    }
    const nextDamageRate =
      nextCondition === cond.damaged
        ? current.damageRate ??
          (damageLevels.length > 0 ? damageLevels[0].damage_rate : null)
        : null;
    const nextSelections: Record<number, ReturnRowSelection> = {
      ...rowSelections,
      [copyId]: {
        checked: true,
        condition: nextCondition,
        damageRate: nextDamageRate,
      },
    };
    setRowSelections(nextSelections);
    const errMsg = validateDateAgainstSelections(returnDateText, nextSelections);
    setFeedback(errMsg ? { type: "error", message: errMsg } : null);
  }

  function handleDamageRateChange(copyId: number, damageRate: number) {
    if (isLocked || isSubmitting) {
      return;
    }
    const current = rowSelections[copyId];
    if (!current?.checked || current.condition !== cond.damaged) {
      return;
    }
    setRowSelections((prev) => ({
      ...prev,
      [copyId]: {
        ...current,
        damageRate,
      },
    }));
  }

  function handleOpenBM9(copyId: number) {
    if (!context) {
      return;
    }
    if (!savedSlip && returnDateError !== null) {
      return;
    }

    saveReturnFlowState({
      searchInput,
      context,
      returnDateText,
      rowSelections,
      savedSlip,
      activeLossCopyId: copyId,
      pendingRestore: true,
    });

    if (savedSlip) {
      const savedItem = savedSlip.items.find((item) => item.copy_id === copyId);
      if (savedItem?.loss_record_id) {
        navigate(`/circulation/loss-records/${savedItem.loss_record_id}`);
      }
      return;
    }

    navigate("/circulation/returns/loss-form");
  }

  async function handleSubmitReturn() {
    if (!canSubmitReturn || !context || !parsedReturnIso) {
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    try {
      const created = await createReturnSlipApi({
        reader_id: context.reader.id,
        return_date: parsedReturnIso,
        items: checkedLoans.map((loan) => {
          const sel = rowSelections[loan.copy_id];
          const condition = sel?.condition ?? cond.normal;
          const damageRate =
            condition === cond.damaged &&
            sel?.damageRate !== undefined &&
            sel?.damageRate !== null
              ? sel.damageRate
              : undefined;
          return damageRate !== undefined
            ? { copy_id: loan.copy_id, return_condition: condition, damage_rate: damageRate }
            : { copy_id: loan.copy_id, return_condition: condition };
        }),
      });

      setSavedSlip(created);
      const lossIds = created.items
        .map((item) => item.loss_record_id)
        .filter((id): id is number => id !== null);
      setFeedback({
        type: "success",
        message: c.returnSuccessMessage(created.return_slip_id, lossIds),
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] }),
        queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: RETURNS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: BORROWS_QUERY_KEY }),
      ]);
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function handlePrintSlip() {
    if (!savedSlip) {
      return;
    }
    window.print();
  }

  function handleGoToFine() {
    if (!canGoToFine || !savedSlip) {
      return;
    }
    clearReturnFlowState();
    navigate(`/circulation/fines/new?readerId=${savedSlip.reader_id}&from=returns`);
  }

  function handleResetForm() {
    clearReturnFlowState();
    const freshToday = formatDateVN(getTodayIsoVN());
    setSearchInput("");
    setSuggestions([]);
    setContext(null);
    setReturnDateText(freshToday);
    setRowSelections({});
    setSavedSlip(null);
    setFeedback(null);
    setTimeout(() => lookupInputRef.current?.focus(), 0);
  }

  function handleGoBack() {
    clearReturnFlowState();
    navigate("/");
  }

  const activeBanner = settingsError
    ? { type: "error" as const, message: settingsError, silentToast: false }
    : feedback;

  return (
    <>
      <div className="space-y-6 print:hidden">
        <PageHeader
          icon={<BookDown className="h-5 w-5" aria-hidden="true" />}
          title={c.returnTitle}
          subtitle={c.returnSubtitle}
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

        {activeParams ? (
          <Alert variant="info">
            <div className="space-y-1">
              <div>
                {c.returnPolicyHint(
                  formatCurrencyVND(
                    activeParams.apply_late_fine ? activeParams.daily_fine_rate : 0
                  ),
                  formatCompensationRatePercent(
                    activeParams.apply_compensation
                      ? activeParams.compensation_rate
                      : 0
                  )
                )}
              </div>
              {!activeParams.apply_late_fine || !activeParams.apply_compensation ? (
                <div className="flex flex-wrap gap-2 text-xs font-medium text-amber-800">
                  {!activeParams.apply_late_fine ? (
                    <span>• {c.returnPolicyDisabledLateFine}</span>
                  ) : null}
                  {!activeParams.apply_compensation ? (
                    <span>• {c.returnPolicyDisabledCompensation}</span>
                  ) : null}
                </div>
              ) : null}
            </div>
          </Alert>
        ) : null}

        {activeBanner ? (
          <Alert
            id="lblThongBao"
            data-testid="lblThongBao"
            variant={activeBanner.type}
            silentToast={activeBanner.silentToast}
          >
            {activeBanner.message}
          </Alert>
        ) : null}

        {/* Return Header & Reader Summary Card */}
        <Card>
          <CardContent className="space-y-5 pt-6">
            <RequiredFieldsLegend />
            {/* Row 1: MaPhieuTra & NgayTra */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{c.returnSlipIdLabel}</Label>
                <div
                  id="lblMaPhieuTra"
                  data-testid="lblMaPhieuTra"
                  className={
                    savedSlip !== null
                      ? "flex h-10 items-center rounded-lg border border-slate-200/85 bg-slate-50/80 px-3.5 text-sm font-semibold text-slate-900 tabular-nums"
                      : "flex h-10 items-center rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 text-xs italic text-slate-500"
                  }
                >
                  {savedSlip !== null
                    ? savedSlip.return_slip_id
                    : UI_STRINGS.common.autoAssignedPlaceholder}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dtpNgayTra" required>{c.returnDateLabel}</Label>
                <DatePickerVN
                  id="dtpNgayTra"
                  data-testid="dtpNgayTra"
                  disabled={isLocked || isSubmitting}
                  maxIso={todayIso}
                  value={returnDateText}
                  onChange={handleReturnDateChange}
                />
              </div>
            </div>

            {/* Row 2: Reader Searchable Lookup (`cboTimDocGia` + `butTimDocGia`) */}
            <div className="space-y-2">
              <Label htmlFor="cboTimDocGia" required>{c.lookupLabel}</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  ref={lookupInputRef}
                  id="cboTimDocGia"
                  data-testid="cboTimDocGia"
                  type="text"
                  maxLength={100}
                  placeholder={c.lookupPlaceholder}
                  disabled={isLocked || isSubmitting}
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    if (context) {
                      setContext(null);
                      setRowSelections({});
                    }
                    setSuggestions([]);
                    if (feedback?.type === "error" || feedback?.type === "info") {
                      setFeedback(null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleLookupReader();
                    } else if (e.key === "Escape") {
                      cancelPendingLookup(searchInput);
                      setSuggestions([]);
                    }
                  }}
                />
                <Button
                  id="butTimDocGia"
                  data-testid="butTimDocGia"
                  type="button"
                  variant="secondary"
                  className="shrink-0"
                  disabled={isLocked || isLookingUp || isSubmitting}
                  onClick={() => void handleLookupReader()}
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <span>{isLookingUp ? c.lookupLoading : c.lookupButton}</span>
                </Button>
              </div>

              {suggestions.length > 0 && !context && !isLocked ? (
                <ul
                  role="listbox"
                  data-testid="lstGoiYDocGia"
                  className="flat-popover max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200/90 bg-white p-1"
                >
                  {suggestions.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        data-testid={`optDocGia-${item.id}`}
                        className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-[#ECF6F2]/75 cursor-pointer"
                        onClick={() => void loadReaderContext(item.id)}
                      >
                        <div className="flex flex-col">
                          <span className="font-medium text-slate-900">
                            <span className="font-mono text-[#2D7A62] tabular-nums">
                              #{item.id}
                            </span>{" "}
                            – {item.full_name}
                          </span>
                          <span className="text-xs text-slate-500 tabular-nums">
                            {formatDateVN(item.birth_date)} · {item.email}
                          </span>
                        </div>
                        <span className="text-xs text-slate-600 tabular-nums">
                          {r.totalDebtLabel}: {formatCurrencyVND(item.total_debt)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            {/* Reader Debt & Period Fine Summary (BM7 fields) */}
            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.readerIdLabel}
                </dt>
                <dd
                  id="lblMaDocGia"
                  data-testid="lblMaDocGia"
                  className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
                >
                  {context ? context.reader.id : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.fullNameLabel}
                </dt>
                <dd
                  id="lblHoTenDocGia"
                  data-testid="lblHoTenDocGia"
                  className="mt-1 text-sm font-semibold text-slate-900"
                >
                  {context ? context.reader.full_name : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.currentDebtLabel}
                </dt>
                <dd
                  id="lblTongNoHienTai"
                  data-testid="lblTongNoHienTai"
                  className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
                >
                  {context ? formatCurrencyVND(currentDebt) : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.periodFineLabel}
                </dt>
                <dd
                  id="lblTienPhatKyNay"
                  data-testid="lblTienPhatKyNay"
                  className="mt-1 text-sm font-semibold text-amber-800 tabular-nums"
                >
                  {formatCurrencyVND(periodFineTotal)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.newTotalDebtLabel}
                </dt>
                <dd
                  id="lblTongNoMoi"
                  data-testid="lblTongNoMoi"
                  className={
                    context && newTotalDebt > 0
                      ? "mt-1 text-sm font-bold text-red-700 tabular-nums"
                      : "mt-1 text-sm font-bold text-[#2D7A62] tabular-nums"
                  }
                >
                  {context ? formatCurrencyVND(newTotalDebt) : "—"}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        {/* Active Loans Table (`tblSachDangMuon`, BM7) */}
        <Card className="overflow-hidden">
          <CardHeader className="border-b border-slate-100 pb-3">
            <CardTitle className="text-base">{c.returnTableTitle}</CardTitle>
          </CardHeader>
          <CardContent className="table-flush p-0">
            <Table id="tblSachDangMuon" data-testid="tblSachDangMuon">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16 px-2 text-center whitespace-normal leading-tight">
                    <div className="flex flex-col items-center gap-1">
                      <span>{c.colSelectReturn}</span>
                      {activeLoans.length > 0 ? (
                        <Checkbox
                          id="chkChonTatCaTra"
                          data-testid="chkChonTatCaTra"
                          checked={allLoansChecked}
                          disabled={isLocked || isSubmitting}
                          aria-label={c.selectAllReturnAria}
                          onChange={(e) => handleToggleCheckAll(e.target.checked)}
                        />
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead className="w-10 px-2 text-center">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead className="w-16 px-2 whitespace-normal leading-tight">
                    {b.colCopyId}
                  </TableHead>
                  <TableHead className="min-w-[180px] px-2.5">{b.colBookTitle}</TableHead>
                  <TableHead className="w-24 px-2 text-center whitespace-normal leading-tight">
                    {c.colBorrowDate}
                  </TableHead>
                  <TableHead className="w-24 px-2 text-center whitespace-normal leading-tight">
                    {c.colDueDate}
                  </TableHead>
                  <TableHead className="w-16 px-2 text-right whitespace-normal leading-tight">
                    {c.colBorrowDays}
                  </TableHead>
                  <TableHead className="w-48 px-2.5">{c.colReturnCondition}</TableHead>
                  <TableHead className="w-24 px-2 text-right whitespace-normal leading-tight">
                    {c.colLateFine}
                  </TableHead>
                  <TableHead className="w-28 px-2 text-right whitespace-normal leading-tight">
                    {c.colCompensation}
                  </TableHead>
                  <TableHead className="w-24 px-2.5 text-right whitespace-nowrap">
                    {UI_STRINGS.common.actions}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {activeLoans.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={11} className="py-8 text-center text-slate-500">
                      {c.returnTableEmpty}
                    </TableCell>
                  </TableRow>
                ) : (
                  activeLoans.map((loan, idx) => {
                    const sel = rowSelections[loan.copy_id] ?? {
                      checked: false,
                      condition: cond.normal,
                    };
                    const metrics = rowMetrics.get(loan.copy_id) ?? {
                      borrowDays: null,
                      lateDays: 0,
                      lateFine: 0,
                      compensationAmount: 0,
                      lossRecordId: null,
                    };
                    const isLossOrDamaged =
                      sel.checked &&
                      (sel.condition === cond.lost || sel.condition === cond.damaged);
                    const bm9Disabled = isLocked
                      ? metrics.lossRecordId === null
                      : returnDateError !== null || isSubmitting;
                    const previewLateDays =
                      !isLocked && parsedReturnIso
                        ? Math.max(0, diffDaysIso(loan.due_date, parsedReturnIso) ?? 0)
                        : metrics.lateDays;
                    const isOverdueRow = previewLateDays > 0;

                    return (
                      <TableRow
                        key={loan.copy_id}
                        data-testid={`rowSachDangMuon-${loan.copy_id}`}
                        className={
                          sel.checked
                            ? "bg-[#ECF6F2]/55"
                            : isOverdueRow
                              ? "bg-red-50/40"
                              : undefined
                        }
                      >
                        <TableCell className="px-2 py-3 text-center">
                          <div className="flex justify-center">
                            <Checkbox
                              id={`chkChonTra-${loan.copy_id}`}
                              data-testid={`chkChonTra-${loan.copy_id}`}
                              checked={sel.checked}
                              disabled={isLocked || isSubmitting}
                              aria-label={`${c.colSelectReturn} ${loan.copy_id}`}
                              onChange={(e) =>
                                handleToggleCheck(loan.copy_id, e.target.checked)
                              }
                            />
                          </div>
                        </TableCell>
                        <TableCell className="px-2 py-3 text-center text-xs tabular-nums text-slate-400">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="px-2 py-3 text-sm font-medium text-slate-700 tabular-nums whitespace-nowrap">
                          {loan.copy_id}
                        </TableCell>
                        <TableCell className="min-w-[180px] px-2.5 py-3">
                          <div className="font-medium leading-snug text-slate-900">
                            {loan.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                            {c.bookPriceSubline(formatCurrencyVND(loan.price))}
                          </div>
                        </TableCell>
                        <TableCell className="px-2 py-3 text-center text-xs tabular-nums whitespace-nowrap text-slate-700">
                          {formatDateVN(loan.borrow_date)}
                        </TableCell>
                        <TableCell className="px-2 py-3 text-center text-xs tabular-nums whitespace-nowrap">
                          <div
                            className={
                              isOverdueRow
                                ? "font-semibold text-red-700"
                                : "text-slate-700"
                            }
                          >
                            {formatDateVN(loan.due_date)}
                          </div>
                          {isOverdueRow ? (
                            <Badge variant="danger" className="mt-0.5 text-[10px]">
                              {c.overdueDaysBadge(formatIntegerVN(previewLateDays))}
                            </Badge>
                          ) : null}
                        </TableCell>
                        <TableCell className="px-2 py-3 text-right text-sm tabular-nums whitespace-nowrap">
                          {metrics.borrowDays !== null ? metrics.borrowDays : "—"}
                        </TableCell>
                        <TableCell className="min-w-[184px] px-2.5 py-3">
                          <div className="space-y-1.5">
                            <Select
                              id={`cboTinhTrangTra-${loan.copy_id}`}
                              data-testid={`cboTinhTrangTra-${loan.copy_id}`}
                              className="h-8 min-w-[172px] py-0 pl-2.5 pr-8 text-xs"
                              disabled={!sel.checked || isLocked || isSubmitting}
                              title={
                                !canHandleLostDamaged ? c.yc9RequiredTooltip : undefined
                              }
                              value={sel.condition}
                              onChange={(e) =>
                                handleConditionChange(
                                  loan.copy_id,
                                  e.target.value as ReturnCondition
                                )
                              }
                            >
                              <option value={cond.normal}>{cond.normal}</option>
                              <option value={cond.lost} disabled={!canHandleLostDamaged}>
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
                              <>
                                <Select
                                  id={`cboMucHuHong-${loan.copy_id}`}
                                  data-testid={`cboMucHuHong-${loan.copy_id}`}
                                  aria-label={`${c.damageLevelSelectLabel} ${loan.copy_id}`}
                                  className="h-8 min-w-[172px] border-amber-200/90 bg-amber-50/50 py-0 pl-2.5 pr-8 text-xs font-medium text-amber-900"
                                  disabled={isLocked || isSubmitting}
                                  value={String(
                                    sel.damageRate ?? damageLevels[0].damage_rate
                                  )}
                                  onChange={(e) =>
                                    handleDamageRateChange(
                                      loan.copy_id,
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
                                {(() => {
                                  const activeTier = damageLevels.find(
                                    (lvl) =>
                                      lvl.damage_rate ===
                                      (sel.damageRate ?? damageLevels[0].damage_rate)
                                  );
                                  const willRetire = activeTier?.retires_book ?? true;
                                  return (
                                    <p
                                      data-testid={`lblTrangThaiSauTra-${loan.copy_id}`}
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
                                  );
                                })()}
                              </>
                            ) : sel.checked && sel.condition === cond.lost ? (
                              <p
                                data-testid={`lblTrangThaiSauTra-${loan.copy_id}`}
                                className="text-[11px] font-medium text-red-700"
                              >
                                {c.returnStatusWillRetire}
                              </p>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="px-2 py-3 text-right text-xs font-medium tabular-nums whitespace-nowrap text-slate-800">
                          {formatCurrencyVND(metrics.lateFine)}
                        </TableCell>
                        <TableCell className="px-2 py-3 text-right text-xs font-medium tabular-nums whitespace-nowrap text-slate-800">
                          {formatCurrencyVND(metrics.compensationAmount)}
                        </TableCell>
                        <TableCell className="px-2.5 py-3 text-right whitespace-nowrap">
                          {isLossOrDamaged ? (
                            <Button
                              id={`butChiTietBM9-${loan.copy_id}`}
                              data-testid={`butChiTietBM9-${loan.copy_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={bm9Disabled}
                              title={
                                !bm9Disabled || isSubmitting
                                  ? undefined
                                  : isLocked
                                    ? UI_STRINGS.common.disabledReasons.bm9NotGenerated
                                    : returnDateError ?? undefined
                              }
                              onClick={() => handleOpenBM9(loan.copy_id)}
                            >
                              <FileWarning className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{c.bm9DetailButton}</span>
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-6 py-4">
              <Button
                id="butLamMoi"
                data-testid="butLamMoi"
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={handleResetForm}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>{UI_STRINGS.common.refresh}</span>
              </Button>
              <Button
                id="butInPhieuTra"
                data-testid="butInPhieuTra"
                type="button"
                variant="outline"
                disabled={!savedSlip}
                title={
                  !savedSlip
                    ? UI_STRINGS.common.disabledReasons.saveBeforePrint
                    : undefined
                }
                onClick={handlePrintSlip}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>{c.printReturnButton}</span>
              </Button>
              {canCollectFines ? (
                <Button
                  id="butChuyenThuPhat"
                  data-testid="butChuyenThuPhat"
                  type="button"
                  variant="secondary"
                  disabled={!canGoToFine}
                  title={
                    !canGoToFine
                      ? UI_STRINGS.common.disabledReasons.goToFineNeedsDebt
                      : undefined
                  }
                  onClick={handleGoToFine}
                >
                  <ReceiptText className="h-4 w-4" aria-hidden="true" />
                  <span>{c.goToFineButton}</span>
                </Button>
              ) : null}
              <Button
                id="butLapPhieuTra"
                data-testid="butLapPhieuTra"
                type="button"
                disabled={!canSubmitReturn}
                title={
                  canSubmitReturn || isSubmitting
                    ? undefined
                    : isLocked
                      ? UI_STRINGS.common.disabledReasons.alreadySavedRefresh
                      : settingsError
                        ? settingsError
                        : context === null
                          ? UI_STRINGS.common.disabledReasons.returnNeedsReader
                          : returnDateError
                            ? returnDateError
                            : checkedLoans.length === 0
                              ? UI_STRINGS.common.disabledReasons.returnNeedsSelection
                              : undefined
                }
                onClick={() => void handleSubmitReturn()}
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isSubmitting ? c.submittingReturnButton : c.submitReturnButton}
                </span>
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Return Slip History Table (`tblLichSuPhieuTra`) */}
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <CardTitle className="text-base">{c.returnHistorySectionTitle}</CardTitle>
              <p className="flex items-center gap-1.5 text-xs text-slate-500">
                <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span>{c.returnHistoryManageNotice}</span>
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                id="txtLocLichSuPhieuTra"
                data-testid="txtLocLichSuPhieuTra"
                type="text"
                placeholder={UI_STRINGS.common.quickFilterPlaceholder}
                className="h-8 bg-white pl-8 text-xs"
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
              />
            </div>
          </CardHeader>
          <CardContent className="table-flush p-0">
            <Table id="tblLichSuPhieuTra" data-testid="tblLichSuPhieuTra">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 text-center">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead className="w-28">{c.colReturnSlipId}</TableHead>
                  <TableHead>{r.readerFullNameLabel}</TableHead>
                  <TableHead className="w-28">{c.returnDateLabel}</TableHead>
                  <TableHead className="w-28 text-right">{c.colReturnCount}</TableHead>
                  <TableHead className="w-28 text-center">
                    {c.colLossDamageCount}
                  </TableHead>
                  <TableHead className="w-36 text-right">{c.periodFineLabel}</TableHead>
                  <TableHead className="w-48 text-right">
                    {UI_STRINGS.common.actions}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {returnsQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-6 text-center text-slate-500">
                      {UI_STRINGS.app.loading}
                    </TableCell>
                  </TableRow>
                ) : returnsQuery.isError ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-6 text-center text-red-700">
                      {returnsQuery.error instanceof ApiError
                        ? returnsQuery.error.message
                        : UI_STRINGS.errors.unexpectedError}
                    </TableCell>
                  </TableRow>
                ) : (returnsQuery.data?.items ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-6 text-center text-slate-500">
                      {c.returnHistoryEmpty}
                    </TableCell>
                  </TableRow>
                ) : filteredReturns.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-6 text-center text-slate-500">
                      {UI_STRINGS.common.quickFilterEmpty}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredReturns.map((item, idx) => (
                    <TableRow key={item.return_slip_id}>
                      <TableCell className="text-center text-xs tabular-nums text-slate-400">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="font-mono text-sm font-medium text-slate-700 tabular-nums">
                        #{item.return_slip_id}
                      </TableCell>
                      <TableCell>
                        <span className="font-mono text-xs text-[#2D7A62] tabular-nums">
                          #{item.reader_id}
                        </span>{" "}
                        <span className="font-medium text-slate-900">
                          {item.full_name}
                        </span>
                      </TableCell>
                      <TableCell className="tabular-nums text-slate-700">
                        {formatDateVN(item.return_date)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-medium text-slate-800">
                        {formatIntegerVN(item.total_books)}
                      </TableCell>
                      <TableCell className="text-center">
                        {item.loss_damage_count > 0 ? (
                          <Badge variant="danger">
                            {formatIntegerVN(item.loss_damage_count)}
                          </Badge>
                        ) : (
                          <span className="text-xs text-slate-400">0</span>
                        )}
                      </TableCell>
                      <TableCell
                        className={
                          item.period_fine_total > 0
                            ? "text-right tabular-nums font-semibold text-red-700"
                            : "text-right tabular-nums text-slate-600"
                        }
                      >
                        {formatCurrencyVND(item.period_fine_total)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {(() => {
                          const needsYc9 =
                            item.loss_damage_count > 0 && !canHandleLostDamaged;
                          const canEditOrCancel =
                            item.can_modify !== false && !needsYc9;
                          const disabledTooltip = needsYc9
                            ? c.returnLockedYc9Tooltip
                            : item.lock_reason ?? undefined;
                          return (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <Button
                                id={`butXemPhieuTra-${item.return_slip_id}`}
                                data-testid={`butXemPhieuTra-${item.return_slip_id}`}
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 px-2 text-xs"
                                onClick={() => setViewingReturnId(item.return_slip_id)}
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{c.viewSlipShortButton}</span>
                              </Button>
                              <Button
                                id={`butSuaPhieuTra-${item.return_slip_id}`}
                                data-testid={`butSuaPhieuTra-${item.return_slip_id}`}
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 px-2 text-xs"
                                disabled={!canEditOrCancel}
                                title={disabledTooltip}
                                onClick={() => setEditingReturnId(item.return_slip_id)}
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{c.editReturnButton}</span>
                              </Button>
                              <Button
                                id={`butHuyPhieuTra-${item.return_slip_id}`}
                                data-testid={`butHuyPhieuTra-${item.return_slip_id}`}
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 border-red-200/90 px-2 text-xs text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800 disabled:border-slate-200 disabled:text-slate-400"
                                disabled={!canEditOrCancel}
                                title={disabledTooltip}
                                onClick={() => setDeletingReturnSlip(item)}
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{c.deleteReturnButton}</span>
                              </Button>
                            </div>
                          );
                        })()}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Historical Return Slip Detail & BM7 Reprint Dialog */}
      <ReturnSlipDetailDialog
        slipId={viewingReturnId}
        detail={returnDetailQuery.data ?? null}
        isLoading={returnDetailQuery.isLoading}
        errorMessage={
          returnDetailQuery.isError
            ? returnDetailQuery.error instanceof ApiError
              ? returnDetailQuery.error.message
              : UI_STRINGS.errors.unexpectedError
            : null
        }
        canOpenLossRecord={canHandleLostDamaged}
        onClose={() => setViewingReturnId(null)}
        onReprint={() => {
          if (returnDetailQuery.data) {
            window.print();
          }
        }}
        onOpenLossRecord={(lossRecordId) => {
          setViewingReturnId(null);
          navigate(`/circulation/loss-records/${lossRecordId}`);
        }}
      />

      {/* Edit Return Slip Modal (`dlgSuaPhieuTra`) */}
      <EditReturnSlipDialog
        slipId={editingReturnId}
        canHandleLostDamaged={canHandleLostDamaged}
        onClose={() => setEditingReturnId(null)}
        onUpdated={(updated) => {
          setEditingReturnId(null);
          if (savedSlip?.return_slip_id === updated.return_slip_id) {
            setSavedSlip(updated);
          }
          setFeedback({
            type: "success",
            message: c.editReturnSuccessMessage(updated.return_slip_id),
          });
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] }),
            queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY }),
            queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY }),
            queryClient.invalidateQueries({ queryKey: RETURNS_QUERY_KEY }),
            queryClient.invalidateQueries({ queryKey: BORROWS_QUERY_KEY }),
            queryClient.invalidateQueries({
              queryKey: returnDetailQueryKey(updated.return_slip_id),
            }),
          ]);
        }}
      />

      {/* Cancel/Undo Return Slip Modal (`dlgHuyPhieuTra`) */}
      <DeleteReturnSlipDialog
        slip={deletingReturnSlip}
        onClose={() => setDeletingReturnSlip(null)}
        onDeleted={(deletedId) => {
          const affectedReaderId = deletingReturnSlip?.reader_id ?? null;
          setDeletingReturnSlip(null);
          if (savedSlip?.return_slip_id === deletedId) {
            setSavedSlip(null);
          }
          if (viewingReturnId === deletedId) {
            setViewingReturnId(null);
          }
          setFeedback({
            type: "success",
            message: c.deleteReturnSuccessMessage(deletedId),
          });
          if (affectedReaderId && context?.reader.id === affectedReaderId) {
            void loadReaderContext(affectedReaderId);
          }
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] }),
            queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY }),
            queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY }),
            queryClient.invalidateQueries({ queryKey: RETURNS_QUERY_KEY }),
            queryClient.invalidateQueries({ queryKey: BORROWS_QUERY_KEY }),
          ]);
        }}
      />

      {/* Browser Print View (BM7 — Book Return Slip) */}
      <ReturnSlipPrintBM7
        slip={viewingReturnId !== null ? (returnDetailQuery.data ?? null) : savedSlip}
      />
    </>
  );
}
