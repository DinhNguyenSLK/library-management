import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Eye, EyeOff, UserPlus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
import { Select } from "@/components/ui/select";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  ACCOUNTS_QUERY_KEY,
  createAccountApi,
  GROUPS_QUERY_KEY,
  listGroupsApi,
} from "@/features/admin/api/admin-api";
import type { FlashMessage } from "@/features/auth/context/use-auth";
import { ApiError } from "@/lib/api-client";
import {
  isValidNewPassword,
  isValidNewUsername,
  MAX_PASSWORD_LENGTH,
  normalizeTrimmedText,
} from "@/lib/validation";

/**
 * MH30 — Add Account ("Màn hình Thêm mới tài khoản", BM12, Tables 5.60–5.61).
 */
export function CreateAccountPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const groupsQuery = useQuery({
    queryKey: GROUPS_QUERY_KEY,
    queryFn: listGroupsApi,
    retry: false,
  });

  const [fullName, setFullName] = useState("");
  const [groupId, setGroupId] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fullNameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fullNameRef.current?.focus();
  }, []);

  const groups = groupsQuery.data?.items ?? [];
  const loadErrorMessage = groupsQuery.isError
    ? groupsQuery.error instanceof ApiError
      ? groupsQuery.error.message
      : UI_STRINGS.errors.unexpectedError
    : null;
  const activeError = errorMessage ?? loadErrorMessage;

  const s = UI_STRINGS.accounts;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || groupsQuery.isLoading || groupsQuery.isError) {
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
    const normalizedUsername = normalizeTrimmedText(username);
    if (!isValidNewUsername(normalizedUsername)) {
      setErrorMessage(s.errors.usernameInvalid);
      return;
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      setErrorMessage(s.errors.passwordTooLong);
      return;
    }
    if (!isValidNewPassword(password)) {
      setErrorMessage(s.errors.passwordInvalid);
      return;
    }
    if (confirmPassword !== password) {
      setErrorMessage(s.errors.passwordMismatch);
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await createAccountApi({
        full_name: trimmedFullName,
        group_id: Number(groupId),
        username: normalizedUsername,
        password,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ACCOUNTS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: GROUPS_QUERY_KEY }),
      ]);
      navigate("/admin/accounts", {
        replace: true,
        state: {
          flash: {
            type: "success",
            message: s.createSuccess,
          } satisfies FlashMessage,
        },
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 404 || err.code === "GROUP_NOT_FOUND") {
          setGroupId("");
          void groupsQuery.refetch();
        }
        setErrorMessage(err.message);
      } else {
        setErrorMessage(UI_STRINGS.errors.unexpectedError);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        icon={<UserPlus className="h-5 w-5" aria-hidden="true" />}
        title={s.createTitle}
        subtitle={s.createSubtitle}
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
          {activeError ? (
            <Alert
              id="lblThongBao"
              data-testid="lblThongBao"
              variant="error"
              className="mb-5"
            >
              {activeError}
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <RequiredFieldsLegend />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="txtHoTen" required>{s.fullNameLabel}</Label>
                <Input
                  ref={fullNameRef}
                  id="txtHoTen"
                  data-testid="txtHoTen"
                  type="text"
                  maxLength={110}
                  placeholder={s.fullNamePlaceholder}
                  disabled={isSubmitting}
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
                  disabled={isSubmitting || groupsQuery.isLoading || groupsQuery.isError}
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
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="txtTenDangNhap" required>{s.usernameLabel}</Label>
              <Input
                id="txtTenDangNhap"
                data-testid="txtTenDangNhap"
                type="text"
                autoComplete="off"
                maxLength={60}
                placeholder={s.usernamePlaceholder}
                disabled={isSubmitting}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setErrorMessage(null);
                }}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="txtMatKhau" required>{s.passwordLabel}</Label>
                <div className="relative">
                  <Input
                    id="txtMatKhau"
                    data-testid="txtMatKhau"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    maxLength={MAX_PASSWORD_LENGTH}
                    placeholder={s.passwordPlaceholder}
                    disabled={isSubmitting}
                    className="pr-10"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setErrorMessage(null);
                    }}
                  />
                  <button
                    id="butHienAnMatKhau"
                    data-testid="butHienAnMatKhau"
                    type="button"
                    tabIndex={-1}
                    aria-label={
                      showPassword
                        ? UI_STRINGS.login.hidePasswordAria
                        : UI_STRINGS.login.showPasswordAria
                    }
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-700 cursor-pointer"
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                <p className="text-xs text-slate-500">{s.passwordRuleHint}</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="txtXacNhanMatKhau" required>
                  {s.confirmPasswordLabel}
                </Label>
                <div className="relative">
                  <Input
                    id="txtXacNhanMatKhau"
                    data-testid="txtXacNhanMatKhau"
                    type={showConfirm ? "text" : "password"}
                    autoComplete="new-password"
                    maxLength={MAX_PASSWORD_LENGTH}
                    placeholder={s.confirmPasswordPlaceholder}
                    disabled={isSubmitting}
                    className="pr-10"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setErrorMessage(null);
                    }}
                  />
                  <button
                    id="butHienAnXacNhan"
                    data-testid="butHienAnXacNhan"
                    type="button"
                    tabIndex={-1}
                    aria-label={
                      showConfirm
                        ? UI_STRINGS.login.hidePasswordAria
                        : UI_STRINGS.login.showPasswordAria
                    }
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-700 cursor-pointer"
                    onClick={() => setShowConfirm((prev) => !prev)}
                  >
                    {showConfirm ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
              <Button
                id="butHuy"
                data-testid="butHuy"
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => navigate("/admin/accounts")}
              >
                {UI_STRINGS.common.cancel}
              </Button>
              <Button
                id="butTaoTaiKhoan"
                data-testid="butTaoTaiKhoan"
                type="submit"
                disabled={isSubmitting || groupsQuery.isLoading || groupsQuery.isError}
              >
                {isSubmitting ? s.creatingButton : s.createButton}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
