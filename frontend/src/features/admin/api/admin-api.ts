import { apiRequest } from "@/lib/api-client";
import { normalizeTrimmedText } from "@/lib/validation";

export interface AccountSummary {
  username: string;
  full_name: string;
  group_id: number;
  group_name: string;
  is_self: boolean;
}

export interface AccountListResponse {
  items: AccountSummary[];
}

export interface AccountRecord {
  username: string;
  full_name: string;
  group_id: number;
  group_name: string;
}

export interface AccountDetail {
  username: string;
  full_name: string;
  group_id: number;
  group_name: string;
  is_self: boolean;
  is_last_admin: boolean;
}

export interface AccountCreatePayload {
  full_name: string;
  group_id: number;
  username: string;
  password: string;
}

export interface AccountUpdatePayload {
  full_name: string;
  group_id: number;
  new_password?: string;
}

export interface UserGroupSummary {
  id: number;
  name: string;
  account_count: number;
  is_admin_group: boolean;
}

export interface UserGroupListResponse {
  items: UserGroupSummary[];
}

export interface UserGroupCreateResponse {
  id: number;
  name: string;
  account_count: number;
  permission_ids: number[];
}

export interface UserGroupDetail {
  id: number;
  name: string;
  account_count: number;
  is_admin_group: boolean;
  is_current_user_group: boolean;
  permission_ids: number[];
}

export interface GroupPermissionsUpdateResponse {
  id: number;
  name: string;
  permission_ids: number[];
  message: string;
}

export interface SystemFunctionItem {
  id: number;
  name: string;
}

export interface SystemFunctionListResponse {
  items: SystemFunctionItem[];
}

export interface AdminMessageResponse {
  message: string;
}

export const ACCOUNTS_QUERY_KEY = ["admin", "accounts"] as const;
export const GROUPS_QUERY_KEY = ["admin", "groups"] as const;
export const FUNCTIONS_QUERY_KEY = ["admin", "functions"] as const;

export function listAccountsApi(params?: {
  q?: string;
  group_id?: number;
}): Promise<AccountListResponse> {
  const search = new URLSearchParams();
  if (params?.q) {
    const normalized = normalizeTrimmedText(params.q);
    if (normalized) {
      search.set("q", normalized);
    }
  }
  if (params?.group_id !== undefined) {
    search.set("group_id", String(params.group_id));
  }
  const qs = search.toString();
  return apiRequest<AccountListResponse>(`/accounts${qs ? `?${qs}` : ""}`, {
    method: "GET",
  });
}

export function createAccountApi(
  payload: AccountCreatePayload
): Promise<AccountRecord> {
  return apiRequest<AccountRecord>("/accounts", {
    method: "POST",
    body: payload,
  });
}

export function getAccountDetailApi(username: string): Promise<AccountDetail> {
  return apiRequest<AccountDetail>(`/accounts/${encodeURIComponent(username)}`, {
    method: "GET",
  });
}

export function updateAccountApi(
  username: string,
  payload: AccountUpdatePayload
): Promise<AccountRecord> {
  return apiRequest<AccountRecord>(`/accounts/${encodeURIComponent(username)}`, {
    method: "PUT",
    body: payload,
  });
}

export function deleteAccountApi(
  username: string
): Promise<AdminMessageResponse> {
  return apiRequest<AdminMessageResponse>(
    `/accounts/${encodeURIComponent(username)}`,
    { method: "DELETE" }
  );
}

export function listGroupsApi(): Promise<UserGroupListResponse> {
  return apiRequest<UserGroupListResponse>("/groups", { method: "GET" });
}

export function createGroupApi(
  name: string,
  permissionIds: number[] = []
): Promise<UserGroupCreateResponse> {
  return apiRequest<UserGroupCreateResponse>("/groups", {
    method: "POST",
    body: { name, permission_ids: permissionIds },
  });
}

export function getGroupDetailApi(groupId: number): Promise<UserGroupDetail> {
  return apiRequest<UserGroupDetail>(`/groups/${groupId}`, { method: "GET" });
}

export function updateGroupPermissionsApi(
  groupId: number,
  permissionIds: number[]
): Promise<GroupPermissionsUpdateResponse> {
  return apiRequest<GroupPermissionsUpdateResponse>(
    `/groups/${groupId}/permissions`,
    {
      method: "PUT",
      body: { permission_ids: permissionIds },
    }
  );
}

export function deleteGroupApi(groupId: number): Promise<AdminMessageResponse> {
  return apiRequest<AdminMessageResponse>(`/groups/${groupId}`, {
    method: "DELETE",
  });
}

export function listFunctionsApi(): Promise<SystemFunctionListResponse> {
  return apiRequest<SystemFunctionListResponse>("/functions", { method: "GET" });
}
