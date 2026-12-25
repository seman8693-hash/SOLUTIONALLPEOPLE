import type { MovingRequestRecord } from "../../server/moving-engine";
import { MOVING_CATEGORY_LABELS, MOVING_PACKING_LABELS } from "../../server/moving-engine";
import type { PackingQueueItem } from "../../server/packing-engine";

export type PrintDocType = "RESI" | "DO" | "INVOICE" | "LABEL" | "PACKING" | "MOVING";

export type PrintPaperSize = "A4" | "A5" | "THERMAL_100x150" | "THERMAL_80" | "THERMAL_58";

export interface PrintLineItem {
  name: string;
  qty?: number;
  unit?: string;
  detail?: string;
  amount?: number;
}

export interface PrintableDoc {
  docType: PrintDocType;
  refCode: string;
  dateStr: string;
  companyName: string;
  companyPhone: string;
  companyAddress: string;
  companyBank: string;
  senderName: string;
  senderPhone: string;
  origin: string;
  receiverName: string;
  receiverPhone: string;
  destination: string;
  mode: string;
  status: string;
  itemSummary: string;
  koli: number;
  weightKg: number;
  volumeM3?: number;
  dimensions?: string;
  packingLabel?: string;
  packingRequired?: boolean;
  packingNote?: string;
  fleetName?: string;
  accessInfo?: string;
  items: PrintLineItem[];
  subtotal: number;
  packingFee: number;
  insuranceFee?: number;
  extraFee?: number;
  discount?: number;
  totalAmount: number;
  paidAmount?: number;
  notes?: string;
  footerNote?: string;
  labelIndex?: number;
}

export const PRINT_DOC_LABELS: Record<PrintDocType, string> = {
  RESI: "Resi Pengiriman",
  DO: "DO / Surat Jalan",
  INVOICE: "Invoice / Kwitansi",
  LABEL: "Label Paket / Koli",
  PACKING: "Slip Packing",
  MOVING: "Estimasi / SJ Pindahan",
};

export const PRINT_PAPER_LABELS: Record<PrintPaperSize, string> = {
  A4: "A4 Standar (210×297 mm)",
  A5: "A5 Ringkas (148×210 mm)",
  THERMAL_100x150: "Label Termal (100×150 mm)",
  THERMAL_80: "Struk Termal 80 mm",
  THERMAL_58: "Struk Termal 58 mm",
};

const DEFAULT_CO = {
  name: "SOLUTION ALL PEOPLE (SOLAP)",
  phone: "0856-9431-0979",
  address: "Tangerang Raya, Banten — Jabotabek",
  bank: "Konfirmasi rekening resmi via WhatsApp 0856-9431-0979",
};

function esc(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtRp(val: number | undefined): string {
  const n = Math.round(Number(val) || 0);
  return `Rp ${n.toLocaleString("id-ID")}`;
}

function safeDate(raw?: string): string {
  if (!raw) return new Date().toLocaleDateString("id-ID");
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

export function normalizeCompanyInfo(co?: Record<string, any>) {
  return {
    name: String(co?.nama || co?.name || DEFAULT_CO.name),
    phone: String(co?.wa || co?.hp || co?.phone || DEFAULT_CO.phone),
    address: String(co?.alamat || co?.address || DEFAULT_CO.address),
    bank: String(co?.bank || DEFAULT_CO.bank),
  };
}

/**
 * Deterministic monochrome vector SVG barcode for crisp laser & thermal printing.
 */
export function buildBarcodeSvg(code: string, height = 44): string {
  const clean = String(code || "SOLAP").toUpperCase().replace(/[^A-Z0-9\-]/g, "");
  const chars = clean || "SOLAP";
  let x = 8;
  const bars: string[] = [];
  // Start guard
  bars.push(`<rect x="${x}" y="0" width="2" height="${height}" fill="#000"/>`);
  x += 4;
  bars.push(`<rect x="${x}" y="0" width="1.5" height="${height}" fill="#000"/>`);
  x += 3.5;

  for (let i = 0; i < chars.length; i++) {
    const codeNum = chars.charCodeAt(i);
    const pattern = [
      (codeNum & 1) ? 3 : 1.5,
      (codeNum & 2) ? 2.5 : 1,
      (codeNum & 4) ? 3 : 1.5,
      (codeNum & 8) ? 2 : 1,
      (codeNum & 16) ? 2.5 : 1.5,
      (codeNum & 32) ? 2 : 1,
    ];
    for (let j = 0; j < pattern.length; j++) {
      const w = pattern[j];
      if (j % 2 === 0) {
        bars.push(`<rect x="${x}" y="0" width="${w}" height="${height}" fill="#000"/>`);
      }
      x += w + 1;
    }
    x += 1;
  }
  // Stop guard
  bars.push(`<rect x="${x}" y="0" width="1.5" height="${height}" fill="#000"/>`);
  x += 3.5;
  bars.push(`<rect x="${x}" y="0" width="2.5" height="${height}" fill="#000"/>`);
  x += 10;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x} ${height}" width="100%" height="${height}" preserveAspectRatio="xMidYMid meet" style="max-width:260px;display:block;margin:0 auto">${bars.join("")}</svg>`;
}

export function fromMovingRecord(m: MovingRequestRecord, co?: Record<string, any>): PrintableDoc {
  const c = normalizeCompanyInfo(co);
  const items: PrintLineItem[] = (m.items || []).map((it) => ({
    name: it.nama,
    qty: it.jumlah,
    unit: "unit",
    detail: `${it.panjangCm}×${it.lebarCm}×${it.tinggiCm} cm • ${it.beratKg} kg/u • ${it.volumeTotalM3.toFixed(3)} m³`,
  }));
  if (m.biayaAngkutan > 0) {
    items.push({
      name: `Angkutan (${m.armadaDipilih || m.rekomendasiArmada})`,
      qty: m.jumlahRit || 1,
      unit: "rit",
      detail: `${fmtRp(m.tarifPerRit)} / rit`,
      amount: m.biayaAngkutan,
    });
  }
  if (m.biayaTenaga > 0) {
    items.push({
      name: "Tenaga Angkat / Helper",
      qty: m.jumlahTenaga || 0,
      unit: "orang",
      amount: m.biayaTenaga,
    });
  }
  if (m.biayaTolParkir > 0) {
    items.push({
      name: "Tol, Parkir & Akses",
      qty: 1,
      unit: "paket",
      amount: m.biayaTolParkir,
    });
  }
  if (m.packingOption !== "tanpa_packing" && m.biayaPacking > 0) {
    items.push({
      name: MOVING_PACKING_LABELS[m.packingOption] || "Packing Tambahan",
      qty: 1,
      unit: "paket",
      amount: m.biayaPacking,
    });
  }

  return {
    docType: "MOVING",
    refCode: m.id,
    dateStr: safeDate(m.tanggalRencana || m.createdAt),
    companyName: c.name,
    companyPhone: c.phone,
    companyAddress: c.address,
    companyBank: c.bank,
    senderName: m.nama,
    senderPhone: m.hp,
    origin: m.asal,
    receiverName: m.nama,
    receiverPhone: m.hp,
    destination: m.tujuan,
    mode: MOVING_CATEGORY_LABELS[m.kategori] || "Pindahan",
    status: String(m.status || "baru").toUpperCase().replace(/_/g, " "),
    itemSummary: `${m.totalItemQty} barang • ${m.totalBeratKg} kg • ${m.totalVolumeM3.toFixed(3)} m³`,
    koli: Math.max(1, m.totalItemQty || 1),
    weightKg: m.totalBeratKg,
    volumeM3: m.totalVolumeM3,
    packingLabel: MOVING_PACKING_LABELS[m.packingOption] || "Tanpa Packing (Rp 0)",
    fleetName: m.armadaDipilih || m.rekomendasiArmada,
    accessInfo: m.infoAkses,
    items,
    subtotal: m.biayaAngkutan + m.biayaTenaga + m.biayaTolParkir,
    packingFee: m.packingOption === "tanpa_packing" ? 0 : m.biayaPacking,
    totalAmount: m.totalEstimasi,
    notes: m.catatanCustomer || m.catatanAdmin,
    footerNote: "Tanpa packing, tidak ada biaya packing tambahan. Harga & jadwal dikonfirmasi sebelum booking.",
  };
}

export function fromPackingItem(it: PackingQueueItem, co?: Record<string, any>): PrintableDoc {
  const c = normalizeCompanyInfo(co);
  const [origin = "Tangerang Raya", destination = "-"] = String(it.route || "").split("→").map((s) => s.trim());
  const dims =
    it.panjangCm > 0 && it.lebarCm > 0 && it.tinggiCm > 0
      ? `${it.panjangCm}×${it.lebarCm}×${it.tinggiCm} cm`
      : "-";
  return {
    docType: "PACKING",
    refCode: it.refCode || it.id,
    dateStr: safeDate(it.createdAt),
    companyName: c.name,
    companyPhone: c.phone,
    companyAddress: c.address,
    companyBank: c.bank,
    senderName: it.customerName,
    senderPhone: it.phone,
    origin,
    receiverName: it.customerName,
    receiverPhone: it.phone,
    destination,
    mode: it.moda || "CARGO",
    status: String(it.shipmentStatus || "proses").toUpperCase(),
    itemSummary: it.itemName,
    koli: Math.max(1, it.koli || 1),
    weightKg: it.beratKg || 0,
    dimensions: dims,
    packingLabel: it.packingLabel,
    packingRequired: it.packingRequired,
    packingNote: `${it.packingRecommendation}${it.packingNote ? " • " + it.packingNote : ""}`,
    items: [
      {
        name: it.itemName,
        qty: it.koli || 1,
        unit: "koli",
        detail: `${it.beratKg || 0} kg • ${dims}`,
        amount: it.ongkirDasar || 0,
      },
      ...(it.biayaPacking > 0
        ? [{ name: `Biaya ${it.packingLabel}`, qty: 1, unit: "paket", amount: it.biayaPacking }]
        : []),
    ],
    subtotal: it.ongkirDasar || 0,
    packingFee: it.biayaPacking || 0,
    totalAmount: it.totalTagihan || (it.ongkirDasar || 0) + (it.biayaPacking || 0),
    notes: it.packingNote,
    footerNote: `Kategori: ${it.packingCategory} (${it.packingRequirementLabel}). Estimasi kayu: ${it.packingEstMin > 0 ? `${fmtRp(it.packingEstMin)}–${fmtRp(it.packingEstMax)}` : "konfirmasi ukuran"}.`,
  };
}

export function fromBooking(b: Record<string, any>, co?: Record<string, any>): PrintableDoc {
  const c = normalizeCompanyInfo(co);
  const dims =
    Number(b.panjangCm) > 0 && Number(b.lebarCm) > 0 && Number(b.tinggiCm) > 0
      ? `${b.panjangCm}×${b.lebarCm}×${b.tinggiCm} cm`
      : "-";
  const total = Number(b.totalTagihan) || 0;
  const packFee = Number(b.biayaPacking) || 0;
  const insFee = Number(b.asuransi) || 0;
  const disc = Number(b.diskonNominal) || 0;
  const sub = Math.max(0, total - packFee - insFee + disc);
  return {
    docType: "RESI",
    refCode: String(b.noIssued || b.id || "BKG"),
    dateStr: safeDate(b.createdAt || b.tanggal),
    companyName: c.name,
    companyPhone: c.phone,
    companyAddress: c.address,
    companyBank: c.bank,
    senderName: String(b.pengirim || "-"),
    senderPhone: String(b.hp || ""),
    origin: String(b.alamatPickup || b.asal || "Tangerang Raya"),
    receiverName: String(b.penerima || b.pengirim || "-"),
    receiverPhone: String(b.hpPenerima || b.hp || ""),
    destination: String(b.alamatTujuanLengkap || b.tujuan || "-"),
    mode: String(b.tipeMuatan === "ftl" ? "FTL" : b.moda || "DARAT").toUpperCase(),
    status: String(b.status || "pending").toUpperCase(),
    itemSummary: String(b.jenisBarang || "Barang Cargo"),
    koli: Math.max(1, Number(b.koli) || 1),
    weightKg: Number(b.beratChargeable || b.beratKg) || 0,
    volumeM3: Number(b.volumeM3) || 0,
    dimensions: dims,
    packingLabel: b.packingLabel || "",
    items: [
      {
        name: String(b.jenisBarang || "Pengiriman Cargo"),
        qty: Math.max(1, Number(b.koli) || 1),
        unit: "koli",
        detail: `${Number(b.beratChargeable || b.beratKg) || 0} kg • ${dims}`,
        amount: sub,
      },
    ],
    subtotal: sub,
    packingFee: packFee,
    insuranceFee: insFee,
    discount: disc,
    totalAmount: total,
    notes: String(b.catatan || b.notes || ""),
    footerNote: "Simpan resi ini sebagai bukti resmi pengiriman melalui SOLAP.",
  };
}

export function fromShipment(s: Record<string, any>, co?: Record<string, any>): PrintableDoc {
  const c = normalizeCompanyInfo(co);
  const total = Number(s.totalTagihan || s.harga || s.ongkir) || 0;
  const packFee = Number(s.biayaPacking) || 0;
  return {
    docType: "RESI",
    refCode: String(s.resi || s.noResi || s.id || "RESI"),
    dateStr: safeDate(s.tanggal || s.createdAt),
    companyName: c.name,
    companyPhone: c.phone,
    companyAddress: c.address,
    companyBank: c.bank,
    senderName: String(s.pengirim || c.name),
    senderPhone: String(s.hpPengirim || c.phone),
    origin: String(s.asal || "Tangerang Raya"),
    receiverName: String(s.penerima || s.pembeli || "-"),
    receiverPhone: String(s.hpPenerima || s.hp || ""),
    destination: String(s.tujuan || s.kota || "-"),
    mode: String(s.layanan || s.kurir || "CARGO").toUpperCase(),
    status: String(s.status || "proses").toUpperCase(),
    itemSummary: String(s.namaBarang || s.barang || "Paket Cargo"),
    koli: Math.max(1, Number(s.koli) || 1),
    weightKg: Number(s.beratKg || s.berat) || 0,
    packingLabel: s.packingLabel || "",
    items: [
      {
        name: String(s.namaBarang || s.barang || "Paket Cargo"),
        qty: Math.max(1, Number(s.koli) || 1),
        unit: "koli",
        detail: `${Number(s.beratKg || s.berat) || 0} kg`,
        amount: Math.max(0, total - packFee),
      },
    ],
    subtotal: Math.max(0, total - packFee),
    packingFee: packFee,
    totalAmount: total,
    notes: String(s.catatan || ""),
    footerNote: "Harap periksa kondisi fisik & jumlah koli saat barang diterima.",
  };
}

export function fromSale(s: Record<string, any>, co?: Record<string, any>): PrintableDoc {
  const c = normalizeCompanyInfo(co);
  const total = Number(s.totalTagihan || s.hargaJual || s.total) || 0;
  const paid = s.status === "lunas" ? total : Number(s.dpAmount) || 0;
  const rawItems: PrintLineItem[] = Array.isArray(s.items)
    ? s.items.map((it: any) => ({
        name: String(it.nama || it.name || "Layanan / Barang"),
        qty: Number(it.qty || it.jumlah) || 1,
        unit: String(it.satuan || "unit"),
        amount: Number(it.subtotal || it.total || it.harga) || 0,
      }))
    : [
        {
          name: String(s.layanan || s.namaBarang || s.deskripsi || "Tagihan Pengiriman Cargo"),
          qty: Number(s.qty || s.koli) || 1,
          unit: "paket",
          amount: total,
        },
      ];
  return {
    docType: "INVOICE",
    refCode: String(s.noInvoice || s.invoiceNo || s.id || "INV"),
    dateStr: safeDate(s.tanggal || s.createdAt),
    companyName: c.name,
    companyPhone: c.phone,
    companyAddress: c.address,
    companyBank: c.bank,
    senderName: c.name,
    senderPhone: c.phone,
    origin: String(s.asal || "Tangerang Raya"),
    receiverName: String(s.pelanggan || s.pembeli || s.customerName || "-"),
    receiverPhone: String(s.hp || s.phone || ""),
    destination: String(s.tujuan || s.alamat || "-"),
    mode: String(s.layanan || "CARGO").toUpperCase(),
    status: String(s.status || "unpaid").toUpperCase(),
    itemSummary: String(s.namaBarang || s.layanan || "Invoice Cargo"),
    koli: Math.max(1, Number(s.koli) || 1),
    weightKg: Number(s.beratKg || s.berat) || 0,
    items: rawItems,
    subtotal: total,
    packingFee: 0,
    totalAmount: total,
    paidAmount: paid,
    notes: String(s.catatan || ""),
    footerNote: `Pembayaran transfer ke: ${c.bank}`,
  };
}

export function fromOrder(o: Record<string, any>, co?: Record<string, any>): PrintableDoc {
  const c = normalizeCompanyInfo(co);
  const total = Number(o.amount) || 0;
  return {
    docType: "DO",
    refCode: String(o.id || "ORD"),
    dateStr: safeDate(o.orderDate || o.createdAt),
    companyName: c.name,
    companyPhone: c.phone,
    companyAddress: c.address,
    companyBank: c.bank,
    senderName: c.name,
    senderPhone: c.phone,
    origin: "Tangerang Raya",
    receiverName: String(o.customerName || "-"),
    receiverPhone: String(o.customerPhone || ""),
    destination: String(o.description || "-"),
    mode: "ORDER",
    status: String(o.status || "confirmed").toUpperCase(),
    itemSummary: String(o.description || "Confirmed Order"),
    koli: 1,
    weightKg: 0,
    items: [
      {
        name: String(o.description || "Order Layanan SOLAP"),
        qty: 1,
        unit: "order",
        amount: total,
      },
    ],
    subtotal: total,
    packingFee: 0,
    totalAmount: total,
    footerNote: "Harap tanda tangan saat barang/layanan diserahkan.",
  };
}

export function renderPrintHtml(doc: PrintableDoc, paper: PrintPaperSize, overrideType?: PrintDocType, koliIndex?: number): string {
  const docType = overrideType || doc.docType;
  const title = PRINT_DOC_LABELS[docType] || "Dokumen Resmi";
  const barcode = buildBarcodeSvg(doc.refCode, paper === "THERMAL_58" ? 30 : 40);
  const hidePrice = docType === "DO" || docType === "LABEL" || docType === "PACKING";
  const koliText = koliIndex ? `KOLI ${koliIndex} / ${doc.koli || 1}` : `${doc.koli || 1} KOLI`;

  if (paper === "THERMAL_100x150") {
    return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(title)} - ${esc(doc.refCode)}</title>
<style>
  @page { size: 100mm 150mm; margin: 3mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; margin: 0; padding: 0; color: #000; background: #fff; font-size: 11px; line-height: 1.3; }
  .box { border: 2px solid #000; width: 94mm; min-height: 142mm; margin: 0 auto; display: flex; flex-direction: column; }
  .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #000; padding: 6px 8px; }
  .brand { font-size: 15px; font-weight: 900; letter-spacing: .5px; }
  .mode { border: 2px solid #000; padding: 2px 7px; font-weight: 900; font-size: 12px; }
  .bc { text-align: center; padding: 8px 6px 4px; border-bottom: 2px solid #000; }
  .code { font-family: "Courier New", monospace; font-size: 15px; font-weight: 900; letter-spacing: 1px; margin-top: 3px; }
  .route { display: flex; border-bottom: 2px solid #000; }
  .route > div { flex: 1; padding: 6px 8px; }
  .route > div:first-child { border-right: 1.5px solid #000; }
  .lbl { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: .4px; color: #333; }
  .big { font-size: 14px; font-weight: 900; margin-top: 2px; }
  .blk { padding: 7px 8px; border-bottom: 1.5px solid #000; }
  .meta { display: flex; border-bottom: 1.5px solid #000; text-align: center; }
  .meta > div { flex: 1; padding: 6px 4px; border-right: 1px solid #000; }
  .meta > div:last-child { border-right: 0; }
  .badge { display: inline-block; background: #000; color: #fff; font-weight: 900; padding: 2px 6px; font-size: 10px; margin-top: 3px; }
  .foot { margin-top: auto; padding: 6px 8px; font-size: 9.5px; display: flex; justify-content: space-between; align-items: flex-end; }
</style></head><body>
<div class="box">
  <div class="hdr">
    <div>
      <div class="brand">SOLAP</div>
      <div style="font-size:8.5px;font-weight:700">${esc(doc.companyPhone)}</div>
    </div>
    <div style="text-align:right">
      <div style="font-size:9px;font-weight:700">${esc(title.toUpperCase())}</div>
      <div class="mode">${esc(doc.mode)}</div>
    </div>
  </div>
  <div class="bc">${barcode}<div class="code">${esc(doc.refCode)}</div></div>
  <div class="route">
    <div><div class="lbl">Asal</div><div class="big">${esc(doc.origin)}</div></div>
    <div><div class="lbl">Tujuan</div><div class="big">${esc(doc.destination)}</div></div>
  </div>
  <div class="blk">
    <div class="lbl">Penerima</div>
    <div style="font-size:14px;font-weight:900;margin-top:1px">${esc(doc.receiverName)}</div>
    ${doc.receiverPhone ? `<div style="font-size:12px;font-weight:700">${esc(doc.receiverPhone)}</div>` : ""}
    <div style="font-size:10.5px;margin-top:2px">${esc(doc.destination)}</div>
  </div>
  <div class="blk">
    <div class="lbl">Pengirim</div>
    <div style="font-size:11.5px;font-weight:800">${esc(doc.senderName)} ${doc.senderPhone ? `• ${esc(doc.senderPhone)}` : ""}</div>
  </div>
  <div class="meta">
    <div><div class="lbl">Jumlah</div><div style="font-size:12px;font-weight:900">${esc(koliText)}</div></div>
    <div><div class="lbl">Berat</div><div style="font-size:12px;font-weight:900">${esc(doc.weightKg || 0)} kg</div></div>
    <div><div class="lbl">Tgl</div><div style="font-size:11px;font-weight:800">${esc(doc.dateStr)}</div></div>
  </div>
  <div class="blk">
    <div class="lbl">Isi / Barang</div>
    <div style="font-size:12px;font-weight:800;margin-top:2px">${esc(doc.itemSummary)}</div>
    ${doc.dimensions && doc.dimensions !== "-" ? `<div style="font-size:10px;margin-top:2px">Dimensi: ${esc(doc.dimensions)}</div>` : ""}
    ${doc.fleetName ? `<div style="font-size:10px;margin-top:2px">Armada: <strong>${esc(doc.fleetName)}</strong></div>` : ""}
    ${doc.packingLabel ? `<div class="badge">${esc(doc.packingRequired ? "WAJIB " : "")}${esc(doc.packingLabel.toUpperCase())}</div>` : ""}
    ${doc.accessInfo ? `<div style="font-size:9.5px;margin-top:3px">Akses: ${esc(doc.accessInfo)}</div>` : ""}
    ${doc.notes ? `<div style="font-size:9.5px;margin-top:3px">Cat: ${esc(doc.notes)}</div>` : ""}
  </div>
  ${!hidePrice && doc.totalAmount > 0 ? `<div class="blk" style="display:flex;justify-content:space-between;font-weight:900;font-size:13px"><span>TOTAL</span><span>${esc(fmtRp(doc.totalAmount))}</span></div>` : ""}
  <div class="foot">
    <div><strong>${esc(doc.companyName)}</strong><br>${esc(doc.companyAddress)}</div>
    <div style="text-align:right;font-weight:700">${esc(doc.status)}</div>
  </div>
</div></body></html>`;
  }

  if (paper === "THERMAL_80" || paper === "THERMAL_58") {
    const wMm = paper === "THERMAL_58" ? 54 : 74;
    const fSize = paper === "THERMAL_58" ? "10px" : "11px";
    return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(title)} - ${esc(doc.refCode)}</title>
<style>
  @page { size: ${paper === "THERMAL_58" ? "58mm" : "80mm"} auto; margin: 2mm; }
  * { box-sizing: border-box; }
  body { font-family: "Courier New", Consolas, monospace; margin: 0; padding: 0; color: #000; background: #fff; font-size: ${fSize}; line-height: 1.32; }
  .roll { width: ${wMm}mm; margin: 0 auto; padding: 2px 0 10px; }
  .c { text-align: center; }
  .b { font-weight: 900; }
  .hr { border-top: 1px dashed #000; margin: 5px 0; }
  .row { display: flex; justify-content: space-between; gap: 6px; margin: 2px 0; }
  .row span:last-child { text-align: right; white-space: nowrap; }
</style></head><body>
<div class="roll">
  <div class="c b" style="font-size:${paper === "THERMAL_58" ? "13px" : "15px"}">SOLAP</div>
  <div class="c" style="font-size:9px">${esc(doc.companyName)}</div>
  <div class="c" style="font-size:9px">WA: ${esc(doc.companyPhone)}</div>
  <div class="hr"></div>
  <div class="c b">${esc(title.toUpperCase())}</div>
  <div class="c" style="margin:3px 0">${barcode}</div>
  <div class="c b">${esc(doc.refCode)}</div>
  <div class="row"><span>Tgl</span><span>${esc(doc.dateStr)}</span></div>
  <div class="row"><span>Moda</span><span>${esc(doc.mode)}</span></div>
  <div class="row"><span>Status</span><span>${esc(doc.status)}</span></div>
  <div class="hr"></div>
  <div class="b">ASAL → TUJUAN</div>
  <div>${esc(doc.origin)} → ${esc(doc.destination)}</div>
  <div class="hr"></div>
  <div class="b">PENGIRIM:</div>
  <div>${esc(doc.senderName)} ${doc.senderPhone ? `(${esc(doc.senderPhone)})` : ""}</div>
  <div class="b" style="margin-top:3px">PENERIMA:</div>
  <div>${esc(doc.receiverName)} ${doc.receiverPhone ? `(${esc(doc.receiverPhone)})` : ""}</div>
  <div class="hr"></div>
  <div class="row"><span>Koli</span><span>${esc(koliText)}</span></div>
  <div class="row"><span>Berat</span><span>${esc(doc.weightKg || 0)} kg</span></div>
  ${doc.volumeM3 ? `<div class="row"><span>Volume</span><span>${esc(doc.volumeM3.toFixed(3))} m³</span></div>` : ""}
  ${doc.packingLabel ? `<div>Packing: ${esc(doc.packingLabel)}</div>` : ""}
  ${doc.fleetName ? `<div>Armada: ${esc(doc.fleetName)}</div>` : ""}
  <div class="hr"></div>
  <div class="b">RINCIAN:</div>
  ${doc.items
    .map(
      (it) => `<div style="margin:3px 0">
    <div>${esc(it.qty || 1)}x ${esc(it.name)}</div>
    ${it.detail ? `<div style="font-size:9px">${esc(it.detail)}</div>` : ""}
    ${!hidePrice && it.amount ? `<div class="row"><span></span><span>${esc(fmtRp(it.amount))}</span></div>` : ""}
  </div>`
    )
    .join("")}
  ${!hidePrice
    ? `<div class="hr"></div>
    ${doc.packingFee > 0 ? `<div class="row"><span>Packing</span><span>${esc(fmtRp(doc.packingFee))}</span></div>` : ""}
    ${doc.insuranceFee ? `<div class="row"><span>Asuransi</span><span>${esc(fmtRp(doc.insuranceFee))}</span></div>` : ""}
    ${doc.discount ? `<div class="row"><span>Diskon</span><span>-${esc(fmtRp(doc.discount))}</span></div>` : ""}
    <div class="row b" style="font-size:${paper === "THERMAL_58" ? "11.5px" : "13px"}"><span>TOTAL</span><span>${esc(fmtRp(doc.totalAmount))}</span></div>
    ${doc.paidAmount ? `<div class="row"><span>Dibayar</span><span>${esc(fmtRp(doc.paidAmount))}</span></div><div class="row b"><span>Sisa</span><span>${esc(fmtRp(Math.max(0, doc.totalAmount - doc.paidAmount)))}</span></div>` : ""}`
    : ""}
  ${doc.notes ? `<div class="hr"></div><div>Cat: ${esc(doc.notes)}</div>` : ""}
  ${docType === "DO" || docType === "MOVING"
    ? `<div class="hr"></div><div class="row" style="margin-top:8px"><span>Pengirim</span><span>Penerima</span></div><div class="row" style="margin-top:26px"><span>(______)</span><span>(______)</span></div>`
    : ""}
  <div class="hr"></div>
  <div class="c" style="font-size:9px">${esc(doc.footerNote || "Terima kasih telah menggunakan SOLAP.")}</div>
</div></body></html>`;
  }

  // Standard A4 / A5
  const isA5 = paper === "A5";
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(title)} - ${esc(doc.refCode)}</title>
<style>
  @page { size: ${isA5 ? "A5 portrait" : "A4 portrait"}; margin: ${isA5 ? "8mm" : "12mm"}; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Arial, Helvetica, sans-serif; margin: 0; padding: 0; color: #0f172a; background: #fff; font-size: ${isA5 ? "10.5px" : "12px"}; line-height: 1.45; }
  .sheet { max-width: ${isA5 ? "132mm" : "186mm"}; margin: 0 auto; }
  .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #072947; padding-bottom: 10px; margin-bottom: 12px; gap: 12px; }
  .brand-row { display: flex; align-items: center; gap: 10px; }
  .brand-row img { width: ${isA5 ? "40px" : "52px"}; height: ${isA5 ? "40px" : "52px"}; border-radius: 8px; object-fit: cover; border: 1px solid #cbd5e1; }
  .co-name { font-size: ${isA5 ? "14px" : "18px"}; font-weight: 900; color: #072947; margin: 0; }
  .co-meta { font-size: ${isA5 ? "9.5px" : "11px"}; color: #475569; margin-top: 2px; }
  .doc-badge { text-align: right; }
  .doc-title { font-size: ${isA5 ? "13px" : "16px"}; font-weight: 900; color: #0b5d94; text-transform: uppercase; letter-spacing: .5px; }
  .doc-code { font-family: "Courier New", monospace; font-size: ${isA5 ? "12px" : "14px"}; font-weight: 900; margin: 3px 0; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; }
  .panel { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
  .lbl { font-size: 9.5px; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: .4px; }
  .val { font-weight: 800; color: #0f172a; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  th { background: #072947; color: #fff; text-align: left; padding: 6px 8px; font-size: ${isA5 ? "9.5px" : "11px"}; text-transform: uppercase; }
  td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; vertical-align: top; }
  .num { text-align: right; white-space: nowrap; }
  .totals { margin-left: auto; width: ${isA5 ? "100%" : "290px"}; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 12px; background: #f8fafc; }
  .t-row { display: flex; justify-content: space-between; margin: 3px 0; }
  .t-grand { border-top: 2px solid #072947; margin-top: 6px; padding-top: 6px; font-size: ${isA5 ? "12px" : "14px"}; font-weight: 900; color: #072947; }
  .sigs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-top: 22px; text-align: center; }
  .sig-box { border-top: 1px solid #334155; padding-top: 4px; margin-top: 46px; font-size: 10.5px; font-weight: 700; color: #334155; }
  .foot { margin-top: 14px; padding-top: 8px; border-top: 1px dashed #94a3b8; font-size: 10px; color: #475569; }
</style></head><body>
<div class="sheet">
  <div class="hdr">
    <div class="brand-row">
      <img src="/assets/solap_emblem_1797612779851-DkB2JRb9.jpg" alt="SOLAP" />
      <div>
        <h1 class="co-name">${esc(doc.companyName)}</h1>
        <div class="co-meta">${esc(doc.companyAddress)}</div>
        <div class="co-meta">Telp / WA: <strong>${esc(doc.companyPhone)}</strong></div>
      </div>
    </div>
    <div class="doc-badge">
      <div class="doc-title">${esc(title)}</div>
      <div class="doc-code">${esc(doc.refCode)}</div>
      <div style="font-size:10px;color:#475569">${esc(doc.dateStr)} • <strong>${esc(doc.status)}</strong></div>
    </div>
  </div>

  <div style="text-align:center;margin-bottom:10px">${barcode}</div>

  <div class="grid2">
    <div class="panel">
      <div class="lbl">${docType === "INVOICE" ? "Ditagihkan Kepada" : "Pengirim / Asal"}</div>
      <div class="val">${esc(doc.senderName)}</div>
      ${doc.senderPhone ? `<div>${esc(doc.senderPhone)}</div>` : ""}
      <div style="color:#334155">Asal: <strong>${esc(doc.origin)}</strong></div>
    </div>
    <div class="panel">
      <div class="lbl">${docType === "INVOICE" ? "Tujuan / Rute" : "Penerima / Tujuan"}</div>
      <div class="val">${esc(doc.receiverName)}</div>
      ${doc.receiverPhone ? `<div>${esc(doc.receiverPhone)}</div>` : ""}
      <div style="color:#334155">Tujuan: <strong>${esc(doc.destination)}</strong></div>
    </div>
  </div>

  <div class="panel" style="margin-bottom:12px;display:flex;flex-wrap:wrap;gap:16px">
    <div><span class="lbl">Layanan</span><div class="val">${esc(doc.mode)}</div></div>
    <div><span class="lbl">Jumlah</span><div class="val">${esc(koliText)}</div></div>
    <div><span class="lbl">Berat</span><div class="val">${esc(doc.weightKg || 0)} kg</div></div>
    ${doc.volumeM3 ? `<div><span class="lbl">Volume</span><div class="val">${esc(doc.volumeM3.toFixed(3))} m³</div></div>` : ""}
    ${doc.dimensions && doc.dimensions !== "-" ? `<div><span class="lbl">Dimensi</span><div class="val">${esc(doc.dimensions)}</div></div>` : ""}
    ${doc.packingLabel ? `<div><span class="lbl">Opsi Packing</span><div class="val">${esc(doc.packingRequired ? "[WAJIB] " : "")}${esc(doc.packingLabel)}</div></div>` : ""}
    ${doc.fleetName ? `<div><span class="lbl">Armada</span><div class="val">${esc(doc.fleetName)}</div></div>` : ""}
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:32px">No</th>
        <th>Uraian / Barang</th>
        <th style="width:76px;text-align:center">Jml</th>
        ${!hidePrice ? `<th style="width:120px;text-align:right">Nominal</th>` : `<th style="width:90px;text-align:center">Cek</th>`}
      </tr>
    </thead>
    <tbody>
      ${doc.items
        .map(
          (it, idx) => `<tr>
        <td>${idx + 1}</td>
        <td><strong>${esc(it.name)}</strong>${it.detail ? `<div style="font-size:10px;color:#475569">${esc(it.detail)}</div>` : ""}</td>
        <td style="text-align:center">${esc(it.qty || 1)} ${esc(it.unit || "")}</td>
        ${!hidePrice ? `<td class="num">${it.amount ? esc(fmtRp(it.amount)) : "-"}</td>` : `<td style="text-align:center">☐</td>`}
      </tr>`
        )
        .join("")}
    </tbody>
  </table>

  ${!hidePrice
    ? `<div class="totals">
      <div class="t-row"><span>Subtotal</span><span>${esc(fmtRp(doc.subtotal))}</span></div>
      ${doc.packingFee > 0 ? `<div class="t-row"><span>Biaya Packing</span><span>${esc(fmtRp(doc.packingFee))}</span></div>` : ""}
      ${doc.insuranceFee ? `<div class="t-row"><span>Asuransi</span><span>${esc(fmtRp(doc.insuranceFee))}</span></div>` : ""}
      ${doc.discount ? `<div class="t-row"><span>Diskon</span><span>-${esc(fmtRp(doc.discount))}</span></div>` : ""}
      <div class="t-row t-grand"><span>TOTAL</span><span>${esc(fmtRp(doc.totalAmount))}</span></div>
      ${doc.paidAmount ? `<div class="t-row"><span>Sudah Dibayar / DP</span><span>${esc(fmtRp(doc.paidAmount))}</span></div><div class="t-row" style="font-weight:800;color:#b91c1c"><span>Sisa Tagihan</span><span>${esc(fmtRp(Math.max(0, doc.totalAmount - doc.paidAmount)))}</span></div>` : ""}
    </div>`
    : ""}

  ${doc.accessInfo ? `<div class="panel" style="margin-top:10px"><div class="lbl">Akses / Lantai / Lift</div><div>${esc(doc.accessInfo)}</div></div>` : ""}
  ${doc.notes || doc.packingNote ? `<div class="panel" style="margin-top:10px"><div class="lbl">Catatan</div><div>${esc(doc.notes || doc.packingNote)}</div></div>` : ""}

  ${docType !== "INVOICE"
    ? `<div class="sigs">
      <div><div class="sig-box">Pengirim</div></div>
      <div><div class="sig-box">Kurir / Sopir / Petugas</div></div>
      <div><div class="sig-box">Penerima</div></div>
    </div>`
    : `<div class="sigs">
      <div></div>
      <div></div>
      <div><div class="sig-box">Admin / Keuangan SOLAP</div></div>
    </div>`}

  <div class="foot">
    ${esc(doc.footerNote || "Dokumen resmi SOLUTION ALL PEOPLE (SOLAP).")}
  </div>
</div></body></html>`;
}

/**
 * Print via hidden same-origin iframe (never uses window.open, zero popup blocking).
 */
export function triggerIframePrint(html: string): void {
  const prev = document.getElementById("solap-print-iframe");
  if (prev) prev.remove();

  const iframe = document.createElement("iframe");
  iframe.id = "solap-print-iframe";
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();

  const runPrint = () => {
    try {
      win.focus();
      win.print();
    } catch {
      // ignore print dialog cancel errors
    }
    setTimeout(() => {
      try {
        iframe.remove();
      } catch {}
    }, 1500);
  };

  if (iframe.contentDocument?.readyState === "complete") {
    setTimeout(runPrint, 250);
  } else {
    iframe.onload = () => setTimeout(runPrint, 250);
    setTimeout(runPrint, 800);
  }
}
