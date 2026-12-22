import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckSquare, Lock, Save, ShieldCheck, Square } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FUNCTION_IDS } from "@/constants/permissions";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  getGroupDetailApi,
  GROUPS_QUERY_KEY,
  listFunctionsApi,
  updateGroupPermissionsApi,
  type SystemFunctionItem,
  type UserGroupDetail,
} from "@/features/admin/api/admin-api";
import { useAuth, type FlashMessage } from "@/features/auth/context/use-auth";
import { ApiError } from "@/lib/api-client";
import { parsePositiveIntId } from "@/lib/validation";

/**
 * MH35 — Assign Group Permissions ("Màn hình Phân quyền nhóm người dùng", Tables 5.70–5.71).
 */
export function GroupPermissionsPage() {
  const { id: rawId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();

  const groupId = parsePositiveIntId(rawId);

  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [group, setGroup] = useState<UserGroupDetail | null>(null);
  const [functions, setFunctions] = useState<SystemFunctionItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const s = UI_STRINGS.groups;

  useEffect(() => {
    if (groupId === null) {
      navigate("/admin/groups", {
        replace: true,
        state: {
          flash: {
            type: "error",
            message: UI_STRINGS.common.invalidId,
          } satisfies FlashMessage,
        },
      });
      return;
    }

    let active = true;
    setIsLoading(true);
    setLoadFailed(false);
    setErrorMessage(null);

    void (async () => {
      try {
        const [funcList, groupDetail] = await Promise.all([
          listFunctionsApi(),
          getGroupDetailApi(groupId),
        ]);
        if (!active) {
          return;
        }
        setFunctions(funcList.items);
        setGroup(groupDetail);
        const initial = new Set(groupDetail.permission_ids);
        if (groupDetail.is_admin_group || groupDetail.is_current_user_group) {
          initial.add(FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC);
        }
        setSelectedIds(initial);
      } catch (err) {
        if (!active) {
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          navigate("/admin/groups", {
            replace: true,
            state: {
              flash: {
                type: "error",
                message: s.notFound,
              } satisfies FlashMessage,
            },
          });
          return;
        }
        setLoadFailed(true);
        setErrorMessage(
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
        );
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [groupId, navigate, s.notFound]);

  const yc12Locked = Boolean(
    group && (group.is_admin_group || group.is_current_user_group)
  );
  const actionsDisabled = isLoading || loadFailed || !group || isSaving;

  function togglePermission(functionId: number) {
    if (yc12Locked && functionId === FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC) {
      return;
    }
    setErrorMessage(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(functionId)) {
        next.delete(functionId);
      } else {
        next.add(functionId);
      }
      return next;
    });
  }

  function handleSelectAll() {
    setErrorMessage(null);
    setSelectedIds(new Set(functions.map((fn) => fn.id)));
  }

  function handleDeselectAll() {
    setErrorMessage(null);
    if (yc12Locked) {
      setSelectedIds(new Set([FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]));
    } else {
      setSelectedIds(new Set());
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (actionsDisabled || groupId === null || !group) {
      return;
    }

    const payloadIds = Array.from(selectedIds).sort((a, b) => a - b);
    setIsSaving(true);
    setErrorMessage(null);

    try {
      const response = await updateGroupPermissionsApi(groupId, payloadIds);
      await queryClient.invalidateQueries({ queryKey: GROUPS_QUERY_KEY });
      if (group.is_current_user_group) {
        const refreshed = await refreshUser();
        if (!refreshed) {
          return;
        }
      }
      navigate("/admin/groups", {
        replace: true,
        state: {
          flash: {
            type: "success",
            message: response.message || s.updatePermsSuccess,
          } satisfies FlashMessage,
        },
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        await queryClient.invalidateQueries({ queryKey: GROUPS_QUERY_KEY });
        navigate("/admin/groups", {
          replace: true,
          state: {
            flash: {
              type: "error",
              message: s.gone,
            } satisfies FlashMessage,
          },
        });
        return;
      }
      setErrorMessage(
        err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
        title={s.permissionsTitle}
        subtitle={s.permissionsSubtitle}
        badge="MH35"
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate("/admin/groups")}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{UI_STRINGS.common.back}</span>
          </Button>
        }
      />

      <Card>
        <CardContent className="space-y-5 pt-6">
          {errorMessage ? (
            <Alert id="lblThongBao" data-testid="lblThongBao" variant="error">
              {errorMessage}
            </Alert>
          ) : null}

          <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {s.idCol}
              </dt>
              <dd
                id="lblMaNhom"
                data-testid="lblMaNhom"
                className="mt-1 tabular-nums text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (group?.id ?? "—")}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {s.nameCol}
              </dt>
              <dd
                id="lblTenNhom"
                data-testid="lblTenNhom"
                className="mt-1 text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (group?.name ?? "—")}
              </dd>
            </div>
          </dl>

          {group ? (
            yc12Locked ? (
              <Alert variant="warning">{s.yc12LockNotice}</Alert>
            ) : (
              <Alert variant="info">{s.emptyPermsAllowedNote}</Alert>
            )
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-800">
                {s.permissionsTitle} ({selectedIds.size}/{functions.length || 12})
              </p>
              <div className="flex items-center gap-2">
                <Button
                  id="butChonTatCa"
                  data-testid="butChonTatCa"
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={actionsDisabled}
                  onClick={handleSelectAll}
                >
                  <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{s.selectAllButton}</span>
                </Button>
                <Button
                  id="butBoChonTatCa"
                  data-testid="butBoChonTatCa"
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={actionsDisabled}
                  onClick={handleDeselectAll}
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{s.deselectAllButton}</span>
                </Button>
              </div>
            </div>

            <div
              id="chkChucNang"
              data-testid="chkChucNang"
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
            >
              {isLoading ? (
                <p className="col-span-full py-6 text-center text-sm text-slate-500">
                  {UI_STRINGS.app.loading}
                </p>
              ) : (
                functions.map((fn) => {
                  const isLockedItem =
                    yc12Locked && fn.id === FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC;
                  const checked = selectedIds.has(fn.id);
                  return (
                    <label
                      key={fn.id}
                      htmlFor={`chkChucNang-${fn.id}`}
                      className={`flex items-start gap-3 rounded-xl border p-3.5 transition-all ${
                        checked
                          ? "border-[#2D7A62]/45 bg-[#ECF6F2]/55"
                          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70"
                      } ${isLockedItem || actionsDisabled ? "cursor-not-allowed opacity-85" : "cursor-pointer"}`}
                    >
                      <Checkbox
                        id={`chkChucNang-${fn.id}`}
                        data-testid={`chkChucNang-${fn.id}`}
                        checked={checked}
                        disabled={actionsDisabled || isLockedItem}
                        className="mt-0.5 shrink-0"
                        onChange={() => togglePermission(fn.id)}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex min-w-[44px] shrink-0 justify-center rounded-md border border-slate-200/90 bg-white px-1.5 py-0.5 tabular-nums font-mono text-[11px] font-semibold text-slate-600">
                            YC{fn.id}
                          </span>
                          <span className="text-sm font-medium text-slate-900">
                            {fn.name}
                          </span>
                        </div>
                        {isLockedItem ? (
                          <Badge variant="default" className="gap-1">
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            <span>{s.yc12LockedBadge}</span>
                          </Badge>
                        ) : null}
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
              <Button
                id="butHuy"
                data-testid="butHuy"
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => navigate("/admin/groups")}
              >
                {UI_STRINGS.common.cancel}
              </Button>
              <Button
                id="butLuuPhanQuyen"
                data-testid="butLuuPhanQuyen"
                type="submit"
                disabled={actionsDisabled}
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isSaving ? s.savingPermissionsButton : s.savePermissionsButton}
                </span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
