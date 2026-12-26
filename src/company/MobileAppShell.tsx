import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Box,
  Building2,
  Calculator,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Edit3,
  ExternalLink,
  Home,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Sliders,
  Tag,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import {
  buildPackingMetadataPatch,
  calcWoodPackingEstimate,
  detectPackingFromRecord,
  PACKING_STATUS_LABELS,
  PACKING_TYPE_LABELS,
  type PackingRateTier,
  type PackingStatus,
  type PackingType,
} from "../../server/packing-engine";
import { openCompanyProfileModal } from "./CompanyProfileModal";
import { addWatchedTrackingCode, getUnreadNotificationCount } from "./push-notifications";
import { openNotificationCenterModal } from "./NotificationCenterModal";

type AppTab = "beranda" | "pesanan" | "tracking" | "history";
type CalcMode = "ltl" | "ftl";
type ModaDiv = "darat" | "laut" | "udara5000" | "udara6000";
type TimelineFilter = "all" | "done" | "media";
type AnomalyDecision = "hold" | "note" | "continue" | null;

interface CloudState {
  ready?: boolean;
  signedIn?: boolean;
  isAdmin?: boolean;
  email?: string;
  displayName?: string;
}

interface FtlFleet {
  id: string;
  nama: string;
  panjangCm: number;
  lebarCm: number;
  tinggiCm: number;
  kapasitasM3: number;
  kapasitasKg: number;
  hargaDasar: number;
  estimasiRute: string;
  active?: boolean;
}

interface FtlRoute {
  id: string;
  asal: string;
  tujuan: string;
  kabupaten?: string;
  armadaId: string;
  harga: number;
  biayaMultiDrop?: number;
  estimasiHari?: string;
  catatan?: string;
  active?: boolean;
}

interface FtlPromo {
  id: string;
  label: string;
  tipeDiskon: "persen" | "nominal";
  nilaiDiskon: number;
  armadaId?: string;
  minM3?: number;
  startDate?: string;
  endDate?: string;
  catatan?: string;
  active?: boolean;
}

interface FtlConfig {
  title?: string;
  subtitle?: string;
  enabled?: boolean;
  multiDropFee?: number;
  fleets: FtlFleet[];
  routes: FtlRoute[];
  promos: FtlPromo[];
}

interface MediaItem {
  id: string;
  type: "image" | "video";
  stage: string;
  label: string;
  time: string;
  duration?: string;
  src: string;
  videoUrl?: string;
  note?: string;
}

interface AuditEntry {
  time: string;
  text: string;
}

interface PromoCardItem {
  id: string;
  badge: string;
  color: "green" | "gold" | "orange" | "blue";
  moda: string;
  asal: string;
  tujuan: string;
  harga: number;
  satuan: string;
  estimasi: string;
  catatan: string;
  tipe: "promo" | "bundling";
  paketDetail?: string;
  isFtl?: boolean;
  armadaId?: string;
  discountLabel?: string;
}

interface PromoBannerCfg {
  title?: string;
  subtitle?: string;
  items?: any[];
  eventBanner?: {
    enabled?: boolean;
    label?: string;
    subtitle?: string;
    startDate?: string;
    endDate?: string;
  };
}

const DEFAULT_FTL_FLEETS: FtlFleet[] = [
  { id: "FTL-BV", nama: "Blind Van", panjangCm: 240, lebarCm: 140, tinggiCm: 120, kapasitasM3: 4.03, kapasitasKg: 800, hargaDasar: 0, estimasiRute: "Jabodetabek / Dalam Kota", active: true },
  { id: "FTL-PU", nama: "Pickup Box / Bak", panjangCm: 240, lebarCm: 160, tinggiCm: 120, kapasitasM3: 4.61, kapasitasKg: 1000, hargaDasar: 0, estimasiRute: "Jabodetabek / Antar Kota", active: true },
  { id: "FTL-CDE", nama: "CDE / Engkel Box", panjangCm: 310, lebarCm: 170, tinggiCm: 170, kapasitasM3: 8.96, kapasitasKg: 2000, hargaDasar: 0, estimasiRute: "Jawa & Bali", active: true },
  { id: "FTL-CDE-BAK", nama: "CDE / Engkel Bak Terbuka", panjangCm: 310, lebarCm: 170, tinggiCm: 120, kapasitasM3: 6.32, kapasitasKg: 2000, hargaDasar: 0, estimasiRute: "Jawa & Bali (Terbuka)", active: true },
  { id: "FTL-CDD", nama: "CDD / Double Box", panjangCm: 420, lebarCm: 190, tinggiCm: 190, kapasitasM3: 15.16, kapasitasKg: 4000, hargaDasar: 0, estimasiRute: "Jawa, Bali & Sumatera", active: true },
  { id: "FTL-FUSO", nama: "Fuso Box / Bak", panjangCm: 600, lebarCm: 230, tinggiCm: 220, kapasitasM3: 30.36, kapasitasKg: 8000, hargaDasar: 0, estimasiRute: "Lintas Provinsi", active: true },
  { id: "FTL-TRN", nama: "Tronton Box", panjangCm: 750, lebarCm: 240, tinggiCm: 230, kapasitasM3: 41.4, kapasitasKg: 15000, hargaDasar: 0, estimasiRute: "Lintas Pulau / Proyek", active: true },
  { id: "FTL-WBX", nama: "Wingbox", panjangCm: 940, lebarCm: 240, tinggiCm: 240, kapasitasM3: 54.14, kapasitasKg: 20000, hargaDasar: 0, estimasiRute: "Distribusi Besar / Pabrik", active: true },
];

const STAGES_8 = [
  { name: "Pickup", desc: "Armada ditugaskan & dokumentasi foto/video pickup dimulai.", defaultMedia: true },
  { name: "Barang", desc: "Verifikasi fisik muatan, label resi, dan kondisi kemasan.", defaultMedia: true },
  { name: "Di Terima", desc: "Serah terima koli, berat aktual & dimensi/volume terukur.", defaultMedia: false },
  { name: "Gudang", desc: "Check-in Gudang Utama & pemeriksaan selisih koli/berat.", defaultMedia: true },
  { name: "Perjalanan", desc: "Transit antar-gudang menuju kota / hub cabang tujuan.", defaultMedia: false },
  { name: "Gudang Cabang", desc: "Check-in Gudang Cabang & sortir rute pengantaran akhir.", defaultMedia: false },
  { name: "Perjalanan", desc: "Pengantaran langsung menuju alamat penerima akhir.", defaultMedia: false },
  { name: "Barang Di Terima Cust", desc: "Konfirmasi POD (Proof of Delivery) & tanda terima pelanggan.", defaultMedia: true },
];

function detectMobileOrInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
      document.referrer.startsWith("android-app://");
    const smallViewport = window.innerWidth < 768;
    const tabletOrPhoneStandalone = standalone && window.innerWidth < 1024;
    return smallViewport || tabletOrPhoneStandalone;
  } catch {
    return false;
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const PACKING_GUIDE_5: Array<{ type: PackingType; title: string; desc: string }> = [
  {
    type: "kardus",
    title: "Packing Kardus",
    desc: "Untuk barang umum, perlengkapan rumah, pakaian, dokumen, dan produk kemasan pabrik agar rapi serta terlindung dari debu.",
  },
  {
    type: "bubble",
    title: "Bubble Wrap",
    desc: "Lapisan gelembung udara peredam benturan untuk barang pecah belah, kaca, keramik, aksesori, dan elektronik.",
  },
  {
    type: "kayu",
    title: "Packing Kayu",
    desc: "Rangka peti/palang kayu kuat untuk TV, monitor, elektronik besar, mesin, barang rapuh, dan muatan berat.",
  },
  {
    type: "stretch",
    title: "Stretch Film",
    desc: "Plastik lilit elastis untuk menyatukan beberapa koli agar tidak tercecer sekaligus menahan debu dan cipratan air ringan.",
  },
  {
    type: "pallet",
    title: "Packing Pallet",
    desc: "Tatakan kayu/plastik untuk banyak koli dan muatan usaha agar aman ditumpuk dan mudah diangkat forklift.",
  },
];

const PACKING_MUST_RULES = [
  { title: "Elektronik & Layar", req: "WAJIB", rec: "Bubble Wrap + Packing Kayu", items: "TV LED/LCD, monitor, PC, laptop, printer, AC, kulkas, mesin cuci." },
  { title: "Barang Pecah Belah & Kaca", req: "WAJIB", rec: "Bubble Wrap Tebal + Kardus + Packing Kayu", items: "Gelas, piring, keramik, guci, cermin, etalase, akuarium." },
  { title: "Mesin, Sparepart & Berat ≥100kg", req: "WAJIB", rec: "Packing Kayu / Pallet + Strapping", items: "Mesin industri, genset, kompresor, panel, sparepart berat." },
  { title: "Cairan, Kimia & Botol", req: "WAJIB", rec: "Segel Anti Bocor + Bubble Wrap + Kardus", items: "Cat, oli, parfum, sirup, bahan kimia, kemasan jerigen/drum." },
  { title: "Furnitur & Banyak Koli (≥5 Koli)", req: "DISARANKAN", rec: "Stretch Film + Kardus / Pallet", items: "Sofa, lemari, meja, karton grosir, muatan distributor." },
];

function readFtlConfig(): FtlConfig {
  const saved = readJson<Partial<FtlConfig> | null>("sap_ftl_config_v1", null);
  const fleets =
    Array.isArray(saved?.fleets) && saved.fleets.length > 0
      ? saved.fleets.filter((f) => f && f.active !== false)
      : DEFAULT_FTL_FLEETS;
  return {
    title: saved?.title || "Kalkulator FTL (Full Truck Load) & Kubikasi",
    subtitle: saved?.subtitle || "Rekomendasi armada otomatis & tarif rute.",
    enabled: saved?.enabled !== false,
    multiDropFee: Number(saved?.multiDropFee) || 0,
    fleets,
    routes: Array.isArray(saved?.routes) ? saved.routes.filter((r) => r && r.active !== false) : [],
    promos: Array.isArray(saved?.promos) ? saved.promos.filter((p) => p && p.active !== false) : [],
  };
}

function readPromoConfig(includeInactive = false): PromoBannerCfg & { ctaText?: string; contactText?: string } {
  const saved = readJson<any>("sap_promo_banner_v1", null);
  const rawItems = Array.isArray(saved?.items) ? saved.items : [];
  return {
    title: saved?.title || "Kirim Paket Lebih Hemat, Lebih Cepat",
    subtitle: saved?.subtitle || "",
    ctaText: saved?.ctaText || "Pesan Sekarang",
    contactText: saved?.contactText || "Hubungi kami untuk penawaran terbaik",
    items: includeInactive ? rawItems.filter(Boolean) : rawItems.filter((x: any) => x && x.active !== false),
    eventBanner: saved?.eventBanner || undefined,
  };
}

function formatRp(n: number): string {
  return "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
}

function nowWib(): string {
  try {
    return new Date().toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return new Date().toTimeString().slice(0, 5);
  }
}

function makePlaceholderSvg(label: string, sub: string, color: string, isVideo: boolean): string {
  const safeLabel = String(label || "").replace(/[<>&"']/g, "");
  const safeSub = String(sub || "").replace(/[<>&"']/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0B1D34"/><stop offset="100%" stop-color="#13335A"/></linearGradient></defs>
    <rect width="480" height="320" fill="url(#g)"/>
    <rect x="24" y="24" width="432" height="272" rx="20" fill="none" stroke="${color}" stroke-opacity="0.55" stroke-width="3" stroke-dasharray="${isVideo ? "10 8" : "0"}"/>
    <circle cx="240" cy="128" r="34" fill="${color}" fill-opacity="0.22"/>
    <text x="240" y="138" text-anchor="middle" fill="${color}" font-family="Inter,sans-serif" font-size="24" font-weight="800">${isVideo ? "▶" : "📷"}</text>
    <text x="240" y="204" text-anchor="middle" fill="#FFFFFF" font-family="Inter,sans-serif" font-size="20" font-weight="800">${safeLabel}</text>
    <text x="240" y="236" text-anchor="middle" fill="#CBD5E1" font-family="Inter,sans-serif" font-size="14">${safeSub}</text>
  </svg>`;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function inferStageIndexFromRecord(rec: any): number {
  if (typeof rec?.stageIndex === "number" && rec.stageIndex >= 0 && rec.stageIndex <= 7) {
    return rec.stageIndex;
  }
  const st = String(rec?.trackingStatus || rec?.status || "").toLowerCase();
  if (st === "delivered" || st === "sampai" || st === "telah sampai" || st === "selesai") return 7;
  if (st === "antar" || st === "pengantaran") return 6;
  if (st === "gudang_cabang" || st === "cabang") return 5;
  if (st === "perjalanan" || st === "dalam perjalanan" || st === "transit") return 4;
  if (st === "berangkat" || st === "muat armada" || st === "confirmed" || st === "issued") return 3;
  if (st === "diterima" || st === "di_terima") return 2;
  if (st === "barang") return 1;
  return 0;
}

function mapStageIndexToLegacyStatus(idx: number, anomalyDecision?: AnomalyDecision): string {
  if (anomalyDecision === "hold" && idx === 3) return "kendala";
  if (idx >= 7) return "Telah Sampai";
  if (idx >= 4) return "perjalanan";
  if (idx >= 2) return "berangkat";
  return "diproses";
}

function buildFourMilestonesFrom8Stage(
  item: any,
  stageIndex: number,
  mediaItems: MediaItem[],
  podData?: { receiver?: string; note?: string; time?: string; photoUrl?: string } | null
): any[] {
  const existing = Array.isArray(item?.milestones) ? item.milestones : [];
  const today = new Date().toISOString().slice(0, 10);
  const hm = nowWib();
  const findMedia = (stages: string[]) => {
    const img = mediaItems.find((m) => stages.includes(m.stage) && m.type === "image");
    const vid = mediaItems.find((m) => stages.includes(m.stage) && m.type === "video");
    return { photoUrl: img?.src || "", videoUrl: vid?.videoUrl || "" };
  };

  const m0 = findMedia(["Pickup", "Barang", "Di Terima", "Gudang"]);
  const m1 = findMedia(["Gudang", "Perjalanan"]);
  const m2 = findMedia(["Gudang Cabang", "Perjalanan"]);
  const m3 = findMedia(["Barang Di Terima Cust"]);

  const prevByStage = (key: string) => existing.find((x: any) => x?.stage === key) || {};

  return [
    {
      stage: "diterima_gudang",
      label: "Pickup & Terima Gudang",
      active: stageIndex >= 0,
      tanggal: prevByStage("diterima_gudang").tanggal || today,
      jam: prevByStage("diterima_gudang").jam || hm,
      lokasi: item.asal || "Hub Pasar Kemis, Tangerang",
      catatan: `${item.koli || 1} Koli • ${item.beratKg || 0} kg (${(item.volumeM3 || 0).toFixed(3)} m³)`,
      photoUrl: m0.photoUrl || prevByStage("diterima_gudang").photoUrl || "",
      videoUrl: m0.videoUrl || prevByStage("diterima_gudang").videoUrl || "",
      updatedAt: new Date().toISOString(),
    },
    {
      stage: "berangkat",
      label: "Verifikasi & Berangkat",
      active: stageIndex >= 3,
      tanggal: stageIndex >= 3 ? prevByStage("berangkat").tanggal || today : "",
      jam: stageIndex >= 3 ? prevByStage("berangkat").jam || hm : "",
      lokasi: item.asal || "Gudang Utama",
      catatan: item.armadaNama ? `Armada: ${item.armadaNama}` : "Muatan terverifikasi & siap transit",
      photoUrl: m1.photoUrl || prevByStage("berangkat").photoUrl || "",
      videoUrl: m1.videoUrl || prevByStage("berangkat").videoUrl || "",
      updatedAt: new Date().toISOString(),
    },
    {
      stage: "perjalanan",
      label: "Perjalanan & Gudang Cabang",
      active: stageIndex >= 4,
      tanggal: stageIndex >= 4 ? prevByStage("perjalanan").tanggal || today : "",
      jam: stageIndex >= 4 ? prevByStage("perjalanan").jam || hm : "",
      lokasi: stageIndex >= 5 ? `Cabang ${item.tujuan || "Tujuan"}` : "Dalam Transit",
      catatan: stageIndex >= 6 ? "Sedang menuju penerima akhir" : "Transit antar-gudang",
      photoUrl: m2.photoUrl || prevByStage("perjalanan").photoUrl || "",
      videoUrl: m2.videoUrl || prevByStage("perjalanan").videoUrl || "",
      updatedAt: new Date().toISOString(),
    },
    {
      stage: "diterima_cust",
      label: "Barang Di Terima Cust (POD)",
      active: stageIndex >= 7 || Boolean(podData),
      tanggal: stageIndex >= 7 || podData ? today : "",
      jam: podData?.time || (stageIndex >= 7 ? hm : ""),
      lokasi: item.tujuan || "Alamat Penerima",
      catatan: podData?.receiver
        ? `Diterima oleh ${podData.receiver}${podData.note ? " • " + podData.note : ""}`
        : stageIndex >= 7
          ? "POD terkonfirmasi"
          : "",
      photoUrl: podData?.photoUrl || m3.photoUrl || prevByStage("diterima_cust").photoUrl || "",
      videoUrl: m3.videoUrl || prevByStage("diterima_cust").videoUrl || "",
      updatedAt: new Date().toISOString(),
    },
  ];
}

function isPromoCurrentlyLive(p: FtlPromo, selectedM3: number, armadaId: string): boolean {
  if (!p || p.active === false) return false;
  if (p.armadaId && p.armadaId !== armadaId) return false;
  if ((Number(p.minM3) || 0) > 0 && selectedM3 < (Number(p.minM3) || 0)) return false;
  const today = new Date().toISOString().slice(0, 10);
  if (p.startDate && today < p.startDate) return false;
  if (p.endDate && today > p.endDate) return false;
  return true;
}

function normalizeQueueItem(raw: any, kind: "shipment" | "booking"): any {
  const code = String(
    kind === "shipment" ? raw?.noResi || raw?.noIssued || raw?.id : raw?.noIssued || raw?.shipmentId || raw?.id
  )
    .trim()
    .toUpperCase();
  const stageIndex = inferStageIndexFromRecord(raw);
  const panjangCm = Number(raw?.panjangCm) || 60;
  const lebarCm = Number(raw?.lebarCm) || 40;
  const tinggiCm = Number(raw?.tinggiCm) || 40;
  const koli = Math.max(1, Number(raw?.koli) || 1);
  const weightKg = Math.max(0.1, Number(raw?.beratKg || raw?.beratChargeable) || 10);
  const cbm =
    Number(raw?.volumeM3) > 0
      ? Number(raw.volumeM3)
      : Number(((panjangCm * lebarCm * tinggiCm * koli) / 1000000).toFixed(3));
  const tipeMuatan: "ftl" | "ltl" =
    String(raw?.tipeMuatan || "").toLowerCase() === "ftl" || Boolean(raw?.armadaId) ? "ftl" : "ltl";

  const mediaFromMilestones: MediaItem[] = [];
  if (Array.isArray(raw?.mediaItems) && raw.mediaItems.length > 0) {
    mediaFromMilestones.push(...raw.mediaItems);
  } else if (Array.isArray(raw?.milestones)) {
    raw.milestones.forEach((m: any, i: number) => {
      if (m?.photoUrl) {
        mediaFromMilestones.push({
          id: `ms_img_${i}`,
          type: "image",
          stage: m.label || STAGES_8[Math.min(stageIndex, 7)].name,
          label: `Foto ${m.label || "Bukti"}`,
          time: m.jam || "--:--",
          src: m.photoUrl,
          note: m.catatan || "",
        });
      }
      if (m?.videoUrl) {
        mediaFromMilestones.push({
          id: `ms_vid_${i}`,
          type: "video",
          stage: m.label || STAGES_8[Math.min(stageIndex, 7)].name,
          label: `Video ${m.label || "Bukti"}`,
          time: m.jam || "--:--",
          duration: "VID",
          src: makePlaceholderSvg("VIDEO BUKTI", m.label || code, "#F59E0B", true),
          videoUrl: m.videoUrl,
          note: m.catatan || "",
        });
      }
    });
  }

  const packDet = detectPackingFromRecord({
    ...raw,
    koli,
    beratKg: weightKg,
    panjangCm,
    lebarCm,
    tinggiCm,
  });

  return {
    code,
    kind,
    id: raw?.id || code,
    raw,
    tipeMuatan,
    moda: String(raw?.moda || "darat").toLowerCase(),
    armadaId: raw?.armadaId || raw?.armadaFtlId || "",
    armadaNama:
      raw?.armadaNama ||
      raw?.armadaFtlNama ||
      (tipeMuatan === "ftl" ? "Armada Charter FTL" : "Konsolidasi LTL"),
    supir: raw?.supir || raw?.driverName || raw?.driverArmada || "Tim Operasional SOLAP",
    pengirim: raw?.pengirim || raw?.nama || "Pelanggan SOLAP",
    hp: raw?.hp || "-",
    penerima: raw?.penerima || "",
    hpPenerima: raw?.hpPenerima || "",
    asal: raw?.asal || "Pasar Kemis, Tangerang",
    tujuan: raw?.tujuan || "Indonesia",
    alamatPickup: raw?.alamatPickup || "",
    gudangCabang: raw?.gudangCabang || `Hub Tujuan ${raw?.tujuan || "Cabang"}`,
    jenisBarang: raw?.jenisBarang || "Barang Cargo",
    koli,
    baselineKoli: Math.max(1, Number(raw?.baselineKoli) || koli),
    weightKg,
    baselineWeight: Math.max(0.1, Number(raw?.baselineWeight) || weightKg),
    panjangCm,
    lebarCm,
    tinggiCm,
    volumeM3: cbm,
    stageIndex,
    podLocked: Boolean(raw?.podLocked) || stageIndex >= 7,
    podData: raw?.podData || null,
    anomalyDecision: (raw?.anomalyDecision as AnomalyDecision) || null,
    anomalyNote: String(raw?.anomalyNote || ""),
    estimasiBiaya: Number(raw?.totalTagihan || raw?.estimasiBiaya || raw?.harga || 0),
    promoLabel: String(raw?.promoLabel || raw?.promoFtlLabel || ""),
    packingRequired: packDet.packingRequired,
    packingRequirementLabel: packDet.packingRequirementLabel,
    packingCategory: packDet.packingCategory,
    packingType: packDet.packingType,
    packingLabel: packDet.packingLabel,
    packingRecommendation: packDet.packingRecommendation,
    packingRateTier: packDet.packingRateTier,
    packingAvgCm: packDet.packingAvgCm,
    packingEstMin: packDet.packingEstMin,
    packingEstMax: packDet.packingEstMax,
    packingStatus: packDet.packingStatus,
    biayaPacking: packDet.biayaPacking,
    packingNote: packDet.packingNote,
    mediaItems: mediaFromMilestones,
    auditLogs: Array.isArray(raw?.auditLogs)
      ? raw.auditLogs
      : [
          {
            time: String(raw?.updatedAt || raw?.createdAt || "").slice(11, 16) || nowWib(),
            text: `Order ${code} (${tipeMuatan.toUpperCase()}) terdaftar di sistem SOLAP.`,
          },
        ],
    milestones: Array.isArray(raw?.milestones) ? raw.milestones : [],
    updatedAt: raw?.updatedAt || raw?.createdAt || "",
  };
}

export const MobileAppShell: React.FC = () => {
  const [isMobileEnv, setIsMobileEnv] = useState<boolean>(() => detectMobileOrInstalledApp());
  const [showFullWebsite, setShowFullWebsite] = useState<boolean>(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      const h = (window.location.hash || "").replace(/^#/, "").toLowerCase();
      return q.get("ceo") === "1" || q.get("admin") === "1" || h === "ceo" || h === "admin";
    } catch {
      return false;
    }
  });
  const [activeTab, setActiveTab] = useState<AppTab>("beranda");
  const [cloudState, setCloudState] = useState<CloudState>(() => {
    try {
      return (window as any).__SOLAP_CLOUD?.getState?.() || {};
    } catch {
      return {};
    }
  });

  // Live stores
  const [bookings, setBookings] = useState<any[]>(() => readJson("sap_bookings_v2", []));
  const [shipments, setShipments] = useState<any[]>(() => readJson("sap_shipments_v2", []));
  const [rates, setRates] = useState<any[]>(() => readJson("sap_shipping_rates_v2", []));
  const [ftlCfg, setFtlCfg] = useState<FtlConfig>(() => readFtlConfig());
  const [promoCfg, setPromoCfg] = useState<PromoBannerCfg>(() => readPromoConfig());
  const [promoFilter, setPromoFilter] = useState<"semua" | "ltl" | "ftl">("semua");
  const [unreadNotifs, setUnreadNotifs] = useState<number>(() => getUnreadNotificationCount());

  // Selected tracking order + search
  const [selectedCode, setSelectedCode] = useState<string>("");
  const [trackSearchInput, setTrackSearchInput] = useState<string>("");
  const [trackLookupLoading, setTrackLookupLoading] = useState<boolean>(false);
  const [trackLookupError, setTrackLookupError] = useState<string>("");
  const [remoteTrackedItem, setRemoteTrackedItem] = useState<any | null>(null);
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>("all");

  // Pesanan tab filters
  const [orderFilter, setOrderFilter] = useState<
    "semua" | "ltl" | "ftl" | "packing" | "tampung" | "transit" | "selesai"
  >("semua");
  const [customerOrderSub, setCustomerOrderSub] = useState<"ltl" | "ftl" | "promo" | "packing" | "pesanan">("ltl");
  const [orderSearch, setOrderSearch] = useState<string>("");
  const [historyFilter, setHistoryFilter] = useState<"semua" | "selesai" | "booking">("semua");

  // Quick Kalkulator (Beranda): LTL vs FTL + Packing Estimator
  const [calcMode, setCalcMode] = useState<CalcMode>("ltl");
  const [ltlModa, setLtlModa] = useState<ModaDiv>("darat");
  const [dimP, setDimP] = useState<string>("60");
  const [dimL, setDimL] = useState<string>("40");
  const [dimT, setDimT] = useState<string>("40");
  const [calcKoli, setCalcKoli] = useState<string>("6");
  const [calcWeight, setCalcWeight] = useState<string>("32");
  const [calcGoodsName, setCalcGoodsName] = useState<string>("");
  const [calcPackingType, setCalcPackingType] = useState<"AUTO" | PackingType>("AUTO");
  const [calcPackingTier, setCalcPackingTier] = useState<PackingRateTier>("umum");
  const [ftlAsal, setFtlAsal] = useState<string>("Tangerang Raya");
  const [ftlTujuan, setFtlTujuan] = useState<string>("");
  const [ftlKabupaten, setFtlKabupaten] = useState<string>("");
  const [ftlSelectedArmadaId, setFtlSelectedArmadaId] = useState<string>("AUTO");
  const [ftlExtraDrops, setFtlExtraDrops] = useState<string>("0");

  // Modals: Koli/Volume Verification, POD Lock, Booking/DropOff (LTL/FTL + Packing), Lightbox, Packing Admin, Promo Admin
  const [showKoliModal, setShowKoliModal] = useState<boolean>(false);
  const [kvKoli, setKvKoli] = useState<string>("6");
  const [kvWeight, setKvWeight] = useState<string>("32");
  const [kvP, setKvP] = useState<string>("60");
  const [kvL, setKvL] = useState<string>("40");
  const [kvT, setKvT] = useState<string>("40");

  const [showPodModal, setShowPodModal] = useState<boolean>(false);
  const [podReceiver, setPodReceiver] = useState<string>("");
  const [podNote, setPodNote] = useState<string>("");
  const [podPhotoUrl, setPodPhotoUrl] = useState<string>("");

  const [lightboxMedia, setLightboxMedia] = useState<MediaItem | null>(null);

  const [showBookModal, setShowBookModal] = useState<boolean>(false);
  const [bkTipe, setBkTipe] = useState<"ltl" | "ftl">("ltl");
  const [bkModa, setBkModa] = useState<"darat" | "laut" | "udara">("darat");
  const [bkArmadaId, setBkArmadaId] = useState<string>("FTL-CDE");
  const [bkPengirim, setBkPengirim] = useState<string>("");
  const [bkHp, setBkHp] = useState<string>("");
  const [bkPenerima, setBkPenerima] = useState<string>("");
  const [bkHpPenerima, setBkHpPenerima] = useState<string>("");
  const [bkAsal, setBkAsal] = useState<string>("Pasar Kemis, Tangerang");
  const [bkTujuan, setBkTujuan] = useState<string>("");
  const [bkAlamatPickup, setBkAlamatPickup] = useState<string>("");
  const [bkBarang, setBkBarang] = useState<string>("");
  const [bkKoli, setBkKoli] = useState<string>("1");
  const [bkBerat, setBkBerat] = useState<string>("10");
  const [bkP, setBkP] = useState<string>("60");
  const [bkL, setBkL] = useState<string>("40");
  const [bkT, setBkT] = useState<string>("40");
  const [bkPackingType, setBkPackingType] = useState<"AUTO" | PackingType>("AUTO");
  const [bkPackingTier, setBkPackingTier] = useState<PackingRateTier>("umum");
  const [bkBiayaPacking, setBkBiayaPacking] = useState<string>("");
  const [bkPackingNote, setBkPackingNote] = useState<string>("");
  const [bkCatatan, setBkCatatan] = useState<string>("");
  const [bkPhoto, setBkPhoto] = useState<string>("");
  const [bkPromoLabel, setBkPromoLabel] = useState<string>("");
  const [bkPromoDiscount, setBkPromoDiscount] = useState<number>(0);
  const [bkSaving, setBkSaving] = useState<boolean>(false);

  // Admin Packing Editor Modal
  const [showPackingModal, setShowPackingModal] = useState<boolean>(false);
  const [pkType, setPkType] = useState<PackingType>("kardus");
  const [pkTier, setPkTier] = useState<PackingRateTier>("umum");
  const [pkStatus, setPkStatus] = useState<PackingStatus>("perlu_konfirmasi");
  const [pkBiaya, setPkBiaya] = useState<string>("0");
  const [pkNote, setPkNote] = useState<string>("");
  const [pkSaving, setPkSaving] = useState<boolean>(false);

  // Admin Promo Dashboard Editor Modal (Synced with Website Dashboard Promo)
  const [showPromoAdminModal, setShowPromoAdminModal] = useState<boolean>(false);
  const [paTitle, setPaTitle] = useState<string>("Kirim Paket Lebih Hemat, Lebih Cepat");
  const [paSubtitle, setPaSubtitle] = useState<string>("");
  const [paEventEnabled, setPaEventEnabled] = useState<boolean>(false);
  const [paEventLabel, setPaEventLabel] = useState<string>("");
  const [paEventSub, setPaEventSub] = useState<string>("");
  const [paEventStart, setPaEventStart] = useState<string>("");
  const [paEventEnd, setPaEventEnd] = useState<string>("");
  const [paItems, setPaItems] = useState<any[]>([]);
  const [paEditId, setPaEditId] = useState<string>("");
  const [paBadge, setPaBadge] = useState<string>("PROMO");
  const [paColor, setPaColor] = useState<"green" | "gold" | "orange" | "blue">("green");
  const [paTipe, setPaTipe] = useState<"promo" | "bundling">("promo");
  const [paModa, setPaModa] = useState<"darat" | "laut" | "udara">("darat");
  const [paAsal, setPaAsal] = useState<string>("Tangerang Raya");
  const [paTujuan, setPaTujuan] = useState<string>("");
  const [paHarga, setPaHarga] = useState<string>("");
  const [paSatuan, setPaSatuan] = useState<string>("/kg");
  const [paEstimasi, setPaEstimasi] = useState<string>("1-3 Hari Kerja");
  const [paPaketDetail, setPaPaketDetail] = useState<string>("");
  const [paCatatan, setPaCatatan] = useState<string>("Tarif resmi SOLAP");
  const [paSaving, setPaSaving] = useState<boolean>(false);

  const [toastMsg, setToastMsg] = useState<string>("");
  const toastTimerRef = useRef<number | null>(null);
  const secretTapRef = useRef<number[]>([]);
  const stepperRef = useRef<HTMLDivElement | null>(null);
  const lastSyncRef = useRef<number>(0);
  const isAdmin = Boolean(cloudState?.isAdmin);

  function flashToast(msg: string) {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(""), 2800);
  }

  function refreshFromLocal() {
    setBookings(readJson("sap_bookings_v2", []));
    setShipments(readJson("sap_shipments_v2", []));
    setRates(readJson("sap_shipping_rates_v2", []));
    setFtlCfg(readFtlConfig());
    setPromoCfg(readPromoConfig());
  }

  async function syncFromServerAndCloud(opts: { force?: boolean; pullAdminAll?: boolean } = {}) {
    const now = Date.now();
    if (!opts.force && now - lastSyncRef.current < 8000) return;
    lastSyncRef.current = now;
    const cl = (window as any).__SOLAP_CLOUD;
    const st = cl?.getState?.();
    const isAdm = Boolean(st?.isAdmin);

    try {
      const headers: Record<string, string> = {};
      if (isAdm && cl?.getIdToken) {
        const tok = await cl.getIdToken().catch(() => "");
        if (tok) headers.Authorization = `Bearer ${tok}`;
      }
      const res = await fetch("/api/store-data", { cache: "no-store", headers });
      const ct = res.headers.get("content-type") || "";
      if (res.ok && ct.includes("application/json")) {
        const d = await res.json();
        if (d?.ftlConfig) {
          try {
            localStorage.setItem("sap_ftl_config_v1", JSON.stringify(d.ftlConfig));
          } catch {}
        }
        if (d?.promoBanner) {
          try {
            localStorage.setItem("sap_promo_banner_v1", JSON.stringify(d.promoBanner));
          } catch {}
        }
        if (Array.isArray(d?.shippingRates) && d.shippingRates.length > 0) {
          try {
            localStorage.setItem("sap_shipping_rates_v2", JSON.stringify(d.shippingRates));
          } catch {}
        }
        if (isAdm) {
          if (Array.isArray(d?.bookings) && d.bookings.length > 0) {
            const locB = readJson<any[]>("sap_bookings_v2", []);
            const byId = new Map<string, any>();
            for (const x of d.bookings) if (x?.id) byId.set(x.id, x);
            for (const x of locB) if (x?.id && !byId.has(x.id)) byId.set(x.id, x);
            try {
              localStorage.setItem("sap_bookings_v2", JSON.stringify(Array.from(byId.values())));
            } catch {}
          }
          if (Array.isArray(d?.shipments) && d.shipments.length > 0) {
            const locS = readJson<any[]>("sap_shipments_v2", []);
            const byId = new Map<string, any>();
            for (const x of d.shipments) if (x?.id) byId.set(x.id, x);
            for (const x of locS) if (x?.id && !byId.has(x.id)) byId.set(x.id, x);
            try {
              localStorage.setItem("sap_shipments_v2", JSON.stringify(Array.from(byId.values())));
            } catch {}
          }
        }
      }
    } catch {}

    try {
      await Promise.all([
        cl?.pullPromoBanner?.().catch(() => null),
        cl?.pullFtlConfig?.().catch(() => null),
      ]);
      if (isAdm && opts.pullAdminAll && cl?.pullAllFromCloud) {
        await cl.pullAllFromCloud().catch(() => null);
      }
    } catch {}

    refreshFromLocal();
  }

  useEffect(() => {
    const onResize = () => setIsMobileEnv(detectMobileOrInstalledApp());
    const mq = window.matchMedia("(display-mode: standalone)");
    window.addEventListener("resize", onResize);
    mq.addEventListener?.("change", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      mq.removeEventListener?.("change", onResize);
    };
  }, []);

  useEffect(() => {
    const shouldHideRoot = isMobileEnv && !showFullWebsite;
    document.documentElement.classList.toggle("solap-mobile-shell-on", shouldHideRoot);
    return () => {
      document.documentElement.classList.remove("solap-mobile-shell-on");
    };
  }, [isMobileEnv, showFullWebsite]);

  useEffect(() => {
    const syncAuth = (st?: CloudState) => {
      const next = st || (window as any).__SOLAP_CLOUD?.getState?.() || {};
      setCloudState(next);
      if (next?.isAdmin) {
        syncFromServerAndCloud({ force: true, pullAdminAll: true });
      }
    };
    const onEv = (ev: Event) => syncAuth((ev as CustomEvent).detail);
    const onData = () => refreshFromLocal();
    const onFocusOrVis = () => {
      if (document.visibilityState === "hidden") return;
      syncFromServerAndCloud();
    };
    window.addEventListener("solap-cloud-auth-changed", onEv);
    window.addEventListener("solap-cloud-hydrated", onData);
    window.addEventListener("solap-ftl-updated", onData);
    window.addEventListener("solap-promo-updated", onData);
    window.addEventListener("storage", onData);
    window.addEventListener("focus", onFocusOrVis);
    document.addEventListener("visibilitychange", onFocusOrVis);

    syncFromServerAndCloud({ force: true });

    let unsub: (() => void) | null = null;
    const trySub = () => {
      const cl = (window as any).__SOLAP_CLOUD;
      if (cl?.subscribe) {
        unsub = cl.subscribe(syncAuth);
        syncFromServerAndCloud({ force: true, pullAdminAll: Boolean(cl?.getState?.().isAdmin) });
        return true;
      }
      return false;
    };
    let tmr: number | undefined;
    if (!trySub()) {
      tmr = window.setInterval(() => {
        if (trySub() && tmr) {
          window.clearInterval(tmr);
          tmr = undefined;
        }
      }, 250);
    }
    const onNotifsChanged = () => setUnreadNotifs(getUnreadNotificationCount());
    const onNotifTarget = (ev: Event) => {
      const d = (ev as CustomEvent).detail || {};
      if (d?.code) {
        handleLookupTracking(String(d.code));
        return;
      }
      if (d?.kind === "promo") {
        setActiveTab("beranda");
        setPromoFilter("semua");
        window.setTimeout(() => {
          document.getElementById("solap-mob-promo-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 120);
      }
    };
    window.addEventListener("solap-notifications-changed", onNotifsChanged);
    window.addEventListener("solap-open-notification-target", onNotifTarget);

    try {
      const q = new URLSearchParams(window.location.search);
      const qTrack = q.get("track");
      const qTab = q.get("tab");
      if (qTrack) {
        window.setTimeout(() => handleLookupTracking(qTrack), 200);
      } else if (qTab === "promo") {
        setActiveTab("beranda");
      }
    } catch {}

    return () => {
      window.removeEventListener("solap-notifications-changed", onNotifsChanged);
      window.removeEventListener("solap-open-notification-target", onNotifTarget);
      window.removeEventListener("solap-cloud-auth-changed", onEv);
      window.removeEventListener("solap-cloud-hydrated", onData);
      window.removeEventListener("solap-ftl-updated", onData);
      window.removeEventListener("solap-promo-updated", onData);
      window.removeEventListener("storage", onData);
      window.removeEventListener("focus", onFocusOrVis);
      document.removeEventListener("visibilitychange", onFocusOrVis);
      if (tmr) window.clearInterval(tmr);
      unsub?.();
    };
  }, []);

  // Build unified normalized queue/orders list from real shipments & bookings
  const queueItems = useMemo(() => {
    const map = new Map<string, any>();
    for (const s of Array.isArray(shipments) ? shipments : []) {
      const st = String(s?.trackingStatus || s?.status || "").toLowerCase();
      if (st === "cancelled" || st === "batal") continue;
      const norm = normalizeQueueItem(s, "shipment");
      if (norm.code) map.set(norm.code, norm);
    }
    for (const b of Array.isArray(bookings) ? bookings : []) {
      const st = String(b?.trackingStatus || b?.status || "").toLowerCase();
      if (st === "cancelled" || st === "batal") continue;
      const norm = normalizeQueueItem(b, "booking");
      if (norm.code && !map.has(norm.code)) map.set(norm.code, norm);
    }
    return Array.from(map.values());
  }, [shipments, bookings]);

  // Select default item when queue loads
  const activeTrackItem = useMemo(() => {
    if (remoteTrackedItem && (!selectedCode || remoteTrackedItem.code === selectedCode)) {
      return remoteTrackedItem;
    }
    if (selectedCode) {
      const match = queueItems.find((it) => it.code === selectedCode || it.id === selectedCode);
      if (match) return match;
    }
    return queueItems[0] || null;
  }, [queueItems, selectedCode, remoteTrackedItem]);

  useEffect(() => {
    if (activeTab !== "tracking" || !stepperRef.current || !activeTrackItem) return;
    const activeBtn = stepperRef.current.querySelector(`[data-stage="${activeTrackItem.stageIndex}"]`);
    if (activeBtn instanceof HTMLElement) {
      activeBtn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }, [activeTab, activeTrackItem?.stageIndex]);

  // Admin Summary KPIs
  const adminStats = useMemo(() => {
    let tampungKoli = 0;
    let transitCount = 0;
    let selesaiPod = 0;
    for (const it of queueItems) {
      if (it.podLocked || it.stageIndex >= 7) selesaiPod++;
      else if (it.stageIndex >= 3) transitCount++;
      else tampungKoli += Number(it.koli) || 1;
    }
    return { tampungKoli, transitCount, selesaiPod };
  }, [queueItems]);

  // Live Kalkulator Computation (LTL & FTL parity with website)
  const calcOutput = useMemo(() => {
    const p = Math.max(1, Number(dimP) || 0);
    const l = Math.max(1, Number(dimL) || 0);
    const t = Math.max(1, Number(dimT) || 0);
    const koli = Math.max(1, Math.round(Number(calcKoli) || 1));
    const actKg = Math.max(0, Number(calcWeight) || 0);
    const div = ltlModa === "udara5000" ? 5000 : ltlModa === "udara6000" ? 6000 : 4000;
    const volKg = Math.round((((p * l * t) / div) * koli) * 100) / 100;
    const m3 = Math.round((((p * l * t) / 1000000) * koli) * 1000) / 1000;
    const chargeKg = Math.max(volKg, actKg, 1);

    const modaBase = ltlModa.startsWith("udara") ? "udara" : ltlModa;
    const matchedRates = (Array.isArray(rates) ? rates : []).filter((r) => {
      const m = String(r?.kategoriRute || r?.moda || "darat").toLowerCase();
      return modaBase === "udara" ? m === "udara" : m === modaBase;
    });
    const cheapest = matchedRates.reduce<any>(
      (best, cur) => (!best || (Number(cur?.hargaPerKg) || 9e9) < (Number(best?.hargaPerKg) || 9e9) ? cur : best),
      null
    );
    const unitRate = Number(cheapest?.hargaPerKg) || (modaBase === "udara" ? 22000 : modaBase === "laut" ? 4500 : 3500);
    const minKg = Math.max(chargeKg, Number(cheapest?.minBerat) || 10);
    const ltlEst = Math.round(minKg * unitRate);
    const ltlSampleLabel = cheapest
      ? `${cheapest.asal || "Tangerang"} → ${cheapest.tujuan}`
      : `Estimasi ${modaBase.toUpperCase()} mulai`;

    // FTL matching & price calculation
    const activeFleets = ftlCfg.fleets.length ? ftlCfg.fleets : DEFAULT_FTL_FLEETS;
    const recommendedFleet =
      activeFleets.find((f) => f.kapasitasM3 >= m3 && (actKg <= 0 || f.kapasitasKg >= actKg)) ||
      activeFleets[activeFleets.length - 1];
    const chosenFleet =
      ftlSelectedArmadaId !== "AUTO"
        ? activeFleets.find((f) => f.id === ftlSelectedArmadaId) || recommendedFleet
        : recommendedFleet;

    const tuj = ftlTujuan.trim().toLowerCase();
    const kab = ftlKabupaten.trim().toLowerCase();
    const as = ftlAsal.trim().toLowerCase();
    const matchingRoutes = ftlCfg.routes.filter((r) => r.armadaId === chosenFleet.id);
    let matchedRoute: FtlRoute | null = null;
    if (tuj || kab) {
      matchedRoute =
        matchingRoutes.find(
          (r) =>
            (!kab || String(r.kabupaten || "").toLowerCase().includes(kab)) &&
            (!tuj || String(r.tujuan || "").toLowerCase().includes(tuj)) &&
            (!as || !r.asal || String(r.asal).toLowerCase().includes(as))
        ) ||
        matchingRoutes.find((r) => tuj && String(r.tujuan || "").toLowerCase().includes(tuj)) ||
        null;
    }

    const baseFtlPrice =
      matchedRoute && Number(matchedRoute.harga) > 0
        ? Math.round(Number(matchedRoute.harga))
        : Number(chosenFleet.hargaDasar) || 0;
    const drops = Math.max(0, Math.round(Number(ftlExtraDrops) || 0));
    const perDrop =
      matchedRoute && Number(matchedRoute.biayaMultiDrop) > 0
        ? Math.round(Number(matchedRoute.biayaMultiDrop))
        : Math.round(Number(ftlCfg.multiDropFee) || 0);
    const multiDropTotal = baseFtlPrice > 0 && drops > 0 ? drops * perDrop : 0;
    const subtotalFtl = baseFtlPrice > 0 ? baseFtlPrice + multiDropTotal : 0;

    // FTL Promo calculation
    let bestPromo: FtlPromo | null = null;
    let bestDiscount = 0;
    for (const pr of ftlCfg.promos) {
      if (!isPromoCurrentlyLive(pr, m3, chosenFleet.id)) continue;
      const disc =
        pr.tipeDiskon === "nominal"
          ? Math.min(subtotalFtl, Math.round(Number(pr.nilaiDiskon) || 0))
          : Math.round((subtotalFtl * Math.min(100, Number(pr.nilaiDiskon) || 0)) / 100);
      if (!bestPromo || disc > bestDiscount) {
        bestPromo = pr;
        bestDiscount = disc;
      }
    }
    const finalFtlPrice = Math.max(0, subtotalFtl - bestDiscount);
    const loadPct = chosenFleet.kapasitasM3 > 0 ? Math.min(100, Math.round((m3 / chosenFleet.kapasitasM3) * 100)) : 0;

    const packingEval = detectPackingFromRecord({
      jenisBarang: calcGoodsName,
      koli,
      beratKg: actKg,
      panjangCm: p,
      lebarCm: l,
      tinggiCm: t,
      packingType: calcPackingType === "AUTO" ? undefined : calcPackingType,
      packingRateTier: calcPackingTier,
    });

    return {
      volKg,
      m3,
      chargeKg,
      ltlEst,
      ltlSampleLabel,
      recommendedFleet,
      chosenFleet,
      matchedRoute,
      baseFtlPrice,
      multiDropTotal,
      bestPromo,
      bestDiscount,
      finalFtlPrice,
      loadPct,
      packingEval,
    };
  }, [dimP, dimL, dimT, calcKoli, calcWeight, ltlModa, rates, ftlCfg, ftlAsal, ftlTujuan, ftlKabupaten, ftlSelectedArmadaId, ftlExtraDrops, calcGoodsName, calcPackingType, calcPackingTier]);

  const bkPackingEval = useMemo(() => {
    const p = Math.max(1, Number(bkP) || 0);
    const l = Math.max(1, Number(bkL) || 0);
    const t = Math.max(1, Number(bkT) || 0);
    const koli = Math.max(1, Math.round(Number(bkKoli) || 1));
    const berat = Math.max(0, Number(bkBerat) || 0);
    const det = detectPackingFromRecord({
      jenisBarang: bkBarang,
      koli,
      beratKg: berat,
      panjangCm: p,
      lebarCm: l,
      tinggiCm: t,
      packingType: bkPackingType === "AUTO" ? undefined : bkPackingType,
      packingRateTier: bkPackingTier,
      biayaPacking: Number(bkBiayaPacking) || 0,
      packingNote: bkPackingNote,
    });
    const div = bkModa === "udara" ? 6000 : 4000;
    const volKg = Math.round((((p * l * t) / div) * koli) * 100) / 100;
    const m3 = Math.round((((p * l * t) / 1000000) * koli) * 1000) / 1000;
    const chargeKg = Math.max(volKg, berat, 1);

    const matchedRates = (Array.isArray(rates) ? rates : []).filter((r) => {
      const m = String(r?.kategoriRute || r?.moda || "darat").toLowerCase();
      return bkModa === "udara" ? m === "udara" : m === bkModa;
    });
    const tujuanQ = bkTujuan.trim().toLowerCase();
    const matchedRate =
      (tujuanQ ? matchedRates.find((r) => String(r?.tujuan || "").toLowerCase().includes(tujuanQ)) : null) ||
      matchedRates.reduce<any>(
        (best, cur) => (!best || (Number(cur?.hargaPerKg) || 9e9) < (Number(best?.hargaPerKg) || 9e9) ? cur : best),
        null
      );
    const unitRate = Number(matchedRate?.hargaPerKg) || (bkModa === "udara" ? 22000 : bkModa === "laut" ? 4500 : 3500);
    const minKg = Math.max(chargeKg, Number(matchedRate?.minBerat) || 10);
    const estOngkirLtl = Math.round(minKg * unitRate);
    const estOngkir = bkTipe === "ftl" ? calcOutput.finalFtlPrice : estOngkirLtl;
    const manualBiayaPack = isAdmin ? Math.max(0, Math.round(Number(bkBiayaPacking) || 0)) : 0;
    const totalEstimasi = Math.max(0, estOngkir + manualBiayaPack - bkPromoDiscount);

    return {
      det,
      m3,
      volKg,
      chargeKg,
      estOngkir,
      manualBiayaPack,
      totalEstimasi,
    };
  }, [bkP, bkL, bkT, bkKoli, bkBerat, bkBarang, bkPackingType, bkPackingTier, bkBiayaPacking, bkPackingNote, bkModa, bkTujuan, bkTipe, rates, calcOutput.finalFtlPrice, bkPromoDiscount, isAdmin]);

  const filteredAdminQueue = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return queueItems.filter((it) => {
      if (orderFilter === "ltl" && it.tipeMuatan !== "ltl") return false;
      if (orderFilter === "ftl" && it.tipeMuatan !== "ftl") return false;
      if (orderFilter === "packing" && !it.packingRequired && it.packingStatus === "tanpa_packing") return false;
      if (orderFilter === "tampung" && (it.stageIndex >= 3 || it.podLocked)) return false;
      if (orderFilter === "transit" && (it.stageIndex < 3 || it.podLocked)) return false;
      if (orderFilter === "selesai" && !it.podLocked && it.stageIndex < 7) return false;
      if (!q) return true;
      return (
        it.code.toLowerCase().includes(q) ||
        it.pengirim.toLowerCase().includes(q) ||
        it.tujuan.toLowerCase().includes(q) ||
        it.armadaNama.toLowerCase().includes(q) ||
        it.packingLabel.toLowerCase().includes(q)
      );
    });
  }, [queueItems, orderFilter, orderSearch]);

  const allAuditEntries = useMemo(() => {
    const rows: Array<AuditEntry & { code: string }> = [];
    if (activeTrackItem?.auditLogs) {
      activeTrackItem.auditLogs.forEach((a: AuditEntry) =>
        rows.push({ ...a, code: activeTrackItem.code })
      );
    }
    queueItems.slice(0, 6).forEach((it) => {
      if (it.code !== activeTrackItem?.code && Array.isArray(it.auditLogs)) {
        it.auditLogs.slice(0, 2).forEach((a: AuditEntry) => rows.push({ ...a, code: it.code }));
      }
    });
    return rows.slice(0, 24);
  }, [activeTrackItem, queueItems]);

  const customerCompletedHistory = useMemo(() => {
    return queueItems.filter((it) => it.podLocked || it.stageIndex >= 7);
  }, [queueItems]);

  const customerBookingHistory = useMemo(() => {
    return queueItems.filter((it) => !it.podLocked && it.stageIndex < 7);
  }, [queueItems]);

  const promoShowcase = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const ev = promoCfg.eventBanner;
    const eventLive =
      ev?.enabled &&
      (!ev.startDate || today >= ev.startDate) &&
      (!ev.endDate || today <= ev.endDate)
        ? ev
        : null;

    const customItems: PromoCardItem[] = (Array.isArray(promoCfg.items) ? promoCfg.items : [])
      .filter((it) => it && it.active !== false && String(it.tipe || "").toLowerCase() !== "bundling")
      .map((it: any, idx: number) => ({
        id: String(it.id || `PRM-${idx + 1}`),
        badge: String(it.badge || "PROMO").toUpperCase(),
        color: (["green", "gold", "orange", "blue"].includes(String(it.color)) ? it.color : "green") as
          | "green"
          | "gold"
          | "orange"
          | "blue",
        moda: String(it.moda || "darat").toLowerCase(),
        asal: String(it.asal || "Tangerang Raya"),
        tujuan: String(it.tujuan || "Indonesia"),
        harga: Number(it.harga) || 0,
        satuan: String(it.satuan || "/kg"),
        estimasi: String(it.estimasi || "1-3 Hari Kerja"),
        catatan: String(it.catatan || "Tarif resmi SOLAP Cargo"),
        tipe: it.tipe === "bundling" ? "bundling" : "promo",
        paketDetail: String(it.paketDetail || ""),
      }));

    if (customItems.length === 0) {
      const priced = (Array.isArray(rates) ? rates : []).filter((r) => Number(r?.hargaPerKg) > 0);
      if (priced.length > 0) {
        const cheapest = priced.reduce((a, b) => (Number(a.hargaPerKg) <= Number(b.hargaPerKg) ? a : b));
        customItems.push({
          id: "AUTO-CHEAP",
          badge: "TERMURAH",
          color: "green",
          moda: String(cheapest.kategoriRute || cheapest.moda || "darat").toLowerCase(),
          asal: String(cheapest.asal || "Tangerang Raya"),
          tujuan: String(cheapest.tujuan || "Indonesia"),
          harga: Number(cheapest.hargaPerKg) || 0,
          satuan: "/kg",
          estimasi: String(cheapest.leadTime || "2-3 Hari"),
          catatan: String(cheapest.catatan || "Min. berat berlaku • Hubungi CS"),
          tipe: "promo",
        });
        const fastestPool = priced.filter((r) => r.id !== cheapest.id);
        if (fastestPool.length > 0) {
          const fastest = fastestPool.reduce((a, b) =>
            (Number(String(a.leadTime || "").match(/\d+/)?.[0]) || 99) <=
            (Number(String(b.leadTime || "").match(/\d+/)?.[0]) || 99)
              ? a
              : b
          );
          customItems.push({
            id: "AUTO-FAST",
            badge: "TERCEPAT",
            color: "gold",
            moda: String(fastest.kategoriRute || fastest.moda || "darat").toLowerCase(),
            asal: String(fastest.asal || "Tangerang Raya"),
            tujuan: String(fastest.tujuan || "Indonesia"),
            harga: Number(fastest.hargaPerKg) || 0,
            satuan: "/kg",
            estimasi: String(fastest.leadTime || "1-2 Hari"),
            catatan: String(fastest.catatan || "Prioritas kirim cepat"),
            tipe: "promo",
          });
        }
      } else {
        customItems.push(
          {
            id: "DEF-DRT",
            badge: "TERMURAH",
            color: "green",
            moda: "darat",
            asal: "Tangerang Raya",
            tujuan: "Surabaya",
            harga: 3500,
            satuan: "/kg",
            estimasi: "2-4 Hari Kerja",
            catatan: "Cargo Darat Ekonomis • Bisa Pickup",
            tipe: "promo",
          },
          {
            id: "DEF-UDR",
            badge: "TERCEPAT",
            color: "gold",
            moda: "udara",
            asal: "Tangerang / CGK",
            tujuan: "Balikpapan",
            harga: 32000,
            satuan: "/kg",
            estimasi: "1-2 Hari Kerja",
            catatan: "Express Udara Resmi SOLAP",
            tipe: "promo",
          }
        );
      }
    }

    const ftlPromoCards: PromoCardItem[] = (ftlCfg.promos || [])
      .filter((p) => {
        if (!p || p.active === false) return false;
        if (p.startDate && today < p.startDate) return false;
        if (p.endDate && today > p.endDate) return false;
        return true;
      })
      .map((p) => {
        const fleet = ftlCfg.fleets.find((f) => f.id === p.armadaId);
        const discText =
          p.tipeDiskon === "nominal" ? `Diskon ${formatRp(p.nilaiDiskon)}` : `Diskon ${p.nilaiDiskon}%`;
        return {
          id: p.id,
          badge: "FTL PROMO",
          color: "orange" as const,
          moda: "ftl",
          asal: "Tangerang / Jabodetabek",
          tujuan: fleet ? `Khusus ${fleet.nama}` : "Semua Armada Truk FTL",
          harga: Number(p.nilaiDiskon) || 0,
          satuan: p.tipeDiskon === "nominal" ? " OFF" : "% OFF",
          estimasi: p.minM3 ? `Min ${p.minM3} m³` : "Charter Truk Full",
          catatan: `${p.label}${p.catatan ? " • " + p.catatan : ""}`,
          tipe: "promo" as const,
          isFtl: true,
          armadaId: p.armadaId || ftlCfg.fleets[0]?.id,
          discountLabel: discText,
        };
      });

    return {
      eventLive,
      cards: [...customItems, ...ftlPromoCards],
    };
  }, [promoCfg, rates, ftlCfg]);

  async function persistItemMutation(
    item: any,
    patch: {
      stageIndex?: number;
      koli?: number;
      weightKg?: number;
      panjangCm?: number;
      lebarCm?: number;
      tinggiCm?: number;
      volumeM3?: number;
      anomalyDecision?: AnomalyDecision;
      anomalyNote?: string;
      podLocked?: boolean;
      podData?: any;
      mediaItems?: MediaItem[];
      auditText?: string;
    }
  ) {
    const nextStageIndex = patch.stageIndex ?? item.stageIndex;
    const nextKoli = patch.koli ?? item.koli;
    const nextWeight = patch.weightKg ?? item.weightKg;
    const nextP = patch.panjangCm ?? item.panjangCm;
    const nextL = patch.lebarCm ?? item.lebarCm;
    const nextT = patch.tinggiCm ?? item.tinggiCm;
    const nextM3 =
      patch.volumeM3 ?? Number((((nextP * nextL * nextT * nextKoli) / 1000000)).toFixed(3));
    const nextAnomaly = patch.anomalyDecision !== undefined ? patch.anomalyDecision : item.anomalyDecision;
    const nextAnomalyNote = patch.anomalyNote !== undefined ? patch.anomalyNote : item.anomalyNote;
    const nextPodLocked = patch.podLocked !== undefined ? patch.podLocked : item.podLocked;
    const nextPodData = patch.podData !== undefined ? patch.podData : item.podData;
    const nextMedia = patch.mediaItems || item.mediaItems || [];
    const nextAudits: AuditEntry[] = patch.auditText
      ? [{ time: nowWib(), text: patch.auditText }, ...(item.auditLogs || [])]
      : item.auditLogs || [];

    const legacyStatus = mapStageIndexToLegacyStatus(nextStageIndex, nextAnomaly);
    const updatedItemView = {
      ...item,
      stageIndex: nextStageIndex,
      koli: nextKoli,
      weightKg: nextWeight,
      panjangCm: nextP,
      lebarCm: nextL,
      tinggiCm: nextT,
      volumeM3: nextM3,
      anomalyDecision: nextAnomaly,
      anomalyNote: nextAnomalyNote,
      podLocked: nextPodLocked,
      podData: nextPodData,
      mediaItems: nextMedia,
      auditLogs: nextAudits,
    };
    const nextMilestones = buildFourMilestonesFrom8Stage(updatedItemView, nextStageIndex, nextMedia, nextPodData);
    const nowIso = new Date().toISOString();

    const recordPatch = {
      stageIndex: nextStageIndex,
      status: legacyStatus,
      trackingStatus: legacyStatus,
      koli: nextKoli,
      baselineKoli: item.baselineKoli,
      beratKg: nextWeight,
      beratChargeable: Math.max(nextWeight, Math.round(((nextP * nextL * nextT) / 4000) * nextKoli)),
      baselineWeight: item.baselineWeight,
      panjangCm: nextP,
      lebarCm: nextL,
      tinggiCm: nextT,
      volumeM3: nextM3,
      anomalyDecision: nextAnomaly,
      anomalyNote: nextAnomalyNote,
      podLocked: nextPodLocked,
      podData: nextPodData,
      mediaItems: nextMedia.filter((m) => !m.videoUrl?.startsWith("blob:")),
      auditLogs: nextAudits.slice(0, 30),
      milestones: nextMilestones,
      updatedAt: nowIso,
    };

    const curShipments = readJson<any[]>("sap_shipments_v2", []);
    const curBookings = readJson<any[]>("sap_bookings_v2", []);
    let touchedShipments = false;
    let touchedBookings = false;

    const updatedShipments = curShipments.map((s) => {
      const sCode = String(s?.noResi || s?.noIssued || s?.id || "").trim().toUpperCase();
      if (s?.id === item.id || sCode === item.code) {
        touchedShipments = true;
        return { ...s, ...recordPatch };
      }
      return s;
    });

    const updatedBookings = curBookings.map((b) => {
      const bCode = String(b?.noIssued || b?.shipmentId || b?.id || "").trim().toUpperCase();
      if (b?.id === item.id || bCode === item.code) {
        touchedBookings = true;
        return { ...b, ...recordPatch };
      }
      return b;
    });

    if (touchedShipments) {
      localStorage.setItem("sap_shipments_v2", JSON.stringify(updatedShipments));
      setShipments(updatedShipments);
    }
    if (touchedBookings) {
      localStorage.setItem("sap_bookings_v2", JSON.stringify(updatedBookings));
      setBookings(updatedBookings);
    }

    try {
      const cl = (window as any).__SOLAP_CLOUD;
      if (cl?.getState?.().isAdmin) {
        const cloudPatch: Record<string, any> = {};
        if (touchedShipments) cloudPatch.shipments = updatedShipments;
        if (touchedBookings) cloudPatch.bookings = updatedBookings;
        if (Object.keys(cloudPatch).length > 0) await cl.pushPatchToCloud?.(cloudPatch);
        const pubCodes = Array.from(
          new Set([item.code, item.raw?.noIssued, item.id].filter((x) => typeof x === "string" && x.trim().length >= 2))
        );
        await cl.savePublicTracking?.(pubCodes, {
          status: legacyStatus,
          originCity: item.asal,
          destCity: item.tujuan,
          moda: item.moda,
          koli: nextKoli,
          weightKg: nextWeight,
          milestones: nextMilestones,
        });
        window.dispatchEvent(new CustomEvent("solap-cloud-hydrated"));
      }
    } catch {}
  }

  async function handleLookupTracking(customCode?: string) {
    const code = String(customCode ?? trackSearchInput).trim().toUpperCase();
    if (!code) {
      setTrackLookupError("Masukkan kode Booking (BKG-) atau Resi / Issued (ISS-).");
      return;
    }
    setTrackSearchInput(code);
    addWatchedTrackingCode(code);
    setTrackLookupLoading(true);
    setTrackLookupError("");

    const localMatch = queueItems.find(
      (it) =>
        it.code === code ||
        String(it.id || "").toUpperCase() === code ||
        String(it.raw?.noIssued || "").toUpperCase() === code
    );
    if (localMatch) {
      setRemoteTrackedItem(null);
      setSelectedCode(localMatch.code);
      setActiveTab("tracking");
      setTrackLookupLoading(false);
      return;
    }

    try {
      const pub = await (window as any).__SOLAP_CLOUD?.getPublicTracking?.(code);
      if (pub) {
        const item = normalizeQueueItem({ id: pub.code || code, noResi: pub.code || code, ...pub }, "shipment");
        setRemoteTrackedItem(item);
        setSelectedCode(item.code);
        setActiveTab("tracking");
        setTrackLookupLoading(false);
        return;
      }

      for (const ep of [
        `/api/shipments/track/${encodeURIComponent(code)}`,
        `/api/bookings/track/${encodeURIComponent(code)}`,
      ]) {
        try {
          const res = await fetch(ep);
          const ct = res.headers.get("content-type") || "";
          if (res.ok && ct.includes("application/json")) {
            const j = await res.json();
            const doc = j?.shipment || j?.booking || j;
            if (doc && (doc.noResi || doc.id || doc.noIssued)) {
              const item = normalizeQueueItem(doc, "shipment");
              setRemoteTrackedItem(item);
              setSelectedCode(item.code);
              setActiveTab("tracking");
              setTrackLookupLoading(false);
              return;
            }
          }
        } catch {}
      }

      setTrackLookupError(`Kode "${code}" belum ditemukan. Periksa ulang kode resi atau hubungi CS WhatsApp.`);
    } catch {
      setTrackLookupError("Gagal mengecek resi saat ini. Periksa koneksi internet.");
    } finally {
      setTrackLookupLoading(false);
    }
  }

  function openBookModalWith(preset: {
    tipe: "ltl" | "ftl";
    armadaId?: string;
    tujuan?: string;
    asal?: string;
    moda?: "darat" | "laut" | "udara";
    barang?: string;
    promoLabel?: string;
    promoDiscount?: number;
    packingType?: "AUTO" | PackingType;
    packingTier?: PackingRateTier;
    useCalc?: boolean;
  }) {
    setBkTipe(preset.tipe);
    if (preset.armadaId) setBkArmadaId(preset.armadaId);
    else if (preset.useCalc && calcOutput.chosenFleet?.id) setBkArmadaId(calcOutput.chosenFleet.id);
    if (preset.tujuan !== undefined) setBkTujuan(preset.tujuan);
    else if (ftlTujuan) setBkTujuan(ftlTujuan);
    if (preset.asal) setBkAsal(preset.asal);
    if (preset.moda) setBkModa(preset.moda);
    if (preset.barang !== undefined) setBkBarang(preset.barang);
    else if (preset.useCalc && calcGoodsName) setBkBarang(calcGoodsName);
    setBkPromoLabel(preset.promoLabel || (preset.tipe === "ftl" && calcOutput.bestPromo ? `${calcOutput.bestPromo.label}` : ""));
    setBkPromoDiscount(
      typeof preset.promoDiscount === "number"
        ? preset.promoDiscount
        : preset.tipe === "ftl" && calcOutput.bestDiscount > 0
          ? calcOutput.bestDiscount
          : 0
    );
    setBkPackingType(preset.packingType || (preset.useCalc ? calcPackingType : "AUTO"));
    setBkPackingTier(preset.packingTier || (preset.useCalc ? calcPackingTier : "umum"));
    setBkBiayaPacking("");
    if (preset.useCalc) {
      setBkP(dimP);
      setBkL(dimL);
      setBkT(dimT);
      setBkKoli(calcKoli);
      setBkBerat(calcWeight);
      if (ltlModa.startsWith("udara")) setBkModa("udara");
      else if (ltlModa === "laut") setBkModa("laut");
      else setBkModa("darat");
    }
    setShowBookModal(true);
  }

  function applyPromoCard(pc: PromoCardItem) {
    if (pc.isFtl) {
      openBookModalWith({
        tipe: "ftl",
        armadaId: pc.armadaId || calcOutput.chosenFleet.id,
        tujuan: "",
        promoLabel: `${pc.badge}: ${pc.discountLabel || pc.catatan}`,
        promoDiscount: pc.satuan.includes("OFF") && !pc.satuan.includes("%") ? pc.harga : 0,
      });
    } else {
      const m = pc.moda === "udara" ? "udara" : pc.moda === "laut" ? "laut" : "darat";
      openBookModalWith({
        tipe: "ltl",
        asal: pc.asal,
        tujuan: pc.tujuan,
        moda: m,
        barang: pc.tipe === "bundling" ? pc.paketDetail || "Paket Bundling Hemat" : "",
        promoLabel: `${pc.badge} • ${formatRp(pc.harga)}${pc.satuan}`,
      });
    }
  }

  async function handleBookPhotoUpload(file: File | null) {
    if (!file) return;
    try {
      const compressor = (window as any).__SOLAP_COMPRESS_IMAGE;
      if (typeof compressor === "function") {
        setBkPhoto(await compressor(file));
      } else {
        const rd = new FileReader();
        rd.onload = () => setBkPhoto(String(rd.result || ""));
        rd.readAsDataURL(file);
      }
    } catch {
      flashToast("Gagal memproses foto. Coba foto lain.");
    }
  }

  async function handleSubmitBook(e: React.FormEvent) {
    e.preventDefault();
    const cleanHp = bkHp.trim();
    if (!bkPengirim.trim() || !bkTujuan.trim() || cleanHp.length < 5) {
      flashToast("Nama pengirim, No. WA/HP (min 5 digit), & kota tujuan wajib diisi.");
      return;
    }
    setBkSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const modaFinal = bkTipe === "ftl" ? "darat" : bkModa;
      const tag = bkTipe === "ftl" ? "FTL" : modaFinal === "udara" ? "UDR" : modaFinal === "laut" ? "LUT" : "DRT";
      const bkgId = `BKG-${tag}-${Math.floor(1000 + Math.random() * 9000)}`;
      const issuedId = isAdmin ? `ISS-KRM-${bkgId.slice(-4)}` : "";
      const p = Math.max(1, Number(bkP) || 60);
      const l = Math.max(1, Number(bkL) || 40);
      const t = Math.max(1, Number(bkT) || 40);
      const koli = Math.max(1, Math.round(Number(bkKoli) || 1));
      const berat = Math.max(0.5, Number(bkBerat) || 10);
      const volumeM3 = Number(((p * l * t * koli) / 1000000).toFixed(3));
      const divisorVolumetrik = modaFinal === "udara" ? 6000 : 4000;
      const beratVolumetrik = Math.ceil((p * l * t * koli) / divisorVolumetrik);
      const beratChargeable = Math.max(berat, beratVolumetrik);
      const armada = ftlCfg.fleets.find((f) => f.id === bkArmadaId) || ftlCfg.fleets[0];
      const packMeta = buildPackingMetadataPatch(
        {
          jenisBarang: bkBarang.trim(),
          koli,
          beratKg: berat,
          panjangCm: p,
          lebarCm: l,
          tinggiCm: t,
        },
        {
          ...(bkPackingType !== "AUTO" ? { packingType: bkPackingType } : {}),
          packingRateTier: bkPackingTier,
          packingStatus:
            bkPackingType === "tanpa_packing"
              ? "tanpa_packing"
              : isAdmin && Number(bkBiayaPacking) > 0
                ? "menunggu_packing"
                : "perlu_konfirmasi",
          biayaPacking: isAdmin ? Math.max(0, Math.round(Number(bkBiayaPacking) || 0)) : 0,
          packingNote: bkPackingNote.trim(),
        }
      );

      const mediaItems: MediaItem[] = bkPhoto
        ? [
            {
              id: `m_${Date.now()}`,
              type: "image",
              stage: "Pickup",
              label: "Foto Pickup / Drop-Off",
              time: nowWib(),
              src: bkPhoto,
              note: isAdmin ? "Diterima di hub operasional" : "Bukti foto barang dari pelanggan",
            },
          ]
        : [];

      const ongkirBorongan = bkPackingEval.estOngkir;
      const totalTagihan = bkPackingEval.totalEstimasi;
      const payloadForApi = {
        id: bkgId,
        noIssued: issuedId,
        status: isAdmin ? "confirmed" : "pending",
        moda: modaFinal,
        tipeMuatan: bkTipe,
        ...(bkTipe === "ftl"
          ? {
              armadaFtlId: armada?.id || bkArmadaId,
              armadaFtlNama: armada?.nama || "Charter FTL",
              armadaFtlUkuran: `${armada?.panjangCm || 0}×${armada?.lebarCm || 0}×${armada?.tinggiCm || 0} cm`,
              kapasitasM3: armada?.kapasitasM3 || 0,
              kapasitasKg: armada?.kapasitasKg || 0,
              kubikasiInputM3: volumeM3,
              promoFtlLabel: bkPromoLabel || "",
              kabupaten: ftlKabupaten.trim(),
              multiDropCount: Math.max(0, Number(ftlExtraDrops) || 0),
              multiDropFee: calcOutput.multiDropTotal,
              biayaDasarTrip: calcOutput.baseFtlPrice,
            }
          : {}),
        pengirim: bkPengirim.trim(),
        hp: cleanHp,
        penerima: bkPenerima.trim(),
        hpPenerima: bkHpPenerima.trim(),
        asal: bkAsal.trim() || "Pasar Kemis, Tangerang",
        tujuan: bkTujuan.trim(),
        alamatPickup: bkAlamatPickup.trim(),
        jenisBarang: bkBarang.trim() || (bkTipe === "ftl" ? `Muatan FTL ${armada?.nama || ""}` : "Barang Cargo LTL"),
        koli,
        beratKg: berat,
        panjangCm: p,
        lebarCm: l,
        tinggiCm: t,
        divisorVolumetrik,
        catatan: bkCatatan.trim(),
        ongkirBorongan,
        diskonNominal: bkPromoDiscount,
        biayaPacking: packMeta.biayaPacking,
        totalTagihan,
        packingType: packMeta.packingType,
        packingRateTier: packMeta.packingRateTier,
        packingStatus: packMeta.packingStatus,
        packingNote: packMeta.packingNote,
        sumber: isAdmin ? "admin" : "web",
      };

      let serverBooking: any = null;
      try {
        const res = await fetch("/api/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payloadForApi),
        });
        const ct = res.headers.get("content-type") || "";
        if (res.ok && ct.includes("application/json")) {
          const json = await res.json();
          if (json?.booking) serverBooking = json.booking;
        }
      } catch {}

      const record = {
        ...payloadForApi,
        ...(serverBooking || {}),
        ...packMeta,
        noIssued: issuedId || serverBooking?.noIssued || "",
        status: isAdmin ? "confirmed" : serverBooking?.status || "pending",
        trackingStatus: "diproses",
        stageIndex: 0,
        armadaId: bkTipe === "ftl" ? armada?.id || bkArmadaId : "",
        armadaNama: bkTipe === "ftl" ? armada?.nama || "Charter FTL" : "Konsolidasi LTL",
        baselineKoli: koli,
        baselineWeight: berat,
        beratVolumetrik,
        beratChargeable,
        volumeM3,
        estimasiBiaya: totalTagihan,
        totalTagihan,
        promoLabel: bkPromoLabel || "",
        podLocked: false,
        mediaItems,
        auditLogs: [
          {
            time: nowWib(),
            text: `Order ${issuedId || serverBooking?.id || bkgId} (${bkTipe.toUpperCase()})${bkPromoLabel ? " [" + bkPromoLabel + "]" : ""} • ${packMeta.packingLabel} (${packMeta.packingRequirementLabel}).`,
          },
        ],
        milestones: buildFourMilestonesFrom8Stage(
          {
            asal: bkAsal.trim(),
            tujuan: bkTujuan.trim(),
            koli,
            beratKg: berat,
            volumeM3,
            armadaNama: bkTipe === "ftl" ? armada?.nama : "",
          },
          0,
          mediaItems
        ),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const nextBookings = [record, ...readJson<any[]>("sap_bookings_v2", []).filter((x) => x?.id !== record.id)];
      localStorage.setItem("sap_bookings_v2", JSON.stringify(nextBookings));
      setBookings(nextBookings);
      addWatchedTrackingCode(issuedId || record.id);

      const cl = (window as any).__SOLAP_CLOUD;
      if (cl?.notifyBookingCreated) await cl.notifyBookingCreated(record);
      if (isAdmin && cl) {
        if (cl.pushPatchToCloud) {
          await cl.pushPatchToCloud({ bookings: nextBookings }).catch(() => {});
        }
        if (cl.savePublicTracking) {
          const pubCodes = Array.from(new Set([issuedId, record.id].filter((x) => x && x.length >= 2)));
          await cl.savePublicTracking(pubCodes, {
            status: "diproses",
            originCity: record.asal,
            destCity: record.tujuan,
            moda: record.moda,
            koli,
            weightKg: berat,
            milestones: record.milestones,
          });
        }
      }
      try {
        window.dispatchEvent(new CustomEvent("solap-cloud-hydrated"));
      } catch {}

      setShowBookModal(false);
      setBkPengirim("");
      setBkHp("");
      setBkPenerima("");
      setBkHpPenerima("");
      setBkAlamatPickup("");
      setBkTujuan("");
      setBkBarang("");
      setBkCatatan("");
      setBkBiayaPacking("");
      setBkPackingNote("");
      setBkPhoto("");
      setBkPromoLabel("");
      setBkPromoDiscount(0);
      setRemoteTrackedItem(null);
      setSelectedCode(issuedId || record.id);
      setTrackSearchInput(issuedId || record.id);
      setActiveTab("tracking");
      flashToast(
        isAdmin
          ? `Resi ${issuedId || record.id} (${bkTipe.toUpperCase()}) masuk antrean & tersinkron!`
          : `Booking ${bkTipe.toUpperCase()} dibuat & tersinkron: ${record.id}`
      );
    } catch {
      flashToast("Tersimpan di perangkat. Akan tersinkron otomatis saat online.");
    } finally {
      setBkSaving(false);
    }
  }

  async function handleSavePackingModal(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTrackItem || !isAdmin) return;
    setPkSaving(true);
    try {
      const biayaNum = Math.max(0, Math.round(Number(pkBiaya) || 0));
      const patchMeta = buildPackingMetadataPatch(activeTrackItem.raw || activeTrackItem, {
        packingType: pkType,
        packingRateTier: pkTier,
        packingStatus: pkStatus,
        biayaPacking: biayaNum,
        packingNote: pkNote.trim(),
      });
      const nowIso = new Date().toISOString();
      const source: "bookings" | "shipments" = activeTrackItem.kind === "shipment" ? "shipments" : "bookings";

      const cl = (window as any).__SOLAP_CLOUD;
      try {
        const tok = await cl?.getIdToken?.().catch(() => "");
        if (tok) {
          await fetch(`/api/company/packing/${source}/${encodeURIComponent(activeTrackItem.id)}`, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${tok}`,
            },
            body: JSON.stringify({
              packingType: pkType,
              packingRateTier: pkTier,
              packingStatus: pkStatus,
              biayaPacking: biayaNum,
              packingNote: pkNote.trim(),
            }),
          });
        }
      } catch {}

      const auditEntry = {
        time: nowWib(),
        text: `Packing diperbarui: ${patchMeta.packingLabel} (${PACKING_STATUS_LABELS[pkStatus]})${biayaNum > 0 ? " • " + formatRp(biayaNum) : ""}.`,
      };
      const nextAudits = [auditEntry, ...(activeTrackItem.auditLogs || [])].slice(0, 30);

      const curShipments = readJson<any[]>("sap_shipments_v2", []);
      const curBookings = readJson<any[]>("sap_bookings_v2", []);
      let touchedS = false;
      let touchedB = false;

      const updatedShipments = curShipments.map((s) => {
        const sCode = String(s?.noResi || s?.noIssued || s?.id || "").trim().toUpperCase();
        if (s?.id === activeTrackItem.id || sCode === activeTrackItem.code) {
          touchedS = true;
          return { ...s, ...patchMeta, packingUpdatedAt: nowIso, auditLogs: nextAudits, updatedAt: nowIso };
        }
        return s;
      });
      const updatedBookings = curBookings.map((b) => {
        const bCode = String(b?.noIssued || b?.shipmentId || b?.id || "").trim().toUpperCase();
        if (b?.id === activeTrackItem.id || bCode === activeTrackItem.code) {
          touchedB = true;
          return { ...b, ...patchMeta, packingUpdatedAt: nowIso, auditLogs: nextAudits, updatedAt: nowIso };
        }
        return b;
      });

      if (touchedS) {
        localStorage.setItem("sap_shipments_v2", JSON.stringify(updatedShipments));
        setShipments(updatedShipments);
      }
      if (touchedB) {
        localStorage.setItem("sap_bookings_v2", JSON.stringify(updatedBookings));
        setBookings(updatedBookings);
      }
      if (cl?.pushPatchToCloud) {
        const cp: Record<string, any> = {};
        if (touchedS) cp.shipments = updatedShipments;
        if (touchedB) cp.bookings = updatedBookings;
        if (Object.keys(cp).length > 0) await cl.pushPatchToCloud(cp).catch(() => {});
      }
      try {
        window.dispatchEvent(new CustomEvent("solap-cloud-hydrated"));
      } catch {}
      setShowPackingModal(false);
      flashToast("Data packing tersimpan & tersinkron ke Website & Cloud!");
    } finally {
      setPkSaving(false);
    }
  }

  function openPromoAdminModal() {
    const full = readPromoConfig(true);
    setPaTitle(full.title || "Kirim Paket Lebih Hemat, Lebih Cepat");
    setPaSubtitle(full.subtitle || "");
    setPaEventEnabled(Boolean(full.eventBanner?.enabled));
    setPaEventLabel(full.eventBanner?.label || "");
    setPaEventSub(full.eventBanner?.subtitle || "");
    setPaEventStart(full.eventBanner?.startDate || "");
    setPaEventEnd(full.eventBanner?.endDate || "");
    setPaItems(Array.isArray(full.items) ? full.items : []);
    setPaEditId("");
    setPaBadge("PROMO");
    setPaColor("green");
    setPaTipe("promo");
    setPaModa("darat");
    setPaAsal("Tangerang Raya");
    setPaTujuan("");
    setPaHarga("");
    setPaSatuan("/kg");
    setPaEstimasi("1-3 Hari Kerja");
    setPaPaketDetail("");
    setPaCatatan("Tarif resmi SOLAP");
    setShowPromoAdminModal(true);
  }

  async function persistPromoSettingsAll(nextItems: any[]) {
    setPaSaving(true);
    try {
      const existingRaw = readJson<any>("sap_promo_banner_v1", {}) || {};
      const nextCfg = {
        ...existingRaw,
        title: paTitle.trim() || "Kirim Paket Lebih Hemat, Lebih Cepat",
        subtitle: paSubtitle.trim(),
        ctaText: existingRaw.ctaText || "Pesan Sekarang",
        contactText: existingRaw.contactText || "Hubungi kami untuk penawaran terbaik",
        items: nextItems,
        eventBanner: {
          ...(existingRaw.eventBanner || {}),
          enabled: paEventEnabled,
          label: paEventLabel.trim(),
          subtitle: paEventSub.trim(),
          startDate: paEventStart.trim(),
          endDate: paEventEnd.trim(),
        },
      };
      try {
        localStorage.setItem("sap_promo_banner_v1", JSON.stringify(nextCfg));
        window.dispatchEvent(new CustomEvent("solap-promo-updated", { detail: nextCfg }));
      } catch {}
      setPromoCfg(readPromoConfig());

      const cl = (window as any).__SOLAP_CLOUD;
      try {
        const tok = await cl?.getIdToken?.().catch(() => "");
        if (tok) {
          await fetch("/api/store-data", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${tok}`,
            },
            body: JSON.stringify({ promoBanner: nextCfg }),
          });
        }
      } catch {}
      if (cl?.savePromoBanner) {
        const res = await cl.savePromoBanner(nextCfg);
        if (res?.synced) {
          flashToast("Dashboard Promo tersimpan & sinkron Cloud + Website!");
          return;
        }
      }
      flashToast("Dashboard Promo tersimpan & disinkronkan!");
    } finally {
      setPaSaving(false);
    }
  }

  async function handleSavePromoItemForm(e: React.FormEvent) {
    e.preventDefault();
    if (!paTujuan.trim()) {
      flashToast("Kota tujuan promo wajib diisi.");
      return;
    }
    const item = {
      id: paEditId || `PRM-${Date.now().toString(36).toUpperCase().slice(-5)}`,
      badge: paBadge.trim().toUpperCase() || "PROMO",
      color: paColor,
      moda: paModa,
      asal: paAsal.trim() || "Tangerang Raya",
      tujuan: paTujuan.trim(),
      harga: Math.max(0, Math.round(Number(paHarga) || 0)),
      satuan: paSatuan.trim() || "/kg",
      estimasi: paEstimasi.trim() || "1-3 Hari Kerja",
      catatan: paCatatan.trim(),
      tipe: paTipe,
      paketDetail: paPaketDetail.trim(),
      active: true,
    };
    const nextList = [...paItems];
    const idx = nextList.findIndex((x) => x.id === paEditId);
    if (idx >= 0) nextList[idx] = { ...nextList[idx], ...item };
    else nextList.unshift(item);
    setPaItems(nextList);
    setPaEditId("");
    setPaTujuan("");
    setPaHarga("");
    setPaPaketDetail("");
    await persistPromoSettingsAll(nextList);
  }

  async function handleAddGoodsMedia(file: File | null) {
    if (!file || !activeTrackItem || !isAdmin) return;
    const isVideo = file.type.startsWith("video/");
    const stageName = STAGES_8[activeTrackItem.stageIndex]?.name || "Pickup";
    const time = nowWib();

    if (isVideo) {
      const objUrl = URL.createObjectURL(file);
      const nextMedia: MediaItem[] = [
        ...(activeTrackItem.mediaItems || []),
        {
          id: `vid_${Date.now()}`,
          type: "video",
          stage: stageName,
          label: `Video ${stageName}`,
          duration: "Baru",
          time,
          src: makePlaceholderSvg(`VIDEO ${stageName.toUpperCase()}`, file.name.slice(0, 18), "#F59E0B", true),
          videoUrl: objUrl,
          note: `Video diunggah pada tahap ${stageName}.`,
        },
      ];
      await persistItemMutation(activeTrackItem, {
        mediaItems: nextMedia,
        auditText: `Unggah video pada tahap ${stageName}.`,
      });
      flashToast(`Video ditambahkan ke tahap ${stageName}.`);
      return;
    }

    try {
      const compressor = (window as any).__SOLAP_COMPRESS_IMAGE;
      const src =
        typeof compressor === "function"
          ? await compressor(file)
          : await new Promise<string>((resolve) => {
              const r = new FileReader();
              r.onload = () => resolve(String(r.result || ""));
              r.readAsDataURL(file);
            });
      const nextMedia: MediaItem[] = [
        ...(activeTrackItem.mediaItems || []),
        {
          id: `img_${Date.now()}`,
          type: "image",
          stage: stageName,
          label: `Foto ${stageName}`,
          time,
          src,
          note: `Foto diunggah pada tahap ${stageName}.`,
        },
      ];
      await persistItemMutation(activeTrackItem, {
        mediaItems: nextMedia,
        auditText: `Unggah foto pada tahap ${stageName}.`,
      });
      flashToast(`Foto ditambahkan ke tahap ${stageName}.`);
    } catch {
      flashToast("Gagal memproses foto.");
    }
  }

  async function handleSaveKoliVerification(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTrackItem || !isAdmin) return;
    const k = Math.max(1, parseInt(kvKoli, 10) || 1);
    const w = Math.max(0.1, parseFloat(kvWeight) || 0.1);
    const p = Math.max(1, parseFloat(kvP) || 1);
    const l = Math.max(1, parseFloat(kvL) || 1);
    const t = Math.max(1, parseFloat(kvT) || 1);
    const cbm = Number(((p * l * t * k) / 1000000).toFixed(3));
    await persistItemMutation(activeTrackItem, {
      koli: k,
      weightKg: w,
      panjangCm: p,
      lebarCm: l,
      tinggiCm: t,
      volumeM3: cbm,
      stageIndex: Math.max(activeTrackItem.stageIndex, 2),
      auditText: `Verifikasi Tahap 3: ${k} Koli, ${w} kg (${cbm.toFixed(3)} m³).`,
    });
    setShowKoliModal(false);
    flashToast("Verifikasi Koli, Kilo & Volume tersimpan.");
  }

  async function handleConfirmPod(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTrackItem || !isAdmin) return;
    const receiver = podReceiver.trim() || "Penerima Terverifikasi";
    const note = podNote.trim() || "POD terkonfirmasi.";
    const time = nowWib();
    const imgSrc =
      podPhotoUrl || makePlaceholderSvg("BUKTI POD", `${receiver} • ${activeTrackItem.code}`, "#14B8A6", false);
    const nextMedia: MediaItem[] = [
      ...(activeTrackItem.mediaItems || []),
      {
        id: `pod_${Date.now()}`,
        type: "image",
        stage: "Barang Di Terima Cust",
        label: "Bukti POD",
        time,
        src: imgSrc,
        note: `Penerima: ${receiver}. ${note}`,
      },
    ];
    await persistItemMutation(activeTrackItem, {
      stageIndex: 7,
      podLocked: true,
      podData: { receiver, note, time, photoUrl: imgSrc },
      mediaItems: nextMedia,
      auditText: `POD dikonfirmasi oleh ${receiver} & Audit Log terkunci.`,
    });
    setShowPodModal(false);
    setPodReceiver("");
    setPodNote("");
    flashToast("POD dikonfirmasi! Status selesai & Audit Log terkunci.");
  }

  function handleShareActive() {
    const code = activeTrackItem?.code || "SOLAP-CARGO";
    const text = `Tracking SOLAP Cargo (${code}) - Tujuan: ${activeTrackItem?.tujuan || "Indonesia"}`;
    if (navigator.share) {
      navigator.share({ title: `Resi ${code}`, text, url: window.location.href }).catch(() => {});
    } else if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(`${text} • ${window.location.href}`).catch(() => {});
      flashToast(`Resi ${code} disalin & siap dibagikan.`);
    } else {
      flashToast(`Resi ${code} siap dibagikan.`);
    }
  }

  function handleSecretBrandTap() {
    if (isAdmin) return;
    const now = Date.now();
    secretTapRef.current = secretTapRef.current.filter((t) => now - t < 2500);
    secretTapRef.current.push(now);
    if (secretTapRef.current.length >= 5) {
      secretTapRef.current = [];
      handleCeoLogin();
    }
  }

  async function handleCeoLogin() {
    try {
      const st = await (window as any).__SOLAP_CLOUD?.signInWithGoogle?.();
      if (st?.isAdmin) {
        setCloudState(st);
        await (window as any).__SOLAP_CLOUD?.pullAllFromCloud?.().catch(() => {});
        refreshFromLocal();
        setActiveTab("beranda");
        flashToast("Mode Hub Operasional CEO aktif!");
      } else {
        flashToast("Akses ditolak. Gunakan akun Google CEO resmi.");
      }
    } catch (err: any) {
      flashToast(err?.message || "Login Google dibatalkan.");
    }
  }

  async function handleCeoLogout() {
    try {
      await (window as any).__SOLAP_CLOUD?.signOutCloud?.();
      setCloudState({ isAdmin: false, signedIn: false });
      setActiveTab("beranda");
      flashToast("Keluar dari Mode CEO.");
    } catch {}
  }

  function jumpToFullWebsiteSection(scrollId?: string, clickAdminBtn?: boolean) {
    setShowFullWebsite(true);
    setTimeout(() => {
      if (clickAdminBtn) {
        const btns = Array.from(document.querySelectorAll("header button, footer span"));
        const panelBtn = btns.find((el) => /Panel/i.test(el.textContent || ""));
        if (panelBtn instanceof HTMLElement) panelBtn.click();
      }
      if (scrollId) {
        const el = document.getElementById(scrollId);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }, 140);
  }

  if (!isMobileEnv) return null;

  if (showFullWebsite) {
    return (
      <div className="solap-mob-backbar">
        <button
          type="button"
          className="solap-mob-backbtn"
          onClick={() => {
            setShowFullWebsite(false);
            refreshFromLocal();
          }}
        >
          <ArrowLeft size={14} />
          <span>Kembali ke Aplikasi HP</span>
        </button>
        <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.9 }}>
          {isAdmin ? "Mode Website & CEO" : "Mode Website"}
        </span>
      </div>
    );
  }

  const headerTitles: Record<AppTab, string> = {
    beranda: "Beranda Operasional",
    pesanan: isAdmin ? "Daftar Pesanan LTL & FTL" : "Tarif LTL & Armada FTL",
    tracking: "Detail Lacak Pesanan",
    history: isAdmin ? "Audit Log & Akun CEO" : "Riwayat Pengiriman & Booking",
  };

  const trackDiscrepancy = Boolean(
    activeTrackItem &&
      (activeTrackItem.koli !== activeTrackItem.baselineKoli ||
        Math.abs(activeTrackItem.weightKg - activeTrackItem.baselineWeight) > 0.01)
  );
  const trackDivisor = activeTrackItem?.moda === "udara" ? 5000 : 4000;
  const trackVolKg = activeTrackItem
    ? ((activeTrackItem.panjangCm * activeTrackItem.lebarCm * activeTrackItem.tinggiCm) / trackDivisor) *
      activeTrackItem.koli
    : 0;
  const trackPct = activeTrackItem ? Math.round(((activeTrackItem.stageIndex + 1) / STAGES_8.length) * 100) : 0;

  return (
    <div className="solap-mob-root">
      {toastMsg && (
        <div className="solap-mob-toast" role="status">
          <span style={{ width: 8, height: 8, borderRadius: 9999, background: "#14b8a6", flexShrink: 0 }} />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* STICKY PROTOTYPE HEADER */}
      <header className="solap-mob-topbar">
        <div className="solap-mob-topbar-inner">
          <button
            type="button"
            className="solap-mob-iconbtn"
            aria-label={activeTab === "tracking" ? "Kembali ke Pesanan" : "Buka Beranda"}
            onClick={() => setActiveTab(activeTab === "tracking" ? "pesanan" : "beranda")}
          >
            {activeTab === "beranda" ? (
              <img src="/pwa-192x192.png" alt="SOLAP" className="solap-mob-logo-sm" />
            ) : (
              <ArrowLeft size={16} />
            )}
          </button>

          <div style={{ minWidth: 0, flex: 1, textAlign: "center" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 800,
                  letterSpacing: "0.12em",
                  textTransform: "uppercase",
                  color: "#5eead4",
                }}
              >
                SOLUTION ALL PEOPLE
              </span>
              {activeTrackItem?.podLocked && activeTab === "tracking" && (
                <span className="solap-mob-badge solap-mob-badge-emerald">
                  <Lock size={9} />
                  <span>TERKUNCI</span>
                </span>
              )}
              {isAdmin && (
                <span className="solap-mob-badge solap-mob-badge-amber">HUB PRO</span>
              )}
            </div>
            <p
              style={{
                margin: 0,
                fontSize: 13,
                fontWeight: 800,
                color: "#ffffff",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {headerTitles[activeTab]}
            </p>
            <p
              className="solap-mob-tabular"
              style={{ margin: 0, fontSize: 10, fontWeight: 600, color: "#94a3b8" }}
            >
              {activeTab === "tracking" && activeTrackItem
                ? `${activeTrackItem.code} • ${activeTrackItem.tipeMuatan.toUpperCase()}`
                : isAdmin
                  ? "Pasar Kemis, Tangerang • Online"
                  : "SOLAP Cargo LTL & FTL Resmi"}
            </p>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              type="button"
              className="solap-mob-iconbtn"
              style={{ position: "relative" }}
              aria-label="Pusat Notifikasi Promo & Kiriman"
              onClick={() => openNotificationCenterModal()}
            >
              <Bell size={15} />
              {unreadNotifs > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: -4,
                    right: -4,
                    minWidth: 16,
                    height: 16,
                    padding: "0 4px",
                    borderRadius: 9999,
                    background: "#ef4444",
                    color: "#ffffff",
                    fontSize: 9.5,
                    fontWeight: 900,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    border: "1.5px solid #071324",
                  }}
                >
                  {unreadNotifs > 9 ? "9+" : unreadNotifs}
                </span>
              )}
            </button>
            <button
              type="button"
              className="solap-mob-iconbtn"
              aria-label="Bagikan Resi"
              onClick={handleShareActive}
            >
              <Share2 size={15} />
            </button>
          </div>
        </div>
      </header>

      <main className="solap-mob-container">
        {/* ================= TAB 1: BERANDA ================= */}
        {activeTab === "beranda" && (
          <>
            <div className="solap-mob-locbar">
              <div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}>
                <MapPin size={13} color="#14b8a6" style={{ flexShrink: 0 }} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {isAdmin ? "Hub: " : "Area: "}
                  <strong>{isAdmin ? "Pasar Kemis, Tangerang" : "Tangerang Raya & Seluruh Indonesia"}</strong>
                </span>
              </div>
              <span>
                Status: <span className="solap-mob-online">Online</span>
              </span>
            </div>

            {/* RINGKASAN KPI */}
            <article className="solap-mob-glass">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <div>
                  <div style={{ fontSize: 10, fontWeight: 800, color: "#5eead4", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                    {isAdmin ? "Statistik Operasional Hub" : "Layanan Pengiriman Cargo"}
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: "#ffffff", marginTop: 2 }}>
                    {isAdmin ? "Antrean LTL & FTL Hari Ini" : "Pilih Pengiriman LTL atau Sewa FTL"}
                  </div>
                </div>
                <span className="solap-mob-badge solap-mob-badge-teal">
                  {isAdmin ? `${queueItems.length} Order` : `${rates.length || 20}+ Rute`}
                </span>
              </div>

              <div className="solap-mob-stat3">
                {isAdmin ? (
                  <>
                    <div className="solap-mob-stat3-tile" style={{ borderColor: "rgba(245, 158, 11, 0.4)" }}>
                      <span style={{ fontSize: 10, color: "#94a3b8", fontWeight: 700 }}>Tampung</span>
                      <span style={{ fontSize: 16, fontWeight: 800, color: "#fcd34d" }}>
                        {adminStats.tampungKoli} Koli
                      </span>
                    </div>
                    <div className="solap-mob-stat3-tile" style={{ borderColor: "rgba(20, 184, 166, 0.4)" }}>
                      <span style={{ fontSize: 10, color: "#94a3b8", fontWeight: 700 }}>Transit</span>
                      <span style={{ fontSize: 16, fontWeight: 800, color: "#5eead4" }}>
                        {adminStats.transitCount}
                      </span>
                    </div>
                    <div className="solap-mob-stat3-tile" style={{ borderColor: "rgba(16, 185, 129, 0.45)" }}>
                      <span style={{ fontSize: 10, color: "#94a3b8", fontWeight: 700 }}>Selesai POD</span>
                      <span style={{ fontSize: 16, fontWeight: 800, color: "#6ee7b7" }}>
                        {adminStats.selesaiPod}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="solap-mob-stat3-tile" style={{ borderColor: "rgba(20, 184, 166, 0.4)" }}>
                      <span style={{ fontSize: 10, color: "#94a3b8", fontWeight: 700 }}>Cargo LTL</span>
                      <span style={{ fontSize: 14, fontWeight: 800, color: "#5eead4" }}>Eceran Kg/m³</span>
                    </div>
                    <div className="solap-mob-stat3-tile" style={{ borderColor: "rgba(245, 158, 11, 0.4)" }}>
                      <span style={{ fontSize: 10, color: "#94a3b8", fontWeight: 700 }}>Sewa FTL</span>
                      <span style={{ fontSize: 14, fontWeight: 800, color: "#fcd34d" }}>
                        {ftlCfg.fleets.length} Armada
                      </span>
                    </div>
                    <div className="solap-mob-stat3-tile" style={{ borderColor: "rgba(16, 185, 129, 0.4)" }}>
                      <span style={{ fontSize: 10, color: "#94a3b8", fontWeight: 700 }}>Moda</span>
                      <span style={{ fontSize: 12.5, fontWeight: 800, color: "#6ee7b7" }}>Darat•Laut•Udara</span>
                    </div>
                  </>
                )}
              </div>
            </article>

            {/* 2 PRIMARY LTL & FTL ACTION TILES */}
            <div className="solap-mob-hero2">
              <button
                type="button"
                className="solap-mob-action-tile solap-mob-action-teal"
                onClick={() => openBookModalWith({ tipe: "ltl" })}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                  <Package size={22} color="#5eead4" />
                  <span className="solap-mob-badge solap-mob-badge-teal">LTL</span>
                </div>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 800 }}>
                    {isAdmin ? "Terima LTL / Drop-Off" : "Booking Cargo LTL"}
                  </div>
                  <div style={{ fontSize: 10, color: "#cbd5e1", marginTop: 2 }}>
                    Kirim eceran per kg / koli
                  </div>
                </div>
              </button>

              <button
                type="button"
                className="solap-mob-action-tile solap-mob-action-amber"
                onClick={() => openBookModalWith({ tipe: "ftl" })}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                  <Truck size={22} color="#fcd34d" />
                  <span className="solap-mob-badge solap-mob-badge-amber">FTL</span>
                </div>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 800 }}>
                    {isAdmin ? "Input Charter FTL" : "Sewa Truk FTL (m³)"}
                  </div>
                  <div style={{ fontSize: 10, color: "#cbd5e1", marginTop: 2 }}>
                    Blind Van s/d Wingbox full
                  </div>
                </div>
              </button>
            </div>

            {/* COMPANY PROFILE & VIDEO DEMO RESMI BAR */}
            <div
              style={{
                background: "linear-gradient(135deg, rgba(7, 41, 71, 0.85) 0%, rgba(11, 93, 148, 0.7) 100%)",
                border: "1px solid rgba(120, 188, 232, 0.4)",
                borderRadius: 16,
                padding: "11px 14px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                boxShadow: "0 6px 18px rgba(0, 0, 0, 0.25)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <div
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    background: "#ffffff",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    boxShadow: "0 2px 6px rgba(0,0,0,0.2)",
                  }}
                >
                  <Building2 size={20} color="#072947" />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: "#ffffff" }}>
                    Company Profile &amp; Video Demo
                  </div>
                  <div style={{ fontSize: 10.5, color: "#cbd5e1" }}>
                    Dokumen A4 5 Hal · {isAdmin ? "Edit, Cetak & Video" : "Lihat Saja & Video"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openCompanyProfileModal()}
                style={{
                  background: "linear-gradient(180deg, #f59e0b 0%, #d97706 100%)",
                  color: "#071e36",
                  border: 0,
                  borderRadius: 8,
                  padding: "7px 12px",
                  fontSize: 11.5,
                  fontWeight: 900,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                  boxShadow: "0 2px 8px rgba(245, 158, 11, 0.35)",
                }}
              >
                Buka Dokumen
              </button>
            </div>

            {/* PROMO AKTIF (LTL & FTL PROMO) */}
            <article id="solap-mob-promo-card" className="solap-mob-glass">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Tag size={15} color="#fcd34d" style={{ flexShrink: 0 }} />
                    <h2 style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {promoCfg.title || "Promo SOLAP Cargo"}
                    </h2>
                  </div>
                  {promoCfg.subtitle && (
                    <div style={{ fontSize: 10, color: "#94a3b8", marginTop: 2 }}>{promoCfg.subtitle}</div>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  {isAdmin && (
                    <button
                      type="button"
                      className="solap-mob-btn solap-mob-btn-amber"
                      style={{ padding: "5px 8px", fontSize: 10 }}
                      onClick={openPromoAdminModal}
                    >
                      <Sliders size={11} />
                      <span>Kelola Promo</span>
                    </button>
                  )}
                  <span className="solap-mob-badge solap-mob-badge-amber">
                    {promoShowcase.cards.length} Penawaran
                  </span>
                </div>
              </div>

              {promoShowcase.eventLive && (
                <div className="solap-mob-event-strip">
                  <Tag size={18} color="#fcd34d" style={{ flexShrink: 0 }} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 800, color: "#fde68a" }}>
                      {promoShowcase.eventLive.label || "Promo Spesial SOLAP"}
                    </div>
                    {promoShowcase.eventLive.subtitle && (
                      <div style={{ fontSize: 10, color: "#e2e8f0", marginTop: 1 }}>
                        {promoShowcase.eventLive.subtitle}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="solap-mob-pill-row">
                {(
                  [
                    ["semua", "Semua"],
                    ["ltl", "Promo LTL"],
                    ["ftl", "Promo FTL"],
                  ] as ["semua" | "ltl" | "ftl", string][]
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    className={`solap-mob-pill ${promoFilter === k ? (k === "ftl" ? "active-amber" : "active") : ""}`}
                    onClick={() => setPromoFilter(k)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="solap-mob-promo-scroll">
                {promoShowcase.cards
                  .filter((pc) => {
                    if (promoFilter === "ltl") return !pc.isFtl;
                    if (promoFilter === "ftl") return Boolean(pc.isFtl);
                    return true;
                  })
                  .map((pc) => (
                    <div key={pc.id} className={`solap-mob-promo-card tone-${pc.color}`}>
                      <div style={{ display: "grid", gap: 6 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                          <span
                            className={`solap-mob-badge ${
                              pc.color === "gold" || pc.color === "orange"
                                ? "solap-mob-badge-amber"
                                : "solap-mob-badge-emerald"
                            }`}
                          >
                            {pc.badge}
                          </span>
                          <span style={{ fontSize: 10, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase" }}>
                            {pc.isFtl ? "FTL" : pc.moda}
                          </span>
                        </div>
                        <div style={{ fontSize: 12.5, fontWeight: 800, color: "#ffffff" }}>
                          {pc.asal} → {pc.tujuan}
                        </div>
                        <div className="solap-mob-tabular" style={{ fontSize: 16, fontWeight: 800, color: "#fcd34d" }}>
                          {pc.isFtl ? pc.discountLabel : `${formatRp(pc.harga)}${pc.satuan}`}
                        </div>
                        <div style={{ fontSize: 10.5, color: "#cbd5e1", lineHeight: 1.35 }}>
                          {pc.estimasi} • {pc.paketDetail || pc.catatan}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`solap-mob-btn ${pc.isFtl ? "solap-mob-btn-amber" : "solap-mob-btn-teal"}`}
                        style={{ width: "100%", padding: "8px 10px", fontSize: 11 }}
                        onClick={() => applyPromoCard(pc)}
                      >
                        Ambil Promo
                      </button>
                    </div>
                  ))}
              </div>
            </article>

            {/* QUICK KALKULATOR LTL & FTL (MATCHING WEBSITE) */}
            <article className="solap-mob-glass">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Calculator size={16} color="#5eead4" />
                  <h2 style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: "#ffffff" }}>
                    Kalkulator Ongkir LTL &amp; FTL
                  </h2>
                </div>
                <span className="solap-mob-badge solap-mob-badge-slate">Sesuai Website</span>
              </div>

              <div className="solap-mob-seg">
                <button
                  type="button"
                  className={`solap-mob-seg-btn ${calcMode === "ltl" ? "active-teal" : ""}`}
                  onClick={() => setCalcMode("ltl")}
                >
                  LTL (Volumetrik &amp; Kg)
                </button>
                <button
                  type="button"
                  className={`solap-mob-seg-btn ${calcMode === "ftl" ? "active-amber" : ""}`}
                  onClick={() => setCalcMode("ftl")}
                >
                  FTL (Kubikasi m³ &amp; Truk)
                </button>
              </div>

              {/* SHARED DIMENSI INPUTS */}
              <div className="solap-mob-dim-row">
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 9.5, color: "#94a3b8", marginBottom: 3 }}>P (cm)</div>
                  <input
                    type="number"
                    inputMode="decimal"
                    className="solap-mob-dim-input"
                    value={dimP}
                    onChange={(e) => setDimP(e.target.value)}
                  />
                </div>
                <span style={{ color: "#64748b", paddingTop: 14 }}>×</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 9.5, color: "#94a3b8", marginBottom: 3 }}>L (cm)</div>
                  <input
                    type="number"
                    inputMode="decimal"
                    className="solap-mob-dim-input"
                    value={dimL}
                    onChange={(e) => setDimL(e.target.value)}
                  />
                </div>
                <span style={{ color: "#64748b", paddingTop: 14 }}>×</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 9.5, color: "#94a3b8", marginBottom: 3 }}>T (cm)</div>
                  <input
                    type="number"
                    inputMode="decimal"
                    className="solap-mob-dim-input"
                    value={dimT}
                    onChange={(e) => setDimT(e.target.value)}
                  />
                </div>
              </div>

              <div className="solap-mob-btn-row">
                <div>
                  <div style={{ fontSize: 9.5, color: "#94a3b8", marginBottom: 3 }}>Jumlah Koli</div>
                  <input
                    type="number"
                    min="1"
                    className="solap-mob-input"
                    value={calcKoli}
                    onChange={(e) => setCalcKoli(e.target.value)}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 9.5, color: "#94a3b8", marginBottom: 3 }}>Berat Aktual (kg)</div>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    className="solap-mob-input"
                    value={calcWeight}
                    onChange={(e) => setCalcWeight(e.target.value)}
                  />
                </div>
              </div>

              {/* JENIS BARANG & CEK PACKING OTOMATIS */}
              <div className="solap-mob-btn-row">
                <div>
                  <div style={{ fontSize: 9.5, color: "#94a3b8", marginBottom: 3 }}>Jenis Barang (cek packing)</div>
                  <input
                    type="text"
                    placeholder="TV, Kaca, Mesin, Dus..."
                    className="solap-mob-input"
                    value={calcGoodsName}
                    onChange={(e) => setCalcGoodsName(e.target.value)}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 9.5, color: "#94a3b8", marginBottom: 3 }}>Opsi Packing</div>
                  <select
                    className="solap-mob-input"
                    value={calcPackingType}
                    onChange={(e) => setCalcPackingType(e.target.value as "AUTO" | PackingType)}
                  >
                    <option value="AUTO">Otomatis ({calcOutput.packingEval.packingLabel})</option>
                    {(Object.keys(PACKING_TYPE_LABELS) as PackingType[]).map((pt) => (
                      <option key={pt} value={pt}>
                        {PACKING_TYPE_LABELS[pt]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {calcOutput.packingEval.packingType === "kayu" && (
                <div className="solap-mob-pill-row">
                  <button
                    type="button"
                    className={`solap-mob-pill ${calcPackingTier === "umum" ? "active" : ""}`}
                    onClick={() => setCalcPackingTier("umum")}
                  >
                    Kayu Umum (Rp3rb–4.5rb/cm)
                  </button>
                  <button
                    type="button"
                    className={`solap-mob-pill ${calcPackingTier === "berat" ? "active-amber" : ""}`}
                    onClick={() => setCalcPackingTier("berat")}
                  >
                    Kayu Barang Berat (Rp8rb–12rb/cm)
                  </button>
                </div>
              )}

              <div
                className="solap-mob-subcard solap-mob-tabular"
                style={{
                  borderColor: calcOutput.packingEval.packingRequired
                    ? "rgba(245, 158, 11, 0.45)"
                    : "rgba(20, 184, 166, 0.35)",
                  background: calcOutput.packingEval.packingRequired
                    ? "rgba(245, 158, 11, 0.08)"
                    : "rgba(15, 23, 42, 0.72)",
                  fontSize: 10.5,
                  display: "grid",
                  gap: 3,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <span style={{ fontWeight: 800, color: calcOutput.packingEval.packingRequired ? "#fcd34d" : "#5eead4" }}>
                    {calcOutput.packingEval.packingRequirementLabel} • {calcOutput.packingEval.packingLabel}
                  </span>
                  <span style={{ color: "#94a3b8" }}>{calcOutput.packingEval.packingCategory}</span>
                </div>
                <div style={{ color: "#cbd5e1", lineHeight: 1.4 }}>
                  Rumus Kayu (P+L+T)÷3 = <strong>{calcOutput.packingEval.packingAvgCm} cm</strong> • Est. Packing Kayu{" "}
                  <strong style={{ color: "#fcd34d" }}>
                    {formatRp(calcOutput.packingEval.packingEstMin)}–{formatRp(calcOutput.packingEval.packingEstMax)}
                  </strong>{" "}
                  (terpisah dari ongkir)
                </div>
              </div>

              {calcMode === "ltl" ? (
                <>
                  <div className="solap-mob-pill-row">
                    {(
                      [
                        ["darat", "Darat ÷4000"],
                        ["laut", "Laut ÷4000"],
                        ["udara5000", "Udara ÷5000"],
                        ["udara6000", "Udara ÷6000"],
                      ] as [ModaDiv, string][]
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        className={`solap-mob-pill ${ltlModa === k ? "active" : ""}`}
                        onClick={() => setLtlModa(k)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  <div className="solap-mob-subcard solap-mob-tabular" style={{ display: "grid", gap: 5, fontSize: 11.5 }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "#94a3b8" }}>Volume Total (CBM):</span>
                      <strong style={{ color: "#ffffff" }}>{calcOutput.m3.toFixed(3)} m³</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "#94a3b8" }}>Berat Volumetrik vs Tagih:</span>
                      <strong style={{ color: "#5eead4" }}>
                        {calcOutput.volKg} kg (Tagih {calcOutput.chargeKg} kg)
                      </strong>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        paddingTop: 5,
                        borderTop: "1px solid rgba(51, 65, 85, 0.7)",
                      }}
                    >
                      <span style={{ color: "#cbd5e1" }}>{calcOutput.ltlSampleLabel}:</span>
                      <strong style={{ color: "#fcd34d" }}>{formatRp(calcOutput.ltlEst)}</strong>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="solap-mob-btn solap-mob-btn-teal-solid"
                    style={{ width: "100%", padding: "10px 12px" }}
                    onClick={() => openBookModalWith({ tipe: "ltl", useCalc: true })}
                  >
                    <Package size={14} />
                    <span>Booking LTL dengan Ukuran Ini</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="solap-mob-btn-row">
                    <input
                      type="text"
                      placeholder="Asal (Tangerang Raya)"
                      className="solap-mob-input"
                      value={ftlAsal}
                      onChange={(e) => setFtlAsal(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder="Kota Tujuan (mis. Surabaya)"
                      className="solap-mob-input"
                      value={ftlTujuan}
                      onChange={(e) => setFtlTujuan(e.target.value)}
                    />
                  </div>
                  <div className="solap-mob-btn-row">
                    <input
                      type="text"
                      placeholder="Kabupaten / Kec (opsional)"
                      className="solap-mob-input"
                      value={ftlKabupaten}
                      onChange={(e) => setFtlKabupaten(e.target.value)}
                    />
                    <select
                      className="solap-mob-input"
                      value={ftlExtraDrops}
                      onChange={(e) => setFtlExtraDrops(e.target.value)}
                    >
                      <option value="0">1 Titik (Direct)</option>
                      <option value="1">+1 Titik Multi-Drop</option>
                      <option value="2">+2 Titik Multi-Drop</option>
                      <option value="3">+3 Titik Multi-Drop</option>
                    </select>
                  </div>

                  <div>
                    <div style={{ fontSize: 10, color: "#94a3b8", marginBottom: 4 }}>
                      Pilih Armada FTL (Rekomendasi otomatis: {calcOutput.recommendedFleet.nama})
                    </div>
                    <select
                      className="solap-mob-input"
                      value={ftlSelectedArmadaId}
                      onChange={(e) => setFtlSelectedArmadaId(e.target.value)}
                    >
                      <option value="AUTO">
                        Otomatis — {calcOutput.recommendedFleet.nama} (Maks {calcOutput.recommendedFleet.kapasitasM3} m³)
                      </option>
                      {ftlCfg.fleets.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.nama} • {f.kapasitasM3} m³ / {f.kapasitasKg} kg
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="solap-mob-subcard solap-mob-tabular" style={{ display: "grid", gap: 5, fontSize: 11.5 }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "#94a3b8" }}>Armada FTL Terpilih:</span>
                      <strong style={{ color: "#fcd34d" }}>{calcOutput.chosenFleet.nama}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "#94a3b8" }}>Kapasitas &amp; Terpakai:</span>
                      <strong style={{ color: "#ffffff" }}>
                        {calcOutput.m3.toFixed(2)} / {calcOutput.chosenFleet.kapasitasM3} m³ ({calcOutput.loadPct}%)
                      </strong>
                    </div>
                    {calcOutput.bestPromo && calcOutput.bestDiscount > 0 && (
                      <div style={{ display: "flex", justifyContent: "space-between", color: "#6ee7b7" }}>
                        <span>Promo ({calcOutput.bestPromo.label}):</span>
                        <strong>-{formatRp(calcOutput.bestDiscount)}</strong>
                      </div>
                    )}
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        paddingTop: 5,
                        borderTop: "1px solid rgba(51, 65, 85, 0.7)",
                      }}
                    >
                      <span style={{ color: "#cbd5e1" }}>
                        {calcOutput.matchedRoute
                          ? `Tarif Rute (${calcOutput.matchedRoute.tujuan})`
                          : "Estimasi Tarif FTL"}
                        :
                      </span>
                      <strong style={{ color: "#fcd34d" }}>
                        {calcOutput.finalFtlPrice > 0 ? formatRp(calcOutput.finalFtlPrice) : "Hubungi CS / Penawaran"}
                      </strong>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="solap-mob-btn solap-mob-btn-amber-solid"
                    style={{ width: "100%", padding: "10px 12px" }}
                    onClick={() =>
                      openBookModalWith({
                        tipe: "ftl",
                        armadaId: calcOutput.chosenFleet.id,
                        asal: ftlAsal,
                        tujuan: ftlTujuan,
                        useCalc: true,
                      })
                    }
                  >
                    <Truck size={14} />
                    <span>Sewa / Booking {calcOutput.chosenFleet.nama}</span>
                  </button>
                </>
              )}
            </article>

            {/* ACTIVE TRACKING PREVIEW CARDS */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 2px" }}>
              <span style={{ fontSize: 13, fontWeight: 800, color: "#f8fafc" }}>
                {isAdmin ? "Order Aktif (Ketuk untuk Tracking 8-Tahap)" : "Lacak Pengiriman & Rute"}
              </span>
              <button
                type="button"
                onClick={() => setActiveTab("tracking")}
                style={{ background: "transparent", border: 0, color: "#5eead4", fontSize: 11, fontWeight: 800, cursor: "pointer" }}
              >
                Buka Tracking →
              </button>
            </div>

            {queueItems.length > 0 ? (
              queueItems.slice(0, 4).map((it) => (
                <article
                  key={it.code}
                  className="solap-mob-order-card"
                  style={{ cursor: "pointer" }}
                  onClick={() => {
                    setRemoteTrackedItem(null);
                    setSelectedCode(it.code);
                    setActiveTab("tracking");
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                      <span className="solap-mob-tabular" style={{ fontSize: 13, fontWeight: 800, color: "#ffffff" }}>
                        {it.code}
                      </span>
                      <span className={`solap-mob-badge ${it.tipeMuatan === "ftl" ? "solap-mob-badge-amber" : "solap-mob-badge-teal"}`}>
                        {it.tipeMuatan.toUpperCase()}
                      </span>
                    </div>
                    <span className={`solap-mob-badge ${it.podLocked ? "solap-mob-badge-emerald" : "solap-mob-badge-amber"}`}>
                      {it.podLocked ? "Selesai POD" : `Tahap ${it.stageIndex + 1}/8`}
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: "#cbd5e1" }}>
                    {it.asal} → <strong>{it.tujuan}</strong>
                  </div>
                  <div className="solap-mob-tabular" style={{ fontSize: 11, color: "#5eead4", fontWeight: 600 }}>
                    {it.koli} Koli • {it.weightKg} kg • {it.volumeM3.toFixed(3)} m³ • {STAGES_8[it.stageIndex]?.name}
                  </div>
                </article>
              ))
            ) : (
              <article className="solap-mob-glass" style={{ padding: 13 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: "#ffffff" }}>Lacak Resi Cepat</div>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    type="text"
                    placeholder="Contoh: BKG-1234 / ISS-1234"
                    className="solap-mob-input"
                    value={trackSearchInput}
                    onChange={(e) => setTrackSearchInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="solap-mob-btn solap-mob-btn-amber-solid"
                    onClick={() => handleLookupTracking()}
                  >
                    Lacak
                  </button>
                </div>
              </article>
            )}
          </>
        )}

        {/* ================= TAB 2: PESANAN (LTL & FTL) ================= */}
        {activeTab === "pesanan" && (
          <>
            <article className="solap-mob-glass">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>
                  {isAdmin ? "Kelola Pesanan LTL & FTL" : "Layanan LTL, Armada FTL & Pesanan"}
                </h2>
                <button
                  type="button"
                  className="solap-mob-btn solap-mob-btn-teal"
                  style={{ padding: "6px 10px", fontSize: 10.5 }}
                  onClick={() => openBookModalWith({ tipe: customerOrderSub === "ftl" ? "ftl" : "ltl" })}
                >
                  <Plus size={12} />
                  <span>Buat Order</span>
                </button>
              </div>

              <input
                type="search"
                className="solap-mob-input"
                placeholder={isAdmin ? "Cari BKG, ISS, pengirim, armada, atau tujuan..." : "Cari rute LTL, jenis truk FTL, atau resi..."}
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
              />

              {isAdmin ? (
                <div className="solap-mob-pill-row">
                  {(
                    [
                      ["semua", "Semua"],
                      ["ltl", "LTL"],
                      ["ftl", "FTL"],
                      ["packing", "Packing"],
                      ["tampung", "Tampung"],
                      ["transit", "Transit"],
                      ["selesai", "Selesai POD"],
                    ] as ["semua" | "ltl" | "ftl" | "packing" | "tampung" | "transit" | "selesai", string][]
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      className={`solap-mob-pill ${orderFilter === k ? (k === "ftl" || k === "packing" ? "active-amber" : "active") : ""}`}
                      onClick={() => setOrderFilter(k)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="solap-mob-pill-row">
                  <button
                    type="button"
                    className={`solap-mob-pill ${customerOrderSub === "ltl" ? "active" : ""}`}
                    onClick={() => setCustomerOrderSub("ltl")}
                  >
                    Tarif LTL
                  </button>
                  <button
                    type="button"
                    className={`solap-mob-pill ${customerOrderSub === "ftl" ? "active-amber" : ""}`}
                    onClick={() => setCustomerOrderSub("ftl")}
                  >
                    Armada FTL ({ftlCfg.fleets.length})
                  </button>
                  <button
                    type="button"
                    className={`solap-mob-pill ${customerOrderSub === "promo" ? "active-amber" : ""}`}
                    onClick={() => setCustomerOrderSub("promo")}
                  >
                    Promo ({promoShowcase.cards.length})
                  </button>
                  <button
                    type="button"
                    className={`solap-mob-pill ${customerOrderSub === "packing" ? "active" : ""}`}
                    onClick={() => setCustomerOrderSub("packing")}
                  >
                    Packing (5)
                  </button>
                  <button
                    type="button"
                    className={`solap-mob-pill ${customerOrderSub === "pesanan" ? "active" : ""}`}
                    onClick={() => setCustomerOrderSub("pesanan")}
                  >
                    Pesanan Saya ({queueItems.length})
                  </button>
                </div>
              )}
            </article>

            {isAdmin ? (
              filteredAdminQueue.length === 0 ? (
                <div className="solap-mob-glass" style={{ textAlign: "center", fontSize: 12, color: "#94a3b8" }}>
                  Belum ada pesanan sesuai filter.
                </div>
              ) : (
                filteredAdminQueue.map((it) => (
                  <article key={it.code} className="solap-mob-order-card">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span className="solap-mob-tabular" style={{ fontSize: 13, fontWeight: 800, color: "#ffffff" }}>
                          {it.code}
                        </span>
                        <span className={`solap-mob-badge ${it.tipeMuatan === "ftl" ? "solap-mob-badge-amber" : "solap-mob-badge-teal"}`}>
                          {it.tipeMuatan.toUpperCase()}
                        </span>
                        {it.promoLabel && (
                          <span className="solap-mob-badge solap-mob-badge-emerald">{it.promoLabel}</span>
                        )}
                      </div>
                      <span className={`solap-mob-badge ${it.podLocked ? "solap-mob-badge-emerald" : "solap-mob-badge-amber"}`}>
                        {it.podLocked ? "Selesai POD" : `Tahap ${it.stageIndex + 1}/8`}
                      </span>
                    </div>
                    <div style={{ fontSize: 11.5, color: "#cbd5e1" }}>
                      {it.pengirim} • {it.asal} → <strong>{it.tujuan}</strong>
                    </div>
                    <div className="solap-mob-tabular" style={{ fontSize: 11, color: "#5eead4", fontWeight: 600 }}>
                      {it.koli} Koli • {it.weightKg} kg • {it.volumeM3.toFixed(3)} m³ • {it.armadaNama}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 6,
                        fontSize: 10.5,
                        color: it.packingRequired ? "#fcd34d" : "#94a3b8",
                      }}
                    >
                      <span>
                        <Box size={11} style={{ verticalAlign: "middle", marginRight: 4 }} />
                        {it.packingLabel} • {PACKING_STATUS_LABELS[it.packingStatus as PackingStatus] || "Konfirmasi"}
                      </span>
                      <strong className="solap-mob-tabular" style={{ color: "#ffffff" }}>
                        {it.biayaPacking > 0 ? formatRp(it.biayaPacking) : it.packingRequirementLabel}
                      </strong>
                    </div>
                    <button
                      type="button"
                      className="solap-mob-btn solap-mob-btn-teal"
                      style={{ width: "100%", marginTop: 4 }}
                      onClick={() => {
                        setRemoteTrackedItem(null);
                        setSelectedCode(it.code);
                        setActiveTab("tracking");
                      }}
                    >
                      Kelola Detail 8-Tahap, Packing &amp; POD
                    </button>
                  </article>
                ))
              )
            ) : customerOrderSub === "ftl" ? (
              <>
                {ftlCfg.fleets
                  .filter((f) => {
                    const q = orderSearch.trim().toLowerCase();
                    if (!q) return true;
                    return f.nama.toLowerCase().includes(q) || f.estimasiRute.toLowerCase().includes(q);
                  })
                  .map((f) => (
                    <article key={f.id} className="solap-mob-order-card">
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <span style={{ fontSize: 13.5, fontWeight: 800, color: "#ffffff" }}>{f.nama}</span>
                        <span className="solap-mob-badge solap-mob-badge-amber">FTL • {f.kapasitasM3} m³</span>
                      </div>
                      <div className="solap-mob-tabular" style={{ fontSize: 11.5, color: "#cbd5e1" }}>
                        Dimensi Bak: {f.panjangCm} × {f.lebarCm} × {f.tinggiCm} cm • Max {(f.kapasitasKg || 0).toLocaleString("id-ID")} kg
                      </div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 4 }}>
                        <span style={{ fontSize: 11, color: "#94a3b8" }}>
                          {f.estimasiRute} {f.hargaDasar > 0 ? `• Mulai ${formatRp(f.hargaDasar)}` : ""}
                        </span>
                        <button
                          type="button"
                          className="solap-mob-btn solap-mob-btn-amber"
                          onClick={() => openBookModalWith({ tipe: "ftl", armadaId: f.id })}
                        >
                          Sewa Truk
                        </button>
                      </div>
                    </article>
                  ))}
              </>
            ) : customerOrderSub === "promo" ? (
              <>
                {promoShowcase.cards
                  .filter((pc) => {
                    const q = orderSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      pc.tujuan.toLowerCase().includes(q) ||
                      pc.asal.toLowerCase().includes(q) ||
                      pc.badge.toLowerCase().includes(q) ||
                      pc.catatan.toLowerCase().includes(q)
                    );
                  })
                  .map((pc) => (
                    <article key={pc.id} className="solap-mob-order-card">
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <span className={`solap-mob-badge ${pc.isFtl || pc.color === "gold" ? "solap-mob-badge-amber" : "solap-mob-badge-emerald"}`}>
                          {pc.badge}
                        </span>
                        <span className="solap-mob-tabular" style={{ fontSize: 13.5, fontWeight: 800, color: "#fcd34d" }}>
                          {pc.isFtl ? pc.discountLabel : `${formatRp(pc.harga)}${pc.satuan}`}
                        </span>
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 800, color: "#ffffff" }}>
                        {pc.asal} → {pc.tujuan}
                      </div>
                      <div style={{ fontSize: 11, color: "#cbd5e1", lineHeight: 1.4 }}>
                        {pc.estimasi} • {pc.paketDetail || pc.catatan}
                      </div>
                      <button
                        type="button"
                        className={`solap-mob-btn ${pc.isFtl ? "solap-mob-btn-amber" : "solap-mob-btn-teal"}`}
                        onClick={() => applyPromoCard(pc)}
                      >
                        Ambil Promo Ini
                      </button>
                    </article>
                  ))}
              </>
            ) : customerOrderSub === "packing" ? (
              <>
                <article className="solap-mob-glass">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <Box size={16} color="#5eead4" />
                      <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 800 }}>
                        Layanan &amp; Panduan Packing SOLAP
                      </h3>
                    </div>
                    <span className="solap-mob-badge solap-mob-badge-teal">5 Jenis Resmi</span>
                  </div>
                  <div style={{ fontSize: 11, color: "#cbd5e1", lineHeight: 1.45 }}>
                    Biaya packing bersifat <strong>terpisah dari ongkir</strong>. Sistem mengecek otomatis apakah barang wajib atau disarankan packing.
                  </div>

                  {(() => {
                    const p = Math.max(1, Number(dimP) || 60);
                    const l = Math.max(1, Number(dimL) || 40);
                    const t = Math.max(1, Number(dimT) || 40);
                    const est = calcWoodPackingEstimate(p, l, t, calcPackingTier);
                    return (
                      <div className="solap-mob-subcard solap-mob-tabular" style={{ display: "grid", gap: 6, borderColor: "rgba(245, 158, 11, 0.4)" }}>
                        <div style={{ fontSize: 11.5, fontWeight: 800, color: "#fcd34d" }}>
                          Simulasi Estimasi Packing Kayu: (P + L + T) ÷ 3
                        </div>
                        <div className="solap-mob-dim-row">
                          <input type="number" min="1" className="solap-mob-dim-input" value={dimP} onChange={(e) => setDimP(e.target.value)} />
                          <input type="number" min="1" className="solap-mob-dim-input" value={dimL} onChange={(e) => setDimL(e.target.value)} />
                          <input type="number" min="1" className="solap-mob-dim-input" value={dimT} onChange={(e) => setDimT(e.target.value)} />
                        </div>
                        <div className="solap-mob-pill-row">
                          <button
                            type="button"
                            className={`solap-mob-pill ${calcPackingTier === "umum" ? "active" : ""}`}
                            onClick={() => setCalcPackingTier("umum")}
                          >
                            Barang Umum (Rp3rb–4.5rb)
                          </button>
                          <button
                            type="button"
                            className={`solap-mob-pill ${calcPackingTier === "berat" ? "active-amber" : ""}`}
                            onClick={() => setCalcPackingTier("berat")}
                          >
                            Barang Berat (Rp8rb–12rb)
                          </button>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }}>
                          <span style={{ color: "#94a3b8" }}>({p}+{l}+{t}) ÷ 3 = {est.avgCm} cm:</span>
                          <strong style={{ color: "#fcd34d" }}>
                            {formatRp(est.estMin)} – {formatRp(est.estMax)}
                          </strong>
                        </div>
                      </div>
                    );
                  })()}
                </article>

                {PACKING_GUIDE_5.map((pg) => (
                  <article key={pg.type} className="solap-mob-order-card">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 800, color: "#ffffff" }}>{pg.title}</span>
                      <span className="solap-mob-badge solap-mob-badge-teal">SOLAP PACK</span>
                    </div>
                    <div style={{ fontSize: 11, color: "#cbd5e1", lineHeight: 1.45 }}>{pg.desc}</div>
                    <button
                      type="button"
                      className="solap-mob-btn solap-mob-btn-teal"
                      onClick={() => openBookModalWith({ tipe: "ltl", packingType: pg.type, useCalc: true })}
                    >
                      Booking dengan {pg.title}
                    </button>
                  </article>
                ))}

                <article className="solap-mob-glass">
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: "#fde68a" }}>
                    Aturan Barang Wajib &amp; Disarankan Packing
                  </div>
                  <div style={{ display: "grid", gap: 7 }}>
                    {PACKING_MUST_RULES.map((rl) => (
                      <div key={rl.title} className="solap-mob-subcard" style={{ display: "grid", gap: 3 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                          <span style={{ fontSize: 11.5, fontWeight: 800, color: "#ffffff" }}>{rl.title}</span>
                          <span className={`solap-mob-badge ${rl.req === "WAJIB" ? "solap-mob-badge-amber" : "solap-mob-badge-teal"}`}>
                            {rl.req}
                          </span>
                        </div>
                        <div style={{ fontSize: 10.5, color: "#5eead4", fontWeight: 700 }}>{rl.rec}</div>
                        <div style={{ fontSize: 10, color: "#94a3b8" }}>{rl.items}</div>
                      </div>
                    ))}
                  </div>
                </article>
              </>
            ) : customerOrderSub === "pesanan" ? (
              queueItems.length === 0 ? (
                <div className="solap-mob-glass" style={{ textAlign: "center", fontSize: 12, color: "#94a3b8" }}>
                  Belum ada pesanan tersimpan di perangkat ini. Buat booking LTL / FTL atau lacak kode resi di tab Tracking.
                </div>
              ) : (
                queueItems.map((it) => (
                  <article key={it.code} className="solap-mob-order-card">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span className="solap-mob-tabular" style={{ fontSize: 13, fontWeight: 800 }}>{it.code}</span>
                      <span className={`solap-mob-badge ${it.podLocked ? "solap-mob-badge-emerald" : "solap-mob-badge-amber"}`}>
                        {it.podLocked ? "Selesai POD" : `Tahap ${it.stageIndex + 1}/8`}
                      </span>
                    </div>
                    <div style={{ fontSize: 11.5, color: "#cbd5e1" }}>
                      {it.asal} → <strong>{it.tujuan}</strong> ({it.tipeMuatan.toUpperCase()})
                    </div>
                    <div style={{ fontSize: 10.5, color: "#5eead4" }}>
                      {it.packingLabel} • {PACKING_STATUS_LABELS[it.packingStatus as PackingStatus] || "Konfirmasi"}
                    </div>
                    <button
                      type="button"
                      className="solap-mob-btn solap-mob-btn-teal"
                      onClick={() => {
                        setRemoteTrackedItem(null);
                        setSelectedCode(it.code);
                        setActiveTab("tracking");
                      }}
                    >
                      Lihat Detail 8-Tahap &amp; Foto Bukti
                    </button>
                  </article>
                ))
              )
            ) : (
              (rates.length > 0
                ? rates
                : [
                    { id: "R1", asal: "Tangerang Raya", tujuan: "Surabaya", hargaPerKg: 3500, kategoriRute: "darat", leadTime: "2-3 Hari", minBerat: 10 },
                    { id: "R2", asal: "Tangerang Raya", tujuan: "Makassar", hargaPerKg: 8500, kategoriRute: "laut", leadTime: "5-7 Hari", minBerat: 30 },
                    { id: "R3", asal: "Tangerang Raya", tujuan: "Balikpapan", hargaPerKg: 32000, kategoriRute: "udara", leadTime: "1-2 Hari", minBerat: 10 },
                  ]
              )
                .filter((r) => {
                  const q = orderSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    String(r?.tujuan || "").toLowerCase().includes(q) ||
                    String(r?.asal || "").toLowerCase().includes(q) ||
                    String(r?.kategoriRute || "").toLowerCase().includes(q)
                  );
                })
                .slice(0, 30)
                .map((rt: any, idx: number) => (
                  <article key={rt.id || idx} className="solap-mob-order-card">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 800, color: "#ffffff" }}>
                        {rt.asal || "Tangerang Raya"} → {rt.tujuan}
                      </span>
                      <span className="solap-mob-tabular" style={{ fontSize: 12.5, fontWeight: 800, color: "#fcd34d" }}>
                        {formatRp(rt.hargaPerKg)}/kg
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 11, color: "#94a3b8" }}>
                        LTL {String(rt.kategoriRute || rt.moda || "DARAT").toUpperCase()} • Min {rt.minBerat || 10} kg • {rt.leadTime || "Reguler"}
                      </span>
                      <button
                        type="button"
                        className="solap-mob-btn solap-mob-btn-teal"
                        onClick={() => {
                          const mRaw = String(rt.kategoriRute || rt.moda || "darat").toLowerCase();
                          const m = mRaw === "udara" ? "udara" : mRaw === "laut" ? "laut" : "darat";
                          openBookModalWith({ tipe: "ltl", asal: rt.asal, tujuan: rt.tujuan, moda: m });
                        }}
                      >
                        Booking LTL
                      </button>
                    </div>
                  </article>
                ))
            )}
          </>
        )}

        {/* ================= TAB 3: TRACKING 8-TAHAP & POD (PROTOTYPE PARITY) ================= */}
        {activeTab === "tracking" && (
          <>
            {/* CARI RESI BAR */}
            <article className="solap-mob-glass" style={{ padding: 12 }}>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="text"
                  className="solap-mob-input"
                  placeholder="Cari resi: BKG- / ISS- / INV-"
                  value={trackSearchInput}
                  onChange={(e) => setTrackSearchInput(e.target.value)}
                />
                <button
                  type="button"
                  className="solap-mob-btn solap-mob-btn-amber-solid"
                  disabled={trackLookupLoading}
                  onClick={() => handleLookupTracking()}
                >
                  <Search size={14} />
                  <span>{trackLookupLoading ? "..." : "Lacak"}</span>
                </button>
              </div>
              {trackLookupError && (
                <div style={{ fontSize: 11, color: "#fda4af", fontWeight: 700 }}>{trackLookupError}</div>
              )}
            </article>

            {!activeTrackItem ? (
              <article className="solap-mob-glass" style={{ textAlign: "center", padding: "22px 16px" }}>
                <Package size={28} color="#5eead4" style={{ margin: "0 auto" }} />
                <div style={{ fontSize: 14, fontWeight: 800 }}>Masukkan Kode Resi / Booking</div>
                <div style={{ fontSize: 11.5, color: "#94a3b8", lineHeight: 1.5 }}>
                  Pantau 8 tahap pengiriman lengkap (Pickup → Gudang → Perjalanan → Cabang → POD), berat volumetrik, dan foto bukti barang.
                </div>
                <div className="solap-mob-btn-row" style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className="solap-mob-btn solap-mob-btn-teal"
                    onClick={() => openBookModalWith({ tipe: "ltl" })}
                  >
                    Buat Booking LTL
                  </button>
                  <button
                    type="button"
                    className="solap-mob-btn solap-mob-btn-amber"
                    onClick={() => openBookModalWith({ tipe: "ftl" })}
                  >
                    Buat Booking FTL
                  </button>
                </div>
              </article>
            ) : (
              <>
                {/* STATUS & 8-STAGE HORIZONTAL STEPPER CARD */}
                <article className="solap-mob-glass">
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "#94a3b8" }}>
                        Status Pengiriman ({activeTrackItem.tipeMuatan.toUpperCase()})
                      </div>
                      <h1 style={{ margin: "2px 0 0", fontSize: 17, fontWeight: 800, color: "#ffffff" }}>
                        {STAGES_8[activeTrackItem.stageIndex]?.name}
                      </h1>
                      <p style={{ margin: "3px 0 0", fontSize: 11, color: "#cbd5e1", lineHeight: 1.4 }}>
                        Tahap {activeTrackItem.stageIndex + 1} dari 8 • {STAGES_8[activeTrackItem.stageIndex]?.desc}
                      </p>
                    </div>
                    <span
                      className={`solap-mob-badge ${
                        activeTrackItem.podLocked
                          ? "solap-mob-badge-emerald"
                          : activeTrackItem.anomalyDecision === "hold"
                            ? "solap-mob-badge-rose"
                            : "solap-mob-badge-amber"
                      }`}
                    >
                      {activeTrackItem.podLocked
                        ? "Selesai & Terkunci"
                        : activeTrackItem.anomalyDecision === "hold"
                          ? "Ditahan Gudang"
                          : "In Progress"}
                    </span>
                  </div>

                  {/* Progress Bar */}
                  <div>
                    <div className="solap-mob-progress-track">
                      <div className="solap-mob-progress-fill" style={{ width: `${trackPct}%` }} />
                    </div>
                    <div
                      className="solap-mob-tabular"
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 10,
                        color: "#94a3b8",
                        marginTop: 5,
                      }}
                    >
                      <span>Alur 8 Tahap Berurutan</span>
                      <span style={{ fontWeight: 700, color: "#5eead4" }}>{trackPct}%</span>
                    </div>
                  </div>

                  {/* Horizontal 8-Stage Stepper */}
                  <div ref={stepperRef} className="solap-mob-stepper">
                    {STAGES_8.map((st, idx) => {
                      const done = idx < activeTrackItem.stageIndex || activeTrackItem.podLocked;
                      const active = idx === activeTrackItem.stageIndex && !activeTrackItem.podLocked;
                      return (
                        <button
                          key={st.name + idx}
                          type="button"
                          data-stage={idx}
                          className={`solap-mob-step-btn ${active ? "active" : done ? "done" : ""}`}
                          onClick={() => {
                            if (!isAdmin) return;
                            if (activeTrackItem.podLocked) {
                              flashToast("Audit Log sudah terkunci setelah POD.");
                              return;
                            }
                            persistItemMutation(activeTrackItem, {
                              stageIndex: idx,
                              auditText: `Tahap diubah ke 0${idx + 1} (${st.name}).`,
                            });
                          }}
                        >
                          <div
                            className="solap-mob-tabular"
                            style={{ display: "flex", justifyContent: "space-between", fontSize: 10, fontWeight: 800 }}
                          >
                            <span>0{idx + 1}</span>
                            <span>{active ? "AKTIF" : done ? "✓" : "•"}</span>
                          </div>
                          <div
                            style={{
                              fontSize: 11,
                              fontWeight: 800,
                              marginTop: 4,
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {st.name}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {isAdmin && (
                    <div className="solap-mob-btn-row">
                      <button
                        type="button"
                        className="solap-mob-btn"
                        onClick={() => {
                          if (activeTrackItem.podLocked) return flashToast("Audit Log sudah terkunci.");
                          const next = Math.max(0, activeTrackItem.stageIndex - 1);
                          persistItemMutation(activeTrackItem, { stageIndex: next });
                        }}
                      >
                        ← Tahap Sebelumnya
                      </button>
                      <button
                        type="button"
                        className="solap-mob-btn solap-mob-btn-teal"
                        onClick={() => {
                          if (activeTrackItem.podLocked) return flashToast("Audit Log sudah terkunci.");
                          if (activeTrackItem.stageIndex < STAGES_8.length - 1) {
                            const next = activeTrackItem.stageIndex + 1;
                            persistItemMutation(activeTrackItem, {
                              stageIndex: next,
                              auditText: `Status maju ke Tahap ${next + 1} (${STAGES_8[next].name}).`,
                            });
                          } else {
                            setShowPodModal(true);
                          }
                        }}
                      >
                        {activeTrackItem.stageIndex < STAGES_8.length - 1 ? "Simulasi Tahap →" : "Konfirmasi POD →"}
                      </button>
                    </div>
                  )}
                </article>

                {/* 4-COLUMN TABULAR KPI STRIP */}
                <section className="solap-mob-kpi4">
                  <div className="solap-mob-kpi4-tile">
                    <div className="solap-mob-kpi4-lbl">Koli</div>
                    <div className="solap-mob-kpi4-val">{activeTrackItem.koli}</div>
                  </div>
                  <div className="solap-mob-kpi4-tile">
                    <div className="solap-mob-kpi4-lbl">Berat</div>
                    <div className="solap-mob-kpi4-val" style={{ color: "#5eead4" }}>
                      {activeTrackItem.weightKg} kg
                    </div>
                  </div>
                  <div className="solap-mob-kpi4-tile">
                    <div className="solap-mob-kpi4-lbl">Volume</div>
                    <div className="solap-mob-kpi4-val">{activeTrackItem.volumeM3.toFixed(3)}</div>
                  </div>
                  <div className="solap-mob-kpi4-tile">
                    <div className="solap-mob-kpi4-lbl">Vol. Kg</div>
                    <div className="solap-mob-kpi4-val" style={{ color: "#fcd34d" }}>
                      {trackVolKg.toFixed(1)}
                    </div>
                  </div>
                </section>

                {/* STAGE 4 ANOMALY CHECK & DECISION PANEL */}
                <article
                  className={`solap-mob-anomaly ${
                    trackDiscrepancy ? "alert" : activeTrackItem.stageIndex === 3 ? "warn" : ""
                  }`}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 9 }}>
                    <AlertTriangle size={16} style={{ marginTop: 2, flexShrink: 0 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                        <span style={{ fontSize: 12, fontWeight: 800 }}>
                          {trackDiscrepancy
                            ? "Selisih Koli / Berat Terdeteksi (Gudang)"
                            : activeTrackItem.stageIndex === 3
                              ? "Cek Anomali Gudang (Tahap 4)"
                              : "Pemeriksaan Gudang (Tahap 4)"}
                        </span>
                        <span className="solap-mob-badge solap-mob-badge-slate">
                          {activeTrackItem.anomalyDecision === "hold"
                            ? "Ditahan"
                            : activeTrackItem.anomalyDecision === "note"
                              ? "Catatan"
                              : activeTrackItem.anomalyDecision === "continue"
                                ? "Lanjut"
                                : "Normal"}
                        </span>
                      </div>
                      <p style={{ margin: "3px 0 0", fontSize: 11, lineHeight: 1.45, opacity: 0.92 }}>
                        {trackDiscrepancy
                          ? `Awal ${activeTrackItem.baselineKoli} Koli / ${activeTrackItem.baselineWeight} kg → Aktual ${activeTrackItem.koli} Koli / ${activeTrackItem.weightKg} kg.${activeTrackItem.anomalyNote ? " Catatan: " + activeTrackItem.anomalyNote : ""}`
                          : activeTrackItem.stageIndex === 3
                            ? "Pastikan jumlah koli, berat aktual, dan dimensi sesuai sebelum lanjut transit."
                            : `Tidak ada selisih koli/berat (${activeTrackItem.koli} Koli / ${activeTrackItem.weightKg} kg).`}
                      </p>
                    </div>
                  </div>

                  {isAdmin && (trackDiscrepancy || activeTrackItem.stageIndex === 3) && (
                    <div className="solap-mob-btn-row3">
                      <button
                        type="button"
                        className="solap-mob-btn solap-mob-btn-rose"
                        style={{ padding: "7px 6px", fontSize: 10 }}
                        onClick={() =>
                          persistItemMutation(activeTrackItem, {
                            anomalyDecision: "hold",
                            auditText: "Gudang menahan pengiriman sementara untuk cek ulang.",
                          })
                        }
                      >
                        Tahan Sementara
                      </button>
                      <button
                        type="button"
                        className="solap-mob-btn solap-mob-btn-amber"
                        style={{ padding: "7px 6px", fontSize: 10 }}
                        onClick={() =>
                          persistItemMutation(activeTrackItem, {
                            anomalyDecision: "note",
                            anomalyNote: "Operator Gudang mencatat selisih timbang/kemasan.",
                            auditText: "Catatan anomali gudang ditambahkan.",
                          })
                        }
                      >
                        Catat Catatan
                      </button>
                      <button
                        type="button"
                        className="solap-mob-btn solap-mob-btn-teal"
                        style={{ padding: "7px 6px", fontSize: 10 }}
                        onClick={() =>
                          persistItemMutation(activeTrackItem, {
                            anomalyDecision: "continue",
                            stageIndex: Math.max(activeTrackItem.stageIndex, 4),
                            auditText: "Anomali disetujui — Lanjut Transit.",
                          })
                        }
                      >
                        Lanjut Transit
                      </button>
                    </div>
                  )}
                </article>

                {/* INFORMASI PENGIRIMAN CARD */}
                <article className="solap-mob-glass">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>Informasi Pengiriman</h2>
                    <span className={`solap-mob-badge ${trackDiscrepancy ? "solap-mob-badge-rose" : "solap-mob-badge-teal"}`}>
                      {trackDiscrepancy ? "Selisih!" : "Sesuai"}
                    </span>
                  </div>

                  <div className="solap-mob-btn-row" style={{ fontSize: 11.5 }}>
                    <div className="solap-mob-subcard">
                      <div style={{ fontSize: 9.5, color: "#94a3b8", textTransform: "uppercase", fontWeight: 700 }}>
                        Pengirim
                      </div>
                      <div style={{ fontWeight: 700, marginTop: 2 }}>{activeTrackItem.pengirim}</div>
                    </div>
                    <div className="solap-mob-subcard">
                      <div style={{ fontSize: 9.5, color: "#94a3b8", textTransform: "uppercase", fontWeight: 700 }}>
                        Tujuan Akhir
                      </div>
                      <div style={{ fontWeight: 700, marginTop: 2 }}>{activeTrackItem.tujuan}</div>
                    </div>
                    <div className="solap-mob-subcard solap-mob-tabular">
                      <div style={{ fontSize: 9.5, color: "#94a3b8", textTransform: "uppercase", fontWeight: 700 }}>
                        Koli &amp; Berat Aktual
                      </div>
                      <div style={{ fontWeight: 700, marginTop: 2 }}>
                        {activeTrackItem.koli} Koli / {activeTrackItem.weightKg} kg
                      </div>
                    </div>
                    <div className="solap-mob-subcard">
                      <div style={{ fontSize: 9.5, color: "#94a3b8", textTransform: "uppercase", fontWeight: 700 }}>
                        Tipe Muatan &amp; Hub
                      </div>
                      <div style={{ fontWeight: 700, marginTop: 2 }}>
                        {activeTrackItem.tipeMuatan.toUpperCase()} • {activeTrackItem.gudangCabang}
                      </div>
                    </div>
                  </div>

                  <div
                    className="solap-mob-subcard solap-mob-tabular"
                    style={{ borderColor: "rgba(20, 184, 166, 0.3)", display: "grid", gap: 8 }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }}>
                      <span style={{ color: "#94a3b8" }}>Dimensi &amp; Volume (CBM)</span>
                      <strong style={{ color: "#ffffff" }}>
                        {activeTrackItem.panjangCm} × {activeTrackItem.lebarCm} × {activeTrackItem.tinggiCm} cm (
                        {activeTrackItem.volumeM3.toFixed(3)} m³)
                      </strong>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 11.5,
                        borderTop: "1px solid rgba(30, 41, 59, 0.9)",
                        paddingTop: 7,
                      }}
                    >
                      <span style={{ color: "#94a3b8" }}>
                        Berat Volumetrik (P×L×T/{trackDivisor})
                      </span>
                      <strong style={{ color: "#fcd34d" }}>{trackVolKg.toFixed(2)} kg</strong>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        className="solap-mob-btn solap-mob-btn-teal"
                        style={{ width: "100%" }}
                        onClick={() => {
                          setKvKoli(String(activeTrackItem.koli));
                          setKvWeight(String(activeTrackItem.weightKg));
                          setKvP(String(activeTrackItem.panjangCm));
                          setKvL(String(activeTrackItem.lebarCm));
                          setKvT(String(activeTrackItem.tinggiCm));
                          setShowKoliModal(true);
                        }}
                      >
                        <Calculator size={14} />
                        <span>Verifikasi / Input Koli, Kilo &amp; Volume</span>
                      </button>
                    )}
                  </div>

                  {/* PACKING & PROMO STATUS */}
                  <div
                    className="solap-mob-subcard solap-mob-tabular"
                    style={{
                      borderColor: activeTrackItem.packingRequired
                        ? "rgba(245, 158, 11, 0.4)"
                        : "rgba(51, 65, 85, 0.85)",
                      display: "grid",
                      gap: 7,
                      fontSize: 11.5,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontWeight: 800, color: "#ffffff", display: "flex", alignItems: "center", gap: 6 }}>
                        <Box size={14} color="#fcd34d" />
                        <span>Packing Barang</span>
                      </span>
                      <span
                        className={`solap-mob-badge ${
                          activeTrackItem.packingStatus === "selesai_packing"
                            ? "solap-mob-badge-emerald"
                            : activeTrackItem.packingRequired
                              ? "solap-mob-badge-amber"
                              : "solap-mob-badge-slate"
                        }`}
                      >
                        {PACKING_STATUS_LABELS[activeTrackItem.packingStatus as PackingStatus] || "Konfirmasi"}
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
                      <span style={{ color: "#94a3b8" }}>{activeTrackItem.packingRequirementLabel} • {activeTrackItem.packingCategory}</span>
                      <strong style={{ color: "#5eead4" }}>{activeTrackItem.packingLabel}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
                      <span style={{ color: "#94a3b8" }}>Est. Kayu ({activeTrackItem.packingAvgCm} cm):</span>
                      <strong style={{ color: "#cbd5e1" }}>
                        {formatRp(activeTrackItem.packingEstMin)}–{formatRp(activeTrackItem.packingEstMax)}
                      </strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
                      <span style={{ color: "#94a3b8" }}>Biaya Packing Resmi:</span>
                      <strong style={{ color: "#fcd34d" }}>
                        {activeTrackItem.biayaPacking > 0 ? formatRp(activeTrackItem.biayaPacking) : "Menunggu konfirmasi hub"}
                      </strong>
                    </div>
                    {activeTrackItem.promoLabel && (
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#6ee7b7" }}>
                        <span>Promo Terpasang:</span>
                        <strong>{activeTrackItem.promoLabel}</strong>
                      </div>
                    )}
                    {activeTrackItem.packingNote && (
                      <div style={{ fontSize: 10.5, color: "#cbd5e1", fontStyle: "italic" }}>
                        Catatan Packing: {activeTrackItem.packingNote}
                      </div>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        className="solap-mob-btn solap-mob-btn-amber"
                        style={{ width: "100%" }}
                        onClick={() => {
                          setPkType(activeTrackItem.packingType || "kardus");
                          setPkTier(activeTrackItem.packingRateTier || "umum");
                          setPkStatus(activeTrackItem.packingStatus || "perlu_konfirmasi");
                          setPkBiaya(String(activeTrackItem.biayaPacking || 0));
                          setPkNote(activeTrackItem.packingNote || "");
                          setShowPackingModal(true);
                        }}
                      >
                        <Box size={14} />
                        <span>Kelola Packing &amp; Biaya</span>
                      </button>
                    )}
                  </div>

                  {/* ARMADA & SUPIR */}
                  <div
                    className="solap-mob-subcard"
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                      <div
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 12,
                          background: "rgba(245, 158, 11, 0.16)",
                          border: "1px solid rgba(245, 158, 11, 0.4)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                        }}
                      >
                        <Truck size={16} color="#fcd34d" />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 800, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {activeTrackItem.armadaNama}
                        </div>
                        <div style={{ fontSize: 10.5, color: "#94a3b8" }}>KOORD: {activeTrackItem.supir}</div>
                      </div>
                    </div>
                    <a
                      href="https://wa.me/6285694310979"
                      target="_blank"
                      rel="noreferrer"
                      className="solap-mob-btn solap-mob-btn-teal"
                      style={{ textDecoration: "none", padding: "7px 11px", fontSize: 11 }}
                    >
                      <Phone size={12} />
                      <span>Hubungi</span>
                    </a>
                  </div>
                </article>

                {/* FOTO & VIDEO BARANG GRID */}
                <article className="solap-mob-glass">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div>
                      <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>Foto &amp; Video Barang</h2>
                      <div style={{ fontSize: 10.5, color: "#94a3b8" }}>
                        Dokumentasi Pickup (foto &amp; video) + bukti POD akhir
                      </div>
                    </div>
                    <span className="solap-mob-badge solap-mob-badge-slate solap-mob-tabular">
                      {(activeTrackItem.mediaItems || []).length} File
                    </span>
                  </div>

                  {(activeTrackItem.mediaItems || []).length > 0 ? (
                    <div className="solap-mob-media-grid">
                      {(activeTrackItem.mediaItems || []).map((m: MediaItem) => (
                        <button
                          key={m.id}
                          type="button"
                          className="solap-mob-media-tile"
                          onClick={() => setLightboxMedia(m)}
                        >
                          <img src={m.src} alt={m.label} />
                          <div className="solap-mob-media-cap">
                            <div style={{ fontSize: 9, fontWeight: 800, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {m.label}
                            </div>
                            <div style={{ fontSize: 8, color: "#5eead4", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {m.stage} • {m.time}
                            </div>
                          </div>
                          {m.type === "video" && (
                            <span
                              style={{
                                position: "absolute",
                                top: 5,
                                right: 5,
                                padding: "2px 5px",
                                borderRadius: 6,
                                background: "#f59e0b",
                                color: "#020617",
                                fontSize: 8,
                                fontWeight: 900,
                              }}
                            >
                              ▶ VID
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="solap-mob-subcard" style={{ textAlign: "center", fontSize: 11, color: "#94a3b8" }}>
                      Belum ada foto / video yang diunggah untuk pengiriman ini.
                    </div>
                  )}

                  {isAdmin && (
                    <label className="solap-mob-upload-box">
                      <Plus size={14} />
                      <span>+ Tambah Foto / Video Tahap Ini</span>
                      <input
                        type="file"
                        accept="image/*,video/*"
                        style={{ display: "none" }}
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          e.target.value = "";
                          handleAddGoodsMedia(file);
                        }}
                      />
                    </label>
                  )}
                </article>

                {/* RIWAYAT STATUS 8-TAHAP FILTERABLE */}
                <article className="solap-mob-glass">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>Riwayat Status</h2>
                    <div className="solap-mob-pill-row">
                      {(
                        [
                          ["all", "Semua"],
                          ["done", "Selesai"],
                          ["media", "Bukti"],
                        ] as [TimelineFilter, string][]
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          className={`solap-mob-pill ${timelineFilter === k ? "active" : ""}`}
                          onClick={() => setTimelineFilter(k)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: "grid", gap: 8 }}>
                    {STAGES_8.map((s, idx) => ({ ...s, idx }))
                      .filter((s) => {
                        if (timelineFilter === "done") return s.idx < activeTrackItem.stageIndex || activeTrackItem.podLocked;
                        if (timelineFilter === "media") return s.defaultMedia || (s.idx === 7 && activeTrackItem.podLocked);
                        return true;
                      })
                      .map((s) => {
                        const isDone = s.idx < activeTrackItem.stageIndex || activeTrackItem.podLocked;
                        const isAct = s.idx === activeTrackItem.stageIndex && !activeTrackItem.podLocked;
                        return (
                          <div
                            key={s.idx}
                            className="solap-mob-subcard"
                            style={{ display: "flex", alignItems: "flex-start", gap: 9 }}
                          >
                            <span
                              style={{
                                width: 9,
                                height: 9,
                                borderRadius: 9999,
                                marginTop: 4,
                                flexShrink: 0,
                                background: isAct ? "#fbbf24" : isDone ? "#2dd4bf" : "#475569",
                              }}
                            />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                                <span style={{ fontSize: 12, fontWeight: 700, color: "#ffffff" }}>
                                  {s.idx + 1}. {s.name}
                                </span>
                                <span className="solap-mob-tabular" style={{ fontSize: 10, color: "#94a3b8" }}>
                                  {isDone || isAct ? (activeTrackItem.podData?.time && s.idx === 7 ? activeTrackItem.podData.time : "Tercatat") : "Menunggu"}
                                </span>
                              </div>
                              <div style={{ fontSize: 10.5, color: "#cbd5e1", marginTop: 2, lineHeight: 1.4 }}>
                                {s.idx === 7 && activeTrackItem.podData?.receiver
                                  ? `Diterima oleh ${activeTrackItem.podData.receiver} • ${activeTrackItem.podData.note}`
                                  : s.desc}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </article>

                {/* PRIMARY AMBER POD CTA (ADMIN) */}
                {isAdmin && (
                  <button
                    type="button"
                    className="solap-mob-btn solap-mob-btn-amber-solid"
                    style={{ width: "100%", padding: "13px 16px", borderRadius: 16, fontSize: 13.5 }}
                    onClick={() => {
                      setPodPhotoUrl(
                        activeTrackItem.podData?.photoUrl ||
                          makePlaceholderSvg("BUKTI POD", activeTrackItem.tujuan, "#14B8A6", false)
                      );
                      setPodReceiver(activeTrackItem.podData?.receiver || "");
                      setPodNote(activeTrackItem.podData?.note || "");
                      setShowPodModal(true);
                    }}
                  >
                    <Camera size={16} />
                    <span>
                      {activeTrackItem.podLocked
                        ? "POD Terkunci — Lihat / Perbarui Bukti"
                        : "Unggah Foto / Konfirmasi POD"}
                    </span>
                  </button>
                )}
              </>
            )}
          </>
        )}

        {/* ================= TAB 4: HISTORY ================= */}
        {activeTab === "history" && (
          <>
            {isAdmin ? (
              <>
                <article className="solap-mob-glass">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>Audit Log &amp; Riwayat</h2>
                    <span className="solap-mob-badge solap-mob-badge-teal">{allAuditEntries.length} Catatan</span>
                  </div>
                  {allAuditEntries.length === 0 ? (
                    <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                      Belum ada catatan audit. Setiap perubahan tahap, timbang ulang, atau konfirmasi POD otomatis tercatat di sini.
                    </div>
                  ) : (
                    <div style={{ display: "grid", gap: 7 }}>
                      {allAuditEntries.map((log, idx) => (
                        <div
                          key={idx}
                          className="solap-mob-subcard"
                          style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}
                        >
                          <div style={{ fontSize: 11.5, color: "#e2e8f0", lineHeight: 1.4 }}>
                            <strong style={{ color: "#5eead4" }}>[{log.code}]</strong> {log.text}
                          </div>
                          <span className="solap-mob-tabular" style={{ fontSize: 10, color: "#94a3b8", flexShrink: 0 }}>
                            {log.time}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </article>

                <article className="solap-mob-glass">
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 12,
                        background: "rgba(16, 185, 129, 0.18)",
                        border: "1px solid rgba(16, 185, 129, 0.45)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <ShieldCheck size={20} color="#6ee7b7" />
                    </div>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 800 }}>Akun CEO Aktif</div>
                      <div style={{ fontSize: 11, color: "#94a3b8" }}>{cloudState.email}</div>
                    </div>
                  </div>

                  <div style={{ display: "grid", gap: 8 }}>
                    <button
                      type="button"
                      className="solap-mob-btn solap-mob-btn-amber-solid"
                      onClick={() => jumpToFullWebsiteSection(undefined, true)}
                    >
                      <LayoutDashboard size={15} />
                      <span>Buka Dashboard CEO &amp; ERP Lengkap</span>
                    </button>
                    <button
                      type="button"
                      className="solap-mob-btn solap-mob-btn-amber"
                      onClick={openPromoAdminModal}
                    >
                      <Sliders size={14} />
                      <span>Pengaturan Dashboard Promo (Sync Website)</span>
                    </button>
                    <button
                      type="button"
                      className="solap-mob-btn solap-mob-btn-teal"
                      onClick={() => openCompanyProfileModal()}
                    >
                      <Building2 size={14} />
                      <span>Company Profile Resmi (Download PDF)</span>
                    </button>
                    <button
                      type="button"
                      className="solap-mob-btn solap-mob-btn-teal"
                      onClick={async () => {
                        await syncFromServerAndCloud({ force: true, pullAdminAll: true });
                        flashToast("Data Hub, Promo & Packing tersinkron!");
                      }}
                    >
                      <RefreshCw size={14} />
                      <span>Sinkron Data Cloud Sekarang</span>
                    </button>
                    <button
                      type="button"
                      className="solap-mob-btn"
                      onClick={() => jumpToFullWebsiteSection()}
                    >
                      <ExternalLink size={14} />
                      <span>Lihat Mode Website Lengkap</span>
                    </button>
                    <button
                      type="button"
                      className="solap-mob-btn solap-mob-btn-rose"
                      onClick={handleCeoLogout}
                    >
                      <LogOut size={14} />
                      <span>Keluar Mode CEO</span>
                    </button>
                  </div>
                </article>
              </>
            ) : (
              <>
                <article className="solap-mob-glass">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div>
                      <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>Riwayat Saya</h2>
                      <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
                        Perjalanan selesai &amp; daftar booking Anda
                      </div>
                    </div>
                    <span className="solap-mob-badge solap-mob-badge-teal solap-mob-tabular">
                      {queueItems.length} Total
                    </span>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <div className="solap-mob-subcard" style={{ textAlign: "center", padding: "10px 8px" }}>
                      <div className="solap-mob-tabular" style={{ fontSize: 18, fontWeight: 900, color: "#6ee7b7" }}>
                        {customerCompletedHistory.length}
                      </div>
                      <div style={{ fontSize: 10.5, color: "#cbd5e1", fontWeight: 600 }}>Perjalanan Selesai</div>
                    </div>
                    <div className="solap-mob-subcard" style={{ textAlign: "center", padding: "10px 8px" }}>
                      <div className="solap-mob-tabular" style={{ fontSize: 18, fontWeight: 900, color: "#fcd34d" }}>
                        {customerBookingHistory.length}
                      </div>
                      <div style={{ fontSize: 10.5, color: "#cbd5e1", fontWeight: 600 }}>Booking Aktif</div>
                    </div>
                  </div>

                  <div className="solap-mob-chip-row">
                    {(
                      [
                        ["semua", `Semua (${queueItems.length})`],
                        ["selesai", `Selesai (${customerCompletedHistory.length})`],
                        ["booking", `Booking (${customerBookingHistory.length})`],
                      ] as ["semua" | "selesai" | "booking", string][]
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className={`solap-mob-chip ${historyFilter === key ? "active" : ""}`}
                        onClick={() => setHistoryFilter(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </article>

                {(historyFilter === "semua" || historyFilter === "selesai") && (
                  <article className="solap-mob-glass">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <h3 style={{ margin: 0, fontSize: 13, fontWeight: 800 }}>Perjalanan yang Sudah Selesai</h3>
                      <span className="solap-mob-badge solap-mob-badge-emerald solap-mob-tabular">
                        {customerCompletedHistory.length} Selesai
                      </span>
                    </div>
                    {customerCompletedHistory.length === 0 ? (
                      <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                        Belum ada perjalanan pengiriman yang selesai.
                      </div>
                    ) : (
                      <div style={{ display: "grid", gap: 8 }}>
                        {customerCompletedHistory.map((it) => (
                          <div key={it.code} className="solap-mob-order-card" style={{ padding: 12 }}>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                              <span className="solap-mob-tabular" style={{ fontSize: 13, fontWeight: 800 }}>
                                {it.code}
                              </span>
                              <span className="solap-mob-badge solap-mob-badge-emerald">Selesai POD</span>
                            </div>
                            <div style={{ fontSize: 11.5, color: "#e2e8f0" }}>
                              {it.asal} → <strong>{it.tujuan}</strong> ({it.tipeMuatan.toUpperCase()})
                            </div>
                            <div style={{ fontSize: 10.5, color: "#94a3b8" }}>
                              {it.jenisBarang} • {it.koli} koli • {it.weightKg} kg
                            </div>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                              <span style={{ fontSize: 10.5, color: "#5eead4" }}>
                                {it.packingLabel}
                              </span>
                              {it.estimasiBiaya > 0 && (
                                <span className="solap-mob-tabular" style={{ fontSize: 11.5, fontWeight: 800, color: "#fcd34d" }}>
                                  {formatRp(it.estimasiBiaya)}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              className="solap-mob-btn solap-mob-btn-teal"
                              onClick={() => {
                                setRemoteTrackedItem(null);
                                setSelectedCode(it.code);
                                setActiveTab("tracking");
                              }}
                            >
                              Lihat Detail &amp; Bukti POD
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                )}

                {(historyFilter === "semua" || historyFilter === "booking") && (
                  <article className="solap-mob-glass">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <h3 style={{ margin: 0, fontSize: 13, fontWeight: 800 }}>Riwayat Booking</h3>
                      <span className="solap-mob-badge solap-mob-badge-amber solap-mob-tabular">
                        {customerBookingHistory.length} Booking
                      </span>
                    </div>
                    {customerBookingHistory.length === 0 ? (
                      <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                        Belum ada booking aktif. Buat booking pengiriman baru dari menu Beranda atau Pesanan.
                      </div>
                    ) : (
                      <div style={{ display: "grid", gap: 8 }}>
                        {customerBookingHistory.map((it) => (
                          <div key={it.code} className="solap-mob-order-card" style={{ padding: 12 }}>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                              <span className="solap-mob-tabular" style={{ fontSize: 13, fontWeight: 800 }}>
                                {it.code}
                              </span>
                              <span className="solap-mob-badge solap-mob-badge-amber">
                                {it.stageIndex > 0 ? `Tahap ${it.stageIndex + 1}/8` : "Booking"}
                              </span>
                            </div>
                            <div style={{ fontSize: 11.5, color: "#e2e8f0" }}>
                              {it.asal} → <strong>{it.tujuan}</strong> ({it.tipeMuatan.toUpperCase()})
                            </div>
                            <div style={{ fontSize: 10.5, color: "#94a3b8" }}>
                              {it.jenisBarang} • {it.koli} koli • {it.weightKg} kg
                            </div>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                              <span style={{ fontSize: 10.5, color: "#5eead4" }}>
                                {it.packingLabel} • {PACKING_STATUS_LABELS[it.packingStatus as PackingStatus] || "Konfirmasi"}
                              </span>
                              {it.estimasiBiaya > 0 && (
                                <span className="solap-mob-tabular" style={{ fontSize: 11.5, fontWeight: 800, color: "#fcd34d" }}>
                                  {formatRp(it.estimasiBiaya)}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              className="solap-mob-btn solap-mob-btn-teal"
                              onClick={() => {
                                setRemoteTrackedItem(null);
                                setSelectedCode(it.code);
                                setActiveTab("tracking");
                              }}
                            >
                              Lacak Perjalanan
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                )}

                <article className="solap-mob-glass">
                  <div style={{ fontSize: 12.5, fontWeight: 800 }}>Bantuan Pelanggan</div>
                  <a
                    href="https://wa.me/6285694310979"
                    target="_blank"
                    rel="noreferrer"
                    className="solap-mob-btn solap-mob-btn-amber-solid"
                    style={{ textDecoration: "none", padding: "11px 14px" }}
                  >
                    <MessageCircle size={15} />
                    <span>Chat WhatsApp CS (0856-9431-0979)</span>
                  </a>
                  <button
                    type="button"
                    className="solap-mob-btn solap-mob-btn-teal"
                    onClick={() => openCompanyProfileModal()}
                  >
                    <Building2 size={14} />
                    <span>Company Profile &amp; Video Demo (Lihat Saja)</span>
                  </button>
                  <div
                    style={{
                      marginTop: 2,
                      paddingTop: 10,
                      borderTop: "1px solid rgba(51, 65, 85, 0.7)",
                      textAlign: "center",
                      fontSize: 10.5,
                      color: "#94a3b8",
                    }}
                  >
                    © 2026 Solution All People (SOLAP Cargo)
                  </div>
                </article>
              </>
            )}
          </>
        )}
      </main>

      {/* BOTTOM 4-TAB PROTOTYPE NAVIGATION */}
      <nav className="solap-mob-nav" aria-label="Navigasi Utama">
        <button
          type="button"
          className={`solap-mob-nav-btn ${activeTab === "beranda" ? "active" : ""}`}
          onClick={() => setActiveTab("beranda")}
        >
          <Home size={19} />
          <span>Beranda</span>
        </button>
        <button
          type="button"
          className={`solap-mob-nav-btn ${activeTab === "pesanan" ? "active" : ""}`}
          onClick={() => setActiveTab("pesanan")}
        >
          <ClipboardList size={19} />
          <span>Pesanan</span>
        </button>
        <button
          type="button"
          className={`solap-mob-nav-btn ${activeTab === "tracking" ? "active" : ""}`}
          onClick={() => setActiveTab("tracking")}
        >
          <Truck size={19} />
          <span>Tracking</span>
        </button>
        <button
          type="button"
          className={`solap-mob-nav-btn ${activeTab === "history" ? "active" : ""}`}
          onClick={() => setActiveTab("history")}
        >
          <Clock size={19} />
          <span>History</span>
        </button>
      </nav>

      {/* MODAL 1: VERIFIKASI KOLI, KILO & VOLUME */}
      {showKoliModal && activeTrackItem && (
        <div className="solap-mob-modal-bg" onClick={() => setShowKoliModal(false)}>
          <form className="solap-mob-modal" onSubmit={handleSaveKoliVerification} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800 }}>Verifikasi Koli, Kilo &amp; Volume</div>
                <div style={{ fontSize: 11, color: "#5eead4" }}>
                  Tahap 3: Di Terima • Cek otomatis selisih ke Tahap 4 (Gudang)
                </div>
              </div>
              <button
                type="button"
                className="solap-mob-iconbtn"
                onClick={() => setShowKoliModal(false)}
                aria-label="Tutup modal verifikasi"
              >
                <X size={15} />
              </button>
            </div>

            <div className="solap-mob-btn-row">
              <div>
                <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#cbd5e1", marginBottom: 4 }}>
                  Jumlah Koli
                </label>
                <input
                  type="number"
                  min="1"
                  className="solap-mob-input"
                  value={kvKoli}
                  onChange={(e) => setKvKoli(e.target.value)}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#cbd5e1", marginBottom: 4 }}>
                  Berat Aktual (kg)
                </label>
                <input
                  type="number"
                  min="0.1"
                  step="0.1"
                  className="solap-mob-input"
                  value={kvWeight}
                  onChange={(e) => setKvWeight(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#cbd5e1", marginBottom: 4 }}>
                Dimensi (P × L × T cm)
              </label>
              <div className="solap-mob-dim-row">
                <input type="number" min="1" className="solap-mob-dim-input" value={kvP} onChange={(e) => setKvP(e.target.value)} />
                <input type="number" min="1" className="solap-mob-dim-input" value={kvL} onChange={(e) => setKvL(e.target.value)} />
                <input type="number" min="1" className="solap-mob-dim-input" value={kvT} onChange={(e) => setKvT(e.target.value)} />
              </div>
            </div>

            {(() => {
              const k = Math.max(1, parseInt(kvKoli, 10) || 1);
              const w = Math.max(0.1, parseFloat(kvWeight) || 0.1);
              const p = Math.max(1, parseFloat(kvP) || 1);
              const l = Math.max(1, parseFloat(kvL) || 1);
              const t = Math.max(1, parseFloat(kvT) || 1);
              const cbm = (p * l * t * k) / 1000000;
              const volKg = ((p * l * t) / 4000) * k;
              const diff = k !== activeTrackItem.baselineKoli || Math.abs(w - activeTrackItem.baselineWeight) > 0.01;
              return (
                <div className="solap-mob-subcard solap-mob-tabular" style={{ display: "grid", gap: 5, fontSize: 11.5 }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: "#94a3b8" }}>Volume (CBM / m³):</span>
                    <strong style={{ color: "#5eead4" }}>{cbm.toFixed(3)} m³</strong>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: "#94a3b8" }}>Berat Volumetrik (÷4000):</span>
                    <strong style={{ color: "#fcd34d" }}>{volKg.toFixed(2)} kg</strong>
                  </div>
                  <div
                    style={{
                      fontSize: 10.5,
                      paddingTop: 5,
                      borderTop: "1px solid rgba(30, 41, 59, 0.9)",
                      color: diff ? "#fda4af" : "#5eead4",
                      fontWeight: 700,
                    }}
                  >
                    {diff
                      ? `Selisih dari data awal (${activeTrackItem.baselineKoli} Koli / ${activeTrackItem.baselineWeight} kg) — ditandai di Gudang.`
                      : "Status: Sesuai data Pickup awal."}
                  </div>
                </div>
              );
            })()}

            <button type="submit" className="solap-mob-btn solap-mob-btn-teal-solid" style={{ width: "100%", padding: "12px" }}>
              <CheckCircle2 size={15} />
              <span>Simpan Verifikasi &amp; Update Tahap 3</span>
            </button>
          </form>
        </div>
      )}

      {/* MODAL 2: KONFIRMASI POD & KUNCI AUDIT LOG */}
      {showPodModal && activeTrackItem && (
        <div className="solap-mob-modal-bg" onClick={() => setShowPodModal(false)}>
          <form className="solap-mob-modal" onSubmit={handleConfirmPod} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800 }}>Konfirmasi POD</div>
                <div style={{ fontSize: 11, color: "#fcd34d" }}>Tahap 8: Barang Di Terima Cust</div>
              </div>
              <button
                type="button"
                className="solap-mob-iconbtn"
                onClick={() => setShowPodModal(false)}
                aria-label="Tutup modal POD"
              >
                <X size={15} />
              </button>
            </div>

            {podPhotoUrl && (
              <div style={{ borderRadius: 16, overflow: "hidden", border: "1px solid rgba(51, 65, 85, 0.85)", background: "#071324" }}>
                <img src={podPhotoUrl} alt="Preview POD" style={{ width: "100%", height: 156, objectFit: "cover", display: "block" }} />
              </div>
            )}

            <label className="solap-mob-upload-box" style={{ borderColor: "rgba(245, 158, 11, 0.5)", color: "#fde68a" }}>
              <Camera size={14} />
              <span>Pilih / Ambil Foto Bukti POD</span>
              <input
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const comp = (window as any).__SOLAP_COMPRESS_IMAGE;
                    if (typeof comp === "function") setPodPhotoUrl(await comp(file));
                  } catch {}
                }}
              />
            </label>

            <input
              type="text"
              placeholder={`Nama penerima di ${activeTrackItem.tujuan}`}
              className="solap-mob-input"
              value={podReceiver}
              onChange={(e) => setPodReceiver(e.target.value)}
            />
            <input
              type="text"
              placeholder="Catatan serah terima (opsional)"
              className="solap-mob-input"
              value={podNote}
              onChange={(e) => setPodNote(e.target.value)}
            />

            <div
              className="solap-mob-subcard solap-mob-tabular"
              style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}
            >
              <span style={{ color: "#94a3b8" }}>Timestamp otomatis:</span>
              <strong style={{ color: "#5eead4" }}>{nowWib()} WIB</strong>
            </div>

            <button type="submit" className="solap-mob-btn solap-mob-btn-amber-solid" style={{ width: "100%", padding: "12px" }}>
              <Lock size={15} />
              <span>Konfirmasi Selesai &amp; Kunci Audit Log</span>
            </button>
          </form>
        </div>
      )}

      {/* MODAL 3: LIGHTBOX FOTO & VIDEO */}
      {lightboxMedia && (
        <div className="solap-mob-modal-bg" style={{ alignItems: "center" }} onClick={() => setLightboxMedia(null)}>
          <div className="solap-mob-lightbox" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 14px 0" }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 800, color: "#ffffff" }}>{lightboxMedia.label}</div>
                <div style={{ fontSize: 11, color: "#5eead4" }}>
                  {lightboxMedia.stage} • {lightboxMedia.time}
                </div>
              </div>
              <button type="button" className="solap-mob-iconbtn" onClick={() => setLightboxMedia(null)}>
                <X size={15} />
              </button>
            </div>
            <div style={{ padding: "0 14px" }}>
              {lightboxMedia.type === "video" && lightboxMedia.videoUrl ? (
                <video
                  src={lightboxMedia.videoUrl}
                  controls
                  autoPlay
                  style={{ width: "100%", maxHeight: 260, borderRadius: 16, background: "#000000" }}
                />
              ) : (
                <img
                  src={lightboxMedia.src}
                  alt={lightboxMedia.label}
                  style={{ width: "100%", maxHeight: 260, objectFit: "cover", borderRadius: 16 }}
                />
              )}
            </div>
            <div style={{ padding: "0 14px 14px", fontSize: 11.5, color: "#cbd5e1" }}>
              {lightboxMedia.note || "Dokumentasi resmi SOLAP Cargo."}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: BOOKING / DROP-OFF LTL & FTL */}
      {showBookModal && (
        <div className="solap-mob-modal-bg" onClick={() => setShowBookModal(false)}>
          <form className="solap-mob-modal" onSubmit={handleSubmitBook} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800 }}>
                  {isAdmin ? "Terima Barang / Order Hub" : "Booking Pengiriman SOLAP"}
                </div>
                <div style={{ fontSize: 11, color: "#94a3b8" }}>
                  Pilih jenis muatan LTL (Eceran) atau FTL (Charter Truk Full)
                </div>
              </div>
              <button type="button" className="solap-mob-iconbtn" onClick={() => setShowBookModal(false)}>
                <X size={15} />
              </button>
            </div>

            <div className="solap-mob-seg">
              <button
                type="button"
                className={`solap-mob-seg-btn ${bkTipe === "ltl" ? "active-teal" : ""}`}
                onClick={() => setBkTipe("ltl")}
              >
                LTL (Kg / Koli)
              </button>
              <button
                type="button"
                className={`solap-mob-seg-btn ${bkTipe === "ftl" ? "active-amber" : ""}`}
                onClick={() => setBkTipe("ftl")}
              >
                FTL (Sewa Truk m³)
              </button>
            </div>

            {bkPromoLabel && (
              <div
                className="solap-mob-subcard"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  borderColor: "rgba(245, 158, 11, 0.48)",
                  background: "rgba(245, 158, 11, 0.12)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, fontWeight: 700, color: "#fde68a" }}>
                  <Tag size={13} />
                  <span>Promo Aktif: {bkPromoLabel}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBkPromoLabel("");
                    setBkPromoDiscount(0);
                  }}
                  style={{ background: "transparent", border: 0, color: "#cbd5e1", fontSize: 11, cursor: "pointer" }}
                >
                  Hapus
                </button>
              </div>
            )}

            {bkTipe === "ltl" ? (
              <div className="solap-mob-pill-row">
                {(["darat", "laut", "udara"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`solap-mob-pill ${bkModa === m ? "active" : ""}`}
                    onClick={() => setBkModa(m)}
                  >
                    {m.toUpperCase()}
                  </button>
                ))}
              </div>
            ) : (
              <div>
                <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#fcd34d", marginBottom: 4 }}>
                  Armada Truk FTL
                </label>
                <select className="solap-mob-input" value={bkArmadaId} onChange={(e) => setBkArmadaId(e.target.value)}>
                  {ftlCfg.fleets.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nama} ({f.kapasitasM3} m³ / {f.kapasitasKg} kg)
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="solap-mob-btn-row">
              <input
                required
                placeholder="Nama Pengirim *"
                className="solap-mob-input"
                value={bkPengirim}
                onChange={(e) => setBkPengirim(e.target.value)}
              />
              <input
                required
                minLength={5}
                placeholder="No. HP / WhatsApp *"
                className="solap-mob-input"
                value={bkHp}
                onChange={(e) => setBkHp(e.target.value)}
              />
            </div>

            <div className="solap-mob-btn-row">
              <input
                placeholder="Nama Penerima (opsional)"
                className="solap-mob-input"
                value={bkPenerima}
                onChange={(e) => setBkPenerima(e.target.value)}
              />
              <input
                placeholder="HP Penerima (opsional)"
                className="solap-mob-input"
                value={bkHpPenerima}
                onChange={(e) => setBkHpPenerima(e.target.value)}
              />
            </div>

            <div className="solap-mob-btn-row">
              <input
                placeholder="Asal / Hub"
                className="solap-mob-input"
                value={bkAsal}
                onChange={(e) => setBkAsal(e.target.value)}
              />
              <input
                required
                placeholder="Kota Tujuan *"
                className="solap-mob-input"
                value={bkTujuan}
                onChange={(e) => setBkTujuan(e.target.value)}
              />
            </div>

            <input
              placeholder="Alamat Pickup / Jemput Barang (opsional)"
              className="solap-mob-input"
              value={bkAlamatPickup}
              onChange={(e) => setBkAlamatPickup(e.target.value)}
            />

            <input
              placeholder="Jenis Barang / Deskripsi Muatan"
              className="solap-mob-input"
              value={bkBarang}
              onChange={(e) => setBkBarang(e.target.value)}
            />

            <div className="solap-mob-btn-row">
              <div>
                <div style={{ fontSize: 9.5, color: "#94a3b8", marginBottom: 3 }}>Koli</div>
                <input type="number" min="1" className="solap-mob-input" value={bkKoli} onChange={(e) => setBkKoli(e.target.value)} />
              </div>
              <div>
                <div style={{ fontSize: 9.5, color: "#94a3b8", marginBottom: 3 }}>Berat (kg)</div>
                <input type="number" min="0.5" step="0.5" className="solap-mob-input" value={bkBerat} onChange={(e) => setBkBerat(e.target.value)} />
              </div>
            </div>

            <div className="solap-mob-dim-row">
              <input type="number" min="1" placeholder="P cm" className="solap-mob-dim-input" value={bkP} onChange={(e) => setBkP(e.target.value)} />
              <input type="number" min="1" placeholder="L cm" className="solap-mob-dim-input" value={bkL} onChange={(e) => setBkL(e.target.value)} />
              <input type="number" min="1" placeholder="T cm" className="solap-mob-dim-input" value={bkT} onChange={(e) => setBkT(e.target.value)} />
            </div>

            {/* PACKING TAMBAHAN (SESUAI WEBSITE) */}
            <div className="solap-mob-subcard" style={{ display: "grid", gap: 8, borderColor: "rgba(245, 158, 11, 0.38)" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <span style={{ fontSize: 11.5, fontWeight: 800, color: "#fde68a" }}>
                  Opsi Packing Tambahan
                </span>
                <span className={`solap-mob-badge ${bkPackingEval.det.packingRequired ? "solap-mob-badge-amber" : "solap-mob-badge-teal"}`}>
                  {bkPackingEval.det.packingRequirementLabel}
                </span>
              </div>

              <select
                className="solap-mob-input"
                value={bkPackingType}
                onChange={(e) => setBkPackingType(e.target.value as "AUTO" | PackingType)}
              >
                <option value="AUTO">Otomatis ({bkPackingEval.det.packingLabel})</option>
                {(Object.keys(PACKING_TYPE_LABELS) as PackingType[]).map((pt) => (
                  <option key={pt} value={pt}>
                    {PACKING_TYPE_LABELS[pt]}
                  </option>
                ))}
              </select>

              {bkPackingEval.det.packingType === "kayu" && (
                <div className="solap-mob-pill-row">
                  <button
                    type="button"
                    className={`solap-mob-pill ${bkPackingTier === "umum" ? "active" : ""}`}
                    onClick={() => setBkPackingTier("umum")}
                  >
                    Kayu Umum (Rp3rb–4.5rb)
                  </button>
                  <button
                    type="button"
                    className={`solap-mob-pill ${bkPackingTier === "berat" ? "active-amber" : ""}`}
                    onClick={() => setBkPackingTier("berat")}
                  >
                    Kayu Berat (Rp8rb–12rb)
                  </button>
                </div>
              )}

              <div style={{ fontSize: 10.5, color: "#cbd5e1", lineHeight: 1.4 }}>
                {bkPackingEval.det.packingRecommendation}. Rumus Kayu (P+L+T)÷3 ={" "}
                <strong>{bkPackingEval.det.packingAvgCm} cm</strong> → Est.{" "}
                <strong style={{ color: "#fcd34d" }}>
                  {formatRp(bkPackingEval.det.packingEstMin)}–{formatRp(bkPackingEval.det.packingEstMax)}
                </strong>
              </div>

              {isAdmin && (
                <div style={{ display: "grid", gap: 6, paddingTop: 6, borderTop: "1px solid rgba(51, 65, 85, 0.7)" }}>
                  <div style={{ display: "flex", gap: 6 }}>
                    <input
                      type="number"
                      min="0"
                      placeholder="Biaya Packing Final (Rp)"
                      className="solap-mob-input"
                      value={bkBiayaPacking}
                      onChange={(e) => setBkBiayaPacking(e.target.value)}
                    />
                    <button
                      type="button"
                      className="solap-mob-btn solap-mob-btn-amber"
                      style={{ flexShrink: 0, fontSize: 10 }}
                      onClick={() =>
                        setBkBiayaPacking(
                          String(Math.round((bkPackingEval.det.packingEstMin + bkPackingEval.det.packingEstMax) / 2))
                        )
                      }
                    >
                      Pakai Tengah
                    </button>
                  </div>
                  <input
                    placeholder="Catatan Packing Hub (opsional)"
                    className="solap-mob-input"
                    value={bkPackingNote}
                    onChange={(e) => setBkPackingNote(e.target.value)}
                  />
                </div>
              )}
            </div>

            <input
              placeholder="Catatan Tambahan Order (opsional)"
              className="solap-mob-input"
              value={bkCatatan}
              onChange={(e) => setBkCatatan(e.target.value)}
            />

            <label className="solap-mob-upload-box">
              <Camera size={14} />
              <span>{bkPhoto ? "Foto Barang Siap — Ketuk Ganti" : "Ambil / Upload Foto Barang"}</span>
              <input
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  e.target.value = "";
                  handleBookPhotoUpload(file);
                }}
              />
            </label>

            {/* RINGKASAN ESTIMASI TAGIHAN */}
            <div className="solap-mob-subcard solap-mob-tabular" style={{ display: "grid", gap: 4, fontSize: 11 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#94a3b8" }}>Estimasi Ongkir ({bkTipe.toUpperCase()}):</span>
                <strong style={{ color: "#ffffff" }}>
                  {bkPackingEval.estOngkir > 0 ? formatRp(bkPackingEval.estOngkir) : "Konfirmasi CS"}
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#94a3b8" }}>Packing ({bkPackingEval.det.packingLabel}):</span>
                <strong style={{ color: "#5eead4" }}>
                  {bkPackingEval.manualBiayaPack > 0 ? formatRp(bkPackingEval.manualBiayaPack) : "Terpisah / dikonfirmasi hub"}
                </strong>
              </div>
              {bkPromoDiscount > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", color: "#6ee7b7" }}>
                  <span>Potongan Promo:</span>
                  <strong>-{formatRp(bkPromoDiscount)}</strong>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 4, borderTop: "1px solid rgba(51, 65, 85, 0.7)" }}>
                <span style={{ color: "#cbd5e1", fontWeight: 700 }}>Total Estimasi:</span>
                <strong style={{ color: "#fcd34d" }}>
                  {bkPackingEval.totalEstimasi > 0 ? formatRp(bkPackingEval.totalEstimasi) : "Dikonfirmasi Tim SOLAP"}
                </strong>
              </div>
            </div>

            <button
              type="submit"
              disabled={bkSaving}
              className={`solap-mob-btn ${bkTipe === "ftl" ? "solap-mob-btn-amber-solid" : "solap-mob-btn-teal-solid"}`}
              style={{ width: "100%", padding: "12px" }}
            >
              <CheckCircle2 size={15} />
              <span>
                {bkSaving ? "Menyimpan..." : isAdmin ? `Simpan Order ${bkTipe.toUpperCase()} & Terbitkan Resi` : `Kirim Booking ${bkTipe.toUpperCase()}`}
              </span>
            </button>
          </form>
        </div>
      )}

      {/* MODAL 5: KELOLA PACKING & BIAYA (ADMIN) */}
      {showPackingModal && activeTrackItem && isAdmin && (
        <div className="solap-mob-modal-bg" onClick={() => setShowPackingModal(false)}>
          <form className="solap-mob-modal" onSubmit={handleSavePackingModal} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800 }}>Kelola Packing &amp; Biaya</div>
                <div style={{ fontSize: 11, color: "#fcd34d" }}>
                  {activeTrackItem.code} • {activeTrackItem.jenisBarang}
                </div>
              </div>
              <button type="button" className="solap-mob-iconbtn" onClick={() => setShowPackingModal(false)}>
                <X size={15} />
              </button>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#cbd5e1", marginBottom: 4 }}>
                Jenis Packing
              </label>
              <select className="solap-mob-input" value={pkType} onChange={(e) => setPkType(e.target.value as PackingType)}>
                {(Object.keys(PACKING_TYPE_LABELS) as PackingType[]).map((pt) => (
                  <option key={pt} value={pt}>
                    {PACKING_TYPE_LABELS[pt]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#cbd5e1", marginBottom: 4 }}>
                Tier Rumus Kayu (P+L+T) ÷ 3
              </label>
              <div className="solap-mob-pill-row">
                <button
                  type="button"
                  className={`solap-mob-pill ${pkTier === "umum" ? "active" : ""}`}
                  onClick={() => setPkTier("umum")}
                >
                  Umum (Rp3rb–4.5rb)
                </button>
                <button
                  type="button"
                  className={`solap-mob-pill ${pkTier === "berat" ? "active-amber" : ""}`}
                  onClick={() => setPkTier("berat")}
                >
                  Berat (Rp8rb–12rb)
                </button>
              </div>
            </div>

            {(() => {
              const est = calcWoodPackingEstimate(
                activeTrackItem.panjangCm,
                activeTrackItem.lebarCm,
                activeTrackItem.tinggiCm,
                pkTier
              );
              const mid = Math.round((est.estMin + est.estMax) / 2);
              return (
                <div className="solap-mob-subcard solap-mob-tabular" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 11 }}>
                  <span>
                    ({activeTrackItem.panjangCm}+{activeTrackItem.lebarCm}+{activeTrackItem.tinggiCm})÷3 = {est.avgCm} cm
                    <br />
                    <strong style={{ color: "#fcd34d" }}>
                      {formatRp(est.estMin)} – {formatRp(est.estMax)}
                    </strong>
                  </span>
                  <button
                    type="button"
                    className="solap-mob-btn solap-mob-btn-amber"
                    style={{ fontSize: 10, padding: "6px 8px" }}
                    onClick={() => setPkBiaya(String(mid))}
                  >
                    Pakai Tengah ({formatRp(mid)})
                  </button>
                </div>
              );
            })()}

            <div className="solap-mob-btn-row">
              <div>
                <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#cbd5e1", marginBottom: 4 }}>
                  Status Packing
                </label>
                <select className="solap-mob-input" value={pkStatus} onChange={(e) => setPkStatus(e.target.value as PackingStatus)}>
                  {(Object.keys(PACKING_STATUS_LABELS) as PackingStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {PACKING_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#cbd5e1", marginBottom: 4 }}>
                  Biaya Packing (Rp)
                </label>
                <input
                  type="number"
                  min="0"
                  className="solap-mob-input"
                  value={pkBiaya}
                  onChange={(e) => setPkBiaya(e.target.value)}
                />
              </div>
            </div>

            <input
              placeholder="Catatan teknis packing (kardus / bubble / peti kayu...)"
              className="solap-mob-input"
              value={pkNote}
              onChange={(e) => setPkNote(e.target.value)}
            />

            <button
              type="submit"
              disabled={pkSaving}
              className="solap-mob-btn solap-mob-btn-teal-solid"
              style={{ width: "100%", padding: "12px" }}
            >
              <CheckCircle2 size={15} />
              <span>{pkSaving ? "Menyimpan..." : "Simpan & Sinkron Packing ke Cloud + ERP"}</span>
            </button>
          </form>
        </div>
      )}

      {/* MODAL 6: PENGATURAN DASHBOARD PROMO (CEO / ADMIN SYNC) */}
      {showPromoAdminModal && isAdmin && (
        <div className="solap-mob-modal-bg" onClick={() => setShowPromoAdminModal(false)}>
          <div className="solap-mob-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800 }}>Pengaturan Dashboard Promo</div>
                <div style={{ fontSize: 11, color: "#5eead4" }}>
                  Perubahan otomatis sinkron ke Website, Cloud &amp; APK HP
                </div>
              </div>
              <button type="button" className="solap-mob-iconbtn" onClick={() => setShowPromoAdminModal(false)}>
                <X size={15} />
              </button>
            </div>

            {/* HEADER & EVENT BANNER */}
            <div className="solap-mob-subcard" style={{ display: "grid", gap: 8 }}>
              <div style={{ fontSize: 11.5, fontWeight: 800, color: "#fcd34d" }}>Header &amp; Event Promo</div>
              <input
                placeholder="Judul Promo Utama"
                className="solap-mob-input"
                value={paTitle}
                onChange={(e) => setPaTitle(e.target.value)}
              />
              <input
                placeholder="Subjudul Promo (opsional)"
                className="solap-mob-input"
                value={paSubtitle}
                onChange={(e) => setPaSubtitle(e.target.value)}
              />
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11.5, color: "#e2e8f0" }}>
                <input
                  type="checkbox"
                  checked={paEventEnabled}
                  onChange={(e) => setPaEventEnabled(e.target.checked)}
                />
                <span>Aktifkan Banner Event Promo</span>
              </label>
              {paEventEnabled && (
                <>
                  <input
                    placeholder="Label Event (mis. Promo Ramadhan / Diskon Akhir Tahun)"
                    className="solap-mob-input"
                    value={paEventLabel}
                    onChange={(e) => setPaEventLabel(e.target.value)}
                  />
                  <input
                    placeholder="Keterangan singkat Event"
                    className="solap-mob-input"
                    value={paEventSub}
                    onChange={(e) => setPaEventSub(e.target.value)}
                  />
                  <div className="solap-mob-btn-row">
                    <input
                      type="date"
                      className="solap-mob-input"
                      value={paEventStart}
                      onChange={(e) => setPaEventStart(e.target.value)}
                    />
                    <input
                      type="date"
                      className="solap-mob-input"
                      value={paEventEnd}
                      onChange={(e) => setPaEventEnd(e.target.value)}
                    />
                  </div>
                </>
              )}
              <button
                type="button"
                disabled={paSaving}
                className="solap-mob-btn solap-mob-btn-amber"
                onClick={() => persistPromoSettingsAll(paItems)}
              >
                <CheckCircle2 size={14} />
                <span>{paSaving ? "Menyimpan..." : "Simpan Header & Event Banner"}</span>
              </button>
            </div>

            {/* TAMBAH / EDIT KARTU PROMO */}
            <form className="solap-mob-subcard" style={{ display: "grid", gap: 7 }} onSubmit={handleSavePromoItemForm}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontSize: 11.5, fontWeight: 800, color: "#5eead4" }}>
                  {paEditId ? `Edit Kartu Promo (${paEditId})` : "Tambah Kartu Promo"}
                </span>
                {paEditId && (
                  <button
                    type="button"
                    style={{ background: "transparent", border: 0, color: "#fda4af", fontSize: 10.5, cursor: "pointer" }}
                    onClick={() => {
                      setPaEditId("");
                      setPaTujuan("");
                      setPaHarga("");
                      setPaPaketDetail("");
                    }}
                  >
                    Batal Edit
                  </button>
                )}
              </div>

              <div className="solap-mob-btn-row">
                <input
                  placeholder="Badge (PROMO / HEMAT)"
                  className="solap-mob-input"
                  value={paBadge}
                  onChange={(e) => setPaBadge(e.target.value)}
                />
                <select
                  className="solap-mob-input"
                  value={paColor}
                  onChange={(e) => setPaColor(e.target.value as "green" | "gold" | "orange" | "blue")}
                >
                  <option value="green">Warna Hijau/Teal</option>
                  <option value="gold">Warna Emas</option>
                  <option value="orange">Warna Oranye</option>
                  <option value="blue">Warna Biru</option>
                </select>
              </div>

              <div>
                <select className="solap-mob-input" value={paModa} onChange={(e) => setPaModa(e.target.value as "darat" | "laut" | "udara")}>
                  <option value="darat">Moda: DARAT</option>
                  <option value="laut">Moda: LAUT</option>
                  <option value="udara">Moda: UDARA</option>
                </select>
              </div>

              <div className="solap-mob-btn-row">
                <input
                  placeholder="Asal (Tangerang Raya)"
                  className="solap-mob-input"
                  value={paAsal}
                  onChange={(e) => setPaAsal(e.target.value)}
                />
                <input
                  required
                  placeholder="Kota Tujuan *"
                  className="solap-mob-input"
                  value={paTujuan}
                  onChange={(e) => setPaTujuan(e.target.value)}
                />
              </div>

              <div className="solap-mob-btn-row">
                <input
                  type="number"
                  min="0"
                  placeholder="Harga Promo (Rp)"
                  className="solap-mob-input"
                  value={paHarga}
                  onChange={(e) => setPaHarga(e.target.value)}
                />
                <input
                  placeholder="Satuan (/kg atau /paket)"
                  className="solap-mob-input"
                  value={paSatuan}
                  onChange={(e) => setPaSatuan(e.target.value)}
                />
              </div>

              <div className="solap-mob-btn-row">
                <input
                  placeholder="Estimasi (1-3 Hari)"
                  className="solap-mob-input"
                  value={paEstimasi}
                  onChange={(e) => setPaEstimasi(e.target.value)}
                />
                <input
                  placeholder="Keterangan Promo (opsional)"
                  className="solap-mob-input"
                  value={paPaketDetail}
                  onChange={(e) => setPaPaketDetail(e.target.value)}
                />
              </div>

              <input
                placeholder="Catatan Promo"
                className="solap-mob-input"
                value={paCatatan}
                onChange={(e) => setPaCatatan(e.target.value)}
              />

              <button type="submit" disabled={paSaving} className="solap-mob-btn solap-mob-btn-teal-solid">
                <Plus size={14} />
                <span>{paEditId ? "Simpan Perubahan Kartu Promo" : "Tambah Kartu Promo & Sync"}</span>
              </button>
            </form>

            {/* DAFTAR KARTU PROMO LTL */}
            <div className="solap-mob-subcard" style={{ display: "grid", gap: 7 }}>
              <div style={{ fontSize: 11.5, fontWeight: 800, color: "#ffffff" }}>
                Daftar Kartu Promo ({paItems.length})
              </div>
              {paItems.length === 0 ? (
                <div style={{ fontSize: 10.5, color: "#94a3b8" }}>
                  Belum ada kartu promo manual (aplikasi menampilkan promo otomatis dari tarif LTL &amp; FTL).
                </div>
              ) : (
                paItems.map((it) => (
                  <div
                    key={it.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "7px 8px",
                      borderRadius: 10,
                      background: "rgba(2, 6, 23, 0.5)",
                      border: "1px solid rgba(51, 65, 85, 0.7)",
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 11, fontWeight: 800, color: it.active === false ? "#64748b" : "#ffffff" }}>
                        [{it.badge || "PROMO"}] {it.asal} → {it.tujuan}
                      </div>
                      <div className="solap-mob-tabular" style={{ fontSize: 10, color: "#fcd34d" }}>
                        {formatRp(Number(it.harga) || 0)}
                        {it.satuan || "/kg"} • {String(it.moda || "darat").toUpperCase()} {it.active === false ? "(Nonaktif)" : ""}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      <button
                        type="button"
                        className="solap-mob-iconbtn"
                        aria-label="Aktif/Nonaktif"
                        onClick={() => {
                          const next = paItems.map((x) =>
                            x.id === it.id ? { ...x, active: x.active === false ? true : false } : x
                          );
                          setPaItems(next);
                          persistPromoSettingsAll(next);
                        }}
                      >
                        <CheckCircle2 size={13} color={it.active === false ? "#64748b" : "#10b981"} />
                      </button>
                      <button
                        type="button"
                        className="solap-mob-iconbtn"
                        aria-label="Edit"
                        onClick={() => {
                          setPaEditId(it.id);
                          setPaBadge(it.badge || "PROMO");
                          setPaColor(it.color || "green");
                          setPaTipe(it.tipe === "bundling" ? "bundling" : "promo");
                          setPaModa(it.moda || "darat");
                          setPaAsal(it.asal || "Tangerang Raya");
                          setPaTujuan(it.tujuan || "");
                          setPaHarga(String(it.harga || 0));
                          setPaSatuan(it.satuan || "/kg");
                          setPaEstimasi(it.estimasi || "1-3 Hari Kerja");
                          setPaPaketDetail(it.paketDetail || "");
                          setPaCatatan(it.catatan || "");
                        }}
                      >
                        <Edit3 size={13} color="#5eead4" />
                      </button>
                      <button
                        type="button"
                        className="solap-mob-iconbtn"
                        aria-label="Hapus"
                        onClick={() => {
                          const next = paItems.filter((x) => x.id !== it.id);
                          setPaItems(next);
                          persistPromoSettingsAll(next);
                        }}
                      >
                        <Trash2 size={13} color="#fda4af" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {ftlCfg.promos.length > 0 && (
              <div className="solap-mob-subcard" style={{ display: "grid", gap: 6 }}>
                <div style={{ fontSize: 11.5, fontWeight: 800, color: "#fcd34d" }}>
                  Promo FTL Aktif ({ftlCfg.promos.length})
                </div>
                {ftlCfg.promos.map((fp) => (
                  <div key={fp.id} style={{ fontSize: 10.5, color: "#cbd5e1", display: "flex", justifyContent: "space-between" }}>
                    <span>{fp.label}</span>
                    <strong style={{ color: "#6ee7b7" }}>
                      {fp.tipeDiskon === "nominal" ? formatRp(fp.nilaiDiskon) : `${fp.nilaiDiskon}%`}
                    </strong>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              className="solap-mob-btn"
              onClick={() => {
                setShowPromoAdminModal(false);
                jumpToFullWebsiteSection(undefined, true);
              }}
            >
              <ExternalLink size={14} />
              <span>Buka Pengaturan FTL &amp; Website Lengkap</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
