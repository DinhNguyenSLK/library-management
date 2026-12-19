import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BookOpen, Eye, EyeOff } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UI_STRINGS } from "@/constants/ui-strings";
import { useAuth, type FlashMessage } from "@/features/auth/context/use-auth";
import { ApiError } from "@/lib/api-client";

interface LocationState {
  flash?: FlashMessage;
}

/**
 * MH01 — Login ("Màn hình Đăng nhập") matching Tables 5.2–5.3.
 */
export function LoginPage() {
  const { user, isLoading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as LocationState | null;

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>(
    () => locationState?.flash?.message ?? ""
  );

  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isLoading && user) {
      navigate("/", { replace: true });
    }
  }, [isLoading, user, navigate]);

  useEffect(() => {
    if (locationState?.flash) {
      setErrorMessage(locationState.flash.message);
      // Clear flash state so browser refresh does not replay it.
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, locationState, navigate]);

  useEffect(() => {
    if (!isLoading && !user) {
      usernameRef.current?.focus();
    }
  }, [isLoading, user]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setErrorMessage(UI_STRINGS.login.usernameRequired);
      usernameRef.current?.focus();
      return;
    }
    if (trimmedUsername.length > 50) {
      setErrorMessage(UI_STRINGS.login.usernameTooLong);
      usernameRef.current?.focus();
      return;
    }
    if (!password) {
      setErrorMessage(UI_STRINGS.login.passwordRequired);
      passwordRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    setErrorMessage("");
    try {
      await login({ username: trimmedUsername, password });
      navigate("/", { replace: true });
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.message);
        if (error.status === 401) {
          setPassword("");
          setShowPassword(false);
          setTimeout(() => passwordRef.current?.focus(), 0);
        }
      } else {
        setErrorMessage(UI_STRINGS.errors.unexpectedError);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <p className="text-sm text-slate-600">{UI_STRINGS.app.loading}</p>
      </div>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md">
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="space-y-2 pb-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#1E3A5F] text-white shadow-xs">
              <BookOpen className="h-6 w-6" aria-hidden="true" />
            </div>
            <CardTitle
              id="lblTieuDe"
              data-testid="lblTieuDe"
              className="text-2xl font-bold tracking-tight text-[#1E3A5F]"
            >
              {UI_STRINGS.app.title}
            </CardTitle>
            <CardDescription className="text-sm font-medium text-slate-600">
              {UI_STRINGS.login.subtitle}
            </CardDescription>
          </CardHeader>

          <CardContent>
            {errorMessage ? (
              <Alert
                id="lblThongBaoLoi"
                data-testid="lblThongBaoLoi"
                variant="error"
                className="mb-5"
              >
                {errorMessage}
              </Alert>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-2">
                <Label htmlFor="txtTenDangNhap">{UI_STRINGS.login.usernameLabel}</Label>
                <Input
                  ref={usernameRef}
                  id="txtTenDangNhap"
                  data-testid="txtTenDangNhap"
                  name="username"
                  type="text"
                  autoComplete="username"
                  maxLength={50}
                  placeholder={UI_STRINGS.login.usernamePlaceholder}
                  value={username}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (errorMessage) {
                      setErrorMessage("");
                    }
                  }}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="txtMatKhau">{UI_STRINGS.login.passwordLabel}</Label>
                <div className="relative">
                  <Input
                    ref={passwordRef}
                    id="txtMatKhau"
                    data-testid="txtMatKhau"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder={UI_STRINGS.login.passwordPlaceholder}
                    value={password}
                    disabled={isSubmitting}
                    className="pr-10"
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorMessage) {
                        setErrorMessage("");
                      }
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
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <Button
                id="butDangNhap"
                data-testid="butDangNhap"
                type="submit"
                disabled={isSubmitting}
                className="mt-2 w-full"
              >
                {isSubmitting
                  ? UI_STRINGS.login.submittingButton
                  : UI_STRINGS.login.submitButton}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
