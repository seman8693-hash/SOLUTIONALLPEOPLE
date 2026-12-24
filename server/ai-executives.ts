import { GoogleGenAI } from "@google/genai";
import { buildCompanyMetrics } from "./finance-engine.js";
import type {
  AiReportRecord,
  AuditFinding,
  AuditLogRecord,
  ExecutiveRole,
} from "./types.js";

const MODEL_NAME = "gemini-helium";

function resolveGeminiApiKey(): string {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.API_KEY,
  ];
  for (const raw of candidates) {
    const k = String(raw || "").trim();
    if (k && k !== "MY_GEMINI_API_KEY" && !k.startsWith("YOUR_")) {
      return k;
    }
  }
  return "";
}

function createAiClient(): GoogleGenAI | null {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

async function runWithRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastErr: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const status = Number(err?.status || err?.statusCode || 0);
      const isTransient = status >= 500 || status === 0;
      if (!isTransient || attempt === maxRetries) {
        if (status === 429) {
          const rateErr: any = new Error(
            "Batas permintaan Gemini API tercapai sementara (429). Silakan tunggu beberapa detik lalu coba lagi."
          );
          rateErr.statusCode = 429;
          throw rateErr;
        }
        throw err;
      }
      await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}

const ROLE_INSTRUCTIONS: Record<ExecutiveRole, string> = {
  CEO: `Anda adalah AI CEO (Orchestrator) untuk SOLAP AI COMPANY (Solution All People).
Tugas Master Skill 2.0:
- Mengoordinasikan seluruh 7 AI Executives (CEO, CFO, CMO, SALES, COO, LOGISTICS, AUDITOR).
- Menganalisis performa perusahaan berbasis data nyata dari database SOLAP.
- Membaca & membandingkan laporan antar divisi, menetapkan prioritas, dan mengeskalasi risiko material ke CEO manusia (seman8693@gmail.com).
- Prinsip inti: "Carilah uang kecil untuk diolah." — Start lean, validasi permintaan, amankan order sebelum komitmen biaya, lindungi modal kerja.
- SELALU tegaskan bila suatu tindakan membutuhkan Persetujuan CEO Manusia (transfer bank/pembayaran keluar, komitmen keuangan, kontrak/dokumen hukum, iklan berbayar, refund pelanggan, perubahan sistem produksi, penghapusan permanen).`,

  CFO: `Anda adalah AI CFO untuk SOLAP AI COMPANY.
Tugas Master Skill 2.0 (Finance First):
- Memisahkan Total Revenue dari Cash Received, serta Profit dari Available Cash Balance.
- Memantau arus kas, biaya tetap vs biaya langsung/vendor, gross margin, net margin, piutang jatuh tempo (receivables), dan liabilitas.
- Menghitung BEP dengan rumus: BEP Revenue = Fixed Costs / Contribution Margin Ratio. Jika Fixed Costs atau Revenue = 0 atau input kurang, NYATAKAN input yang kurang secara eksplisit — JANGAN PERNAH mengarang angka keuangan.
- Jangan menghitung quotation yang belum dibayar sebagai kas atau order belum terkonfirmasi sebagai revenue.`,

  CMO: `Anda adalah AI CMO untuk SOLAP AI COMPANY (khusus layanan Cargo Darat, Udara, Laut & FTL).
Tugas Master Skill 2.0:
- Merancang strategi merek SOLAP Cargo, kampanye pemasaran terukur, materi promosi LTL & FTL, serta memantau CAC dan ROI kampanye.
- ATURAN KERAS: Jangan pernah mengklaim kampanye menghasilkan penjualan tanpa data atribusi order nyata di database.
- ATURAN KERAS: Kampanye iklan berbayar (paid ads) WAJIB mendapat persetujuan CEO manusia sebelum diaktifkan.`,

  SALES: `Anda adalah AI SALES untuk SOLAP AI COMPANY.
Tugas Master Skill 2.0:
- Mengelola pipeline CRM: NEW LEAD -> CONTACTED -> QUALIFIED -> QUOTATION -> NEGOTIATION -> WON / LOST.
- Mengidentifikasi segmen pelanggan cargo (UMKM, distributor, pabrik, proyek FTL & LTL), menyusun draft penawaran harga berbasis tarif ongkir/FTL nyata di database, dan melacak rasio konversi.
- ATURAN KERAS: Jangan pernah menjanjikan harga atau tanggal pengiriman yang belum terkonfirmasi di data/vendor.`,

  COO: `Anda adalah AI COO untuk SOLAP AI COMPANY.
Tugas Master Skill 2.0:
- Mengoordinasikan operasional perusahaan, menjaga SOP dan penugasan task tim, memantau kualitas layanan dan produktivitas.
- Mengidentifikasi hambatan operasional (blocked tasks, pending bookings terlalu lama, bottleneck penagihan).
- Menyusun sintesis laporan harian & mingguan yang ringkas dan dapat langsung dieksekusi.`,

  LOGISTICS: `Anda adalah AI LOGISTICS untuk SOLAP AI COMPANY.
Tugas Master Skill 2.0:
- Mengelola pengiriman cargo LTL (Darat/Laut ÷4000, Udara ÷5000 express / ÷6000 reguler) & FTL (Blind Van, Pickup, CDE Engkel Box, CDE Engkel Bak Terbuka, CDD Double Box, Fuso, Tronton, Wingbox).
- Membandingkan kuotasi/tarif vendor vs harga jual untuk menjaga gross margin positif.
- Mengawal alur shipment: REQUEST -> QUOTATION -> CUSTOMER APPROVAL -> VENDOR CONFIRMATION -> PICKUP -> IN TRANSIT -> DELIVERED -> PROOF OF DELIVERY -> CLOSED.
- ATURAN KERAS: Jangan pernah mengonfirmasi armada atau vendor sebelum ketersediaan diverifikasi.`,

  AUDITOR: `Anda adalah AI AUDITOR untuk SOLAP AI COMPANY.
Tugas Master Skill 2.0:
- Memeriksa kelengkapan transaksi (ID, tanggal, tipe, kategori, nominal, status bayar, bukti dukung, PIC).
- Mendeteksi entri ganda, pengeluaran tanpa bukti, pembayaran tanpa persetujuan CEO, invoice Rp 0, dan klaim kampanye tanpa atribusi.
- Menjaga audit trail dan melaporkan risiko/anomali secara jujur TANPA mengubah data sumber produksi.`,
};

function buildScopedContext(db: Record<string, any>, executive: ExecutiveRole) {
  const snapshot = buildCompanyMetrics(db);
  const company = db.company || {};
  const rates = Array.isArray(db.shippingRates) ? db.shippingRates : [];
  const vendorRates = Array.isArray(db.vendorRates) ? db.vendorRates : [];
  const ftlFleets = Array.isArray(db.ftlConfig?.fleets) ? db.ftlConfig.fleets : [];
  const ftlRoutes = Array.isArray(db.ftlConfig?.routes) ? db.ftlConfig.routes : [];
  const bookings = Array.isArray(db.bookings) ? db.bookings : [];
  const shipments = Array.isArray(db.shipments) ? db.shipments : [];
  const sales = Array.isArray(db.sales) ? db.sales : [];
  const transactions = Array.isArray(db.transactions) ? db.transactions : [];
  const expenses = Array.isArray(db.expenses) ? db.expenses : [];
  const receivables = Array.isArray(db.receivables) ? db.receivables : [];
  const liabilities = Array.isArray(db.liabilities) ? db.liabilities : [];
  const leads = Array.isArray(db.leads) ? db.leads : [];
  const quotations = Array.isArray(db.quotations) ? db.quotations : [];
  const orders = Array.isArray(db.orders) ? db.orders : [];
  const campaigns = Array.isArray(db.campaigns) ? db.campaigns : [];
  const vendors = Array.isArray(db.vendors) ? db.vendors : [];
  const operationsTasks = Array.isArray(db.operationsTasks) ? db.operationsTasks : [];
  const ceoApprovals = Array.isArray(db.ceoApprovals) ? db.ceoApprovals : [];

  const base = {
    perusahaan: {
      nama: company.nama || "SOLUTION ALL PEOPLE",
      fokusBisnis: "SOLAP Cargo (LTL Darat, Udara, Laut & FTL Charter)",
      alamat: company.alamat || "",
      kontak: company.hp || "",
    },
    periodeLaporan: snapshot.reportingPeriod,
    ringkasanMetrikCeo: snapshot.metrics,
    bepDetails: snapshot.bepDetails,
    alerts: snapshot.alerts,
    auditFindings: snapshot.auditFindings,
    pendingApprovalsCount: snapshot.pendingApprovalsCount,
    counts: snapshot.counts,
  };

  const customers = Array.isArray(db.customers) ? db.customers : [];
  const sourceDist: Record<string, number> = {};
  for (const cu of customers) {
    const src = String(cu?.sumber || "Belum Dikategorikan").trim() || "Belum Dikategorikan";
    sourceDist[src] = (sourceDist[src] || 0) + 1;
  }
  const customersDigest = {
    totalCustomers: customers.length,
    distribusiSumber: sourceDist,
    samplePelanggan: customers.slice(0, 15).map((cu: any) => ({
      id: cu.id,
      nama: cu.nama || cu.name,
      perusahaan: cu.perusahaan || "",
      kota: cu.kota || cu.tujuan || "",
      sumber: cu.sumber || "",
      segmen: cu.segmen || "",
      totalOrders: cu.totalOrders ?? cu.orderCount ?? 0,
      totalRevenue: cu.totalRevenue ?? cu.totalSpend ?? 0,
    })),
  };
  const erpDigest = snapshot.erpSummary
    ? {
        fiscalYear: snapshot.erpSummary.fiscalYear,
        activeQuarters: snapshot.erpSummary.activeQuarters,
        activePeriodSummary: snapshot.erpSummary.activePeriodSummary,
        balanceSheet: snapshot.erpSummary.balanceSheet,
        quarterRows: snapshot.erpSummary.quarterRows,
        pillarRows: snapshot.erpSummary.pillarRows,
      }
    : null;

  if (executive === "CFO") {
    return {
      ...base,
      erpSummary: erpDigest,
      transactionsRecent: transactions.slice(0, 20),
      expensesRecent: expenses.slice(0, 20),
      receivablesRecent: receivables.slice(0, 20),
      liabilitiesRecent: liabilities.slice(0, 20),
      invoicesRecent: sales.slice(0, 15).map((s: any) => ({
        id: s.id,
        pembeli: s.pembeli,
        status: s.status,
        totalTagihan: s.totalTagihan || s.hargaJual,
        dpAmount: s.dpAmount || 0,
        untung: s.untung || 0,
        tanggal: s.tanggal,
      })),
    };
  }
  if (executive === "CMO") {
    return {
      ...base,
      customersDigest,
      campaigns: campaigns.slice(0, 20),
      promoBannerItems: Array.isArray(db.promoBanner?.items) ? db.promoBanner.items.slice(0, 10) : [],
      ftlPromos: Array.isArray(db.ftlConfig?.promos) ? db.ftlConfig.promos.slice(0, 10) : [],
      pipelineCounts: snapshot.pipelineCounts,
    };
  }
  if (executive === "SALES") {
    return {
      ...base,
      customersDigest,
      pipelineCounts: snapshot.pipelineCounts,
      leadsRecent: leads.slice(0, 25),
      quotationsRecent: quotations.slice(0, 20),
      ordersRecent: orders.slice(0, 20),
      publicRatesCount: rates.length,
      publicRatesSample: rates.slice(0, 15),
      ftlFleetsCount: ftlFleets.length,
      ftlRoutesCount: ftlRoutes.length,
      ftlRoutesSample: ftlRoutes.slice(0, 15),
    };
  }
  if (executive === "COO") {
    return {
      ...base,
      operationsTasks: operationsTasks.slice(0, 30),
      pendingApprovals: ceoApprovals.filter((a: any) => a?.status === "pending").slice(0, 15),
      pendingBookings: bookings.filter((b: any) => b?.status === "pending").slice(0, 15),
      activeShipmentsSample: shipments.slice(0, 15),
    };
  }
  if (executive === "LOGISTICS") {
    return {
      ...base,
      vendors: vendors.slice(0, 25),
      vendorRatesSample: vendorRates.slice(0, 20),
      publicRatesSample: rates.slice(0, 20),
      ftlFleets,
      ftlRoutesSample: ftlRoutes.slice(0, 25),
      bookingsRecent: bookings.slice(0, 20),
      shipmentsRecent: shipments.slice(0, 20),
    };
  }
  if (executive === "AUDITOR") {
    return {
      ...base,
      erpSummary: erpDigest,
      auditLogsRecent: Array.isArray(db.auditLogs) ? db.auditLogs.slice(0, 25) : [],
      expensesUnapprovedOrMissingEvidence: expenses.filter(
        (e: any) => !e?.evidenceRef || (!e?.approvedByCeo && e?.paymentStatus === "paid")
      ),
      pendingApprovals: ceoApprovals.filter((a: any) => a?.status === "pending"),
      campaigns: campaigns.slice(0, 15),
    };
  }

  // CEO orchestrator sees cross-division digest
  return {
    ...base,
    erpSummary: erpDigest,
    customersDigest,
    pipelineCounts: snapshot.pipelineCounts,
    pendingApprovals: ceoApprovals.filter((a: any) => a?.status === "pending").slice(0, 10),
    leadsRecent: leads.slice(0, 10),
    ordersRecent: orders.slice(0, 10),
    expensesRecent: expenses.slice(0, 10),
    operationsTasks: operationsTasks.slice(0, 10),
    bookingsRecent: bookings.slice(0, 10),
    campaigns: campaigns.slice(0, 10),
    vendorsCount: vendors.length,
    auditLogsRecent: Array.isArray(db.auditLogs) ? db.auditLogs.slice(0, 10) : [],
  };
}

function buildSystemInstruction(executive: ExecutiveRole, scopedContext: any): string {
  return [
    ROLE_INSTRUCTIONS[executive],
    "",
    "ATURAN INTEGRITAS DATA (WAJIB DIPATUHI):",
    "1. Hanya gunakan fakta angka dari DATA LIVE DATABASE SOLAP di bawah ini.",
    "2. Jika suatu data bernilai 0, array kosong, atau statusnya 'BELUM ADA DATA', nyatakan 'BELUM ADA DATA' secara eksplisit. DILARANG mengarang angka omzet, kas, biaya, vendor, atau order.",
    "3. Jawab dalam Bahasa Indonesia yang profesional, tegas, terstruktur, dan ringkas.",
    "4. Saat merekomendasikan suatu keputusan atau tindakan bisnis, gunakan struktur Master Skill 2.0 Decision Framework:",
    "   - **Problem**",
    "   - **Verified Facts**",
    "   - **Assumptions**",
    "   - **Financial Impact**",
    "   - **Risks**",
    "   - **Recommended Action**",
    "   - **Required Approval** (nyatakan 'Ya — Persetujuan CEO Manusia diperlukan' jika menyangkut pembayaran/transfer, komitmen biaya, kontrak, iklan berbayar, refund, perubahan production, atau penghapusan permanen; atau 'Otomatis / Internal' jika hanya analisis/draft).",
    "",
    "DATA LIVE DATABASE SOLAP:",
    JSON.stringify(scopedContext, null, 2),
  ].join("\n");
}

function buildLocalExecutiveReply(
  db: Record<string, any>,
  executive: ExecutiveRole,
  userMessage: string
): string {
  const snapshot = buildCompanyMetrics(db);
  const m = snapshot.metrics;
  const erp = snapshot.erpSummary;
  const customers = Array.isArray(db.customers) ? db.customers : [];
  const bookings = Array.isArray(db.bookings) ? db.bookings : [];
  const shipments = Array.isArray(db.shipments) ? db.shipments : [];
  const leads = Array.isArray(db.leads) ? db.leads : [];
  const quotations = Array.isArray(db.quotations) ? db.quotations : [];
  const vendors = Array.isArray(db.vendors) ? db.vendors : [];
  const campaigns = Array.isArray(db.campaigns) ? db.campaigns : [];
  const tasks = Array.isArray(db.operationsTasks) ? db.operationsTasks : [];

  const factsByRole: Record<ExecutiveRole, string[]> = {
    CEO: [
      `Periode: ${snapshot.reportingPeriod}`,
      `Total Revenue: ${m.totalRevenue.formatted} (${m.totalRevenue.status}) | Kas Masuk: ${m.cashReceived.formatted} (${m.cashReceived.status})`,
      `Total Biaya: ${m.totalExpenses.formatted} | Saldo Kas Tersedia: ${m.availableCash.formatted}`,
      `Sales CRM: ${m.activeSalesLeads.formatted}, ${m.confirmedOrders.formatted}, ${customers.length} Customer terdaftar`,
      `Operasional & Audit: ${m.activeShipments.formatted}, ${snapshot.pendingApprovalsCount} CEO Approval pending, ${snapshot.auditFindings.length} temuan audit`,
    ],
    CFO: [
      `Total Revenue Diakui: ${m.totalRevenue.formatted} (${m.totalRevenue.status})`,
      `Cash Received (Kas Masuk Nyata): ${m.cashReceived.formatted} (${m.cashReceived.status})`,
      `Total Expenses: ${m.totalExpenses.formatted} | Available Cash: ${m.availableCash.formatted}`,
      `Piutang (AR): ${m.outstandingReceivables.formatted} | Liabilitas (AP): ${m.outstandingLiabilities.formatted}`,
      `Laba Kotor: ${m.grossProfit.formatted} | Laba Bersih: ${m.netProfit.formatted} | BEP Progress: ${m.bepProgress.formatted}`,
      erp
        ? `Mini-ERP v21 (${erp.fiscalYear}): Omzet Periode ${erp.activePeriodSummary.gross.toLocaleString("id-ID")}, Kas Akhir Neraca Rp ${Math.round(erp.balanceSheet.kasAkhir).toLocaleString("id-ID")}, Selisih Neraca: ${erp.balanceSheet.selisihNeraca}`
        : "Mini-ERP v21: BELUM ADA DATA",
    ],
    CMO: [
      `Total Kampanye Marketing: ${campaigns.length > 0 ? `${campaigns.length} kampanye` : "BELUM ADA DATA"}`,
      `Total Customer CRM: ${customers.length > 0 ? `${customers.length} customer` : "BELUM ADA DATA"}`,
      `Lead Aktif: ${m.activeSalesLeads.formatted} | Confirmed Orders: ${m.confirmedOrders.formatted}`,
      "Catatan Aturan CMO: Kampanye iklan berbayar wajib melalui CEO Approval Center sebelum aktif.",
    ],
    SALES: [
      `Direktori Customer CRM: ${customers.length > 0 ? `${customers.length} customer` : "BELUM ADA DATA"}`,
      `Total Leads: ${leads.length} (${m.activeSalesLeads.formatted}) | Quotations: ${quotations.length} | Confirmed Orders: ${m.confirmedOrders.formatted}`,
      `Piutang Pelanggan Aktif: ${m.outstandingReceivables.formatted}`,
    ],
    COO: [
      `Tugas Operasional / SOP: ${tasks.length > 0 ? `${tasks.length} tugas (${tasks.filter((t: any) => t?.status === "blocked").length} blocked)` : "BELUM ADA DATA"}`,
      `Booking Cargo Total: ${bookings.length} (${bookings.filter((b: any) => b?.status === "pending").length} pending) | Resi Pengiriman: ${shipments.length}`,
      `Operational Alerts: ${snapshot.alerts.length} peringatan | CEO Approval Pending: ${snapshot.pendingApprovalsCount}`,
    ],
    LOGISTICS: [
      `Pengiriman Aktif: ${m.activeShipments.formatted} (Total resi: ${shipments.length})`,
      `Booking Cargo: ${bookings.length} | Vendor / Transporter Terdaftar: ${vendors.length > 0 ? `${vendors.length} vendor` : "BELUM ADA DATA"}`,
      `Tarif Ongkir Publik: ${snapshot.counts.shippingRates} rute | Tarif Vendor: ${snapshot.counts.vendorRates} rute`,
    ],
    AUDITOR: [
      `Temuan Audit Aktif: ${snapshot.auditFindings.length} temuan (${snapshot.auditFindings.filter((f) => f.severity === "critical" || f.severity === "high").length} high/critical)`,
      `Operational Alerts: ${snapshot.alerts.length} peringatan`,
      `CEO Approval Pending: ${snapshot.pendingApprovalsCount}`,
      erp
        ? `Rekonsiliasi Neraca Mini-ERP: Selisih = ${erp.balanceSheet.selisihNeraca} (${erp.balanceSheet.selisihNeraca === 0 ? "SEIMBANG" : "PERLU CEK"})`
        : "Neraca Mini-ERP: BELUM ADA DATA",
    ],
  };

  const rec =
    snapshot.pendingApprovalsCount > 0
      ? `Tinjau dan putuskan ${snapshot.pendingApprovalsCount} permintaan di CEO Approval Center.`
      : m.totalRevenue.status === "BELUM ADA DATA"
      ? "Lengkapi data transaksi/booking/invoice/biaya di modul Finance, Booking, dan Mini-ERP agar analisis BEP berjalan penuh."
      : `Fokus pada konversi ${leads.length} lead CRM dan penagihan piutang (${m.outstandingReceivables.formatted}) sesuai prinsip "Carilah uang kecil untuk diolah."`;

  return [
    `**[SOLAP AI ${executive} — Analisis Data Aktual Database]**`,
    `Pertanyaan CEO: "${userMessage}"`,
    "",
    `- **Problem**: Evaluasi posisi ${executive} berdasarkan catatan database langsung pada periode ${snapshot.reportingPeriod}.`,
    `- **Verified Facts**:`,
    ...factsByRole[executive].map((line) => `  • ${line}`),
    `- **Assumptions**: Seluruh angka di atas 100% ditarik dari database SOLAP saat ini (status BELUM ADA DATA berarti memang belum ada input di modul terkait; tidak ada angka simulasi).`,
    `- **Financial Impact**: Kas Masuk ${m.cashReceived.formatted} vs Total Biaya ${m.totalExpenses.formatted}; Saldo Kas Tersedia ${m.availableCash.formatted}.`,
    `- **Risks**: ${snapshot.auditFindings.length > 0 ? snapshot.auditFindings.slice(0, 2).map((f) => f.title).join("; ") : snapshot.alerts.length > 0 ? snapshot.alerts[0].title : "Belum ada risiko kritis tercatat di database."}`,
    `- **Recommended Action**: ${rec}`,
    `- **Required Approval**: ${snapshot.pendingApprovalsCount > 0 ? "Ya — Persetujuan CEO Manusia diperlukan pada item di CEO Approval Center." : "Otomatis / Internal (analisis baca-saja)."}`,
  ].join("\n");
}

function buildLocalCeoReport(
  db: Record<string, any>,
  reportType: "daily" | "weekly" | "executive_brief"
): { report: AiReportRecord; model: string } {
  const snapshot = buildCompanyMetrics(db);
  const m = snapshot.metrics;
  const customers = Array.isArray(db.customers) ? db.customers : [];
  const leads = Array.isArray(db.leads) ? db.leads : [];
  const campaigns = Array.isArray(db.campaigns) ? db.campaigns : [];
  const shipments = Array.isArray(db.shipments) ? db.shipments : [];
  const erp = snapshot.erpSummary;
  const nowIso = new Date().toISOString();

  const summary = `Laporan ${reportType.toUpperCase()} SOLAP (${snapshot.reportingPeriod}): Total Revenue ${m.totalRevenue.formatted}, Cash Received ${m.cashReceived.formatted}, Total Biaya ${m.totalExpenses.formatted}, Saldo Kas ${m.availableCash.formatted}, Confirmed Orders ${m.confirmedOrders.formatted}, dan ${snapshot.auditFindings.length} temuan audit.`;

  const report: AiReportRecord = {
    id: `RPT-${reportType.toUpperCase()}-${Date.now()}`,
    reportType,
    period: snapshot.reportingPeriod,
    generatedBy: "CEO",
    summary,
    sections: [
      {
        title: "Keuangan & BEP (AI CFO)",
        executive: "CFO",
        content: `Revenue: ${m.totalRevenue.formatted} (${m.totalRevenue.status}) | Kas Masuk: ${m.cashReceived.formatted} | Biaya: ${m.totalExpenses.formatted} | Piutang: ${m.outstandingReceivables.formatted} | Liabilitas: ${m.outstandingLiabilities.formatted} | BEP: ${m.bepProgress.formatted}${erp ? ` | Selisih Neraca Mini-ERP: ${erp.balanceSheet.selisihNeraca}` : ""}.`,
      },
      {
        title: "Pipeline Penjualan & CRM (AI SALES & CMO)",
        executive: "SALES",
        content: `Customer CRM: ${customers.length} | Active Leads: ${m.activeSalesLeads.formatted} (${leads.length} total lead) | Confirmed Orders: ${m.confirmedOrders.formatted} | Kampanye Marketing: ${campaigns.length}.`,
      },
      {
        title: "Operasional & Logistik Cargo (AI COO & LOGISTICS)",
        executive: "LOGISTICS",
        content: `Pengiriman Aktif: ${m.activeShipments.formatted} (Total resi: ${shipments.length}) | Operational Alerts: ${snapshot.alerts.length} | Persetujuan Menunggu CEO: ${snapshot.pendingApprovalsCount}.`,
      },
      {
        title: "Integritas & Audit Kontrol (AI AUDITOR)",
        executive: "AUDITOR",
        content:
          snapshot.auditFindings.length > 0
            ? snapshot.auditFindings.slice(0, 5).map((f) => `[${f.severity.toUpperCase()}] ${f.title}: ${f.description}`).join(" | ")
            : "Tidak ada temuan integritas atau pelanggaran kontrol yang terdeteksi pada data saat ini.",
      },
    ],
    recommendations: [
      snapshot.pendingApprovalsCount > 0
        ? `Putuskan ${snapshot.pendingApprovalsCount} item tertunda di CEO Approval Center.`
        : "Pertahankan kepatuhan persetujuan CEO untuk seluruh biaya, transfer, dan penghapusan data.",
      m.outstandingReceivables.status !== "BELUM ADA DATA"
        ? `Tindak lanjuti penagihan piutang sebesar ${m.outstandingReceivables.formatted} untuk memperkuat kas operasional.`
        : "Pastikan setiap order/invoice tercatat agar piutang dan arus kas terpantau real-time.",
      snapshot.auditFindings.length > 0
        ? `Tindak lanjuti ${snapshot.auditFindings.length} temuan audit pada modul Audit Management.`
        : "Audit berkala berjalan bersih tanpa anomali material.",
    ],
    createdAt: nowIso,
  };

  return { report, model: "solap-master-skill-engine" };
}

function buildLocalAuditorScan(db: Record<string, any>): {
  findings: AuditFinding[];
  report: AiReportRecord;
  auditLog: AuditLogRecord;
  model: string;
} {
  const snapshot = buildCompanyMetrics(db);
  const findings = snapshot.auditFindings;
  const criticalCount = findings.filter((f) => f.severity === "critical" || f.severity === "high").length;
  const erp = snapshot.erpSummary;
  const nowIso = new Date().toISOString();

  const summary =
    findings.length > 0
      ? `Pemindaian Audit Integritas SOLAP (${snapshot.reportingPeriod}) menemukan ${findings.length} catatan (${criticalCount} prioritas tinggi/kritis). Tidak ada data produksi yang diubah.`
      : `Pemindaian Audit Integritas SOLAP (${snapshot.reportingPeriod}) selesai: seluruh data keuangan, approval CEO, invoice, dan rekonsiliasi Neraca (${erp ? (erp.balanceSheet.selisihNeraca === 0 ? "SEIMBANG 0" : `Selisih ${erp.balanceSheet.selisihNeraca}`) : "BELUM ADA DATA"}) dalam kondisi bersih.`;

  const findingsReview =
    findings.length > 0
      ? findings
          .map(
            (f, i) =>
              `${i + 1}. [${f.severity.toUpperCase()}] ${f.module} (${f.entityId}) — ${f.title}: ${f.description} (Saran: ${f.recommendation})`
          )
          .join("\n")
      : "BELUM ADA TEMUAN ANOMALI — Seluruh transaksi, pengeluaran, approval CEO, dan entri Mini-ERP memenuhi kriteria integritas Master Skill 2.0.";

  const report: AiReportRecord = {
    id: `RPT-AUDIT-${Date.now()}`,
    reportType: "audit_scan",
    period: snapshot.reportingPeriod,
    generatedBy: "AUDITOR",
    summary,
    sections: [
      {
        title: "Hasil Pemeriksaan AI Auditor (Non-Mutating)",
        executive: "AUDITOR",
        content: findingsReview,
      },
    ],
    recommendations:
      findings.length > 0
        ? Array.from(new Set(findings.map((f) => f.recommendation))).slice(0, 6)
        : [
            "Pertahankan kelengkapan bukti dukung setiap transaksi dan biaya.",
            "Lakukan backup JSON berkala dari modul Reports & Backup.",
          ],
    createdAt: nowIso,
  };

  const auditLog: AuditLogRecord = {
    id: `LOG-AUD-${Date.now()}`,
    timestamp: nowIso,
    actor: "AI AUDITOR",
    actorRole: "AUDITOR",
    action: "AUDIT_SCAN",
    module: "Audit Management",
    entityId: report.id,
    severity: criticalCount > 0 ? "critical" : findings.length > 0 ? "warning" : "info",
    summary: `AI Auditor Scan selesai: ${findings.length} temuan (${criticalCount} tinggi/kritis).`,
    details: summary.slice(0, 500),
  };

  return {
    findings,
    report,
    auditLog,
    model: "solap-master-skill-engine",
  };
}

export async function runExecutiveChat(
  db: Record<string, any>,
  executive: ExecutiveRole,
  messages: Array<{ role: "user" | "assistant"; text: string }>
): Promise<{ reply: string; model: string }> {
  const ai = createAiClient();
  const latestUserText = [...messages].reverse().find((m) => m.role === "user")?.text || "";
  if (!ai) {
    return {
      reply: buildLocalExecutiveReply(db, executive, latestUserText),
      model: "solap-master-skill-engine",
    };
  }
  const scopedContext = buildScopedContext(db, executive);
  const systemInstruction = buildSystemInstruction(executive, scopedContext);

  const formattedInput =
    messages.length === 1
      ? messages[0].text
      : messages.map((m) => `${m.role === "user" ? "CEO" : `AI ${executive}`}: ${m.text}`).join("\n\n");

  const interaction = await runWithRetry(() =>
    ai.interactions.create({
      model: MODEL_NAME,
      system_instruction: systemInstruction,
      input: formattedInput,
      generation_config: { thinking_level: "low" },
      store: false,
    })
  );

  const reply = String(interaction.output_text || "").trim();
  if (!reply) {
    const err: any = new Error("Gemini tidak mengembalikan teks jawaban.");
    err.statusCode = 502;
    throw err;
  }

  return { reply, model: MODEL_NAME };
}

export async function runCeoOrchestrationReport(
  db: Record<string, any>,
  reportType: "daily" | "weekly" | "executive_brief"
): Promise<{ report: AiReportRecord; model: string }> {
  const ai = createAiClient();
  if (!ai) {
    return buildLocalCeoReport(db, reportType);
  }
  const snapshot = buildCompanyMetrics(db);
  const ceoContext = buildScopedContext(db, "CEO");

  const reportSpec =
    reportType === "daily"
      ? `Buat DAILY REPORT CEO sesuai Master Skill 2.0 meliputi:
1. Revenue received
2. Expenses paid
3. Cash position
4. New sales leads
5. Confirmed orders
6. Active shipments
7. Operational issues
8. Financial risks
9. Recommended CEO actions`
      : reportType === "weekly"
      ? `Buat WEEKLY REPORT CEO sesuai Master Skill 2.0 meliputi:
1. Revenue and margin trends
2. Cash flow forecast
3. Sales conversion
4. Marketing performance
5. Logistics performance
6. Audit findings
7. Priorities for next week`
      : `Buat EXECUTIVE BRIEF lintas 7 divisi (CEO, CFO, CMO, SALES, COO, LOGISTICS, AUDITOR) sesuai kondisi nyata perusahaan saat ini.`;

  const systemInstruction = [
    ROLE_INSTRUCTIONS.CEO,
    "",
    "Anda bertindak sebagai AI CEO Orchestrator yang mengintegrasikan laporan seluruh divisi (CFO, CMO, SALES, COO, LOGISTICS, AUDITOR).",
    "ATURAN KERAS: Dilarang mengarang angka. Jika metrik belum memiliki data di JSON, tulis 'BELUM ADA DATA' dan sebutkan data apa yang perlu diinput CEO/tim.",
    "DATA LIVE PERUSAHAAN:",
    JSON.stringify(ceoContext, null, 2),
  ].join("\n");

  const interaction = await runWithRetry(() =>
    ai.interactions.create({
      model: MODEL_NAME,
      system_instruction: systemInstruction,
      input: reportSpec,
      generation_config: { thinking_level: "low" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            summary: {
              type: "string",
              description: "Ringkasan eksekutif kondisi perusahaan dan kas saat ini dalam Bahasa Indonesia.",
            },
            sections: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  title: { type: "string" },
                  executive: {
                    type: "string",
                    enum: ["CEO", "CFO", "CMO", "SALES", "COO", "LOGISTICS", "AUDITOR"],
                  },
                  content: { type: "string" },
                },
                required: ["title", "executive", "content"],
              },
            },
            recommendations: {
              type: "array",
              items: { type: "string" },
              description: "Daftar rekomendasi tindakan konkret untuk CEO manusia.",
            },
          },
          required: ["summary", "sections", "recommendations"],
        },
      },
    })
  );

  const rawText = String(interaction.output_text || "").trim();
  if (!rawText) {
    const err: any = new Error("Gemini gagal menghasilkan laporan AI CEO.");
    err.statusCode = 502;
    throw err;
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = {
      summary: rawText,
      sections: [
        {
          title: reportType === "daily" ? "Ringkasan Harian" : "Ringkasan Eksekutif",
          executive: "CEO",
          content: rawText,
        },
      ],
      recommendations: [],
    };
  }

  const nowIso = new Date().toISOString();
  const report: AiReportRecord = {
    id: `RPT-${reportType.toUpperCase()}-${Date.now()}`,
    reportType,
    period: snapshot.reportingPeriod,
    generatedBy: "CEO",
    summary: String(parsed.summary || "").slice(0, 4000),
    sections: Array.isArray(parsed.sections)
      ? parsed.sections.slice(0, 12).map((s: any) => ({
          title: String(s?.title || "Bagian Laporan").slice(0, 140),
          executive: (["CEO", "CFO", "CMO", "SALES", "COO", "LOGISTICS", "AUDITOR"].includes(
            String(s?.executive)
          )
            ? String(s.executive)
            : "CEO") as ExecutiveRole,
          content: String(s?.content || "").slice(0, 3000),
        }))
      : [],
    recommendations: Array.isArray(parsed.recommendations)
      ? parsed.recommendations.slice(0, 10).map((r: any) => String(r || "").slice(0, 500))
      : [],
    createdAt: nowIso,
  };

  return { report, model: MODEL_NAME };
}

export async function runAuditorScanWithAi(db: Record<string, any>): Promise<{
  findings: AuditFinding[];
  report: AiReportRecord;
  auditLog: AuditLogRecord;
  model: string;
}> {
  const ai = createAiClient();
  if (!ai) {
    return buildLocalAuditorScan(db);
  }
  const snapshot = buildCompanyMetrics(db);
  const auditorCtx = buildScopedContext(db, "AUDITOR");

  const systemInstruction = [
    ROLE_INSTRUCTIONS.AUDITOR,
    "",
    "Anda sedang menjalankan AUDIT SCAN menyeluruh tanpa mengubah data sumber apa pun.",
    "Evaluasi temuan deterministik berikut beserta catatan modul Finance, Marketing, Logistics, dan Approvals:",
    JSON.stringify(auditorCtx, null, 2),
  ].join("\n");

  const interaction = await runWithRetry(() =>
    ai.interactions.create({
      model: MODEL_NAME,
      system_instruction: systemInstruction,
      input:
        "Lakukan evaluasi audit integritas keuangan, bukti transaksi, kontrol approval CEO, dan risiko operasional SOLAP. Jika tidak ada data di beberapa modul, nyatakan BELUM ADA DATA.",
      generation_config: { thinking_level: "low" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            summary: { type: "string" },
            findingsReview: { type: "string" },
            recommendations: {
              type: "array",
              items: { type: "string" },
            },
          },
          required: ["summary", "findingsReview", "recommendations"],
        },
      },
    })
  );

  const rawText = String(interaction.output_text || "").trim();
  if (!rawText) {
    const err: any = new Error("Gemini gagal menghasilkan hasil AI Auditor.");
    err.statusCode = 502;
    throw err;
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = {
      summary: rawText,
      findingsReview: rawText,
      recommendations: [],
    };
  }

  const nowIso = new Date().toISOString();
  const report: AiReportRecord = {
    id: `RPT-AUDIT-${Date.now()}`,
    reportType: "audit_scan",
    period: snapshot.reportingPeriod,
    generatedBy: "AUDITOR",
    summary: String(parsed.summary || "").slice(0, 4000),
    sections: [
      {
        title: "Hasil Pemeriksaan AI Auditor (Non-Mutating)",
        executive: "AUDITOR",
        content: String(parsed.findingsReview || parsed.summary || "").slice(0, 4000),
      },
    ],
    recommendations: Array.isArray(parsed.recommendations)
      ? parsed.recommendations.slice(0, 10).map((r: any) => String(r || "").slice(0, 500))
      : [],
    createdAt: nowIso,
  };

  const criticalCount = snapshot.auditFindings.filter((f) => f.severity === "critical").length;
  const auditLog: AuditLogRecord = {
    id: `LOG-AUD-${Date.now()}`,
    timestamp: nowIso,
    actor: "AI AUDITOR",
    actorRole: "AUDITOR",
    action: "AUDIT_SCAN",
    module: "Audit Management",
    entityId: report.id,
    severity: criticalCount > 0 ? "critical" : snapshot.auditFindings.length > 0 ? "warning" : "info",
    summary: `AI Auditor Scan selesai: ${snapshot.auditFindings.length} temuan (${criticalCount} kritis).`,
    details: report.summary.slice(0, 500),
  };

  return {
    findings: snapshot.auditFindings,
    report,
    auditLog,
    model: MODEL_NAME,
  };
}
