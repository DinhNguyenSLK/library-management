import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  catalogQueryKey,
  createCatalogItemApi,
  listCatalogApi,
  type CatalogResource,
} from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import { useRouteFlash } from "@/lib/flash";
import { formatIntegerVN } from "@/lib/formatters";
import {
  matchesVietnameseSearch,
  normalizeCollapsedWhitespace,
  normalizeTrimmedText,
} from "@/lib/validation";

export interface CatalogListScreenConfig {
  resource: CatalogResource;
  screenCode: "MH20" | "MH23" | "MH26";
  baseRoute: string;
  icon: ReactNode;
  maxLength: number;
  title: string;
  subtitle: string;
  addSectionTitle: string;
  newNameLabel: string;
  newNamePlaceholder: string;
  addButtonLabel: string;
  addingButtonLabel: string;
  idColumnHeader: string;
  nameColumnHeader: string;
  addSuccessMessage: string;
  nameInvalidMessage: string;
  emptyListMessage: string;
  inputControlId: string;
  addButtonControlId: string;
  tableControlId: string;
  searchable?: {
    searchControlId: string;
    searchLabel: string;
    searchPlaceholder: string;
    noMatchMessage: string;
    pageSize: number;
    totalSummary: (shown: string, total: string) => string;
  };
}

interface BannerState {
  variant: "info" | "success" | "warning" | "error";
  message: string;
}

/**
 * Reusable Master Catalog List + Inline Add screen backing MH20, MH23, and MH26.
 */
export function CatalogListScreen({ config }: { config: CatalogListScreenConfig }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [flash, setFlash] = useRouteFlash();

  const [newName, setNewName] = useState("");
  const [searchKeyword, setSearchKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [isAdding, setIsAdding] = useState(false);
  const [localBanner, setLocalBanner] = useState<BannerState | null>(null);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: catalogQueryKey(config.resource),
    queryFn: () => listCatalogApi(config.resource),
    retry: false,
  });

  const allItems = useMemo(() => data?.items ?? [], [data?.items]);
  const normalizedSearch = normalizeTrimmedText(searchKeyword);

  const filteredItems = useMemo(() => {
    if (!config.searchable) {
      return allItems;
    }
    if (!normalizedSearch) {
      return allItems;
    }
    return allItems.filter((item) =>
      matchesVietnameseSearch(item.name, normalizedSearch)
    );
  }, [allItems, config.searchable, normalizedSearch]);

  const pageSize = config.searchable?.pageSize ?? filteredItems.length;
  const totalPages =
    config.searchable && filteredItems.length > 0
      ? Math.ceil(filteredItems.length / pageSize)
      : 1;
  const safePage = Math.min(page, totalPages);

  const visibleItems = useMemo(() => {
    if (!config.searchable) {
      return filteredItems;
    }
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [config.searchable, filteredItems, pageSize, safePage]);

  const startIndex = config.searchable ? (safePage - 1) * pageSize : 0;

  let activeBanner: BannerState | null = null;
  if (localBanner) {
    activeBanner = localBanner;
  } else if (isError) {
    activeBanner = {
      variant: "error",
      message:
        error instanceof ApiError
          ? error.message
          : UI_STRINGS.errors.unexpectedError,
    };
  } else if (flash) {
    activeBanner = { variant: flash.type, message: flash.message };
  } else if (
    config.searchable &&
    !isLoading &&
    normalizedSearch !== "" &&
    filteredItems.length === 0
  ) {
    activeBanner = {
      variant: "info",
      message: config.searchable.noMatchMessage,
    };
  }

  async function handleAddSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isAdding) {
      return;
    }

    const normalized = normalizeCollapsedWhitespace(newName);
    if (!normalized || normalized.length > config.maxLength) {
      setFlash(null);
      setLocalBanner({ variant: "error", message: config.nameInvalidMessage });
      return;
    }

    setIsAdding(true);
    setFlash(null);
    setLocalBanner(null);

    try {
      await createCatalogItemApi(config.resource, normalized);
      setNewName("");
      await queryClient.invalidateQueries({
        queryKey: catalogQueryKey(config.resource),
      });
      setLocalBanner({ variant: "success", message: config.addSuccessMessage });
    } catch (err) {
      if (err instanceof ApiError) {
        setLocalBanner({ variant: "error", message: err.message });
      } else {
        setLocalBanner({
          variant: "error",
          message: UI_STRINGS.errors.unexpectedError,
        });
      }
    } finally {
      setIsAdding(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={config.icon}
        title={config.title}
        subtitle={config.subtitle}
        actions={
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
        }
      />

      {activeBanner ? (
        <Alert
          id="lblThongBao"
          data-testid="lblThongBao"
          variant={activeBanner.variant}
        >
          {activeBanner.message}
        </Alert>
      ) : null}

      {/* Inline Add Card */}
      <Card>
        <CardHeader className="flex flex-col gap-1 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">{config.addSectionTitle}</CardTitle>
          <p className="text-xs text-slate-500">
            {UI_STRINGS.common.requiredFieldsPrefix}{" "}
            <span className="font-semibold text-red-600">*</span>{" "}
            {UI_STRINGS.common.requiredFieldsSuffix}
          </p>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={handleAddSubmit}
            className="flex max-w-2xl flex-col gap-3 sm:flex-row sm:items-end"
            noValidate
          >
            <div className="flex-1 space-y-1.5">
              <Label htmlFor={config.inputControlId} required>
                {config.newNameLabel}
              </Label>
              <Input
                id={config.inputControlId}
                data-testid={config.inputControlId}
                type="text"
                maxLength={config.maxLength + 10}
                placeholder={config.newNamePlaceholder}
                disabled={isAdding}
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  setLocalBanner(null);
                  setFlash(null);
                }}
              />
            </div>
            <Button
              id={config.addButtonControlId}
              data-testid={config.addButtonControlId}
              type="submit"
              disabled={isAdding}
              className="shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>
                {isAdding ? config.addingButtonLabel : config.addButtonLabel}
              </span>
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Unified Data Table Card (with integrated search toolbar on MH26) */}
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50/55 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          {config.searchable ? (
            <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
              <Label
                htmlFor={config.searchable.searchControlId}
                className="sr-only"
              >
                {config.searchable.searchLabel}
              </Label>
              <div className="relative w-full max-w-md">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <Input
                  id={config.searchable.searchControlId}
                  data-testid={config.searchable.searchControlId}
                  type="text"
                  maxLength={100}
                  placeholder={config.searchable.searchPlaceholder}
                  className="h-9 bg-white pl-9"
                  value={searchKeyword}
                  onChange={(e) => {
                    setSearchKeyword(e.target.value);
                    setPage(1);
                    setLocalBanner(null);
                    setFlash(null);
                  }}
                />
              </div>
            </div>
          ) : (
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {config.title}
            </p>
          )}
          <span className="inline-flex w-fit items-center rounded-full border border-slate-200/85 bg-white px-3 py-1 text-xs font-medium text-slate-600 tabular-nums">
            {config.searchable
              ? config.searchable.totalSummary(
                  formatIntegerVN(filteredItems.length),
                  formatIntegerVN(allItems.length)
                )
              : UI_STRINGS.common.totalRecords(formatIntegerVN(allItems.length))}
          </span>
        </div>

        <CardContent className="table-flush p-0">
          <Table id={config.tableControlId} data-testid={config.tableControlId}>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14 text-center">{UI_STRINGS.common.stt}</TableHead>
                <TableHead className="w-40">{config.idColumnHeader}</TableHead>
                <TableHead>{config.nameColumnHeader}</TableHead>
                <TableHead className="w-44 text-right">{UI_STRINGS.common.actions}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-slate-500">
                    {UI_STRINGS.app.loading}
                  </TableCell>
                </TableRow>
              ) : visibleItems.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-slate-500">
                    {config.searchable && normalizedSearch !== ""
                      ? config.searchable.noMatchMessage
                      : config.emptyListMessage}
                  </TableCell>
                </TableRow>
              ) : (
                visibleItems.map((item, idx) => (
                  <TableRow key={item.id}>
                    <TableCell className="text-center text-xs tabular-nums text-slate-400">
                      {startIndex + idx + 1}
                    </TableCell>
                    <TableCell className="tabular-nums text-sm font-medium text-slate-700">
                      {item.id}
                    </TableCell>
                    <TableCell className="font-medium text-slate-900">{item.name}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <Button
                          id={`butSua-${item.id}`}
                          data-testid={`butSua-${item.id}`}
                          data-control="butSua"
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => navigate(`${config.baseRoute}/${item.id}/edit`)}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{UI_STRINGS.common.edit}</span>
                        </Button>
                        <Button
                          id={`butXoa-${item.id}`}
                          data-testid={`butXoa-${item.id}`}
                          data-control="butXoa"
                          type="button"
                          size="sm"
                          variant="outline"
                          className="border-slate-200 text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                          onClick={() => navigate(`${config.baseRoute}/${item.id}/delete`)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{UI_STRINGS.common.delete}</span>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Pagination Bar (MH26 Authors) */}
      {config.searchable && totalPages > 1 ? (
        <div className="flex items-center justify-between gap-4">
          <p className="tabular-nums text-sm text-slate-600">
            {UI_STRINGS.common.pageSummary(safePage, totalPages)}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {UI_STRINGS.common.previousPage}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              {UI_STRINGS.common.nextPage}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
