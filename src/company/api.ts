import type {
  AiConversationEntry,
  AiReportRecord,
  ApprovalCategory,
  AuditFinding,
  AuditLogRecord,
  CampaignRecord,
  CashAdjustmentRecord,
  CeoApprovalRecord,
  CompanySnapshotMetrics,
  CustomerRecord,
  ErpConfig,
  ErpCostRecord,
  ErpMaster,
  ErpOrderRecord,
  ExecutiveRole,
  ExpenseRecord,
  LeadRecord,
  LiabilityRecord,
  OperationsTaskRecord,
  OrderRecord,
  OtherIncomeRecord,
  PurchaseRecord,
  QuotationRecord,
  ReceivableRecord,
  TransactionRecord,
  UserRoleRecord,
  VendorRecord,
} from "../../server/types";
import type {
  PackingRateTier,
  PackingStatus,
  PackingSummarySnapshot,
  PackingType,
} from "../../server/packing-engine";
import type {
  MovingRequestRecord,
  MovingSummarySnapshot,
} from "../../server/moving-engine";

export interface CompanyDbSlice {
  usersRoles: UserRoleRecord[];
  transactions: TransactionRecord[];
  expenses: ExpenseRecord[];
  receivables: ReceivableRecord[];
  liabilities: LiabilityRecord[];
  leads: LeadRecord[];
  quotations: QuotationRecord[];
  orders: OrderRecord[];
  vendors: VendorRecord[];
  campaigns: CampaignRecord[];
  operationsTasks: OperationsTaskRecord[];
  auditLogs: AuditLogRecord[];
  ceoApprovals: CeoApprovalRecord[];
  aiReports: AiReportRecord[];
  aiConversations: AiConversationEntry[];
  bookings: any[];
  movingRequests?: MovingRequestRecord[];
  shipments: any[];
  customers: CustomerRecord[];
  sales: any[];
  erpConfig?: ErpConfig;
  erpMaster?: ErpMaster;
  erpOrders?: ErpOrderRecord[];
  purchases?: PurchaseRecord[];
  otherIncomes?: OtherIncomeRecord[];
  erpCosts?: ErpCostRecord[];
  cashAdjustments?: CashAdjustmentRecord[];
  company: {
    name?: string;
    nama?: string;
    email?: string;
    phone?: string;
    hp?: string;
    address?: string;
    alamat?: string;
  };
}

export interface CompanyStateResponse {
  db: CompanyDbSlice;
  metrics: CompanySnapshotMetrics;
  packingSummary?: PackingSummarySnapshot;
  movingSummary?: MovingSummarySnapshot;
  ceoUser: {
    email: string;
    name: string;
    uid: string;
  };
}

declare global {
  interface Window {
    __SOLAP_CLOUD?: {
      getCurrentUser?: () => { email?: string; displayName?: string; uid?: string } | null;
      getIdToken?: (forceRefresh?: boolean) => Promise<string | null>;
      signInWithGoogle?: () => Promise<any>;
      signOut?: () => Promise<any>;
      notifyStoreSaved?: (patch: Record<string, any>) => void;
    };
  }
}

export async function getCeoAuthHeaders(forceRefresh = false): Promise<Record<string, string>> {
  const token = await window.__SOLAP_CLOUD?.getIdToken?.(forceRefresh);
  if (!token) {
    throw new Error("Sesi CEO (seman8693@gmail.com) belum terautentikasi. Silakan masuk dengan Akun Google CEO.");
  }
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

async function apiJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const doFetch = async (forceRefresh: boolean) => {
    const headers = await getCeoAuthHeaders(forceRefresh);
    return fetch(url, {
      ...init,
      headers: {
        ...headers,
        ...(init.headers || {}),
      },
    });
  };
  let res = await doFetch(false);
  if (res.status === 401) {
    res = await doFetch(true);
  }
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || `HTTP ${res.status}` };
  }
  if (!res.ok) {
    throw new Error(data?.error || `Permintaan gagal (HTTP ${res.status})`);
  }
  return data as T;
}

export function fetchCompanyState(): Promise<CompanyStateResponse> {
  return apiJson<CompanyStateResponse>("/api/company/state", { method: "GET" });
}

export function createCompanyRecord<T = any>(collection: string, payload: Record<string, any>) {
  return apiJson<{
    success: boolean;
    record: T;
    approvalCreated: CeoApprovalRecord | null;
    metrics: CompanySnapshotMetrics;
  }>(`/api/company/records/${encodeURIComponent(collection)}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCompanyRecord<T = any>(
  collection: string,
  id: string,
  patch: Record<string, any>
) {
  return apiJson<{
    success: boolean;
    record: T;
    metrics: CompanySnapshotMetrics;
  }>(`/api/company/records/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function requestDeleteCompanyRecord(collection: string, id: string, reason: string) {
  return apiJson<{
    success: boolean;
    approval: CeoApprovalRecord;
    metrics: CompanySnapshotMetrics;
  }>(
    `/api/company/records/${encodeURIComponent(collection)}/${encodeURIComponent(id)}/request-delete`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    }
  );
}

export function convertQuotationToOrder(quotationId: string) {
  return apiJson<{
    success: boolean;
    order: OrderRecord;
    metrics: CompanySnapshotMetrics;
  }>(`/api/company/quotations/${encodeURIComponent(quotationId)}/convert`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function createCeoApprovalRequest(payload: {
  category: ApprovalCategory;
  title: string;
  requestedBy?: string;
  amount?: number;
  problem: string;
  verifiedFacts?: string;
  assumptions?: string;
  financialImpact?: string;
  risks?: string;
  recommendedAction?: string;
  targetModule?: string;
}) {
  return apiJson<{
    success: boolean;
    approval: CeoApprovalRecord;
    metrics: CompanySnapshotMetrics;
  }>("/api/company/approvals/request", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function decideCeoApproval(id: string, decision: "approved" | "rejected", note: string) {
  return apiJson<{
    success: boolean;
    approval: CeoApprovalRecord;
    metrics: CompanySnapshotMetrics;
  }>(`/api/company/approvals/${encodeURIComponent(id)}/decide`, {
    method: "POST",
    body: JSON.stringify({ decision, note }),
  });
}

export function chatWithExecutive(executive: ExecutiveRole, message: string) {
  return apiJson<{
    success: boolean;
    executive: ExecutiveRole;
    reply: string;
    model: string;
    entries: AiConversationEntry[];
  }>("/api/company/executives/chat", {
    method: "POST",
    body: JSON.stringify({ executive, message }),
  });
}

export function generateCeoReport(reportType: "daily" | "weekly" | "executive_brief") {
  return apiJson<{
    success: boolean;
    report: AiReportRecord;
    model: string;
  }>("/api/company/executives/report", {
    method: "POST",
    body: JSON.stringify({ reportType }),
  });
}

export function runAiAuditScan() {
  return apiJson<{
    success: boolean;
    findings: AuditFinding[];
    report: AiReportRecord;
    auditLog: AuditLogRecord;
    model: string;
  }>("/api/company/audit/scan", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function downloadCompanyBackup() {
  const headers = await getCeoAuthHeaders();
  const res = await fetch("/api/company/backup", { method: "GET", headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error || `Gagal mengunduh backup (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `solap-company-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function restoreCompanyBackup(snapshot: Record<string, any>) {
  return apiJson<{ success: boolean; metrics: CompanySnapshotMetrics }>("/api/company/backup/restore", {
    method: "POST",
    body: JSON.stringify(snapshot),
  });
}

export function updateErpConfig(patch: Partial<ErpConfig>) {
  return apiJson<{
    success: boolean;
    erpConfig: ErpConfig;
    db: CompanyDbSlice;
    metrics: CompanySnapshotMetrics;
  }>("/api/company/erp/config", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

export function updateErpMaster(patch: Partial<ErpMaster>) {
  return apiJson<{
    success: boolean;
    erpMaster: ErpMaster;
    db: CompanyDbSlice;
    metrics: CompanySnapshotMetrics;
  }>("/api/company/erp/master", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

export function shiftErpYear(fromYear: number, toYear: number) {
  return apiJson<{
    success: boolean;
    db: CompanyDbSlice;
    metrics: CompanySnapshotMetrics;
  }>("/api/company/erp/master/shift-year", {
    method: "POST",
    body: JSON.stringify({ fromYear, toYear }),
  });
}

export function resetErpModalBase() {
  return apiJson<{
    success: boolean;
    erpConfig: ErpConfig;
    metrics: CompanySnapshotMetrics;
  }>("/api/company/erp/reset-modal-base", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function importErpBackup(payload: Record<string, any>) {
  return apiJson<{
    success: boolean;
    db: CompanyDbSlice;
    metrics: CompanySnapshotMetrics;
  }>("/api/company/erp/import", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function clearErpWorkspace() {
  return apiJson<{
    success: boolean;
    db: CompanyDbSlice;
    metrics: CompanySnapshotMetrics;
  }>("/api/company/erp/clear", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function triggerEcosystemSync() {
  return apiJson<{
    success: boolean;
    mutated: boolean;
    db: CompanyDbSlice;
    metrics: CompanySnapshotMetrics;
  }>("/api/company/sync-now", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function runAutoDetectPacking() {
  return apiJson<{
    success: boolean;
    updatedCount: number;
    packingSummary: PackingSummarySnapshot;
    metrics: CompanySnapshotMetrics;
  }>("/api/company/packing/auto-detect", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function updatePackingRecord(
  source: "bookings" | "shipments",
  id: string,
  patch: {
    packingType?: PackingType;
    packingRateTier?: PackingRateTier;
    packingStatus?: PackingStatus;
    biayaPacking?: number;
    packingNote?: string;
  }
) {
  return apiJson<{
    success: boolean;
    record: any;
    packingSummary: PackingSummarySnapshot;
    metrics: CompanySnapshotMetrics;
  }>(`/api/company/packing/${encodeURIComponent(source)}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function createMovingRequest(payload: Record<string, any>) {
  return apiJson<{
    success: boolean;
    record: MovingRequestRecord;
    movingSummary: MovingSummarySnapshot;
  }>("/api/company/moving", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateMovingRequest(id: string, patch: Record<string, any>) {
  return apiJson<{
    success: boolean;
    record: MovingRequestRecord;
    movingSummary: MovingSummarySnapshot;
  }>(`/api/company/moving/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function deleteMovingRequest(id: string) {
  return apiJson<{
    success: boolean;
    movingSummary: MovingSummarySnapshot;
  }>(`/api/company/moving/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function pushCloudSnapshot(db?: Partial<CompanyDbSlice>) {
  try {
    if (db && window.__SOLAP_CLOUD?.notifyStoreSaved) {
      window.__SOLAP_CLOUD.notifyStoreSaved(db as Record<string, any>);
    }
  } catch {
    // ignore non-critical cloud queue warnings
  }
}

export function fmtIdr(val: number | null | undefined): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return "BELUM ADA DATA";
  return `Rp ${Math.round(n).toLocaleString("id-ID")}`;
}

