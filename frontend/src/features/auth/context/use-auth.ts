import { createContext, useContext } from "react";
import type { AuthUser, LoginPayload } from "@/features/auth/api/auth-api";

export interface FlashMessage {
  type: "info" | "success" | "warning" | "error";
  message: string;
  resyncPermissions?: boolean;
}

export interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  pendingLoginFlash?: FlashMessage | null;
  clearPendingLoginFlash?: () => void;
  login: (payload: LoginPayload) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
  hasPermission: (functionId: number) => boolean;
  hasAnyPermission: (functionIds: readonly number[]) => boolean;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
