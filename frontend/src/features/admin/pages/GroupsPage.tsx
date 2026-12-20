import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Plus, Shield, ShieldCheck, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UI_STRINGS } from "@/constants/ui-strings";
import { GROUPS_QUERY_KEY, listGroupsApi } from "@/features/admin/api/admin-api";
import { ApiError } from "@/lib/api-client";
import { useRouteFlash } from "@/lib/flash";
import { formatIntegerVN } from "@/lib/formatters";

/**
 * MH33 — User Group Management ("Màn hình Quản lý nhóm người dùng", Tables 5.66–5.67).
 */
export function GroupsPage() {
  const navigate = useNavigate();
  const [flash] = useRouteFlash();

  const { data, isLoading, isError, error } = useQuery({
    queryKey: GROUPS_QUERY_KEY,
    queryFn: listGroupsApi,
    retry: false,
  });

  const groups = data?.items ?? [];
  const s = UI_STRINGS.groups;

  let banner: { variant: "info" | "success" | "warning" | "error"; message: string } | null =
    null;
  if (isError) {
    banner = {
      variant: "error",
      message:
        error instanceof ApiError
          ? error.message
          : UI_STRINGS.errors.unexpectedError,
    };
  } else if (flash) {
    banner = { variant: flash.type, message: flash.message };
  } else if (!isLoading) {
    banner = {
      variant: "info",
      message: s.totalSummary(formatIntegerVN(groups.length)),
    };
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Shield className="h-5 w-5" aria-hidden="true" />}
        title={s.listTitle}
        subtitle={s.listSubtitle}
        badge="MH33"
        actions={
          <>
            <Button
              id="butThemNhom"
              data-testid="butThemNhom"
              type="button"
              onClick={() => navigate("/admin/groups/new")}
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

      {banner ? (
        <Alert id="lblThongBao" data-testid="lblThongBao" variant={banner.variant}>
          {banner.message}
        </Alert>
      ) : null}

      <Table id="tblDanhSachNhom" data-testid="tblDanhSachNhom">
        <TableHeader>
          <TableRow>
            <TableHead className="w-16 text-center">{UI_STRINGS.common.stt}</TableHead>
            <TableHead className="w-32">{s.idCol}</TableHead>
            <TableHead>{s.nameCol}</TableHead>
            <TableHead className="w-40 text-right">{s.accountCountCol}</TableHead>
            <TableHead className="w-60 text-right">{UI_STRINGS.common.actions}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {isLoading ? (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-slate-500">
                {UI_STRINGS.app.loading}
              </TableCell>
            </TableRow>
          ) : isError ? (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-slate-500">
                —
              </TableCell>
            </TableRow>
          ) : groups.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-slate-500">
                {UI_STRINGS.common.emptyList}
              </TableCell>
            </TableRow>
          ) : (
            groups.map((group, index) => (
              <TableRow key={group.id}>
                <TableCell className="text-center tabular-nums text-slate-600">
                  {index + 1}
                </TableCell>
                <TableCell className="tabular-nums font-mono text-xs text-slate-600">
                  {group.id}
                </TableCell>
                <TableCell className="font-medium text-slate-900">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{group.name}</span>
                    {group.is_admin_group ? (
                      <Badge variant="default">{s.adminGroupBadge}</Badge>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums font-medium text-slate-700">
                  {formatIntegerVN(group.account_count)}
                </TableCell>
                <TableCell className="text-right">
                  <div className="inline-flex items-center justify-end gap-2">
                    <Button
                      id={`butPhanQuyen-${group.id}`}
                      data-testid={`butPhanQuyen-${group.id}`}
                      data-control="butPhanQuyen"
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => navigate(`/admin/groups/${group.id}/permissions`)}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{s.assignPermissionsButton}</span>
                    </Button>
                    <Button
                      id={`butXoaNhom-${group.id}`}
                      data-testid={`butXoaNhom-${group.id}`}
                      data-control="butXoaNhom"
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={group.is_admin_group}
                      title={group.is_admin_group ? s.deleteBlockedAdmin : undefined}
                      className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
                      onClick={() => navigate(`/admin/groups/${group.id}/delete`)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{s.deleteGroupButton}</span>
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
