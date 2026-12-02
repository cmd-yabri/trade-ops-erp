import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/apiClient";

export type GLType = "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";

export interface GLAccount {
  id: number;
  code: string;
  name: string;
  type: GLType;
  parent: number | null;
  system_key: string | null;
  is_active: boolean;
  notes: string;
  is_group: boolean;
  /** debit minus credit, children included */
  balance: number | string;
  debit_normal: boolean;
}

export interface FiscalYear {
  id: number;
  name: string;
  start: string;
  end: string;
  is_closed: boolean;
  closed_at: string | null;
  closing_profit: string | null;
}

export interface JournalLineRow {
  account: number;
  account_name: string;
  debit: number | string;
  credit: number | string;
}

export interface JournalRow {
  number: string;
  date: string;
  memo: string;
  kind: "AUTO" | "MANUAL" | "CLOSING";
  ref: string;
  manual_id: number | null;
  lines: JournalLineRow[];
}

export interface StatementRow {
  id: number;
  code: string;
  name: string;
  amount: number | string;
}

export interface Statements {
  start: string;
  end: string;
  income_statement: {
    income: StatementRow[];
    expenses: StatementRow[];
    income_total: number | string;
    expense_total: number | string;
    net_profit: number | string;
  };
  balance_sheet: {
    assets: StatementRow[];
    liabilities: StatementRow[];
    equity: StatementRow[];
    profit: number | string;
    asset_total: number | string;
    liability_total: number | string;
    equity_total: number | string;
    balanced: boolean;
  };
  stock_check: { book: number | string; actual: number | string; difference: number | string };
  warnings: string[];
}

export interface TrialRow {
  id: number;
  code: string;
  name: string;
  type: GLType;
  parent: number | null;
  is_group: boolean;
  debit: number | string;
  credit: number | string;
}

export interface Ledger {
  account: GLAccount;
  opening: number | string;
  closing: number | string;
  debit_normal: boolean;
  rows: {
    date: string;
    entry: string;
    ref: string;
    memo: string;
    kind: string;
    debit: number | string;
    credit: number | string;
    balance: number | string;
  }[];
}

const base = "/api/bookkeeping";
const yearParams = (year?: number | null) => (year ? { year } : {});

export const useYears = () =>
  useQuery({
    queryKey: ["bk", "years"],
    queryFn: async () => (await apiClient.get<{ years: FiscalYear[]; current: number | null }>(`${base}/years/`)).data,
  });

export const useGLAccounts = (year?: number | null) =>
  useQuery({
    queryKey: ["bk", "accounts", year],
    queryFn: async () => (await apiClient.get<GLAccount[]>(`${base}/accounts/`, { params: yearParams(year) })).data,
  });

export const useJournal = (year: number | null, start?: string, end?: string) =>
  useQuery({
    queryKey: ["bk", "journal", year, start, end],
    enabled: !!year,
    queryFn: async () =>
      (await apiClient.get<{ entries: JournalRow[]; warnings: string[] }>(`${base}/journal/`, { params: { ...yearParams(year), start, end } })).data,
  });

export const useTrialBalance = (year: number | null) =>
  useQuery({
    queryKey: ["bk", "trial", year],
    enabled: !!year,
    queryFn: async () =>
      (await apiClient.get<{ rows: TrialRow[]; debit_total: string; credit_total: string; balanced: boolean }>(`${base}/trial-balance/`, { params: yearParams(year) })).data,
  });

export const useStatements = (year: number | null) =>
  useQuery({
    queryKey: ["bk", "statements", year],
    enabled: !!year,
    queryFn: async () => (await apiClient.get<Statements>(`${base}/statements/`, { params: yearParams(year) })).data,
  });

export const useLedger = (account: number | null, year: number | null) =>
  useQuery({
    queryKey: ["bk", "ledger", account, year],
    enabled: !!account && !!year,
    queryFn: async () => (await apiClient.get<Ledger>(`${base}/accounts/${account}/ledger/`, { params: yearParams(year) })).data,
  });

function useBk<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["bk"] }) });
}

export const useSaveGLAccount = () =>
  useBk(async ({ id, data }: { id?: number; data: Partial<GLAccount> }) =>
    (id ? await apiClient.put(`${base}/accounts/${id}/`, data) : await apiClient.post(`${base}/accounts/`, data)).data);

export const useDeleteGLAccount = () => useBk(async (id: number) => (await apiClient.delete(`${base}/accounts/${id}/`)).data);

export interface EntryInput {
  date: string;
  memo: string;
  lines: { account: number; debit?: string; credit?: string; note?: string }[];
}
export const useSaveEntry = () => useBk(async (data: EntryInput) => (await apiClient.post(`${base}/journal/`, data)).data);
export const useDeleteEntry = () => useBk(async (id: number) => (await apiClient.delete(`${base}/entries/${id}/`)).data);

export const useCloseYear = () => useBk(async (id: number) => (await apiClient.post(`${base}/years/${id}/close/`)).data as { profit: string });
export const useReopenYear = () => useBk(async (id: number) => (await apiClient.post(`${base}/years/${id}/reopen/`)).data);
export const useEditYear = () =>
  useBk(async ({ id, start, end }: { id: number; start: string; end: string }) =>
    (await apiClient.put(`${base}/years/${id}/`, { start, end })).data);
