import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  getMeApi,
  loginApi,
  logoutApi,
  type AuthUser,
  type LoginPayload,
} from "@/features/auth/api/auth-api";
import {
  AuthContext,
  type AuthContextValue,
  type FlashMessage,
} from "@/features/auth/context/use-auth";
import { clearReturnFlowState } from "@/features/circulation/lib/return-draft";
import { ApiError, registerApiInterceptors } from "@/lib/api-client";
import { clearToasts } from "@/lib/toast-store";
import { UI_STRINGS } from "@/constants/ui-strings";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [pendingLoginFlash, setPendingLoginFlash] =
    useState<FlashMessage | null>(null);
  const userRef = useRef<AuthUser | null>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const clearPendingLoginFlash = useCallback(() => {
    setPendingLoginFlash(null);
  }, []);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const handleUnauthorizedRedirect = useCallback(
    (message?: string) => {
      const flash: FlashMessage = {
        type: "error",
        message: message || UI_STRINGS.errors.sessionExpired,
      };
      setPendingLoginFlash(flash);
      userRef.current = null;
      setUser(null);
      queryClient.clear();
      clearReturnFlowState();
      clearToasts();
      navigate("/login", {
        replace: true,
        state: { flash },
      });
    },
    [navigate, queryClient]
  );

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const me = await getMeApi({ skipAuthRedirect: true });
      userRef.current = me;
      setUser(me);
      return me;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleUnauthorizedRedirect(error.message);
        return null;
      }
      return userRef.current;
    }
  }, [handleUnauthorizedRedirect]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const me = await getMeApi({ skipAuthRedirect: true });
        if (active) {
          userRef.current = me;
          setUser(me);
        }
      } catch {
        if (active) {
          userRef.current = null;
          setUser(null);
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return registerApiInterceptors({
      onUnauthorized: (message) => {
        handleUnauthorizedRedirect(message);
      },
      onForbidden: (message) => {
        navigate("/", {
          replace: true,
          state: {
            flash: {
              type: "error",
              message: message || UI_STRINGS.errors.forbidden,
              resyncPermissions: true,
            } satisfies FlashMessage,
          },
        });
      },
    });
  }, [handleUnauthorizedRedirect, navigate]);

  const login = useCallback(
    async (payload: LoginPayload): Promise<AuthUser> => {
      const authenticated = await loginApi(payload);
      setPendingLoginFlash(null);
      clearToasts();
      queryClient.clear();
      userRef.current = authenticated;
      setUser(authenticated);
      return authenticated;
    },
    [queryClient]
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      await logoutApi();
    } catch {
      // Clear local session state even if cookie was already expired server-side.
    } finally {
      setPendingLoginFlash(null);
      userRef.current = null;
      setUser(null);
      queryClient.clear();
      clearReturnFlowState();
      clearToasts();
      navigate("/login", { replace: true });
    }
  }, [navigate, queryClient]);

  const permissionSet = useMemo(
    () => new Set(user?.permissions ?? []),
    [user?.permissions]
  );

  const hasPermission = useCallback(
    (functionId: number) => permissionSet.has(functionId),
    [permissionSet]
  );

  const hasAnyPermission = useCallback(
    (functionIds: readonly number[]) =>
      functionIds.some((id) => permissionSet.has(id)),
    [permissionSet]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      pendingLoginFlash,
      clearPendingLoginFlash,
      login,
      logout,
      refreshUser,
      hasPermission,
      hasAnyPermission,
    }),
    [
      user,
      isLoading,
      pendingLoginFlash,
      clearPendingLoginFlash,
      login,
      logout,
      refreshUser,
      hasPermission,
      hasAnyPermission,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
