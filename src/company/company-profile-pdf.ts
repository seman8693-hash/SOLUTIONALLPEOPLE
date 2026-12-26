import { jsPDF } from "jspdf";

export interface CompanyProfileData {
  nama: string;
  tagline: string;
  bidangUsaha: string;
  tahunBerdiri: string;
  legalitas: string;
  alamat: string;
  hubOperasional: string;
  hp: string;
  wa: string;
  email: string;
  website: string;
  bank: string;
  tentangKami: string;
  visi: string;
  misi: string[];
  keunggulan: string[];
  pimpinan: string;
  allowCustomerExport?: boolean;
}

export interface ProfileFleetRow {
  nama: string;
  dimensi: string;
  kapasitasM3: string;
  kapasitasKg: string;
  cakupan: string;
}

export interface ProfileRateRow {
  asal: string;
  tujuan: string;
  moda: string;
  harga: string;
  leadTime: string;
}

const DEFAULT_FLEET_ROWS: ProfileFleetRow[] = [
  { nama: "Blind Van", dimensi: "240 × 140 × 120 cm", kapasitasM3: "4.03 m³", kapasitasKg: "800 kg", cakupan: "Jabodetabek / Dalam Kota" },
  { nama: "Pickup Box / Bak", dimensi: "240 × 160 × 120 cm", kapasitasM3: "4.61 m³", kapasitasKg: "1.000 kg", cakupan: "Jabodetabek / Antar Kota" },
  { nama: "CDE / Engkel Box", dimensi: "310 × 170 × 170 cm", kapasitasM3: "8.96 m³", kapasitasKg: "2.000 kg", cakupan: "Jawa & Bali" },
  { nama: "CDD / Double Box", dimensi: "420 × 190 × 190 cm", kapasitasM3: "15.16 m³", kapasitasKg: "4.000 kg", cakupan: "Jawa, Bali & Sumatera" },
  { nama: "Fuso Box / Bak", dimensi: "600 × 230 × 220 cm", kapasitasM3: "30.36 m³", kapasitasKg: "8.000 kg", cakupan: "Lintas Provinsi" },
  { nama: "Tronton Box", dimensi: "750 × 240 × 230 cm", kapasitasM3: "41.40 m³", kapasitasKg: "15.000 kg", cakupan: "Lintas Pulau / Proyek" },
  { nama: "Wingbox", dimensi: "940 × 240 × 240 cm", kapasitasM3: "54.14 m³", kapasitasKg: "20.000 kg", cakupan: "Distribusi Besar / Pabrik" },
];

export const DEFAULT_COMPANY_PROFILE: CompanyProfileData = {
  nama: "SOLUTION ALL PEOPLE (SOLAP)",
  tagline: "One Solution, For Everyone — Cargo LTL/FTL, Packing & Pengadaan Terpadu",
  bidangUsaha: "Jasa Ekspedisi Cargo (Darat, Laut, Udara), Charter Truk FTL, Pindahan, Packing Standar & Pengadaan Perlengkapan K3",
  tahunBerdiri: "2025",
  legalitas: "Operasional Resmi • Layanan Korporasi, UMKM & Perorangan",
  alamat: "Palanyar, Kec. Cipeucang, Kabupaten Pandeglang, Banten 14722",
  hubOperasional: "Hub Pasar Kemis, Tangerang Raya — Banten (Jabotabek Distribution Hub)",
  hp: "0856-9431-0979",
  wa: "6285694310979",
  email: "procurement@solutionallpeople.co.id",
  website: "https://solutionallpeople.seman8693.workers.dev",
  bank: "BCA 8830192831 a/n Solution All People",
  tentangKami:
    "Solution All People (SOLAP) adalah penyedia layanan logistik cargo multi-moda (Darat, Laut, dan Udara), penyewaan armada penuh FTL (Full Truck Load), jasa pindahan dan packing berstandar keamanan industri, serta pengadaan perlengkapan keselamatan kerja (Safety K3). Kami melayani pengiriman dari Jabodetabek dan Tangerang Raya ke seluruh kota besar dan pelosok Indonesia dengan transparansi perhitungan berat/volume, pemantauan 8 tahap pengiriman real-time, serta bukti serah terima digital (POD) yang terverifikasi.",
  visi:
    "Menjadi mitra logistik cargo darat, udara, dan laut serta pengadaan industri yang paling tepercaya, transparan, dan responsif bagi pelaku usaha maupun perorangan di seluruh Indonesia.",
  misi: [
    "Menghadirkan layanan pengiriman multi-moda nasional (LTL & FTL) yang aman, tepat waktu, dan mudah dipantau secara real-time.",
    "Memberikan perhitungan tarif, kubikasi (m³), volumetrik, serta biaya packing yang jujur, terukur, dan terpisah secara transparan.",
    "Melindungi setiap kiriman bernilai tinggi dan rentan benturan melalui 5 standar packing (Kardus, Bubble Wrap, Kayu, Stretch Film, Pallet).",
    "Mengintegrasikan sistem pemesanan, invoice, audit log, dan bukti serah terima (POD) berbasis digital untuk kepastian bisnis klien.",
  ],
  keunggulan: [
    "Multi-Moda Lengkap: Cargo Darat, Kapal Laut & Kargo Udara Express",
    "Fleksibel LTL (Eceran Kg/Koli) hingga Charter Truk FTL (4 m³ – 54 m³)",
    "Tracking 8-Tahap Berurutan + Dokumentasi Foto/Video & POD Terkunci",
    "Deteksi Otomatis Barang Wajib Packing + Rumus Packing Kayu Transparan",
    "Integrasi Layanan Pindahan Rumah/Kantor & Pengadaan Safety K3",
    "Dukungan Layanan Cepat via WhatsApp & Aplikasi Mobile/Web Terpadu",
  ],
  pimpinan: "Eman Sulaeman (CEO & Founder)",
};

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function loadCompanyProfileData(dbCompany?: Record<string, any>): CompanyProfileData {
  const savedCo = readLocalJson<Record<string, any>>("sap_company_v2", {});
  const savedProf = readLocalJson<Partial<CompanyProfileData>>("sap_company_profile_v1", {});
  const co = { ...savedCo, ...(dbCompany || {}) };

  const namaRaw = String(savedProf.nama || co.nama || co.name || DEFAULT_COMPANY_PROFILE.nama).trim();
  const taglineRaw = String(savedProf.tagline || co.slogan || DEFAULT_COMPANY_PROFILE.tagline).trim();
  const alamatRaw = String(savedProf.alamat || co.alamat || co.address || DEFAULT_COMPANY_PROFILE.alamat).trim();
  const hpRaw = String(savedProf.hp || co.hp || co.phone || DEFAULT_COMPANY_PROFILE.hp).trim();
  const waRaw = String(savedProf.wa || co.wa || DEFAULT_COMPANY_PROFILE.wa).trim();
  const emailRaw = String(savedProf.email || co.email || DEFAULT_COMPANY_PROFILE.email).trim();
  const bankRaw = String(savedProf.bank || co.bank || DEFAULT_COMPANY_PROFILE.bank).trim();

  return {
    ...DEFAULT_COMPANY_PROFILE,
    ...savedProf,
    nama: namaRaw || DEFAULT_COMPANY_PROFILE.nama,
    tagline: taglineRaw || DEFAULT_COMPANY_PROFILE.tagline,
    alamat: alamatRaw || DEFAULT_COMPANY_PROFILE.alamat,
    hp: hpRaw || DEFAULT_COMPANY_PROFILE.hp,
    wa: waRaw || DEFAULT_COMPANY_PROFILE.wa,
    email: emailRaw || DEFAULT_COMPANY_PROFILE.email,
    bank: bankRaw || DEFAULT_COMPANY_PROFILE.bank,
    misi:
      Array.isArray(savedProf.misi) && savedProf.misi.length > 0
        ? savedProf.misi.filter(Boolean)
        : DEFAULT_COMPANY_PROFILE.misi,
    keunggulan:
      Array.isArray(savedProf.keunggulan) && savedProf.keunggulan.length > 0
        ? savedProf.keunggulan.filter(Boolean)
        : DEFAULT_COMPANY_PROFILE.keunggulan,
    allowCustomerExport:
      typeof dbCompany?.allowCustomerExport === "boolean"
        ? dbCompany.allowCustomerExport
        : typeof savedProf.allowCustomerExport === "boolean"
          ? savedProf.allowCustomerExport
          : Boolean(co.allowCustomerExport),
  };
}

export function collectFleetRows(): ProfileFleetRow[] {
  const ftl = readLocalJson<{ fleets?: any[] } | null>("sap_ftl_config_v1", null);
  if (Array.isArray(ftl?.fleets) && ftl.fleets.length > 0) {
    return ftl.fleets
      .filter((f) => f && f.active !== false)
      .slice(0, 10)
      .map((f) => ({
        nama: String(f.nama || "Armada FTL"),
        dimensi: `${Number(f.panjangCm) || 0} × ${Number(f.lebarCm) || 0} × ${Number(f.tinggiCm) || 0} cm`,
        kapasitasM3: `${Number(f.kapasitasM3 || 0).toFixed(2)} m³`,
        kapasitasKg: `${(Number(f.kapasitasKg) || 0).toLocaleString("id-ID")} kg`,
        cakupan: String(f.estimasiRute || "Nasional"),
      }));
  }
  return DEFAULT_FLEET_ROWS;
}

const OFFICIAL_REGIONAL_COVERAGE: ProfileRateRow[] = [
  { asal: "Hub Tangerang Raya", tujuan: "Jakarta & Jabodetabek", moda: "DARAT", harga: "Sesuai Tarif Aktif", leadTime: "1 Hari Kerja" },
  { asal: "Hub Tangerang Raya", tujuan: "Jawa Barat, Tengah & Timur", moda: "DARAT", harga: "Sesuai Tarif Aktif", leadTime: "1–3 Hari Kerja" },
  { asal: "Hub Tangerang Raya", tujuan: "Bali & Nusa Tenggara", moda: "DARAT / LAUT", harga: "Sesuai Tarif Aktif", leadTime: "3–5 Hari Kerja" },
  { asal: "Hub Tangerang Raya", tujuan: "Sumatera (Seluruh Hub)", moda: "DARAT / FTL", harga: "Sesuai Tarif Aktif", leadTime: "3–6 Hari Kerja" },
  { asal: "Hub Tangerang Raya", tujuan: "Kalimantan, Sulawesi & Maluku", moda: "LAUT / UDARA", harga: "Sesuai Tarif Aktif", leadTime: "Antar Pulau" },
  { asal: "Hub Tangerang / CGK", tujuan: "Papua & Indonesia Timur", moda: "UDARA / LAUT", harga: "Sesuai Tarif Aktif", leadTime: "Prioritas & Laut" },
];

function mapShippingRatesToRows(rates: any[]): ProfileRateRow[] {
  return rates.slice(0, 8).map((r) => ({
    asal: String(r.asal || "Tangerang Raya"),
    tujuan: String(r.tujuan || "Indonesia"),
    moda: String(r.kategoriRute || r.moda || r.jalur || "darat").toUpperCase(),
    harga: Number(r.hargaPerKg) > 0
      ? `Rp ${Number(r.hargaPerKg).toLocaleString("id-ID")}/kg`
      : "Sesuai Tarif Aktif",
    leadTime: String(r.leadTime || "Reguler"),
  }));
}

export function collectRouteRateRows(): ProfileRateRow[] {
  const rates = readLocalJson<any[]>("sap_shipping_rates_v2", []);
  if (Array.isArray(rates) && rates.length > 0) {
    return mapShippingRatesToRows(rates);
  }
  return OFFICIAL_REGIONAL_COVERAGE;
}

async function fetchLiveRouteRateRows(): Promise<ProfileRateRow[]> {
  const localRates = readLocalJson<any[]>("sap_shipping_rates_v2", []);
  if (Array.isArray(localRates) && localRates.length > 0) {
    return mapShippingRatesToRows(localRates);
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch("/api/public/store", { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      const serverRates = json?.shippingRates || json?.data?.shippingRates;
      if (Array.isArray(serverRates) && serverRates.length > 0) {
        return mapShippingRatesToRows(serverRates);
      }
    }
  } catch {}
  return OFFICIAL_REGIONAL_COVERAGE;
}

export function collectShowcaseLists() {
  const sc = readLocalJson<{ partners?: any[]; clients?: any[] } | null>("sap_showcase_v1", null);
  const partners = Array.isArray(sc?.partners)
    ? sc.partners.map((p) => String(p?.nama || p?.name || "").trim()).filter(Boolean)
    : [];
  const clients = Array.isArray(sc?.clients)
    ? sc.clients.map((c) => String(c?.nama || c?.name || "").trim()).filter(Boolean)
    : [];
  return { partners, clients };
}

export async function saveCompanyProfileSynced(profile: CompanyProfileData): Promise<{ serverSynced: boolean; cloudSynced: boolean }> {
  try {
    localStorage.setItem("sap_company_profile_v1", JSON.stringify(profile));
  } catch {}

  const companySlice = {
    nama: profile.nama.slice(0, 150),
    slogan: profile.tagline.slice(0, 240),
    alamat: profile.alamat.slice(0, 300),
    hp: profile.hp.slice(0, 40),
    wa: profile.wa.slice(0, 40),
    email: profile.email.slice(0, 120),
    bank: profile.bank.slice(0, 200),
    allowCustomerExport: Boolean(profile.allowCustomerExport),
  };

  try {
    const prev = readLocalJson<Record<string, any>>("sap_company_v2", {});
    localStorage.setItem("sap_company_v2", JSON.stringify({ ...prev, ...companySlice }));
    window.dispatchEvent(new CustomEvent("solap-cloud-hydrated"));
    window.dispatchEvent(new CustomEvent("solap-compro-perm-changed"));
  } catch {}

  let serverSynced = false;
  let cloudSynced = false;
  const cl = (window as any).__SOLAP_CLOUD;
  try {
    const tok = await cl?.getIdToken?.().catch(() => "");
    if (tok) {
      const res = await fetch("/api/store-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tok}`,
        },
        body: JSON.stringify({ company: companySlice }),
      });
      serverSynced = res.ok;
    }
  } catch {}

  try {
    if (cl?.pushPatchToCloud) {
      await cl.pushPatchToCloud({ company: companySlice });
      cloudSynced = true;
    } else if (cl?.notifyStoreSaved) {
      cl.notifyStoreSaved({ company: companySlice });
      cloudSynced = true;
    }
  } catch {}

  return { serverSynced, cloudSynced };
}

async function loadLogoDataUrl(cropLikeWebsite = false): Promise<string | null> {
  const candidates = [
    "/assets/solap_emblem_1797612779851-DkB2JRb9.jpg",
    "/pwa-192x192.png",
  ];
  for (const src of candidates) {
    try {
      const dataUrl = await new Promise<string | null>((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          try {
            const canvas = document.createElement("canvas");
            const sz = 240;
            canvas.width = sz;
            canvas.height = sz;
            const ctx = canvas.getContext("2d");
            if (!ctx) return resolve(null);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, sz, sz);
            if (cropLikeWebsite && img.naturalWidth > 0 && img.naturalHeight > 0) {
              // Match CSS: object-fit: cover; object-position: 50% 28%; transform: scale(1.3)
              const baseScale = Math.max(sz / img.naturalWidth, sz / img.naturalHeight);
              const drawScale = baseScale * 1.3;
              const dw = img.naturalWidth * drawScale;
              const dh = img.naturalHeight * drawScale;
              const dx = (sz - dw) * 0.5;
              const dy = (sz - dh) * 0.28;
              ctx.drawImage(img, dx, dy, dw, dh);
            } else {
              ctx.drawImage(img, 0, 0, sz, sz);
            }
            resolve(canvas.toDataURL("image/jpeg", 0.94));
          } catch {
            resolve(null);
          }
        };
        img.onerror = () => resolve(null);
        img.src = src;
      });
      if (dataUrl) return dataUrl;
    } catch {}
  }
  return null;
}

async function loadSectionImageDataUrl(srcPath: string): Promise<string | null> {
  try {
    const dataUrl = await new Promise<string | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const w = 1280;
          const h = 720;
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(null);
          ctx.fillStyle = "#052e52";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", 0.9));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = srcPath;
    });
    if (dataUrl) return dataUrl;
  } catch {}
  return null;
}

function drawWebsiteCoverBackground(doc: jsPDF, pageW: number, pageH: number) {
  // Smooth multi-band ocean-blue gradient matching .solap-hero-ocean:
  // linear-gradient(155deg, #0d68a5 0%, #094a7a 52%, #052e52 100%)
  const bands = 60;
  const bandH = pageH / bands + 0.5;
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1);
    let r: number;
    let g: number;
    let b: number;
    if (t < 0.52) {
      const k = t / 0.52;
      r = Math.round(13 + (9 - 13) * k);
      g = Math.round(104 + (74 - 104) * k);
      b = Math.round(165 + (122 - 165) * k);
    } else {
      const k = (t - 0.52) / 0.48;
      r = Math.round(9 + (5 - 9) * k);
      g = Math.round(74 + (46 - 74) * k);
      b = Math.round(122 + (82 - 122) * k);
    }
    doc.setFillColor(r, g, b);
    doc.rect(0, i * (pageH / bands), pageW, bandH, "F");
  }

  // Subtle top-left radial sky highlight (#2a9cde glow)
  doc.setFillColor(24, 126, 190);
  doc.circle(26, 18, 52, "F");
  doc.setFillColor(34, 142, 206);
  doc.circle(22, 12, 30, "F");

  // Re-blend middle softly so glow feels natural
  doc.setFillColor(12, 98, 156);
  doc.circle(168, 30, 44, "F");

  // Curved dark-navy bottom ocean wave matching .solap-hero-ocean::after
  doc.setFillColor(4, 38, 69);
  doc.ellipse(pageW / 2, pageH + 18, pageW * 0.72, 82, "F");
  doc.setFillColor(3, 25, 48);
  doc.ellipse(pageW / 2, pageH + 26, pageW * 0.72, 74, "F");

  // Crisp subtle sky-ice inset frame like website hero card border
  doc.setDrawColor(120, 188, 232);
  doc.setLineWidth(0.4);
  doc.roundedRect(7, 7, pageW - 14, pageH - 14, 6, 6, "S");
}

export async function generateCompanyProfilePdf(profile: CompanyProfileData): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const [logoData, coverHeroData, aboutImgData, fleetImgData, routesImgData, thanksImgData, rateRows] = await Promise.all([
    loadLogoDataUrl(true),
    loadSectionImageDataUrl("/assets/solap_multimodal_cover_1798284131472.jpg"),
    loadSectionImageDataUrl("/assets/solap_section_about_1798285098827.jpg"),
    loadSectionImageDataUrl("/assets/solap_section_fleet_1798285098912.jpg"),
    loadSectionImageDataUrl("/assets/solap_section_routes_1798285100807.jpg"),
    loadSectionImageDataUrl("/assets/solap_page8_thanks_1798285320809.jpg"),
    fetchLiveRouteRateRows(),
  ]);
  const fleetRows = collectFleetRows();
  const showcase = collectShowcaseLists();

  const pageW = 210;
  const pageH = 297;
  const margin = 15;
  const contentW = pageW - margin * 2;
  const totalPages = 5;
  const todayStr = new Date().toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });

  const drawSectionBanner = (img: string | null, bxPos: number, byPos: number, bw: number, bh: number) => {
    doc.setFillColor(226, 236, 245);
    doc.roundedRect(bxPos, byPos, bw, bh, 3, 3, "F");
    if (img) {
      doc.addImage(img, "JPEG", bxPos, byPos, bw, bh);
    }
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(bxPos, byPos, bw, bh, 3, 3, "S");
  };

  const drawFooter = (pageNum: number) => {
    doc.setDrawColor(215, 228, 240);
    doc.setLineWidth(0.3);
    doc.line(margin, pageH - 13, pageW - margin, pageH - 13);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(82, 106, 130);
    doc.text(`${profile.nama} • ${profile.hp} • ${profile.email}`, margin, pageH - 8);
    doc.text(`Company Profile • Hal ${pageNum} / ${totalPages}`, pageW - margin, pageH - 8, { align: "right" });
  };

  const drawSubHeader = (eyebrow: string, title: string) => {
    doc.setFillColor(9, 74, 122);
    doc.rect(0, 0, pageW, 24, "F");
    doc.setFillColor(7, 41, 71);
    doc.rect(0, 0, pageW, 13, "F");
    doc.setFillColor(245, 158, 11);
    doc.rect(0, 24, pageW, 1.5, "F");

    if (logoData) {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(margin, 4.5, 15, 15, 2.5, 2.5, "F");
      doc.addImage(logoData, "JPEG", margin + 0.8, 5.3, 13.4, 13.4);
    }

    const tx = logoData ? margin + 19 : margin;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(253, 230, 138);
    doc.text(eyebrow.toUpperCase(), tx, 10);
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text(title, tx, 17);
  };

  /* ================= HALAMAN 1: SAMPUL WEBSITE RESMI SOLAP ================= */
  drawWebsiteCoverBackground(doc, pageW, pageH);

  // Top-right glossy 3D white logo pedestal card (.solap-hero-logo-tile)
  const tileBoxW = 48;
  const tileBoxH = 61;
  const tileBoxX = pageW - margin - tileBoxW;
  const tileBoxY = 15;

  // Deep shadow + 3D bottom lip (#8cb2cf)
  doc.setFillColor(4, 30, 56);
  doc.roundedRect(tileBoxX + 1.5, tileBoxY + 4.2, tileBoxW, tileBoxH, 6.5, 6.5, "F");
  doc.setFillColor(140, 178, 207);
  doc.roundedRect(tileBoxX, tileBoxY + 2.2, tileBoxW, tileBoxH, 6.5, 6.5, "F");
  // Glossy white card body
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 240, 252);
  doc.setLineWidth(0.5);
  doc.roundedRect(tileBoxX, tileBoxY, tileBoxW, tileBoxH, 6.5, 6.5, "FD");
  doc.setFillColor(232, 242, 250);
  doc.roundedRect(tileBoxX + 0.5, tileBoxY + tileBoxH - 7.5, tileBoxW - 1, 7, 4.5, 4.5, "F");

  if (logoData) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(tileBoxX + 7.5, tileBoxY + 4, 33, 33, 4, 4, "F");
    doc.addImage(logoData, "JPEG", tileBoxX + 8, tileBoxY + 4.5, 32, 32);
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15.5);
  doc.setTextColor(7, 30, 54);
  doc.text("solap", tileBoxX + tileBoxW / 2, tileBoxY + 46, { align: "center" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.6);
  doc.setTextColor(11, 93, 148);
  doc.text("SOLUTION ALL PEOPLE", tileBoxX + tileBoxW / 2, tileBoxY + 51.8, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.1);
  doc.setTextColor(82, 106, 130);
  doc.text(`Est. ${profile.tahunBerdiri}`, tileBoxX + tileBoxW / 2, tileBoxY + 56.8, { align: "center" });

  // Top-left Hero Copy (matching website .solap-hero-ocean)
  const heroLeftW = tileBoxX - margin - 8;
  doc.setFillColor(13, 94, 79);
  doc.setDrawColor(52, 211, 153);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, 15, 72, 6.8, 3.4, 3.4, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.setTextColor(110, 231, 183);
  doc.text("COMPANY PROFILE RESMI • 2026", margin + 36, 19.6, { align: "center" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(22.5);
  doc.setTextColor(255, 255, 255);
  const heroTitleLines = doc.splitTextToSize("One Solution, For Everyone", heroLeftW);
  doc.text(heroTitleLines, margin, 32);

  let cy = 32 + heroTitleLines.length * 8.2 + 1;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(253, 230, 138);
  const compNameLines = doc.splitTextToSize(profile.nama.toUpperCase(), heroLeftW);
  doc.text(compNameLines, margin, cy);
  cy += compNameLines.length * 4.8 + 1.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.8);
  doc.setTextColor(226, 242, 255);
  const heroSubLines = doc.splitTextToSize(
    `Ekspedisi Cargo Darat, Kapal Laut, Pesawat Udara & Charter Armada FTL`,
    heroLeftW
  );
  doc.text(heroSubLines, margin, cy);
  cy += heroSubLines.length * 4.1 + 4;

  // Website Hero Quick Badges
  const heroBadges = [
    { label: "Armada Darat, Laut & Udara", fill: [18, 86, 138] as const, text: [226, 242, 255] as const, dot: [52, 211, 153] as const },
    { label: "LTL & FTL Nasional", fill: [251, 191, 36] as const, text: [7, 30, 54] as const, dot: [7, 30, 54] as const },
  ];
  let bx = margin;
  heroBadges.forEach((b) => {
    const bw = doc.getTextWidth(b.label) + 12;
    if (bx + bw > tileBoxX - 4) return;
    doc.setFillColor(b.fill[0], b.fill[1], b.fill[2]);
    doc.roundedRect(bx, cy, bw, 7, 2.3, 2.3, "F");
    doc.setFillColor(b.dot[0], b.dot[1], b.dot[2]);
    doc.circle(bx + 4, cy + 3.5, 1.0, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.4);
    doc.setTextColor(b.text[0], b.text[1], b.text[2]);
    doc.text(b.label, bx + 7, cy + 4.7);
    bx += bw + 3;
  });

  // Centerpiece Full-Width Multimodal Visual Showcase (Armada Truk, Kapal Kargo, Pesawat Kargo)
  const showcaseY = 82;
  const showcaseH = 101;
  // 3D drop lip
  doc.setFillColor(4, 30, 56);
  doc.roundedRect(margin + 1, showcaseY + 4, contentW, showcaseH, 5, 5, "F");
  doc.setFillColor(140, 178, 207);
  doc.roundedRect(margin, showcaseY + 2, contentW, showcaseH, 5, 5, "F");
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, showcaseY, contentW, showcaseH, 5, 5, "F");

  if (coverHeroData) {
    doc.addImage(coverHeroData, "JPEG", margin + 1.4, showcaseY + 1.4, contentW - 2.8, showcaseH - 2.8);
  } else {
    doc.setFillColor(9, 74, 122);
    doc.roundedRect(margin + 1.4, showcaseY + 1.4, contentW - 2.8, showcaseH - 2.8, 4, 4, "F");
  }

  // Sleek translucent bottom moda caption strip inside the visual frame
  const stripY = showcaseY + showcaseH - 12.2;
  doc.setFillColor(4, 24, 46);
  doc.roundedRect(margin + 1.4, stripY, contentW - 2.8, 10.8, 2, 2, "F");
  const modaLabels = [
    { badge: "ARMADA DARAT", text: "Blind Van s/d Wingbox 54 m³", dot: [52, 211, 153] as const },
    { badge: "KAPAL KARGO LAUT", text: "Kontainer & LCL Antar Pulau", dot: [56, 189, 248] as const },
    { badge: "PESAWAT UDARA", text: "Express Air Cargo Nasional", dot: [251, 191, 36] as const },
  ];
  const mColW = (contentW - 8) / 3;
  modaLabels.forEach((m, i) => {
    const mx = margin + 4 + i * mColW;
    doc.setFillColor(m.dot[0], m.dot[1], m.dot[2]);
    doc.circle(mx + 2, stripY + 5.4, 1.3, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.1);
    doc.setTextColor(255, 255, 255);
    doc.text(m.badge, mx + 5, stripY + 4.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(186, 230, 253);
    doc.text(m.text, mx + 5, stripY + 8.3);
  });

  // 4 Glossy White 3D Surface Cards (.solap-surface-3d)
  const cardsY = 188.5;
  const coverCards = [
    {
      badge: "MODA DARAT",
      badgeFill: [16, 185, 129] as const,
      title: "Armada LTL & FTL",
      desc: "Blind Van, CDE, CDD, Fuso, Tronton hingga Wingbox 54 m³.",
    },
    {
      badge: "KAPAL LAUT",
      badgeFill: [11, 93, 148] as const,
      title: "Cargo Antar Pulau",
      desc: "Pengiriman LCL & kontainer terjadwal Sumatera–Papua.",
    },
    {
      badge: "PESAWAT UDARA",
      badgeFill: [245, 158, 11] as const,
      title: "Express Air Cargo",
      desc: "Layanan prioritas cepat lintas bandara via hub CGK.",
    },
    {
      badge: "STANDAR PRO",
      badgeFill: [234, 88, 12] as const,
      title: "Packing & POD",
      desc: "5 standar packing industri & tracking 8-tahap real-time.",
    },
  ];

  const cardW = (contentW - 9) / 4;
  const cardH = 36;
  coverCards.forEach((c, idx) => {
    const x = margin + idx * (cardW + 3);

    // 3D bottom lip (#8cb2cf)
    doc.setFillColor(140, 178, 207);
    doc.roundedRect(x, cardsY + 2, cardW, cardH, 4.5, 4.5, "F");
    // Glossy white card body
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(230, 240, 250);
    doc.setLineWidth(0.35);
    doc.roundedRect(x, cardsY, cardW, cardH, 4.5, 4.5, "FD");
    // Lower subtle tint
    doc.setFillColor(240, 247, 253);
    doc.roundedRect(x + 0.5, cardsY + cardH - 5.5, cardW - 1, 5, 3.5, 3.5, "F");

    // Colored pill badge
    doc.setFillColor(c.badgeFill[0], c.badgeFill[1], c.badgeFill[2]);
    doc.roundedRect(x + 3.5, cardsY + 4, cardW - 7, 5.2, 2.6, 2.6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.4);
    doc.setTextColor(255, 255, 255);
    doc.text(c.badge, x + cardW / 2, cardsY + 7.6, { align: "center" });

    // Card heading
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(7, 41, 71);
    doc.text(c.title, x + 3.5, cardsY + 15);

    // Card body
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.4);
    doc.setTextColor(51, 65, 85);
    const lines = doc.splitTextToSize(c.desc, cardW - 7);
    doc.text(lines, x + 3.5, cardsY + 20.5);
  });

  // Bottom Ocean Wave Footer Card on Cover
  const covFootY = 230.5;
  doc.setFillColor(6, 38, 68);
  doc.setDrawColor(56, 148, 208);
  doc.setLineWidth(0.45);
  doc.roundedRect(margin, covFootY, contentW, 47, 4.5, 4.5, "FD");

  // Orange 3D CTA pill inside cover footer
  doc.setFillColor(194, 65, 12);
  doc.roundedRect(margin + 6, covFootY + 6.7, 72, 6.8, 3.4, 3.4, "F");
  doc.setFillColor(249, 115, 22);
  doc.roundedRect(margin + 6, covFootY + 5.5, 72, 6.8, 3.4, 3.4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(255, 255, 255);
  doc.text("PROFIL PERUSAHAAN & KERJA SAMA", margin + 42, covFootY + 10, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.1);
  doc.setTextColor(224, 242, 254);
  doc.text(`Hub Ops: ${profile.hubOperasional}`, margin + 6, covFootY + 19.5);
  doc.text(`Alamat : ${profile.alamat}`, margin + 6, covFootY + 24.8);
  doc.text(`Website: ${profile.website}`, margin + 6, covFootY + 30.1);
  doc.text(`Email  : ${profile.email}  •  WhatsApp: ${profile.hp}`, margin + 6, covFootY + 35.4);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(253, 230, 138);
  doc.text(
    `${profile.legalitas}  •  ${profile.pimpinan}  •  Diterbitkan ${todayStr}`,
    margin + 6,
    covFootY + 42.2
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(148, 194, 228);
  doc.text(`${profile.nama} • Company Profile Resmi • Hal 1 / ${totalPages}`, pageW / 2, pageH - 9, { align: "center" });

  /* ================= HALAMAN 2: TENTANG, VISI & MISI, IDENTITAS ================= */
  doc.addPage();
  drawSubHeader(profile.nama, "Tentang Perusahaan, Visi Misi & Identitas Resmi");
  let y = 30;
  drawSectionBanner(aboutImgData, margin, y, contentW, 44);
  y += 50;

  // Section 1: Ringkasan Eksekutif / Tentang Kami
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(7, 41, 71);
  doc.text("1. TENTANG PERUSAHAAN", margin, y);
  y += 3;
  doc.setDrawColor(11, 93, 148);
  doc.setLineWidth(0.7);
  doc.line(margin, y, margin + 45, y);
  y += 5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const aboutLines = doc.splitTextToSize(profile.tentangKami, contentW);
  doc.text(aboutLines, margin, y);
  y += aboutLines.length * 4.7 + 6;

  // 4 Quick KPI / Fact Tiles
  const tileW = (contentW - 9) / 4;
  const facts = [
    { lbl: "MODA PENGIRIMAN", val: "Darat • Laut • Udara" },
    { lbl: "SKALA MUATAN", val: "LTL Eceran & FTL" },
    { lbl: "STANDAR PACKING", val: "5 Jenis + Kayu" },
    { lbl: "TRACKING DIGITAL", val: "8-Tahap & Foto POD" },
  ];
  facts.forEach((f, i) => {
    const x = margin + i * (tileW + 3);
    doc.setFillColor(244, 248, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, tileW, 17, 2.5, 2.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(11, 93, 148);
    doc.text(f.lbl, x + 3, y + 6);
    doc.setFontSize(8.8);
    doc.setTextColor(7, 41, 71);
    doc.text(f.val, x + 3, y + 12.5);
  });
  y += 25;

  // Section 2: Visi & Misi
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(7, 41, 71);
  doc.text("2. VISI & MISI PERUSAHAAN", margin, y);
  y += 3;
  doc.line(margin, y, margin + 45, y);
  y += 5;

  // Visi Box
  const visiLines = doc.splitTextToSize(profile.visi, contentW - 8);
  const visiH = Math.max(19, visiLines.length * 4.6 + 10);
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(147, 197, 253);
  doc.roundedRect(margin, y, contentW, visiH, 2.5, 2.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(11, 93, 148);
  doc.text("VISI", margin + 4, y + 5.8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.3);
  doc.setTextColor(15, 23, 42);
  doc.text(visiLines, margin + 4, y + 11.5);
  y += visiH + 5;

  // Misi List
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(215, 228, 240);
  let misiTextH = 11;
  const wrappedMisi = profile.misi.map((m) => doc.splitTextToSize(m, contentW - 16));
  wrappedMisi.forEach((lines) => {
    misiTextH += lines.length * 4.5 + 2.6;
  });
  doc.roundedRect(margin, y, contentW, misiTextH, 2.5, 2.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(11, 93, 148);
  doc.text("MISI PERUSAHAAN", margin + 4, y + 5.8);
  let my = y + 11.5;
  wrappedMisi.forEach((lines, idx) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.6);
    doc.setTextColor(180, 83, 9);
    doc.text(`0${idx + 1}.`, margin + 4, my);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.9);
    doc.setTextColor(30, 41, 59);
    doc.text(lines, margin + 12, my);
    my += lines.length * 4.5 + 2.6;
  });
  y += misiTextH + 7;

  // Section 3: Identitas & Kontak Resmi Ringkas
  const infoBoxH = Math.min(54, pageH - y - 18);
  if (infoBoxH >= 32) {
    doc.setFillColor(7, 41, 71);
    doc.roundedRect(margin, y, contentW, infoBoxH, 3, 3, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(253, 230, 138);
    doc.text("IDENTITAS, KANTOR & HUB OPERASIONAL", margin + 5, y + 7.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.6);
    doc.setTextColor(255, 255, 255);
    const colMid = margin + contentW / 2 + 2;
    const leftBlock = doc.splitTextToSize(
      `Perusahaan: ${profile.nama}\nKantor: ${profile.alamat}\nHub Ops: ${profile.hubOperasional}\nBidang: ${profile.bidangUsaha}`,
      contentW / 2 - 6
    );
    const rightBlock = doc.splitTextToSize(
      `Telp / WA: ${profile.hp} (${profile.wa})\nEmail: ${profile.email}\nWebsite: ${profile.website}\nRekening: ${profile.bank}`,
      contentW / 2 - 6
    );
    doc.text(leftBlock.slice(0, 8), margin + 5, y + 14);
    doc.text(rightBlock.slice(0, 8), colMid, y + 14);
  }
  drawFooter(2);

  /* ================= HALAMAN 3: LAYANAN, ARMADA FTL & PACKING ================= */
  doc.addPage();
  drawSubHeader(profile.nama, "Layanan Bisnis, Spesifikasi Armada FTL & Standar Packing");
  y = 30;
  drawSectionBanner(fleetImgData, margin, y, contentW, 40);
  y += 46;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(7, 41, 71);
  doc.text("3. LIMA PILAR LAYANAN SOLAP", margin, y);
  y += 3;
  doc.line(margin, y, margin + 45, y);
  y += 4;

  const pillars = [
    {
      title: "Cargo Reguler LTL (Less Than Truckload)",
      desc: "Pengiriman barang eceran per kg/koli melalui Darat, Kapal Laut & Udara dengan perhitungan berat aktual vs volumetrik (÷4000 / ÷5000 / ÷6000) yang transparan.",
    },
    {
      title: "Charter Armada Penuh FTL (Full Truck Load)",
      desc: "Sewa 1 unit truk eksklusif dari Blind Van hingga Wingbox 54 m³ dengan kalkulator kubikasi m³ otomatis, dukungan multi-drop, dan jadwal pickup fleksibel.",
    },
    {
      title: "Jasa Pindahan Rumah, Kos & Kantor",
      desc: "Survei daftar barang otomatis menghitung m³ & armada, opsi tenaga angkat/helper, akses lantai/lift, dan paket pindahan aman.",
    },
    {
      title: "Layanan 5 Jenis Packing Standar Industri",
      desc: "Deteksi otomatis barang wajib packing (elektronik, kaca, mesin, cairan) dengan opsi Kardus, Bubble Wrap, Packing Kayu rumus (P+L+T)÷3, Stretch Film & Pallet.",
    },
    {
      title: "Pengadaan Barang & Perlengkapan Safety (K3)",
      desc: "Suplai APAR CO2/Powder, Helm Safety K3, Sepatu Safety, Fire Hose, Palet Plastik HDPE & kebutuhan pengadaan perusahaan/proyek.",
    },
  ];

  pillars.forEach((p, idx) => {
    const descLines = doc.splitTextToSize(p.desc, contentW - 14);
    const boxH = 8.5 + descLines.length * 4;
    doc.setFillColor(idx % 2 === 0 ? 248 : 255, 250, 252);
    doc.setDrawColor(215, 228, 240);
    doc.roundedRect(margin, y, contentW, boxH, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.2);
    doc.setTextColor(11, 93, 148);
    doc.text(`${idx + 1}. ${p.title}`, margin + 4, y + 5.2);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.4);
    doc.setTextColor(51, 65, 85);
    doc.text(descLines, margin + 4, y + 10);
    y += boxH + 2.5;
  });

  y += 3;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(7, 41, 71);
  doc.text("4. SPESIFIKASI ARMADA CHARTER FTL", margin, y);
  y += 3;
  doc.line(margin, y, margin + 45, y);
  y += 4;

  // Table header
  const fCols = [44, 42, 24, 24, 46];
  doc.setFillColor(7, 41, 71);
  doc.rect(margin, y, contentW, 7.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  let cx = margin + 2;
  ["Armada FTL", "Dimensi Bak", "Volume", "Maks Berat", "Cakupan Rute"].forEach((h, i) => {
    doc.text(h, cx, y + 5);
    cx += fCols[i];
  });
  y += 7.5;

  fleetRows.slice(0, 8).forEach((fr, idx) => {
    doc.setFillColor(idx % 2 === 0 ? 248 : 255, 251, 254);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentW, 7, "FD");
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    let rx = margin + 2;
    [fr.nama, fr.dimensi, fr.kapasitasM3, fr.kapasitasKg, fr.cakupan].forEach((val, i) => {
      doc.setFont("helvetica", i === 0 ? "bold" : "normal");
      doc.text(String(val).slice(0, 28), rx, y + 4.8);
      rx += fCols[i];
    });
    y += 7;
  });

  y += 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(7, 41, 71);
  doc.text("5. KETENTUAN PACKING & RUMUS PACKING KAYU", margin, y);
  y += 4;
  doc.setFillColor(255, 251, 235);
  doc.setDrawColor(252, 211, 77);
  doc.roundedRect(margin, y, contentW, 25, 2.5, 2.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(146, 64, 14);
  doc.text("Standar Keamanan Barang (Biaya Packing Terpisah dari Ongkir)", margin + 4, y + 5.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(51, 65, 85);
  const packRulesTxt = doc.splitTextToSize(
    "• Wajib Packing: Elektronik/Layar (TV, Monitor, PC), Barang Pecah Belah/Kaca, Mesin/Sparepart & Muatan >=100 kg, serta Cairan/Kimia.\n" +
      "• Pilihan Packing: Kardus, Bubble Wrap, Packing Kayu, Stretch Film, dan Pallet.\n" +
      "• Rumus Biaya Packing Kayu: (Panjang + Lebar + Tinggi) ÷ 3 × Tarif Kayu (Rp3.000–4.500/cm untuk umum, Rp8.000–12.000/cm untuk barang berat).",
    contentW - 8
  );
  doc.text(packRulesTxt, margin + 4, y + 10.5);
  drawFooter(3);

  /* ================= HALAMAN 4: ALUR TRACKING, RUTE & KONTAK RESMI ================= */
  doc.addPage();
  drawSubHeader(profile.nama, "Sistem Tracking 8-Tahap, Jangkauan Rute & Keunggulan");
  y = 30;
  drawSectionBanner(routesImgData, margin, y, contentW, 42);
  y += 48;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(7, 41, 71);
  doc.text("6. ALUR PENGIRIMAN 8-TAHAP & BUKTI DIGITAL (POD)", margin, y);
  y += 3;
  doc.line(margin, y, margin + 45, y);
  y += 4;

  const stages8 = [
    "01. Pickup (Foto/Video)",
    "02. Verifikasi Barang",
    "03. Di Terima (Cek Koli/Kg)",
    "04. Gudang & Cek Selisih",
    "05. Perjalanan Antar Hub",
    "06. Gudang Cabang Tujuan",
    "07. Pengantaran Akhir",
    "08. POD & Audit Terkunci",
  ];
  const stW = (contentW - 6) / 2;
  stages8.forEach((st, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const sx = margin + col * (stW + 6);
    const sy = y + row * 8.5;
    doc.setFillColor(244, 248, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(sx, sy, stW, 7, 1.8, 1.8, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(7, 41, 71);
    doc.text(st, sx + 3.5, sy + 4.8);
  });
  y += 4 * 8.5 + 5;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(7, 41, 71);
  doc.text("7. JARINGAN RUTE & TARIF LAYANAN CARGO", margin, y);
  y += 3;
  doc.line(margin, y, margin + 45, y);
  y += 4;

  const rCols = [42, 52, 22, 38, 26];
  doc.setFillColor(11, 93, 148);
  doc.rect(margin, y, contentW, 7.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  cx = margin + 2;
  ["Asal / Hub", "Wilayah / Kota Tujuan", "Moda", "Tarif Layanan", "Lead Time"].forEach((h, i) => {
    doc.text(h, cx, y + 5);
    cx += rCols[i];
  });
  y += 7.5;

  rateRows.slice(0, 8).forEach((rr, idx) => {
    doc.setFillColor(idx % 2 === 0 ? 248 : 255, 251, 254);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentW, 6.8, "FD");
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    let rx = margin + 2;
    [rr.asal, rr.tujuan, rr.moda, rr.harga, rr.leadTime].forEach((val, i) => {
      doc.setFont("helvetica", i === 1 || i === 3 ? "bold" : "normal");
      doc.text(String(val).slice(0, 28), rx, y + 4.7);
      rx += rCols[i];
    });
    y += 6.8;
  });
  y += 6;

  // Keunggulan + Mitra/Klien
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(7, 41, 71);
  doc.text("8. KEUNGGULAN UTAMA & KEMITRAAN", margin, y);
  y += 3;
  doc.line(margin, y, margin + 45, y);
  y += 5;

  profile.keunggulan.slice(0, 6).forEach((k) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(13, 138, 69);
    doc.text("✓", margin + 1, y);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(30, 41, 59);
    doc.text(k, margin + 6, y);
    y += 5.2;
  });

  if (showcase.partners.length > 0 || showcase.clients.length > 0) {
    y += 2;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(11, 93, 148);
    if (showcase.partners.length > 0) {
      const pTxt = doc.splitTextToSize(`Mitra Pengiriman: ${showcase.partners.join(", ")}`, contentW);
      doc.text(pTxt, margin, y);
      y += pTxt.length * 4.2 + 2;
    }
    if (showcase.clients.length > 0) {
      const cTxt = doc.splitTextToSize(`Klien & Rekanan: ${showcase.clients.join(", ")}`, contentW);
      doc.text(cTxt, margin, y);
      y += cTxt.length * 4.2 + 2;
    }
  }

  drawFooter(4);

  /* ================= HALAMAN 5: KEMITRAAN, APRESIASI & PENUTUP ================= */
  doc.addPage();
  drawSubHeader(profile.nama, "Kemitraan, Apresiasi & Kontak Resmi");
  y = 31;
  drawSectionBanner(thanksImgData, margin, y, contentW, 92);
  y += 100;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(7, 41, 71);
  doc.text("Terima Kasih Atas Kepercayaan Anda", pageW / 2, y, { align: "center" });
  y += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.8);
  doc.setTextColor(51, 65, 85);
  const thanksText = doc.splitTextToSize(
    `Kami berkomitmen menjadi mitra pengiriman logistik cargo darat, kapal laut, udara, charter truk FTL, pindahan, packing standar industri, dan pengadaan perlengkapan K3 terbaik bagi bisnis, UMKM, korporasi, serta perorangan di seluruh Indonesia.`,
    contentW - 14
  );
  doc.text(thanksText, pageW / 2, y, { align: "center" });
  y += thanksText.length * 5 + 8;

  // Contact & Signature Card
  const p5SigY = Math.max(y, 170);
  doc.setFillColor(7, 41, 71);
  doc.roundedRect(margin, p5SigY, contentW, 74, 4, 4, "F");
  doc.setFillColor(245, 158, 11);
  doc.rect(margin, p5SigY, contentW, 2, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(253, 230, 138);
  doc.text("HUBUNGI KAMI UNTUK PENAWARAN & KERJA SAMA", margin + 6, p5SigY + 11);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.8);
  doc.setTextColor(241, 245, 249);
  const p5Contact = doc.splitTextToSize(
    `Perusahaan : ${profile.nama}\n` +
      `Alamat     : ${profile.alamat}\n` +
      `Hub Ops    : ${profile.hubOperasional}\n` +
      `WhatsApp   : ${profile.hp}\n` +
      `Email      : ${profile.email}\n` +
      `Website    : ${profile.website}\n` +
      `Rekening   : ${profile.bank}`,
    112
  );
  doc.text(p5Contact, margin + 6, p5SigY + 20);

  const p5SigX = margin + 122;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
  doc.text(`Diterbitkan: ${todayStr}`, p5SigX, p5SigY + 20);
  doc.setDrawColor(148, 163, 184);
  doc.line(p5SigX, p5SigY + 48, margin + contentW - 6, p5SigY + 48);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(253, 230, 138);
  doc.text(profile.pimpinan || "CEO Solution All People", p5SigX, p5SigY + 54);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  doc.setTextColor(226, 232, 240);
  doc.text(profile.nama, p5SigX, p5SigY + 59);

  drawFooter(5);
  return doc;
}

export async function downloadCompanyProfilePdf(profile: CompanyProfileData): Promise<string> {
  const doc = await generateCompanyProfilePdf(profile);
  const slug = profile.nama
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30) || "solap";
  const fileName = `Company-Profile-${slug}-${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(fileName);
  return fileName;
}

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildCompanyProfileHtml(
  profile: CompanyProfileData,
  options?: { viewOnly?: boolean }
): string {
  const viewOnly = Boolean(options?.viewOnly);
  const fleets = collectFleetRows();
  const rates = collectRouteRateRows();
  const showcase = collectShowcaseLists();
  const todayStr = new Date().toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });

  const viewOnlyCss = viewOnly
    ? `
  body { user-select: none; -webkit-user-select: none; -moz-user-select: none; }
  img { pointer-events: none; -webkit-user-drag: none; }
  .solap-viewonly-wm {
    position: fixed;
    inset: 0;
    z-index: 9999;
    pointer-events: none;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .solap-viewonly-wm span {
    transform: rotate(-28deg);
    font-size: 28px;
    font-weight: 900;
    letter-spacing: .12em;
    color: rgba(7, 41, 71, 0.06);
    text-align: center;
    white-space: nowrap;
  }
  @media print {
    body > * { display: none !important; }
    body::before {
      content: "Akses cetak Company Profile hanya untuk Admin / CEO atau dengan izin resmi Admin.";
      display: block !important;
      font-family: "Segoe UI", Arial, sans-serif;
      font-size: 16px;
      font-weight: 800;
      color: #072947;
      text-align: center;
      padding: 80px 24px;
    }
  }`
    : "";

  const viewOnlyScript = viewOnly
    ? `<script>
  document.addEventListener('contextmenu', function(e){ e.preventDefault(); });
  document.addEventListener('copy', function(e){ e.preventDefault(); });
  document.addEventListener('cut', function(e){ e.preventDefault(); });
  document.addEventListener('dragstart', function(e){ e.preventDefault(); });
  document.addEventListener('keydown', function(e){
    var k = (e.key || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (k === 'p' || k === 's' || k === 'c' || k === 'u')) {
      e.preventDefault();
    }
  });
</script>`
    : "";

  return `<!doctype html><html lang="id"><head><meta charset="utf-8">
<title>Company Profile - ${esc(profile.nama)}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  body {
    font-family: "Segoe UI", Arial, sans-serif;
    color: #0f172a;
    background: #fff;
    margin: 0;
    font-size: 11.5px;
    line-height: 1.5;
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }
  ${viewOnlyCss}
  .cover-page {
    position: relative;
    overflow: hidden;
    border-radius: 26px;
    padding: 26px 26px 24px;
    margin-bottom: 18px;
    color: #ffffff;
    background:
      radial-gradient(460px 320px at 8% 0%, rgba(42, 156, 222, 0.72), transparent 68%),
      radial-gradient(400px 260px at 96% 8%, rgba(4, 62, 108, 0.56), transparent 68%),
      linear-gradient(155deg, #0d68a5 0%, #094a7a 52%, #052e52 100%);
    border: 1px solid rgba(186, 224, 248, 0.4);
    box-shadow: 0 22px 46px -18px rgba(2, 24, 46, 0.65);
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }
  .solap-cover-wave {
    position: absolute;
    left: -8%;
    right: -8%;
    bottom: -46px;
    height: 128px;
    border-radius: 50% 50% 0 0 / 100% 100% 0 0;
    background: linear-gradient(180deg, rgba(4, 38, 69, 0.72) 0%, rgba(3, 25, 48, 0.94) 100%);
    pointer-events: none;
  }
  .cover-hero {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
  }
  .cover-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: rgba(16, 185, 129, 0.22);
    color: #6ee7b7;
    border: 1px solid rgba(52, 211, 153, 0.4);
    font-weight: 900;
    font-size: 9.5px;
    padding: 4px 12px;
    border-radius: 99px;
    letter-spacing: .07em;
    text-transform: uppercase;
    margin-bottom: 10px;
  }
  .cover-title {
    margin: 0;
    font-size: 28px;
    font-weight: 900;
    line-height: 1.08;
    letter-spacing: -0.02em;
    text-shadow: 0 2px 10px rgba(2, 24, 48, 0.35);
  }
  .cover-company {
    margin-top: 6px;
    font-size: 13.5px;
    font-weight: 900;
    color: #fde68a;
    letter-spacing: 0.03em;
  }
  .cover-sub {
    margin: 4px 0 12px;
    font-size: 11.5px;
    color: rgba(226, 242, 255, 0.94);
  }
  .cover-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .cbadge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 11px;
    border-radius: 10px;
    font-size: 10px;
    font-weight: 800;
    background: rgba(255, 255, 255, 0.13);
    color: #ffffff;
  }
  .cbadge-gold {
    background: #fbbf24;
    color: #071e36;
  }
  .solap-hero-logo-tile {
    position: relative;
    z-index: 1;
    flex-shrink: 0;
    width: 158px;
    padding: 13px 14px 12px;
    border-radius: 26px;
    background: linear-gradient(180deg, #ffffff 0%, #f1f6fb 80%, #e1edf7 100%);
    border: 1px solid rgba(255, 255, 255, 0.96);
    box-shadow: 0 7px 0 #8cb2cf, 0 18px 34px -10px rgba(2, 22, 44, 0.58);
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 5px;
  }
  .solap-hero-logo-imgbox {
    width: 98px;
    height: 98px;
    border-radius: 18px;
    overflow: hidden;
    background: #ffffff;
  }
  .solap-hero-logo-imgbox img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 50% 28%;
    transform: scale(1.3);
    display: block;
  }
  .solap-hero-logo-name {
    font-size: 17px;
    font-weight: 900;
    letter-spacing: 0.04em;
    color: #071e36;
    line-height: 1.05;
    text-transform: lowercase;
  }
  .solap-hero-logo-sub {
    font-size: 8.5px;
    font-weight: 800;
    letter-spacing: 0.09em;
    color: #0b5d94;
    line-height: 1.2;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .cover-cards {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
    margin-top: 14px;
  }
  .cover-visual-frame {
    position: relative;
    z-index: 1;
    margin-top: 16px;
    border-radius: 18px;
    overflow: hidden;
    background: #ffffff;
    padding: 4px;
    box-shadow: 0 7px 0 #8cb2cf, 0 18px 34px -10px rgba(2, 22, 44, 0.6);
  }
  .cover-visual-inner {
    position: relative;
    border-radius: 14px;
    overflow: hidden;
    background: #052e52;
  }
  .cover-visual-inner img {
    width: 100%;
    aspect-ratio: 16 / 9;
    object-fit: cover;
    display: block;
  }
  .cover-visual-bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 8px 14px;
    background: linear-gradient(180deg, rgba(4, 24, 46, 0.72) 0%, rgba(3, 19, 38, 0.94) 100%);
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
    color: #ffffff;
  }
  .moda-tag-title {
    font-size: 9.5px;
    font-weight: 900;
    letter-spacing: .04em;
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .moda-tag-sub {
    font-size: 8.5px;
    color: #bae6fd;
    margin-left: 12px;
  }
  .surface-3d {
    background: linear-gradient(180deg, #ffffff 0%, #f3f8fc 82%, #e6f0f8 100%);
    border: 1px solid rgba(255, 255, 255, 0.96);
    color: #0b2d4d;
    border-radius: 16px;
    padding: 10px 11px;
    box-shadow: 0 5px 0 #8cb2cf, 0 12px 24px -10px rgba(2, 22, 44, 0.48);
  }
  .s3d-pill {
    display: inline-block;
    color: #ffffff;
    font-weight: 900;
    font-size: 8px;
    letter-spacing: .06em;
    padding: 2px 8px;
    border-radius: 99px;
    margin-bottom: 5px;
  }
  .cover-foot {
    position: relative;
    z-index: 1;
    margin-top: 16px;
    padding: 12px 14px;
    border-radius: 14px;
    background: rgba(3, 25, 48, 0.85);
    border: 1px solid rgba(120, 188, 232, 0.35);
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    font-size: 10px;
    color: #e0f2fe;
  }
  .cta-orange-3d {
    display: inline-block;
    background: linear-gradient(180deg, #fb923c 0%, #ea580c 100%);
    color: #ffffff;
    font-weight: 900;
    font-size: 9px;
    padding: 4px 12px;
    border-radius: 99px;
    box-shadow: 0 3px 0 #9a3412;
    letter-spacing: .05em;
  }
  .a4-page {
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 14px;
    padding: 16px;
    margin-bottom: 16px;
    box-shadow: 0 6px 18px rgba(7, 41, 71, 0.06);
  }
  @media print {
    .cover-page, .a4-page { page-break-after: always; border: 0; box-shadow: none; padding: 0; margin-bottom: 0; }
    .a4-page:last-child { page-break-after: auto; }
  }
  .sec-title { font-size: 13px; font-weight: 900; color: #072947; border-bottom: 2px solid #0b5d94; padding-bottom: 3px; margin: 16px 0 8px; text-transform: uppercase; }
  .grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 10px 0 14px; }
  .tile { background: #f4f8fc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 8px 10px; }
  .tile .lbl { font-size: 9px; font-weight: 800; color: #0b5d94; }
  .tile .val { font-size: 11px; font-weight: 800; color: #072947; margin-top: 2px; }
  .box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; }
  .visi { background: #eff6ff; border-color: #93c5fd; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 10.5px; }
  th { background: #072947; color: #fff; text-align: left; padding: 6px 8px; }
  td { border-bottom: 1px solid #e2e8f0; padding: 5.5px 8px; }
  tr:nth-child(even) td { background: #f8fafc; }
  .cols2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .contact-card { background: #072947; color: #fff; border-radius: 12px; padding: 14px 16px; display: flex; justify-content: space-between; gap: 16px; margin-top: 14px; }
  .sig { text-align: right; min-width: 170px; display: flex; flex-direction: column; justify-content: flex-end; }
  .sig-line { border-top: 1px solid #94a3b8; padding-top: 4px; margin-top: 38px; font-weight: 800; color: #fde68a; }
</style></head><body>
  <section class="cover-page">
    <div class="solap-cover-wave"></div>
    <div class="cover-hero">
      <div style="flex:1;min-width:0">
        <div class="cover-pill">Company Profile Resmi • Solusi Cargo Nasional 2026</div>
        <h1 class="cover-title">One Solution, For Everyone</h1>
        <div class="cover-company">${esc(profile.nama)}</div>
        <div class="cover-sub">${esc(profile.bidangUsaha)}</div>
        <div class="cover-badges">
          <span class="cbadge">Armada Darat, Kapal Laut &amp; Pesawat</span>
          <span class="cbadge cbadge-gold">LTL Eceran &amp; Charter FTL</span>
        </div>
      </div>
      <div class="solap-hero-logo-tile">
        <div class="solap-hero-logo-imgbox">
          <img src="/assets/solap_emblem_1797612779851-DkB2JRb9.jpg" alt="Logo Resmi Solution All People (SOLAP)" referrerpolicy="no-referrer" />
        </div>
        <span class="solap-hero-logo-name">solap</span>
        <span class="solap-hero-logo-sub">Solution All People</span>
      </div>
    </div>

    <div class="cover-visual-frame">
      <div class="cover-visual-inner">
        <img src="/assets/solap_multimodal_cover_1798284131472.jpg" alt="Armada Truk Cargo, Kapal Kontainer dan Pesawat Kargo SOLAP" referrerpolicy="no-referrer" />
        <div class="cover-visual-bar">
          <div>
            <div class="moda-tag-title"><span style="width:7px;height:7px;border-radius:99px;background:#34d399;display:inline-block"></span>ARMADA DARAT</div>
            <div class="moda-tag-sub">Blind Van s/d Wingbox 54 m³</div>
          </div>
          <div>
            <div class="moda-tag-title"><span style="width:7px;height:7px;border-radius:99px;background:#38bdf8;display:inline-block"></span>KAPAL KARGO LAUT</div>
            <div class="moda-tag-sub">Kontainer &amp; LCL Antar Pulau</div>
          </div>
          <div>
            <div class="moda-tag-title"><span style="width:7px;height:7px;border-radius:99px;background:#fbbf24;display:inline-block"></span>PESAWAT UDARA</div>
            <div class="moda-tag-sub">Express Air Cargo Nasional</div>
          </div>
        </div>
      </div>
    </div>

    <div class="cover-cards">
      <div class="surface-3d">
        <div class="s3d-pill" style="background:#10b981">MODA DARAT</div>
        <div style="font-weight:900;font-size:11.5px;color:#072947">Armada LTL &amp; FTL</div>
        <div style="font-size:9.5px;color:#334155;margin-top:3px">Blind Van, CDE, CDD, Fuso hingga Wingbox 54 m³.</div>
      </div>
      <div class="surface-3d">
        <div class="s3d-pill" style="background:#0b5d94">KAPAL LAUT</div>
        <div style="font-weight:900;font-size:11.5px;color:#072947">Cargo Antar Pulau</div>
        <div style="font-size:9.5px;color:#334155;margin-top:3px">Pengiriman LCL &amp; kontainer terjadwal Sumatera–Papua.</div>
      </div>
      <div class="surface-3d">
        <div class="s3d-pill" style="background:#f59e0b;color:#071e36">PESAWAT UDARA</div>
        <div style="font-weight:900;font-size:11.5px;color:#072947">Express Air Cargo</div>
        <div style="font-size:9.5px;color:#334155;margin-top:3px">Layanan prioritas cepat lintas bandara via hub CGK.</div>
      </div>
      <div class="surface-3d">
        <div class="s3d-pill" style="background:#ea580c">STANDAR PRO</div>
        <div style="font-weight:900;font-size:11.5px;color:#072947">Packing &amp; POD</div>
        <div style="font-size:9.5px;color:#334155;margin-top:3px">5 standar packing industri &amp; tracking 8-tahap real-time.</div>
      </div>
    </div>

    <div class="cover-foot">
      <div>
        <span class="cta-orange-3d">PROFIL PERUSAHAAN &amp; KERJA SAMA</span>
        <div style="margin-top:6px"><strong>Hub Ops:</strong> ${esc(profile.hubOperasional)} • <strong>WA:</strong> ${esc(profile.hp)}</div>
        <div><strong>Website:</strong> ${esc(profile.website)}</div>
      </div>
      <div style="text-align:right">
        <div style="color:#fde68a;font-weight:800">${esc(profile.legalitas)}</div>
        <div>Berdiri ${esc(profile.tahunBerdiri)} • ${esc(profile.pimpinan)}</div>
      </div>
    </div>
  </section>

  <div class="a4-page">
    <div style="border-radius:14px;overflow:hidden;margin-bottom:12px;box-shadow:0 6px 18px rgba(2,22,44,0.3)">
      <img src="/assets/solap_section_about_1798285098827.jpg" alt="Tentang Perusahaan SOLAP" style="width:100%;height:140px;object-fit:cover;display:block" referrerpolicy="no-referrer" />
    </div>
    <div class="sec-title">1. Tentang Perusahaan</div>
    <p style="margin:0 0 8px">${esc(profile.tentangKami)}</p>
    <div class="grid4">
      <div class="tile"><div class="lbl">MODA PENGIRIMAN</div><div class="val">Darat • Laut • Udara</div></div>
      <div class="tile"><div class="lbl">SKALA MUATAN</div><div class="val">LTL Eceran &amp; FTL</div></div>
      <div class="tile"><div class="lbl">STANDAR PACKING</div><div class="val">5 Jenis + Kayu</div></div>
      <div class="tile"><div class="lbl">TRACKING DIGITAL</div><div class="val">8-Tahap &amp; Foto POD</div></div>
    </div>

    <div class="sec-title">2. Visi &amp; Misi</div>
    <div class="box visi"><strong style="color:#0b5d94">VISI:</strong> ${esc(profile.visi)}</div>
    <div class="box">
      <strong style="color:#0b5d94">MISI:</strong>
      <ol style="margin:4px 0 0 18px;padding:0">
        ${profile.misi.map((m) => `<li style="margin:2px 0">${esc(m)}</li>`).join("")}
      </ol>
    </div>
  </div>

  <div class="a4-page">
    <div style="border-radius:14px;overflow:hidden;margin-bottom:12px;box-shadow:0 6px 18px rgba(2,22,44,0.3)">
      <img src="/assets/solap_section_fleet_1798285098912.jpg" alt="Armada FTL SOLAP" style="width:100%;height:140px;object-fit:cover;display:block" referrerpolicy="no-referrer" />
    </div>
    <div class="sec-title">3. Layanan Utama &amp; Standar Packing</div>
    <div class="cols2">
      <div class="box">
        <strong>Cargo LTL &amp; Charter FTL</strong><br>
        Pengiriman reguler Darat, Laut, Udara serta sewa truk penuh (Blind Van s/d Wingbox 54 m³) ke seluruh Indonesia.
      </div>
      <div class="box">
        <strong>Pindahan, Packing 5 Jenis &amp; Safety K3</strong><br>
        Jasa pindahan rumah/kantor, packing Kardus/Bubble/Kayu (P+L+T)÷3/Stretch/Pallet, serta pengadaan alat K3.
      </div>
    </div>

    <div class="sec-title">4. Spesifikasi Armada FTL</div>
    <table>
      <thead><tr><th>Armada</th><th>Dimensi Bak</th><th>Volume</th><th>Maks Berat</th><th>Cakupan</th></tr></thead>
      <tbody>
        ${fleets.map((f) => `<tr><td><strong>${esc(f.nama)}</strong></td><td>${esc(f.dimensi)}</td><td>${esc(f.kapasitasM3)}</td><td>${esc(f.kapasitasKg)}</td><td>${esc(f.cakupan)}</td></tr>`).join("")}
      </tbody>
    </table>
  </div>

  <div class="a4-page">
    <div style="border-radius:14px;overflow:hidden;margin-bottom:12px;box-shadow:0 6px 18px rgba(2,22,44,0.3)">
      <img src="/assets/solap_section_routes_1798285100807.jpg" alt="Jaringan Rute SOLAP" style="width:100%;height:140px;object-fit:cover;display:block" referrerpolicy="no-referrer" />
    </div>
    <div class="sec-title">5. Jaringan Rute, Tarif Layanan &amp; Keunggulan</div>
    <table>
      <thead><tr><th>Asal / Hub</th><th>Wilayah / Tujuan</th><th>Moda</th><th>Tarif Layanan</th><th>Lead Time</th></tr></thead>
      <tbody>
        ${rates.map((r) => `<tr><td>${esc(r.asal)}</td><td><strong>${esc(r.tujuan)}</strong></td><td>${esc(r.moda)}</td><td><strong>${esc(r.harga)}</strong></td><td>${esc(r.leadTime)}</td></tr>`).join("")}
      </tbody>
    </table>

    <div class="box">
      <strong>Keunggulan Operasional:</strong>
      <ul style="margin:4px 0 0 18px;padding:0;columns:2">
        ${profile.keunggulan.map((k) => `<li>${esc(k)}</li>`).join("")}
      </ul>
      ${showcase.partners.length ? `<div style="margin-top:6px"><strong>Mitra Pengiriman:</strong> ${esc(showcase.partners.join(", "))}</div>` : ""}
      ${showcase.clients.length ? `<div style="margin-top:3px"><strong>Klien:</strong> ${esc(showcase.clients.join(", "))}</div>` : ""}
    </div>
  </div>

  <div class="a4-page">
    <div style="border-radius:14px;overflow:hidden;margin-bottom:14px;box-shadow:0 8px 20px rgba(2,22,44,0.22)">
      <img src="/assets/solap_page8_thanks_1798285320809.jpg" alt="Kemitraan dan Apresiasi Solution All People (SOLAP)" style="width:100%;height:190px;object-fit:cover;display:block" referrerpolicy="no-referrer" />
    </div>
    <div style="text-align:center;margin-bottom:14px">
      <div style="font-size:19px;font-weight:900;color:#072947;margin-bottom:4px">Terima Kasih Atas Kepercayaan Anda</div>
      <p style="margin:0 auto;max-width:560px;color:#475569;font-size:11.5px">
        Solution All People (SOLAP) siap menjadi mitra pengiriman logistik cargo darat, kapal laut, udara, charter armada FTL, packing standar industri, dan pengadaan perlengkapan K3 untuk bisnis maupun perorangan di seluruh Indonesia.
      </p>
    </div>

    <div class="contact-card">
      <div style="font-size:10.5px;line-height:1.55">
        <div style="font-weight:900;color:#fde68a;font-size:12px;margin-bottom:4px">KONTAK RESMI &amp; REKENING PERUSAHAAN</div>
        <div><strong>Alamat:</strong> ${esc(profile.alamat)}</div>
        <div><strong>Hub Ops:</strong> ${esc(profile.hubOperasional)}</div>
        <div><strong>Telp / WA:</strong> ${esc(profile.hp)} (${esc(profile.wa)})</div>
        <div><strong>Email:</strong> ${esc(profile.email)}</div>
        <div><strong>Website:</strong> ${esc(profile.website)}</div>
        <div><strong>Rekening:</strong> ${esc(profile.bank)}</div>
      </div>
      <div class="sig">
        <div style="font-size:9.5px;color:#cbd5e1">Diterbitkan: ${esc(todayStr)}</div>
        <div class="sig-line">${esc(profile.pimpinan)}</div>
        <div style="font-size:9.5px;color:#e2e8f0">${esc(profile.nama)}</div>
      </div>
    </div>
  </div>
  ${viewOnly ? `<div class="solap-viewonly-wm" aria-hidden="true"><span>LIHAT SAJA • KHUSUS ADMIN / CEO</span></div>` : ""}
  ${viewOnlyScript}
</body></html>`;
}
