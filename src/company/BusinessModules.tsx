import React, { useRef, useState } from "react";
import {
  ArrowRightLeft,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileBarChart,
  Megaphone,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Truck,
  Upload,
  Wallet,
} from "lucide-react";
import type { CompanySnapshotMetrics, LeadStage } from "../../server/types";
import {
  convertQuotationToOrder,
  createCompanyRecord,
  downloadCompanyBackup,
  fmtIdr,
  generateCeoReport,
  requestDeleteCompanyRecord,
  restoreCompanyBackup,
  runAiAuditScan,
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

export function BusinessModules({ section, db, metrics, onStateChanged, onNavigate }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [financeTab, setFinanceTab] = useState<
    "transactions" | "expenses" | "receivables" | "liabilities"
  >("transactions");
  const [crmTab, setCrmTab] = useState<"leads" | "quotations" | "orders">("leads");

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
  if (section === "sales-crm") {
    return (
      <div className="solap-cmp-wrap">
        <div className="solap-cmp-hero">
          <div>
            <div className="solap-cmp-hero-eyebrow">PIPELINE &amp; KONVERSI ORDER CARGO</div>
            <h2 className="solap-cmp-hero-title">Sales CRM (AI SALES Orchestrated)</h2>
            <p className="solap-cmp-hero-sub">
              Kelola Lead 7 tahap, Quotation berbasis margin aktual, hingga konversi ke Confirmed Order.
            </p>
          </div>
        </div>

        {error ? <div className="solap-cmp-alert solap-cmp-alert-crit">{error}</div> : null}
        {notice ? <div className="solap-cmp-alert solap-cmp-alert-ok">{notice}</div> : null}

        <div className="solap-cmp-tabs">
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
