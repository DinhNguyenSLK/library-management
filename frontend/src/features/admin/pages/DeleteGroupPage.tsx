import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ShieldAlert, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  deleteGroupApi,
  getGroupDetailApi,
  GROUPS_QUERY_KEY,
  type UserGroupDetail,
} from "@/features/admin/api/admin-api";
import type { FlashMessage } from "@/features/auth/context/use-auth";
import { ApiError } from "@/lib/api-client";
import { formatIntegerVN } from "@/lib/formatters";
import { parsePositiveIntId } from "@/lib/validation";

/**
 * MH36 — Delete User Group ("Màn hình Xóa nhóm người dùng", Tables 5.72–5.73).
 */
export function DeleteGroupPage() {
  const { id: rawId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const groupId = parsePositiveIntId(rawId);

  const [isLoading, setIsLoading] = useState(true);
  const [detail, setDetail] = useState<UserGroupDetail | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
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
    setErrorMessage(null);

    void (async () => {
      try {
        const fetched = await getGroupDetailApi(groupId);
        if (!active) {
          return;
        }
        setDetail(fetched);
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

  const isBlocked = detail
    ? detail.is_admin_group || detail.account_count > 0
    : true;
  const canDelete = !isLoading && detail !== null && !isBlocked;

  async function handleConfirmDelete() {
    if (!canDelete || isDeleting || groupId === null) {
      return;
    }

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const response = await deleteGroupApi(groupId);
      await queryClient.invalidateQueries({ queryKey: GROUPS_QUERY_KEY });
      navigate("/admin/groups", {
        replace: true,
        state: {
          flash: {
            type: "success",
            message: response.message || s.deleteSuccess,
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
      if (err instanceof ApiError && (err.status === 400 || err.status === 409)) {
        if (err.status === 409) {
          const count =
            typeof err.details.account_count === "number"
              ? err.details.account_count
              : 1;
          setDetail((prev) =>
            prev ? { ...prev, account_count: Math.max(1, count) } : prev
          );
        } else if (err.code === "ADMIN_GROUP_PROTECTED") {
          setDetail((prev) => (prev ? { ...prev, is_admin_group: true } : prev));
        }
        setErrorMessage(err.message);
        return;
      }
      setErrorMessage(
        err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
      );
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
        title={s.deleteTitle}
        subtitle={s.deleteSubtitle}
        tone="danger"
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

          <dl className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-3">
            <div className="flex flex-col justify-between gap-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {s.idCol}
              </dt>
              <dd
                id="lblMaNhom"
                data-testid="lblMaNhom"
                className="tabular-nums text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (detail?.id ?? "—")}
              </dd>
            </div>
            <div className="flex flex-col justify-between gap-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {s.nameCol}
              </dt>
              <dd
                id="lblTenNhom"
                data-testid="lblTenNhom"
                className="text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (detail?.name ?? "—")}
              </dd>
            </div>
            <div className="flex flex-col justify-between gap-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {s.accountCountLabel}
              </dt>
              <dd
                id="lblSoTaiKhoanThuocNhom"
                data-testid="lblSoTaiKhoanThuocNhom"
                className="tabular-nums text-sm font-semibold text-slate-900"
              >
                {isLoading || detail === null
                  ? "—"
                  : formatIntegerVN(detail.account_count)}
              </dd>
            </div>
          </dl>

          {detail ? (
            <Alert
              id="lblCanhBaoXoa"
              data-testid="lblCanhBaoXoa"
              variant={isBlocked ? "error" : "warning"}
            >
              {detail.is_admin_group
                ? s.deleteBlockedAdmin
                : detail.account_count > 0
                  ? s.deleteBlockedInUse
                  : s.deleteWarning}
            </Alert>
          ) : null}

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
            <Button
              id="butHuy"
              data-testid="butHuy"
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => navigate("/admin/groups")}
            >
              {UI_STRINGS.common.cancel}
            </Button>
            <Button
              id="butXacNhanXoa"
              data-testid="butXacNhanXoa"
              type="button"
              variant="destructive"
              disabled={!canDelete || isDeleting}
              title={
                !canDelete && !isDeleting && detail
                  ? detail.is_admin_group
                    ? s.deleteBlockedAdmin
                    : detail.account_count > 0
                      ? s.deleteBlockedInUse
                      : undefined
                  : undefined
              }
              onClick={() => void handleConfirmDelete()}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>
                {isDeleting
                  ? UI_STRINGS.common.deleting
                  : UI_STRINGS.common.confirmDelete}
              </span>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
