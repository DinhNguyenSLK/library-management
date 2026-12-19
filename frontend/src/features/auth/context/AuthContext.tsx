import {
  useCallback,
  useEffect,
  useMemo,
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
import { registerApiInterceptors } from "@/lib/api-client";
import { UI_STRINGS } from "@/constants/ui-strings";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const me = await getMeApi({ skipAuthRedirect: true });
      setUser(me);
      return me;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const me = await getMeApi({ skipAuthRedirect: true });
        if (active) {
          setUser(me);
        }
      } catch {
        if (active) {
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
        setUser(null);
        queryClient.clear();
        navigate("/login", {
          replace: true,
          state: {
            flash: {
              type: "error",
              message: message || UI_STRINGS.errors.sessionExpired,
            } satisfies FlashMessage,
          },
        });
      },
      onForbidden: (message) => {
        void refreshUser();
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
  }, [navigate, queryClient, refreshUser]);

  const login = useCallback(
    async (payload: LoginPayload): Promise<AuthUser> => {
      const authenticated = await loginApi(payload);
      queryClient.clear();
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
      setUser(null);
      queryClient.clear();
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
      login,
      logout,
      refreshUser,
      hasPermission,
      hasAnyPermission,
    }),
    [user, isLoading, login, logout, refreshUser, hasPermission, hasAnyPermission]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
