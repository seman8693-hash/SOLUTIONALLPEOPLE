export type ExecutiveRole =
  | "CEO"
  | "CFO"
  | "CMO"
  | "SALES"
  | "COO"
  | "LOGISTICS"
  | "AUDITOR";

export type DataAvailability = "ADA DATA" | "DATA SEBAGIAN" | "BELUM ADA DATA";

export type ApprovalCategory =
  | "transfer_payment"
  | "financial_commitment"
  | "contract"
  | "paid_ad"
  | "refund"
  | "production_change"
  | "permanent_delete";

export interface UserRoleRecord {
  id: string;
  email: string;
  name: string;
  role: "CEO" | "ADMIN" | "OPERATOR" | "AUDITOR";
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionRecord {
  id: string;
  date: string;
  type: "income" | "expense" | "transfer";
  category: string;
  description: string;
  amount: number;
  paymentStatus: "paid" | "partial" | "unpaid";
  paidAmount: number;
  supportingEvidence: string;
  responsiblePerson: string;
  refId?: string;
  sourceModule?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseRecord {
  id: string;
  date: string;
  category: "fixed" | "variable" | "cogs" | "vendor" | "marketing" | "admin";
  description: string;
  vendorId?: string;
  vendorName?: string;
  amount: number;
  paymentStatus: "paid" | "partial" | "unpaid";
  paidAmount: number;
  evidenceRef: string;
  approvedByCeo: boolean;
  approvalId?: string;
  responsiblePerson: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReceivableRecord {
  id: string;
  customerId?: string;
  customerName: string;
  invoiceId?: string;
  bookingId?: string;
  amount: number;
  paidAmount: number;
  balance: number;
  dueDate: string;
  status: "open" | "partial" | "paid" | "overdue";
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface LiabilityRecord {
  id: string;
  vendorId?: string;
  vendorName: string;
  category: string;
  description: string;
  amount: number;
  paidAmount: number;
  balance: number;
  dueDate: string;
  status: "open" | "partial" | "paid" | "overdue";
  approvalId?: string;
  createdAt: string;
  updatedAt: string;
}

export type LeadStage =
  | "NEW LEAD"
  | "CONTACTED"
  | "QUALIFIED"
  | "QUOTATION"
  | "NEGOTIATION"
  | "WON"
  | "LOST";

export interface LeadRecord {
  id: string;
  customerName: string;
  companyName: string;
  contact: string;
  serviceRequirement: string;
  estimatedValue: number;
  followUpDate: string;
  stage: LeadStage;
  campaignId?: string;
  notes: string;
  responsiblePerson: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuotationRecord {
  id: string;
  leadId?: string;
  customerName: string;
  origin: string;
  destination: string;
  mode: string;
  weightOrFleet: string;
  vendorCost: number;
  sellingPrice: number;
  estimatedMargin: number;
  validUntil: string;
  status: "draft" | "sent" | "accepted" | "rejected";
  createdByAi: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderRecord {
  id: string;
  quotationId?: string;
  bookingId?: string;
  invoiceId?: string;
  customerName: string;
  description: string;
  amount: number;
  vendorCost: number;
  grossMargin: number;
  status: "confirmed" | "in_progress" | "completed" | "cancelled";
  orderDate: string;
  updatedAt: string;
}

export interface VendorRecord {
  id: string;
  name: string;
  serviceType: string;
  routes: string;
  contact: string;
  pic: string;
  paymentTerms: string;
  rating: number;
  status: "active" | "inactive";
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignRecord {
  id: string;
  name: string;
  channel: string;
  budget: number;
  spent: number;
  leadsCount: number;
  qualifiedLeadsCount: number;
  ordersCount: number;
  attributedRevenue: number;
  status: "draft" | "pending_approval" | "active" | "paused" | "completed";
  paidAdApprovalId?: string;
  startDate: string;
  endDate: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface OperationsTaskRecord {
  id: string;
  title: string;
  sopRef: string;
  assignee: string;
  priority: "low" | "medium" | "high" | "critical";
  status: "todo" | "in_progress" | "blocked" | "done";
  dueDate: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  timestamp: string;
  actor: string;
  actorRole: string;
  action: string;
  module: string;
  entityId: string;
  severity: "info" | "warning" | "critical";
  summary: string;
  details?: string;
}

export interface CeoApprovalRecord {
  id: string;
  category: ApprovalCategory;
  title: string;
  requestedBy: string;
  amount: number;
  problem: string;
  verifiedFacts: string;
  assumptions: string;
  financialImpact: string;
  risks: string;
  recommendedAction: string;
  targetModule: string;
  targetEntityId?: string;
  payload?: Record<string, any>;
  status: "pending" | "approved" | "rejected";
  decisionNote?: string;
  decidedBy?: string;
  decidedAt?: string;
  createdAt: string;
}

export interface AiReportRecord {
  id: string;
  reportType: "daily" | "weekly" | "executive_brief" | "audit_scan";
  period: string;
  generatedBy: ExecutiveRole;
  summary: string;
  sections: Array<{ title: string; executive: ExecutiveRole; content: string }>;
  recommendations: string[];
  createdAt: string;
}

export interface AiConversationEntry {
  id: string;
  executive: ExecutiveRole;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  model?: string;
}

export interface DashboardMetricCard {
  key: string;
  label: string;
  value: number | string | null;
  formatted: string;
  period: string;
  status: DataAvailability;
  source: string;
  detail?: string;
}

export interface AuditFinding {
  id: string;
  severity: "low" | "medium" | "high" | "critical";
  module: string;
  entityId: string;
  title: string;
  description: string;
  recommendation: string;
}

export interface OperationalAlert {
  id: string;
  severity: "warning" | "critical";
  module: string;
  title: string;
  detail: string;
}

export interface CompanySnapshotMetrics {
  reportingPeriod: string;
  generatedAt: string;
  metrics: {
    totalRevenue: DashboardMetricCard;
    cashReceived: DashboardMetricCard;
    totalExpenses: DashboardMetricCard;
    availableCash: DashboardMetricCard;
    outstandingReceivables: DashboardMetricCard;
    outstandingLiabilities: DashboardMetricCard;
    grossProfit: DashboardMetricCard;
    netProfit: DashboardMetricCard;
    bepProgress: DashboardMetricCard;
    activeSalesLeads: DashboardMetricCard;
    confirmedOrders: DashboardMetricCard;
    activeShipments: DashboardMetricCard;
    operationalAlerts: DashboardMetricCard;
    auditFindings: DashboardMetricCard;
  };
  bepDetails: {
    fixedCosts: number;
    variableAndDirectCosts: number;
    recognizedRevenue: number;
    contributionMarginRatio: number | null;
    bepRevenue: number | null;
    bepProgressPct: number | null;
    missingInputs: string[];
  };
  alerts: OperationalAlert[];
  auditFindings: AuditFinding[];
  pipelineCounts: Record<LeadStage, number>;
  pendingApprovalsCount: number;
  counts: Record<string, number>;
}
