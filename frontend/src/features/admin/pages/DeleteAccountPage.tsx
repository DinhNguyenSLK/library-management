import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Trash2, UserX } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  ACCOUNTS_QUERY_KEY,
  deleteAccountApi,
  getAccountDetailApi,
  GROUPS_QUERY_KEY,
  type AccountDetail,
} from "@/features/admin/api/admin-api";
import type { FlashMessage } from "@/features/auth/context/use-auth";
import { ApiError } from "@/lib/api-client";

/**
 * MH32 — Delete Account ("Màn hình Xóa tài khoản", Tables 5.64–5.65).
 */
export function DeleteAccountPage() {
  const { username } = useParams<{ username: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [isLoading, setIsLoading] = useState(true);
  const [detail, setDetail] = useState<AccountDetail | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const s = UI_STRINGS.accounts;

  useEffect(() => {
    if (!username || !username.trim()) {
      navigate("/admin/accounts", {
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

    let active = true;
    setIsLoading(true);
    setErrorMessage(null);

    void (async () => {
      try {
        const fetched = await getAccountDetailApi(username);
        if (!active) {
          return;
        }
        setDetail(fetched);
      } catch (err) {
        if (!active) {
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          navigate("/admin/accounts", {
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
  }, [navigate, s.notFound, username]);

  const isBlocked = detail ? detail.is_self || detail.is_last_admin : true;
  const canDelete = !isLoading && detail !== null && !isBlocked;

  async function handleConfirmDelete() {
    if (!canDelete || isDeleting || !username) {
      return;
    }

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const response = await deleteAccountApi(username);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ACCOUNTS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: GROUPS_QUERY_KEY }),
      ]);
      navigate("/admin/accounts", {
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
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ACCOUNTS_QUERY_KEY }),
          queryClient.invalidateQueries({ queryKey: GROUPS_QUERY_KEY }),
        ]);
        navigate("/admin/accounts", {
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
        if (err.code === "LAST_ADMIN_PROTECTED") {
          setDetail((prev) => (prev ? { ...prev, is_last_admin: true } : prev));
        } else if (err.code === "SELF_DELETE_FORBIDDEN") {
          setDetail((prev) => (prev ? { ...prev, is_self: true } : prev));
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
        icon={<UserX className="h-5 w-5" aria-hidden="true" />}
        title={s.deleteTitle}
        subtitle={s.deleteSubtitle}
        tone="danger"
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate("/admin/accounts")}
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

          <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-3">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {s.usernameLabel}
              </dt>
              <dd
                id="lblTenDangNhap"
                data-testid="lblTenDangNhap"
                className="mt-1 font-mono text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (detail?.username ?? "—")}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {s.fullNameLabel}
              </dt>
              <dd
                id="lblHoTen"
                data-testid="lblHoTen"
                className="mt-1 text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (detail?.full_name ?? "—")}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {s.groupLabel}
              </dt>
              <dd
                id="lblNhomNguoiDung"
                data-testid="lblNhomNguoiDung"
                className="mt-1 text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (detail?.group_name ?? "—")}
              </dd>
            </div>
          </dl>

          {detail ? (
            <Alert
              id="lblCanhBaoXoa"
              data-testid="lblCanhBaoXoa"
              variant={isBlocked ? "error" : "warning"}
            >
              {detail.is_self
                ? s.deleteBlockedSelf
                : detail.is_last_admin
                  ? s.deleteBlockedLastAdmin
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
              onClick={() => navigate("/admin/accounts")}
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
                  ? detail.is_self
                    ? s.deleteBlockedSelf
                    : detail.is_last_admin
                      ? s.deleteBlockedLastAdmin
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
