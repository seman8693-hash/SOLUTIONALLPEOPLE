import React, { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import {
  Calculator,
  CheckCircle2,
  Download,
  MessageCircle,
  PackageCheck,
  Printer,
  RefreshCw,
  Save,
  ShieldAlert,
} from "lucide-react";
import { openPrintCenter } from "./PrintCenterModal";
import { fromPackingItem } from "./print-engine";
import type {
  PackingQueueItem,
  PackingRateTier,
  PackingStatus,
  PackingSummarySnapshot,
  PackingType,
} from "../../server/packing-engine";
import {
  fetchCompanyState,
  fmtIdr,
  pushCloudSnapshot,
  runAutoDetectPacking,
  updatePackingRecord,
} from "./api";

interface Props {
  packingSummary?: PackingSummarySnapshot;
  onStateChanged: () => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

type PackingDraft = {
  packingType: PackingType;
  packingRateTier: PackingRateTier;
  packingStatus: PackingStatus;
  biayaPacking: string;
  packingNote: string;
};

const PACKING_TYPES: Array<{ value: PackingType; label: string }> = [
  { value: "kardus", label: "Packing Kardus" },
  { value: "bubble", label: "Bubble Wrap" },
  { value: "kayu", label: "Packing Kayu" },
  { value: "stretch", label: "Stretch Film" },
  { value: "pallet", label: "Packing Pallet" },
  { value: "tanpa_packing", label: "Tanpa Packing" },
];

const PACKING_STATUSES: Array<{ value: PackingStatus; label: string }> = [
  { value: "perlu_konfirmasi", label: "Perlu Konfirmasi" },
  { value: "menunggu_packing", label: "Menunggu Packing" },
  { value: "selesai_packing", label: "Selesai Packing" },
  { value: "tanpa_packing", label: "Tanpa Packing" },
];

function cleanWa(raw: string): string {
  const digits = String(raw || "").replace(/\D+/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) return "62" + digits.slice(1);
  if (digits.startsWith("62")) return digits;
  return "62" + digits;
}

export function PackingAutomationPanel({
  packingSummary,
  onStateChanged,
  onNotify,
  onError,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [drafts, setDrafts] = useState<Record<string, PackingDraft>>({});

  // Quick Wood Packing Calculator state (matches official SOLAP formula)
  const [calcP, setCalcP] = useState("100");
  const [calcL, setCalcL] = useState("50");
  const [calcT, setCalcT] = useState("60");
  const [calcTier, setCalcTier] = useState<PackingRateTier>("umum");

  const items = packingSummary?.items || [];

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (filter === "WAJIB" && !it.packingRequired) return false;
      if (filter === "PERLU_KONFIRMASI" && it.packingStatus !== "perlu_konfirmasi") return false;
      if (filter === "MENUNGGU" && it.packingStatus !== "menunggu_packing") return false;
      if (filter === "SELESAI" && it.packingStatus !== "selesai_packing") return false;
      if (!q) return true;
      return [it.id, it.refCode, it.customerName, it.route, it.itemName, it.packingCategory, it.packingLabel]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [items, filter, search]);

  const pn = Math.max(0, Number(calcP) || 0);
  const ln = Math.max(0, Number(calcL) || 0);
  const tn = Math.max(0, Number(calcT) || 0);
  const avgCm = Math.round(((pn + ln + tn) / 3) * 10) / 10;
  const estMin = Math.round(avgCm * (calcTier === "berat" ? 8000 : 3000));
  const estMax = Math.round(avgCm * (calcTier === "berat" ? 12000 : 4500));

  function getDraft(it: PackingQueueItem): PackingDraft {
    const key = `${it.source}:${it.id}`;
    return (
      drafts[key] || {
        packingType: it.packingType,
        packingRateTier: it.packingRateTier,
        packingStatus: it.packingStatus,
        biayaPacking: String(it.biayaPacking || 0),
        packingNote: it.packingNote || "",
      }
    );
  }

  function setDraftField(it: PackingQueueItem, patch: Partial<PackingDraft>) {
    const key = `${it.source}:${it.id}`;
    setDrafts((prev) => ({
      ...prev,
      [key]: {
        ...getDraft(it),
        ...patch,
      },
    }));
  }

  async function handleAutoDetectAll() {
    setBusy(true);
    try {
      const res = await runAutoDetectPacking();
      const fresh = await fetchCompanyState();
      pushCloudSnapshot(fresh.db);
      onNotify(
        `Auto-deteksi packing selesai: ${res.updatedCount} data booking/resi diperbarui dan disinkronkan.`
      );
      onStateChanged();
    } catch (err: any) {
      onError(err?.message || "Gagal menjalankan auto-deteksi packing.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveRow(it: PackingQueueItem) {
    const key = `${it.source}:${it.id}`;
    const d = getDraft(it);
    setSavingId(key);
    try {
      await updatePackingRecord(it.source, it.id, {
        packingType: d.packingType,
        packingRateTier: d.packingRateTier,
        packingStatus: d.packingStatus,
        biayaPacking: Math.max(0, Number(d.biayaPacking) || 0),
        packingNote: d.packingNote,
      });
      const fresh = await fetchCompanyState();
      pushCloudSnapshot(fresh.db);
      onNotify(
        `Packing ${it.refCode} disimpan & disinkronkan (biaya packing terpisah dari ongkir).`
      );
      onStateChanged();
    } catch (err: any) {
      onError(err?.message || `Gagal menyimpan packing ${it.refCode}.`);
    } finally {
      setSavingId(null);
    }
  }

  function handleExportExcel() {
    const today = new Date().toISOString().slice(0, 10);
    const rows = filteredItems.map((it) => ({
      Sumber: it.source === "bookings" ? "Booking Cargo" : "Resi / Pengiriman",
      "Kode / Resi": it.refCode,
      Pelanggan: it.customerName,
      "No WA": it.phone || "-",
      Rute: it.route,
      Barang: it.itemName,
      Koli: it.koli,
      "Berat (kg)": it.beratKg,
      "Dimensi (cm)":
        it.panjangCm > 0 && it.lebarCm > 0 && it.tinggiCm > 0
          ? `${it.panjangCm} x ${it.lebarCm} x ${it.tinggiCm}`
          : "Belum diisi",
      "Rata-rata (cm)": it.packingAvgCm || 0,
      Kategori: it.packingCategory,
      Kewajiban: it.packingRequirementLabel,
      "Jenis Packing": it.packingLabel,
      "Rekomendasi SOLAP": it.packingRecommendation,
      "Estimasi Kayu Min (IDR)": it.packingEstMin,
      "Estimasi Kayu Max (IDR)": it.packingEstMax,
      "Biaya Packing Aktual (IDR)": it.biayaPacking,
      "Ongkir Dasar (IDR)": it.ongkirDasar,
      "Total Tagihan (IDR)": it.totalTagihan,
      "Status Packing":
        PACKING_STATUSES.find((s) => s.value === it.packingStatus)?.label || it.packingStatus,
      Catatan: it.packingNote || "-",
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(
      rows.length > 0 ? rows : [{ Info: "BELUM ADA DATA booking atau pengiriman." }]
    );
    XLSX.utils.book_append_sheet(wb, ws, "Otomatisasi Packing");
    XLSX.writeFile(wb, `Rekap_Packing_SOLAP_${today}.xlsx`);
    onNotify(`Rekap Excel Packing (${rows.length} baris) berhasil diunduh.`);
  }

  function buildWaLink(it: PackingQueueItem, d: PackingDraft): string {
    const wa = cleanWa(it.phone);
    if (!wa) return "";
    const typeLabel = PACKING_TYPES.find((t) => t.value === d.packingType)?.label || it.packingLabel;
    const estTxt =
      it.packingEstMin > 0
        ? `${fmtIdr(it.packingEstMin)} – ${fmtIdr(it.packingEstMax)}`
        : "Menunggu konfirmasi foto & ukuran P×L×T";
    const actualTxt = Number(d.biayaPacking) > 0 ? fmtIdr(Number(d.biayaPacking)) : estTxt;
    const msg =
      `Halo ${it.customerName}, terkait pengiriman *${it.refCode}* (${it.route}):\n` +
      `- Barang: ${it.itemName} (${it.koli} koli)\n` +
      `- Kategori: ${it.packingCategory} (${it.packingRequirementLabel})\n` +
      `- Jenis packing: ${typeLabel}\n` +
      `- Estimasi / biaya packing (terpisah dari ongkir): ${actualTxt}\n` +
      `Mohon konfirmasi persetujuan packing agar proses pickup & pengiriman dapat kami jadwalkan. Terima kasih — SOLAP Cargo.`;
    return `https://wa.me/${wa}?text=${encodeURIComponent(msg)}`;
  }

  const totalRecords = packingSummary?.totalRecords || 0;
  const wajibCount = packingSummary?.wajibCount || 0;
  const selesaiCount = packingSummary?.selesaiPackingCount || 0;
  const totalBiayaPacking = packingSummary?.totalBiayaPacking || 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* KPI Cards */}
      <div className="solap-cmp-kpi-grid">
        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">Total Booking &amp; Resi Dianalisis</span>
            <span className={`solap-cmp-status ${totalRecords > 0 ? "solap-cmp-status-ok" : "solap-cmp-status-empty"}`}>
              {totalRecords > 0 ? "ADA DATA" : "BELUM ADA DATA"}
            </span>
          </div>
          <div className={`solap-cmp-kpi-val ${totalRecords === 0 ? "solap-cmp-kpi-val-empty" : ""}`}>
            {totalRecords > 0 ? `${totalRecords} Kiriman` : "BELUM ADA DATA"}
          </div>
          <div className="solap-cmp-kpi-meta">
            Otomatis terhubung dari Booking Cargo &amp; Resi Pengiriman
          </div>
        </div>

        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">Terdeteksi Wajib Packing</span>
            <ShieldAlert size={15} color={wajibCount > 0 ? "#d97706" : "#64748b"} />
          </div>
          <div className={`solap-cmp-kpi-val ${totalRecords === 0 ? "solap-cmp-kpi-val-empty" : ""}`}>
            {totalRecords > 0 ? `${wajibCount} Kiriman` : "BELUM ADA DATA"}
          </div>
          <div className="solap-cmp-kpi-meta">
            Elektronik, kaca, mesin/berat, cairan/botol, &amp; muatan &ge;100 kg
          </div>
        </div>

        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">Selesai Packing</span>
            <CheckCircle2 size={15} color={selesaiCount > 0 ? "#0d8a45" : "#64748b"} />
          </div>
          <div className={`solap-cmp-kpi-val ${totalRecords === 0 ? "solap-cmp-kpi-val-empty" : ""}`}>
            {totalRecords > 0 ? `${selesaiCount} / ${totalRecords}` : "BELUM ADA DATA"}
          </div>
          <div className="solap-cmp-kpi-meta">
            Menunggu Konfirmasi: {packingSummary?.perluKonfirmasiCount || 0} &bull; Proses:{" "}
            {packingSummary?.menungguPackingCount || 0}
          </div>
        </div>

        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">Total Biaya Packing (Terpisah)</span>
            <PackageCheck size={15} color="#0b5d94" />
          </div>
          <div className={`solap-cmp-kpi-val ${totalBiayaPacking === 0 ? "solap-cmp-kpi-val-empty" : ""}`}>
            {totalBiayaPacking > 0 ? fmtIdr(totalBiayaPacking) : "BELUM ADA DATA"}
          </div>
          <div className="solap-cmp-kpi-meta">
            Otomatis sinkron ke tagihan booking &amp; Mini-ERP
          </div>
        </div>
      </div>

      {/* Main Automation Card */}
      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <div>
            <h3 className="solap-cmp-card-title">
              <PackageCheck size={17} />
              Otomatisasi Deteksi &amp; Biaya Packing (Booking + Resi)
            </h3>
            <div style={{ fontSize: 12, color: "#526a82", marginTop: 3 }}>
              Sistem otomatis mendeteksi kategori barang (<strong>WAJIB</strong> /{" "}
              <strong>DISARANKAN</strong>), merekomendasikan jenis packing, dan menghitung estimasi
              packing kayu dari ukuran <strong>P × L × T (cm)</strong>. Biaya packing dicatat terpisah
              dari ongkir.
            </div>
          </div>
          <div className="solap-cmp-actions">
            <button
              type="button"
              className="solap-cmp-btn solap-cmp-btn-primary"
              disabled={busy}
              onClick={handleAutoDetectAll}
            >
              <RefreshCw size={14} />
              {busy ? "Memproses..." : "Auto-Deteksi Semua"}
            </button>
            <button type="button" className="solap-cmp-btn" onClick={handleExportExcel}>
              <Download size={14} />
              Unduh Excel Packing
            </button>
          </div>
        </div>

        {/* Filters */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {[
              { id: "ALL", label: `Semua (${items.length})` },
              { id: "WAJIB", label: `Wajib (${wajibCount})` },
              {
                id: "PERLU_KONFIRMASI",
                label: `Perlu Konfirmasi (${packingSummary?.perluKonfirmasiCount || 0})`,
              },
              {
                id: "MENUNGGU",
                label: `Menunggu Packing (${packingSummary?.menungguPackingCount || 0})`,
              },
              { id: "SELESAI", label: `Selesai (${selesaiCount})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                className={`solap-cmp-btn ${filter === f.id ? "solap-cmp-btn-primary" : ""}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <input
            className="solap-cmp-input"
            style={{ maxWidth: 260 }}
            placeholder="Cari resi, pelanggan, barang..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {filteredItems.length === 0 ? (
          <div className="solap-cmp-empty">
            {items.length === 0
              ? "BELUM ADA DATA booking atau pengiriman. Setiap booking baru dari website/admin otomatis muncul di sini lengkap dengan deteksi packing."
              : "Tidak ada data packing yang cocok dengan filter pencarian."}
          </div>
        ) : (
          <div className="solap-cmp-table-wrap">
            <table className="solap-cmp-table">
              <thead>
                <tr>
                  <th>Kode / Pelanggan</th>
                  <th>Barang &amp; Deteksi Otomatis</th>
                  <th>Dimensi &amp; Est. Packing Kayu</th>
                  <th>Jenis Packing &amp; Status</th>
                  <th>Biaya Packing (Rp)</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((it) => {
                  const key = `${it.source}:${it.id}`;
                  const d = getDraft(it);
                  const waHref = buildWaLink(it, d);
                  const isSaving = savingId === key;
                  return (
                    <tr key={key}>
                      <td>
                        <strong>{it.refCode}</strong>
                        <div style={{ fontSize: 11, color: "#526a82" }}>
                          {it.source === "bookings" ? "Booking" : "Resi"} &bull; {it.moda}
                        </div>
                        <div style={{ fontSize: 12, fontWeight: 700, marginTop: 2 }}>
                          {it.customerName}
                        </div>
                        <div style={{ fontSize: 11, color: "#526a82" }}>{it.route}</div>
                      </td>
                      <td style={{ minWidth: 190 }}>
                        <div style={{ fontWeight: 700 }}>{it.itemName}</div>
                        <div style={{ fontSize: 11, color: "#526a82" }}>
                          {it.koli} koli &bull; {it.beratKg} kg
                        </div>
                        <div style={{ marginTop: 4 }}>
                          <span
                            className={`solap-cmp-status ${
                              it.packingRequired ? "solap-cmp-status-partial" : "solap-cmp-status-ok"
                            }`}
                          >
                            {it.packingRequirementLabel}
                          </span>{" "}
                          <span style={{ fontSize: 11, fontWeight: 700, color: "#0b4a78" }}>
                            {it.packingCategory}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: "#526a82", marginTop: 2 }}>
                          Saran: {it.packingRecommendation}
                        </div>
                      </td>
                      <td style={{ minWidth: 185 }}>
                        {it.panjangCm > 0 && it.lebarCm > 0 && it.tinggiCm > 0 ? (
                          <div>
                            <div style={{ fontWeight: 700, fontSize: 12 }}>
                              {it.panjangCm} × {it.lebarCm} × {it.tinggiCm} cm
                            </div>
                            <div style={{ fontSize: 11, color: "#526a82" }}>
                              Rata-rata: {it.packingAvgCm} cm
                            </div>
                            <div
                              style={{
                                fontSize: 11.5,
                                fontWeight: 800,
                                color: "#0b5d94",
                                marginTop: 3,
                              }}
                            >
                              {fmtIdr(it.packingEstMin)} – {fmtIdr(it.packingEstMax)}
                            </div>
                          </div>
                        ) : (
                          <div style={{ fontSize: 11.5, color: "#64748b" }}>
                            Dimensi belum lengkap — minta foto &amp; ukuran P×L×T.
                          </div>
                        )}
                        <div style={{ marginTop: 6 }}>
                          <select
                            className="solap-cmp-input"
                            style={{ padding: "5px 8px", fontSize: 11 }}
                            value={d.packingRateTier}
                            onChange={(e) =>
                              setDraftField(it, {
                                packingRateTier: e.target.value as PackingRateTier,
                              })
                            }
                          >
                            <option value="umum">Umum (Rp3.000–4.500/cm)</option>
                            <option value="berat">Mesin/Berat (Rp8.000–12.000/cm)</option>
                          </select>
                        </div>
                      </td>
                      <td style={{ minWidth: 175 }}>
                        <select
                          className="solap-cmp-input"
                          style={{ marginBottom: 6, padding: "6px 8px", fontSize: 12 }}
                          value={d.packingType}
                          onChange={(e) =>
                            setDraftField(it, { packingType: e.target.value as PackingType })
                          }
                        >
                          {PACKING_TYPES.map((tp) => (
                            <option key={tp.value} value={tp.value}>
                              {tp.label}
                            </option>
                          ))}
                        </select>
                        <select
                          className="solap-cmp-input"
                          style={{ padding: "6px 8px", fontSize: 12 }}
                          value={d.packingStatus}
                          onChange={(e) =>
                            setDraftField(it, { packingStatus: e.target.value as PackingStatus })
                          }
                        >
                          {PACKING_STATUSES.map((st) => (
                            <option key={st.value} value={st.value}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td style={{ minWidth: 150 }}>
                        <input
                          type="number"
                          min={0}
                          className="solap-cmp-input"
                          style={{ padding: "6px 8px", fontSize: 12 }}
                          value={d.biayaPacking}
                          onChange={(e) => setDraftField(it, { biayaPacking: e.target.value })}
                          placeholder="0"
                        />
                        {it.packingEstMin > 0 && d.packingType === "kayu" ? (
                          <button
                            type="button"
                            className="solap-cmp-btn"
                            style={{ marginTop: 5, padding: "4px 8px", fontSize: 10.5, width: "100%" }}
                            onClick={() =>
                              setDraftField(it, {
                                biayaPacking: String(Math.round((it.packingEstMin + it.packingEstMax) / 2)),
                              })
                            }
                          >
                            Pakai Nilai Tengah
                          </button>
                        ) : null}
                        <div style={{ fontSize: 10.5, color: "#526a82", marginTop: 4 }}>
                          Ongkir: {fmtIdr(it.ongkirDasar)}
                        </div>
                      </td>
                      <td style={{ minWidth: 125 }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          <button
                            type="button"
                            className="solap-cmp-btn solap-cmp-btn-primary"
                            disabled={isSaving}
                            onClick={() => handleSaveRow(it)}
                          >
                            <Save size={13} />
                            {isSaving ? "Menyimpan..." : "Simpan"}
                          </button>
                          <button
                            type="button"
                            className="solap-cmp-btn"
                            onClick={() => openPrintCenter(fromPackingItem(it), "LABEL", "THERMAL_100x150")}
                          >
                            <Printer size={13} />
                            Cetak / Termal
                          </button>
                          {waHref ? (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="solap-cmp-btn"
                              style={{
                                justifyContent: "center",
                                background: "#ecfdf5",
                                color: "#065f46",
                                borderColor: "#6ee7b7",
                                textDecoration: "none",
                              }}
                            >
                              <MessageCircle size={13} />
                              WA Cust
                            </a>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Quick Wood Packing Calculator Card */}
      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <h3 className="solap-cmp-card-title">
            <Calculator size={17} />
            Kalkulator Cepat Estimasi Packing Kayu (Admin)
          </h3>
          <span style={{ fontSize: 12, fontWeight: 700, color: "#0b5d94" }}>
            Rumus: (P + L + T) ÷ 3 × tarif acuan
          </span>
        </div>
        <div className="solap-cmp-form-grid">
          <div className="solap-cmp-field">
            <label>Panjang (cm)</label>
            <input
              type="number"
              min={0}
              className="solap-cmp-input"
              value={calcP}
              onChange={(e) => setCalcP(e.target.value)}
            />
          </div>
          <div className="solap-cmp-field">
            <label>Lebar (cm)</label>
            <input
              type="number"
              min={0}
              className="solap-cmp-input"
              value={calcL}
              onChange={(e) => setCalcL(e.target.value)}
            />
          </div>
          <div className="solap-cmp-field">
            <label>Tinggi (cm)</label>
            <input
              type="number"
              min={0}
              className="solap-cmp-input"
              value={calcT}
              onChange={(e) => setCalcT(e.target.value)}
            />
          </div>
          <div className="solap-cmp-field">
            <label>Kategori Barang</label>
            <select
              className="solap-cmp-input"
              value={calcTier}
              onChange={(e) => setCalcTier(e.target.value as PackingRateTier)}
            >
              <option value="umum">Barang Umum (Rp3.000–4.500/cm)</option>
              <option value="berat">Mesin / Berat (Rp8.000–12.000/cm)</option>
            </select>
          </div>
          <div className="solap-cmp-field">
            <label>Rata-rata &amp; Estimasi</label>
            <div
              style={{
                padding: "9px 12px",
                borderRadius: 10,
                background: "#eef6fd",
                border: "1px solid #bdd6ec",
                fontWeight: 800,
                fontSize: 13,
                color: "#0b4a78",
              }}
            >
              {avgCm} cm &rarr; {fmtIdr(estMin)} – {fmtIdr(estMax)}
            </div>
          </div>
        </div>
        <div style={{ fontSize: 11.5, color: "#526a82", marginTop: 6 }}>
          Acuan SOLAP. Belum termasuk ongkir cargo. Tarif acuan dapat berubah jika harga bahan packing
          naik.
        </div>
      </div>
    </div>
  );
}
