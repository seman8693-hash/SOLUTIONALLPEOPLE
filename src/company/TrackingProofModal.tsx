import React, { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  Camera,
  Video,
  CheckCircle2,
  Clock,
  MapPin,
  Upload,
  X,
  Truck,
  PackageCheck,
  Navigation,
  ExternalLink,
  Save,
  Trash2,
  ZoomIn,
  ShieldCheck,
} from "lucide-react";

export type ProofStageKey =
  | "diterima_gudang"
  | "berangkat"
  | "perjalanan"
  | "diterima_cust";

export interface ProofMilestone {
  stage: ProofStageKey;
  label: string;
  active: boolean;
  tanggal: string; // YYYY-MM-DD
  jam: string; // HH:mm
  lokasi: string;
  catatan: string;
  photoUrl: string; // compressed JPEG data URL (<=800px) OR https:// URL
  videoUrl: string; // https:// URL (YouTube, Google Drive, or MP4/WebM)
  updatedAt: string;
}

export interface ProofStageMeta {
  stage: ProofStageKey;
  label: string;
  shortLabel: string;
  hint: string;
  accent: string;
}

export const TRACKING_STAGES: ProofStageMeta[] = [
  {
    stage: "diterima_gudang",
    label: "Terima Barang (Pickup / Gudang)",
    shortLabel: "Diterima",
    hint: "Foto & video saat barang diterima dari pengirim / masuk gudang.",
    accent: "#0b5d94",
  },
  {
    stage: "berangkat",
    label: "Berangkat / Muat Armada",
    shortLabel: "Berangkat",
    hint: "Dokumentasi saat muat ke truk / keberangkatan armada.",
    accent: "#d97706",
  },
  {
    stage: "perjalanan",
    label: "Dalam Perjalanan / Transit",
    shortLabel: "Perjalanan",
    hint: "Update posisi transit, cek kondisi barang di perjalanan.",
    accent: "#4f46e5",
  },
  {
    stage: "diterima_cust",
    label: "Diterima Customer (POD)",
    shortLabel: "Diterima Cust",
    hint: "Bukti serah terima & kondisi barang sampai di penerima.",
    accent: "#059669",
  },
];

function nowDateStr(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function nowTimeStr(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function sanitizePhotoUrl(raw: unknown): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s.slice(0, 600);
  if (
    /^data:image\/(jpeg|jpg|png|webp);base64,[a-zA-Z0-9+/=]+$/i.test(s) &&
    s.length <= 220000
  ) {
    return s;
  }
  return "";
}

export function sanitizeVideoUrl(raw: unknown): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s.slice(0, 600);
  return "";
}

export function sanitizeMilestones(raw: unknown): ProofMilestone[] {
  const list = Array.isArray(raw) ? raw : [];
  const byStage = new Map<string, any>();
  for (const item of list) {
    if (item && typeof item === "object" && typeof (item as any).stage === "string") {
      byStage.set((item as any).stage, item);
    }
  }
  return TRACKING_STAGES.map((meta) => {
    const src = byStage.get(meta.stage) || {};
    return {
      stage: meta.stage,
      label: meta.label,
      active: Boolean(src.active),
      tanggal: String(src.tanggal || "").slice(0, 20),
      jam: String(src.jam || "").slice(0, 12),
      lokasi: String(src.lokasi || "").slice(0, 140),
      catatan: String(src.catatan || "").slice(0, 260),
      photoUrl: sanitizePhotoUrl(src.photoUrl),
      videoUrl: sanitizeVideoUrl(src.videoUrl),
      updatedAt: String(src.updatedAt || "").slice(0, 40),
    };
  });
}

function getVideoDisplay(url: string): {
  kind: "youtube" | "drive" | "direct" | "link";
  embedUrl?: string;
} {
  const clean = sanitizeVideoUrl(url);
  if (!clean) return { kind: "link" };
  try {
    const u = new URL(clean);
    const host = u.hostname.toLowerCase();
    // YouTube
    if (host.includes("youtube.com")) {
      const v = u.searchParams.get("v");
      if (v && /^[a-zA-Z0-9_-]{6,20}$/.test(v)) {
        return { kind: "youtube", embedUrl: `https://www.youtube.com/embed/${v}` };
      }
      const mShort = u.pathname.match(/\/shorts\/([a-zA-Z0-9_-]{6,20})/);
      if (mShort) {
        return { kind: "youtube", embedUrl: `https://www.youtube.com/embed/${mShort[1]}` };
      }
    }
    if (host === "youtu.be") {
      const id = u.pathname.replace(/^\//, "").split("/")[0];
      if (/^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
        return { kind: "youtube", embedUrl: `https://www.youtube.com/embed/${id}` };
      }
    }
    // Google Drive
    if (host === "drive.google.com") {
      const m = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      if (m) {
        return {
          kind: "drive",
          embedUrl: `https://drive.google.com/file/d/${m[1]}/preview`,
        };
      }
    }
    // Direct MP4 / WebM / MOV
    if (/\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(u.pathname)) {
      return { kind: "direct", embedUrl: clean };
    }
  } catch {
    return { kind: "link" };
  }
  return { kind: "link" };
}

function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Pilih file gambar (JPG, PNG, atau WebP)."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file foto."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Format foto tidak dapat diproses."));
      img.onload = () => {
        const renderAt = (maxW: number, quality: number) => {
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Canvas tidak tersedia di browser.");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          return canvas.toDataURL("image/jpeg", quality);
        };
        try {
          let dataUrl = renderAt(800, 0.72);
          if (dataUrl.length > 180000) dataUrl = renderAt(640, 0.6);
          if (dataUrl.length > 210000) dataUrl = renderAt(520, 0.52);
          if (dataUrl.length > 220000) {
            reject(
              new Error(
                "Foto masih terlalu besar setelah dikompresi. Gunakan foto lain atau link https://."
              )
            );
            return;
          }
          resolve(dataUrl);
        } catch (err: any) {
          reject(err);
        }
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

function collectCodes(record: any): string[] {
  const raw = [
    record?.id,
    record?.noIssued,
    record?.noResi,
    record?.shipmentId,
    record?.bookingId,
    record?.orderId,
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of raw) {
    const clean = String(r || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "_");
    if (clean && clean.length >= 2 && clean.length <= 120 && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function stageIcon(stage: ProofStageKey) {
  switch (stage) {
    case "diterima_gudang":
      return <PackageCheck size={16} />;
    case "berangkat":
      return <Truck size={16} />;
    case "perjalanan":
      return <Navigation size={16} />;
    case "diterima_cust":
      return <CheckCircle2 size={16} />;
  }
}

interface OpenProofRequest {
  kind: "booking" | "shipment";
  record: any;
  onSave?: (milestones: ProofMilestone[]) => void;
}

function ProofEditorModal({
  req,
  onClose,
}: {
  req: OpenProofRequest;
  onClose: () => void;
}) {
  const { record, kind, onSave } = req;
  const [items, setItems] = useState<ProofMilestone[]>(() =>
    sanitizeMilestones(record?.milestones)
  );
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [busyStage, setBusyStage] = useState<string | null>(null);

  const codes = collectCodes(record);
  const displayCode =
    record?.noIssued || record?.noResi || record?.id || "-";

  function updateItem(stage: ProofStageKey, patch: Partial<ProofMilestone>) {
    setItems((prev) =>
      prev.map((it) => {
        if (it.stage !== stage) return it;
        const next: ProofMilestone = { ...it, ...patch };
        if (patch.active && !next.tanggal) next.tanggal = nowDateStr();
        if (patch.active && !next.jam) next.jam = nowTimeStr();
        return next;
      })
    );
  }

  async function handleFilePick(stage: ProofStageKey, file: File | null) {
    if (!file) return;
    setBusyStage(stage);
    setStatusMsg(null);
    try {
      const dataUrl = await compressImageFile(file);
      updateItem(stage, {
        photoUrl: dataUrl,
        active: true,
        tanggal: items.find((i) => i.stage === stage)?.tanggal || nowDateStr(),
        jam: items.find((i) => i.stage === stage)?.jam || nowTimeStr(),
      });
    } catch (err: any) {
      setStatusMsg({
        type: "err",
        text: err?.message || "Gagal mengompresi foto.",
      });
    } finally {
      setBusyStage(null);
    }
  }

  async function handleSave() {
    setSaving(true);
    setStatusMsg(null);
    try {
      const nowIso = new Date().toISOString();
      const cleaned = items.map((it) => ({
        ...it,
        photoUrl: sanitizePhotoUrl(it.photoUrl),
        videoUrl: sanitizeVideoUrl(it.videoUrl),
        updatedAt: it.active ? it.updatedAt || nowIso : it.updatedAt,
      }));
      const totalChars = JSON.stringify(cleaned).length;
      if (totalChars > 850000) {
        throw new Error(
          "Total ukuran foto melebihi batas dokumen cloud (1MB). Kurangi jumlah foto atau gunakan link https://."
        );
      }

      // 1. Update local/private app state (booking or shipment) or booking draft
      if (typeof onSave === "function") {
        onSave(cleaned);
      }

      if (record?.isDraft) {
        setStatusMsg({
          type: "ok",
          text: "Foto & video berhasil disiapkan! Klik Simpan Booking agar otomatis tampil di Tracking Website.",
        });
        setTimeout(() => {
          onClose();
        }, 700);
        return;
      }

      // 2. Publish non-PII tracking proof document to Firestore tracking_public/{code}
      const cloud = (window as any).__SOLAP_CLOUD;
      let cloudSynced = false;
      if (cloud && typeof cloud.savePublicTracking === "function" && codes.length > 0) {
        const res = await cloud.savePublicTracking(codes, {
          status: String(record?.status || "diproses").slice(0, 60),
          originCity: String(record?.asal || record?.pengirimKota || "Tangerang Raya").slice(0, 120),
          destCity: String(record?.tujuan || record?.kabupaten || "-").slice(0, 120),
          moda: String(record?.moda || record?.tipeMuatan || "darat").slice(0, 40),
          koli: Number(record?.koli || 0) || 0,
          weightKg: Number(record?.beratChargeable || record?.beratKg || 0) || 0,
          milestones: cleaned,
        });
        cloudSynced = Boolean(res?.synced);
        if (!cloudSynced && res?.message) {
          setStatusMsg({
            type: "err",
            text: `Tersimpan lokal, namun belum terpublikasi ke Cloud: ${res.message}`,
          });
          setSaving(false);
          return;
        }
      }

      setStatusMsg({
        type: "ok",
        text: cloudSynced
          ? `Berhasil disimpan & dipublikasikan ke Tracking Website untuk kode: ${codes.join(", ")}`
          : "Berhasil disimpan ke data lokal. Login Google CEO untuk publikasi live ke Tracking Website.",
      });
      setTimeout(() => {
        onClose();
      }, 950);
    } catch (err: any) {
      setStatusMsg({
        type: "err",
        text: err?.message || "Gagal menyimpan dokumentasi bukti.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[10050] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-4xl rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] text-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 sm:p-5 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Camera size={18} className="text-teal-400" />
              <h3 className="font-black text-sm sm:text-base uppercase tracking-wider">
                Foto & Video Bukti Pengiriman ({kind === "booking" ? "Booking / Issued" : "Resi"})
              </h3>
            </div>
            <p className="text-[11px] text-slate-300 font-semibold mt-0.5">
              Kode Publik: <span className="font-mono text-white font-black">{displayCode}</span>
              {" · "}
              {record?.asal || "Tangerang Raya"} → {record?.tujuan || "-"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 hover:bg-slate-800 rounded-xl text-slate-300 hover:text-white transition"
            aria-label="Tutup"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 bg-slate-50 flex-1">
          <div className="bg-teal-50 border border-teal-200 rounded-2xl p-3 flex items-start gap-2.5 text-xs text-teal-900">
            <ShieldCheck size={16} className="shrink-0 mt-0.5 text-teal-700" />
            <div>
              <strong>Privasi Aman:</strong> Halaman tracking website publik hanya menampilkan
              tahapan, tanggal, jam, lokasi, catatan, foto, dan video tanpa membocorkan nomor HP,
              email, alamat lengkap, atau harga. Foto otomatis dikompresi (maks 800px) dan video
              menggunakan link https:// (YouTube, Google Drive, atau file MP4).
            </div>
          </div>

          {statusMsg && (
            <div
              className={`rounded-2xl p-3 text-xs font-bold border ${
                statusMsg.type === "ok"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-red-50 border-red-200 text-red-700"
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {TRACKING_STAGES.map((meta) => {
              const item = items.find((i) => i.stage === meta.stage)!;
              return (
                <div
                  key={meta.stage}
                  className={`rounded-2xl border p-4 bg-white transition space-y-3 ${
                    item.active ? "border-teal-500 ring-1 ring-teal-200" : "border-slate-200"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0"
                        style={{ backgroundColor: item.active ? meta.accent : "#94a3b8" }}
                      >
                        {stageIcon(meta.stage)}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-slate-900 leading-tight">
                          {meta.label}
                        </p>
                        <p className="text-[10px] text-slate-500 font-medium leading-tight mt-0.5">
                          {meta.hint}
                        </p>
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-black cursor-pointer shrink-0 select-none">
                      <input
                        type="checkbox"
                        checked={item.active}
                        onChange={(e) => updateItem(meta.stage, { active: e.target.checked })}
                        className="w-4 h-4 accent-teal-700"
                      />
                      <span className={item.active ? "text-teal-800" : "text-slate-400"}>
                        Aktif
                      </span>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                        Tanggal
                      </label>
                      <input
                        type="date"
                        value={item.tanggal}
                        onChange={(e) =>
                          updateItem(meta.stage, {
                            tanggal: e.target.value,
                            active: true,
                          })
                        }
                        className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:border-teal-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                        Jam
                      </label>
                      <input
                        type="time"
                        value={item.jam}
                        onChange={(e) =>
                          updateItem(meta.stage, {
                            jam: e.target.value,
                            active: true,
                          })
                        }
                        className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:border-teal-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                      Lokasi / Pos Checkpoint
                    </label>
                    <input
                      type="text"
                      value={item.lokasi}
                      onChange={(e) =>
                        updateItem(meta.stage, { lokasi: e.target.value, active: true })
                      }
                      placeholder="Contoh: Gudang Tangerang / Tol Cikampek / Lokasi Penerima"
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:border-teal-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                      Catatan Status
                    </label>
                    <textarea
                      rows={2}
                      value={item.catatan}
                      onChange={(e) => updateItem(meta.stage, { catatan: e.target.value })}
                      placeholder="Contoh: Barang diterima lengkap 5 koli kondisi baik."
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-teal-600"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] font-black uppercase text-slate-500 flex items-center gap-1">
                        <Camera size={12} /> Foto Bukti
                      </label>
                      <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-black uppercase cursor-pointer">
                        <Upload size={11} />
                        {busyStage === meta.stage ? "Kompres..." : "Upload Foto"}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            e.target.value = "";
                            handleFilePick(meta.stage, f);
                          }}
                        />
                      </label>
                    </div>
                    <input
                      type="text"
                      value={item.photoUrl.startsWith("data:") ? "" : item.photoUrl}
                      onChange={(e) =>
                        updateItem(meta.stage, {
                          photoUrl: e.target.value,
                          active: e.target.value.trim() ? true : item.active,
                        })
                      }
                      placeholder={
                        item.photoUrl.startsWith("data:")
                          ? "Foto terkompresi sudah terpasang (upload ulang untuk ganti)"
                          : "Atau tempel link foto https://..."
                      }
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-mono focus:outline-none focus:border-teal-600"
                    />
                    {item.photoUrl && (
                      <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                        <img
                          src={item.photoUrl}
                          alt={meta.label}
                          className="w-full h-36 object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => updateItem(meta.stage, { photoUrl: "" })}
                          className="absolute top-2 right-2 p-1.5 rounded-lg bg-red-600 text-white hover:bg-red-700 shadow"
                          title="Hapus foto"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[10px] font-black uppercase text-slate-500 flex items-center gap-1">
                      <Video size={12} /> Link Video (YouTube / Google Drive / MP4)
                    </label>
                    <input
                      type="url"
                      value={item.videoUrl}
                      onChange={(e) =>
                        updateItem(meta.stage, {
                          videoUrl: e.target.value,
                          active: e.target.value.trim() ? true : item.active,
                        })
                      }
                      placeholder="https://drive.google.com/file/d/... atau https://youtu.be/..."
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-mono focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-black uppercase"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-5 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-md"
          >
            <Save size={15} />
            {saving ? "Menyimpan..." : "Simpan & Publikasikan ke Tracking"}
          </button>
        </div>
      </div>
    </div>
  );
}

function TrackingProofTimeline({
  codes,
  fallbackMilestones,
}: {
  codes: string[];
  fallbackMilestones?: unknown;
}) {
  const [milestones, setMilestones] = useState<ProofMilestone[]>(() =>
    sanitizeMilestones(fallbackMilestones)
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [zoomPhoto, setZoomPhoto] = useState<{ url: string; title: string } | null>(null);
  const [playingStage, setPlayingStage] = useState<string | null>(null);

  const codesKey = codes.join("|");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      const localList = sanitizeMilestones(fallbackMilestones);
      setMilestones(localList);
      try {
        const cloud = (window as any).__SOLAP_CLOUD;
        if (cloud && typeof cloud.getPublicTracking === "function" && codes.length > 0) {
          const remote = await cloud.getPublicTracking(codes);
          if (!cancelled && remote && Array.isArray(remote.milestones)) {
            setMilestones(sanitizeMilestones(remote.milestones));
          }
        }
      } catch {
        // Keep fallback milestones silently
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [codesKey]);

  const activeItems = milestones.filter(
    (m) => m.active || m.photoUrl || m.videoUrl || m.lokasi || m.catatan
  );

  if (loading && activeItems.length === 0) {
    return (
      <div className="mt-3 p-3 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-500">
        Memuat dokumentasi foto & video perjalanan...
      </div>
    );
  }

  return (
    <div className="mt-3 pt-3 border-t border-slate-200 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
          <Camera size={13} className="text-teal-700" />
          Dokumentasi Foto, Video & Timeline Pengiriman
        </p>
        <span className="text-[10px] font-bold text-slate-500">
          {activeItems.length} / {TRACKING_STAGES.length} Tahap
        </span>
      </div>

      {activeItems.length === 0 ? (
        <div className="p-3 rounded-xl bg-white border border-dashed border-slate-300 text-[11px] text-slate-500 font-semibold">
          Belum ada dokumentasi foto/video yang diunggah admin untuk nomor ini.
        </div>
      ) : (
        <div className="space-y-2.5">
          {TRACKING_STAGES.map((meta) => {
            const item = milestones.find((m) => m.stage === meta.stage);
            const hasData =
              item &&
              (item.active || item.photoUrl || item.videoUrl || item.lokasi || item.catatan);
            const safePhoto = item ? sanitizePhotoUrl(item.photoUrl) : "";
            const safeVideo = item ? sanitizeVideoUrl(item.videoUrl) : "";
            const vidInfo = safeVideo ? getVideoDisplay(safeVideo) : null;

            return (
              <div
                key={meta.stage}
                className={`rounded-xl border p-3 transition ${
                  hasData
                    ? "bg-white border-teal-200 shadow-xs"
                    : "bg-slate-50/70 border-slate-200 opacity-60"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: hasData ? meta.accent : "#94a3b8" }}
                    >
                      {stageIcon(meta.stage)}
                    </span>
                    <div>
                      <p className="text-xs font-black text-slate-900 leading-tight">
                        {meta.label}
                      </p>
                      {hasData && (item?.tanggal || item?.jam) && (
                        <p className="text-[10px] font-bold text-slate-500 flex items-center gap-1 mt-0.5">
                          <Clock size={10} />
                          <span>
                            {item.tanggal || "-"}
                            {item.jam ? ` • ${item.jam} WIB` : ""}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[9px] font-black uppercase ${
                      hasData
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-200 text-slate-500"
                    }`}
                  >
                    {hasData ? "Tercatat" : "Menunggu"}
                  </span>
                </div>

                {hasData && (item?.lokasi || item?.catatan) && (
                  <div className="mt-2 pl-9 space-y-1 text-[11px] text-slate-700">
                    {item.lokasi && (
                      <p className="font-bold flex items-center gap-1 text-slate-800">
                        <MapPin size={11} className="text-teal-700 shrink-0" />
                        <span>{item.lokasi}</span>
                      </p>
                    )}
                    {item.catatan && (
                      <p className="text-slate-600 leading-snug">{item.catatan}</p>
                    )}
                  </div>
                )}

                {hasData && (safePhoto || safeVideo) && (
                  <div className="mt-2.5 pl-9 flex flex-wrap gap-2 items-start">
                    {safePhoto && (
                      <button
                        type="button"
                        onClick={() =>
                          setZoomPhoto({ url: safePhoto, title: `${meta.label} — ${item?.tanggal || ""}` })
                        }
                        className="group relative rounded-lg overflow-hidden border border-slate-200 w-28 h-20 bg-slate-100 shrink-0"
                        title="Klik untuk memperbesar foto"
                      >
                        <img
                          src={safePhoto}
                          alt={meta.label}
                          className="w-full h-full object-cover group-hover:scale-105 transition"
                        />
                        <span className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition">
                          <ZoomIn size={16} />
                        </span>
                      </button>
                    )}

                    {safeVideo && vidInfo && (
                      <div className="space-y-1.5 min-w-[160px] flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {vidInfo.embedUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setPlayingStage(playingStage === meta.stage ? null : meta.stage)
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-black uppercase"
                            >
                              <Video size={12} />
                              {playingStage === meta.stage ? "Tutup Video" : "Putar Video"}
                            </button>
                          )}
                          <a
                            href={safeVideo}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 text-[10px] font-black uppercase"
                          >
                            <ExternalLink size={11} />
                            Buka Link Video
                          </a>
                        </div>

                        {playingStage === meta.stage && vidInfo.embedUrl && (
                          <div className="rounded-lg overflow-hidden border border-slate-200 bg-black mt-1">
                            {vidInfo.kind === "direct" ? (
                              <video
                                src={vidInfo.embedUrl}
                                controls
                                className="w-full max-h-56"
                              />
                            ) : (
                              <iframe
                                src={vidInfo.embedUrl}
                                title={meta.label}
                                className="w-full h-48 border-0"
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                allowFullScreen
                              />
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {zoomPhoto && (
        <div
          className="fixed inset-0 z-[10100] bg-slate-950/85 flex items-center justify-center p-4"
          onClick={() => setZoomPhoto(null)}
        >
          <div
            className="relative max-w-3xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-3 bg-slate-900 text-white flex items-center justify-between gap-2 text-xs font-black">
              <span>{zoomPhoto.title}</span>
              <button
                type="button"
                onClick={() => setZoomPhoto(null)}
                className="p-1 hover:bg-slate-800 rounded-lg"
              >
                <X size={16} />
              </button>
            </div>
            <img
              src={zoomPhoto.url}
              alt={zoomPhoto.title}
              className="w-full max-h-[78vh] object-contain bg-slate-100"
            />
          </div>
        </div>
      )}
    </div>
  );
}

const timelineRoots = new WeakMap<HTMLElement, Root>();

export function GlobalProofModalHost() {
  const [req, setReq] = useState<OpenProofRequest | null>(null);

  useEffect(() => {
    (window as any).__SOLAP_COMPRESS_IMAGE = compressImageFile;
    (window as any).__SOLAP_OPEN_PROOF = (
      kind: "booking" | "shipment",
      record: any,
      onSave?: (milestones: ProofMilestone[]) => void
    ) => {
      if (!record) return;
      setReq({ kind, record, onSave });
    };

    (window as any).__SOLAP_RENDER_PROOF_TIMELINE = (
      el: HTMLElement | null,
      codes: string[] | string,
      fallbackMilestones?: unknown
    ) => {
      if (!el) return;
      const list = (Array.isArray(codes) ? codes : [codes])
        .map((c) => String(c || "").trim().toUpperCase())
        .filter(Boolean);
      let root = timelineRoots.get(el);
      if (!root) {
        root = createRoot(el);
        timelineRoots.set(el, root);
      }
      root.render(
        <TrackingProofTimeline
          codes={list}
          fallbackMilestones={fallbackMilestones}
        />
      );
    };

    return () => {
      delete (window as any).__SOLAP_COMPRESS_IMAGE;
      delete (window as any).__SOLAP_OPEN_PROOF;
      delete (window as any).__SOLAP_RENDER_PROOF_TIMELINE;
    };
  }, []);

  if (!req) return null;
  return <ProofEditorModal req={req} onClose={() => setReq(null)} />;
}
