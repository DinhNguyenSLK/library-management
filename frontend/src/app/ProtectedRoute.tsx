import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { UI_STRINGS } from "@/constants/ui-strings";
import { useAuth, type FlashMessage } from "@/features/auth/context/use-auth";

export interface ProtectedRouteProps {
  children: ReactNode;
  /** All specified `MaChucNang` permission IDs must be granted on the live user. */
  requiredPermissions?: readonly number[];
}

export function ProtectedRoute({
  children,
  requiredPermissions,
}: ProtectedRouteProps) {
  const { user, isLoading, pendingLoginFlash, hasPermission } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <p className="text-sm text-slate-600">{UI_STRINGS.app.loading}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={pendingLoginFlash ? { flash: pendingLoginFlash } : undefined}
      />
    );
  }

  if (
    requiredPermissions &&
    requiredPermissions.length > 0 &&
    !requiredPermissions.every((permissionId) => hasPermission(permissionId))
  ) {
    return (
      <Navigate
        to="/"
        replace
        state={{
          flash: {
            type: "error",
            message: UI_STRINGS.errors.forbidden,
            resyncPermissions: true,
          } satisfies FlashMessage,
        }}
      />
    );
  }

  return <>{children}</>;
}
