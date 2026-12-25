import { buildCompanyMetrics } from "../../server/finance-engine";
import {
  buildPackingMetadataPatch,
  buildPackingSummary,
  type PackingRateTier,
  type PackingStatus,
  type PackingType,
} from "../../server/packing-engine";
import {
  buildMovingSummary,
  normalizeMovingRecord,
  type MovingRequestRecord,
  type MovingSummarySnapshot,
} from "../../server/moving-engine";
import {
  defaultErpConfig,
  defaultErpMaster,
  normalizeErpConfig,
  normalizeErpMaster,
  syncEcosystemConnections,
} from "../../server/erp-engine";
import type {
  AuditLogRecord,
  CeoApprovalRecord,
  CompanySnapshotMetrics,
  ErpConfig,
  ErpMaster,
  OrderRecord,
} from "../../server/types";
import type { CompanyDbSlice, CompanyStateResponse } from "./api";

const ADMIN_EMAIL = "seman8693@gmail.com";

const ALLOWED_COLLECTIONS: Record<string, string> = {
  usersRoles: "USR",
  transactions: "TRX",
  expenses: "EXP",
  receivables: "AR",
  liabilities: "AP",
  leads: "LED",
  quotations: "QUO",
  orders: "ORD",
  vendors: "VND",
  campaigns: "CMP",
  operationsTasks: "OPS",
  ceoApprovals: "APR",
  aiReports: "RPT",
  erpOrders: "SLP",
  purchases: "PUR",
  otherIncomes: "INC",
  erpCosts: "C",
  cashAdjustments: "CF",
  bookings: "BKG",
  shipments: "SHP",
  customers: "CUS",
  sales: "INV",
};

let cachedDb: Record<string, any> | null = null;
let staticModeDetected = false;

export function isStaticCloudMode(): boolean {
  return staticModeDetected;
}

export function markStaticCloudMode(): void {
  staticModeDetected = true;
}

function getCloudBridge(): any {
  return (window as any).__SOLAP_CLOUD;
}

function requireCeoCloudAdmin() {
  const cloud = getCloudBridge();
  const st = cloud?.getState?.();
  if (!st || !st.signedIn) {
    throw new Error(`Sesi CEO (${ADMIN_EMAIL}) belum terautentikasi. Silakan masuk dengan Akun Google CEO.`);
  }
  if (!st.isAdmin || String(st.email || "").toLowerCase() !== ADMIN_EMAIL) {
    throw new Error(`Akses ditolak. Hanya akun Google CEO terverifikasi (${ADMIN_EMAIL}) yang diizinkan.`);
  }
  return {
    cloud,
    ceoUser: {
      email: String(st.email || ADMIN_EMAIL),
      name: String(st.displayName || "CEO SOLAP"),
      uid: String(cloud?.getCurrentUser?.()?.uid || "ceo-cloud"),
    },
  };
}

function makeEmptyDb(): Record<string, any> {
  return {
    products: [],
    shippingRates: [],
    vendorRates: [],
    bookings: [],
    movingRequests: [],
    bpjsRequests: [],
    builderRequests: [],
    websiteRequests: [],
    scrapRequests: [],
    shipments: [],
    customers: [],
    sales: [],
    usersRoles: [],
    transactions: [],
    expenses: [],
    receivables: [],
    liabilities: [],
    leads: [],
    quotations: [],
    orders: [],
    vendors: [],
    campaigns: [],
    operationsTasks: [],
    ceoApprovals: [],
    aiReports: [],
    aiConversations: [],
    auditLogs: [],
    erpConfig: defaultErpConfig(),
    erpMaster: defaultErpMaster(),
    erpOrders: [],
    purchases: [],
    otherIncomes: [],
    erpCosts: [],
    cashAdjustments: [],
    company: {
      nama: "SOLUTION ALL PEOPLE",
      email: ADMIN_EMAIL,
    },
  };
}

function makeId(prefix: string): string {
  const rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
  const ts = Date.now().toString(36).slice(-4).toUpperCase();
  return `${prefix}-${ts}${rnd}`;
}

function makeAudit(action: string, summary: string, severity: "info" | "warning" | "critical" = "info", entityId = "cloud"): AuditLogRecord {
  return {
    id: makeId("LOG"),
    timestamp: new Date().toISOString(),
    actor: ADMIN_EMAIL,
    actorRole: "CEO",
    action,
    module: "cloud-mode",
    entityId,
    summary,
    details: summary,
    severity,
  };
}

function toDbSlice(raw: Record<string, any>): CompanyDbSlice {
  return {
    usersRoles: Array.isArray(raw.usersRoles) ? raw.usersRoles : [],
    transactions: Array.isArray(raw.transactions) ? raw.transactions : [],
    expenses: Array.isArray(raw.expenses) ? raw.expenses : [],
    receivables: Array.isArray(raw.receivables) ? raw.receivables : [],
    liabilities: Array.isArray(raw.liabilities) ? raw.liabilities : [],
    leads: Array.isArray(raw.leads) ? raw.leads : [],
    quotations: Array.isArray(raw.quotations) ? raw.quotations : [],
    orders: Array.isArray(raw.orders) ? raw.orders : [],
    vendors: Array.isArray(raw.vendors) ? raw.vendors : [],
    campaigns: Array.isArray(raw.campaigns) ? raw.campaigns : [],
    operationsTasks: Array.isArray(raw.operationsTasks) ? raw.operationsTasks : [],
    auditLogs: Array.isArray(raw.auditLogs) ? raw.auditLogs : [],
    ceoApprovals: Array.isArray(raw.ceoApprovals) ? raw.ceoApprovals : [],
    aiReports: Array.isArray(raw.aiReports) ? raw.aiReports : [],
    aiConversations: Array.isArray(raw.aiConversations) ? raw.aiConversations : [],
    bookings: Array.isArray(raw.bookings) ? raw.bookings : [],
    movingRequests: Array.isArray(raw.movingRequests) ? raw.movingRequests : [],
    shipments: Array.isArray(raw.shipments) ? raw.shipments : [],
    customers: Array.isArray(raw.customers) ? raw.customers : [],
    sales: Array.isArray(raw.sales) ? raw.sales : [],
    erpConfig: raw.erpConfig ? normalizeErpConfig(raw.erpConfig) : defaultErpConfig(),
    erpMaster: raw.erpMaster ? normalizeErpMaster(raw.erpMaster) : defaultErpMaster(),
    erpOrders: Array.isArray(raw.erpOrders) ? raw.erpOrders : [],
    purchases: Array.isArray(raw.purchases) ? raw.purchases : [],
    otherIncomes: Array.isArray(raw.otherIncomes) ? raw.otherIncomes : [],
    erpCosts: Array.isArray(raw.erpCosts) ? raw.erpCosts : [],
    cashAdjustments: Array.isArray(raw.cashAdjustments) ? raw.cashAdjustments : [],
    company: raw.company && typeof raw.company === "object" ? raw.company : { nama: "SOLUTION ALL PEOPLE" },
  };
}

async function ensureLoaded(): Promise<{ db: Record<string, any>; ceoUser: CompanyStateResponse["ceoUser"] }> {
  const { cloud, ceoUser } = requireCeoCloudAdmin();
  if (!cachedDb) {
    const pulled = await cloud.pullAllFromCloud();
    cachedDb = { ...makeEmptyDb(), ...(pulled || {}) };
    cachedDb.erpConfig = normalizeErpConfig(cachedDb.erpConfig);
    cachedDb.erpMaster = normalizeErpMaster(cachedDb.erpMaster);
  }
  return { db: cachedDb, ceoUser };
}

async function commitPatch(patchKeys: string[], audit?: AuditLogRecord) {
  const { cloud } = requireCeoCloudAdmin();
  if (!cachedDb) return;
  const patch: Record<string, any> = {};
  for (const k of patchKeys) {
    patch[k] = cachedDb[k];
  }
  if (audit) {
    cachedDb.auditLogs = [audit, ...(Array.isArray(cachedDb.auditLogs) ? cachedDb.auditLogs : [])].slice(0, 250);
    patch.auditLogs = [audit];
  }
  await cloud.pushPatchToCloud(patch);
}

export async function cloudFetchCompanyState(): Promise<CompanyStateResponse> {
  const { cloud, ceoUser } = requireCeoCloudAdmin();
  const pulled = await cloud.pullAllFromCloud();
  const merged: Record<string, any> = { ...makeEmptyDb(), ...(pulled || {}) };
  merged.erpConfig = normalizeErpConfig(merged.erpConfig);
  merged.erpMaster = normalizeErpMaster(merged.erpMaster);
  cachedDb = merged;
  const metrics = buildCompanyMetrics(merged);
  const packingSummary = buildPackingSummary(merged);
  const movingSummary = buildMovingSummary(merged);
  return {
    db: toDbSlice(merged),
    metrics,
    packingSummary,
    movingSummary,
    ceoUser,
  };
}

export async function cloudCreateCompanyRecord<T = any>(collection: string, payload: Record<string, any>) {
  const prefix = ALLOWED_COLLECTIONS[collection];
  if (!prefix) {
    throw new Error(`Koleksi tidak didukung: ${collection}`);
  }
  const { db } = await ensureLoaded();
  const now = new Date().toISOString();
  const id = String(payload?.id || makeId(prefix)).trim();
  const record: any = {
    ...payload,
    id,
    createdAt: payload?.createdAt || now,
    updatedAt: now,
  };
  const prevList = Array.isArray(db[collection]) ? db[collection] : [];
  db[collection] = [record, ...prevList];
  await commitPatch([collection], makeAudit("CREATE_RECORD", `Menambah data ${collection} (${id})`));
  return {
    success: true,
    record: record as T,
    approvalCreated: null as CeoApprovalRecord | null,
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudUpdateCompanyRecord<T = any>(
  collection: string,
  id: string,
  patch: Record<string, any>
) {
  if (!ALLOWED_COLLECTIONS[collection]) {
    throw new Error(`Koleksi tidak didukung: ${collection}`);
  }
  const { db } = await ensureLoaded();
  const list = Array.isArray(db[collection]) ? [...db[collection]] : [];
  const idx = list.findIndex((r: any) => String(r?.id) === String(id));
  if (idx < 0) throw new Error(`Data ${id} tidak ditemukan di ${collection}.`);
  const updated = {
    ...list[idx],
    ...patch,
    id: list[idx].id,
    updatedAt: new Date().toISOString(),
  };
  list[idx] = updated;
  db[collection] = list;
  await commitPatch([collection], makeAudit("UPDATE_RECORD", `Memperbarui ${collection} (${id})`));
  return {
    success: true,
    record: updated as T,
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudRequestDeleteCompanyRecord(collection: string, id: string, reason: string) {
  if (!ALLOWED_COLLECTIONS[collection]) {
    throw new Error(`Koleksi tidak didukung: ${collection}`);
  }
  const { db } = await ensureLoaded();
  const approval: CeoApprovalRecord = {
    id: makeId("APR"),
    category: "permanent_delete",
    title: `Permintaan Hapus ${collection} (${id})`,
    requestedBy: ADMIN_EMAIL,
    amount: 0,
    problem: reason || `Penghapusan permanen data ${id} dari ${collection}.`,
    verifiedFacts: `Tercatat di Firestore collection ${collection}.`,
    assumptions: "",
    financialImpact: "Perlu verifikasi CEO sebelum dihapus.",
    risks: "Data yang dihapus tidak dapat dikembalikan.",
    recommendedAction: "Setujui hanya jika data memang duplikat atau dibatalkan.",
    targetModule: collection,
    targetEntityId: id,
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  db.ceoApprovals = [approval, ...(Array.isArray(db.ceoApprovals) ? db.ceoApprovals : [])];
  await commitPatch(["ceoApprovals"], makeAudit("REQUEST_DELETE", `Ajukan hapus ${collection} (${id})`, "warning", id));
  return {
    success: true,
    approval,
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudConvertQuotationToOrder(quotationId: string) {
  const { db } = await ensureLoaded();
  const quotas = Array.isArray(db.quotations) ? [...db.quotations] : [];
  const qIdx = quotas.findIndex((q: any) => String(q?.id) === String(quotationId));
  if (qIdx < 0) throw new Error("Penawaran tidak ditemukan.");
  const q = quotas[qIdx];
  const now = new Date().toISOString();
  const amount = Number(q.amount) || 0;
  const vendorCost = Number(q.vendorCost) || 0;
  const order: OrderRecord = {
    id: makeId("ORD"),
    quotationId: q.id,
    customerName: q.customerName || "Pelanggan",
    description: q.description || q.route || `Order dari penawaran ${q.id}`,
    amount,
    vendorCost,
    grossMargin: Math.max(0, amount - vendorCost),
    status: "confirmed",
    orderDate: now.slice(0, 10),
    updatedAt: now,
  };
  quotas[qIdx] = { ...q, status: "accepted", updatedAt: now };
  db.quotations = quotas;
  db.orders = [order, ...(Array.isArray(db.orders) ? db.orders : [])];
  await commitPatch(["quotations", "orders"], makeAudit("CONVERT_QUOTATION", `Konversi ${quotationId} -> ${order.id}`, "info", order.id));
  return {
    success: true,
    order,
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudCreateCeoApprovalRequest(payload: Record<string, any>) {
  const { db } = await ensureLoaded();
  const approval: CeoApprovalRecord = {
    id: makeId("APR"),
    category: payload.category || "production_change",
    title: String(payload.title || "Persetujuan CEO"),
    requestedBy: String(payload.requestedBy || ADMIN_EMAIL),
    amount: Number(payload.amount) || 0,
    problem: String(payload.problem || ""),
    verifiedFacts: String(payload.verifiedFacts || ""),
    assumptions: String(payload.assumptions || ""),
    financialImpact: String(payload.financialImpact || ""),
    risks: String(payload.risks || ""),
    recommendedAction: String(payload.recommendedAction || ""),
    targetModule: String(payload.targetModule || "ceo-approvals"),
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  db.ceoApprovals = [approval, ...(Array.isArray(db.ceoApprovals) ? db.ceoApprovals : [])];
  await commitPatch(["ceoApprovals"], makeAudit("CREATE_APPROVAL", approval.title, "info", approval.id));
  return {
    success: true,
    approval,
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudDecideCeoApproval(id: string, decision: "approved" | "rejected", note: string) {
  const { db } = await ensureLoaded();
  const list = Array.isArray(db.ceoApprovals) ? [...db.ceoApprovals] : [];
  const idx = list.findIndex((a: any) => String(a?.id) === String(id));
  if (idx < 0) throw new Error("Approval tidak ditemukan.");
  const target = list[idx];
  const updated: CeoApprovalRecord = {
    ...target,
    status: decision,
    decisionNote: note || "",
    decidedAt: new Date().toISOString(),
    decidedBy: ADMIN_EMAIL,
  };
  list[idx] = updated;
  db.ceoApprovals = list;

  const touched = ["ceoApprovals"];
  if (
    decision === "approved" &&
    target.category === "permanent_delete" &&
    target.targetModule &&
    target.targetEntityId &&
    ALLOWED_COLLECTIONS[target.targetModule]
  ) {
    const col = target.targetModule;
    db[col] = (Array.isArray(db[col]) ? db[col] : []).filter((r: any) => String(r?.id) !== String(target.targetEntityId));
    touched.push(col);
  }
  await commitPatch(touched, makeAudit("DECIDE_APPROVAL", `${decision.toUpperCase()}: ${target.title}`, "info", id));
  return {
    success: true,
    approval: updated,
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudRunAutoDetectPacking() {
  const { db } = await ensureLoaded();
  let updatedCount = 0;
  const now = new Date().toISOString();
  const scanList = (arr: any[]) =>
    arr.map((rec) => {
      if (!rec || typeof rec !== "object") return rec;
      const meta = buildPackingMetadataPatch(rec);
      updatedCount++;
      return { ...rec, ...meta, packingUpdatedAt: now };
    });
  db.bookings = scanList(Array.isArray(db.bookings) ? db.bookings : []);
  db.shipments = scanList(Array.isArray(db.shipments) ? db.shipments : []);
  await commitPatch(["bookings", "shipments"], makeAudit("PACKING_AUTO_DETECT", `Auto-deteksi ${updatedCount} item packing`));
  return {
    success: true,
    updatedCount,
    packingSummary: buildPackingSummary(db),
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudUpdatePackingRecord(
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
  const { db } = await ensureLoaded();
  const list = Array.isArray(db[source]) ? [...db[source]] : [];
  const idx = list.findIndex((r: any) => String(r?.id) === String(id));
  if (idx < 0) throw new Error(`Data ${id} tidak ditemukan di ${source}.`);
  const meta = buildPackingMetadataPatch(list[idx], patch);
  const updated = {
    ...list[idx],
    ...meta,
    packingUpdatedAt: new Date().toISOString(),
  };
  list[idx] = updated;
  db[source] = list;
  await commitPatch([source], makeAudit("UPDATE_PACKING", `Update packing ${source} (${id})`));
  return {
    success: true,
    record: updated,
    packingSummary: buildPackingSummary(db),
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudCreateMovingRequest(payload: Record<string, any>): Promise<{
  success: boolean;
  record: MovingRequestRecord;
  movingSummary: MovingSummarySnapshot;
}> {
  const { db } = await ensureLoaded();
  const now = new Date().toISOString();
  const id = String(payload?.id || `MOV-${Math.floor(1000 + Math.random() * 9000)}`).toUpperCase();
  const normalized = normalizeMovingRecord({
    ...payload,
    id,
    sumber: "admin",
    createdAt: now,
    updatedAt: now,
  });
  if (!normalized) throw new Error("Data pindahan tidak valid.");
  db.movingRequests = [normalized, ...(Array.isArray(db.movingRequests) ? db.movingRequests : [])];
  await commitPatch(["movingRequests"], makeAudit("CREATE_MOVING", `Tambah order pindahan ${normalized.id}`));
  return {
    success: true,
    record: normalized,
    movingSummary: buildMovingSummary(db),
  };
}

export async function cloudUpdateMovingRequest(id: string, patch: Record<string, any>) {
  const { db } = await ensureLoaded();
  const list = Array.isArray(db.movingRequests) ? [...db.movingRequests] : [];
  const idx = list.findIndex((r: any) => String(r?.id).toUpperCase() === String(id).toUpperCase());
  if (idx < 0) throw new Error(`Permintaan pindahan ${id} tidak ditemukan.`);
  const normalized = normalizeMovingRecord({
    ...list[idx],
    ...patch,
    id: list[idx].id,
    createdAt: list[idx].createdAt,
    updatedAt: new Date().toISOString(),
  });
  if (!normalized) throw new Error("Perubahan data pindahan tidak valid.");
  list[idx] = normalized;
  db.movingRequests = list;
  await commitPatch(["movingRequests"], makeAudit("UPDATE_MOVING", `Update order pindahan ${normalized.id}`));
  return {
    success: true,
    record: normalized,
    movingSummary: buildMovingSummary(db),
  };
}

export async function cloudDeleteMovingRequest(id: string) {
  const { db } = await ensureLoaded();
  db.movingRequests = (Array.isArray(db.movingRequests) ? db.movingRequests : []).filter(
    (r: any) => String(r?.id).toUpperCase() !== String(id).toUpperCase()
  );
  await commitPatch(["movingRequests"], makeAudit("DELETE_MOVING", `Hapus order pindahan ${id}`, "warning"));
  return {
    success: true,
    movingSummary: buildMovingSummary(db),
  };
}

export async function cloudUpdateErpConfig(patch: Partial<ErpConfig>) {
  const { db } = await ensureLoaded();
  db.erpConfig = normalizeErpConfig({ ...(db.erpConfig || {}), ...patch });
  await commitPatch(["erpConfig"], makeAudit("UPDATE_ERP_CONFIG", "Memperbarui konfigurasi Mini-ERP"));
  return {
    success: true,
    erpConfig: db.erpConfig as ErpConfig,
    db: toDbSlice(db),
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudUpdateErpMaster(patch: Partial<ErpMaster>) {
  const { db } = await ensureLoaded();
  db.erpMaster = normalizeErpMaster({ ...(db.erpMaster || {}), ...patch });
  await commitPatch(["erpMaster"], makeAudit("UPDATE_ERP_MASTER", "Memperbarui master Mini-ERP"));
  return {
    success: true,
    erpMaster: db.erpMaster as ErpMaster,
    db: toDbSlice(db),
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudShiftErpYear(fromYear: number, toYear: number) {
  const { db } = await ensureLoaded();
  const f = String(fromYear);
  const t = String(toYear);
  const replacePrefix = (arr: any[], key: string) =>
    (Array.isArray(arr) ? arr : []).map((it) => {
      if (it && typeof it[key] === "string" && it[key].startsWith(f + "-")) {
        return { ...it, [key]: t + it[key].slice(f.length) };
      }
      return it;
    });
  db.erpOrders = replacePrefix(db.erpOrders, "date");
  db.purchases = replacePrefix(db.purchases, "date");
  db.otherIncomes = replacePrefix(db.otherIncomes, "date");
  db.erpCosts = replacePrefix(db.erpCosts, "date");
  db.cashAdjustments = replacePrefix(db.cashAdjustments, "date");
  await commitPatch(
    ["erpOrders", "purchases", "otherIncomes", "erpCosts", "cashAdjustments"],
    makeAudit("SHIFT_ERP_YEAR", `Geser tahun Mini-ERP ${fromYear} -> ${toYear}`)
  );
  return {
    success: true,
    db: toDbSlice(db),
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudResetErpModalBase() {
  const { db } = await ensureLoaded();
  db.erpConfig = normalizeErpConfig({ ...(db.erpConfig || {}), modalAwal: 0, modalKerja: 0 });
  await commitPatch(["erpConfig"], makeAudit("RESET_ERP_MODAL", "Reset modal dasar Mini-ERP"));
  return {
    success: true,
    erpConfig: db.erpConfig as ErpConfig,
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudImportErpBackup(payload: Record<string, any>) {
  const { db } = await ensureLoaded();
  const touched: string[] = [];
  if (payload.erpConfig) {
    db.erpConfig = normalizeErpConfig(payload.erpConfig);
    touched.push("erpConfig");
  }
  if (payload.erpMaster) {
    db.erpMaster = normalizeErpMaster(payload.erpMaster);
    touched.push("erpMaster");
  }
  for (const k of ["erpOrders", "purchases", "otherIncomes", "erpCosts", "cashAdjustments"]) {
    if (Array.isArray(payload[k])) {
      db[k] = payload[k];
      touched.push(k);
    }
  }
  await commitPatch(touched, makeAudit("IMPORT_ERP", "Import backup data Mini-ERP"));
  return {
    success: true,
    db: toDbSlice(db),
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudClearErpWorkspace() {
  const { db } = await ensureLoaded();
  db.erpOrders = [];
  db.purchases = [];
  db.otherIncomes = [];
  db.erpCosts = [];
  db.cashAdjustments = [];
  await commitPatch(
    ["erpOrders", "purchases", "otherIncomes", "erpCosts", "cashAdjustments"],
    makeAudit("CLEAR_ERP", "Membersihkan workspace Mini-ERP", "warning")
  );
  return {
    success: true,
    db: toDbSlice(db),
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudTriggerEcosystemSync() {
  const { db } = await ensureLoaded();
  const mutated = syncEcosystemConnections(db);
  if (mutated) {
    await commitPatch(
      ["erpOrders", "erpCosts", "otherIncomes", "bookings", "sales", "orders", "expenses"],
      makeAudit("ECOSYSTEM_SYNC", "Sinkronisasi ekosistem via Cloud Firestore")
    );
  }
  return {
    success: true,
    mutated,
    db: toDbSlice(db),
    metrics: buildCompanyMetrics(db),
  };
}

export async function cloudDownloadCompanyBackup() {
  const { db } = await ensureLoaded();
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `solap-company-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const ALLOWED_RESTORE_KEYS = [
  "company",
  "promoBanner",
  "showcase",
  "ftlConfig",
  "shippingRates",
  "vendorRates",
  "bookings",
  "movingRequests",
  "shipments",
  "customers",
  "sales",
  "kpiTarget",
  "kriLimit",
  "transactions",
  "expenses",
  "receivables",
  "liabilities",
  "leads",
  "quotations",
  "orders",
  "vendors",
  "campaigns",
  "operationsTasks",
  "ceoApprovals",
  "aiReports",
  "erpConfig",
  "erpMaster",
  "erpOrders",
  "purchases",
  "otherIncomes",
  "erpCosts",
  "cashAdjustments",
];

export async function cloudRestoreCompanyBackup(snapshot: Record<string, any>) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new Error("Format file backup JSON tidak valid.");
  }
  const { db } = await ensureLoaded();
  const touched: string[] = [];
  for (const k of ALLOWED_RESTORE_KEYS) {
    if (k in snapshot) {
      const v = snapshot[k];
      if (Array.isArray(v) || (v && typeof v === "object") || typeof v === "number") {
        db[k] = v;
        touched.push(k);
      }
    }
  }
  if (touched.length === 0) {
    throw new Error("Tidak ada bagian data yang valid di dalam file backup.");
  }
  await commitPatch(
    touched,
    makeAudit("BACKUP_RESTORE", `Recovery/restore snapshot (${touched.length} bagian). Audit log lama tetap utuh.`, "warning")
  );
  return {
    success: true,
    metrics: buildCompanyMetrics(db) as CompanySnapshotMetrics,
  };
}
