import React, { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import {
  Calculator,
  Download,
  Home,
  MessageCircle,
  Plus,
  Printer,
  Save,
  Trash2,
  Truck,
  UserPlus,
} from "lucide-react";
import { openPrintCenter } from "./PrintCenterModal";
import { fromMovingRecord } from "./print-engine";
import {
  MOVING_CATEGORY_LABELS,
  MOVING_PACKING_LABELS,
  MOVING_STATUS_LABELS,
  recommendMovingFleet,
  type MovingCategory,
  type MovingPackingOption,
  type MovingRequestRecord,
  type MovingStatus,
  type MovingSummarySnapshot,
} from "../../server/moving-engine";
import {
  createCompanyRecord,
  createMovingRequest,
  deleteMovingRequest,
  fetchCompanyState,
  fmtIdr,
  pushCloudSnapshot,
  updateMovingRequest,
} from "./api";

interface Props {
  movingSummary?: MovingSummarySnapshot;
  onStateChanged: () => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

type MovingDraft = {
  status: MovingStatus;
  armadaDipilih: string;
  jumlahRit: string;
  tarifPerRit: string;
  jumlahTenaga: string;
  biayaTenaga: string;
  biayaTolParkir: string;
  packingOption: MovingPackingOption;
  biayaPacking: string;
  catatanAdmin: string;
};

type CalcRow = {
  id: string;
  nama: string;
  jumlah: string;
  p: string;
  l: string;
  t: string;
  berat: string;
};

const FLEET_OPTIONS = [
  "Grand Max Blind Van / Carry Box (±3–4 m³)",
  "Pickup Bak / L300 Box (±5 m³)",
  "Engkel / CDE Box (±10 m³)",
  "Colt Diesel / CDD Box (±18 m³)",
  "CDD Long Box (±24 m³)",
  "Fuso Box / Multi-Rit (perlu cek mitra angkutan)",
];

function cleanWa(raw: string): string {
  const digits = String(raw || "").replace(/\D+/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) return "62" + digits.slice(1);
  if (digits.startsWith("62")) return digits;
  return "62" + digits;
}

export function MovingManagementPanel({
  movingSummary,
  onStateChanged,
  onNotify,
  onError,
}: Props) {
  const [filter, setFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [busyAdd, setBusyAdd] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, MovingDraft>>({});

  // Manual create form
  const [newForm, setNewForm] = useState({
    kategori: "rumah" as MovingCategory,
    nama: "",
    hp: "",
    asal: "Jabotabek",
    tujuan: "",
    tanggalRencana: "",
    infoAkses: "",
    packingOption: "tanpa_packing" as MovingPackingOption,
    catatanCustomer: "",
  });

  // Interactive Volume & Truck Calculator (initialized with official poster example)
  const [calcRows, setCalcRows] = useState<CalcRow[]>([
    { id: "r1", nama: "Sofa", jumlah: "1", p: "200", l: "80", t: "80", berat: "35" },
    { id: "r2", nama: "Kardus", jumlah: "2", p: "60", l: "40", t: "40", berat: "10" },
  ]);

  const items = movingSummary?.items || [];

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (filter !== "ALL" && it.status !== filter) return false;
      if (!q) return true;
      return [
        it.id,
        it.nama,
        it.hp,
        it.asal,
        it.tujuan,
        it.armadaDipilih,
        MOVING_CATEGORY_LABELS[it.kategori],
        it.items.map((x) => x.nama).join(" "),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [items, filter, search]);

  const calcSummary = useMemo(() => {
    let totalQty = 0;
    let totalKg = 0;
    let totalM3 = 0;
    const rows = calcRows.map((r) => {
      const qty = Math.max(0, Math.round(Number(r.jumlah) || 0));
      const p = Math.max(0, Number(r.p) || 0);
      const l = Math.max(0, Number(r.l) || 0);
      const t = Math.max(0, Number(r.t) || 0);
      const kg = Math.max(0, Number(r.berat) || 0);
      const volM3 = (p * l * t * qty) / 1_000_000;
      const wTot = kg * qty;
      totalQty += qty;
      totalKg += wTot;
      totalM3 += volM3;
      return { ...r, volM3, wTot };
    });
    const volRounded = Math.round(totalM3 * 1000) / 1000;
    const kgRounded = Math.round(totalKg * 100) / 100;
    return {
      rows,
      totalQty,
      totalKg: kgRounded,
      totalM3: volRounded,
      fleet: recommendMovingFleet(volRounded, kgRounded),
    };
  }, [calcRows]);

  function getDraft(it: MovingRequestRecord): MovingDraft {
    return (
      drafts[it.id] || {
        status: it.status,
        armadaDipilih: it.armadaDipilih || it.rekomendasiArmada,
        jumlahRit: String(it.jumlahRit || 1),
        tarifPerRit: String(it.tarifPerRit || 0),
        jumlahTenaga: String(it.jumlahTenaga || 0),
        biayaTenaga: String(it.biayaTenaga || 0),
        biayaTolParkir: String(it.biayaTolParkir || 0),
        packingOption: it.packingOption,
        biayaPacking: String(it.biayaPacking || 0),
        catatanAdmin: it.catatanAdmin || "",
      }
    );
  }

  function setDraftField(it: MovingRequestRecord, patch: Partial<MovingDraft>) {
    setDrafts((prev) => {
      const next = { ...getDraft(it), ...patch };
      if (patch.packingOption === "tanpa_packing") {
        next.biayaPacking = "0";
      }
      return { ...prev, [it.id]: next };
    });
  }

  function draftTotal(d: MovingDraft): number {
    const rit = Math.max(1, Number(d.jumlahRit) || 1);
    const tarif = Math.max(0, Number(d.tarifPerRit) || 0);
    const tenaga = Math.max(0, Number(d.biayaTenaga) || 0);
    const tol = Math.max(0, Number(d.biayaTolParkir) || 0);
    const pack = d.packingOption === "tanpa_packing" ? 0 : Math.max(0, Number(d.biayaPacking) || 0);
    return Math.round(rit * tarif + tenaga + tol + pack);
  }

  async function handleSaveRow(it: MovingRequestRecord) {
    const d = getDraft(it);
    setSavingId(it.id);
    try {
      await updateMovingRequest(it.id, {
        status: d.status,
        armadaDipilih: d.armadaDipilih,
        jumlahRit: Math.max(1, Number(d.jumlahRit) || 1),
        tarifPerRit: Math.max(0, Number(d.tarifPerRit) || 0),
        jumlahTenaga: Math.max(0, Number(d.jumlahTenaga) || 0),
        biayaTenaga: Math.max(0, Number(d.biayaTenaga) || 0),
        biayaTolParkir: Math.max(0, Number(d.biayaTolParkir) || 0),
        packingOption: d.packingOption,
        biayaPacking: d.packingOption === "tanpa_packing" ? 0 : Math.max(0, Number(d.biayaPacking) || 0),
        catatanAdmin: d.catatanAdmin,
      });
      const fresh = await fetchCompanyState();
      pushCloudSnapshot(fresh.db);
      onNotify(`Estimasi pindahan ${it.id} disimpan (${fmtIdr(draftTotal(d))}).`);
      onStateChanged();
    } catch (err: any) {
      onError(err?.message || `Gagal menyimpan pindahan ${it.id}.`);
    } finally {
      setSavingId(null);
    }
  }

  async function handleDeleteRow(it: MovingRequestRecord) {
    setSavingId(it.id);
    try {
      await deleteMovingRequest(it.id);
      const fresh = await fetchCompanyState();
      pushCloudSnapshot(fresh.db);
      onNotify(`Permintaan pindahan ${it.id} dihapus.`);
      onStateChanged();
    } catch (err: any) {
      onError(err?.message || `Gagal menghapus ${it.id}.`);
    } finally {
      setSavingId(null);
    }
  }

  async function handlePushToCrmLead(it: MovingRequestRecord) {
    const d = getDraft(it);
    setSavingId(it.id);
    try {
      await createCompanyRecord("leads", {
        customerName: it.nama,
        companyName: MOVING_CATEGORY_LABELS[it.kategori],
        contact: it.hp || it.email || "-",
        serviceRequirement: `Pindahan ${it.kategori} (${it.asal} → ${it.tujuan}) • ${it.totalVolumeM3} m³ / ${it.totalBeratKg} kg`,
        estimatedValue: draftTotal(d),
        stage: "QUOTATION",
        notes: `Kode ${it.id}. Armada: ${d.armadaDipilih}. Opsi packing: ${MOVING_PACKING_LABELS[d.packingOption]}.`,
      });
      const fresh = await fetchCompanyState();
      pushCloudSnapshot(fresh.db);
      onNotify(`Data ${it.id} berhasil dikirim ke Pipeline Leads Sales CRM.`);
      onStateChanged();
    } catch (err: any) {
      onError(err?.message || `Gagal mengirim ${it.id} ke CRM.`);
    } finally {
      setSavingId(null);
    }
  }

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault();
    setBusyAdd(true);
    try {
      const movingItems = calcRows
        .filter((r) => r.nama.trim())
        .map((r) => ({
          nama: r.nama.trim(),
          jumlah: Math.max(1, Math.round(Number(r.jumlah) || 1)),
          panjangCm: Math.max(0, Number(r.p) || 0),
          lebarCm: Math.max(0, Number(r.l) || 0),
          tinggiCm: Math.max(0, Number(r.t) || 0),
          beratKg: Math.max(0, Number(r.berat) || 0),
        }));
      const res = await createMovingRequest({
        ...newForm,
        items: movingItems,
      });
      const fresh = await fetchCompanyState();
      pushCloudSnapshot(fresh.db);
      setNewForm({
        kategori: "rumah",
        nama: "",
        hp: "",
        asal: "Jabotabek",
        tujuan: "",
        tanggalRencana: "",
        infoAkses: "",
        packingOption: "tanpa_packing",
        catatanCustomer: "",
      });
      setShowAddForm(false);
      onNotify(`Permintaan pindahan ${res.record.id} berhasil dibuat menggunakan daftar barang dari kalkulator.`);
      onStateChanged();
    } catch (err: any) {
      onError(err?.message || "Gagal menambahkan permintaan pindahan.");
    } finally {
      setBusyAdd(false);
    }
  }

  function handleExportExcel() {
    const today = new Date().toISOString().slice(0, 10);
    const rows = filteredItems.map((it) => ({
      Kode: it.id,
      Status: MOVING_STATUS_LABELS[it.status],
      Kategori: MOVING_CATEGORY_LABELS[it.kategori],
      Pelanggan: it.nama,
      "No WA": it.hp || "-",
      Asal: it.asal,
      Tujuan: it.tujuan,
      "Tanggal Rencana": it.tanggalRencana || "-",
      "Lantai / Lift / Akses": it.infoAkses || "-",
      "Total Item": it.totalItemQty,
      "Total Berat (kg)": it.totalBeratKg,
      "Total Volume (m3)": it.totalVolumeM3,
      "Daftar Barang":
        it.items
          .map((x) => `${x.nama} (${x.jumlah}x ${x.panjangCm}×${x.lebarCm}×${x.tinggiCm} cm, ${x.beratKg} kg)`)
          .join("; ") || "-",
      "Rekomendasi Armada": it.rekomendasiArmada,
      "Armada Dipilih": it.armadaDipilih,
      "Jumlah Rit": it.jumlahRit,
      "Tarif/Rit (IDR)": it.tarifPerRit,
      "Biaya Angkutan (IDR)": it.biayaAngkutan,
      "Tenaga Angkat": it.jumlahTenaga,
      "Biaya Tenaga (IDR)": it.biayaTenaga,
      "Tol & Parkir (IDR)": it.biayaTolParkir,
      "Opsi Packing": MOVING_PACKING_LABELS[it.packingOption],
      "Biaya Packing (IDR)": it.biayaPacking,
      "Total Estimasi (IDR)": it.totalEstimasi,
      "Catatan Customer": it.catatanCustomer || "-",
      "Catatan Admin": it.catatanAdmin || "-",
      Sumber: it.sumber,
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(
      rows.length > 0 ? rows : [{ Info: "BELUM ADA DATA permintaan pindahan." }]
    );
    XLSX.utils.book_append_sheet(wb, ws, "Pindahan Moving");
    XLSX.writeFile(wb, `Rekap_Pindahan_SOLAP_${today}.xlsx`);
    onNotify(`Rekap Excel Pindahan (${rows.length} baris) berhasil diunduh.`);
  }

  function buildWaLink(it: MovingRequestRecord, d: MovingDraft): string {
    const wa = cleanWa(it.hp);
    if (!wa) return "";
    const total = draftTotal(d);
    const packingTxt =
      d.packingOption === "tanpa_packing"
        ? "Tanpa packing (tidak ada biaya packing tambahan)"
        : `${MOVING_PACKING_LABELS[d.packingOption]} — ${fmtIdr(Number(d.biayaPacking) || 0)}`;
    const msg =
      `Halo ${it.nama}, berikut estimasi *${MOVING_CATEGORY_LABELS[it.kategori]}* (${it.id}):\n` +
      `- Rute: ${it.asal} → ${it.tujuan}\n` +
      `- Total barang: ${it.totalBeratKg} kg & ${it.totalVolumeM3} m³\n` +
      `- Armada: ${d.armadaDipilih} (${d.jumlahRit} rit)\n` +
      `- Angkutan: ${fmtIdr((Number(d.jumlahRit) || 1) * (Number(d.tarifPerRit) || 0))}\n` +
      `- Tenaga angkat (${d.jumlahTenaga} org): ${fmtIdr(Number(d.biayaTenaga) || 0)}\n` +
      `- Tol & parkir: ${fmtIdr(Number(d.biayaTolParkir) || 0)}\n` +
      `- Packing: ${packingTxt}\n` +
      `*Total Estimasi: ${total > 0 ? fmtIdr(total) : "Menunggu konfirmasi mitra angkutan"}*\n` +
      `Harga & jadwal dikonfirmasi sebelum booking. Terima kasih — SOLAP Moving.`;
    return `https://wa.me/${wa}?text=${encodeURIComponent(msg)}`;
  }

  const totalReq = movingSummary?.totalRequests || 0;
  const activeCheck = (movingSummary?.baruCount || 0) + (movingSummary?.cekArmadaCount || 0);
  const dealDone = (movingSummary?.dealCount || 0) + (movingSummary?.selesaiCount || 0);
  const totalEst = movingSummary?.totalEstimasiNilai || 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* KPI Cards */}
      <div className="solap-cmp-kpi-grid">
        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">Total Permintaan Pindahan</span>
            <span className={`solap-cmp-status ${totalReq > 0 ? "solap-cmp-status-ok" : "solap-cmp-status-empty"}`}>
              {totalReq > 0 ? "ADA DATA" : "BELUM ADA DATA"}
            </span>
          </div>
          <div className={`solap-cmp-kpi-val ${totalReq === 0 ? "solap-cmp-kpi-val-empty" : ""}`}>
            {totalReq > 0 ? `${totalReq} Permintaan` : "BELUM ADA DATA"}
          </div>
          <div className="solap-cmp-kpi-meta">
            Rumah: {movingSummary?.categoryCounts.rumah || 0} &bull; Kos:{" "}
            {movingSummary?.categoryCounts.kos || 0} &bull; Kantor:{" "}
            {movingSummary?.categoryCounts.kantor || 0}
          </div>
        </div>

        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">Baru / Cek Armada</span>
            <Truck size={15} color={activeCheck > 0 ? "#d97706" : "#64748b"} />
          </div>
          <div className={`solap-cmp-kpi-val ${totalReq === 0 ? "solap-cmp-kpi-val-empty" : ""}`}>
            {totalReq > 0 ? `${activeCheck} Antrian` : "BELUM ADA DATA"}
          </div>
          <div className="solap-cmp-kpi-meta">
            Baru: {movingSummary?.baruCount || 0} &bull; Cek Armada:{" "}
            {movingSummary?.cekArmadaCount || 0}
          </div>
        </div>

        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">Deal / Selesai</span>
            <Home size={15} color={dealDone > 0 ? "#0d8a45" : "#64748b"} />
          </div>
          <div className={`solap-cmp-kpi-val ${totalReq === 0 ? "solap-cmp-kpi-val-empty" : ""}`}>
            {totalReq > 0 ? `${dealDone} / ${totalReq}` : "BELUM ADA DATA"}
          </div>
          <div className="solap-cmp-kpi-meta">
            Pakai Packing: {movingSummary?.withPackingCount || 0} &bull; Volume:{" "}
            {movingSummary?.totalVolumeM3 || 0} m&sup3;
          </div>
        </div>

        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">Total Estimasi Pindahan</span>
            <span className={`solap-cmp-status ${totalEst > 0 ? "solap-cmp-status-ok" : "solap-cmp-status-empty"}`}>
              {totalEst > 0 ? "ADA DATA" : "BELUM ADA DATA"}
            </span>
          </div>
          <div className={`solap-cmp-kpi-val ${totalEst === 0 ? "solap-cmp-kpi-val-empty" : ""}`}>
            {totalEst > 0 ? fmtIdr(totalEst) : "BELUM ADA DATA"}
          </div>
          <div className="solap-cmp-kpi-meta">
            Angkutan + Tenaga + Tol/Parkir + Packing opsional
          </div>
        </div>
      </div>

      {/* Interactive Volume & Truck Calculator (Matches Official Poster Example) */}
      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <div>
            <h3 className="solap-cmp-card-title">
              <Calculator size={17} />
              Kalkulator Daftar Barang, Volume (m&sup3;) &amp; Cek Mobil Pindahan
            </h3>
            <div style={{ fontSize: 12, color: "#526a82", marginTop: 3 }}>
              Ukuran luar barang atau kemasan. Default berisi contoh resmi poster (Sofa + Kardus = 55 kg &amp; 1,472 m&sup3;).
            </div>
          </div>
          <button
            type="button"
            className="solap-cmp-btn"
            onClick={() =>
              setCalcRows((prev) => [
                ...prev,
                {
                  id: `r${Date.now()}`,
                  nama: "",
                  jumlah: "1",
                  p: "50",
                  l: "50",
                  t: "50",
                  berat: "10",
                },
              ])
            }
          >
            <Plus size={14} />
            Tambah Barang
          </button>
        </div>

        <div className="solap-cmp-table-wrap">
          <table className="solap-cmp-table">
            <thead>
              <tr>
                <th>Barang</th>
                <th>Jml</th>
                <th>P (cm)</th>
                <th>L (cm)</th>
                <th>T (cm)</th>
                <th>Berat/unit (kg)</th>
                <th>Vol. total (m&sup3;)</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {calcSummary.rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <input
                      className="solap-cmp-input"
                      style={{ minWidth: 130, padding: "5px 8px", fontSize: 12 }}
                      value={r.nama}
                      placeholder="Contoh: Lemari"
                      onChange={(e) =>
                        setCalcRows((prev) =>
                          prev.map((x) => (x.id === r.id ? { ...x, nama: e.target.value } : x))
                        )
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={1}
                      className="solap-cmp-input"
                      style={{ width: 64, padding: "5px 6px", fontSize: 12 }}
                      value={r.jumlah}
                      onChange={(e) =>
                        setCalcRows((prev) =>
                          prev.map((x) => (x.id === r.id ? { ...x, jumlah: e.target.value } : x))
                        )
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      className="solap-cmp-input"
                      style={{ width: 72, padding: "5px 6px", fontSize: 12 }}
                      value={r.p}
                      onChange={(e) =>
                        setCalcRows((prev) =>
                          prev.map((x) => (x.id === r.id ? { ...x, p: e.target.value } : x))
                        )
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      className="solap-cmp-input"
                      style={{ width: 72, padding: "5px 6px", fontSize: 12 }}
                      value={r.l}
                      onChange={(e) =>
                        setCalcRows((prev) =>
                          prev.map((x) => (x.id === r.id ? { ...x, l: e.target.value } : x))
                        )
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      className="solap-cmp-input"
                      style={{ width: 72, padding: "5px 6px", fontSize: 12 }}
                      value={r.t}
                      onChange={(e) =>
                        setCalcRows((prev) =>
                          prev.map((x) => (x.id === r.id ? { ...x, t: e.target.value } : x))
                        )
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      className="solap-cmp-input"
                      style={{ width: 82, padding: "5px 6px", fontSize: 12 }}
                      value={r.berat}
                      onChange={(e) =>
                        setCalcRows((prev) =>
                          prev.map((x) => (x.id === r.id ? { ...x, berat: e.target.value } : x))
                        )
                      }
                    />
                  </td>
                  <td style={{ fontWeight: 700, color: "#0b4a78" }}>
                    {r.volM3.toFixed(3).replace(".", ",")} m&sup3;
                  </td>
                  <td>
                    {calcRows.length > 1 ? (
                      <button
                        type="button"
                        className="solap-cmp-btn solap-cmp-btn-danger"
                        onClick={() => setCalcRows((prev) => prev.filter((x) => x.id !== r.id))}
                      >
                        <Trash2 size={13} />
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div
          style={{
            marginTop: 12,
            padding: "12px 14px",
            borderRadius: 12,
            background: "#eef6fd",
            border: "1px solid #bdd6ec",
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
          }}
        >
          <div style={{ fontSize: 13.5, fontWeight: 800, color: "#072947" }}>
            Total: {calcSummary.totalKg} kg &bull; {calcSummary.totalM3.toFixed(3).replace(".", ",")} m&sup3; ({calcSummary.totalQty} unit)
          </div>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: "#0b5d94" }}>
            Rekomendasi Armada: {calcSummary.fleet}
          </div>
        </div>
      </div>

      {/* Main Moving Requests Queue */}
      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <div>
            <h3 className="solap-cmp-card-title">
              <Home size={17} />
              Daftar Permintaan Estimasi Pindahan (Rumah, Kos &amp; Kantor)
            </h3>
            <div style={{ fontSize: 12, color: "#526a82", marginTop: 3 }}>
              Masuk otomatis dari form website publik maupun input manual admin.{" "}
              <strong>Tanpa packing, tidak ada biaya packing tambahan.</strong>
            </div>
          </div>
          <div className="solap-cmp-actions">
            <button
              type="button"
              className="solap-cmp-btn solap-cmp-btn-primary"
              onClick={() => setShowAddForm((v) => !v)}
            >
              <Plus size={14} />
              {showAddForm ? "Tutup Form" : "Tambah Permintaan"}
            </button>
            <button type="button" className="solap-cmp-btn" onClick={handleExportExcel}>
              <Download size={14} />
              Unduh Excel Pindahan
            </button>
          </div>
        </div>

        {showAddForm ? (
          <form
            onSubmit={handleCreateManual}
            style={{
              marginBottom: 14,
              padding: 14,
              borderRadius: 12,
              background: "#f4f8fc",
              border: "1px solid #d5e4f2",
            }}
          >
            <div className="solap-cmp-form-grid">
              <div className="solap-cmp-field">
                <label>Kategori</label>
                <select
                  className="solap-cmp-select"
                  value={newForm.kategori}
                  onChange={(e) => setNewForm({ ...newForm, kategori: e.target.value as MovingCategory })}
                >
                  <option value="rumah">Pindahan Rumah</option>
                  <option value="kos">Pindahan Kos</option>
                  <option value="kantor">Pindahan Kantor</option>
                </select>
              </div>
              <div className="solap-cmp-field">
                <label>Nama Customer *</label>
                <input
                  required
                  className="solap-cmp-input"
                  value={newForm.nama}
                  onChange={(e) => setNewForm({ ...newForm, nama: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>No. WhatsApp / HP</label>
                <input
                  className="solap-cmp-input"
                  value={newForm.hp}
                  onChange={(e) => setNewForm({ ...newForm, hp: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Asal (dari Jabotabek)</label>
                <input
                  className="solap-cmp-input"
                  value={newForm.asal}
                  onChange={(e) => setNewForm({ ...newForm, asal: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Tujuan *</label>
                <input
                  required
                  className="solap-cmp-input"
                  value={newForm.tujuan}
                  onChange={(e) => setNewForm({ ...newForm, tujuan: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Tanggal Rencana</label>
                <input
                  type="date"
                  className="solap-cmp-input"
                  value={newForm.tanggalRencana}
                  onChange={(e) => setNewForm({ ...newForm, tanggalRencana: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Lantai / Lift / Akses</label>
                <input
                  className="solap-cmp-input"
                  placeholder="Contoh: Lantai 3, ada lift barang"
                  value={newForm.infoAkses}
                  onChange={(e) => setNewForm({ ...newForm, infoAkses: e.target.value })}
                />
              </div>
              <div className="solap-cmp-field">
                <label>Opsi Packing</label>
                <select
                  className="solap-cmp-select"
                  value={newForm.packingOption}
                  onChange={(e) =>
                    setNewForm({ ...newForm, packingOption: e.target.value as MovingPackingOption })
                  }
                >
                  <option value="tanpa_packing">Tanpa Packing (Rp 0)</option>
                  <option value="kardus">Packing Kardus</option>
                  <option value="kayu">Packing Peti Kayu</option>
                  <option value="kombinasi">Kombinasi Kardus &amp; Kayu</option>
                </select>
              </div>
            </div>
            <div style={{ marginTop: 10, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <span style={{ fontSize: 11.5, color: "#526a82" }}>
                Daftar barang otomatis diambil dari kalkulator di atas ({calcSummary.totalQty} unit, {calcSummary.totalKg} kg, {calcSummary.totalM3} m&sup3;).
              </span>
              <button type="submit" className="solap-cmp-btn solap-cmp-btn-green" disabled={busyAdd}>
                <Save size={14} />
                {busyAdd ? "Menyimpan..." : "Simpan Permintaan"}
              </button>
            </div>
          </form>
        ) : null}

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
              { id: "baru", label: `Baru (${movingSummary?.baruCount || 0})` },
              { id: "cek_armada", label: `Cek Armada (${movingSummary?.cekArmadaCount || 0})` },
              { id: "penawaran_dikirim", label: `Penawaran (${movingSummary?.penawaranCount || 0})` },
              { id: "deal", label: `Deal (${movingSummary?.dealCount || 0})` },
              { id: "selesai", label: `Selesai (${movingSummary?.selesaiCount || 0})` },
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
            style={{ maxWidth: 240 }}
            placeholder="Cari kode, nama, rute..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {filteredItems.length === 0 ? (
          <div className="solap-cmp-empty">
            {items.length === 0
              ? "BELUM ADA DATA permintaan pindahan. Permintaan dari form website publik atau tombol Tambah Permintaan otomatis muncul di sini."
              : "Tidak ada data pindahan yang cocok dengan filter."}
          </div>
        ) : (
          <div className="solap-cmp-table-wrap">
            <table className="solap-cmp-table">
              <thead>
                <tr>
                  <th>Kode / Pelanggan</th>
                  <th>Daftar Barang &amp; Akses</th>
                  <th>Armada, Rit &amp; Status</th>
                  <th>Rincian Biaya (Rp)</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((it) => {
                  const d = getDraft(it);
                  const total = draftTotal(d);
                  const waHref = buildWaLink(it, d);
                  const isSaving = savingId === it.id;
                  return (
                    <tr key={it.id}>
                      <td style={{ minWidth: 165 }}>
                        <strong>{it.id}</strong>
                        <div style={{ fontSize: 11, color: "#0b5d94", fontWeight: 700 }}>
                          {MOVING_CATEGORY_LABELS[it.kategori]}
                        </div>
                        <div style={{ fontWeight: 700, marginTop: 2 }}>{it.nama}</div>
                        <div style={{ fontSize: 11, color: "#526a82" }}>{it.hp || "-"}</div>
                        <div style={{ fontSize: 11, color: "#526a82", marginTop: 2 }}>
                          {it.asal} → {it.tujuan}
                        </div>
                        {it.tanggalRencana ? (
                          <div style={{ fontSize: 10.5, color: "#475569" }}>Tgl: {it.tanggalRencana}</div>
                        ) : null}
                      </td>
                      <td style={{ minWidth: 190 }}>
                        <div style={{ fontWeight: 800, color: "#072947", fontSize: 12 }}>
                          {it.totalBeratKg} kg &bull; {it.totalVolumeM3.toFixed(3).replace(".", ",")} m&sup3;
                        </div>
                        <div style={{ fontSize: 11, color: "#526a82", marginTop: 2 }}>
                          {it.items.length > 0
                            ? it.items
                                .slice(0, 4)
                                .map((x) => `${x.nama} (${x.jumlah}x)`)
                                .join(", ") + (it.items.length > 4 ? ` +${it.items.length - 4}` : "")
                            : "Daftar barang belum dirinci"}
                        </div>
                        <div style={{ fontSize: 11, color: "#334155", marginTop: 3 }}>
                          Akses: {it.infoAkses || "-"}
                        </div>
                        {it.infoFoto ? (
                          <div style={{ fontSize: 11, color: "#0b5d94", marginTop: 2 }}>
                            Foto: {it.infoFoto}
                          </div>
                        ) : null}
                      </td>
                      <td style={{ minWidth: 205 }}>
                        <select
                          className="solap-cmp-input"
                          style={{ padding: "5px 8px", fontSize: 11.5, marginBottom: 6 }}
                          value={d.status}
                          onChange={(e) => setDraftField(it, { status: e.target.value as MovingStatus })}
                        >
                          {Object.entries(MOVING_STATUS_LABELS).map(([k, lbl]) => (
                            <option key={k} value={k}>
                              {lbl}
                            </option>
                          ))}
                        </select>
                        <select
                          className="solap-cmp-input"
                          style={{ padding: "5px 8px", fontSize: 11.5, marginBottom: 6 }}
                          value={d.armadaDipilih}
                          onChange={(e) => setDraftField(it, { armadaDipilih: e.target.value })}
                        >
                          {!FLEET_OPTIONS.includes(d.armadaDipilih) ? (
                            <option value={d.armadaDipilih}>{d.armadaDipilih}</option>
                          ) : null}
                          {FLEET_OPTIONS.map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                        <select
                          className="solap-cmp-input"
                          style={{ padding: "5px 8px", fontSize: 11.5 }}
                          value={d.packingOption}
                          onChange={(e) =>
                            setDraftField(it, { packingOption: e.target.value as MovingPackingOption })
                          }
                        >
                          {Object.entries(MOVING_PACKING_LABELS).map(([k, lbl]) => (
                            <option key={k} value={k}>
                              {lbl}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td style={{ minWidth: 215 }}>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5, fontSize: 11 }}>
                          <label>
                            Rit
                            <input
                              type="number"
                              min={1}
                              className="solap-cmp-input"
                              style={{ padding: "4px 6px", fontSize: 11.5 }}
                              value={d.jumlahRit}
                              onChange={(e) => setDraftField(it, { jumlahRit: e.target.value })}
                            />
                          </label>
                          <label>
                            Tarif/Rit
                            <input
                              type="number"
                              min={0}
                              className="solap-cmp-input"
                              style={{ padding: "4px 6px", fontSize: 11.5 }}
                              value={d.tarifPerRit}
                              onChange={(e) => setDraftField(it, { tarifPerRit: e.target.value })}
                            />
                          </label>
                          <label>
                            Tenaga (org)
                            <input
                              type="number"
                              min={0}
                              className="solap-cmp-input"
                              style={{ padding: "4px 6px", fontSize: 11.5 }}
                              value={d.jumlahTenaga}
                              onChange={(e) => setDraftField(it, { jumlahTenaga: e.target.value })}
                            />
                          </label>
                          <label>
                            Biaya Tenaga
                            <input
                              type="number"
                              min={0}
                              className="solap-cmp-input"
                              style={{ padding: "4px 6px", fontSize: 11.5 }}
                              value={d.biayaTenaga}
                              onChange={(e) => setDraftField(it, { biayaTenaga: e.target.value })}
                            />
                          </label>
                          <label>
                            Tol &amp; Parkir
                            <input
                              type="number"
                              min={0}
                              className="solap-cmp-input"
                              style={{ padding: "4px 6px", fontSize: 11.5 }}
                              value={d.biayaTolParkir}
                              onChange={(e) => setDraftField(it, { biayaTolParkir: e.target.value })}
                            />
                          </label>
                          <label>
                            Packing
                            <input
                              type="number"
                              min={0}
                              disabled={d.packingOption === "tanpa_packing"}
                              className="solap-cmp-input"
                              style={{ padding: "4px 6px", fontSize: 11.5 }}
                              value={d.packingOption === "tanpa_packing" ? "0" : d.biayaPacking}
                              onChange={(e) => setDraftField(it, { biayaPacking: e.target.value })}
                            />
                          </label>
                        </div>
                        <div style={{ marginTop: 6, fontSize: 12, fontWeight: 800, color: "#0b4a78" }}>
                          Total: {fmtIdr(total)}
                        </div>
                      </td>
                      <td style={{ minWidth: 132 }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                          <button
                            type="button"
                            className="solap-cmp-btn solap-cmp-btn-primary"
                            disabled={isSaving}
                            onClick={() => handleSaveRow(it)}
                          >
                            <Save size={13} />
                            {isSaving ? "..." : "Simpan"}
                          </button>
                          <button
                            type="button"
                            className="solap-cmp-btn"
                            onClick={() => openPrintCenter(fromMovingRecord(it), "MOVING", "A4")}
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
                          <button
                            type="button"
                            className="solap-cmp-btn"
                            disabled={isSaving}
                            onClick={() => handlePushToCrmLead(it)}
                          >
                            <UserPlus size={13} />
                            Ke CRM
                          </button>
                          <button
                            type="button"
                            className="solap-cmp-btn solap-cmp-btn-danger"
                            disabled={isSaving}
                            onClick={() => handleDeleteRow(it)}
                          >
                            <Trash2 size={13} />
                            Hapus
                          </button>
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
    </div>
  );
}
