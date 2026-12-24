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

function createAiClient(): GoogleGenAI {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    const err: any = new Error(
      "GEMINI_API_KEY belum dikonfigurasi di environment server (Settings > Secrets)."
    );
    err.statusCode = 503;
    throw err;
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

export async function runExecutiveChat(
  db: Record<string, any>,
  executive: ExecutiveRole,
  messages: Array<{ role: "user" | "assistant"; text: string }>
): Promise<{ reply: string; model: string }> {
  const ai = createAiClient();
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
