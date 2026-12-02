import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/apiClient";

export interface RepProfile {
  id: string;
  username: string;
  name: string;
  is_active: boolean;
  phone: string;
  notes: string;
  monthly_target: string | number;
  car: number | null;
  car_name: string;
}

export interface RepStats {
  orders: number;
  sales: string | number;
  collected: string | number;
  debt: string | number;
  open_orders: number;
  clients: number;
  last_sale_at: string | null;
  last_payment_at: string | null;
  profit?: string | number;
}

export interface RepRow extends RepProfile {
  period: RepStats;
  month_sales: string | number;
  progress: number | null;
}

export interface CarStockRow {
  product: number;
  name: string;
  unit: string;
  quantity: number | string;
  price: string | number;
  value_at_price: string | number;
  value_at_cost?: string | number;
}

export interface RepDetail {
  profile: RepProfile;
  start: string;
  end: string;
  period: RepStats;
  month: RepStats;
  target: string | number;
  progress: number | null;
  series: { date: string; sales: string | number; collected: string | number; orders: number }[];
  clients: { name: string; account: number | null; orders: number; total: string | number; paid: string | number; debt: string | number }[];
  orders: { id: number; client: string; date: string; finalized: boolean; total: string | number; paid: string | number; remaining: string | number }[];
  car_stock: CarStockRow[];
}

export interface MySummary {
  profile: RepProfile;
  today: RepStats;
  month: RepStats;
  target: string | number;
  progress: number | null;
  car_stock: CarStockRow[];
}

export const useReps = (start: string, end: string) =>
  useQuery({
    queryKey: ["reps", "list", start, end],
    queryFn: async () => (await apiClient.get<{ reps: RepRow[] }>("/api/reps/", { params: { start, end } })).data.reps,
  });

export const useRepDetail = (id: string | null, start: string, end: string) =>
  useQuery({
    queryKey: ["reps", "detail", id, start, end],
    enabled: !!id,
    queryFn: async () => (await apiClient.get<RepDetail>(`/api/reps/${id}/`, { params: { start, end } })).data,
  });

export const useMySummary = (enabled = true) =>
  useQuery({
    queryKey: ["reps", "me"],
    enabled,
    refetchInterval: 60_000,
    queryFn: async () => (await apiClient.get<MySummary>("/api/reps/me/")).data,
  });

export const useSaveRepProfile = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: { car?: number | null; monthly_target?: string; phone?: string; notes?: string } }) =>
      (await apiClient.put(`/api/reps/${id}/`, data)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["reps"] }),
  });
};
