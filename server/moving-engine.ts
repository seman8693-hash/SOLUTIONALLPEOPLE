export type MovingCategory = "rumah" | "kos" | "kantor";

export type MovingStatus =
  | "baru"
  | "cek_armada"
  | "penawaran_dikirim"
  | "deal"
  | "selesai"
  | "batal";

export type MovingPackingOption =
  | "tanpa_packing"
  | "kardus"
  | "kayu"
  | "kombinasi";

export interface MovingItem {
  nama: string;
  jumlah: number;
  panjangCm: number;
  lebarCm: number;
  tinggiCm: number;
  beratKg: number;
  volumeTotalM3: number;
  beratTotalKg: number;
}

export interface MovingRequestRecord {
  id: string;
  status: MovingStatus;
  kategori: MovingCategory;
  nama: string;
  hp: string;
  email: string;
  asal: string;
  tujuan: string;
  tanggalRencana: string;
  infoAkses: string;
  infoFoto: string;
  items: MovingItem[];
  totalItemQty: number;
  totalBeratKg: number;
  totalVolumeM3: number;
  rekomendasiArmada: string;
  armadaDipilih: string;
  jumlahRit: number;
  tarifPerRit: number;
  biayaAngkutan: number;
  jumlahTenaga: number;
  biayaTenaga: number;
  biayaTolParkir: number;
  packingOption: MovingPackingOption;
  biayaPacking: number;
  totalEstimasi: number;
  catatanCustomer: string;
  catatanAdmin: string;
  sumber: "web" | "admin";
  createdAt: string;
  updatedAt: string;
}

export interface MovingSummarySnapshot {
  totalRequests: number;
  baruCount: number;
  cekArmadaCount: number;
  penawaranCount: number;
  dealCount: number;
  selesaiCount: number;
  batalCount: number;
  withPackingCount: number;
  totalVolumeM3: number;
  totalBeratKg: number;
  totalEstimasiNilai: number;
  categoryCounts: Record<MovingCategory, number>;
  items: MovingRequestRecord[];
}

export const MOVING_CATEGORY_LABELS: Record<MovingCategory, string> = {
  rumah: "Pindahan Rumah",
  kos: "Pindahan Kos",
  kantor: "Pindahan Kantor",
};

export const MOVING_STATUS_LABELS: Record<MovingStatus, string> = {
  baru: "Baru Masuk",
  cek_armada: "Cek Armada & Akses",
  penawaran_dikirim: "Penawaran Dikirim",
  deal: "Deal / Terjadwal",
  selesai: "Selesai",
  batal: "Batal",
};

export const MOVING_PACKING_LABELS: Record<MovingPackingOption, string> = {
  tanpa_packing: "Tanpa Packing (Rp 0)",
  kardus: "Packing Kardus",
  kayu: "Packing Peti Kayu",
  kombinasi: "Kombinasi Kardus & Kayu",
};

function posNum(v: any, max = 1_000_000_000): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, max);
}

function cleanText(v: any, maxLen = 200): string {
  return String(v ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function normalizeMovingItems(raw: any): MovingItem[] {
  if (!Array.isArray(raw)) return [];
  const out: MovingItem[] = [];
  for (const row of raw.slice(0, 60)) {
    if (!row || typeof row !== "object") continue;
    const nama = cleanText(row.nama || row.name || "", 120);
    if (!nama) continue;
    const jumlah = Math.max(1, Math.min(500, Math.round(posNum(row.jumlah ?? row.qty ?? 1, 500))));
    const panjangCm = Math.round(posNum(row.panjangCm ?? row.p, 2000));
    const lebarCm = Math.round(posNum(row.lebarCm ?? row.l, 2000));
    const tinggiCm = Math.round(posNum(row.tinggiCm ?? row.t, 2000));
    const beratKg = Math.round(posNum(row.beratKg ?? row.berat, 50_000) * 100) / 100;
    const volumeTotalM3 =
      panjangCm > 0 && lebarCm > 0 && tinggiCm > 0
        ? Math.round(((panjangCm * lebarCm * tinggiCm * jumlah) / 1_000_000) * 1000) / 1000
        : Math.round(posNum(row.volumeTotalM3, 1000) * 1000) / 1000;
    const beratTotalKg = Math.round(beratKg * jumlah * 100) / 100;
    out.push({
      nama,
      jumlah,
      panjangCm,
      lebarCm,
      tinggiCm,
      beratKg,
      volumeTotalM3,
      beratTotalKg,
    });
  }
  return out;
}

export function computeMovingTotals(items: MovingItem[]): {
  totalItemQty: number;
  totalBeratKg: number;
  totalVolumeM3: number;
} {
  let totalItemQty = 0;
  let totalBeratKg = 0;
  let totalVolumeM3 = 0;
  for (const it of items) {
    totalItemQty += it.jumlah;
    totalBeratKg += it.beratTotalKg;
    totalVolumeM3 += it.volumeTotalM3;
  }
  return {
    totalItemQty,
    totalBeratKg: Math.round(totalBeratKg * 100) / 100,
    totalVolumeM3: Math.round(totalVolumeM3 * 1000) / 1000,
  };
}

export function recommendMovingFleet(totalVolumeM3: number, totalBeratKg: number): string {
  const v = posNum(totalVolumeM3, 5000);
  const w = posNum(totalBeratKg, 500_000);
  if (v <= 0 && w <= 0) return "Menunggu daftar barang & ukuran";
  if (v <= 3 && w <= 800) return "Grand Max Blind Van / Carry Box (±3–4 m³)";
  if (v <= 5 && w <= 1200) return "Pickup Bak / L300 Box (±5 m³)";
  if (v <= 10 && w <= 2500) return "Engkel / CDE Box (±10 m³)";
  if (v <= 18 && w <= 4500) return "Colt Diesel / CDD Box (±18 m³)";
  if (v <= 24 && w <= 6000) return "CDD Long Box (±24 m³)";
  return "Fuso Box / Multi-Rit (perlu cek mitra angkutan)";
}

export function computeMovingGrandTotal(input: {
  jumlahRit: number;
  tarifPerRit: number;
  biayaTenaga: number;
  biayaTolParkir: number;
  packingOption: MovingPackingOption;
  biayaPacking: number;
}): { biayaAngkutan: number; biayaPacking: number; totalEstimasi: number } {
  const rit = Math.max(1, Math.min(20, Math.round(posNum(input.jumlahRit || 1, 20))));
  const tarif = Math.round(posNum(input.tarifPerRit, 500_000_000));
  const biayaAngkutan = rit * tarif;
  const tenaga = Math.round(posNum(input.biayaTenaga, 200_000_000));
  const tolParkir = Math.round(posNum(input.biayaTolParkir, 100_000_000));
  // Official rule: Tanpa packing, tidak ada biaya packing tambahan.
  const packing =
    input.packingOption === "tanpa_packing"
      ? 0
      : Math.round(posNum(input.biayaPacking, 200_000_000));
  return {
    biayaAngkutan,
    biayaPacking: packing,
    totalEstimasi: biayaAngkutan + tenaga + tolParkir + packing,
  };
}

export function normalizeMovingRecord(raw: any): MovingRequestRecord | null {
  if (!raw || typeof raw !== "object" || !raw.id) return null;
  const validCategories: MovingCategory[] = ["rumah", "kos", "kantor"];
  const validStatuses: MovingStatus[] = [
    "baru",
    "cek_armada",
    "penawaran_dikirim",
    "deal",
    "selesai",
    "batal",
  ];
  const validPacking: MovingPackingOption[] = [
    "tanpa_packing",
    "kardus",
    "kayu",
    "kombinasi",
  ];
  const kategori: MovingCategory = validCategories.includes(raw.kategori)
    ? raw.kategori
    : "rumah";
  const status: MovingStatus = validStatuses.includes(raw.status) ? raw.status : "baru";
  const packingOption: MovingPackingOption = validPacking.includes(raw.packingOption)
    ? raw.packingOption
    : "tanpa_packing";

  const items = normalizeMovingItems(raw.items);
  const totals = computeMovingTotals(items);
  const fallbackVol =
    totals.totalVolumeM3 > 0
      ? totals.totalVolumeM3
      : Math.round(posNum(raw.totalVolumeM3, 5000) * 1000) / 1000;
  const fallbackKg =
    totals.totalBeratKg > 0
      ? totals.totalBeratKg
      : Math.round(posNum(raw.totalBeratKg, 500_000) * 100) / 100;
  const jumlahRit = Math.max(1, Math.min(20, Math.round(posNum(raw.jumlahRit || 1, 20))));
  const tarifPerRit = Math.round(posNum(raw.tarifPerRit, 500_000_000));
  const biayaTenaga = Math.round(posNum(raw.biayaTenaga, 200_000_000));
  const biayaTolParkir = Math.round(posNum(raw.biayaTolParkir, 100_000_000));
  const money = computeMovingGrandTotal({
    jumlahRit,
    tarifPerRit,
    biayaTenaga,
    biayaTolParkir,
    packingOption,
    biayaPacking: posNum(raw.biayaPacking, 200_000_000),
  });
  const rekomendasiArmada = recommendMovingFleet(fallbackVol, fallbackKg);

  return {
    id: cleanText(raw.id, 40).toUpperCase(),
    status,
    kategori,
    nama: cleanText(raw.nama, 120) || "-",
    hp: cleanText(raw.hp, 40),
    email: cleanText(raw.email, 120),
    asal: cleanText(raw.asal, 180) || "Jabotabek",
    tujuan: cleanText(raw.tujuan, 180),
    tanggalRencana: cleanText(raw.tanggalRencana, 40),
    infoAkses: cleanText(raw.infoAkses, 240),
    infoFoto: cleanText(raw.infoFoto, 300),
    items,
    totalItemQty: totals.totalItemQty,
    totalBeratKg: fallbackKg,
    totalVolumeM3: fallbackVol,
    rekomendasiArmada,
    armadaDipilih: cleanText(raw.armadaDipilih, 120) || rekomendasiArmada,
    jumlahRit,
    tarifPerRit,
    biayaAngkutan: money.biayaAngkutan,
    jumlahTenaga: Math.max(0, Math.min(20, Math.round(posNum(raw.jumlahTenaga, 20)))),
    biayaTenaga,
    biayaTolParkir,
    packingOption,
    biayaPacking: money.biayaPacking,
    totalEstimasi: money.totalEstimasi,
    catatanCustomer: cleanText(raw.catatanCustomer, 500),
    catatanAdmin: cleanText(raw.catatanAdmin, 500),
    sumber: raw.sumber === "admin" ? "admin" : "web",
    createdAt: cleanText(raw.createdAt, 60) || new Date().toISOString(),
    updatedAt: cleanText(raw.updatedAt, 60) || new Date().toISOString(),
  };
}

export function buildMovingSummary(db: Record<string, any>): MovingSummarySnapshot {
  const rawList = Array.isArray(db?.movingRequests) ? db.movingRequests : [];
  const items: MovingRequestRecord[] = [];
  for (const r of rawList) {
    const norm = normalizeMovingRecord(r);
    if (norm) items.push(norm);
  }

  let baruCount = 0;
  let cekArmadaCount = 0;
  let penawaranCount = 0;
  let dealCount = 0;
  let selesaiCount = 0;
  let batalCount = 0;
  let withPackingCount = 0;
  let totalVolumeM3 = 0;
  let totalBeratKg = 0;
  let totalEstimasiNilai = 0;
  const categoryCounts: Record<MovingCategory, number> = {
    rumah: 0,
    kos: 0,
    kantor: 0,
  };

  for (const it of items) {
    if (it.status === "baru") baruCount++;
    else if (it.status === "cek_armada") cekArmadaCount++;
    else if (it.status === "penawaran_dikirim") penawaranCount++;
    else if (it.status === "deal") dealCount++;
    else if (it.status === "selesai") selesaiCount++;
    else if (it.status === "batal") batalCount++;

    if (it.status !== "batal") {
      if (it.packingOption !== "tanpa_packing") withPackingCount++;
      totalVolumeM3 += it.totalVolumeM3;
      totalBeratKg += it.totalBeratKg;
      totalEstimasiNilai += it.totalEstimasi;
    }
    categoryCounts[it.kategori] = (categoryCounts[it.kategori] || 0) + 1;
  }

  return {
    totalRequests: items.length,
    baruCount,
    cekArmadaCount,
    penawaranCount,
    dealCount,
    selesaiCount,
    batalCount,
    withPackingCount,
    totalVolumeM3: Math.round(totalVolumeM3 * 1000) / 1000,
    totalBeratKg: Math.round(totalBeratKg * 100) / 100,
    totalEstimasiNilai: Math.round(totalEstimasiNilai),
    categoryCounts,
    items,
  };
}
