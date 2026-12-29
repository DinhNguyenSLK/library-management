import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
import { UI_STRINGS } from "@/constants/ui-strings";
import { changePasswordApi } from "@/features/auth/api/auth-api";
import { useAuth } from "@/features/auth/context/use-auth";
import { ApiError } from "@/lib/api-client";
import { isValidNewPassword, MAX_PASSWORD_LENGTH } from "@/lib/validation";

interface BannerState {
  variant: "success" | "warning" | "error";
  message: string;
}

/**
 * MH03 — Change Password ("Màn hình Đổi mật khẩu") matching Tables 5.6–5.7.
 */
export function ChangePasswordPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [showOld, setShowOld] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [banner, setBanner] = useState<BannerState | null>(null);

  const oldPasswordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    oldPasswordRef.current?.focus();
  }, []);

  function evaluateInlineValidation(nextNew: string, nextConfirm: string) {
    if (nextNew.length > MAX_PASSWORD_LENGTH) {
      setBanner({
        variant: "warning",
        message: UI_STRINGS.changePassword.passwordTooLong,
      });
      return;
    }
    if (nextNew.length > 0 && !isValidNewPassword(nextNew)) {
      setBanner({
        variant: "warning",
        message: UI_STRINGS.changePassword.newPasswordInvalid,
      });
      return;
    }
    if (nextConfirm.length > 0 && nextConfirm !== nextNew) {
      setBanner({
        variant: "warning",
        message: UI_STRINGS.changePassword.confirmPasswordMismatch,
      });
      return;
    }
    setBanner((current) =>
      current?.variant === "warning" || current?.variant === "error" ? null : current
    );
  }

  function handleCancel() {
    setOldPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowOld(false);
    setShowNew(false);
    setShowConfirm(false);
    setBanner(null);
    navigate("/");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    if (!oldPassword) {
      setBanner({ variant: "error", message: UI_STRINGS.changePassword.oldPasswordRequired });
      oldPasswordRef.current?.focus();
      return;
    }
    if (oldPassword.length > MAX_PASSWORD_LENGTH) {
      setBanner({ variant: "error", message: UI_STRINGS.changePassword.passwordTooLong });
      oldPasswordRef.current?.focus();
      return;
    }
    if (!newPassword) {
      setBanner({ variant: "error", message: UI_STRINGS.changePassword.newPasswordRequired });
      return;
    }
    if (newPassword.length > MAX_PASSWORD_LENGTH) {
      setBanner({ variant: "error", message: UI_STRINGS.changePassword.passwordTooLong });
      return;
    }
    if (!isValidNewPassword(newPassword)) {
      setBanner({ variant: "error", message: UI_STRINGS.changePassword.newPasswordInvalid });
      return;
    }
    if (!confirmPassword) {
      setBanner({
        variant: "error",
        message: UI_STRINGS.changePassword.confirmPasswordRequired,
      });
      return;
    }
    if (confirmPassword !== newPassword) {
      setBanner({
        variant: "error",
        message: UI_STRINGS.changePassword.confirmPasswordMismatch,
      });
      return;
    }

    setIsSubmitting(true);
    setBanner(null);

    try {
      const response = await changePasswordApi({
        old_password: oldPassword,
        new_password: newPassword,
      });
      setBanner({
        variant: "success",
        message: response.message || UI_STRINGS.changePassword.successMessage,
      });
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setShowOld(false);
      setShowNew(false);
      setShowConfirm(false);
    } catch (error) {
      if (error instanceof ApiError) {
        setBanner({ variant: "error", message: error.message });
        if (error.code === "INVALID_OLD_PASSWORD") {
          setOldPassword("");
          setShowOld(false);
          setTimeout(() => oldPasswordRef.current?.focus(), 0);
        }
      } else {
        setBanner({ variant: "error", message: UI_STRINGS.errors.unexpectedError });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        icon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
        title={UI_STRINGS.changePassword.pageTitle}
        subtitle={UI_STRINGS.changePassword.subtitle}
      />

      <Card>
        <CardContent className="space-y-5 pt-6">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {UI_STRINGS.changePassword.usernameLabel}
            </p>
            <p
              id="lblTenDangNhap"
              data-testid="lblTenDangNhap"
              className="font-mono text-sm font-semibold text-slate-900"
            >
              {user?.username ?? "—"}
            </p>
          </div>

          {banner ? (
            <Alert
              id="lblThongBao"
              data-testid="lblThongBao"
              variant={banner.variant}
            >
              {banner.message}
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <RequiredFieldsLegend />

            <div className="space-y-2">
              <Label htmlFor="txtMatKhauCu" required>
                {UI_STRINGS.changePassword.oldPasswordLabel}
              </Label>
              <div className="relative">
                <Input
                  ref={oldPasswordRef}
                  id="txtMatKhauCu"
                  data-testid="txtMatKhauCu"
                  type={showOld ? "text" : "password"}
                  autoComplete="current-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  placeholder={UI_STRINGS.changePassword.oldPasswordPlaceholder}
                  value={oldPassword}
                  disabled={isSubmitting}
                  className="pr-10"
                  onChange={(e) => {
                    setOldPassword(e.target.value);
                    if (banner?.variant !== "warning") {
                      setBanner(null);
                    }
                  }}
                />
                <button
                  id="butHienAnMatKhauCu"
                  data-testid="butHienAnMatKhauCu"
                  type="button"
                  tabIndex={-1}
                  aria-label={
                    showOld
                      ? UI_STRINGS.login.hidePasswordAria
                      : UI_STRINGS.login.showPasswordAria
                  }
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-700 cursor-pointer"
                  onClick={() => setShowOld((prev) => !prev)}
                >
                  {showOld ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="txtMatKhauMoi" required>
                {UI_STRINGS.changePassword.newPasswordLabel}
              </Label>
              <div className="relative">
                <Input
                  id="txtMatKhauMoi"
                  data-testid="txtMatKhauMoi"
                  type={showNew ? "text" : "password"}
                  autoComplete="new-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  placeholder={UI_STRINGS.changePassword.newPasswordPlaceholder}
                  value={newPassword}
                  disabled={isSubmitting}
                  className="pr-10"
                  onChange={(e) => {
                    const next = e.target.value;
                    setNewPassword(next);
                    evaluateInlineValidation(next, confirmPassword);
                  }}
                />
                <button
                  id="butHienAnMatKhauMoi"
                  data-testid="butHienAnMatKhauMoi"
                  type="button"
                  tabIndex={-1}
                  aria-label={
                    showNew
                      ? UI_STRINGS.login.hidePasswordAria
                      : UI_STRINGS.login.showPasswordAria
                  }
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-700 cursor-pointer"
                  onClick={() => setShowNew((prev) => !prev)}
                >
                  {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="text-xs text-slate-500">
                {UI_STRINGS.changePassword.newPasswordHint}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="txtXacNhanMatKhauMoi" required>
                {UI_STRINGS.changePassword.confirmPasswordLabel}
              </Label>
              <div className="relative">
                <Input
                  id="txtXacNhanMatKhauMoi"
                  data-testid="txtXacNhanMatKhauMoi"
                  type={showConfirm ? "text" : "password"}
                  autoComplete="new-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  placeholder={UI_STRINGS.changePassword.confirmPasswordPlaceholder}
                  value={confirmPassword}
                  disabled={isSubmitting}
                  className="pr-10"
                  onChange={(e) => {
                    const next = e.target.value;
                    setConfirmPassword(next);
                    evaluateInlineValidation(newPassword, next);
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

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
              <Button
                id="butHuy"
                data-testid="butHuy"
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={handleCancel}
              >
                {UI_STRINGS.changePassword.cancelButton}
              </Button>
              <Button
                id="butLuuMatKhau"
                data-testid="butLuuMatKhau"
                type="submit"
                disabled={isSubmitting}
              >
                {isSubmitting
                  ? UI_STRINGS.changePassword.savingButton
                  : UI_STRINGS.changePassword.saveButton}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
