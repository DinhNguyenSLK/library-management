import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Plus, Search, Trash2, UserCog } from "lucide-react";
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
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  ACCOUNTS_QUERY_KEY,
  GROUPS_QUERY_KEY,
  listAccountsApi,
  listGroupsApi,
} from "@/features/admin/api/admin-api";
import { ApiError } from "@/lib/api-client";
import { useRouteFlash } from "@/lib/flash";
import { formatIntegerVN } from "@/lib/formatters";
import { normalizeNfc, normalizeTrimmedText } from "@/lib/validation";

/**
 * MH29 — Account Management ("Màn hình Quản lý tài khoản", Tables 5.58–5.59).
 */
export function AccountsPage() {
  const navigate = useNavigate();
  const [flash, setFlash] = useRouteFlash();

  const [keyword, setKeyword] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState("");

  const groupsQuery = useQuery({
    queryKey: GROUPS_QUERY_KEY,
    queryFn: listGroupsApi,
    retry: false,
  });

  const accountsQuery = useQuery({
    queryKey: ACCOUNTS_QUERY_KEY,
    queryFn: () => listAccountsApi(),
    retry: false,
  });

  const groups = groupsQuery.data?.items ?? [];
  const allAccounts = useMemo(
    () => accountsQuery.data?.items ?? [],
    [accountsQuery.data?.items]
  );

  const filteredAccounts = useMemo(() => {
    const trimmed = normalizeTrimmedText(keyword).toLowerCase();
    const groupFilter = selectedGroupId ? Number(selectedGroupId) : null;

    return allAccounts.filter((acc) => {
      if (groupFilter !== null && acc.group_id !== groupFilter) {
        return false;
      }
      if (!trimmed) {
        return true;
      }
      return (
        normalizeNfc(acc.username).toLowerCase().includes(trimmed) ||
        normalizeNfc(acc.full_name).toLowerCase().includes(trimmed)
      );
    });
  }, [allAccounts, keyword, selectedGroupId]);

  const hasError = accountsQuery.isError || groupsQuery.isError;
  const loadError = accountsQuery.error ?? groupsQuery.error;
  const isLoading = accountsQuery.isLoading || groupsQuery.isLoading;

  const s = UI_STRINGS.accounts;

  let banner: { variant: "info" | "success" | "warning" | "error"; message: string } | null =
    null;
  if (hasError) {
    banner = {
      variant: "error",
      message:
        loadError instanceof ApiError
          ? loadError.message
          : UI_STRINGS.errors.unexpectedError,
    };
  } else if (flash) {
    banner = { variant: flash.type, message: flash.message };
  } else if (!isLoading) {
    banner =
      filteredAccounts.length === 0
        ? { variant: "info", message: s.noMatch }
        : {
            variant: "info",
            message: s.totalSummary(formatIntegerVN(filteredAccounts.length)),
          };
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<UserCog className="h-5 w-5" aria-hidden="true" />}
        title={s.listTitle}
        subtitle={s.listSubtitle}
        badge="MH29 · BM12"
        actions={
          <>
            <Button
              id="butThemTaiKhoan"
              data-testid="butThemTaiKhoan"
              type="button"
              onClick={() => navigate("/admin/accounts/new")}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{s.addButton}</span>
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

      {banner && banner.variant !== "info" ? (
        <Alert id="lblThongBao" data-testid="lblThongBao" variant={banner.variant}>
          {banner.message}
        </Alert>
      ) : null}

      {/* Filter Card */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-4 pt-5 sm:grid-cols-3">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="txtTimTaiKhoan">{s.searchLabel}</Label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                id="txtTimTaiKhoan"
                data-testid="txtTimTaiKhoan"
                type="text"
                maxLength={100}
                placeholder={s.searchPlaceholder}
                className="pl-9"
                value={keyword}
                onChange={(e) => {
                  setKeyword(e.target.value);
                  setFlash(null);
                }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cboLocNhom">{s.filterGroupLabel}</Label>
            <Select
              id="cboLocNhom"
              data-testid="cboLocNhom"
              value={selectedGroupId}
              onChange={(e) => {
                setSelectedGroupId(e.target.value);
                setFlash(null);
              }}
            >
              <option value="">{UI_STRINGS.common.all}</option>
              {groups.map((group) => (
                <option key={group.id} value={String(group.id)}>
                  {group.name}
                </option>
              ))}
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Accounts Table Card */}
      <Card className="overflow-hidden">
        {banner && banner.variant === "info" ? (
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/60 px-5 py-3">
            <p
              id="lblThongBao"
              data-testid="lblThongBao"
              className="text-xs font-medium text-slate-600 tabular-nums"
            >
              {banner.message}
            </p>
          </div>
        ) : null}
        <CardContent className="table-flush p-0">
          <Table id="tblDanhSachTaiKhoan" data-testid="tblDanhSachTaiKhoan">
            <TableHeader>
              <TableRow>
                <TableHead className="w-14 text-center">{UI_STRINGS.common.stt}</TableHead>
                <TableHead>{s.usernameCol}</TableHead>
                <TableHead>{s.fullNameCol}</TableHead>
                <TableHead>{s.groupCol}</TableHead>
                <TableHead className="w-44 text-right">{UI_STRINGS.common.actions}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-slate-500">
                    {UI_STRINGS.app.loading}
                  </TableCell>
                </TableRow>
              ) : hasError ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-slate-500">
                    —
                  </TableCell>
                </TableRow>
              ) : filteredAccounts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-slate-500">
                    {s.noMatch}
                  </TableCell>
                </TableRow>
              ) : (
                filteredAccounts.map((acc, index) => {
                  const encoded = encodeURIComponent(acc.username);
                  const isAdminGroup = acc.group_name === "Quản trị viên";
                  return (
                    <TableRow key={acc.username}>
                      <TableCell className="text-center text-xs tabular-nums text-slate-400">
                        {index + 1}
                      </TableCell>
                      <TableCell className="text-sm font-medium text-slate-900">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono">{acc.username}</span>
                          {acc.is_self ? (
                            <Badge variant="borrowed" className="font-sans">
                              {s.selfBadge}
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="font-medium text-slate-900">
                        {acc.full_name}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="secondary"
                          className={
                            isAdminGroup
                              ? "border-[#BFE0D4] bg-[#ECF6F2] text-[#1B4D3E]"
                              : undefined
                          }
                        >
                          {acc.group_name}
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <Button
                            id={`butSua-${acc.username}`}
                            data-testid={`butSua-${acc.username}`}
                            data-control="butSua"
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => navigate(`/admin/accounts/${encoded}/edit`)}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{UI_STRINGS.common.edit}</span>
                          </Button>
                          <Button
                            id={`butXoa-${acc.username}`}
                            data-testid={`butXoa-${acc.username}`}
                            data-control="butXoa"
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={acc.is_self}
                            title={acc.is_self ? s.selfDeleteTooltip : undefined}
                            className="border-slate-200 text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400 disabled:opacity-100"
                            onClick={() => navigate(`/admin/accounts/${encoded}/delete`)}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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
  );
}
