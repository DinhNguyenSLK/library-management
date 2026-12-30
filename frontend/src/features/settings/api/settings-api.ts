import { apiRequest } from "@/lib/api-client";
import { normalizeTrimmedText } from "@/lib/validation";

export interface SystemSettings {
  TuoiToiThieu: number;
  TuoiToiDa: number;
  ThoiHanThe: number;
  KhoangCachNamXuatBanToiDa: number;
  SoSachMuonToiDa: number;
  SoNgayMuonToiDa: number;
  MucPhatMoiNgay: number;
  TiLeBoiThuong: number;
  ApDungPhatTraTre?: boolean;
  ApDungBoiThuong?: boolean;
}

export type SystemSettingsUpdatePayload = Partial<SystemSettings>;

export interface SystemSettingsUpdateResponse {
  changed: boolean;
  message: string;
  settings: SystemSettings;
}

export interface DamageLevel {
  id: number;
  damage_rate: number;
  compensation_rate: number;
  retires_book?: boolean;
  description: string;
}

export interface DamageLevelListResponse {
  items: DamageLevel[];
}

export interface DamageLevelUpsertPayload {
  damage_rate: number;
  compensation_rate: number;
  retires_book?: boolean;
  description: string;
}

export type CatalogResource = "reader-types" | "genres" | "authors";

export interface CatalogItem {
  id: number;
  name: string;
}

export interface CatalogListResponse {
  items: CatalogItem[];
}

export interface CatalogItemDetail {
  id: number;
  name: string;
  reference_count: number;
}

export interface MessageResponse {
  message: string;
}

export const SETTINGS_QUERY_KEY = ["settings"] as const;
export const DAMAGE_LEVELS_QUERY_KEY = ["settings", "damage-levels"] as const;

export function catalogQueryKey(resource: CatalogResource) {
  return ["catalogs", resource] as const;
}

export function getSettingsApi(): Promise<SystemSettings> {
  return apiRequest<SystemSettings>("/settings", { method: "GET" });
}

export function updateSettingsApi(
  payload: SystemSettingsUpdatePayload
): Promise<SystemSettingsUpdateResponse> {
  return apiRequest<SystemSettingsUpdateResponse>("/settings", {
    method: "PUT",
    body: payload,
  });
}

export function listDamageLevelsApi(): Promise<DamageLevelListResponse> {
  return apiRequest<DamageLevelListResponse>("/settings/damage-levels", {
    method: "GET",
  });
}

export function createDamageLevelApi(
  payload: DamageLevelUpsertPayload
): Promise<DamageLevel> {
  return apiRequest<DamageLevel>("/settings/damage-levels", {
    method: "POST",
    body: payload,
  });
}

export function updateDamageLevelApi(
  levelId: number,
  payload: DamageLevelUpsertPayload
): Promise<DamageLevel> {
  return apiRequest<DamageLevel>(`/settings/damage-levels/${levelId}`, {
    method: "PUT",
    body: payload,
  });
}

export function deleteDamageLevelApi(levelId: number): Promise<MessageResponse> {
  return apiRequest<MessageResponse>(`/settings/damage-levels/${levelId}`, {
    method: "DELETE",
  });
}

export function listCatalogApi(
  resource: CatalogResource,
  q?: string
): Promise<CatalogListResponse> {
  const params = new URLSearchParams();
  if (q) {
    const normalized = normalizeTrimmedText(q);
    if (normalized) {
      params.set("q", normalized);
    }
  }
  const qs = params.toString();
  return apiRequest<CatalogListResponse>(
    `/catalogs/${resource}${qs ? `?${qs}` : ""}`,
    { method: "GET" }
  );
}

export function getCatalogItemApi(
  resource: CatalogResource,
  id: number
): Promise<CatalogItemDetail> {
  return apiRequest<CatalogItemDetail>(`/catalogs/${resource}/${id}`, {
    method: "GET",
  });
}

export function createCatalogItemApi(
  resource: CatalogResource,
  name: string
): Promise<CatalogItem> {
  return apiRequest<CatalogItem>(`/catalogs/${resource}`, {
    method: "POST",
    body: { name },
  });
}

export function updateCatalogItemApi(
  resource: CatalogResource,
  id: number,
  name: string
): Promise<CatalogItem> {
  return apiRequest<CatalogItem>(`/catalogs/${resource}/${id}`, {
    method: "PUT",
    body: { name },
  });
}

export function deleteCatalogItemApi(
  resource: CatalogResource,
  id: number
): Promise<MessageResponse> {
  return apiRequest<MessageResponse>(`/catalogs/${resource}/${id}`, {
    method: "DELETE",
  });
}
