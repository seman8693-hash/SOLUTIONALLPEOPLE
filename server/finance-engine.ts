import { buildErpSummary, evalErpOrder } from "./erp-engine.js";
import type {
  AuditFinding,
  CompanySnapshotMetrics,
  DashboardMetricCard,
  DataAvailability,
  LeadStage,
  OperationalAlert,
} from "./types.js";

function num(val: any): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function fmtRp(val: number): string {
  const sign = val < 0 ? "-" : "";
  return `${sign}Rp ${Math.abs(Math.round(val)).toLocaleString("id-ID")}`;
}

export function buildCompanyMetrics(db: Record<string, any>): CompanySnapshotMetrics {
  const erpSummary = buildErpSummary(db);
  const sales = Array.isArray(db.sales) ? db.sales : [];
  const bookings = Array.isArray(db.bookings) ? db.bookings : [];
  const shipments = Array.isArray(db.shipments) ? db.shipments : [];
  const transactions = Array.isArray(db.transactions) ? db.transactions : [];
  const expenses = Array.isArray(db.expenses) ? db.expenses : [];
  const receivables = Array.isArray(db.receivables) ? db.receivables : [];
  const liabilities = Array.isArray(db.liabilities) ? db.liabilities : [];
  const leads = Array.isArray(db.leads) ? db.leads : [];
  const quotations = Array.isArray(db.quotations) ? db.quotations : [];
  const orders = Array.isArray(db.orders) ? db.orders : [];
  const campaigns = Array.isArray(db.campaigns) ? db.campaigns : [];
  const operationsTasks = Array.isArray(db.operationsTasks) ? db.operationsTasks : [];
  const ceoApprovals = Array.isArray(db.ceoApprovals) ? db.ceoApprovals : [];
  const vendors = Array.isArray(db.vendors) ? db.vendors : [];

  const erpOrders = Array.isArray(db.erpOrders) ? db.erpOrders : [];
  const erpCosts = Array.isArray(db.erpCosts) ? db.erpCosts : [];
  const purchases = Array.isArray(db.purchases) ? db.purchases : [];
  const otherIncomes = Array.isArray(db.otherIncomes) ? db.otherIncomes : [];
  const cashAdjustments = Array.isArray(db.cashAdjustments) ? db.cashAdjustments : [];
  const erpConfig = db.erpConfig || {};

  // Manual Mini-ERP entries (entries NOT auto-synced from Cargo bookings/invoices/CRM orders/expenses so there is zero double-counting)
  const manualErpOrders = erpOrders.filter((eo: any) => {
    const st = String(eo?.status || "").toUpperCase();
    return (
      st !== "CANCELLED" &&
      st !== "BATAL" &&
      !eo?.invoiceId &&
      !eo?.bookingId &&
      !eo?.orderId
    );
  });
  const manualErpCosts = erpCosts.filter((c: any) => !c?.sourceExpenseId);
  const manualOtherIncomes = otherIncomes.filter((i: any) => !i?.sourceTransactionId);

  const now = new Date();
  const reportingPeriod = now.toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric",
  });

  // 1. Recognized Revenue (exclude unconfirmed pending bookings & cancelled orders)
  const validOrders = orders.filter((o: any) => o?.status && o.status !== "cancelled");
  const orderLinkedInvoiceIds = new Set(validOrders.map((o: any) => o?.invoiceId).filter(Boolean));
  const standaloneSales = sales.filter(
    (s: any) => s?.status !== "cancelled" && !orderLinkedInvoiceIds.has(s?.id)
  );
  const incomeTx = transactions.filter((t: any) => t?.type === "income" && !t?.refId);

  const revenueFromOrders = validOrders.reduce((acc: number, o: any) => acc + num(o.amount), 0);
  const revenueFromSales = standaloneSales.reduce(
    (acc: number, s: any) => acc + num(s.totalTagihan || s.hargaJual),
    0
  );
  const revenueFromTx = incomeTx.reduce((acc: number, t: any) => acc + num(t.amount), 0);
  const revenueFromErpManual = manualErpOrders.reduce((acc: number, o: any) => acc + num(o.gross), 0);
  const revenueFromOtherIncome = manualOtherIncomes.reduce((acc: number, i: any) => acc + num(i.amt), 0);

  const totalRevenue =
    revenueFromOrders +
    revenueFromSales +
    revenueFromTx +
    revenueFromErpManual +
    revenueFromOtherIncome;
  const hasRevenueRecords =
    validOrders.length > 0 ||
    standaloneSales.length > 0 ||
    incomeTx.length > 0 ||
    manualErpOrders.length > 0 ||
    manualOtherIncomes.length > 0;

  // 2. Cash Received (strict separation: only paid / DP paidAmount — never unpaid quotations or pending invoices)
  const cashFromSales = sales.reduce((acc: number, s: any) => {
    const tot = num(s?.totalTagihan || s?.hargaJual);
    if (s?.status === "lunas") return acc + tot;
    if (s?.status === "dp") return acc + Math.min(tot, num(s?.dpAmount));
    return acc;
  }, 0);
  const salesLinkedTxIds = new Set(sales.map((s: any) => s?.id).filter(Boolean));
  const cashFromTx = transactions
    .filter((t: any) => t?.type === "income" && (!t?.refId || !salesLinkedTxIds.has(t.refId)))
    .reduce((acc: number, t: any) => {
      if (t?.paymentStatus === "paid") return acc + num(t.amount);
      if (t?.paymentStatus === "partial") return acc + Math.min(num(t.amount), num(t.paidAmount));
      return acc;
    }, 0);
  const cashFromReceivables = receivables.reduce((acc: number, r: any) => {
    if (r?.invoiceId && salesLinkedTxIds.has(r.invoiceId)) return acc;
    return acc + num(r?.paidAmount);
  }, 0);
  const cashFromErpManual = manualErpOrders.reduce(
    (acc: number, o: any) => acc + Math.min(num(o.gross), num(o.dp)),
    0
  );
  const cashFromOtherIncome = manualOtherIncomes
    .filter((i: any) => i?.cash)
    .reduce((acc: number, i: any) => acc + num(i.amt), 0);

  const cashReceived =
    cashFromSales +
    cashFromTx +
    cashFromReceivables +
    cashFromErpManual +
    cashFromOtherIncome;
  const hasCashInput =
    sales.length > 0 ||
    transactions.length > 0 ||
    receivables.length > 0 ||
    manualErpOrders.some((o: any) => num(o.dp) > 0) ||
    manualOtherIncomes.some((i: any) => i?.cash) ||
    cashAdjustments.length > 0;

  // 3. Expenses (Fixed + Variable + Direct/Vendor COGS + Manual Mini-ERP Costs + Purchases)
  const totalExpenses = expenses.reduce((acc: number, e: any) => acc + num(e?.amount), 0);
  const expensesPaid = expenses.reduce((acc: number, e: any) => {
    if (e?.paymentStatus === "paid") return acc + num(e.amount);
    if (e?.paymentStatus === "partial") return acc + Math.min(num(e.amount), num(e.paidAmount));
    return acc;
  }, 0);
  const erpManualFixed = manualErpCosts
    .filter((c: any) => c?.cat === "FIXED_COST" || c?.cat === "ADMIN_BANK")
    .reduce((acc: number, c: any) => acc + num(c?.amt), 0);
  const erpManualVar = manualErpCosts
    .filter((c: any) => c?.cat !== "FIXED_COST" && c?.cat !== "ADMIN_BANK")
    .reduce((acc: number, c: any) => acc + num(c?.amt), 0);
  const erpManualCostsTotal = erpManualFixed + erpManualVar;

  const purchasesTotal = purchases.reduce((acc: number, p: any) => acc + num(p?.amt), 0);
  const purchasesPaid = purchases
    .filter((p: any) => Boolean(p?.paid))
    .reduce((acc: number, p: any) => acc + num(p?.amt), 0);

  const baseFixedFromRecords =
    expenses
      .filter((e: any) => e?.category === "fixed" || e?.category === "admin")
      .reduce((acc: number, e: any) => acc + num(e?.amount), 0) + erpManualFixed;
  const fixedCosts =
    baseFixedFromRecords > 0 ? baseFixedFromRecords : num(erpConfig?.fc0);

  const directCostsFromExpenses =
    expenses
      .filter((e: any) => e?.category === "cogs" || e?.category === "vendor" || e?.category === "variable")
      .reduce((acc: number, e: any) => acc + num(e?.amount), 0) + erpManualVar;
  const directCostsFromOrders = validOrders.reduce((acc: number, o: any) => acc + num(o?.vendorCost), 0);
  const directCostsFromErpManual = manualErpOrders.reduce(
    (acc: number, o: any) => acc + num(o?.pass),
    0
  );
  const directCosts =
    directCostsFromExpenses + directCostsFromOrders + directCostsFromErpManual + purchasesTotal;

  const extraExpenseTx = transactions
    .filter((t: any) => t?.type === "expense" && !t?.refId)
    .reduce((acc: number, t: any) => acc + num(t?.amount), 0);
  const extraExpenseTxPaid = transactions
    .filter((t: any) => t?.type === "expense" && !t?.refId)
    .reduce((acc: number, t: any) => {
      if (t?.paymentStatus === "paid") return acc + num(t.amount);
      if (t?.paymentStatus === "partial") return acc + Math.min(num(t.amount), num(t.paidAmount));
      return acc;
    }, 0);

  const combinedExpenses = totalExpenses + extraExpenseTx + erpManualCostsTotal + purchasesTotal;
  const combinedExpensesPaid = expensesPaid + extraExpenseTxPaid + erpManualCostsTotal + purchasesPaid;
  const hasExpenseRecords =
    expenses.length > 0 ||
    extraExpenseTx > 0 ||
    manualErpCosts.length > 0 ||
    purchases.length > 0;

  // 4. Available Cash Balance = Cash Received - Cash Paid Out + Net Cash Adjustments
  const netCashAdj = cashAdjustments.reduce(
    (acc: number, a: any) => acc + (a?.type === "IN" ? num(a?.amt) : -num(a?.amt)),
    0
  );
  const availableCash = cashReceived - combinedExpensesPaid + netCashAdj;

  // 5. Outstanding Receivables (open/partial/overdue receivables + unpaid sales + unpaid manual ERP orders & non-cash income)
  const receivableInvoiceIds = new Set(receivables.map((r: any) => r?.invoiceId).filter(Boolean));
  const arFromReceivables = receivables
    .filter((r: any) => r?.status !== "paid")
    .reduce((acc: number, r: any) => acc + Math.max(0, num(r?.amount) - num(r?.paidAmount)), 0);
  const arFromUnpaidSales = sales
    .filter((s: any) => s?.status !== "lunas" && s?.status !== "cancelled" && !receivableInvoiceIds.has(s?.id))
    .reduce((acc: number, s: any) => {
      const tot = num(s?.totalTagihan || s?.hargaJual);
      const dp = s?.status === "dp" ? Math.min(tot, num(s?.dpAmount)) : 0;
      return acc + Math.max(0, tot - dp);
    }, 0);
  const arFromErpManual = manualErpOrders.reduce(
    (acc: number, o: any) => acc + Math.max(0, num(o.gross) - num(o.dp)),
    0
  );
  const arFromOtherIncome = manualOtherIncomes
    .filter((i: any) => !i?.cash)
    .reduce((acc: number, i: any) => acc + num(i.amt), 0);
  const outstandingReceivables =
    arFromReceivables + arFromUnpaidSales + arFromErpManual + arFromOtherIncome;

  // 6. Outstanding Liabilities (open/partial/overdue liabilities + unpaid expenses + unpaid purchases + ERP READY/LOCKED fee)
  const liabilityIds = new Set(liabilities.map((l: any) => l?.id).filter(Boolean));
  const apFromLiabilities = liabilities
    .filter((l: any) => l?.status !== "paid")
    .reduce((acc: number, l: any) => acc + Math.max(0, num(l?.amount) - num(l?.paidAmount)), 0);
  const apFromUnpaidExpenses = expenses
    .filter((e: any) => e?.paymentStatus !== "paid" && !liabilityIds.has(e?.id))
    .reduce((acc: number, e: any) => acc + Math.max(0, num(e?.amount) - num(e?.paidAmount)), 0);
  const apFromUnpaidPurchases = purchases
    .filter((p: any) => !p?.paid)
    .reduce((acc: number, p: any) => acc + num(p?.amt), 0);
  const apFromErpFees = erpOrders.reduce((acc: number, eo: any) => {
    const st = String(eo?.status || "").toUpperCase();
    if (st === "CANCELLED" || st === "BATAL") return acc;
    return acc + num(eo?.fee);
  }, 0);
  const outstandingLiabilities =
    apFromLiabilities + apFromUnpaidExpenses + apFromUnpaidPurchases + apFromErpFees;

  // 7. Gross & Net Profit
  const grossProfit = totalRevenue - directCosts;
  const netProfit =
    totalRevenue - (combinedExpenses + directCostsFromOrders + directCostsFromErpManual);

  // 8. BEP Calculation (Report missing inputs if absent — never fabricate!)
  const missingInputs: string[] = [];
  if (fixedCosts <= 0) missingInputs.push("Biaya Tetap (Fixed Cost / FC Dasar Tetap)");
  if (totalRevenue <= 0) missingInputs.push("Total Revenue Terkonfirmasi");
  const contributionMargin = totalRevenue - directCosts;
  const contributionMarginRatio =
    totalRevenue > 0 ? Number((contributionMargin / totalRevenue).toFixed(4)) : null;
  if (totalRevenue > 0 && contributionMargin <= 0) {
    missingInputs.push("Contribution Margin Positif (saat ini <= 0)");
  }
  const bepRevenue =
    fixedCosts > 0 && contributionMarginRatio !== null && contributionMarginRatio > 0
      ? Math.round(fixedCosts / contributionMarginRatio)
      : null;
  const bepProgressPct =
    bepRevenue && bepRevenue > 0 ? Math.min(999, Math.round((totalRevenue / bepRevenue) * 100)) : null;

  // 9. CRM / Orders / Logistics Counts
  const pipelineCounts: Record<LeadStage, number> = {
    "NEW LEAD": 0,
    CONTACTED: 0,
    QUALIFIED: 0,
    QUOTATION: 0,
    NEGOTIATION: 0,
    WON: 0,
    LOST: 0,
  };
  for (const ld of leads) {
    const st = String(ld?.stage || "NEW LEAD").toUpperCase() as LeadStage;
    if (st in pipelineCounts) pipelineCounts[st] += 1;
  }
  const activeSalesLeads = leads.filter(
    (l: any) => l?.stage !== "WON" && l?.stage !== "LOST"
  ).length;
  const orderLinkedBookingIds = new Set(validOrders.map((o: any) => o?.bookingId).filter(Boolean));
  const extraConfirmedBookings = bookings.filter(
    (b: any) => (b?.status === "confirmed" || b?.status === "issued") && !orderLinkedBookingIds.has(b?.id)
  ).length;
  const confirmedOrdersCount =
    validOrders.length +
    extraConfirmedBookings +
    manualErpOrders.filter((o: any) => String(o?.status || "").toUpperCase() !== "DRAFT").length;
  const activeShipmentsCount = shipments.filter(
    (s: any) => !["selesai", "terkirim", "delivered", "closed", "cancelled"].includes(String(s?.status || "").toLowerCase())
  ).length;

  // 10. Operational Alerts
  const alerts: OperationalAlert[] = [];
  const pendingBookings = bookings.filter((b: any) => b?.status === "pending");
  if (pendingBookings.length > 0) {
    alerts.push({
      id: "ALT-BKG-PENDING",
      severity: "warning",
      module: "Logistics",
      title: `${pendingBookings.length} Booking Cargo menunggu konfirmasi vendor/admin`,
      detail: `Booking kode: ${pendingBookings.slice(0, 3).map((b: any) => b.id).join(", ")}`,
    });
  }
  const blockedTasks = operationsTasks.filter((t: any) => t?.status === "blocked");
  for (const bt of blockedTasks.slice(0, 5)) {
    alerts.push({
      id: `ALT-TASK-${bt.id}`,
      severity: "critical",
      module: "Operations",
      title: `Task terhambat: ${bt.title}`,
      detail: bt.notes || `PIC: ${bt.assignee || "-"}`,
    });
  }
  const overdueAr = receivables.filter((r: any) => {
    if (r?.status === "paid") return false;
    if (r?.status === "overdue") return true;
    return r?.dueDate && new Date(r.dueDate) < now;
  });
  if (overdueAr.length > 0) {
    alerts.push({
      id: "ALT-AR-OVERDUE",
      severity: "critical",
      module: "Finance",
      title: `${overdueAr.length} Piutang jatuh tempo / overdue`,
      detail: `Total belum tertagih: ${fmtRp(
        overdueAr.reduce((a: number, r: any) => a + Math.max(0, num(r.amount) - num(r.paidAmount)), 0)
      )}`,
    });
  }
  const pendingApprovals = ceoApprovals.filter((a: any) => a?.status === "pending");
  if (pendingApprovals.length > 0) {
    alerts.push({
      id: "ALT-CEO-APPROVAL",
      severity: "warning",
      module: "CEO Approval Center",
      title: `${pendingApprovals.length} Keputusan menunggu persetujuan CEO`,
      detail: pendingApprovals.slice(0, 2).map((a: any) => a.title).join(" | "),
    });
  }

  // 11. Real Audit Findings (never fabricate; never modify source records)
  const auditFindings: AuditFinding[] = [];
  // Check duplicate invoice IDs
  const seenSaleIds = new Map<string, number>();
  for (const s of sales) {
    const sid = String(s?.id || "");
    if (!sid) continue;
    seenSaleIds.set(sid, (seenSaleIds.get(sid) || 0) + 1);
  }
  for (const [sid, count] of seenSaleIds.entries()) {
    if (count > 1) {
      auditFindings.push({
        id: `AUD-DUP-${sid}`,
        severity: "critical",
        module: "Finance / Sales",
        entityId: sid,
        title: `Duplikasi ID Invoice #${sid}`,
        description: `Terdapat ${count} entri invoice dengan nomor yang identik.`,
        recommendation: "Verifikasi bukti pembayaran dan ajukan penghapusan duplikat melalui CEO Approval Center.",
      });
    }
  }
  // Check expenses lacking evidence or high unapproved amount
  for (const e of expenses) {
    if (!String(e?.evidenceRef || "").trim()) {
      auditFindings.push({
        id: `AUD-EXP-NOEV-${e.id}`,
        severity: "medium",
        module: "Finance",
        entityId: e.id,
        title: `Pengeluaran tanpa bukti dukung (${e.id})`,
        description: `${e.description || "Pengeluaran"} sebesar ${fmtRp(num(e.amount))} belum memiliki nomor/lampiran bukti.`,
        recommendation: "Lengkapi nomor kwitansi/transfer bukti pengeluaran.",
      });
    }
    if (num(e?.amount) > 0 && !e?.approvedByCeo && e?.paymentStatus === "paid") {
      auditFindings.push({
        id: `AUD-EXP-UNAPP-${e.id}`,
        severity: "high",
        module: "Finance",
        entityId: e.id,
        title: `Pembayaran keluar belum tercatat disetujui CEO (${e.id})`,
        description: `Pengeluaran dibayar ${fmtRp(num(e.amount))} (${e.description || "-"}) tanpa Approval ID CEO.`,
        recommendation: "Audit transaksi keluar dan kaitkan dengan CEO Approval Center.",
      });
    }
  }
  // Check sales with zero or missing total
  for (const s of sales) {
    if (num(s?.totalTagihan || s?.hargaJual) <= 0) {
      auditFindings.push({
        id: `AUD-INV-ZERO-${s.id}`,
        severity: "medium",
        module: "Invoice Cargo",
        entityId: s.id,
        title: `Invoice dengan nilai Rp 0 (#${s.id})`,
        description: `Dokumen atas nama ${s.pembeli || "-"} memiliki nominal tagihan nol.`,
        recommendation: "Periksa tarif rute atau batalkan invoice uji coba melalui Approval Center.",
      });
    }
  }
  // Check issued bookings missing shipment or invoice link
  for (const b of bookings) {
    if (b?.status === "issued" && !b?.invoiceId && num(b?.totalTagihan) <= 0) {
      auditFindings.push({
        id: `AUD-BKG-UNBILLED-${b.id}`,
        severity: "high",
        module: "Logistics",
        entityId: b.id,
        title: `Booking Issued belum memiliki tagihan/invoice (${b.id})`,
        description: `Booking ${b.asal || "-"} → ${b.tujuan || "-"} sudah berstatus ISSUED tetapi totalTagihan = 0 & belum terhubung invoice.`,
        recommendation: "Terbitkan Invoice Cargo agar piutang dan revenue tercatat akurat.",
      });
    }
  }
  // Check campaigns claiming revenue without leads/orders attribution
  for (const c of campaigns) {
    if (num(c?.attributedRevenue) > 0 && num(c?.ordersCount) <= 0) {
      auditFindings.push({
        id: `AUD-MKT-ATTR-${c.id}`,
        severity: "high",
        module: "Marketing",
        entityId: c.id,
        title: `Kampanye mencatat revenue tanpa order terhubung (${c.name || c.id})`,
        description: "Master Skill melarang klaim penjualan kampanye tanpa data atribusi order.",
        recommendation: "Kaitkan order terkonfirmasi ke kampanye atau koreksi angka atribusi.",
      });
    }
    if (num(c?.spent) > 0 && !c?.paidAdApprovalId && /ads|iklan|meta|google|tiktok/i.test(String(c?.channel || ""))) {
      auditFindings.push({
        id: `AUD-MKT-UNAPP-${c.id}`,
        severity: "critical",
        module: "Marketing",
        entityId: c.id,
        title: `Belanja iklan berbayar tanpa persetujuan CEO (${c.id})`,
        description: `Channel ${c.channel} membelanjakan ${fmtRp(num(c.spent))} tanpa Paid Ad Approval ID.`,
        recommendation: "Hentikan kampanye dan ajukan persetujuan CEO terlebih dahulu.",
      });
    }
  }

  // Check Mini-ERP Hard Gate blocks & Neraca reconciliation mismatch
  for (const eo of erpOrders) {
    const st = String(eo?.status || "").toUpperCase();
    if (st === "CANCELLED" || st === "BATAL") continue;
    const ev = evalErpOrder(eo);
    if (ev.gate !== "LOLOS" && num(eo?.fee) > 0) {
      auditFindings.push({
        id: `AUD-ERP-GATE-${eo.id}`,
        severity: ev.gate === "HOLD_DISPUTE" ? "high" : "medium",
        module: "Mini-ERP Hard Gate",
        entityId: eo.id,
        title: `Payout Mitra LOCKED (${ev.gate}) pada ${eo.id}`,
        description: `Order ${eo.client || "-"} (${eo.pillar || "-"}) memiliki fee mitra ${fmtRp(num(eo.fee))} tertahan karena status ${ev.gate}.`,
        recommendation:
          ev.gate === "GAGAL_DP_50%"
            ? "Pastikan DP minimal 50% masuk kas untuk pilar Digital & AI."
            : ev.gate === "GAGAL_BAST"
            ? "Lengkapi BAST foto/dokumen serah terima agar payout siap cair."
            : "Selesaikan sengketa/dispute sebelum melepas pembayaran mitra.",
      });
    }
  }
  if (erpOrders.length > 0 && Math.abs(erpSummary.balanceSheet.selisihNeraca) > 1) {
    auditFindings.push({
      id: `AUD-ERP-NERACA-${erpSummary.fiscalYear}`,
      severity: "high",
      module: "Neraca Mini-ERP",
      entityId: `BS-${erpSummary.fiscalYear}`,
      title: `Selisih Neraca Tahun ${erpSummary.fiscalYear}: ${fmtRp(erpSummary.balanceSheet.selisihNeraca)}`,
      description: `Total Aset (${fmtRp(erpSummary.balanceSheet.totalAset)}) belum sama persis dengan Kewajiban & Ekuitas (${fmtRp(erpSummary.balanceSheet.totalKewajibanEkuitas)}). Biasanya terjadi karena FC dasar teoritis / pendapatan akrual / penyesuaian kas.`,
      recommendation: "Periksa tab Neraca Tahunan & Cashflow Berjalan di modul Mini-ERP v21.",
    });
  }

  const card = (
    key: string,
    label: string,
    value: number | string | null,
    formatted: string,
    hasData: boolean,
    source: string,
    detail?: string,
    partial?: boolean
  ): DashboardMetricCard => {
    const status: DataAvailability = !hasData
      ? "BELUM ADA DATA"
      : partial
      ? "DATA SEBAGIAN"
      : "ADA DATA";
    return {
      key,
      label,
      value: hasData ? value : null,
      formatted: hasData ? formatted : "BELUM ADA DATA",
      period: reportingPeriod,
      status,
      source,
      detail,
    };
  };

  return {
    reportingPeriod,
    generatedAt: now.toISOString(),
    metrics: {
      totalRevenue: card(
        "totalRevenue",
        "Total Revenue",
        totalRevenue,
        fmtRp(totalRevenue),
        hasRevenueRecords,
        "Orders + Invoice Cargo + Transactions + Mini-ERP",
        `${validOrders.length} order, ${standaloneSales.length} invoice, ${manualErpOrders.length} ERP manual`
      ),
      cashReceived: card(
        "cashReceived",
        "Cash Received",
        cashReceived,
        fmtRp(cashReceived),
        hasCashInput,
        "Invoice Lunas/DP + Paid Tx + Receivables + Mini-ERP",
        "Hanya kas nyata diterima"
      ),
      totalExpenses: card(
        "totalExpenses",
        "Total Expenses",
        combinedExpenses,
        fmtRp(combinedExpenses),
        hasExpenseRecords,
        "Expenses Ledger + Cost Ledger + Pembelian/Jasa",
        `${expenses.length} beban, ${manualErpCosts.length} cost ERP, ${purchases.length} PO`
      ),
      availableCash: card(
        "availableCash",
        "Available Cash",
        availableCash,
        fmtRp(availableCash),
        hasCashInput || hasExpenseRecords,
        "Cash Received - Paid Expenses + Penyesuaian Kas",
        `Kas masuk ${fmtRp(cashReceived)} - keluar ${fmtRp(combinedExpensesPaid)}`
      ),
      outstandingReceivables: card(
        "outstandingReceivables",
        "Outstanding Receivables",
        outstandingReceivables,
        fmtRp(outstandingReceivables),
        receivables.length > 0 ||
          sales.some((s: any) => s?.status !== "lunas") ||
          arFromErpManual > 0 ||
          arFromOtherIncome > 0,
        "Receivables + Unpaid Invoices + Piutang Mini-ERP",
        `${overdueAr.length} jatuh tempo`
      ),
      outstandingLiabilities: card(
        "outstandingLiabilities",
        "Outstanding Liabilities",
        outstandingLiabilities,
        fmtRp(outstandingLiabilities),
        liabilities.length > 0 ||
          expenses.some((e: any) => e?.paymentStatus !== "paid") ||
          apFromUnpaidPurchases > 0 ||
          apFromErpFees > 0,
        "Liabilities + Unpaid Expenses/PO + Fee Mitra ERP",
        "Kewajiban vendor, PO & fee mitra"
      ),
      grossProfit: card(
        "grossProfit",
        "Gross Profit",
        grossProfit,
        fmtRp(grossProfit),
        hasRevenueRecords,
        "Total Revenue - Direct/Vendor/Pass-Through Costs",
        totalRevenue > 0
          ? `Margin Kotor: ${Math.round((grossProfit / totalRevenue) * 100)}%`
          : undefined,
        hasRevenueRecords && directCosts === 0
      ),
      netProfit: card(
        "netProfit",
        "Net Profit",
        netProfit,
        fmtRp(netProfit),
        hasRevenueRecords || hasExpenseRecords,
        "Total Revenue - Total Expenses & Direct Costs",
        totalRevenue > 0
          ? `Margin Bersih: ${Math.round((netProfit / totalRevenue) * 100)}%`
          : undefined,
        hasRevenueRecords && !hasExpenseRecords
      ),
      bepProgress: card(
        "bepProgress",
        "BEP Progress",
        bepProgressPct,
        bepProgressPct !== null ? `${bepProgressPct}% (${fmtRp(bepRevenue || 0)})` : "BELUM ADA DATA",
        bepProgressPct !== null,
        "Fixed Costs ÷ Contribution Margin Ratio",
        missingInputs.length > 0
          ? `Data kurang: ${missingInputs.join(", ")}`
          : `Fixed Cost ${fmtRp(fixedCosts)} | Target BEP ${fmtRp(bepRevenue || 0)}`,
        missingInputs.length > 0
      ),
      activeSalesLeads: card(
        "activeSalesLeads",
        "Active Sales Leads",
        activeSalesLeads,
        `${activeSalesLeads} Leads`,
        leads.length > 0,
        "Sales CRM Pipeline",
        `Total pipeline: ${leads.length} (${pipelineCounts.WON} Won)`
      ),
      confirmedOrders: card(
        "confirmedOrders",
        "Confirmed Orders",
        confirmedOrdersCount,
        `${confirmedOrdersCount} Orders`,
        confirmedOrdersCount > 0,
        "Orders + Confirmed/Issued Bookings + Mini-ERP",
        `${quotations.filter((q: any) => q?.status === "draft" || q?.status === "sent").length} penawaran aktif`
      ),
      activeShipments: card(
        "activeShipments",
        "Active Shipments",
        activeShipmentsCount,
        `${activeShipmentsCount} Resi`,
        shipments.length > 0,
        "Logistics Shipments",
        `Total tercatat: ${shipments.length} resi`
      ),
      operationalAlerts: card(
        "operationalAlerts",
        "Operational Alerts",
        alerts.length,
        `${alerts.length} Alerts`,
        true,
        "Operations + Bookings + Receivables + Approvals",
        alerts[0]?.title || "Tidak ada hambatan aktif"
      ),
      auditFindings: card(
        "auditFindings",
        "Audit Findings",
        auditFindings.length,
        `${auditFindings.length} Temuan`,
        hasRevenueRecords || hasExpenseRecords || bookings.length > 0 || campaigns.length > 0 || erpOrders.length > 0,
        "AI Auditor Cross-Check Engine + Mini-ERP Gate",
        auditFindings[0]?.title || "Konsistensi catatan terjaga"
      ),
    },
    bepDetails: {
      fixedCosts,
      variableAndDirectCosts: directCosts,
      recognizedRevenue: totalRevenue,
      contributionMarginRatio,
      bepRevenue,
      bepProgressPct,
      missingInputs,
    },
    alerts,
    auditFindings,
    pipelineCounts,
    pendingApprovalsCount: pendingApprovals.length,
    counts: {
      transactions: transactions.length,
      expenses: expenses.length,
      receivables: receivables.length,
      liabilities: liabilities.length,
      leads: leads.length,
      quotations: quotations.length,
      orders: orders.length,
      customers: Array.isArray(db.customers) ? db.customers.length : 0,
      vendors: vendors.length,
      campaigns: campaigns.length,
      operationsTasks: operationsTasks.length,
      ceoApprovals: ceoApprovals.length,
      bookings: bookings.length,
      shipments: shipments.length,
      sales: sales.length,
      erpOrders: erpOrders.length,
      purchases: purchases.length,
      otherIncomes: otherIncomes.length,
      erpCosts: erpCosts.length,
      cashAdjustments: cashAdjustments.length,
    },
    erpSummary,
  };
}

