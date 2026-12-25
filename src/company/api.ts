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
import {
  cloudClearErpWorkspace,
  cloudConvertQuotationToOrder,
  cloudCreateCeoApprovalRequest,
  cloudCreateCompanyRecord,
  cloudCreateMovingRequest,
  cloudDecideCeoApproval,
  cloudDeleteMovingRequest,
  cloudDownloadCompanyBackup,
  cloudFetchCompanyState,
  cloudImportErpBackup,
  cloudRequestDeleteCompanyRecord,
  cloudResetErpModalBase,
  cloudRestoreCompanyBackup,
  cloudRunAutoDetectPacking,
  cloudShiftErpYear,
  cloudTriggerEcosystemSync,
  cloudUpdateCompanyRecord,
  cloudUpdateErpConfig,
  cloudUpdateErpMaster,
  cloudUpdateMovingRequest,
  cloudUpdatePackingRecord,
  isStaticCloudMode,
  markStaticCloudMode,
} from "./cloud-fallback";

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
      getState?: () => {
        ready: boolean;
        signedIn: boolean;
        email: string;
        displayName: string;
        emailVerified: boolean;
        isAdmin: boolean;
      };
      getCurrentUser?: () => { email?: string; displayName?: string; uid?: string } | null;
      getIdToken?: (forceRefresh?: boolean) => Promise<string | null>;
      signInWithGoogle?: () => Promise<any>;
      signOut?: () => Promise<any>;
      notifyStoreSaved?: (patch: Record<string, any>) => void;
      notifyMovingCreated?: (item: Record<string, any>) => Promise<any>;
      pullAllFromCloud?: () => Promise<Record<string, any>>;
      pushPatchToCloud?: (patch: Record<string, any>) => Promise<any>;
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

class StaticHostFallbackError extends Error {
  constructor() {
    super("STATIC_HOST_MODE");
    this.name = "StaticHostFallbackError";
  }
}

async function withCloudFallback<T>(serverCall: () => Promise<T>, cloudCall: () => Promise<T>): Promise<T> {
  if (isStaticCloudMode()) return cloudCall();
  try {
    return await serverCall();
  } catch (err) {
    if (err instanceof StaticHostFallbackError) {
      markStaticCloudMode();
      return cloudCall();
    }
    throw err;
  }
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
  const contentType = res.headers.get("content-type") || "";
  const text = await res.text();
  const looksLikeHtml =
    contentType.includes("text/html") || /^\s*<!doctype\s+html/i.test(text);
  if (looksLikeHtml) {
    throw new StaticHostFallbackError();
  }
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
  return withCloudFallback(
    () => apiJson<CompanyStateResponse>("/api/company/state", { method: "GET" }),
    () => cloudFetchCompanyState()
  );
}

export function createCompanyRecord<T = any>(collection: string, payload: Record<string, any>) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        record: T;
        approvalCreated: CeoApprovalRecord | null;
        metrics: CompanySnapshotMetrics;
      }>(`/api/company/records/${encodeURIComponent(collection)}`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    () => cloudCreateCompanyRecord<T>(collection, payload)
  );
}

export function updateCompanyRecord<T = any>(
  collection: string,
  id: string,
  patch: Record<string, any>
) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        record: T;
        metrics: CompanySnapshotMetrics;
      }>(`/api/company/records/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    () => cloudUpdateCompanyRecord<T>(collection, id, patch)
  );
}

export function requestDeleteCompanyRecord(collection: string, id: string, reason: string) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        approval: CeoApprovalRecord;
        metrics: CompanySnapshotMetrics;
      }>(
        `/api/company/records/${encodeURIComponent(collection)}/${encodeURIComponent(id)}/request-delete`,
        {
          method: "POST",
          body: JSON.stringify({ reason }),
        }
      ),
    () => cloudRequestDeleteCompanyRecord(collection, id, reason)
  );
}

export function convertQuotationToOrder(quotationId: string) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        order: OrderRecord;
        metrics: CompanySnapshotMetrics;
      }>(`/api/company/quotations/${encodeURIComponent(quotationId)}/convert`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    () => cloudConvertQuotationToOrder(quotationId)
  );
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
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        approval: CeoApprovalRecord;
        metrics: CompanySnapshotMetrics;
      }>("/api/company/approvals/request", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    () => cloudCreateCeoApprovalRequest(payload)
  );
}

export function decideCeoApproval(id: string, decision: "approved" | "rejected", note: string) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        approval: CeoApprovalRecord;
        metrics: CompanySnapshotMetrics;
      }>(`/api/company/approvals/${encodeURIComponent(id)}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision, note }),
      }),
    () => cloudDecideCeoApproval(id, decision, note)
  );
}

export function chatWithExecutive(executive: ExecutiveRole, message: string) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        executive: ExecutiveRole;
        reply: string;
        model: string;
        entries: AiConversationEntry[];
      }>("/api/company/executives/chat", {
        method: "POST",
        body: JSON.stringify({ executive, message }),
      }),
    async () => {
      throw new Error("Chat eksekutif otomatis memerlukan server Node.js aktif. Fitur data Panel, Keuangan, ERP, Packing, dan Pindahan tetap berjalan penuh via Firestore.");
    }
  );
}

export function generateCeoReport(reportType: "daily" | "weekly" | "executive_brief") {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        report: AiReportRecord;
        model: string;
      }>("/api/company/executives/report", {
        method: "POST",
        body: JSON.stringify({ reportType }),
      }),
    async () => {
      throw new Error("Ringkasan otomatis memerlukan server Node.js aktif.");
    }
  );
}

export function runAiAuditScan() {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        findings: AuditFinding[];
        report: AiReportRecord;
        auditLog: AuditLogRecord;
        model: string;
      }>("/api/company/audit/scan", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    async () => {
      throw new Error("Pemindaian audit otomatis memerlukan server Node.js aktif.");
    }
  );
}

export async function downloadCompanyBackup() {
  if (isStaticCloudMode()) {
    return cloudDownloadCompanyBackup();
  }
  const headers = await getCeoAuthHeaders();
  const res = await fetch("/api/company/backup", { method: "GET", headers });
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("text/html")) {
    markStaticCloudMode();
    return cloudDownloadCompanyBackup();
  }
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
  return withCloudFallback(
    () =>
      apiJson<{ success: boolean; metrics: CompanySnapshotMetrics }>("/api/company/backup/restore", {
        method: "POST",
        body: JSON.stringify(snapshot),
      }),
    () => cloudRestoreCompanyBackup(snapshot)
  );
}

export function updateErpConfig(patch: Partial<ErpConfig>) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        erpConfig: ErpConfig;
        db: CompanyDbSlice;
        metrics: CompanySnapshotMetrics;
      }>("/api/company/erp/config", {
        method: "PUT",
        body: JSON.stringify(patch),
      }),
    () => cloudUpdateErpConfig(patch)
  );
}

export function updateErpMaster(patch: Partial<ErpMaster>) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        erpMaster: ErpMaster;
        db: CompanyDbSlice;
        metrics: CompanySnapshotMetrics;
      }>("/api/company/erp/master", {
        method: "PUT",
        body: JSON.stringify(patch),
      }),
    () => cloudUpdateErpMaster(patch)
  );
}

export function shiftErpYear(fromYear: number, toYear: number) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        db: CompanyDbSlice;
        metrics: CompanySnapshotMetrics;
      }>("/api/company/erp/master/shift-year", {
        method: "POST",
        body: JSON.stringify({ fromYear, toYear }),
      }),
    () => cloudShiftErpYear(fromYear, toYear)
  );
}

export function resetErpModalBase() {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        erpConfig: ErpConfig;
        metrics: CompanySnapshotMetrics;
      }>("/api/company/erp/reset-modal-base", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    () => cloudResetErpModalBase()
  );
}

export function importErpBackup(payload: Record<string, any>) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        db: CompanyDbSlice;
        metrics: CompanySnapshotMetrics;
      }>("/api/company/erp/import", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    () => cloudImportErpBackup(payload)
  );
}

export function clearErpWorkspace() {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        db: CompanyDbSlice;
        metrics: CompanySnapshotMetrics;
      }>("/api/company/erp/clear", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    () => cloudClearErpWorkspace()
  );
}

export function triggerEcosystemSync() {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        mutated: boolean;
        db: CompanyDbSlice;
        metrics: CompanySnapshotMetrics;
      }>("/api/company/sync-now", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    () => cloudTriggerEcosystemSync()
  );
}

export function runAutoDetectPacking() {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        updatedCount: number;
        packingSummary: PackingSummarySnapshot;
        metrics: CompanySnapshotMetrics;
      }>("/api/company/packing/auto-detect", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    () => cloudRunAutoDetectPacking()
  );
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
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        record: any;
        packingSummary: PackingSummarySnapshot;
        metrics: CompanySnapshotMetrics;
      }>(`/api/company/packing/${encodeURIComponent(source)}/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    () => cloudUpdatePackingRecord(source, id, patch)
  );
}

export function createMovingRequest(payload: Record<string, any>) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        record: MovingRequestRecord;
        movingSummary: MovingSummarySnapshot;
      }>("/api/company/moving", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    () => cloudCreateMovingRequest(payload)
  );
}

export function updateMovingRequest(id: string, patch: Record<string, any>) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        record: MovingRequestRecord;
        movingSummary: MovingSummarySnapshot;
      }>(`/api/company/moving/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    () => cloudUpdateMovingRequest(id, patch)
  );
}

export function deleteMovingRequest(id: string) {
  return withCloudFallback(
    () =>
      apiJson<{
        success: boolean;
        movingSummary: MovingSummarySnapshot;
      }>(`/api/company/moving/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    () => cloudDeleteMovingRequest(id)
  );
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

