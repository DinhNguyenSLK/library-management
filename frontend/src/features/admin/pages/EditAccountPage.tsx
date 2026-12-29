import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Eye, EyeOff, Save, UserCog } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
import { Select } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  ACCOUNTS_QUERY_KEY,
  getAccountDetailApi,
  GROUPS_QUERY_KEY,
  listGroupsApi,
  updateAccountApi,
  type AccountDetail,
  type UserGroupSummary,
} from "@/features/admin/api/admin-api";
import { useAuth, type FlashMessage } from "@/features/auth/context/use-auth";
import { ApiError } from "@/lib/api-client";
import {
  isValidNewPassword,
  MAX_PASSWORD_LENGTH,
  normalizeNfc,
  normalizeTrimmedText,
} from "@/lib/validation";

/**
 * MH31 — Edit Account ("Màn hình Sửa thông tin tài khoản", Tables 5.62–5.63).
 */
export function EditAccountPage() {
  const { username } = useParams<{ username: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();

  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [detail, setDetail] = useState<AccountDetail | null>(null);
  const [groups, setGroups] = useState<UserGroupSummary[]>([]);

  const [fullName, setFullName] = useState("");
  const [groupId, setGroupId] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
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
    setLoadFailed(false);
    setErrorMessage(null);

    void (async () => {
      try {
        const [groupList, accountDetail] = await Promise.all([
          listGroupsApi(),
          getAccountDetailApi(username),
        ]);
        if (!active) {
          return;
        }
        setGroups(groupList.items);
        setDetail(accountDetail);
        setFullName(normalizeNfc(accountDetail.full_name));
        setGroupId(String(accountDetail.group_id));
        setNewPassword("");
        setConfirmNewPassword("");
        setShowNewPassword(false);
        setShowConfirmPassword(false);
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
  }, [navigate, s.notFound, username]);

  const isSelf = detail?.is_self ?? false;
  const isLastAdmin = detail?.is_last_admin ?? false;
  const groupLocked = isSelf || isLastAdmin;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving || isLoading || loadFailed || !detail || !username) {
      return;
    }

    const trimmedFullName = normalizeTrimmedText(fullName);
    if (!trimmedFullName || trimmedFullName.length > 100) {
      setErrorMessage(s.errors.fullNameInvalid);
      return;
    }
    if (!groupId) {
      setErrorMessage(s.errors.groupRequired);
      return;
    }

    const wantsPasswordReset =
      !isSelf && (newPassword.length > 0 || confirmNewPassword.length > 0);
    if (wantsPasswordReset) {
      if (newPassword.length > MAX_PASSWORD_LENGTH) {
        setErrorMessage(s.errors.passwordTooLong);
        return;
      }
      if (!isValidNewPassword(newPassword)) {
        setErrorMessage(s.errors.passwordInvalid);
        return;
      }
      if (confirmNewPassword !== newPassword) {
        setErrorMessage(s.errors.passwordMismatch);
        return;
      }
    }

    setIsSaving(true);
    setErrorMessage(null);

    try {
      await updateAccountApi(username, {
        full_name: trimmedFullName,
        group_id: Number(groupId),
        ...(wantsPasswordReset ? { new_password: newPassword } : {}),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ACCOUNTS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: GROUPS_QUERY_KEY }),
      ]);
      if (isSelf) {
        const refreshed = await refreshUser();
        if (!refreshed) {
          return;
        }
      }
      navigate("/admin/accounts", {
        replace: true,
        state: {
          flash: {
            type: "success",
            message: s.updateSuccess,
          } satisfies FlashMessage,
        },
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404 && err.code === "ACCOUNT_NOT_FOUND") {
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
      if (err instanceof ApiError && err.status === 404 && err.code === "GROUP_NOT_FOUND") {
        try {
          const refreshedGroups = await listGroupsApi();
          setGroups(refreshedGroups.items);
          const selectedNumeric = Number(groupId);
          if (!refreshedGroups.items.some((g) => g.id === selectedNumeric)) {
            setGroupId("");
          }
        } catch {
          // Keep original group-not-found message if refetch fails.
        }
        await queryClient.invalidateQueries({ queryKey: GROUPS_QUERY_KEY });
        setErrorMessage(err.message);
        return;
      }
      if (err instanceof ApiError && err.status === 409 && err.code === "LAST_ADMIN_PROTECTED") {
        setDetail((prev) => (prev ? { ...prev, is_last_admin: true } : prev));
        setGroupId(String(detail.group_id));
        setErrorMessage(err.message);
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
        icon={<UserCog className="h-5 w-5" aria-hidden="true" />}
        title={s.editTitle}
        subtitle={s.editSubtitle}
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
        <CardContent className="pt-6">
          {errorMessage ? (
            <Alert
              id="lblThongBao"
              data-testid="lblThongBao"
              variant="error"
              className="mb-5"
            >
              {errorMessage}
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <RequiredFieldsLegend />

            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {s.usernameLabel}
              </p>
              <p
                id="lblTenDangNhap"
                data-testid="lblTenDangNhap"
                className="font-mono text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (detail?.username ?? "—")}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="txtHoTen" required>{s.fullNameLabel}</Label>
                <Input
                  id="txtHoTen"
                  data-testid="txtHoTen"
                  type="text"
                  maxLength={110}
                  placeholder={s.fullNamePlaceholder}
                  disabled={isLoading || loadFailed || isSaving}
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setErrorMessage(null);
                  }}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="cboNhomNguoiDung" required>{s.groupLabel}</Label>
                <Select
                  id="cboNhomNguoiDung"
                  data-testid="cboNhomNguoiDung"
                  disabled={isLoading || loadFailed || isSaving || groupLocked}
                  value={groupId}
                  onChange={(e) => {
                    setGroupId(e.target.value);
                    setErrorMessage(null);
                  }}
                >
                  <option value="">{s.groupSelectPlaceholder}</option>
                  {groups.map((group) => (
                    <option key={group.id} value={String(group.id)}>
                      {group.name}
                    </option>
                  ))}
                </Select>
                {isSelf ? (
                  <p className="text-xs text-amber-800">{s.selfGroupLockHint}</p>
                ) : isLastAdmin ? (
                  <p className="text-xs text-amber-800">{s.lastAdminGroupLockHint}</p>
                ) : null}
              </div>
            </div>

            <Separator />

            {isSelf ? (
              <Alert variant="info">{s.selfPasswordHint}</Alert>
            ) : (
              <div className="space-y-3">
                <p className="text-sm font-semibold text-slate-800">
                  {s.resetPasswordSectionTitle}
                </p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="txtMatKhauMoi">{s.newPasswordLabel}</Label>
                    <div className="relative">
                      <Input
                        id="txtMatKhauMoi"
                        data-testid="txtMatKhauMoi"
                        type={showNewPassword ? "text" : "password"}
                        autoComplete="new-password"
                        maxLength={MAX_PASSWORD_LENGTH}
                        placeholder={s.newPasswordPlaceholder}
                        disabled={isLoading || loadFailed || isSaving}
                        className="pr-10"
                        value={newPassword}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          setErrorMessage(null);
                        }}
                      />
                      <button
                        id="butHienAnMatKhauMoi"
                        data-testid="butHienAnMatKhauMoi"
                        type="button"
                        tabIndex={-1}
                        aria-label={
                          showNewPassword
                            ? UI_STRINGS.login.hidePasswordAria
                            : UI_STRINGS.login.showPasswordAria
                        }
                        className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-700 cursor-pointer"
                        onClick={() => setShowNewPassword((prev) => !prev)}
                      >
                        {showNewPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label
                      htmlFor="txtXacNhanMatKhauMoi"
                      required={newPassword.length > 0}
                    >
                      {s.confirmNewPasswordLabel}
                    </Label>
                    <div className="relative">
                      <Input
                        id="txtXacNhanMatKhauMoi"
                        data-testid="txtXacNhanMatKhauMoi"
                        type={showConfirmPassword ? "text" : "password"}
                        autoComplete="new-password"
                        maxLength={MAX_PASSWORD_LENGTH}
                        placeholder={s.confirmNewPasswordPlaceholder}
                        disabled={isLoading || loadFailed || isSaving}
                        className="pr-10"
                        value={confirmNewPassword}
                        onChange={(e) => {
                          setConfirmNewPassword(e.target.value);
                          setErrorMessage(null);
                        }}
                      />
                      <button
                        id="butHienAnXacNhan"
                        data-testid="butHienAnXacNhan"
                        type="button"
                        tabIndex={-1}
                        aria-label={
                          showConfirmPassword
                            ? UI_STRINGS.login.hidePasswordAria
                            : UI_STRINGS.login.showPasswordAria
                        }
                        className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-700 cursor-pointer"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
              <Button
                id="butHuy"
                data-testid="butHuy"
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => navigate("/admin/accounts")}
              >
                {UI_STRINGS.common.cancel}
              </Button>
              <Button
                id="butLuuCapNhat"
                data-testid="butLuuCapNhat"
                type="submit"
                disabled={isLoading || loadFailed || isSaving || !detail}
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isSaving
                    ? UI_STRINGS.common.saving
                    : UI_STRINGS.common.saveChanges}
                </span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
