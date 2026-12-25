import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  CalendarClock,
  Eye,
  Pencil,
  Printer,
  ReceiptText,
  RotateCcw,
  Search,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { FUNCTION_IDS } from "@/constants/permissions";
import { UI_STRINGS } from "@/constants/ui-strings";
import { useAuth } from "@/features/auth/context/use-auth";
import {
  getReaderDetailApi,
  readerDetailQueryKey,
  READERS_QUERY_KEY,
  searchReadersApi,
  type CardStatusFilter,
  type DebtStatusFilter,
  type ReaderSearchParams,
} from "@/features/readers/api/readers-api";
import { ReaderDetailDialog } from "@/features/readers/components/ReaderDetailDialog";
import {
  ReaderCardPrintBM1,
  ReaderListPrintBM3,
} from "@/features/readers/components/ReaderPrintTemplates";
import { catalogQueryKey, listCatalogApi } from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import { useRouteFlash } from "@/lib/flash";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
  getTodayIsoVN,
} from "@/lib/formatters";
import {
  normalizeTrimmedText,
  parsePrefixedPositiveIntId,
  READER_ID_PREFIXES,
} from "@/lib/validation";

const FILTER_DEBOUNCE_MS = 250;

/**
 * MH04 — Search Readers ("Màn hình Tra cứu độc giả", BM3, Tables 5.8–5.9).
 */
export function ReadersPage() {
  const navigate = useNavigate();
  const { hasPermission, hasAnyPermission } = useAuth();
  const [flash, setFlash] = useRouteFlash();

  const canCreateReader = hasPermission(FUNCTION_IDS.CREATE_READER);
  const canRenewReader = hasPermission(FUNCTION_IDS.RENEW_READER);
  const canCollectFines = hasPermission(FUNCTION_IDS.COLLECT_FINES);
  const canViewActiveLoans = hasAnyPermission([
    FUNCTION_IDS.SEARCH_BOOKS,
    FUNCTION_IDS.BORROW_BOOKS,
    FUNCTION_IDS.RETURN_BOOKS,
  ]);

  // Draft filter inputs.
  const [readerIdInput, setReaderIdInput] = useState("");
  const [fullNameInput, setFullNameInput] = useState("");
  const [readerTypeInput, setReaderTypeInput] = useState("");
  const [cardStatusInput, setCardStatusInput] = useState<"" | CardStatusFilter>("");
  const [debtStatusInput, setDebtStatusInput] = useState<"" | DebtStatusFilter>("");

  // Active filters executed against GET /api/v1/readers.
  const [activeFilters, setActiveFilters] = useState<ReaderSearchParams>({});
  const [validationError, setValidationError] = useState<string | null>(null);
  const [viewingReaderId, setViewingReaderId] = useState<number | null>(null);

  const readerTypesQuery = useQuery({
    queryKey: catalogQueryKey("reader-types"),
    queryFn: () => listCatalogApi("reader-types"),
    retry: false,
  });

  const readersQuery = useQuery({
    queryKey: [...READERS_QUERY_KEY, activeFilters],
    queryFn: () => searchReadersApi(activeFilters),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const readerDetailQuery = useQuery({
    queryKey: readerDetailQueryKey(viewingReaderId ?? 0),
    queryFn: () => getReaderDetailApi(viewingReaderId!),
    enabled: viewingReaderId !== null,
    staleTime: 0,
    retry: false,
  });

  // Realtime debounced filtering: updates BM3 results automatically while preserving `butTimKiem`.
  useEffect(() => {
    const trimmedId = normalizeTrimmedText(readerIdInput);
    let parsedId: number | undefined;
    if (trimmedId) {
      const validId = parsePrefixedPositiveIntId(trimmedId, READER_ID_PREFIXES);
      if (validId === null) {
        return;
      }
      parsedId = validId;
    }

    const trimmedName = normalizeTrimmedText(fullNameInput);
    if (trimmedName.length > 100) {
      return;
    }

    const nextFilters: ReaderSearchParams = {};
    if (parsedId !== undefined) {
      nextFilters.reader_id = parsedId;
    }
    if (trimmedName) {
      nextFilters.full_name = trimmedName;
    }
    if (readerTypeInput) {
      nextFilters.reader_type_id = Number(readerTypeInput);
    }
    if (cardStatusInput) {
      nextFilters.card_status = cardStatusInput;
    }
    if (debtStatusInput) {
      nextFilters.debt_status = debtStatusInput;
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
    cardStatusInput,
    debtStatusInput,
    fullNameInput,
    readerIdInput,
    readerTypeInput,
    setFlash,
  ]);

  const readerTypes = readerTypesQuery.data?.items ?? [];
  const readers = readersQuery.data?.items ?? [];
  const isQuerying = readersQuery.isFetching;
  const todayIso = getTodayIsoVN();
  const r = UI_STRINGS.readers;

  const apiError = readersQuery.isError
    ? readersQuery.error instanceof ApiError
      ? readersQuery.error.message
      : UI_STRINGS.errors.unexpectedError
    : readerTypesQuery.isError
      ? readerTypesQuery.error instanceof ApiError
        ? readerTypesQuery.error.message
        : UI_STRINGS.errors.unexpectedError
      : null;

  function clearTransientErrors() {
    setValidationError(null);
  }

  function handleReaderIdChange(next: string) {
    setReaderIdInput(next);
    clearTransientErrors();
    const trimmed = normalizeTrimmedText(next);
    if (trimmed && parsePrefixedPositiveIntId(trimmed, READER_ID_PREFIXES) === null) {
      setValidationError(r.errors.readerIdInvalid);
    }
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedId = normalizeTrimmedText(readerIdInput);
    let parsedId: number | undefined;
    if (trimmedId) {
      const validId = parsePrefixedPositiveIntId(trimmedId, READER_ID_PREFIXES);
      if (validId === null) {
        setValidationError(r.errors.readerIdInvalid);
        return;
      }
      parsedId = validId;
    }

    const trimmedName = normalizeTrimmedText(fullNameInput);
    if (trimmedName.length > 100) {
      setValidationError(r.errors.fullNameFilterTooLong);
      return;
    }

    setValidationError(null);
    setFlash(null);

    const nextFilters: ReaderSearchParams = {};
    if (parsedId !== undefined) {
      nextFilters.reader_id = parsedId;
    }
    if (trimmedName) {
      nextFilters.full_name = trimmedName;
    }
    if (readerTypeInput) {
      nextFilters.reader_type_id = Number(readerTypeInput);
    }
    if (cardStatusInput) {
      nextFilters.card_status = cardStatusInput;
    }
    if (debtStatusInput) {
      nextFilters.debt_status = debtStatusInput;
    }

    const filtersChanged =
      JSON.stringify(nextFilters) !== JSON.stringify(activeFilters);
    if (filtersChanged) {
      setActiveFilters(nextFilters);
    } else if (!isQuerying) {
      void readersQuery.refetch();
    }
  }

  function handleResetFilters() {
    setReaderIdInput("");
    setFullNameInput("");
    setReaderTypeInput("");
    setCardStatusInput("");
    setDebtStatusInput("");
    setValidationError(null);
    setFlash(null);

    const hasActive = Object.keys(activeFilters).length > 0;
    if (hasActive) {
      setActiveFilters({});
    } else {
      void readersQuery.refetch();
    }
  }

  function handlePrintList() {
    if (readers.length === 0) {
      return;
    }
    window.print();
  }

  // Determine banner content & variant for `lblThongBao` (Table 5.8 #12 & Table 5.9 #1).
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
  } else if (!readersQuery.isLoading) {
    if (readers.length === 0) {
      bannerVariant = "info";
      bannerText = r.noMatchMessage;
    } else {
      bannerVariant = "info";
      bannerText = r.searchCountSummary(formatIntegerVN(readers.length));
    }
  }

  return (
    <>
      <div className="space-y-6 print:hidden">
        <PageHeader
          icon={<Users className="h-5 w-5" aria-hidden="true" />}
          title={r.searchTitle}
          subtitle={r.searchSubtitle}
          actions={
            <>
              {canCreateReader ? (
                <Button
                  id="butLapTheMoi"
                  data-testid="butLapTheMoi"
                  type="button"
                  onClick={() => navigate("/readers/new")}
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  <span>{r.createNewCardButton}</span>
                </Button>
              ) : null}
              <Button
                id="butInDanhSach"
                data-testid="butInDanhSach"
                type="button"
                variant="outline"
                disabled={readers.length === 0 || isQuerying}
                onClick={handlePrintList}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>{r.printListButton}</span>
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
                  <Label htmlFor="txtMaDocGia">{r.filterReaderIdLabel}</Label>
                  <Input
                    id="txtMaDocGia"
                    data-testid="txtMaDocGia"
                    type="text"
                    placeholder={r.filterReaderIdPlaceholder}
                    value={readerIdInput}
                    onChange={(e) => handleReaderIdChange(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="txtHoTen">{r.filterFullNameLabel}</Label>
                  <Input
                    id="txtHoTen"
                    data-testid="txtHoTen"
                    type="text"
                    maxLength={100}
                    placeholder={r.filterFullNamePlaceholder}
                    value={fullNameInput}
                    onChange={(e) => {
                      setFullNameInput(e.target.value);
                      clearTransientErrors();
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cboLoaiDocGia">{r.filterReaderTypeLabel}</Label>
                  <Select
                    id="cboLoaiDocGia"
                    data-testid="cboLoaiDocGia"
                    value={readerTypeInput}
                    onChange={(e) => {
                      setReaderTypeInput(e.target.value);
                      clearTransientErrors();
                    }}
                  >
                    <option value="">{UI_STRINGS.common.all}</option>
                    {readerTypes.map((rt) => (
                      <option key={rt.id} value={String(rt.id)}>
                        {rt.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cboTinhTrangThe">{r.filterCardStatusLabel}</Label>
                  <Select
                    id="cboTinhTrangThe"
                    data-testid="cboTinhTrangThe"
                    value={cardStatusInput}
                    onChange={(e) => {
                      setCardStatusInput(e.target.value as "" | CardStatusFilter);
                      clearTransientErrors();
                    }}
                  >
                    <option value="">{UI_STRINGS.common.all}</option>
                    <option value="valid">{r.cardStatusValid}</option>
                    <option value="expired">{r.cardStatusExpired}</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cboTinhTrangNo">{r.filterDebtStatusLabel}</Label>
                  <Select
                    id="cboTinhTrangNo"
                    data-testid="cboTinhTrangNo"
                    value={debtStatusInput}
                    onChange={(e) => {
                      setDebtStatusInput(e.target.value as "" | DebtStatusFilter);
                      clearTransientErrors();
                    }}
                  >
                    <option value="">{UI_STRINGS.common.all}</option>
                    <option value="has_debt">{r.debtStatusHasDebt}</option>
                    <option value="no_debt">{r.debtStatusNoDebt}</option>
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

        {/* BM3 Results Table */}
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
            <Table id="tblDanhSachDocGia" data-testid="tblDanhSachDocGia">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[4%] px-2 text-center whitespace-nowrap">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead className="w-[9%] px-2 text-center whitespace-nowrap">
                    {r.colReaderId}
                  </TableHead>
                  <TableHead className="w-[24%] min-w-[140px] px-2.5 whitespace-nowrap">
                    {r.colFullName}
                  </TableHead>
                  <TableHead className="w-[11%] px-2 text-center whitespace-nowrap">
                    {r.colReaderType}
                  </TableHead>
                  <TableHead className="w-[18%] px-2 text-left whitespace-nowrap">
                    {r.colExpiryDate}
                  </TableHead>
                  <TableHead className="w-[12%] pl-2 pr-3.5 text-right whitespace-nowrap">
                    {r.colTotalDebt}
                  </TableHead>
                  <TableHead className="w-px px-2 text-center whitespace-nowrap">
                    {UI_STRINGS.common.actions}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {readersQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-8 text-center text-slate-500">
                      {UI_STRINGS.app.loading}
                    </TableCell>
                  </TableRow>
                ) : readers.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-8 text-center text-slate-500">
                      {r.noMatchMessage}
                    </TableCell>
                  </TableRow>
                ) : (
                  readers.map((reader, idx) => {
                    const isExpired = reader.card_expiry_date < todayIso;
                    const hasDebt = reader.total_debt > 0;
                    return (
                      <TableRow key={reader.id}>
                        <TableCell className="px-2 py-3 text-center text-xs tabular-nums text-slate-400">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="px-2 py-3 text-center tabular-nums text-sm font-medium text-slate-700 whitespace-nowrap">
                          {reader.id}
                        </TableCell>
                        <TableCell className="min-w-[140px] px-2.5 py-3">
                          <div className="font-medium text-slate-900">
                            {reader.full_name}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                            {formatDateVN(reader.birth_date)}
                          </div>
                        </TableCell>
                        <TableCell className="px-2 py-3 text-center whitespace-nowrap">
                          <Badge variant="secondary">{reader.reader_type_name}</Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap px-2 py-3">
                          <div className="inline-flex items-center gap-1.5">
                            <span className="text-[13px] font-medium tabular-nums text-slate-800">
                              {formatDateVN(reader.card_expiry_date)}
                            </span>
                            <Badge
                              variant={isExpired ? "danger" : "available"}
                              className="px-2 py-0.5 text-[11px]"
                            >
                              {isExpired ? r.cardStatusExpired : r.cardStatusValid}
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell
                          className={
                            hasDebt
                              ? "whitespace-nowrap pl-2 pr-3.5 py-3 text-right text-[13px] tabular-nums font-semibold text-red-700"
                              : "whitespace-nowrap pl-2 pr-3.5 py-3 text-right text-[13px] tabular-nums text-slate-600"
                          }
                        >
                          {formatCurrencyVND(reader.total_debt)}
                        </TableCell>
                        <TableCell className="w-px whitespace-nowrap px-2 py-3 text-center">
                          <div className="inline-flex flex-nowrap items-center justify-center gap-1">
                            <Button
                              id={`butXem-${reader.id}`}
                              data-testid={`butXem-${reader.id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 gap-1 px-1.5 text-[11px] xl:px-2"
                              onClick={() => setViewingReaderId(reader.id)}
                            >
                              <Eye className="h-3 w-3" aria-hidden="true" />
                              <span>{r.viewDetailButton}</span>
                            </Button>
                            <Button
                              id={`butSua-${reader.id}`}
                              data-testid={`butSua-${reader.id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 gap-1 px-1.5 text-[11px] xl:px-2"
                              onClick={() => navigate(`/readers/${reader.id}/edit`)}
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              <span>{UI_STRINGS.common.edit}</span>
                            </Button>
                            {canRenewReader ? (
                              <Button
                                id={`butGiaHan-${reader.id}`}
                                data-testid={`butGiaHan-${reader.id}`}
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 gap-1 px-1.5 text-[11px] xl:px-2"
                                onClick={() =>
                                  navigate(`/readers/renew?readerId=${reader.id}`)
                                }
                              >
                                <CalendarClock
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                <span>{r.renewButton}</span>
                              </Button>
                            ) : null}
                            {canCollectFines ? (
                              <Button
                                id={`butThuPhat-${reader.id}`}
                                data-testid={`butThuPhat-${reader.id}`}
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 gap-1 px-1.5 text-[11px] xl:px-2 disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400"
                                disabled={!hasDebt}
                                title={!hasDebt ? r.noDebtTooltip : undefined}
                                onClick={() =>
                                  navigate(
                                    `/circulation/fines/new?readerId=${reader.id}&from=readers`
                                  )
                                }
                              >
                                <ReceiptText
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                <span>{r.collectFineButton}</span>
                              </Button>
                            ) : null}
                            <Button
                              id={`butXoa-${reader.id}`}
                              data-testid={`butXoa-${reader.id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 gap-1 border-slate-200 px-1.5 text-[11px] xl:px-2 text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                              onClick={() => navigate(`/readers/${reader.id}/delete`)}
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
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
      </div>

      {/* Reader Detail & BM1 Reprint Dialog (`dlgChiTietDocGia`) */}
      <ReaderDetailDialog
        readerId={viewingReaderId}
        detail={readerDetailQuery.data ?? null}
        isLoading={readerDetailQuery.isLoading}
        errorMessage={
          readerDetailQuery.isError
            ? readerDetailQuery.error instanceof ApiError
              ? readerDetailQuery.error.message
              : UI_STRINGS.errors.unexpectedError
            : null
        }
        canViewActiveLoans={canViewActiveLoans}
        onClose={() => setViewingReaderId(null)}
        onReprint={() => {
          if (readerDetailQuery.data) {
            window.print();
          }
        }}
      />

      {/* Browser Print View: BM1 card when reprinting from detail dialog, else BM3 list */}
      {viewingReaderId !== null ? (
        <ReaderCardPrintBM1 reader={readerDetailQuery.data ?? null} />
      ) : (
        <ReaderListPrintBM3 readers={readers} />
      )}
    </>
  );
}
