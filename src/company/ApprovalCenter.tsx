import React, { useState } from "react";
import { CheckCircle2, Plus, ShieldCheck, XCircle } from "lucide-react";
import type { ApprovalCategory } from "../../server/types";
import {
  createCeoApprovalRequest,
  decideCeoApproval,
  fmtIdr,
  type CompanyDbSlice,
} from "./api";

interface Props {
  db: CompanyDbSlice;
  onStateChanged: () => void;
}

const CATEGORY_LABELS: Record<ApprovalCategory, string> = {
  transfer_payment: "Transfer & Pembayaran",
  financial_commitment: "Komitmen Keuangan",
  contract: "Kontrak / Kerjasama",
  paid_ad: "Iklan Berbayar",
  refund: "Refund Pelanggan",
  production_change: "Perubahan Production",
  permanent_delete: "Penghapusan Data Permanen",
};

export function ApprovalCenter({ db, onStateChanged }: Props) {
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected">("pending");
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [category, setCategory] = useState<ApprovalCategory>("financial_commitment");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [problem, setProblem] = useState("");
  const [verifiedFacts, setVerifiedFacts] = useState("");
  const [financialImpact, setFinancialImpact] = useState("");
  const [risks, setRisks] = useState("");
  const [recommendedAction, setRecommendedAction] = useState("");

  const list = (db.ceoApprovals || []).filter((a) => (filter === "all" ? true : a.status === filter));
  const pendingCount = (db.ceoApprovals || []).filter((a) => a.status === "pending").length;

  async function handleDecide(id: string, decision: "approved" | "rejected") {
    setBusyId(id);
    setError(null);
    setSuccess(null);
    try {
      await decideCeoApproval(id, decision, notesById[id] || "");
      setSuccess(
        `Keputusan ${decision === "approved" ? "DISETUJUI" : "DITOLAK"} untuk ${id} telah dieksekusi dan dicatat ke Audit Log.`
      );
      onStateChanged();
    } catch (e: any) {
      setError(e?.message || "Gagal memproses keputusan CEO.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const res = await createCeoApprovalRequest({
        category,
        title,
        amount: Number(amount) || 0,
        problem,
        verifiedFacts,
        financialImpact,
        risks,
        recommendedAction,
      });
      setTitle("");
      setAmount("");
      setProblem("");
      setVerifiedFacts("");
      setFinancialImpact("");
      setRisks("");
      setRecommendedAction("");
      setShowForm(false);
      setFilter("pending");
      setSuccess(`Pengajuan ${res.approval.id} berhasil masuk antrean CEO Approval.`);
      onStateChanged();
    } catch (err: any) {
      setError(err?.message || "Gagal membuat pengajuan CEO Approval.");
    }
  }

  return (
    <div className="solap-cmp-wrap">
      <div className="solap-cmp-hero">
        <div>
          <div className="solap-cmp-hero-eyebrow">MANDATORY HUMAN CEO GATE</div>
          <h2 className="solap-cmp-hero-title">CEO Approval Center</h2>
          <p className="solap-cmp-hero-sub">
            Transfer/pembayaran, komitmen keuangan, kontrak, iklan berbayar, refund, perubahan production, dan
            penghapusan permanen wajib disetujui CEO manusia.
          </p>
        </div>
        <div className="solap-cmp-actions">
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-gold"
            onClick={() => setShowForm((v) => !v)}
          >
            <Plus size={15} />
            {showForm ? "Tutup Form" : "Ajukan Persetujuan Baru"}
          </button>
        </div>
      </div>

      {error ? <div className="solap-cmp-alert solap-cmp-alert-crit">{error}</div> : null}
      {success ? <div className="solap-cmp-alert solap-cmp-alert-ok">{success}</div> : null}

      {showForm ? (
        <form className="solap-cmp-card" onSubmit={handleSubmitRequest}>
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">Formulir Pengajuan Keputusan CEO</h3>
          </div>
          <div className="solap-cmp-form-grid">
            <div className="solap-cmp-field">
              <label>Kategori Wajib CEO</label>
              <select
                className="solap-cmp-select"
                value={category}
                onChange={(e) => setCategory(e.target.value as ApprovalCategory)}
              >
                {Object.entries(CATEGORY_LABELS).map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Judul Keputusan *</label>
              <input
                className="solap-cmp-input"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Pembayaran vendor armada rute Surabaya"
              />
            </div>
            <div className="solap-cmp-field">
              <label>Nominal (Rp)</label>
              <input
                type="number"
                className="solap-cmp-input"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
              />
            </div>
            <div className="solap-cmp-field">
              <label>Masalah / Latar Belakang *</label>
              <input
                className="solap-cmp-input"
                required
                value={problem}
                onChange={(e) => setProblem(e.target.value)}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Fakta Terverifikasi</label>
              <input
                className="solap-cmp-input"
                value={verifiedFacts}
                onChange={(e) => setVerifiedFacts(e.target.value)}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Dampak Keuangan</label>
              <input
                className="solap-cmp-input"
                value={financialImpact}
                onChange={(e) => setFinancialImpact(e.target.value)}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Risiko</label>
              <input
                className="solap-cmp-input"
                value={risks}
                onChange={(e) => setRisks(e.target.value)}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Rekomendasi Tindakan</label>
              <input
                className="solap-cmp-input"
                value={recommendedAction}
                onChange={(e) => setRecommendedAction(e.target.value)}
              />
            </div>
          </div>
          <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary">
            Kirim ke Antrean CEO
          </button>
        </form>
      ) : null}

      <div className="solap-cmp-tabs">
        <button
          type="button"
          className={`solap-cmp-tab ${filter === "pending" ? "solap-cmp-tab-active" : ""}`}
          onClick={() => setFilter("pending")}
        >
          Menunggu Keputusan ({pendingCount})
        </button>
        <button
          type="button"
          className={`solap-cmp-tab ${filter === "approved" ? "solap-cmp-tab-active" : ""}`}
          onClick={() => setFilter("approved")}
        >
          Disetujui
        </button>
        <button
          type="button"
          className={`solap-cmp-tab ${filter === "rejected" ? "solap-cmp-tab-active" : ""}`}
          onClick={() => setFilter("rejected")}
        >
          Ditolak
        </button>
        <button
          type="button"
          className={`solap-cmp-tab ${filter === "all" ? "solap-cmp-tab-active" : ""}`}
          onClick={() => setFilter("all")}
        >
          Semua ({db.ceoApprovals?.length || 0})
        </button>
      </div>

      {list.length === 0 ? (
        <div className="solap-cmp-empty">
          BELUM ADA DATA — Tidak ada pengajuan pada filter <strong>{filter.toUpperCase()}</strong>.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {list.map((a) => (
            <div key={a.id} className="solap-cmp-card">
              <div className="solap-cmp-card-head">
                <div>
                  <div style={{ fontSize: 11, fontWeight: 800, color: "#0b5d94", textTransform: "uppercase" }}>
                    {a.id} &bull; {CATEGORY_LABELS[a.category] || a.category} &bull; Diajukan oleh {a.requestedBy}
                  </div>
                  <h3 className="solap-cmp-card-title" style={{ marginTop: 3 }}>
                    <ShieldCheck size={17} />
                    {a.title}
                  </h3>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {a.amount > 0 ? <strong>{fmtIdr(a.amount)}</strong> : null}
                  <span
                    className={`solap-cmp-status ${
                      a.status === "approved"
                        ? "solap-cmp-status-ok"
                        : a.status === "rejected"
                        ? "solap-cmp-status-danger"
                        : "solap-cmp-status-empty"
                    }`}
                  >
                    {a.status.toUpperCase()}
                  </span>
                </div>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                  gap: 10,
                  fontSize: 12.5,
                  color: "#334e68",
                }}
              >
                <div>
                  <strong>1. Masalah:</strong> {a.problem}
                </div>
                <div>
                  <strong>2. Fakta Terverifikasi:</strong> {a.verifiedFacts}
                </div>
                <div>
                  <strong>3. Dampak Keuangan:</strong> {a.financialImpact}
                </div>
                <div>
                  <strong>4. Risiko:</strong> {a.risks}
                </div>
                <div>
                  <strong>5. Rekomendasi:</strong> {a.recommendedAction}
                </div>
                {a.decisionNote ? (
                  <div>
                    <strong>Catatan CEO:</strong> {a.decisionNote} ({a.decidedBy})
                  </div>
                ) : null}
              </div>

              {a.status === "pending" ? (
                <div
                  style={{
                    marginTop: 14,
                    paddingTop: 12,
                    borderTop: "1px solid #e2ecf5",
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 8,
                    alignItems: "center",
                  }}
                >
                  <input
                    className="solap-cmp-input"
                    style={{ flex: "1 1 260px" }}
                    placeholder="Catatan keputusan CEO (opsional)..."
                    value={notesById[a.id] || ""}
                    onChange={(e) => setNotesById({ ...notesById, [a.id]: e.target.value })}
                  />
                  <button
                    type="button"
                    className="solap-cmp-btn solap-cmp-btn-green"
                    disabled={busyId === a.id}
                    onClick={() => handleDecide(a.id, "approved")}
                  >
                    <CheckCircle2 size={15} />
                    Setujui (CEO)
                  </button>
                  <button
                    type="button"
                    className="solap-cmp-btn solap-cmp-btn-danger"
                    disabled={busyId === a.id}
                    onClick={() => handleDecide(a.id, "rejected")}
                  >
                    <XCircle size={15} />
                    Tolak
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
