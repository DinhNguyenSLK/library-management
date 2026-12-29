import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BookOpen, CheckCircle2, Eye, EyeOff } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
import { UI_STRINGS } from "@/constants/ui-strings";
import { useAuth, type FlashMessage } from "@/features/auth/context/use-auth";
import { ApiError } from "@/lib/api-client";
import { MAX_PASSWORD_LENGTH, normalizeTrimmedText } from "@/lib/validation";

interface LocationState {
  flash?: FlashMessage;
}

/**
 * MH01 — Login ("Màn hình Đăng nhập") matching Tables 5.2–5.3.
 */
export function LoginPage() {
  const { user, isLoading, pendingLoginFlash, clearPendingLoginFlash, login } =
    useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as LocationState | null;

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>(
    () => locationState?.flash?.message ?? pendingLoginFlash?.message ?? ""
  );

  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = `${UI_STRINGS.login.subtitle} — ${UI_STRINGS.app.shortTitle}`;
  }, []);

  useEffect(() => {
    if (!isLoading && user) {
      navigate("/", { replace: true });
    }
  }, [isLoading, user, navigate]);

  useEffect(() => {
    const incomingFlash = locationState?.flash ?? pendingLoginFlash;
    if (incomingFlash) {
      setErrorMessage(incomingFlash.message);
      clearPendingLoginFlash?.();
      if (locationState?.flash) {
        // Clear flash state so browser refresh does not replay it.
        navigate(location.pathname, { replace: true, state: null });
      }
    }
  }, [
    clearPendingLoginFlash,
    location.pathname,
    locationState,
    navigate,
    pendingLoginFlash,
  ]);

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

    const normalizedUsername = normalizeTrimmedText(username);
    if (!normalizedUsername) {
      setErrorMessage(UI_STRINGS.login.usernameRequired);
      usernameRef.current?.focus();
      return;
    }
    if (normalizedUsername.length > 50) {
      setErrorMessage(UI_STRINGS.login.usernameTooLong);
      usernameRef.current?.focus();
      return;
    }
    if (!password) {
      setErrorMessage(UI_STRINGS.login.passwordRequired);
      passwordRef.current?.focus();
      return;
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      setErrorMessage(UI_STRINGS.login.passwordTooLong);
      passwordRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    setErrorMessage("");
    try {
      await login({ username: normalizedUsername, password });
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
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-4">
        <p className="text-sm text-slate-600">{UI_STRINGS.app.loading}</p>
      </div>
    );
  }

  const highlights = [
    UI_STRINGS.login.heroFeatureReaders,
    UI_STRINGS.login.heroFeatureCirculation,
    UI_STRINGS.login.heroFeatureReports,
  ];

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-4 py-10">
      <div className="flat-card grid w-full max-w-[960px] overflow-hidden rounded-2xl border border-slate-200/90 bg-white md:grid-cols-12">
        {/* Left Forest Emerald Brand Panel */}
        <section className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#2E7E65] via-[#2B765F] to-[#1D5444] p-9 text-white md:col-span-5 md:flex">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-white/8"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-20 -left-14 h-64 w-64 rounded-full bg-white/6"
          />

          <div className="relative space-y-6">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
              <BookOpen className="h-6 w-6 text-white" aria-hidden="true" />
            </div>

            <div className="space-y-3">
              <span className="inline-flex items-center rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-medium text-white">
                {UI_STRINGS.login.heroBadge}
              </span>
              <h2 className="text-2xl font-bold leading-snug tracking-tight text-white">
                {UI_STRINGS.app.shortTitle}
              </h2>
              <p className="text-sm leading-relaxed text-emerald-50/85">
                {UI_STRINGS.login.heroDescription}
              </p>
            </div>
          </div>

          <ul className="relative space-y-3 pt-8">
            {highlights.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2.5 text-xs leading-relaxed text-emerald-50/90"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-200"
                  aria-hidden="true"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Right Clean White Login Form Panel */}
        <section className="flex flex-col justify-center p-8 sm:p-11 md:col-span-7">
          <div className="mx-auto w-full max-w-[380px] space-y-6">
            <div className="space-y-2 text-center md:text-left">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-[#BFE0D4] bg-[#ECF6F2] text-[#2D7A62] md:hidden">
                <BookOpen className="h-5 w-5" aria-hidden="true" />
              </div>
              <h1
                id="lblTieuDe"
                data-testid="lblTieuDe"
                className="text-2xl font-bold tracking-tight text-slate-900"
              >
                {UI_STRINGS.app.title}
              </h1>
              <p className="text-sm text-slate-500">{UI_STRINGS.login.subtitle}</p>
            </div>

            {errorMessage ? (
              <Alert
                id="lblThongBaoLoi"
                data-testid="lblThongBaoLoi"
                variant="error"
              >
                {errorMessage}
              </Alert>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              <RequiredFieldsLegend />

              <div className="space-y-1.5">
                <Label htmlFor="txtTenDangNhap" required>
                  {UI_STRINGS.login.usernameLabel}
                </Label>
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

              <div className="space-y-1.5">
                <Label htmlFor="txtMatKhau" required>
                  {UI_STRINGS.login.passwordLabel}
                </Label>
                <div className="relative">
                  <Input
                    ref={passwordRef}
                    id="txtMatKhau"
                    data-testid="txtMatKhau"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    maxLength={MAX_PASSWORD_LENGTH}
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
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 transition-colors hover:text-slate-700 cursor-pointer"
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
                size="lg"
                disabled={isSubmitting}
                className="mt-1 w-full"
              >
                {isSubmitting
                  ? UI_STRINGS.login.submittingButton
                  : UI_STRINGS.login.submitButton}
              </Button>
            </form>
          </div>
        </section>
      </div>
    </main>
  );
}
