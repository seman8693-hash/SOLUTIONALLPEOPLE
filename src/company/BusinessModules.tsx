import React, { useMemo, useRef, useState } from "react";
import {
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit3,
  FileBarChart,
  FileSpreadsheet,
  Megaphone,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Truck,
  Upload,
  Users,
  Wallet,
} from "lucide-react";
import * as XLSX from "xlsx";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CompanySnapshotMetrics, CustomerRecord, LeadStage } from "../../server/types";
import type { PackingSummarySnapshot } from "../../server/packing-engine";
import type { MovingSummarySnapshot } from "../../server/moving-engine";
import { PackingAutomationPanel } from "./PackingAutomationPanel";
import { MovingManagementPanel } from "./MovingManagementPanel";
import { openPrintCenter } from "./PrintCenterModal";
import { openCompanyProfileModal } from "./CompanyProfileModal";
import { fromOrder } from "./print-engine";
import {
  convertQuotationToOrder,
  createCompanyRecord,
  downloadCompanyBackup,
  fetchCompanyState,
  fmtIdr,
  generateCeoReport,
  pushCloudSnapshot,
  requestDeleteCompanyRecord,
  restoreCompanyBackup,
  runAiAuditScan,
  triggerEcosystemSync,
  updateCompanyRecord,
  type CompanyDbSlice,
} from "./api";

interface Props {
  section:
    | "finance"
    | "sales-crm"
    | "marketing"
    | "operations"
    | "logistics-ops"
    | "audit-trail"
    | "reports";
  db: CompanyDbSlice;
  metrics: CompanySnapshotMetrics;
  packingSummary?: PackingSummarySnapshot;
  movingSummary?: MovingSummarySnapshot;
  onStateChanged: () => void;
  onNavigate: (section: string) => void;
}

const LEAD_STAGES: LeadStage[] = [
  "NEW LEAD",
  "CONTACTED",
  "QUALIFIED",
  "QUOTATION",
  "NEGOTIATION",
  "WON",
  "LOST",
];

export function BusinessModules({
  section,
  db,
  metrics,
  packingSummary,
  movingSummary,
  onStateChanged,
  onNavigate,
}: Props) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [logisticsTab, setLogisticsTab] = useState<"packing" | "moving" | "vendors">("packing");

  React.useEffect(() => {
    if (section === "logistics-ops") {
      const requested = (window as any).__SOLAP_LOGISTICS_TAB;
      if (requested === "moving" || requested === "packing" || requested === "vendors") {
        setLogisticsTab(requested);
        try {
          delete (window as any).__SOLAP_LOGISTICS_TAB;
        } catch {}
      }
    }
  }, [section]);

  const [financeTab, setFinanceTab] = useState<
    "transactions" | "expenses" | "receivables" | "liabilities"
  >("transactions");
  const [crmTab, setCrmTab] = useState<"customers" | "leads" | "quotations" | "orders">("customers");
  const [custSearch, setCustSearch] = useState("");
  const [custFilterSumber, setCustFilterSumber] = useState("ALL");
  const [custFilterSegmen, setCustFilterSegmen] = useState("ALL");
  const [custFilterStatus, setCustFilterStatus] = useState("ALL");
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [custForm, setCustForm] = useState({
    nama: "",
    perusahaan: "",
    hp: "",
    email: "",
    kota: "",
    alamat: "",
    segmen: "Reguler LTL",
    sumber: "Input Manual CRM",
    pic: "",
    npwp: "",
    status: "active" as "active" | "prospek" | "vip" | "inactive",
    catatan: "",
  });

  // Finance forms
  const [trxForm, setTrxForm] = useState({
    type: "income",
    category: "Cargo Operations",
    description: "",
    amount: "",
    paymentStatus: "paid",
    supportingEvidence: "",
  });
  const [expForm, setExpForm] = useState({
    category: "variable",
    description: "",
    vendorName: "",
    amount: "",
    evidenceRef: "",
    requestApproval: true,
  });
  const [arForm, setArForm] = useState({ customerName: "", amount: "", dueDate: "", notes: "" });
  const [apForm, setApForm] = useState({ vendorName: "", description: "", amount: "", dueDate: "" });

  // CRM forms
  const [leadForm, setLeadForm] = useState({
    customerName: "",
    companyName: "",
    contact: "",
    serviceRequirement: "",
    estimatedValue: "",
    stage: "NEW LEAD" as LeadStage,
  });
  const [quoForm, setQuoForm] = useState({
    customerName: "",
    origin: "Tangerang Raya",
    destination: "",
    mode: "Cargo Darat / FTL",
    weightOrFleet: "",
    vendorCost: "",
    sellingPrice: "",
  });

  // Marketing, Ops, Logistics forms
  const [cmpForm, setCmpForm] = useState({
    name: "",
    channel: "Organik / WhatsApp",
    budget: "",
    isPaidAd: false,
    notes: "",
  });
  const [opsForm, setOpsForm] = useState({
    title: "",
    sopRef: "",
    assignee: "Tim Operasional",
    priority: "medium",
    dueDate: "",
    notes: "",
  });
  const [vndForm, setVndForm] = useState({
    name: "",
    serviceType: "Cargo Darat / FTL",
    routes: "",
    contact: "",
    pic: "",
    paymentTerms: "COD / Tempo",
  });

  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  async function runAction(fn: () => Promise<string | void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      onStateChanged();
    } catch (e: any) {
      setError(e?.message || "Terjadi kesalahan saat memproses data.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestDelete(col: string, id: string, label: string) {
    await runAction(async () => {
      const res = await requestDeleteCompanyRecord(col, id, `Permintaan hapus ${label}`);
      return `Permintaan hapus ${label} (${res.approval.id}) telah dikirim ke CEO Approval Center.`;
    });
  }

  /* ==================== FINANCE MANAGEMENT ==================== */
  if (section === "finance") {
    return (
      <div className="solap-cmp-wrap">
        <div className="solap-cmp-hero">
          <div>
            <div className="solap-cmp-hero-eyebrow">MODUL KEUANGAN TERPADU</div>
            <h2 className="solap-cmp-hero-title">Finance Management (AI CFO Guardrail)</h2>
            <p className="solap-cmp-hero-sub">
              Revenue ({metrics.metrics.totalRevenue.formatted}) terpisah dari Cash Received (
              {metrics.metrics.cashReceived.formatted}). Pengeluaran/transfer wajib CEO Approval.
            </p>
          </div>
          <div className="solap-cmp-actions">
            <button
              type="button"
              className="solap-cmp-btn solap-cmp-btn-primary"
              onClick={() => onNavigate("mini-erp")}
            >
              Mini-ERP v21 &amp; Neraca
            </button>
            <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("ceo-approvals")}>
              Buka CEO Approval ({metrics.pendingApprovalsCount})
            </button>
          </div>
        </div>

        {error ? <div className="solap-cmp-alert solap-cmp-alert-crit">{error}</div> : null}
        {notice ? <div className="solap-cmp-alert solap-cmp-alert-ok">{notice}</div> : null}

        <div className="solap-cmp-tabs">
          {[
            ["transactions", `Transaksi (${db.transactions.length})`],
            ["expenses", `Biaya & Beban (${db.expenses.length})`],
            ["receivables", `Piutang / AR (${db.receivables.length})`],
            ["liabilities", `Liabilitas / AP (${db.liabilities.length})`],
          ].map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              className={`solap-cmp-tab ${financeTab === k ? "solap-cmp-tab-active" : ""}`}
              onClick={() => setFinanceTab(k as any)}
            >
              {lbl}
            </button>
          ))}
        </div>

        {financeTab === "transactions" ? (
          <div className="solap-cmp-card">
            <div className="solap-cmp-card-head">
              <h3 className="solap-cmp-card-title">
                <Wallet size={17} />
                Buku Transaksi Keuangan
              </h3>
            </div>
            <form
              className="solap-cmp-form-grid"
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  const res = await createCompanyRecord("transactions", {
                    ...trxForm,
                    amount: Number(trxForm.amount),
                  });
                  setTrxForm({
                    type: "income",
                    category: "Cargo Operations",
                    description: "",
                    amount: "",
                    paymentStatus: "paid",
                    supportingEvidence: "",
                  });
                  return res.approvalCreated
                    ? `Transaksi dicatat. Pembayaran/transfer masuk CEO Approval (${res.approvalCreated.id}).`
                    : `Transaksi ${res.record.id} berhasil disimpan.`;
                });
              }}
            >
              <div className="solap-cmp-field">
                <label>Tipe</label>
                <select
                  className="solap-cmp-select"
                  value={trxForm.type}
                  onChange={(e) => setTrxForm({ ...trxForm, type: e.target.value })}
                >
                  <option value="income">Pemasukan (Income)</option>
                  <option value="expense">Pengeluaran (Expense)</option>
                  <option value="transfer">Transfer Kas</option>
                </select>
              </div>
              <div className="solap-cmp-field">
                <label>Kategori</label>
                <input
                  className="solap-cmp-input"
                  value={trxForm.category}
                  onChange={(e) => setTrxForm({ ...trxForm, category: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Deskripsi *</label>
                <input
                  className="solap-cmp-input"
                  required
                  value={trxForm.description}
                  onChange={(e) => setTrxForm({ ...trxForm, description: e.target.value })}
                  placeholder="Contoh: Pembayaran resi cargo Surabaya"
                />
              </div>
              <div className="solap-cmp-field">
                <label>Nominal (Rp) *</label>
                <input
                  type="number"
                  className="solap-cmp-input"
                  required
                  min={1}
                  value={trxForm.amount}
                  onChange={(e) => setTrxForm({ ...trxForm, amount: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Status Pembayaran</label>
                <select
                  className="solap-cmp-select"
                  value={trxForm.paymentStatus}
                  onChange={(e) => setTrxForm({ ...trxForm, paymentStatus: e.target.value })}
                >
                  <option value="paid">Lunas (Paid)</option>
                  <option value="partial">Sebagian (DP)</option>
                  <option value="unpaid">Belum Dibayar</option>
                </select>
              </div>
              <div className="solap-cmp-field">
                <label>No. Bukti / Ref</label>
                <input
                  className="solap-cmp-input"
                  value={trxForm.supportingEvidence}
                  onChange={(e) => setTrxForm({ ...trxForm, supportingEvidence: e.target.value })}
                  placeholder="No. resi / transfer"
                />
              </div>
              <div className="solap-cmp-field" style={{ justifyContent: "flex-end" }}>
                <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                  <Plus size={15} />
                  Simpan Transaksi
                </button>
              </div>
            </form>

            {db.transactions.length === 0 ? (
              <div className="solap-cmp-empty">BELUM ADA DATA transaksi.</div>
            ) : (
              <div className="solap-cmp-table-wrap">
                <table className="solap-cmp-table">
                  <thead>
                    <tr>
                      <th>Tanggal / ID</th>
                      <th>Tipe &amp; Kategori</th>
                      <th>Deskripsi</th>
                      <th>Nominal</th>
                      <th>Status &amp; Bukti</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.transactions.map((t) => (
                      <tr key={t.id}>
                        <td>
                          <strong>{t.date}</strong>
                          <div style={{ fontSize: 11, color: "#526a82" }}>{t.id}</div>
                        </td>
                        <td>
                          {t.type.toUpperCase()} / {t.category}
                        </td>
                        <td>{t.description}</td>
                        <td>{fmtIdr(t.amount)}</td>
                        <td>
                          <span
                            className={`solap-cmp-status ${
                              t.paymentStatus === "paid"
                                ? "solap-cmp-status-ok"
                                : "solap-cmp-status-empty"
                            }`}
                          >
                            {t.paymentStatus.toUpperCase()}
                          </span>
                          <div style={{ fontSize: 11, color: "#526a82", marginTop: 3 }}>
                            Bukti: {t.supportingEvidence || "BELUM ADA"}
                          </div>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="solap-cmp-btn solap-cmp-btn-danger"
                            onClick={() => handleRequestDelete("transactions", t.id, t.description)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {financeTab === "expenses" ? (
          <div className="solap-cmp-card">
            <div className="solap-cmp-card-head">
              <h3 className="solap-cmp-card-title">Biaya Tetap, Variabel &amp; Vendor</h3>
            </div>
            <form
              className="solap-cmp-form-grid"
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  const res = await createCompanyRecord("expenses", {
                    ...expForm,
                    amount: Number(expForm.amount),
                  });
                  setExpForm({
                    category: "variable",
                    description: "",
                    vendorName: "",
                    amount: "",
                    evidenceRef: "",
                    requestApproval: true,
                  });
                  return res.approvalCreated
                    ? `Biaya dicatat & diajukan ke CEO Approval (${res.approvalCreated.id}).`
                    : `Biaya ${res.record.id} berhasil disimpan.`;
                });
              }}
            >
              <div className="solap-cmp-field">
                <label>Kategori Biaya (BEP)</label>
                <select
                  className="solap-cmp-select"
                  value={expForm.category}
                  onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                >
                  <option value="fixed">Fixed Cost (Biaya Tetap)</option>
                  <option value="variable">Variable Cost (Operasional)</option>
                  <option value="vendor">Biaya Vendor / Transporter</option>
                  <option value="cogs">COGS Langsung Cargo</option>
                  <option value="marketing">Marketing</option>
                  <option value="admin">Administrasi</option>
                </select>
              </div>
              <div className="solap-cmp-field">
                <label>Deskripsi *</label>
                <input
                  className="solap-cmp-input"
                  required
                  value={expForm.description}
                  onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Vendor / Penerima</label>
                <input
                  className="solap-cmp-input"
                  value={expForm.vendorName}
                  onChange={(e) => setExpForm({ ...expForm, vendorName: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Nominal (Rp) *</label>
                <input
                  type="number"
                  className="solap-cmp-input"
                  required
                  min={1}
                  value={expForm.amount}
                  onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>No. Kwitansi / Bukti</label>
                <input
                  className="solap-cmp-input"
                  value={expForm.evidenceRef}
                  onChange={(e) => setExpForm({ ...expForm, evidenceRef: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field" style={{ justifyContent: "flex-end" }}>
                <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                  <Plus size={15} />
                  Catat &amp; Ajukan Approval
                </button>
              </div>
            </form>

            {db.expenses.length === 0 ? (
              <div className="solap-cmp-empty">BELUM ADA DATA biaya.</div>
            ) : (
              <div className="solap-cmp-table-wrap">
                <table className="solap-cmp-table">
                  <thead>
                    <tr>
                      <th>Tanggal / Kategori</th>
                      <th>Deskripsi &amp; Vendor</th>
                      <th>Nominal</th>
                      <th>Status Approval CEO</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.expenses.map((ex) => (
                      <tr key={ex.id}>
                        <td>
                          <strong>{ex.date}</strong>
                          <div style={{ fontSize: 11, color: "#526a82" }}>{ex.category.toUpperCase()}</div>
                        </td>
                        <td>
                          {ex.description}
                          <div style={{ fontSize: 11, color: "#526a82" }}>
                            Vendor: {ex.vendorName || "-"} &bull; Bukti: {ex.evidenceRef || "BELUM ADA"}
                          </div>
                        </td>
                        <td>{fmtIdr(ex.amount)}</td>
                        <td>
                          <span
                            className={`solap-cmp-status ${
                              ex.approvedByCeo ? "solap-cmp-status-ok" : "solap-cmp-status-empty"
                            }`}
                          >
                            {ex.approvedByCeo ? "CEO APPROVED" : "MENUNGGU APPROVAL"}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="solap-cmp-btn solap-cmp-btn-danger"
                            onClick={() => handleRequestDelete("expenses", ex.id, ex.description)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {financeTab === "receivables" ? (
          <div className="solap-cmp-card">
            <div className="solap-cmp-card-head">
              <h3 className="solap-cmp-card-title">Daftar Piutang Pelanggan (Receivables)</h3>
            </div>
            <form
              className="solap-cmp-form-grid"
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  await createCompanyRecord("receivables", {
                    ...arForm,
                    amount: Number(arForm.amount),
                  });
                  setArForm({ customerName: "", amount: "", dueDate: "", notes: "" });
                  return "Piutang baru berhasil dicatat.";
                });
              }}
            >
              <div className="solap-cmp-field">
                <label>Nama Pelanggan *</label>
                <input
                  className="solap-cmp-input"
                  required
                  value={arForm.customerName}
                  onChange={(e) => setArForm({ ...arForm, customerName: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Nominal Tagihan *</label>
                <input
                  type="number"
                  className="solap-cmp-input"
                  required
                  min={1}
                  value={arForm.amount}
                  onChange={(e) => setArForm({ ...arForm, amount: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Jatuh Tempo</label>
                <input
                  type="date"
                  className="solap-cmp-input"
                  value={arForm.dueDate}
                  onChange={(e) => setArForm({ ...arForm, dueDate: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Catatan</label>
                <input
                  className="solap-cmp-input"
                  value={arForm.notes}
                  onChange={(e) => setArForm({ ...arForm, notes: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field" style={{ justifyContent: "flex-end" }}>
                <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                  <Plus size={15} />
                  Tambah Piutang
                </button>
              </div>
            </form>

            {db.receivables.length === 0 ? (
              <div className="solap-cmp-empty">BELUM ADA DATA piutang.</div>
            ) : (
              <div className="solap-cmp-table-wrap">
                <table className="solap-cmp-table">
                  <thead>
                    <tr>
                      <th>Pelanggan</th>
                      <th>Tagihan</th>
                      <th>Terbayar</th>
                      <th>Sisa Saldo</th>
                      <th>Jatuh Tempo / Status</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.receivables.map((ar) => (
                      <tr key={ar.id}>
                        <td>
                          <strong>{ar.customerName}</strong>
                          <div style={{ fontSize: 11, color: "#526a82" }}>{ar.notes || ar.id}</div>
                        </td>
                        <td>{fmtIdr(ar.amount)}</td>
                        <td>{fmtIdr(ar.paidAmount)}</td>
                        <td>{fmtIdr(ar.balance)}</td>
                        <td>
                          {ar.dueDate} &bull;{" "}
                          <span className="solap-cmp-status solap-cmp-status-empty">
                            {ar.status.toUpperCase()}
                          </span>
                        </td>
                        <td style={{ display: "flex", gap: 6 }}>
                          {ar.balance > 0 ? (
                            <button
                              type="button"
                              className="solap-cmp-btn solap-cmp-btn-green"
                              onClick={() =>
                                runAction(async () => {
                                  await updateCompanyRecord("receivables", ar.id, {
                                    paidAmount: ar.amount,
                                  });
                                  return `Piutang ${ar.id} ditandai lunas.`;
                                })
                              }
                            >
                              Tandai Lunas
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="solap-cmp-btn solap-cmp-btn-danger"
                            onClick={() => handleRequestDelete("receivables", ar.id, ar.customerName)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {financeTab === "liabilities" ? (
          <div className="solap-cmp-card">
            <div className="solap-cmp-card-head">
              <h3 className="solap-cmp-card-title">Daftar Kewajiban / Utang Vendor (Liabilities)</h3>
            </div>
            <form
              className="solap-cmp-form-grid"
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  await createCompanyRecord("liabilities", {
                    ...apForm,
                    amount: Number(apForm.amount),
                  });
                  setApForm({ vendorName: "", description: "", amount: "", dueDate: "" });
                  return "Liabilitas baru berhasil dicatat.";
                });
              }}
            >
              <div className="solap-cmp-field">
                <label>Nama Vendor *</label>
                <input
                  className="solap-cmp-input"
                  required
                  value={apForm.vendorName}
                  onChange={(e) => setApForm({ ...apForm, vendorName: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Keterangan</label>
                <input
                  className="solap-cmp-input"
                  value={apForm.description}
                  onChange={(e) => setApForm({ ...apForm, description: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Nominal *</label>
                <input
                  type="number"
                  className="solap-cmp-input"
                  required
                  min={1}
                  value={apForm.amount}
                  onChange={(e) => setApForm({ ...apForm, amount: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Jatuh Tempo</label>
                <input
                  type="date"
                  className="solap-cmp-input"
                  value={apForm.dueDate}
                  onChange={(e) => setApForm({ ...apForm, dueDate: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field" style={{ justifyContent: "flex-end" }}>
                <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                  <Plus size={15} />
                  Tambah Liabilitas
                </button>
              </div>
            </form>

            {db.liabilities.length === 0 ? (
              <div className="solap-cmp-empty">BELUM ADA DATA liabilitas.</div>
            ) : (
              <div className="solap-cmp-table-wrap">
                <table className="solap-cmp-table">
                  <thead>
                    <tr>
                      <th>Vendor</th>
                      <th>Keterangan</th>
                      <th>Total</th>
                      <th>Sisa Saldo</th>
                      <th>Status</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.liabilities.map((ap) => (
                      <tr key={ap.id}>
                        <td>{ap.vendorName}</td>
                        <td>{ap.description}</td>
                        <td>{fmtIdr(ap.amount)}</td>
                        <td>{fmtIdr(ap.balance)}</td>
                        <td>
                          {ap.dueDate} &bull; {ap.status.toUpperCase()}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="solap-cmp-btn solap-cmp-btn-danger"
                            onClick={() => handleRequestDelete("liabilities", ap.id, ap.vendorName)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </div>
    );
  }

  /* ==================== SALES CRM ==================== */
  const customersList: CustomerRecord[] = useMemo(
    () => (Array.isArray(db.customers) ? db.customers : []),
    [db.customers]
  );

  const customerSources = useMemo(() => {
    const s = new Set<string>();
    for (const c of customersList) {
      if (c.sumber) s.add(String(c.sumber));
    }
    return Array.from(s).sort();
  }, [customersList]);

  const customerSegments = useMemo(() => {
    const s = new Set<string>();
    for (const c of customersList) {
      if (c.segmen) s.add(String(c.segmen));
    }
    return Array.from(s).sort();
  }, [customersList]);

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    return customersList.filter((c) => {
      if (custFilterSumber !== "ALL" && String(c.sumber || "Input Manual CRM") !== custFilterSumber) {
        return false;
      }
      if (custFilterSegmen !== "ALL" && String(c.segmen || "Umum") !== custFilterSegmen) {
        return false;
      }
      if (custFilterStatus !== "ALL" && String(c.status || "active") !== custFilterStatus) {
        return false;
      }
      if (!q) return true;
      const hay = [
        c.id,
        c.nama,
        c.name,
        c.perusahaan,
        c.hp,
        c.phone,
        c.email,
        c.kota,
        c.tujuan,
        c.alamat,
        c.address,
        c.pic,
        c.sumber,
        c.segmen,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [customersList, custSearch, custFilterSumber, custFilterSegmen, custFilterStatus]);

  if (section === "sales-crm") {
    const totalCustRevenue = customersList.reduce(
      (sum, c) => sum + Number(c.totalRevenue ?? c.totalSpend ?? 0),
      0
    );
    const totalLeadPipelineVal = db.leads
      .filter((l) => l.stage !== "LOST")
      .reduce((sum, l) => sum + Number(l.estimatedValue || 0), 0);
    const wonLeadsCount = db.leads.filter((l) => l.stage === "WON").length;
    const wonRateText =
      db.leads.length > 0 ? `${Math.round((wonLeadsCount / db.leads.length) * 100)}%` : "BELUM ADA DATA";

    const sourceDistributionMap = new Map<string, number>();
    for (const c of customersList) {
      const src = String(c.sumber || "Lainnya");
      sourceDistributionMap.set(src, (sourceDistributionMap.get(src) || 0) + 1);
    }
    const sourceChartData = Array.from(sourceDistributionMap.entries()).map(([sumber, total]) => ({
      sumber: sumber.length > 16 ? sumber.slice(0, 15) + "…" : sumber,
      total,
    }));
    const pipelineChartData = Object.entries(metrics.pipelineCounts).map(([stage, total]) => ({
      stage: stage.replace("NEW LEAD", "NEW").replace("NEGOTIATION", "NEGO"),
      total,
    }));

    const mapCustomerExportRows = (rows: CustomerRecord[]) =>
      rows.map((c) => ({
        "ID Customer": c.id,
        "Nama Lengkap": c.nama || c.name || "-",
        "Perusahaan / Usaha": c.perusahaan || "-",
        "No HP / WhatsApp": c.hp || c.phone || "-",
        Email: c.email || "-",
        "Kota / Tujuan": c.kota || c.tujuan || "-",
        "Alamat Lengkap": c.alamat || c.address || "-",
        "Sumber Data": c.sumber || "Input Manual CRM",
        Segmen: c.segmen || "Umum",
        "PIC / Kontak": c.pic || "-",
        NPWP: c.npwp || "-",
        Status: String(c.status || "active").toUpperCase(),
        "Total Order": Number(c.totalOrders ?? c.orderCount ?? 0),
        "Total Revenue (IDR)": Number(c.totalRevenue ?? c.totalSpend ?? 0),
        "Order Terakhir": c.lastOrderDate || "-",
        "Auto-Sync Dari": c.autoSyncedFrom || "Manual CRM",
        Catatan: c.catatan || "-",
      }));

    const exportCustomersWorkbook = (rows: CustomerRecord[]) => {
      const today = new Date().toISOString().slice(0, 10);
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(
        rows.length > 0
          ? mapCustomerExportRows(rows)
          : [{ Info: "BELUM ADA DATA customer yang sesuai filter." }]
      );
      XLSX.utils.book_append_sheet(wb, ws, "Sumber Data Customer");
      XLSX.writeFile(wb, `Sumber_Data_Customer_SOLAP_${today}.xlsx`);
      setNotice(`File Excel Customer (${rows.length} baris) berhasil diunduh.`);
    };

    const exportFullCrmWorkbook = () => {
      const today = new Date().toISOString().slice(0, 10);
      const wb = XLSX.utils.book_new();
      const summaryRows = [
        { Indikator: "Periode Laporan", Nilai: metrics.reportingPeriod },
        { Indikator: "Total Customer Terdaftar", Nilai: customersList.length },
        { Indikator: "Total Revenue Customer (IDR)", Nilai: totalCustRevenue },
        { Indikator: "Active Sales Leads", Nilai: Number(metrics.metrics.activeSalesLeads.value || 0) },
        { Indikator: "Total Nilai Pipeline Leads (IDR)", Nilai: totalLeadPipelineVal },
        { Indikator: "Won Rate Leads", Nilai: wonRateText },
        { Indikator: "Total Quotations", Nilai: db.quotations.length },
        { Indikator: "Confirmed Orders", Nilai: db.orders.length },
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), "Dashboard CRM");
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          customersList.length > 0
            ? mapCustomerExportRows(customersList)
            : [{ Info: "BELUM ADA DATA Customer" }]
        ),
        "Sumber Data Customer"
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          db.leads.length > 0
            ? db.leads.map((l) => ({
                ID: l.id,
                Pelanggan: l.customerName,
                Perusahaan: l.companyName || "-",
                Kontak: l.contact,
                Kebutuhan: l.serviceRequirement,
                "Estimasi Nilai (IDR)": l.estimatedValue,
                Tahap: l.stage,
                "Penanggung Jawab": l.responsiblePerson || "-",
                Catatan: l.notes || "-",
              }))
            : [{ Info: "BELUM ADA DATA Leads" }]
        ),
        "Leads Pipeline"
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          db.quotations.length > 0
            ? db.quotations.map((q) => ({
                ID: q.id,
                Pelanggan: q.customerName,
                Asal: q.origin,
                Tujuan: q.destination,
                Moda: q.mode,
                "Armada / Berat": q.weightOrFleet,
                "Biaya Vendor (IDR)": q.vendorCost,
                "Harga Jual (IDR)": q.sellingPrice,
                "Estimasi Margin (IDR)": q.estimatedMargin,
                Status: q.status,
              }))
            : [{ Info: "BELUM ADA DATA Quotations" }]
        ),
        "Quotations"
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          db.orders.length > 0
            ? db.orders.map((o) => ({
                ID: o.id,
                "Tanggal Order": o.orderDate,
                Pelanggan: o.customerName,
                Deskripsi: o.description,
                "Nilai Order (IDR)": o.amount,
                "Biaya Vendor (IDR)": o.vendorCost,
                "Gross Margin (IDR)": o.grossMargin,
                Status: o.status,
              }))
            : [{ Info: "BELUM ADA DATA Confirmed Orders" }]
        ),
        "Confirmed Orders"
      );
      XLSX.writeFile(wb, `Laporan_CRM_SOLAP_${today}.xlsx`);
      setNotice("Laporan Excel CRM Lengkap (5 sheet) berhasil diunduh.");
    };

    const exportCustomersCsv = (rows: CustomerRecord[]) => {
      const today = new Date().toISOString().slice(0, 10);
      const exportRows = mapCustomerExportRows(rows);
      const ws = XLSX.utils.json_to_sheet(
        exportRows.length > 0 ? exportRows : [{ Info: "BELUM ADA DATA" }]
      );
      const csv = XLSX.utils.sheet_to_csv(ws);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Sumber_Data_Customer_SOLAP_${today}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setNotice(`File CSV Customer (${rows.length} baris) berhasil diunduh.`);
    };

    const resetCustForm = () => {
      setEditingCustomerId(null);
      setCustForm({
        nama: "",
        perusahaan: "",
        hp: "",
        email: "",
        kota: "",
        alamat: "",
        segmen: "Reguler LTL",
        sumber: "Input Manual CRM",
        pic: "",
        npwp: "",
        status: "active",
        catatan: "",
      });
    };

    return (
      <div className="solap-cmp-wrap">
        <div className="solap-cmp-hero">
          <div>
            <div className="solap-cmp-hero-eyebrow">
              DASHBOARD CRM &amp; SUMBER DATA CUSTOMER TERPADU
            </div>
            <h2 className="solap-cmp-hero-title">
              Sales CRM Dashboard &amp; Sumber Customer (AI SALES)
            </h2>
            <p className="solap-cmp-hero-sub">
              Otomatis terhubung dengan Booking Cargo, Invoice, Resi Pengiriman, Leads 7 Tahap, serta
              unduhan Excel (.xlsx) lengkap.
            </p>
          </div>
          <div className="solap-cmp-actions">
            <button
              type="button"
              className="solap-cmp-btn"
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  const res = await triggerEcosystemSync();
                  await pushCloudSnapshot(res.db);
                  return `Sinkronisasi selesai: ${res.db.customers?.length || 0} customer terhubung otomatis.`;
                })
              }
            >
              <RefreshCw size={14} />
              Sinkronkan Customer
            </button>
            <button
              type="button"
              className="solap-cmp-btn solap-cmp-btn-green"
              onClick={exportFullCrmWorkbook}
            >
              <FileSpreadsheet size={15} />
              Download Excel CRM Lengkap (.xlsx)
            </button>
            <button
              type="button"
              className="solap-cmp-btn solap-cmp-btn-primary"
              onClick={() => exportCustomersWorkbook(filteredCustomers)}
            >
              <Download size={14} />
              Excel Customer ({filteredCustomers.length})
            </button>
            <button
              type="button"
              className="solap-cmp-btn"
              onClick={() => exportCustomersCsv(filteredCustomers)}
            >
              <Download size={14} />
              CSV Customer
            </button>
          </div>
        </div>

        {error ? <div className="solap-cmp-alert solap-cmp-alert-crit">{error}</div> : null}
        {notice ? <div className="solap-cmp-alert solap-cmp-alert-ok">{notice}</div> : null}

        {/* CRM Dashboard KPI Strip */}
        <div className="solap-cmp-kpi-grid">
          <div className="solap-cmp-kpi">
            <div className="solap-cmp-kpi-top">
              <span className="solap-cmp-kpi-label">Total Sumber Customer</span>
              <span
                className={`solap-cmp-status ${
                  customersList.length > 0 ? "solap-cmp-status-ok" : "solap-cmp-status-empty"
                }`}
              >
                {customersList.length > 0 ? "ADA DATA" : "BELUM ADA DATA"}
              </span>
            </div>
            <div
              className={
                customersList.length > 0
                  ? "solap-cmp-kpi-val"
                  : "solap-cmp-kpi-val solap-cmp-kpi-val-empty"
              }
            >
              {customersList.length > 0 ? `${customersList.length} Customer` : "BELUM ADA DATA"}
            </div>
            <div className="solap-cmp-kpi-meta">
              Tersaring saat ini: {filteredCustomers.length} baris
            </div>
          </div>

          <div className="solap-cmp-kpi">
            <div className="solap-cmp-kpi-top">
              <span className="solap-cmp-kpi-label">Total Revenue Customer</span>
              <span
                className={`solap-cmp-status ${
                  totalCustRevenue > 0 ? "solap-cmp-status-ok" : "solap-cmp-status-empty"
                }`}
              >
                {totalCustRevenue > 0 ? "ADA DATA" : "BELUM ADA DATA"}
              </span>
            </div>
            <div
              className={
                totalCustRevenue > 0
                  ? "solap-cmp-kpi-val"
                  : "solap-cmp-kpi-val solap-cmp-kpi-val-empty"
              }
            >
              {totalCustRevenue > 0 ? fmtIdr(totalCustRevenue) : "BELUM ADA DATA"}
            </div>
            <div className="solap-cmp-kpi-meta">Akumulasi order &amp; invoice terhubung</div>
          </div>

          <div className="solap-cmp-kpi">
            <div className="solap-cmp-kpi-top">
              <span className="solap-cmp-kpi-label">Active Leads &amp; Pipeline</span>
              <span
                className={`solap-cmp-status ${
                  db.leads.length > 0 ? "solap-cmp-status-ok" : "solap-cmp-status-empty"
                }`}
              >
                {db.leads.length > 0 ? "ADA DATA" : "BELUM ADA DATA"}
              </span>
            </div>
            <div
              className={
                db.leads.length > 0
                  ? "solap-cmp-kpi-val"
                  : "solap-cmp-kpi-val solap-cmp-kpi-val-empty"
              }
            >
              {db.leads.length > 0 ? fmtIdr(totalLeadPipelineVal) : "BELUM ADA DATA"}
            </div>
            <div className="solap-cmp-kpi-meta">
              {metrics.metrics.activeSalesLeads.formatted} &bull; Won Rate: {wonRateText}
            </div>
          </div>

          <div className="solap-cmp-kpi">
            <div className="solap-cmp-kpi-top">
              <span className="solap-cmp-kpi-label">Quotation &amp; Confirmed Order</span>
              <span
                className={`solap-cmp-status ${
                  db.orders.length > 0 ? "solap-cmp-status-ok" : "solap-cmp-status-empty"
                }`}
              >
                {db.orders.length > 0 ? "ADA DATA" : "BELUM ADA DATA"}
              </span>
            </div>
            <div
              className={
                db.orders.length > 0
                  ? "solap-cmp-kpi-val"
                  : "solap-cmp-kpi-val solap-cmp-kpi-val-empty"
              }
            >
              {db.orders.length > 0 ? `${db.orders.length} Order` : "BELUM ADA DATA"}
            </div>
            <div className="solap-cmp-kpi-meta">{db.quotations.length} Penawaran (Quotation)</div>
          </div>
        </div>

        {/* CRM Dashboard Visual Charts */}
        <div className="solap-cmp-two-col">
          <div className="solap-cmp-card">
            <div className="solap-cmp-card-head">
              <h3 className="solap-cmp-card-title">
                <Users size={17} />
                Distribusi Sumber Data Customer
              </h3>
            </div>
            {sourceChartData.length > 0 ? (
              <div style={{ width: "100%", height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={sourceChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2ecf5" />
                    <XAxis dataKey="sumber" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="total" fill="#0b5d94" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="solap-cmp-empty">
                BELUM ADA DATA — Tambah customer di bawah atau klik Sinkronkan Customer.
              </div>
            )}
          </div>

          <div className="solap-cmp-card">
            <div className="solap-cmp-card-head">
              <h3 className="solap-cmp-card-title">
                <FileBarChart size={17} />
                Pipeline Sales CRM (7 Tahap)
              </h3>
            </div>
            {pipelineChartData.some((p) => p.total > 0) ? (
              <div style={{ width: "100%", height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={pipelineChartData}>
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
                BELUM ADA DATA — Tambahkan lead di tab Leads Pipeline.
              </div>
            )}
          </div>
        </div>

        <div className="solap-cmp-tabs">
          <button
            type="button"
            className={`solap-cmp-tab ${crmTab === "customers" ? "solap-cmp-tab-active" : ""}`}
            onClick={() => setCrmTab("customers")}
          >
            Sumber Data Customer ({customersList.length})
          </button>
          <button
            type="button"
            className={`solap-cmp-tab ${crmTab === "leads" ? "solap-cmp-tab-active" : ""}`}
            onClick={() => setCrmTab("leads")}
          >
            Leads Pipeline ({db.leads.length})
          </button>
          <button
            type="button"
            className={`solap-cmp-tab ${crmTab === "quotations" ? "solap-cmp-tab-active" : ""}`}
            onClick={() => setCrmTab("quotations")}
          >
            Quotations ({db.quotations.length})
          </button>
          <button
            type="button"
            className={`solap-cmp-tab ${crmTab === "orders" ? "solap-cmp-tab-active" : ""}`}
            onClick={() => setCrmTab("orders")}
          >
            Confirmed Orders ({db.orders.length})
          </button>
        </div>

        {crmTab === "customers" ? (
          <div className="solap-cmp-card">
            <div className="solap-cmp-card-head">
              <h3 className="solap-cmp-card-title">
                <Users size={17} />
                {editingCustomerId
                  ? `Edit Data Customer (${editingCustomerId})`
                  : "Input Sumber Data Customer Lengkap"}
              </h3>
              {editingCustomerId ? (
                <button type="button" className="solap-cmp-btn" onClick={resetCustForm}>
                  Batal Edit
                </button>
              ) : null}
            </div>

            <form
              className="solap-cmp-form-grid"
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  const payload = {
                    ...custForm,
                    name: custForm.nama,
                    phone: custForm.hp,
                    address: custForm.alamat,
                    tujuan: custForm.kota,
                  };
                  if (editingCustomerId) {
                    await updateCompanyRecord("customers", editingCustomerId, payload);
                    resetCustForm();
                    const fresh = await fetchCompanyState();
                    await pushCloudSnapshot(fresh.db);
                    return `Data customer ${editingCustomerId} berhasil diperbarui.`;
                  }
                  const res = await createCompanyRecord("customers", payload);
                  resetCustForm();
                  const fresh = await fetchCompanyState();
                  await pushCloudSnapshot(fresh.db);
                  return `Customer ${res.record.id} berhasil disimpan ke Sumber Data CRM.`;
                });
              }}
            >
              <div className="solap-cmp-field">
                <label>Nama Customer / PIC *</label>
                <input
                  className="solap-cmp-input"
                  required
                  value={custForm.nama}
                  onChange={(e) => setCustForm({ ...custForm, nama: e.target.value })}
                  placeholder="Contoh: Bpk. Ahmad / Ibu Sari"
                />
              </div>
              <div className="solap-cmp-field">
                <label>Nama Perusahaan / Usaha</label>
                <input
                  className="solap-cmp-input"
                  value={custForm.perusahaan}
                  onChange={(e) => setCustForm({ ...custForm, perusahaan: e.target.value })}
                  placeholder="Contoh: PT Maju Jaya Logistik"
                />
              </div>
              <div className="solap-cmp-field">
                <label>No. HP / WhatsApp *</label>
                <input
                  className="solap-cmp-input"
                  required
                  value={custForm.hp}
                  onChange={(e) => setCustForm({ ...custForm, hp: e.target.value })}
                  placeholder="0812xxxxxxxx"
                />
              </div>
              <div className="solap-cmp-field">
                <label>Email</label>
                <input
                  type="email"
                  className="solap-cmp-input"
                  value={custForm.email}
                  onChange={(e) => setCustForm({ ...custForm, email: e.target.value })}
                  placeholder="email@perusahaan.com"
                />
              </div>
              <div className="solap-cmp-field">
                <label>Kota / Daerah Tujuan</label>
                <input
                  className="solap-cmp-input"
                  value={custForm.kota}
                  onChange={(e) => setCustForm({ ...custForm, kota: e.target.value })}
                  placeholder="Jakarta, Surabaya, Medan..."
                />
              </div>
              <div className="solap-cmp-field">
                <label>Alamat Lengkap</label>
                <input
                  className="solap-cmp-input"
                  value={custForm.alamat}
                  onChange={(e) => setCustForm({ ...custForm, alamat: e.target.value })}
                  placeholder="Jl. Raya Industri No. 12..."
                />
              </div>
              <div className="solap-cmp-field">
                <label>Segmen Customer</label>
                <select
                  className="solap-cmp-select"
                  value={custForm.segmen}
                  onChange={(e) => setCustForm({ ...custForm, segmen: e.target.value })}
                >
                  <option value="Reguler LTL">Reguler LTL</option>
                  <option value="Korporat / FTL">Korporat / FTL</option>
                  <option value="Korporat / B2B">Korporat / B2B</option>
                  <option value="UMKM / Umum">UMKM / Umum</option>
                  <option value="E-Commerce">E-Commerce</option>
                  <option value="VIP Partner">VIP Partner</option>
                </select>
              </div>
              <div className="solap-cmp-field">
                <label>Sumber Data</label>
                <select
                  className="solap-cmp-select"
                  value={custForm.sumber}
                  onChange={(e) => setCustForm({ ...custForm, sumber: e.target.value })}
                >
                  <option value="Input Manual CRM">Input Manual CRM</option>
                  <option value="Booking Website">Booking Website</option>
                  <option value="Invoice Cargo">Invoice Cargo</option>
                  <option value="Admin Cargo">Admin Cargo</option>
                  <option value="Sales CRM Lead">Sales CRM Lead</option>
                  <option value="WhatsApp / Direct">WhatsApp / Direct</option>
                  <option value="Referral Partner">Referral Partner</option>
                  <option value="Google / Ads">Google / Ads</option>
                </select>
              </div>
              <div className="solap-cmp-field">
                <label>Nama PIC / Kontak Bagian</label>
                <input
                  className="solap-cmp-input"
                  value={custForm.pic}
                  onChange={(e) => setCustForm({ ...custForm, pic: e.target.value })}
                  placeholder="Purchasing / Logistik"
                />
              </div>
              <div className="solap-cmp-field">
                <label>NPWP</label>
                <input
                  className="solap-cmp-input"
                  value={custForm.npwp}
                  onChange={(e) => setCustForm({ ...custForm, npwp: e.target.value })}
                  placeholder="Opsional"
                />
              </div>
              <div className="solap-cmp-field">
                <label>Status Relasi</label>
                <select
                  className="solap-cmp-select"
                  value={custForm.status}
                  onChange={(e) =>
                    setCustForm({
                      ...custForm,
                      status: e.target.value as "active" | "prospek" | "vip" | "inactive",
                    })
                  }
                >
                  <option value="active">ACTIVE</option>
                  <option value="prospek">PROSPEK</option>
                  <option value="vip">VIP</option>
                  <option value="inactive">INACTIVE</option>
                </select>
              </div>
              <div className="solap-cmp-field">
                <label>Catatan Kebutuhan / Rute</label>
                <input
                  className="solap-cmp-input"
                  value={custForm.catatan}
                  onChange={(e) => setCustForm({ ...custForm, catatan: e.target.value })}
                  placeholder="Rute rutin, termin, preferensi armada..."
                />
              </div>
              <div className="solap-cmp-field" style={{ justifyContent: "flex-end" }}>
                <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                  <Plus size={15} />
                  {editingCustomerId ? "Simpan Perubahan Customer" : "Tambah ke Sumber Customer"}
                </button>
              </div>
            </form>

            {/* Filter Bar */}
            <div className="solap-crm-filter-bar">
              <div style={{ position: "relative", flex: "1 1 240px" }}>
                <Search
                  size={14}
                  style={{ position: "absolute", left: 10, top: 11, color: "#64748b" }}
                />
                <input
                  className="solap-cmp-input"
                  style={{ paddingLeft: 30, width: "100%" }}
                  value={custSearch}
                  onChange={(e) => setCustSearch(e.target.value)}
                  placeholder="Cari nama, perusahaan, No. HP, email, kota..."
                />
              </div>
              <select
                className="solap-cmp-select"
                value={custFilterSumber}
                onChange={(e) => setCustFilterSumber(e.target.value)}
              >
                <option value="ALL">Semua Sumber ({customersList.length})</option>
                {customerSources.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>
              <select
                className="solap-cmp-select"
                value={custFilterSegmen}
                onChange={(e) => setCustFilterSegmen(e.target.value)}
              >
                <option value="ALL">Semua Segmen</option>
                {customerSegments.map((seg) => (
                  <option key={seg} value={seg}>
                    {seg}
                  </option>
                ))}
              </select>
              <select
                className="solap-cmp-select"
                value={custFilterStatus}
                onChange={(e) => setCustFilterStatus(e.target.value)}
              >
                <option value="ALL">Semua Status</option>
                <option value="active">ACTIVE</option>
                <option value="prospek">PROSPEK</option>
                <option value="vip">VIP</option>
                <option value="inactive">INACTIVE</option>
              </select>
              {(custSearch ||
                custFilterSumber !== "ALL" ||
                custFilterSegmen !== "ALL" ||
                custFilterStatus !== "ALL") ? (
                <button
                  type="button"
                  className="solap-cmp-btn"
                  onClick={() => {
                    setCustSearch("");
                    setCustFilterSumber("ALL");
                    setCustFilterSegmen("ALL");
                    setCustFilterStatus("ALL");
                  }}
                >
                  Reset Filter
                </button>
              ) : null}
            </div>

            {filteredCustomers.length === 0 ? (
              <div className="solap-cmp-empty">
                {customersList.length === 0
                  ? "BELUM ADA DATA Customer di CRM. Tambahkan customer lewat form di atas atau klik Sinkronkan Customer."
                  : "Tidak ada data customer yang cocok dengan filter pencarian."}
              </div>
            ) : (
              <div className="solap-cmp-table-wrap">
                <table className="solap-cmp-table">
                  <thead>
                    <tr>
                      <th>Nama &amp; Perusahaan</th>
                      <th>Kontak (HP &amp; Email)</th>
                      <th>Kota &amp; Alamat</th>
                      <th>Sumber &amp; Segmen</th>
                      <th>Order &amp; Revenue</th>
                      <th>Status</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCustomers.map((c) => {
                      const orderCnt = Number(c.totalOrders ?? c.orderCount ?? 0);
                      const revVal = Number(c.totalRevenue ?? c.totalSpend ?? 0);
                      return (
                        <tr key={c.id}>
                          <td>
                            <strong>{c.nama || c.name || "-"}</strong>
                            <div style={{ fontSize: 11, color: "#526a82" }}>
                              {c.perusahaan || "-"} &bull; {c.id}
                            </div>
                            {c.autoSyncedFrom ? (
                              <div style={{ fontSize: 10.5, color: "#0b5d94" }}>
                                Auto-sync: {c.autoSyncedFrom}
                              </div>
                            ) : null}
                          </td>
                          <td>
                            <div>{c.hp || c.phone || "-"}</div>
                            <div style={{ fontSize: 11, color: "#526a82" }}>
                              {c.email || "-"} {c.pic ? `• PIC: ${c.pic}` : ""}
                            </div>
                          </td>
                          <td>
                            <strong>{c.kota || c.tujuan || "-"}</strong>
                            <div style={{ fontSize: 11, color: "#526a82" }}>
                              {c.alamat || c.address || "-"}
                            </div>
                          </td>
                          <td>
                            <div>{c.sumber || "Input Manual CRM"}</div>
                            <div style={{ fontSize: 11, color: "#526a82" }}>{c.segmen || "Umum"}</div>
                          </td>
                          <td>
                            <div>{orderCnt} order</div>
                            <div style={{ fontSize: 11, fontWeight: 700, color: "#0d8a45" }}>
                              {revVal > 0 ? fmtIdr(revVal) : "Rp 0"}
                            </div>
                          </td>
                          <td>
                            <span
                              className={`solap-cmp-status ${
                                c.status === "inactive"
                                  ? "solap-cmp-status-empty"
                                  : "solap-cmp-status-ok"
                              }`}
                            >
                              {String(c.status || "active").toUpperCase()}
                            </span>
                          </td>
                          <td style={{ display: "flex", gap: 6 }}>
                            <button
                              type="button"
                              className="solap-cmp-btn"
                              onClick={() => {
                                setEditingCustomerId(c.id);
                                setCustForm({
                                  nama: c.nama || c.name || "",
                                  perusahaan: c.perusahaan || "",
                                  hp: c.hp || c.phone || "",
                                  email: c.email || "",
                                  kota: c.kota || c.tujuan || "",
                                  alamat: c.alamat || c.address || "",
                                  segmen: c.segmen || "Reguler LTL",
                                  sumber: c.sumber || "Input Manual CRM",
                                  pic: c.pic || "",
                                  npwp: c.npwp || "",
                                  status: (c.status as any) || "active",
                                  catatan: c.catatan || "",
                                });
                              }}
                              title="Edit Customer"
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              className="solap-cmp-btn solap-cmp-btn-danger"
                              onClick={() =>
                                handleRequestDelete(
                                  "customers",
                                  c.id,
                                  c.nama || c.name || c.id
                                )
                              }
                              title="Ajukan Hapus via CEO Approval"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {crmTab === "leads" ? (
          <div className="solap-cmp-card">
            <form
              className="solap-cmp-form-grid"
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  await createCompanyRecord("leads", {
                    ...leadForm,
                    estimatedValue: Number(leadForm.estimatedValue) || 0,
                  });
                  setLeadForm({
                    customerName: "",
                    companyName: "",
                    contact: "",
                    serviceRequirement: "",
                    estimatedValue: "",
                    stage: "NEW LEAD",
                  });
                  return "Lead CRM baru berhasil ditambahkan.";
                });
              }}
            >
              <div className="solap-cmp-field">
                <label>Nama Pelanggan *</label>
                <input
                  className="solap-cmp-input"
                  required
                  value={leadForm.customerName}
                  onChange={(e) => setLeadForm({ ...leadForm, customerName: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Perusahaan</label>
                <input
                  className="solap-cmp-input"
                  value={leadForm.companyName}
                  onChange={(e) => setLeadForm({ ...leadForm, companyName: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>WhatsApp / Kontak *</label>
                <input
                  className="solap-cmp-input"
                  required
                  value={leadForm.contact}
                  onChange={(e) => setLeadForm({ ...leadForm, contact: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Kebutuhan Pengiriman Cargo *</label>
                <input
                  className="solap-cmp-input"
                  required
                  value={leadForm.serviceRequirement}
                  onChange={(e) => setLeadForm({ ...leadForm, serviceRequirement: e.target.value })}
                  placeholder="Contoh: FTL CDE Box Tangerang - Bandung"
                />
              </div>
              <div className="solap-cmp-field">
                <label>Estimasi Nilai (Rp)</label>
                <input
                  type="number"
                  className="solap-cmp-input"
                  value={leadForm.estimatedValue}
                  onChange={(e) => setLeadForm({ ...leadForm, estimatedValue: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field" style={{ justifyContent: "flex-end" }}>
                <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                  <Plus size={15} />
                  Simpan Lead
                </button>
              </div>
            </form>

            {db.leads.length === 0 ? (
              <div className="solap-cmp-empty">BELUM ADA DATA lead di CRM.</div>
            ) : (
              <div className="solap-cmp-table-wrap">
                <table className="solap-cmp-table">
                  <thead>
                    <tr>
                      <th>Pelanggan</th>
                      <th>Kebutuhan</th>
                      <th>Estimasi</th>
                      <th>Tahap Pipeline</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.leads.map((l) => (
                      <tr key={l.id}>
                        <td>
                          <strong>{l.customerName}</strong>
                          <div style={{ fontSize: 11, color: "#526a82" }}>
                            {l.companyName || "-"} &bull; {l.contact}
                          </div>
                        </td>
                        <td>{l.serviceRequirement}</td>
                        <td>{fmtIdr(l.estimatedValue)}</td>
                        <td>
                          <select
                            className="solap-cmp-select"
                            value={l.stage}
                            onChange={(e) =>
                              runAction(async () => {
                                await updateCompanyRecord("leads", l.id, { stage: e.target.value });
                                return `Tahap lead ${l.customerName} diperbarui ke ${e.target.value}.`;
                              })
                            }
                          >
                            {LEAD_STAGES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="solap-cmp-btn solap-cmp-btn-danger"
                            onClick={() => handleRequestDelete("leads", l.id, l.customerName)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {crmTab === "quotations" ? (
          <div className="solap-cmp-card">
            <form
              className="solap-cmp-form-grid"
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  await createCompanyRecord("quotations", {
                    ...quoForm,
                    vendorCost: Number(quoForm.vendorCost) || 0,
                    sellingPrice: Number(quoForm.sellingPrice) || 0,
                  });
                  setQuoForm({
                    customerName: "",
                    origin: "Tangerang Raya",
                    destination: "",
                    mode: "Cargo Darat / FTL",
                    weightOrFleet: "",
                    vendorCost: "",
                    sellingPrice: "",
                  });
                  return "Draft Quotation berhasil dibuat.";
                });
              }}
            >
              <div className="solap-cmp-field">
                <label>Pelanggan *</label>
                <input
                  className="solap-cmp-input"
                  required
                  value={quoForm.customerName}
                  onChange={(e) => setQuoForm({ ...quoForm, customerName: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Asal</label>
                <input
                  className="solap-cmp-input"
                  value={quoForm.origin}
                  onChange={(e) => setQuoForm({ ...quoForm, origin: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Tujuan *</label>
                <input
                  className="solap-cmp-input"
                  required
                  value={quoForm.destination}
                  onChange={(e) => setQuoForm({ ...quoForm, destination: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Armada / Berat</label>
                <input
                  className="solap-cmp-input"
                  value={quoForm.weightOrFleet}
                  onChange={(e) => setQuoForm({ ...quoForm, weightOrFleet: e.target.value })}
                  placeholder="Contoh: CDE Box / 850 kg"
                />
              </div>
              <div className="solap-cmp-field">
                <label>Biaya Vendor (Rp)</label>
                <input
                  type="number"
                  className="solap-cmp-input"
                  value={quoForm.vendorCost}
                  onChange={(e) => setQuoForm({ ...quoForm, vendorCost: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Harga Jual (Rp)</label>
                <input
                  type="number"
                  className="solap-cmp-input"
                  value={quoForm.sellingPrice}
                  onChange={(e) => setQuoForm({ ...quoForm, sellingPrice: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field" style={{ justifyContent: "flex-end" }}>
                <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                  <Plus size={15} />
                  Buat Quotation
                </button>
              </div>
            </form>

            {db.quotations.length === 0 ? (
              <div className="solap-cmp-empty">BELUM ADA DATA penawaran (quotation).</div>
            ) : (
              <div className="solap-cmp-table-wrap">
                <table className="solap-cmp-table">
                  <thead>
                    <tr>
                      <th>Pelanggan &amp; Rute</th>
                      <th>Biaya Vendor</th>
                      <th>Harga Jual</th>
                      <th>Estimasi Margin</th>
                      <th>Status</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.quotations.map((q) => (
                      <tr key={q.id}>
                        <td>
                          <strong>{q.customerName}</strong>
                          <div style={{ fontSize: 11, color: "#526a82" }}>
                            {q.origin} &rarr; {q.destination} ({q.weightOrFleet || q.mode})
                          </div>
                        </td>
                        <td>{fmtIdr(q.vendorCost)}</td>
                        <td>{fmtIdr(q.sellingPrice)}</td>
                        <td>
                          <strong style={{ color: q.estimatedMargin >= 0 ? "#0d8a45" : "#b91c1c" }}>
                            {fmtIdr(q.estimatedMargin)}
                          </strong>
                        </td>
                        <td>{q.status.toUpperCase()}</td>
                        <td style={{ display: "flex", gap: 6 }}>
                          {q.status !== "accepted" ? (
                            <button
                              type="button"
                              className="solap-cmp-btn solap-cmp-btn-green"
                              onClick={() =>
                                runAction(async () => {
                                  const res = await convertQuotationToOrder(q.id);
                                  return `Quotation ${q.id} berhasil dikonversi menjadi Order ${res.order.id} + Piutang otomatis.`;
                                })
                              }
                            >
                              <ArrowRightLeft size={13} />
                              Konversi Order
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="solap-cmp-btn solap-cmp-btn-danger"
                            onClick={() => handleRequestDelete("quotations", q.id, q.customerName)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {crmTab === "orders" ? (
          <div className="solap-cmp-card">
            {db.orders.length === 0 ? (
              <div className="solap-cmp-empty">BELUM ADA DATA Confirmed Order.</div>
            ) : (
              <div className="solap-cmp-table-wrap">
                <table className="solap-cmp-table">
                  <thead>
                    <tr>
                      <th>ID / Tanggal</th>
                      <th>Pelanggan &amp; Deskripsi</th>
                      <th>Nilai Order</th>
                      <th>Biaya Vendor</th>
                      <th>Gross Margin</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.orders.map((o) => (
                      <tr key={o.id}>
                        <td>
                          <strong>{o.id}</strong>
                          <div style={{ fontSize: 11, color: "#526a82" }}>{o.orderDate}</div>
                        </td>
                        <td>
                          <strong>{o.customerName}</strong>
                          <div style={{ fontSize: 11, color: "#526a82" }}>{o.description}</div>
                        </td>
                        <td>{fmtIdr(o.amount)}</td>
                        <td>{fmtIdr(o.vendorCost)}</td>
                        <td>{fmtIdr(o.grossMargin)}</td>
                        <td>
                          <select
                            className="solap-cmp-select"
                            value={o.status}
                            onChange={(e) =>
                              runAction(async () => {
                                await updateCompanyRecord("orders", o.id, { status: e.target.value });
                                return `Status order ${o.id} diperbarui.`;
                              })
                            }
                          >
                            <option value="confirmed">CONFIRMED</option>
                            <option value="in_progress">IN PROGRESS</option>
                            <option value="completed">COMPLETED</option>
                            <option value="cancelled">CANCELLED</option>
                          </select>
                          <button
                            type="button"
                            className="solap-cmp-btn"
                            style={{ marginTop: 6, width: "100%", justifyContent: "center" }}
                            onClick={() => openPrintCenter(fromOrder(o, db.company), "DO", "A4")}
                          >
                            <Printer size={13} />
                            Cetak DO / Termal
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </div>
    );
  }

  /* ==================== MARKETING MANAGEMENT ==================== */
  if (section === "marketing") {
    return (
      <div className="solap-cmp-wrap">
        <div className="solap-cmp-hero">
          <div>
            <div className="solap-cmp-hero-eyebrow">PERTUMBUHAN &amp; ATRIBUSI TERUKUR</div>
            <h2 className="solap-cmp-hero-title">Marketing Management (AI CMO)</h2>
            <p className="solap-cmp-hero-sub">
              Iklan berbayar wajib melalui CEO Approval Center sebelum aktif. Pantau Leads &amp; Revenue terukur.
            </p>
          </div>
        </div>
        {error ? <div className="solap-cmp-alert solap-cmp-alert-crit">{error}</div> : null}
        {notice ? <div className="solap-cmp-alert solap-cmp-alert-ok">{notice}</div> : null}

        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              <Megaphone size={17} />
              Daftar Kampanye Marketing ({db.campaigns.length})
            </h3>
          </div>
          <form
            className="solap-cmp-form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                const res = await createCompanyRecord("campaigns", {
                  ...cmpForm,
                  budget: Number(cmpForm.budget) || 0,
                  status: cmpForm.isPaidAd ? "pending_approval" : "active",
                });
                setCmpForm({ name: "", channel: "Organik / WhatsApp", budget: "", isPaidAd: false, notes: "" });
                return res.approvalCreated
                  ? `Kampanye iklan berbayar dibuat & menunggu CEO Approval (${res.approvalCreated.id}).`
                  : `Kampanye ${res.record.id} berhasil disimpan.`;
              });
            }}
          >
            <div className="solap-cmp-field">
              <label>Nama Kampanye *</label>
              <input
                className="solap-cmp-input"
                required
                value={cmpForm.name}
                onChange={(e) => setCmpForm({ ...cmpForm, name: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Kanal</label>
              <input
                className="solap-cmp-input"
                value={cmpForm.channel}
                onChange={(e) => setCmpForm({ ...cmpForm, channel: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Anggaran (Rp)</label>
              <input
                type="number"
                className="solap-cmp-input"
                value={cmpForm.budget}
                onChange={(e) => setCmpForm({ ...cmpForm, budget: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Tipe Berbayar?</label>
              <select
                className="solap-cmp-select"
                value={cmpForm.isPaidAd ? "yes" : "no"}
                onChange={(e) => setCmpForm({ ...cmpForm, isPaidAd: e.target.value === "yes" })}
              >
                <option value="no">Organik / Non-Berbayar</option>
                <option value="yes">Iklan Berbayar (Wajib CEO Approval)</option>
              </select>
            </div>
            <div className="solap-cmp-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                <Plus size={15} />
                Simpan Kampanye
              </button>
            </div>
          </form>

          {db.campaigns.length === 0 ? (
            <div className="solap-cmp-empty">BELUM ADA DATA kampanye marketing.</div>
          ) : (
            <div className="solap-cmp-table-wrap">
              <table className="solap-cmp-table">
                <thead>
                  <tr>
                    <th>Kampanye &amp; Kanal</th>
                    <th>Anggaran / Terpakai</th>
                    <th>Leads / Order</th>
                    <th>Revenue Atribusi</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {db.campaigns.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.name}</strong>
                        <div style={{ fontSize: 11, color: "#526a82" }}>{c.channel}</div>
                      </td>
                      <td>
                        {fmtIdr(c.budget)} / {fmtIdr(c.spent)}
                      </td>
                      <td>
                        {c.leadsCount} leads / {c.ordersCount} order
                      </td>
                      <td>{fmtIdr(c.attributedRevenue)}</td>
                      <td>
                        <span
                          className={`solap-cmp-status ${
                            c.status === "active" ? "solap-cmp-status-ok" : "solap-cmp-status-empty"
                          }`}
                        >
                          {c.status.toUpperCase()}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ==================== OPERATIONS MANAGEMENT ==================== */
  if (section === "operations") {
    return (
      <div className="solap-cmp-wrap">
        <div className="solap-cmp-hero">
          <div>
            <div className="solap-cmp-hero-eyebrow">EKSEKUSI &amp; KEPATUHAN SOP</div>
            <h2 className="solap-cmp-hero-title">Operations Management (AI COO)</h2>
            <p className="solap-cmp-hero-sub">
              Pantau tugas operasional, standar SOP, serta eskalasi tugas yang terhambat (blocked).
            </p>
          </div>
        </div>
        {error ? <div className="solap-cmp-alert solap-cmp-alert-crit">{error}</div> : null}
        {notice ? <div className="solap-cmp-alert solap-cmp-alert-ok">{notice}</div> : null}

        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              <ClipboardCheck size={17} />
              Daftar Tugas &amp; SOP Operasional ({db.operationsTasks.length})
            </h3>
          </div>
          <form
            className="solap-cmp-form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await createCompanyRecord("operationsTasks", opsForm);
                setOpsForm({
                  title: "",
                  sopRef: "",
                  assignee: "Tim Operasional",
                  priority: "medium",
                  dueDate: "",
                  notes: "",
                });
                return "Tugas operasional baru berhasil ditambahkan.";
              });
            }}
          >
            <div className="solap-cmp-field">
              <label>Judul Tugas *</label>
              <input
                className="solap-cmp-input"
                required
                value={opsForm.title}
                onChange={(e) => setOpsForm({ ...opsForm, title: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Referensi SOP</label>
              <input
                className="solap-cmp-input"
                value={opsForm.sopRef}
                onChange={(e) => setOpsForm({ ...opsForm, sopRef: e.target.value })}
                placeholder="SOP-OPS-01"
              />
            </div>
            <div className="solap-cmp-field">
              <label>Penanggung Jawab</label>
              <input
                className="solap-cmp-input"
                value={opsForm.assignee}
                onChange={(e) => setOpsForm({ ...opsForm, assignee: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Prioritas</label>
              <select
                className="solap-cmp-select"
                value={opsForm.priority}
                onChange={(e) => setOpsForm({ ...opsForm, priority: e.target.value })}
              >
                <option value="low">LOW</option>
                <option value="medium">MEDIUM</option>
                <option value="high">HIGH</option>
                <option value="critical">CRITICAL</option>
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Batas Waktu</label>
              <input
                type="date"
                className="solap-cmp-input"
                value={opsForm.dueDate}
                onChange={(e) => setOpsForm({ ...opsForm, dueDate: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                <Plus size={15} />
                Tambah Tugas Ops
              </button>
            </div>
          </form>

          {db.operationsTasks.length === 0 ? (
            <div className="solap-cmp-empty">BELUM ADA DATA tugas operasional.</div>
          ) : (
            <div className="solap-cmp-table-wrap">
              <table className="solap-cmp-table">
                <thead>
                  <tr>
                    <th>Tugas &amp; SOP</th>
                    <th>PIC</th>
                    <th>Prioritas</th>
                    <th>Status</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {db.operationsTasks.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <strong>{t.title}</strong>
                        <div style={{ fontSize: 11, color: "#526a82" }}>
                          {t.sopRef || "-"} &bull; Target: {t.dueDate}
                        </div>
                      </td>
                      <td>{t.assignee}</td>
                      <td>{t.priority.toUpperCase()}</td>
                      <td>
                        <select
                          className="solap-cmp-select"
                          value={t.status}
                          onChange={(e) =>
                            runAction(async () => {
                              await updateCompanyRecord("operationsTasks", t.id, {
                                status: e.target.value,
                              });
                              return `Status tugas ${t.title} diubah ke ${e.target.value}.`;
                            })
                          }
                        >
                          <option value="todo">TODO</option>
                          <option value="in_progress">IN PROGRESS</option>
                          <option value="blocked">BLOCKED</option>
                          <option value="done">DONE</option>
                        </select>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="solap-cmp-btn solap-cmp-btn-danger"
                          onClick={() => handleRequestDelete("operationsTasks", t.id, t.title)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ==================== LOGISTICS MANAGEMENT ==================== */
  if (section === "logistics-ops") {
    return (
      <div className="solap-cmp-wrap">
        <div className="solap-cmp-hero">
          <div>
            <div className="solap-cmp-hero-eyebrow">ARMADA, TRANSPORTER &amp; PENGIRIMAN CARGO</div>
            <h2 className="solap-cmp-hero-title">Logistics Management (AI LOGISTICS)</h2>
            <p className="solap-cmp-hero-sub">
              Terhubung penuh ke Booking Cargo ({db.bookings.length}), Resi/Pengiriman ({db.shipments.length}),
              dan Direktori Vendor ({db.vendors.length}).
            </p>
          </div>
          <div className="solap-cmp-actions">
            <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("booking")}>
              Kelola Booking Cargo
            </button>
            <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("pengiriman")}>
              Resi, DO &amp; Surat Jalan
            </button>
            <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("ftl")}>
              Tarif &amp; Excel FTL
            </button>
          </div>
        </div>
        {error ? <div className="solap-cmp-alert solap-cmp-alert-crit">{error}</div> : null}
        {notice ? <div className="solap-cmp-alert solap-cmp-alert-ok">{notice}</div> : null}

        <div className="solap-cmp-tabs">
          <button
            type="button"
            className={`solap-cmp-tab ${logisticsTab === "packing" ? "solap-cmp-tab-active" : ""}`}
            onClick={() => setLogisticsTab("packing")}
          >
            Otomatisasi Packing ({packingSummary?.totalRecords || 0})
          </button>
          <button
            type="button"
            className={`solap-cmp-tab ${logisticsTab === "moving" ? "solap-cmp-tab-active" : ""}`}
            onClick={() => setLogisticsTab("moving")}
          >
            Pindahan / Moving ({movingSummary?.totalRequests || 0})
          </button>
          <button
            type="button"
            className={`solap-cmp-tab ${logisticsTab === "vendors" ? "solap-cmp-tab-active" : ""}`}
            onClick={() => setLogisticsTab("vendors")}
          >
            Vendor &amp; Transporter ({db.vendors.length})
          </button>
        </div>

        {logisticsTab === "packing" ? (
          <PackingAutomationPanel
            packingSummary={packingSummary}
            onStateChanged={onStateChanged}
            onNotify={(msg) => {
              setError(null);
              setNotice(msg);
            }}
            onError={(msg) => {
              setNotice(null);
              setError(msg);
            }}
          />
        ) : null}

        {logisticsTab === "moving" ? (
          <MovingManagementPanel
            movingSummary={movingSummary}
            onStateChanged={onStateChanged}
            onNotify={(msg) => {
              setError(null);
              setNotice(msg);
            }}
            onError={(msg) => {
              setNotice(null);
              setError(msg);
            }}
          />
        ) : null}

        {logisticsTab === "vendors" ? (
          <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              <Truck size={17} />
              Direktori Vendor &amp; Transporter Cargo
            </h3>
          </div>
          <form
            className="solap-cmp-form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await createCompanyRecord("vendors", vndForm);
                setVndForm({
                  name: "",
                  serviceType: "Cargo Darat / FTL",
                  routes: "",
                  contact: "",
                  pic: "",
                  paymentTerms: "COD / Tempo",
                });
                return "Vendor transporter baru berhasil didaftarkan.";
              });
            }}
          >
            <div className="solap-cmp-field">
              <label>Nama Vendor / Transporter *</label>
              <input
                className="solap-cmp-input"
                required
                value={vndForm.name}
                onChange={(e) => setVndForm({ ...vndForm, name: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Layanan Utama</label>
              <input
                className="solap-cmp-input"
                value={vndForm.serviceType}
                onChange={(e) => setVndForm({ ...vndForm, serviceType: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Rute Layanan</label>
              <input
                className="solap-cmp-input"
                value={vndForm.routes}
                onChange={(e) => setVndForm({ ...vndForm, routes: e.target.value })}
                placeholder="Jawa, Sumatera, Kalimantan"
              />
            </div>
            <div className="solap-cmp-field">
              <label>PIC / Kontak</label>
              <input
                className="solap-cmp-input"
                value={vndForm.contact}
                onChange={(e) => setVndForm({ ...vndForm, contact: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Termin Pembayaran</label>
              <input
                className="solap-cmp-input"
                value={vndForm.paymentTerms}
                onChange={(e) => setVndForm({ ...vndForm, paymentTerms: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                <Plus size={15} />
                Tambah Vendor
              </button>
            </div>
          </form>

          {db.vendors.length === 0 ? (
            <div className="solap-cmp-empty">BELUM ADA DATA vendor di direktori logistik.</div>
          ) : (
            <div className="solap-cmp-table-wrap">
              <table className="solap-cmp-table">
                <thead>
                  <tr>
                    <th>Nama Vendor</th>
                    <th>Layanan &amp; Rute</th>
                    <th>Kontak / PIC</th>
                    <th>Termin</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {db.vendors.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <strong>{v.name}</strong>
                        <div style={{ fontSize: 11, color: "#526a82" }}>{v.id}</div>
                      </td>
                      <td>
                        {v.serviceType}
                        <div style={{ fontSize: 11, color: "#526a82" }}>{v.routes || "-"}</div>
                      </td>
                      <td>
                        {v.contact || "-"} {v.pic ? `(${v.pic})` : ""}
                      </td>
                      <td>{v.paymentTerms}</td>
                      <td>
                        <button
                          type="button"
                          className="solap-cmp-btn solap-cmp-btn-danger"
                          onClick={() => handleRequestDelete("vendors", v.id, v.name)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        ) : null}
      </div>
    );
  }

  /* ==================== AUDIT MANAGEMENT ==================== */
  if (section === "audit-trail") {
    return (
      <div className="solap-cmp-wrap">
        <div className="solap-cmp-hero">
          <div>
            <div className="solap-cmp-hero-eyebrow">INTEGRITAS DATA &amp; JEJAK KONTROL INTERNAL</div>
            <h2 className="solap-cmp-hero-title">Audit Management (AI AUDITOR)</h2>
            <p className="solap-cmp-hero-sub">
              Jejak audit permanen setiap aksi sensitif serta pemindaian anomali transaksi &amp; persetujuan CEO.
            </p>
          </div>
          <div className="solap-cmp-actions">
            <button
              type="button"
              className="solap-cmp-btn solap-cmp-btn-gold"
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  const res = await runAiAuditScan();
                  return `AI Auditor Scan selesai (${res.model}): ${res.findings.length} temuan dan laporan ${res.report.id} tersimpan.`;
                })
              }
            >
              <ShieldAlert size={15} />
              {busy ? "Memindai..." : "Jalankan AI Auditor Scan"}
            </button>
          </div>
        </div>
        {error ? <div className="solap-cmp-alert solap-cmp-alert-crit">{error}</div> : null}
        {notice ? <div className="solap-cmp-alert solap-cmp-alert-ok">{notice}</div> : null}

        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">Temuan Audit Terdeteksi ({metrics.auditFindings.length})</h3>
          </div>
          {metrics.auditFindings.length === 0 ? (
            <div className="solap-cmp-empty">Tidak ada anomali atau pelanggaran integritas data.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {metrics.auditFindings.map((f) => (
                <div
                  key={f.id}
                  className={`solap-cmp-alert ${
                    f.severity === "high" || f.severity === "critical"
                      ? "solap-cmp-alert-crit"
                      : "solap-cmp-alert-warn"
                  }`}
                >
                  <div>
                    <strong>
                      [{f.severity.toUpperCase()}] {f.module} ({f.entityId}) — {f.title}
                    </strong>
                    <div style={{ marginTop: 2 }}>{f.description}</div>
                    <div style={{ marginTop: 2, fontSize: 12 }}>Rekomendasi: {f.recommendation}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">Audit Trail Permanen ({db.auditLogs.length})</h3>
          </div>
          {db.auditLogs.length === 0 ? (
            <div className="solap-cmp-empty">BELUM ADA DATA jejak audit.</div>
          ) : (
            <div className="solap-cmp-table-wrap">
              <table className="solap-cmp-table">
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Aktor &amp; Aksi</th>
                    <th>Modul / Entitas</th>
                    <th>Ringkasan</th>
                  </tr>
                </thead>
                <tbody>
                  {db.auditLogs.slice(0, 80).map((log) => (
                    <tr key={log.id}>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {new Date(log.timestamp).toLocaleString("id-ID")}
                      </td>
                      <td>
                        <strong>{log.actor}</strong>
                        <div style={{ fontSize: 11, color: "#526a82" }}>{log.action}</div>
                      </td>
                      <td>
                        {log.module} / {log.entityId}
                      </td>
                      <td>{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ==================== REPORTS, ANALYTICS & BACKUP ==================== */
  return (
    <div className="solap-cmp-wrap">
      <div className="solap-cmp-hero">
        <div>
          <div className="solap-cmp-hero-eyebrow">LAPORAN MANAJEMEN &amp; BACKUP KEAMANAN</div>
          <h2 className="solap-cmp-hero-title">Reports, Analytics &amp; Database Backup</h2>
          <p className="solap-cmp-hero-sub">
            Susun laporan koordinasi harian/mingguan oleh AI CEO Orchestrator serta ekspor/pulihkan backup JSON.
          </p>
        </div>
        <div className="solap-cmp-actions">
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-gold"
            disabled={busy}
            onClick={() =>
              runAction(async () => {
                const res = await generateCeoReport("daily");
                return `Laporan Harian ${res.report.id} selesai dibuat (${res.model}).`;
              })
            }
          >
            <RefreshCw size={14} />
            Laporan Harian AI CEO
          </button>
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-primary"
            disabled={busy}
            onClick={() =>
              runAction(async () => {
                const res = await generateCeoReport("weekly");
                return `Laporan Mingguan ${res.report.id} selesai dibuat (${res.model}).`;
              })
            }
          >
            <FileBarChart size={14} />
            Laporan Mingguan AI CEO
          </button>
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-green"
            onClick={() => openCompanyProfileModal(db.company)}
          >
            <Building2 size={14} />
            Company Profile (PDF)
          </button>
        </div>
      </div>

      {error ? <div className="solap-cmp-alert solap-cmp-alert-crit">{error}</div> : null}
      {notice ? <div className="solap-cmp-alert solap-cmp-alert-ok">{notice}</div> : null}

      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <h3 className="solap-cmp-card-title">Backup &amp; Pemulihan Database SOLAP</h3>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-primary"
            onClick={() =>
              runAction(async () => {
                await downloadCompanyBackup();
                return "Backup database JSON berhasil diunduh.";
              })
            }
          >
            <Download size={15} />
            Unduh Backup JSON Penuh
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = () => {
                runAction(async () => {
                  const parsed = JSON.parse(String(reader.result || "{}"));
                  await restoreCompanyBackup(parsed);
                  return "Snapshot backup berhasil dipulihkan ke database.";
                });
              };
              reader.readAsText(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="solap-cmp-btn"
            onClick={() => restoreInputRef.current?.click()}
          >
            <Upload size={15} />
            Pulihkan dari File Backup JSON
          </button>
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-green"
            onClick={() => openCompanyProfileModal(db.company)}
          >
            <Building2 size={15} />
            Buka &amp; Download Company Profile (PDF)
          </button>
        </div>
      </div>

      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <h3 className="solap-cmp-card-title">Arsip Laporan AI Executives ({db.aiReports.length})</h3>
        </div>
        {db.aiReports.length === 0 ? (
          <div className="solap-cmp-empty">
            BELUM ADA DATA laporan tersimpan. Klik tombol Laporan Harian/Mingguan di atas untuk membuat laporan
            resmi dari data aktual.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {db.aiReports.map((r) => (
              <div key={r.id} className="solap-cmp-card" style={{ background: "#f8fbfe" }}>
                <div className="solap-cmp-card-head">
                  <div>
                    <strong>
                      {r.id} &bull; {r.reportType.toUpperCase()} ({r.period})
                    </strong>
                    <div style={{ fontSize: 11.5, color: "#526a82" }}>
                      Disusun oleh AI {r.generatedBy} pada {new Date(r.createdAt).toLocaleString("id-ID")}
                    </div>
                  </div>
                  <CheckCircle2 size={16} color="#0d8a45" />
                </div>
                <div style={{ fontSize: 13, lineHeight: 1.55, whiteSpace: "pre-wrap" }}>{r.summary}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
