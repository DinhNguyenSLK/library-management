import { apiRequest } from "@/lib/api-client";

export interface DashboardSummary {
  total_readers: number;
  circulating_copies: number;
  borrowed_copies: number;
  overdue_copies: number;
}

export function getDashboardSummaryApi(): Promise<DashboardSummary> {
  return apiRequest<DashboardSummary>("/dashboard/summary", {
    method: "GET",
  });
}
