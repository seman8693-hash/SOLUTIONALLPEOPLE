import React, { useState } from "react";
import { Bot, FileText, Send, ShieldCheck, Sparkles } from "lucide-react";
import type { ExecutiveRole } from "../../server/types";
import {
  chatWithExecutive,
  createCeoApprovalRequest,
  generateCeoReport,
  type CompanyDbSlice,
} from "./api";

interface Props {
  db: CompanyDbSlice;
  onStateChanged: () => void;
  onNavigate: (section: string) => void;
}

const EXECUTIVES: Array<{
  role: ExecutiveRole;
  title: string;
  focus: string;
  quickPrompts: string[];
}> = [
  {
    role: "CEO",
    title: "AI CEO (Orchestrator)",
    focus: "Koordinasi 6 divisi, perbandingan rekomendasi, laporan manajemen, keputusan CEO manusia.",
    quickPrompts: [
      "Susun ringkasan koordinasi seluruh divisi dari data terkini.",
      "Evaluasi posisi kas, pipeline CRM, dan prioritas 'uang kecil untuk diolah' minggu ini.",
      "Bandingkan rekomendasi CFO, Sales, CMO, dan Logistics untuk ekspansi order cargo.",
    ],
  },
  {
    role: "CFO",
    title: "AI CFO (Finance & Risk)",
    focus: "Revenue vs Cash Received, BEP, Margin, Piutang, Liabilitas, Validasi Biaya.",
    quickPrompts: [
      "Analisis perbedaan Total Revenue vs Cash Received dan risiko arus kas saat ini.",
      "Hitung komponen BEP dan sebutkan data yang masih kurang (jika ada).",
      "Daftar piutang dan liabilitas yang perlu segera ditindaklanjuti.",
    ],
  },
  {
    role: "CMO",
    title: "AI CMO (Marketing & Growth)",
    focus: "Kampanye berbiaya terukur, atribusi lead ke order, CAC vs margin.",
    quickPrompts: [
      "Evaluasi performa kampanye saat ini berdasarkan data leads dan order.",
      "Rekomendasikan strategi akuisisi pelanggan cargo LTL & FTL berbiaya efisien.",
      "Siapkan proposal kampanye yang siap diajukan ke CEO Approval Center.",
    ],
  },
  {
    role: "SALES",
    title: "AI SALES (CRM & Quotation)",
    focus: "7-tahap pipeline CRM, draft penawaran margin positif, follow-up konversi.",
    quickPrompts: [
      "Tinjau seluruh lead aktif di pipeline dan buat daftar prioritas follow-up hari ini.",
      "Susun template draft penawaran cargo FTL/LTL dengan perhitungan margin yang aman.",
      "Identifikasi penawaran yang belum dikonversi menjadi Confirmed Order.",
    ],
  },
  {
    role: "COO",
    title: "AI COO (Operations & SOP)",
    focus: "SOP eksekusi, tugas operasional, bottleneck tim, kepatuhan SLA.",
    quickPrompts: [
      "Identifikasi tugas operasional yang berstatus blocked atau terlambat.",
      "Susun checklist SOP koordinasi booking cargo hingga surat jalan & invoice.",
      "Rekomendasikan perbaikan koordinasi antara Sales, Finance, dan Logistics.",
    ],
  },
  {
    role: "LOGISTICS",
    title: "AI LOGISTICS (Vendor & Fleet)",
    focus: "Tarif LTL/FTL, performa transporter, resi/AWB/BL, status pengiriman aktif.",
    quickPrompts: [
      "Audit seluruh pengiriman aktif dan identifikasi resi yang berisiko terlambat.",
      "Evaluasi daftar vendor transporter dan kecukupan rute LTL/FTL saat ini.",
      "Bandingkan efisiensi rute dan estimasi margin armada cargo berjalan.",
    ],
  },
  {
    role: "AUDITOR",
    title: "AI AUDITOR (Integrity & Control)",
    focus: "Verifikasi bukti transaksi, persetujuan CEO wajib, deteksi data palsu/duplikat.",
    quickPrompts: [
      "Periksa seluruh transaksi, biaya, dan persetujuan yang belum memenuhi syarat bukti/izin CEO.",
      "Apakah ada indikator data tidak konsisten atau angka tidak berdasar di database?",
      "Tinjau log audit terbaru dan beri rekomendasi kontrol internal.",
    ],
  },
];

export function ExecutiveCenter({ db, onStateChanged, onNavigate }: Props) {
  const [selected, setSelected] = useState<ExecutiveRole>("CEO");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const activeMeta = EXECUTIVES.find((e) => e.role === selected) || EXECUTIVES[0];
  const messages = (db.aiConversations || []).filter((m) => m.executive === selected);

  async function handleSend(text?: string) {
    const msg = (text ?? input).trim();
    if (!msg || sending) return;
    setSending(true);
    setError(null);
    setBannerMsg(null);
    try {
      await chatWithExecutive(selected, msg);
      if (!text) setInput("");
      onStateChanged();
    } catch (e: any) {
      setError(e?.message || "Gagal menghubungi AI Executive.");
    } finally {
      setSending(false);
    }
  }

  async function handleGenerateExecutiveBrief() {
    setGeneratingReport(true);
    setError(null);
    setBannerMsg(null);
    try {
      const res = await generateCeoReport("executive_brief");
      setBannerMsg(`Laporan ${res.report.id} berhasil disusun oleh AI CEO (${res.model}) dan disimpan ke Reports.`);
      onStateChanged();
    } catch (e: any) {
      setError(e?.message || "Gagal membuat laporan AI CEO.");
    } finally {
      setGeneratingReport(false);
    }
  }

  async function handleSendToApproval(replyText: string) {
    setError(null);
    try {
      const res = await createCeoApprovalRequest({
        category: "financial_commitment",
        title: `Tindak Lanjut Rekomendasi AI ${selected}`,
        requestedBy: `AI ${selected}`,
        amount: 0,
        problem: `Rekomendasi dari AI ${selected} membutuhkan tinjauan keputusan CEO manusia.`,
        verifiedFacts: replyText.slice(0, 380),
        recommendedAction: "Review keputusan dan putuskan Setujui atau Tolak.",
        targetModule: `AI ${selected}`,
      });
      setBannerMsg(`Pengajuan ${res.approval.id} dikirim ke CEO Approval Center.`);
      onStateChanged();
    } catch (e: any) {
      setError(e?.message || "Gagal mengirim pengajuan ke Approval Center.");
    }
  }

  return (
    <div className="solap-cmp-wrap">
      <div className="solap-cmp-hero">
        <div>
          <div className="solap-cmp-hero-eyebrow">MASTER SKILL 2.0 — 7 AI EXECUTIVES</div>
          <h2 className="solap-cmp-hero-title">AI Executive Command Center</h2>
          <p className="solap-cmp-hero-sub">
            Seluruh eksekutif AI terhubung langsung ke database SOLAP (Gemini Server-Side) tanpa mengarang data.
          </p>
        </div>
        <div className="solap-cmp-actions">
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-gold"
            onClick={handleGenerateExecutiveBrief}
            disabled={generatingReport}
          >
            <FileText size={15} />
            {generatingReport ? "Menyusun..." : "Buat Executive Brief AI CEO"}
          </button>
          <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("reports")}>
            Lihat Semua Laporan ({db.aiReports?.length || 0})
          </button>
        </div>
      </div>

      {error ? <div className="solap-cmp-alert solap-cmp-alert-crit">{error}</div> : null}
      {bannerMsg ? <div className="solap-cmp-alert solap-cmp-alert-ok">{bannerMsg}</div> : null}

      <div className="solap-cmp-exec-layout">
        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">Pilih Eksekutif AI</h3>
          </div>
          <div className="solap-cmp-exec-list">
            {EXECUTIVES.map((exec) => (
              <button
                key={exec.role}
                type="button"
                onClick={() => {
                  setSelected(exec.role);
                  setError(null);
                }}
                className={`solap-cmp-exec-item ${
                  selected === exec.role ? "solap-cmp-exec-item-on" : ""
                }`}
              >
                <div style={{ fontWeight: 800, fontSize: 13 }}>{exec.title}</div>
                <div
                  style={{
                    fontSize: 11,
                    opacity: selected === exec.role ? 0.9 : 0.72,
                    lineHeight: 1.35,
                  }}
                >
                  {exec.focus}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="solap-cmp-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="solap-cmp-card-head" style={{ marginBottom: 0 }}>
            <div>
              <h3 className="solap-cmp-card-title">
                <Bot size={18} />
                {activeMeta.title}
              </h3>
              <div style={{ fontSize: 12, color: "#526a82", marginTop: 2 }}>{activeMeta.focus}</div>
            </div>
            <span className="solap-cmp-status solap-cmp-status-ok">TERKONEKSI KE DB</span>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {activeMeta.quickPrompts.map((p, idx) => (
              <button
                key={idx}
                type="button"
                className="solap-cmp-btn"
                style={{ fontSize: 11.5, padding: "5px 10px" }}
                onClick={() => handleSend(p)}
                disabled={sending}
              >
                <Sparkles size={13} />
                {p}
              </button>
            ))}
          </div>

          <div className="solap-cmp-chat-box">
            {messages.length === 0 ? (
              <div className="solap-cmp-empty">
                Belum ada riwayat percakapan dengan <strong>{activeMeta.title}</strong>. Pilih prompt cepat di
                atas atau ketik instruksi Anda di bawah.
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={m.role === "user" ? "solap-cmp-msg-user" : "solap-cmp-msg-ai"}
                >
                  <div style={{ fontSize: 10.5, fontWeight: 700, opacity: 0.72, marginBottom: 4 }}>
                    {m.role === "user" ? "CEO Manusia" : `AI ${m.executive}${m.model ? ` (${m.model})` : ""}`} &bull;{" "}
                    {new Date(m.timestamp).toLocaleString("id-ID")}
                  </div>
                  <div>{m.text}</div>
                  {m.role === "assistant" ? (
                    <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="solap-cmp-btn"
                        style={{ fontSize: 11, padding: "4px 9px" }}
                        onClick={() => handleSendToApproval(m.text)}
                      >
                        <ShieldCheck size={13} />
                        Ajukan ke Approval Center
                      </button>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <textarea
              className="solap-cmp-textarea"
              style={{ minHeight: 54, flex: 1 }}
              placeholder={`Tulis instruksi atau pertanyaan untuk ${activeMeta.title}...`}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
            />
            <button
              type="button"
              className="solap-cmp-btn solap-cmp-btn-primary"
              onClick={() => handleSend()}
              disabled={sending || !input.trim()}
            >
              <Send size={15} />
              {sending ? "Mengirim..." : "Kirim"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
