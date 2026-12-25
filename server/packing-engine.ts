export type PackingType =
  | "kardus"
  | "bubble"
  | "kayu"
  | "stretch"
  | "pallet"
  | "tanpa_packing";

export type PackingStatus =
  | "perlu_konfirmasi"
  | "menunggu_packing"
  | "selesai_packing"
  | "tanpa_packing";

export type PackingRateTier = "umum" | "berat";

export interface PackingDetectionResult {
  packingRequired: boolean;
  packingRequirementLabel: "WAJIB" | "DISARANKAN";
  packingCategory: string;
  packingType: PackingType;
  packingLabel: string;
  packingRecommendation: string;
  packingRateTier: PackingRateTier;
  packingAvgCm: number;
  packingEstMin: number;
  packingEstMax: number;
  packingFormulaNote: string;
  packingStatus: PackingStatus;
  biayaPacking: number;
  packingNote: string;
}

export interface PackingQueueItem {
  source: "bookings" | "shipments";
  id: string;
  refCode: string;
  customerName: string;
  phone: string;
  route: string;
  itemName: string;
  koli: number;
  beratKg: number;
  panjangCm: number;
  lebarCm: number;
  tinggiCm: number;
  moda: string;
  ongkirDasar: number;
  totalTagihan: number;
  packingRequired: boolean;
  packingRequirementLabel: "WAJIB" | "DISARANKAN";
  packingCategory: string;
  packingType: PackingType;
  packingLabel: string;
  packingRecommendation: string;
  packingRateTier: PackingRateTier;
  packingAvgCm: number;
  packingEstMin: number;
  packingEstMax: number;
  packingStatus: PackingStatus;
  biayaPacking: number;
  packingNote: string;
  packingUpdatedAt: string;
  shipmentStatus: string;
  createdAt: string;
}

export interface PackingSummarySnapshot {
  totalRecords: number;
  wajibCount: number;
  disarankanCount: number;
  perluKonfirmasiCount: number;
  menungguPackingCount: number;
  selesaiPackingCount: number;
  tanpaPackingCount: number;
  totalBiayaPacking: number;
  typeCounts: Record<string, number>;
  items: PackingQueueItem[];
}

export const PACKING_TYPE_LABELS: Record<PackingType, string> = {
  kardus: "Packing Kardus",
  bubble: "Bubble Wrap",
  kayu: "Packing Kayu",
  stretch: "Stretch Film",
  pallet: "Packing Pallet",
  tanpa_packing: "Tanpa Packing Tambahan",
};

export const PACKING_STATUS_LABELS: Record<PackingStatus, string> = {
  perlu_konfirmasi: "Perlu Konfirmasi",
  menunggu_packing: "Menunggu Packing",
  selesai_packing: "Selesai Packing",
  tanpa_packing: "Tanpa Packing",
};

function num(v: any): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function calcWoodPackingEstimate(
  panjangCm: any,
  lebarCm: any,
  tinggiCm: any,
  tier: PackingRateTier
): { avgCm: number; estMin: number; estMax: number; note: string } {
  const p = num(panjangCm);
  const l = num(lebarCm);
  const t = num(tinggiCm);
  if (p <= 0 || l <= 0 || t <= 0) {
    return {
      avgCm: 0,
      estMin: 0,
      estMax: 0,
      note: "Ukuran P × L × T (cm) belum lengkap — kirim foto & ukuran untuk estimasi packing kayu.",
    };
  }
  const avgCm = Math.round(((p + l + t) / 3) * 10) / 10;
  const minRate = tier === "berat" ? 8000 : 3000;
  const maxRate = tier === "berat" ? 12000 : 4500;
  const estMin = Math.round(avgCm * minRate);
  const estMax = Math.round(avgCm * maxRate);
  const tierLabel = tier === "berat" ? "Mesin/berat (Rp8.000–12.000/cm)" : "Barang umum (Rp3.000–4.500/cm)";
  return {
    avgCm,
    estMin,
    estMax,
    note: `(${p} + ${l} + ${t}) ÷ 3 = ${avgCm} cm × ${tierLabel}. Belum termasuk ongkir.`,
  };
}

export function detectPackingFromRecord(record: Record<string, any>): PackingDetectionResult {
  const text = [
    record?.jenisBarang,
    record?.namaBarang,
    record?.barang,
    record?.description,
    record?.catatan,
    record?.notes,
    record?.armadaFtlNama,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const koli = Math.max(1, Math.round(num(record?.koli || 1)));
  const beratKg = num(record?.beratKg || record?.berat);
  const p = num(record?.panjangCm);
  const l = num(record?.lebarCm);
  const t = num(record?.tinggiCm);

  let packingRequired = false;
  let packingCategory = "Barang Umum & Tekstil";
  let defaultType: PackingType = "kardus";
  let recommendation = "Packing Kardus + Stretch Film";
  let rateTier: PackingRateTier = "umum";

  if (/(cair|cat\b|oli\b|pelumas|parfum|sirup|kimia|tinta|sabun cair|botol|jerigen|drum)/i.test(text)) {
    packingRequired = true;
    packingCategory = "Cairan, Kimia & Kemasan Botol";
    defaultType = "bubble";
    recommendation = "Segel Anti Bocor + Bubble Wrap + Kardus/Pallet";
    rateTier = "umum";
  } else if (/(kaca|gelas|piring|keramik|guci|cermin|etalase|lampu|akuarium|pecah belah|fragile|marmer|granit|porselen)/i.test(text)) {
    packingRequired = true;
    packingCategory = "Barang Pecah Belah & Kaca";
    defaultType = "kayu";
    recommendation = "Bubble Wrap Tebal + Kardus + Packing Kayu";
    rateTier = "umum";
  } else if (/(\btv\b|led|lcd|monitor|laptop|komputer|\bpc\b|cpu|printer|ac\b|kulkas|mesin cuci|elektronik|speaker|audio|sound|proyektor|scanner|server|ups|apar)/i.test(text)) {
    packingRequired = true;
    packingCategory = "Elektronik & Layar";
    defaultType = "kayu";
    recommendation = "Bubble Wrap + Packing Kayu";
    rateTier = "umum";
  } else if (/(mesin|genset|kompresor|pompa|sparepart|panel|dinamo|trafo|industri|alat berat|alat proyek|cnc|las\b|motor\b|gearbox)/i.test(text)) {
    packingRequired = true;
    packingCategory = "Mesin, Sparepart & Barang Berat";
    defaultType = "kayu";
    recommendation = "Packing Kayu / Packing Pallet + Strapping";
    rateTier = "berat";
  } else if (/(lemari|meja|sofa|kasur|kursi|bingkai|rak\b|pindahan|furnitur|furniture|springbed|kabinet)/i.test(text)) {
    packingRequired = false;
    packingCategory = "Furnitur & Perlengkapan Rumah";
    defaultType = "stretch";
    recommendation = "Stretch Film + Kardus/Bubble Wrap (+ Kayu untuk kaca)";
    rateTier = "umum";
  } else if (koli >= 5 || /(pallet|palet|grosir|karton|muatan usaha|partai besar|pabrik|umkm|proyek|distributor)/i.test(text)) {
    packingRequired = false;
    packingCategory = "Banyak Koli & Muatan Usaha";
    defaultType = "pallet";
    recommendation = "Stretch Film + Packing Pallet";
    rateTier = "umum";
  } else if (beratKg >= 100) {
    packingRequired = true;
    packingCategory = "Muatan Berat (>100 kg)";
    defaultType = "pallet";
    recommendation = "Packing Pallet / Packing Kayu + Strapping";
    rateTier = "berat";
  }

  const validTypes: PackingType[] = ["kardus", "bubble", "kayu", "stretch", "pallet", "tanpa_packing"];
  const packingType: PackingType = validTypes.includes(record?.packingType)
    ? (record.packingType as PackingType)
    : defaultType;

  const finalTier: PackingRateTier =
    record?.packingRateTier === "berat" || record?.packingRateTier === "umum"
      ? record.packingRateTier
      : rateTier;

  const est = calcWoodPackingEstimate(p, l, t, finalTier);
  const validStatuses: PackingStatus[] = [
    "perlu_konfirmasi",
    "menunggu_packing",
    "selesai_packing",
    "tanpa_packing",
  ];
  const packingStatus: PackingStatus = validStatuses.includes(record?.packingStatus)
    ? (record.packingStatus as PackingStatus)
    : packingType === "tanpa_packing"
    ? "tanpa_packing"
    : "perlu_konfirmasi";

  return {
    packingRequired,
    packingRequirementLabel: packingRequired ? "WAJIB" : "DISARANKAN",
    packingCategory: String(record?.packingCategory || packingCategory),
    packingType,
    packingLabel: PACKING_TYPE_LABELS[packingType] || "Packing Kardus",
    packingRecommendation: recommendation,
    packingRateTier: finalTier,
    packingAvgCm: est.avgCm,
    packingEstMin: est.estMin,
    packingEstMax: est.estMax,
    packingFormulaNote: est.note,
    packingStatus,
    biayaPacking: Math.round(num(record?.biayaPacking)),
    packingNote: String(record?.packingNote || "").slice(0, 400),
  };
}

export function buildPackingMetadataPatch(
  record: Record<string, any>,
  overrides: Partial<{
    packingType: PackingType;
    packingRateTier: PackingRateTier;
    packingStatus: PackingStatus;
    biayaPacking: number;
    packingNote: string;
  }> = {}
): Record<string, any> {
  const merged = { ...record, ...overrides };
  const det = detectPackingFromRecord(merged);
  return {
    packingRequired: det.packingRequired,
    packingRequirementLabel: det.packingRequirementLabel,
    packingCategory: det.packingCategory,
    packingType: det.packingType,
    packingLabel: det.packingLabel,
    packingRecommendation: det.packingRecommendation,
    packingRateTier: det.packingRateTier,
    packingAvgCm: det.packingAvgCm,
    packingEstMin: det.packingEstMin,
    packingEstMax: det.packingEstMax,
    packingFormulaNote: det.packingFormulaNote,
    packingStatus: det.packingStatus,
    biayaPacking: det.biayaPacking,
    packingNote: det.packingNote,
  };
}

export function buildPackingSummary(db: Record<string, any>): PackingSummarySnapshot {
  const bookings = Array.isArray(db?.bookings) ? db.bookings : [];
  const shipments = Array.isArray(db?.shipments) ? db.shipments : [];

  const items: PackingQueueItem[] = [];
  const linkedShipmentIds = new Set<string>();

  for (const b of bookings) {
    if (!b?.id || String(b.status || "").toLowerCase() === "cancelled") continue;
    if (b.shipmentId) linkedShipmentIds.add(String(b.shipmentId));
    const det = detectPackingFromRecord(b);
    const totalTagihan = num(b.totalTagihan);
    const ongkirDasar = Math.max(
      0,
      num(b.ongkirBorongan) > 0
        ? num(b.ongkirBorongan)
        : num(b.tarifPerKg) > 0 && num(b.beratChargeable) > 0
        ? Math.round(num(b.tarifPerKg) * num(b.beratChargeable))
        : totalTagihan - det.biayaPacking - num(b.asuransi) + num(b.diskonNominal)
    );
    items.push({
      source: "bookings",
      id: String(b.id),
      refCode: String(b.noIssued || b.id),
      customerName: String(b.pengirim || "-"),
      phone: String(b.hp || ""),
      route: `${String(b.asal || "Tangerang Raya")} → ${String(b.tujuan || "-")}`,
      itemName: String(b.jenisBarang || (b.tipeMuatan === "ftl" ? "Muatan FTL" : "Barang Cargo")),
      koli: Math.max(1, Math.round(num(b.koli || 1))),
      beratKg: num(b.beratKg),
      panjangCm: num(b.panjangCm),
      lebarCm: num(b.lebarCm),
      tinggiCm: num(b.tinggiCm),
      moda: String(b.tipeMuatan === "ftl" ? "FTL" : String(b.moda || "darat").toUpperCase()),
      ongkirDasar,
      totalTagihan,
      packingRequired: det.packingRequired,
      packingRequirementLabel: det.packingRequirementLabel,
      packingCategory: det.packingCategory,
      packingType: det.packingType,
      packingLabel: det.packingLabel,
      packingRecommendation: det.packingRecommendation,
      packingRateTier: det.packingRateTier,
      packingAvgCm: det.packingAvgCm,
      packingEstMin: det.packingEstMin,
      packingEstMax: det.packingEstMax,
      packingStatus: det.packingStatus,
      biayaPacking: det.biayaPacking,
      packingNote: det.packingNote,
      packingUpdatedAt: String(b.packingUpdatedAt || b.updatedAt || b.createdAt || ""),
      shipmentStatus: String(b.status || "pending"),
      createdAt: String(b.createdAt || ""),
    });
  }

  for (const s of shipments) {
    if (!s?.id || linkedShipmentIds.has(String(s.id))) continue;
    const det = detectPackingFromRecord(s);
    items.push({
      source: "shipments",
      id: String(s.id),
      refCode: String(s.resi || s.noResi || s.id),
      customerName: String(s.penerima || s.pembeli || s.pengirim || "-"),
      phone: String(s.hpPenerima || s.hpPengirim || s.hp || ""),
      route: `${String(s.asal || "Tangerang Raya")} → ${String(s.tujuan || s.kota || "-")}`,
      itemName: String(s.namaBarang || s.barang || "Paket Cargo"),
      koli: Math.max(1, Math.round(num(s.koli || 1))),
      beratKg: num(s.beratKg || s.berat),
      panjangCm: num(s.panjangCm),
      lebarCm: num(s.lebarCm),
      tinggiCm: num(s.tinggiCm),
      moda: String(s.layanan || s.kurir || "CARGO").toUpperCase(),
      ongkirDasar: num(s.ongkir || s.harga),
      totalTagihan: num(s.totalTagihan || s.harga || s.ongkir) || det.biayaPacking,
      packingRequired: det.packingRequired,
      packingRequirementLabel: det.packingRequirementLabel,
      packingCategory: det.packingCategory,
      packingType: det.packingType,
      packingLabel: det.packingLabel,
      packingRecommendation: det.packingRecommendation,
      packingRateTier: det.packingRateTier,
      packingAvgCm: det.packingAvgCm,
      packingEstMin: det.packingEstMin,
      packingEstMax: det.packingEstMax,
      packingStatus: det.packingStatus,
      biayaPacking: det.biayaPacking,
      packingNote: det.packingNote,
      packingUpdatedAt: String(s.packingUpdatedAt || s.updatedAt || s.tanggal || ""),
      shipmentStatus: String(s.status || "proses"),
      createdAt: String(s.tanggal || s.createdAt || ""),
    });
  }

  let wajibCount = 0;
  let disarankanCount = 0;
  let perluKonfirmasiCount = 0;
  let menungguPackingCount = 0;
  let selesaiPackingCount = 0;
  let tanpaPackingCount = 0;
  let totalBiayaPacking = 0;
  const typeCounts: Record<string, number> = {};

  for (const it of items) {
    if (it.packingRequired) wajibCount++;
    else disarankanCount++;

    if (it.packingStatus === "perlu_konfirmasi") perluKonfirmasiCount++;
    else if (it.packingStatus === "menunggu_packing") menungguPackingCount++;
    else if (it.packingStatus === "selesai_packing") selesaiPackingCount++;
    else if (it.packingStatus === "tanpa_packing") tanpaPackingCount++;

    totalBiayaPacking += it.biayaPacking;
    typeCounts[it.packingLabel] = (typeCounts[it.packingLabel] || 0) + 1;
  }

  return {
    totalRecords: items.length,
    wajibCount,
    disarankanCount,
    perluKonfirmasiCount,
    menungguPackingCount,
    selesaiPackingCount,
    tanpaPackingCount,
    totalBiayaPacking,
    typeCounts,
    items,
  };
}
