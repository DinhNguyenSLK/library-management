import { apiRequest } from "@/lib/api-client";

export interface AuthUser {
  username: string;
  full_name: string;
  group_id: number;
  group_name: string;
  permissions: number[];
}

export interface LoginPayload {
  username: string;
  password: string;
}

export interface ChangePasswordPayload {
  old_password: string;
  new_password: string;
}

export interface MessageResponse {
  message: string;
}

export function loginApi(payload: LoginPayload): Promise<AuthUser> {
  return apiRequest<AuthUser>("/auth/login", {
    method: "POST",
    body: payload,
    skipAuthRedirect: true,
  });
}

export function logoutApi(): Promise<MessageResponse> {
  return apiRequest<MessageResponse>("/auth/logout", {
    method: "POST",
    skipAuthRedirect: true,
  });
}

export function getMeApi(options?: { skipAuthRedirect?: boolean }): Promise<AuthUser> {
  return apiRequest<AuthUser>("/auth/me", {
    method: "GET",
    skipAuthRedirect: options?.skipAuthRedirect ?? false,
  });
}

export function changePasswordApi(
  payload: ChangePasswordPayload
): Promise<MessageResponse> {
  return apiRequest<MessageResponse>("/auth/change-password", {
    method: "PUT",
    body: payload,
  });
}
