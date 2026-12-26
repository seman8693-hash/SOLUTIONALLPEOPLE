import React from "react";
import {
  AlertTriangle,
  Bot,
  Building2,
  CheckCircle2,
  Download,
  FileBarChart,
  Home,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Upload,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CompanySnapshotMetrics, DashboardMetricCard } from "../../server/types";
import type { PackingSummarySnapshot } from "../../server/packing-engine";
import type { MovingSummarySnapshot } from "../../server/moving-engine";
import {
  downloadCompanyBackup,
  fmtIdr,
  pushCloudSnapshot,
  restoreCompanyBackup,
  triggerEcosystemSync,
  type CompanyDbSlice,
} from "./api";
import { openCompanyProfileModal } from "./CompanyProfileModal";

interface Props {
  db: CompanyDbSlice;
  metrics: CompanySnapshotMetrics;
  packingSummary?: PackingSummarySnapshot;
  movingSummary?: MovingSummarySnapshot;
  loading: boolean;
  onRefresh: () => void;
  onNavigate: (section: string) => void;
}

function StatusBadge({ status }: { status: DashboardMetricCard["status"] }) {
  if (status === "ADA DATA") {
    return <span className="solap-cmp-status solap-cmp-status-ok">ADA DATA</span>;
  }
  if (status === "DATA SEBAGIAN") {
    return <span className="solap-cmp-status solap-cmp-status-partial">DATA SEBAGIAN</span>;
  }
  return <span className="solap-cmp-status solap-cmp-status-empty">BELUM ADA DATA</span>;
}

export function CeoDashboard({
  db,
  metrics,
  packingSummary,
  movingSummary,
  loading,
  onRefresh,
  onNavigate,
}: Props) {
  const [syncingEco, setSyncingEco] = React.useState(false);
  const [syncMsg, setSyncMsg] = React.useState<string | null>(null);
  const [recoveryBusy, setRecoveryBusy] = React.useState(false);
  const [recoveryMsg, setRecoveryMsg] = React.useState<{ type: "ok" | "err"; text: string } | null>(null);
  const restoreInputRef = React.useRef<HTMLInputElement | null>(null);

  const orderedCards: DashboardMetricCard[] = [
    metrics.metrics.totalRevenue,
    metrics.metrics.cashReceived,
    metrics.metrics.totalExpenses,
    metrics.metrics.availableCash,
    metrics.metrics.outstandingReceivables,
    metrics.metrics.outstandingLiabilities,
    metrics.metrics.grossProfit,
    metrics.metrics.netProfit,
    metrics.metrics.bepProgress,
    metrics.metrics.activeSalesLeads,
    metrics.metrics.confirmedOrders,
    metrics.metrics.activeShipments,
    metrics.metrics.operationalAlerts,
    metrics.metrics.auditFindings,
  ];

  const financeSeries = [
    {
      name: "Revenue",
      nilai: Number(metrics.metrics.totalRevenue.value || 0),
    },
    {
      name: "Kas Masuk",
      nilai: Number(metrics.metrics.cashReceived.value || 0),
    },
    {
      name: "Biaya",
      nilai: Number(metrics.metrics.totalExpenses.value || 0),
    },
    {
      name: "Piutang",
      nilai: Number(metrics.metrics.outstandingReceivables.value || 0),
    },
    {
      name: "Liabilitas",
      nilai: Number(metrics.metrics.outstandingLiabilities.value || 0),
    },
  ];
  const hasFinanceData = financeSeries.some((row) => row.nilai > 0);

  const pipelineSeries = Object.entries(metrics.pipelineCounts).map(([stage, total]) => ({
    stage: stage.replace("NEW LEAD", "NEW").replace("NEGOTIATION", "NEGO"),
    total,
  }));
  const hasPipelineData = pipelineSeries.some((row) => row.total > 0);

  const bep = metrics.bepDetails;
  const bepPct = bep.bepProgressPct !== null ? Math.min(100, Math.max(0, bep.bepProgressPct)) : 0;

  return (
    <div className="solap-cmp-wrap">
      <div className="solap-cmp-hero">
        <div>
          <div className="solap-cmp-hero-eyebrow">SOLAP AI COMPANY — MASTER SKILL 2.0</div>
          <h2 className="solap-cmp-hero-title">Dashboard CEO &amp; Komando Bisnis Terpadu</h2>
          <p className="solap-cmp-hero-sub">
            Prinsip Operasional: <strong>&ldquo;Carilah uang kecil untuk diolah.&rdquo;</strong> &bull; Periode:{" "}
            {metrics.reportingPeriod} &bull; {metrics.pendingApprovalsCount} Persetujuan Menunggu CEO
          </p>
        </div>
        <div className="solap-cmp-actions">
          <button type="button" className="solap-cmp-btn" onClick={onRefresh} disabled={loading}>
            <RefreshCw size={15} />
            {loading ? "Memuat..." : "Muat Ulang"}
          </button>
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-gold"
            onClick={() => onNavigate("ceo-approvals")}
          >
            <CheckCircle2 size={15} />
            Approval Center ({metrics.pendingApprovalsCount})
          </button>
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-primary"
            onClick={() => onNavigate("ai-executives")}
          >
            <Bot size={15} />
            7 AI Executives
          </button>
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-green"
            onClick={() => openCompanyProfileModal(db.company)}
          >
            <Building2 size={15} />
            Company Profile (PDF)
          </button>
        </div>
      </div>

      {/* 14 Core Master Skill 2.0 Metric Cards */}
      <div className="solap-cmp-kpi-grid">
        {orderedCards.map((card) => (
          <div key={card.key} className="solap-cmp-kpi">
            <div className="solap-cmp-kpi-top">
              <span className="solap-cmp-kpi-label">{card.label}</span>
              <StatusBadge status={card.status} />
            </div>
            <div
              className={
                card.status === "BELUM ADA DATA"
                  ? "solap-cmp-kpi-val solap-cmp-kpi-val-empty"
                  : "solap-cmp-kpi-val"
              }
            >
              {card.formatted}
            </div>
            <div className="solap-cmp-kpi-meta">
              <div>
                <strong>Periode:</strong> {card.period}
              </div>
              <div>
                <strong>Sumber:</strong> {card.source}
              </div>
              {card.detail ? <div>{card.detail}</div> : null}
            </div>
          </div>
        ))}
      </div>

      {/* Live Automated Packing Summary Card */}
      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <h3 className="solap-cmp-card-title">
            <PackageCheck size={17} />
            Otomatisasi Packing Cargo (Terhubung ke Booking &amp; Resi)
          </h3>
          <button type="button" className="solap-cmp-btn solap-cmp-btn-primary" onClick={() => onNavigate("logistics-ops")}>
            Kelola Otomatisasi Packing
          </button>
        </div>
        {!packingSummary || packingSummary.totalRecords === 0 ? (
          <div className="solap-cmp-empty">
            BELUM ADA DATA booking atau resi untuk dianalisis packing. Setiap booking baru otomatis dideteksi jenis &amp; estimasi biaya packing-nya.
          </div>
        ) : (
          <div className="solap-cmp-kpi-grid" style={{ marginBottom: 0 }}>
            <div className="solap-cmp-kpi">
              <div className="solap-cmp-kpi-top">
                <span className="solap-cmp-kpi-label">Total Dianalisis</span>
                <span className="solap-cmp-status solap-cmp-status-ok">ADA DATA</span>
              </div>
              <div className="solap-cmp-kpi-val">{packingSummary.totalRecords} Kiriman</div>
              <div className="solap-cmp-kpi-meta">Booking &amp; Resi aktif</div>
            </div>
            <div className="solap-cmp-kpi">
              <div className="solap-cmp-kpi-top">
                <span className="solap-cmp-kpi-label">Wajib Packing</span>
                <span className="solap-cmp-status solap-cmp-status-partial">WAJIB</span>
              </div>
              <div className="solap-cmp-kpi-val">{packingSummary.wajibCount} Kiriman</div>
              <div className="solap-cmp-kpi-meta">
                Elektronik, kaca, mesin, cairan, &ge;100 kg
              </div>
            </div>
            <div className="solap-cmp-kpi">
              <div className="solap-cmp-kpi-top">
                <span className="solap-cmp-kpi-label">Menunggu / Selesai</span>
                <span className="solap-cmp-status solap-cmp-status-ok">PROGRES</span>
              </div>
              <div className="solap-cmp-kpi-val">
                {packingSummary.selesaiPackingCount} / {packingSummary.totalRecords}
              </div>
              <div className="solap-cmp-kpi-meta">
                Perlu konfirmasi: {packingSummary.perluKonfirmasiCount} &bull; Proses:{" "}
                {packingSummary.menungguPackingCount}
              </div>
            </div>
            <div className="solap-cmp-kpi">
              <div className="solap-cmp-kpi-top">
                <span className="solap-cmp-kpi-label">Biaya Packing Tercatat</span>
                <span
                  className={`solap-cmp-status ${
                    packingSummary.totalBiayaPacking > 0 ? "solap-cmp-status-ok" : "solap-cmp-status-empty"
                  }`}
                >
                  {packingSummary.totalBiayaPacking > 0 ? "ADA DATA" : "BELUM ADA DATA"}
                </span>
              </div>
              <div
                className={
                  packingSummary.totalBiayaPacking > 0
                    ? "solap-cmp-kpi-val"
                    : "solap-cmp-kpi-val solap-cmp-kpi-val-empty"
                }
              >
                {packingSummary.totalBiayaPacking > 0
                  ? fmtIdr(packingSummary.totalBiayaPacking)
                  : "BELUM ADA DATA"}
              </div>
              <div className="solap-cmp-kpi-meta">Terpisah dari ongkir cargo</div>
            </div>
          </div>
        )}
      </div>

      {/* Live Moving / Pindahan Summary Card */}
      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <h3 className="solap-cmp-card-title">
            <Home size={17} />
            Layanan Pindahan / Moving (Rumah, Kos &amp; Kantor)
          </h3>
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-primary"
            onClick={() => {
              try {
                (window as any).__SOLAP_LOGISTICS_TAB = "moving";
              } catch {}
              onNavigate("logistics-ops");
            }}
          >
            Kelola Pindahan / Moving
          </button>
        </div>
        {!movingSummary || movingSummary.totalRequests === 0 ? (
          <div className="solap-cmp-empty">
            BELUM ADA DATA permintaan pindahan. Permintaan dari form publik website (atau input manual admin) otomatis masuk dan dihitung total volume (m&sup3;) &amp; rekomendasi armadanya di sini.
          </div>
        ) : (
          <div className="solap-cmp-kpi-grid" style={{ marginBottom: 0 }}>
            <div className="solap-cmp-kpi">
              <div className="solap-cmp-kpi-top">
                <span className="solap-cmp-kpi-label">Total Permintaan</span>
                <span className="solap-cmp-status solap-cmp-status-ok">ADA DATA</span>
              </div>
              <div className="solap-cmp-kpi-val">{movingSummary.totalRequests} Permintaan</div>
              <div className="solap-cmp-kpi-meta">
                Rumah: {movingSummary.categoryCounts.rumah} &bull; Kos: {movingSummary.categoryCounts.kos} &bull; Kantor: {movingSummary.categoryCounts.kantor}
              </div>
            </div>
            <div className="solap-cmp-kpi">
              <div className="solap-cmp-kpi-top">
                <span className="solap-cmp-kpi-label">Baru / Cek Armada</span>
                <span className="solap-cmp-status solap-cmp-status-partial">ANTRIAN</span>
              </div>
              <div className="solap-cmp-kpi-val">
                {movingSummary.baruCount + movingSummary.cekArmadaCount} Antrian
              </div>
              <div className="solap-cmp-kpi-meta">
                Penawaran: {movingSummary.penawaranCount} &bull; Deal/Selesai:{" "}
                {movingSummary.dealCount + movingSummary.selesaiCount}
              </div>
            </div>
            <div className="solap-cmp-kpi">
              <div className="solap-cmp-kpi-top">
                <span className="solap-cmp-kpi-label">Total Volume &amp; Berat</span>
                <span className="solap-cmp-status solap-cmp-status-ok">MUATAN</span>
              </div>
              <div className="solap-cmp-kpi-val">
                {movingSummary.totalVolumeM3.toFixed(2).replace(".", ",")} m&sup3;
              </div>
              <div className="solap-cmp-kpi-meta">
                {movingSummary.totalBeratKg} kg &bull; Pakai packing: {movingSummary.withPackingCount}
              </div>
            </div>
            <div className="solap-cmp-kpi">
              <div className="solap-cmp-kpi-top">
                <span className="solap-cmp-kpi-label">Estimasi Nilai Pindahan</span>
                <span
                  className={`solap-cmp-status ${
                    movingSummary.totalEstimasiNilai > 0 ? "solap-cmp-status-ok" : "solap-cmp-status-empty"
                  }`}
                >
                  {movingSummary.totalEstimasiNilai > 0 ? "ADA DATA" : "BELUM ADA DATA"}
                </span>
              </div>
              <div
                className={
                  movingSummary.totalEstimasiNilai > 0
                    ? "solap-cmp-kpi-val"
                    : "solap-cmp-kpi-val solap-cmp-kpi-val-empty"
                }
              >
                {movingSummary.totalEstimasiNilai > 0
                  ? fmtIdr(movingSummary.totalEstimasiNilai)
                  : "BELUM ADA DATA"}
              </div>
              <div className="solap-cmp-kpi-meta">Angkutan + Tenaga + Tol/Parkir + Packing</div>
            </div>
          </div>
        )}
      </div>

      {/* BEP Progress Breakdown */}
      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <h3 className="solap-cmp-card-title">
            <TrendingUp size={17} />
            Analisis Break-Even Point (BEP) Real-Time
          </h3>
          <StatusBadge status={metrics.metrics.bepProgress.status} />
        </div>
        {bep.bepRevenue !== null && bep.bepProgressPct !== null ? (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 700 }}>
              <span>
                Revenue Diakui: {fmtIdr(bep.recognizedRevenue)} / Target BEP: {fmtIdr(bep.bepRevenue)}
              </span>
              <span>{bep.bepProgressPct}%</span>
            </div>
            <div className="solap-cmp-progress">
              <div className="solap-cmp-progress-bar" style={{ width: `${bepPct}%` }} />
            </div>
            <div style={{ fontSize: 12, color: "#526a82", marginTop: 6 }}>
              Biaya Tetap: {fmtIdr(bep.fixedCosts)} &bull; Biaya Variabel/Langsung:{" "}
              {fmtIdr(bep.variableAndDirectCosts)} &bull; Rasio Margin Kontribusi:{" "}
              {bep.contributionMarginRatio !== null
                ? `${Math.round(bep.contributionMarginRatio * 100)}%`
                : "BELUM ADA DATA"}
            </div>
          </div>
        ) : (
          <div className="solap-cmp-empty">
            <strong>BELUM ADA DATA BEP LENGKAP.</strong>
            <div style={{ marginTop: 6 }}>
              Input yang belum tersedia:{" "}
              {bep.missingInputs.length > 0 ? bep.missingInputs.join("; ") : "Revenue & Biaya Tetap"}.
            </div>
            <div style={{ marginTop: 10 }}>
              <button
                type="button"
                className="solap-cmp-btn solap-cmp-btn-primary"
                onClick={() => onNavigate("finance")}
              >
                Lengkapi Data di Finance Management
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Finance & Sales Pipeline Charts */}
      <div className="solap-cmp-two-col">
        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              <FileBarChart size={17} />
              Grafik Keuangan Aktual (Revenue vs Kas vs Biaya)
            </h3>
          </div>
          {hasFinanceData ? (
            <div style={{ width: "100%", height: 240 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={financeSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2ecf5" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: any) => fmtIdr(Number(v))} />
                  <Bar dataKey="nilai" fill="#0b5d94" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="solap-cmp-empty">
              BELUM ADA DATA — Grafik otomatis muncul setelah ada transaksi / biaya / piutang di database.
            </div>
          )}
        </div>

        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              <TrendingUp size={17} />
              Pipeline Sales CRM (7 Tahap)
            </h3>
            <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("sales-crm")}>
              Buka CRM
            </button>
          </div>
          {hasPipelineData ? (
            <div style={{ width: "100%", height: 240 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={pipelineSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2ecf5" />
                  <XAxis dataKey="stage" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="total" fill="#16a34a" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="solap-cmp-empty">
              BELUM ADA DATA — Tambahkan lead di modul Sales CRM untuk memantau konversi ke Confirmed Order.
            </div>
          )}
        </div>
      </div>

      {/* Operational Alerts & Audit Findings */}
      <div className="solap-cmp-two-col">
        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              <AlertTriangle size={17} color="#d97706" />
              Operational Alerts ({metrics.alerts.length})
            </h3>
            <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("operations")}>
              Kelola Ops
            </button>
          </div>
          {metrics.alerts.length === 0 ? (
            <div className="solap-cmp-empty">Tidak ada peringatan operasional aktif saat ini.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {metrics.alerts.slice(0, 6).map((a) => (
                <div
                  key={a.id}
                  className={`solap-cmp-alert ${
                    a.severity === "critical" ? "solap-cmp-alert-crit" : "solap-cmp-alert-warn"
                  }`}
                >
                  <div>
                    <strong>[{a.module}] {a.title}</strong>
                    <div style={{ marginTop: 2 }}>{a.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              <ShieldAlert size={17} color="#b91c1c" />
              Temuan AI Auditor ({metrics.auditFindings.length})
            </h3>
            <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("audit-trail")}>
              Buka Audit Center
            </button>
          </div>
          {metrics.auditFindings.length === 0 ? (
            <div className="solap-cmp-empty">
              Tidak ada temuan integritas data yang memerlukan eskalasi saat ini.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {metrics.auditFindings.slice(0, 6).map((f) => (
                <div
                  key={f.id}
                  className={`solap-cmp-alert ${
                    f.severity === "critical" || f.severity === "high"
                      ? "solap-cmp-alert-crit"
                      : "solap-cmp-alert-warn"
                  }`}
                >
                  <div>
                    <strong>[{f.severity.toUpperCase()}] {f.title}</strong>
                    <div style={{ marginTop: 2 }}>{f.description}</div>
                    <div style={{ marginTop: 3, fontSize: 11.5 }}>
                      <em>Saran:</em> {f.recommendation}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Cargo & System Quick Status */}
      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <h3 className="solap-cmp-card-title">Keterhubungan Ekosistem Cargo &amp; Perusahaan</h3>
          <span className="solap-cmp-status solap-cmp-status-ok">ONLINE &amp; TERKONEKSI</span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("booking")}>
            Booking Cargo ({db.bookings?.length || 0})
          </button>
          <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("pengiriman")}>
            Resi &amp; Pengiriman ({db.shipments?.length || 0})
          </button>
          <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("invoice")}>
            Invoice Cargo ({db.sales?.length || 0})
          </button>
          <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("sales-crm")}>
            Pelanggan CRM ({db.customers?.length || 0})
          </button>
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-primary"
            onClick={() => onNavigate("mini-erp")}
          >
            Mini-ERP &amp; Neraca ({db.erpOrders?.length || 0} order)
          </button>
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-green"
            disabled={syncingEco}
            onClick={async () => {
              setSyncingEco(true);
              setSyncMsg(null);
              try {
                const res = await triggerEcosystemSync();
                await pushCloudSnapshot(res.db);
                setSyncMsg(
                  `Sinkronisasi selesai: ${res.db.erpOrders?.length || 0} ERP order & ${res.db.customers?.length || 0} customer CRM terhubung.`
                );
                onRefresh();
              } catch (err: any) {
                setSyncMsg(err?.message || "Gagal menyinkronkan ekosistem.");
              } finally {
                setSyncingEco(false);
              }
            }}
          >
            <RefreshCw size={14} />
            {syncingEco ? "Menyinkronkan..." : "Sinkronkan Ekosistem"}
          </button>
          <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("reports")}>
            Laporan AI CEO &amp; Backup JSON
          </button>
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-primary"
            onClick={() => openCompanyProfileModal(db.company)}
          >
            <Building2 size={14} />
            Company Profile Resmi (Download PDF)
          </button>
        </div>
        {syncMsg ? (
          <div className="solap-cmp-alert solap-cmp-alert-ok" style={{ marginTop: 10 }}>
            {syncMsg}
          </div>
        ) : null}
      </div>

      {/* Backup, Recovery & Immutable Audit Protection */}
      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <ShieldCheck size={18} color="#0f766e" />
            <h3 className="solap-cmp-card-title">Backup, Recovery &amp; Perlindungan Audit</h3>
          </div>
          <span className="solap-cmp-status solap-cmp-status-ok">
            AUDIT TERKUNCI ({db.auditLogs?.length || 0} LOG)
          </span>
        </div>
        <p style={{ margin: "0 0 12px", fontSize: 13, color: "#475569", lineHeight: 1.55 }}>
          Data tersimpan di <strong>Firebase Firestore (cloud)</strong> — terpisah dari tampilan website. Saat update UI atau re-deploy ke Cloudflare, data dan riwayat audit tidak akan berubah. Riwayat audit bersifat permanen (tidak bisa diubah atau dihapus).
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-primary"
            disabled={recoveryBusy}
            onClick={async () => {
              setRecoveryBusy(true);
              setRecoveryMsg(null);
              try {
                await downloadCompanyBackup();
                setRecoveryMsg({
                  type: "ok",
                  text: "Backup JSON penuh (termasuk Pindahan & Audit Trail) berhasil diunduh ke perangkat Anda.",
                });
              } catch (err: any) {
                setRecoveryMsg({ type: "err", text: err?.message || "Gagal mengunduh backup JSON." });
              } finally {
                setRecoveryBusy(false);
              }
            }}
          >
            <Download size={14} />
            Unduh Backup JSON
          </button>

          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-green"
            disabled={recoveryBusy}
            onClick={async () => {
              setRecoveryBusy(true);
              setRecoveryMsg(null);
              try {
                const cloud = (window as any).__SOLAP_CLOUD;
                if (cloud?.pullAllFromCloud) {
                  await cloud.pullAllFromCloud();
                }
                await onRefresh();
                setRecoveryMsg({
                  type: "ok",
                  text: "Recovery cloud selesai — seluruh data terbaru berhasil dimuat ulang dari Firebase Firestore.",
                });
              } catch (err: any) {
                setRecoveryMsg({ type: "err", text: err?.message || "Gagal memulihkan data dari cloud." });
              } finally {
                setRecoveryBusy(false);
              }
            }}
          >
            <RefreshCw size={14} />
            Recovery dari Cloud
          </button>

          <button
            type="button"
            className="solap-cmp-btn"
            disabled={recoveryBusy}
            onClick={() => restoreInputRef.current?.click()}
          >
            <Upload size={14} />
            Recovery dari File JSON
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: "none" }}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setRecoveryBusy(true);
              setRecoveryMsg(null);
              try {
                const rawText = await file.text();
                const parsed = JSON.parse(rawText);
                await restoreCompanyBackup(parsed);
                await onRefresh();
                setRecoveryMsg({
                  type: "ok",
                  text: "Data berhasil dipulihkan dari file backup JSON. Riwayat audit lama tetap utuh.",
                });
              } catch (err: any) {
                setRecoveryMsg({
                  type: "err",
                  text: err?.message || "File backup JSON tidak valid atau gagal dipulihkan.",
                });
              } finally {
                setRecoveryBusy(false);
              }
            }}
          />

          <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("audit-trail")}>
            Lihat Audit Trail ({db.auditLogs?.length || 0})
          </button>
        </div>
        {recoveryMsg ? (
          <div
            className={`solap-cmp-alert ${recoveryMsg.type === "ok" ? "solap-cmp-alert-ok" : ""}`}
            style={{
              marginTop: 10,
              ...(recoveryMsg.type === "err"
                ? { background: "#fef2f2", borderColor: "#fecaca", color: "#991b1b" }
                : {}),
            }}
          >
            {recoveryMsg.text}
          </div>
        ) : null}
      </div>
    </div>
  );
}
