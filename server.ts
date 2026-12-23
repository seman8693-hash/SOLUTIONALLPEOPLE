import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import { GoogleGenAI } from "@google/genai";
import { createServer as createViteServer } from "vite";

const app = express();
const PORT = 3000;

app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  next();
});

app.use(express.json({ limit: "10mb" }));

function stripCtrl(val: any, maxLen: number): string {
  return String(val ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLen);
}

function clampMoney(val: any, fallback = 0, maxVal = 100_000_000_000): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, maxVal) : fallback;
}

function makeRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const key = String(req.ip || req.socket.remoteAddress || "unknown");
    let entry = buckets.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
      if (buckets.size > 5000) {
        for (const [k, v] of buckets.entries()) {
          if (now > v.resetAt) buckets.delete(k);
        }
      }
    }
    entry.count += 1;
    if (entry.count > maxRequests) {
      return res.status(429).json({ error: "Terlalu banyak permintaan. Silakan coba lagi sebentar." });
    }
    next();
  };
}

function verifySameOrigin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    const originHost = new URL(String(origin)).host.toLowerCase();
    const fwdHost = String(req.headers["x-forwarded-host"] || req.get("host") || "").split(",")[0].trim().toLowerCase();
    if (fwdHost && originHost === fwdHost) return next();
    if (originHost === "localhost:3000" || originHost === "127.0.0.1:3000") return next();
    return res.status(403).json({ error: "Permintaan lintas asal ditolak." });
  } catch {
    return res.status(403).json({ error: "Header Origin tidak valid." });
  }
}

const submitLimiter = makeRateLimiter(25, 10 * 60 * 1000);
const trackLimiter = makeRateLimiter(60, 10 * 60 * 1000);
const aiLimiter = makeRateLimiter(40, 5 * 60 * 1000);

const DATA_DIR = path.join(process.cwd(), "data_store");
const DATA_FILE = path.join(DATA_DIR, "store_db.json");

// Default initial empty store (ready for real data)
const INITIAL_PRODUCTS: any[] = [];

const INITIAL_CUSTOMERS: any[] = [];

const INITIAL_SALES: any[] = [];

const INITIAL_CHATS: Record<string, any[]> = {};

const INITIAL_AUTH = {
  name: 'MASTER ADMIN',
  user: 'admin',
  pass: '123'
};

const INITIAL_COMPANY = {
  nama: 'SOLUTION ALL PEOPLE',
  slogan: 'SOLAP Cargo Pengiriman - Darat, Udara, Laut ke Seluruh Indonesia',
  alamat: 'Palanyar, Kec. Cipeucang, Kabupaten Pandeglang, Banten 14722',
  hp: '0856-9431-0979',
  wa: '6285694310979',
  email: 'procurement@solutionallpeople.co.id',
  bank: 'BCA 8830192831 a/n Solution All People'
};

const INITIAL_SHIPMENTS: any[] = [];

const INITIAL_SHIPPING_RATES: any[] = [];

const INITIAL_VENDOR_RATES: any[] = [];

const INITIAL_BOOKINGS: any[] = [];

const INITIAL_BPJS_REQUESTS: any[] = [];

const INITIAL_BUILDER_REQUESTS: any[] = [];

const INITIAL_WEBSITE_REQUESTS: any[] = [];

const INITIAL_SCRAP_REQUESTS: any[] = [];

function computeBookingWeights(beratKgRaw: any, pRaw: any, lRaw: any, tRaw: any, modaRaw: any, divisorRaw?: any) {
  const beratKg = Math.max(0, Number(beratKgRaw) || 0);
  const p = Math.max(0, Number(pRaw) || 0);
  const l = Math.max(0, Number(lRaw) || 0);
  const t = Math.max(0, Number(tRaw) || 0);
  const moda = String(modaRaw || "darat").toLowerCase();
  const parsedDiv = Number(divisorRaw);
  const divisor =
    parsedDiv === 4000 || parsedDiv === 5000 || parsedDiv === 6000
      ? parsedDiv
      : moda === "udara"
      ? 6000
      : 4000;
  const volumeM3 = p > 0 && l > 0 && t > 0 ? Number(((p * l * t) / 1000000).toFixed(4)) : 0;
  const beratVolumetrik = p > 0 && l > 0 && t > 0 ? Math.round(((p * l * t) / divisor) * 100) / 100 : 0;
  const beratChargeable = Math.max(beratKg, beratVolumetrik);
  return { beratKg, p, l, t, divisor, volumeM3, beratVolumetrik, beratChargeable };
}

function getLeadTimeBasis(modaRaw: any) {
  const moda = String(modaRaw || "darat").toLowerCase();
  if (moda === "udara") return "Dihitung dari keberangkatan pesawat";
  if (moda === "laut" || moda === "kapal") return "Dihitung dari keberangkatan kapal";
  return "Dihitung dari pickup";
}

function getInitialDb() {
  return {
    products: INITIAL_PRODUCTS,
    customers: INITIAL_CUSTOMERS,
    sales: INITIAL_SALES,
    chats: INITIAL_CHATS,
    shipments: INITIAL_SHIPMENTS,
    shippingRates: INITIAL_SHIPPING_RATES,
    vendorRates: INITIAL_VENDOR_RATES,
    bookings: INITIAL_BOOKINGS,
    bpjsRequests: INITIAL_BPJS_REQUESTS,
    builderRequests: INITIAL_BUILDER_REQUESTS,
    websiteRequests: INITIAL_WEBSITE_REQUESTS,
    scrapRequests: INITIAL_SCRAP_REQUESTS,
    auth: INITIAL_AUTH,
    company: INITIAL_COMPANY,
    kpiTarget: 100,
    kriLimit: 5,
    updatedAt: new Date().toISOString()
  };
}

function readDb() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, "utf-8");
      const parsed = JSON.parse(raw);
      let changed = false;
      if (!Array.isArray(parsed.shipments)) {
        parsed.shipments = INITIAL_SHIPMENTS;
        changed = true;
      }
      if (!Array.isArray(parsed.shippingRates)) {
        parsed.shippingRates = INITIAL_SHIPPING_RATES;
        changed = true;
      }
      if (!Array.isArray(parsed.vendorRates)) {
        parsed.vendorRates = INITIAL_VENDOR_RATES;
        changed = true;
      }
      if (!Array.isArray(parsed.bookings)) {
        parsed.bookings = INITIAL_BOOKINGS;
        changed = true;
      }
      if (!Array.isArray(parsed.bpjsRequests)) {
        parsed.bpjsRequests = INITIAL_BPJS_REQUESTS;
        changed = true;
      }
      if (!Array.isArray(parsed.builderRequests)) {
        parsed.builderRequests = INITIAL_BUILDER_REQUESTS;
        changed = true;
      }
      if (!Array.isArray(parsed.websiteRequests)) {
        parsed.websiteRequests = INITIAL_WEBSITE_REQUESTS;
        changed = true;
      }
      if (!Array.isArray(parsed.scrapRequests)) {
        parsed.scrapRequests = INITIAL_SCRAP_REQUESTS;
        changed = true;
      }
      if (typeof parsed.kpiTarget !== "number") {
        parsed.kpiTarget = 100;
        changed = true;
      }
      if (typeof parsed.kriLimit !== "number") {
        parsed.kriLimit = 5;
        changed = true;
      }
      if (changed) {
        parsed.updatedAt = new Date().toISOString();
        writeDb(parsed);
      }
      return parsed;
    }
  } catch (err) {
    console.error("Error reading DB file:", err);
  }
  const defaultDb = getInitialDb();
  writeDb(defaultDb);
  return defaultDb;
}

function writeDb(data: any) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), "utf-8");
    fs.renameSync(tmpFile, DATA_FILE);
  } catch (err) {
    console.error("Error writing DB file:", err);
  }
}

function sanitizeStorePatch(body: any) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return null;
  }
  const hasBadKey = (obj: any) =>
    Object.keys(obj).some((k) => k === "__proto__" || k === "constructor" || k === "prototype");
  if (hasBadKey(body)) return null;

  const MAX_ITEMS = 1000;
  const patch: Record<string, any> = {};
  const arrayKeys = [
    "products",
    "sales",
    "customers",
    "shipments",
    "shippingRates",
    "vendorRates",
    "bookings",
    "bpjsRequests",
    "builderRequests",
    "websiteRequests",
    "scrapRequests",
  ];
  for (const key of arrayKeys) {
    if (key in body) {
      if (!Array.isArray(body[key]) || body[key].length > MAX_ITEMS) return null;
      patch[key] = body[key];
    }
  }
  if ("chats" in body) {
    if (!body.chats || typeof body.chats !== "object" || Array.isArray(body.chats) || hasBadKey(body.chats)) return null;
    patch.chats = body.chats;
  }
  if ("auth" in body) {
    if (!body.auth || typeof body.auth !== "object" || Array.isArray(body.auth) || hasBadKey(body.auth)) return null;
    patch.auth = body.auth;
  }
  if ("company" in body) {
    if (!body.company || typeof body.company !== "object" || Array.isArray(body.company) || hasBadKey(body.company)) return null;
    patch.company = body.company;
  }
  if ("kpiTarget" in body) {
    if (typeof body.kpiTarget !== "number" || !Number.isFinite(body.kpiTarget) || body.kpiTarget < 0 || body.kpiTarget > 100_000_000_000) return null;
    patch.kpiTarget = body.kpiTarget;
  }
  if ("kriLimit" in body) {
    if (typeof body.kriLimit !== "number" || !Number.isFinite(body.kriLimit) || body.kriLimit < 0 || body.kriLimit > 1_000_000_000) return null;
    patch.kriLimit = body.kriLimit;
  }
  if ("promoBanner" in body) {
    const pb = body.promoBanner;
    if (!pb || typeof pb !== "object" || Array.isArray(pb) || hasBadKey(pb)) return null;
    const rawItems = Array.isArray(pb.items) ? pb.items.slice(0, 30) : [];
    const items = rawItems
      .filter((it: any) => it && typeof it === "object" && !Array.isArray(it) && !hasBadKey(it))
      .map((it: any, idx: number) => {
        const modaRaw = String(it.moda || "darat").toLowerCase();
        const moda = modaRaw === "udara" || modaRaw === "laut" ? modaRaw : "darat";
        const colorRaw = String(it.color || "green").toLowerCase();
        const color = ["green", "gold", "orange", "blue"].includes(colorRaw) ? colorRaw : "green";
        const tipe = String(it.tipe || "promo").toLowerCase() === "bundling" ? "bundling" : "promo";
        return {
          id: stripCtrl(String(it.id || `PRM-${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, "_"), 40) || `PRM-${idx + 1}`,
          badge: stripCtrl(String(it.badge || "PROMO"), 32) || "PROMO",
          color,
          moda,
          asal: stripCtrl(String(it.asal || "Tangerang Raya"), 120) || "Tangerang Raya",
          tujuan: stripCtrl(String(it.tujuan || "Indonesia"), 120) || "Indonesia",
          harga: clampMoney(it.harga, 1_000_000_000),
          satuan: stripCtrl(String(it.satuan || "/kg"), 24) || "/kg",
          estimasi: stripCtrl(String(it.estimasi || "1-3 Hari Kerja"), 80),
          catatan: stripCtrl(String(it.catatan || ""), 160),
          tipe,
          paketDetail: stripCtrl(String(it.paketDetail || ""), 200),
          active: it.active !== false,
        };
      });
    const cleanSvg = (raw: any): string => {
      let s = String(raw || "").trim();
      if (!s || s.length > 16000) return "";
      if (!/^<svg[\s>]/i.test(s) && /^<\?xml/i.test(s)) {
        s = s.replace(/<\?xml[\s\S]*?\?>/gi, "").trim();
      }
      if (!/^<svg[\s>]/i.test(s) || !/<\/svg>\s*$/i.test(s)) return "";
      s = s
        .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
        .replace(/<!ENTITY[\s\S]*?>/gi, "")
        .replace(/<script[\s\S]*?<\/script>/gi, "")
        .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
        .replace(/<(iframe|object|embed|link|meta|base)[\s\S]*?(?:<\/\1>|\/?>)/gi, "")
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
        .replace(/(?:href|xlink:href)\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi, "");
      if (s.length > 16000 || !/^<svg[\s>]/i.test(s)) return "";
      return s;
    };
    const safeDate = (raw: any): string => {
      const d = String(raw || "").trim();
      return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "";
    };
    const ev = pb.eventBanner && typeof pb.eventBanner === "object" && !Array.isArray(pb.eventBanner) && !hasBadKey(pb.eventBanner)
      ? {
          enabled: pb.eventBanner.enabled === true,
          label: stripCtrl(String(pb.eventBanner.label || ""), 80),
          subtitle: stripCtrl(String(pb.eventBanner.subtitle || ""), 180),
          startDate: safeDate(pb.eventBanner.startDate),
          endDate: safeDate(pb.eventBanner.endDate),
          preset: stripCtrl(String(pb.eventBanner.preset || ""), 40),
          svgCode: cleanSvg(pb.eventBanner.svgCode),
        }
      : { enabled: false, label: "", subtitle: "", startDate: "", endDate: "", preset: "", svgCode: "" };
    patch.promoBanner = {
      title: stripCtrl(String(pb.title || "Kirim Paket Lebih Hemat, Lebih Cepat"), 140) || "Kirim Paket Lebih Hemat, Lebih Cepat",
      subtitle: stripCtrl(String(pb.subtitle || ""), 240),
      ctaText: stripCtrl(String(pb.ctaText || "Pesan Sekarang"), 60) || "Pesan Sekarang",
      contactText: stripCtrl(String(pb.contactText || "Hubungi kami untuk penawaran terbaik"), 120) || "Hubungi kami untuk penawaran terbaik",
      items,
      eventBanner: ev,
    };
  }
  if ("showcase" in body) {
    const sc = body.showcase;
    if (!sc || typeof sc !== "object" || Array.isArray(sc) || hasBadKey(sc)) return null;
    const safeImg = (raw: any): string => {
      const s = String(raw || "").trim();
      if (!s) return "";
      if (/^https?:\/\//i.test(s) || /^\/assets\//.test(s)) return s.slice(0, 500);
      if (/^data:image\/(jpeg|jpg|png|webp);base64,[a-zA-Z0-9+/=]+$/i.test(s) && s.length <= 35000) return s;
      return "";
    };
    const normList = (arr: any, prefix: string, mapper: (it: any, idx: number) => any) =>
      (Array.isArray(arr) ? arr.slice(0, 24) : [])
        .filter((it: any) => it && typeof it === "object" && !Array.isArray(it) && !hasBadKey(it))
        .map((it: any, idx: number) => ({
          id: stripCtrl(String(it.id || `${prefix}-${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, "_"), 40) || `${prefix}-${idx + 1}`,
          ...mapper(it, idx),
          imageUrl: safeImg(it.imageUrl),
          active: it.active !== false,
        }));
    patch.showcase = {
      title: stripCtrl(String(sc.title || "Portofolio, Mitra Pengiriman & Klien SOLAP"), 140) || "Portofolio, Mitra Pengiriman & Klien SOLAP",
      subtitle: stripCtrl(String(sc.subtitle || "Dokumentasi pengiriman, jaringan mitra ekspedisi, serta perusahaan yang mempercayakan kebutuhan cargo darat, udara, dan laut kepada SOLAP."), 240),
      portfolios: normList(sc.portfolios, "PTF", (it: any) => ({
        judul: stripCtrl(String(it.judul || "Proyek SOLAP"), 140) || "Proyek SOLAP",
        kategori: stripCtrl(String(it.kategori || "Cargo Darat"), 60) || "Cargo Darat",
        lokasi: stripCtrl(String(it.lokasi || ""), 120),
        periode: stripCtrl(String(it.periode || ""), 40),
        deskripsi: stripCtrl(String(it.deskripsi || ""), 320),
      })),
      partners: normList(sc.partners, "MTR", (it: any) => ({
        nama: stripCtrl(String(it.nama || "Mitra Ekspedisi"), 120) || "Mitra Ekspedisi",
        layanan: stripCtrl(String(it.layanan || "Multi-Moda"), 60) || "Multi-Moda",
        wilayah: stripCtrl(String(it.wilayah || ""), 120),
        deskripsi: stripCtrl(String(it.deskripsi || ""), 240),
      })),
      clients: normList(sc.clients, "CLN", (it: any) => ({
        nama: stripCtrl(String(it.nama || "Klien SOLAP"), 120) || "Klien SOLAP",
        sektor: stripCtrl(String(it.sektor || ""), 80),
        layanan: stripCtrl(String(it.layanan || ""), 120),
        testimoni: stripCtrl(String(it.testimoni || ""), 280),
      })),
    };
  }
  if ("ftlConfig" in body) {
    const fc = body.ftlConfig;
    if (!fc || typeof fc !== "object" || Array.isArray(fc) || hasBadKey(fc)) return null;
    const clampNum = (v: any, max: number) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0;
    };
    const safeDate = (raw: any): string => {
      const d = String(raw || "").trim();
      return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "";
    };
    const fleets = (Array.isArray(fc.fleets) ? fc.fleets.slice(0, 20) : [])
      .filter((it: any) => it && typeof it === "object" && !Array.isArray(it) && !hasBadKey(it))
      .map((it: any, idx: number) => {
        const p = clampNum(it.panjangCm, 2500);
        const l = clampNum(it.lebarCm, 500);
        const t = clampNum(it.tinggiCm, 500);
        const autoM3 = p > 0 && l > 0 && t > 0 ? Math.round(((p * l * t) / 1_000_000) * 100) / 100 : 0;
        const capM3 = clampNum(it.kapasitasM3, 500) || autoM3;
        return {
          id: stripCtrl(String(it.id || `FTL-${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, "_"), 40) || `FTL-${idx + 1}`,
          nama: stripCtrl(String(it.nama || "Armada FTL"), 80) || "Armada FTL",
          panjangCm: p,
          lebarCm: l,
          tinggiCm: t,
          kapasitasM3: capM3,
          kapasitasKg: clampNum(it.kapasitasKg, 100_000),
          hargaDasar: clampMoney(it.hargaDasar, 1_000_000_000),
          estimasiRute: stripCtrl(String(it.estimasiRute || ""), 120),
          active: it.active !== false,
        };
      });
    const promos = (Array.isArray(fc.promos) ? fc.promos.slice(0, 20) : [])
      .filter((it: any) => it && typeof it === "object" && !Array.isArray(it) && !hasBadKey(it))
      .map((it: any, idx: number) => {
        const tipeDiskon = String(it.tipeDiskon || "persen").toLowerCase() === "nominal" ? "nominal" : "persen";
        const nilaiDiskon = tipeDiskon === "persen" ? Math.min(clampNum(it.nilaiDiskon, 100), 100) : clampMoney(it.nilaiDiskon, 1_000_000_000);
        return {
          id: stripCtrl(String(it.id || `FPR-${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, "_"), 40) || `FPR-${idx + 1}`,
          label: stripCtrl(String(it.label || "Promo FTL"), 80) || "Promo FTL",
          tipeDiskon,
          nilaiDiskon,
          armadaId: stripCtrl(String(it.armadaId || "").replace(/[^a-zA-Z0-9_-]/g, "_"), 40),
          minM3: clampNum(it.minM3, 500),
          startDate: safeDate(it.startDate),
          endDate: safeDate(it.endDate),
          catatan: stripCtrl(String(it.catatan || ""), 180),
          active: it.active !== false,
        };
      });
    const routes = (Array.isArray(fc.routes) ? fc.routes.slice(0, 500) : [])
      .filter((it: any) => it && typeof it === "object" && !Array.isArray(it) && !hasBadKey(it))
      .map((it: any, idx: number) => ({
        id: stripCtrl(String(it.id || `FRT-${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, "_"), 40) || `FRT-${idx + 1}`,
        asal: stripCtrl(String(it.asal || "Tangerang Raya"), 120) || "Tangerang Raya",
        tujuan: stripCtrl(String(it.tujuan || ""), 120),
        kabupaten: stripCtrl(String(it.kabupaten || ""), 120),
        armadaId: stripCtrl(String(it.armadaId || "").replace(/[^a-zA-Z0-9_-]/g, "_"), 40),
        harga: clampMoney(it.harga, 1_000_000_000),
        biayaMultiDrop: clampMoney(it.biayaMultiDrop, 100_000_000),
        estimasiHari: stripCtrl(String(it.estimasiHari || ""), 60),
        catatan: stripCtrl(String(it.catatan || ""), 160),
        active: it.active !== false,
      }))
      .filter((it: any) => (it.tujuan.length > 0 || it.kabupaten.length > 0) && it.armadaId.length > 0);
    patch.ftlConfig = {
      title: stripCtrl(String(fc.title || "Kalkulator FTL (Full Truck Load) & Hitungan Kubikasi"), 140) || "Kalkulator FTL (Full Truck Load) & Hitungan Kubikasi",
      subtitle: stripCtrl(String(fc.subtitle || "Hitung total kubikasi (m³) dari dimensi barang, dapatkan rekomendasi armada FTL otomatis, cek estimasi tarif, dan nikmati promo aktif."), 240),
      enabled: fc.enabled !== false,
      multiDropFee: clampMoney(fc.multiDropFee, 100_000_000),
      fleets,
      routes,
      promos,
    };
  }
  return patch;
}

// Routes
app.get("/api/store-data", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const db = readDb();
  res.json(db);
});

app.post("/api/store-data", verifySameOrigin, (req, res) => {
  const patch = sanitizeStorePatch(req.body);
  if (!patch) {
    return res.status(400).json({ error: "Payload data toko tidak valid." });
  }
  const currentDb = readDb();
  const newDb = {
    ...currentDb,
    ...patch,
    updatedAt: new Date().toISOString()
  };
  writeDb(newDb);
  res.json({ success: true, db: newDb });
});

app.post("/api/products", verifySameOrigin, (req, res) => {
  const { products } = req.body || {};
  if (Array.isArray(products) && products.length <= 1000) {
    const db = readDb();
    db.products = products;
    db.updatedAt = new Date().toISOString();
    writeDb(db);
    return res.json({ success: true, products });
  }
  res.status(400).json({ error: "Invalid products" });
});

app.post("/api/reset-data", verifySameOrigin, (req, res) => {
  const defaultDb = getInitialDb();
  writeDb(defaultDb);
  res.json({ success: true, db: defaultDb });
});

app.post("/api/bookings", submitLimiter, (req, res) => {
  const body = req.body || {};
  const pengirim = String(body.pengirim || "").trim().slice(0, 120);
  const hp = String(body.hp || "").trim().slice(0, 40);
  const asal = String(body.asal || "Tangerang Raya").trim().slice(0, 120);
  const tujuan = String(body.tujuan || "").trim().slice(0, 120);
  if (!pengirim || !hp || !tujuan) {
    return res.status(400).json({ error: "Nama pengirim, No. WA/HP, dan kota tujuan wajib diisi." });
  }
  const modaRaw = String(body.moda || "darat").toLowerCase();
  const moda = modaRaw === "udara" ? "udara" : modaRaw === "laut" ? "laut" : "darat";
  const w = computeBookingWeights(body.beratKg, body.panjangCm, body.lebarCm, body.tinggiCm, moda, body.divisorVolumetrik);
  const tarifPerKg = Math.max(0, Number(body.tarifPerKg) || 0);
  const ongkirBorongan = Math.max(0, Number(body.ongkirBorongan) || 0);
  const baseOngkir = tarifPerKg > 0 && w.beratChargeable > 0 ? Math.round(tarifPerKg * w.beratChargeable) : ongkirBorongan;
  const biayaPacking = Math.max(0, Number(body.biayaPacking) || 0);
  const asuransi = Math.max(0, Number(body.asuransi) || 0);
  const diskonNominal = Math.max(0, Number(body.diskonNominal) || 0);
  const totalTagihan = Math.max(0, Number(body.totalTagihan) || (baseOngkir + biayaPacking + asuransi - diskonNominal));
  const db = readDb();
  const bookings = Array.isArray(db.bookings) ? db.bookings : [];
  const tipeMuatan = String(body.tipeMuatan || "ltl").toLowerCase() === "ftl" ? "ftl" : "ltl";
  const armadaFtlId = String(body.armadaFtlId || "").trim().replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40);
  const armadaFtlNama = String(body.armadaFtlNama || "").trim().slice(0, 80);
  const armadaFtlUkuran = String(body.armadaFtlUkuran || "").trim().slice(0, 120);
  const kapasitasM3 = Math.max(0, Number(body.kapasitasM3) || 0);
  const kapasitasKg = Math.max(0, Number(body.kapasitasKg) || 0);
  const kubikasiInputM3 = Math.max(0, Number(body.kubikasiInputM3) || 0);
  const promoFtlLabel = String(body.promoFtlLabel || "").trim().slice(0, 80);
  const kabupaten = stripCtrl(body.kabupaten || "", 120);
  const multiDrops = Array.isArray(body.multiDrops)
    ? body.multiDrops
        .slice(0, 10)
        .filter((d: any) => d && typeof d === "object")
        .map((d: any) => ({
          tujuan: stripCtrl(d.tujuan || "", 120),
          kabupaten: stripCtrl(d.kabupaten || "", 120),
          hargaRute: clampMoney(d.hargaRute, 0, 1_000_000_000),
        }))
        .filter((d: any) => d.tujuan || d.kabupaten)
    : [];
  const multiDropCount = Math.max(0, Math.min(10, Number(body.multiDropCount) || multiDrops.length));
  const multiDropFee = clampMoney(body.multiDropFee, 0, 100_000_000);
  const biayaDasarTrip = clampMoney(body.biayaDasarTrip, 0, 1_000_000_000);
  let code = String(body.id || "").trim().toUpperCase();
  if (!code || bookings.some((b: any) => b.id === code)) {
    const tag = tipeMuatan === "ftl" ? "FTL" : moda === "udara" ? "UDR" : moda === "laut" ? "LUT" : "DRT";
    code = `BKG-${tag}-${Math.floor(1000 + Math.random() * 9000)}`;
  }
  const nowStr = new Date().toLocaleString("id-ID");
  const booking = {
    id: code,
    noIssued: "",
    status: "pending",
    moda,
    tipeMuatan,
    ...(tipeMuatan === "ftl" ? {
      armadaFtlId,
      armadaFtlNama,
      armadaFtlUkuran,
      kapasitasM3,
      kapasitasKg,
      kubikasiInputM3,
      promoFtlLabel,
      kabupaten,
      multiDrops,
      multiDropCount,
      multiDropFee,
      biayaDasarTrip,
    } : {}),
    pengirim,
    hp,
    email: String(body.email || "").trim().slice(0, 120),
    penerima: String(body.penerima || "").trim().slice(0, 120),
    hpPenerima: String(body.hpPenerima || "").trim().slice(0, 40),
    asal,
    tujuan,
    alamatPickup: String(body.alamatPickup || "").trim().slice(0, 300),
    jenisBarang: String(body.jenisBarang || (tipeMuatan === "ftl" ? "Muatan FTL" : "Barang Cargo")).trim().slice(0, 160),
    koli: Math.max(1, Number(body.koli) || 1),
    beratKg: w.beratKg,
    panjangCm: w.p,
    lebarCm: w.l,
    tinggiCm: w.t,
    divisorVolumetrik: w.divisor,
    volumeM3: tipeMuatan === "ftl" && kubikasiInputM3 > 0 ? kubikasiInputM3 : w.volumeM3,
    beratVolumetrik: w.beratVolumetrik,
    beratChargeable: w.beratChargeable,
    tglKirim: String(body.tglKirim || "").trim().slice(0, 40),
    catatan: String(body.catatan || "").trim().slice(0, 500),
    transporter: String(body.transporter || "").trim().slice(0, 120),
    driverArmada: String(body.driverArmada || (tipeMuatan === "ftl" ? armadaFtlNama : "")).trim().slice(0, 120),
    estimasiTiba: String(body.estimasiTiba || "").trim().slice(0, 60),
    leadTime: String(body.leadTime || "").trim().slice(0, 80),
    leadTimeNote: getLeadTimeBasis(moda),
    tarifPerKg,
    ongkirBorongan,
    biayaPacking,
    asuransi,
    diskonNominal,
    usePpn: Boolean(body.usePpn),
    ppnPercent: Number(body.ppnPercent) || 12,
    usePph: Boolean(body.usePph),
    pphPercent: Number(body.pphPercent) || 2,
    totalTagihan,
    createdAt: nowStr,
    updatedAt: nowStr,
    issuedAt: "",
    issuedBy: "",
    shipmentId: "",
    invoiceId: "",
    sumber: body.sumber === "admin" ? "admin" : "web"
  };
  db.bookings = [booking, ...bookings];
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  res.json({ success: true, booking });
});

app.get("/api/bookings/track/:code", trackLimiter, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const code = String(req.params.code || "").trim().toUpperCase();
  if (!code) {
    return res.status(400).json({ error: "Kode booking wajib diisi." });
  }
  const db = readDb();
  const bookings = Array.isArray(db.bookings) ? db.bookings : [];
  const found = bookings.find(
    (b: any) =>
      String(b.id || "").toUpperCase() === code ||
      String(b.noIssued || "").toUpperCase() === code
  );
  if (!found) {
    return res.status(404).json({ error: `Booking atau No. Issued "${code}" tidak ditemukan.` });
  }
  res.json({
    success: true,
    booking: {
      id: found.id,
      noIssued: found.noIssued || "",
      status: found.status,
      moda: found.moda,
      tipeMuatan: found.tipeMuatan || "ltl",
      armadaFtlNama: found.armadaFtlNama || "",
      armadaFtlUkuran: found.armadaFtlUkuran || "",
      kabupaten: found.kabupaten || "",
      multiDrops: Array.isArray(found.multiDrops) ? found.multiDrops : [],
      pengirim: found.pengirim,
      asal: found.asal,
      tujuan: found.tujuan,
      jenisBarang: found.jenisBarang,
      koli: found.koli,
      beratKg: found.beratKg,
      volumeM3: found.volumeM3 || 0,
      divisorVolumetrik: found.divisorVolumetrik || (found.moda === "udara" ? 6000 : 4000),
      beratVolumetrik: found.beratVolumetrik,
      beratChargeable: found.beratChargeable,
      tglKirim: found.tglKirim,
      transporter: found.transporter || "",
      driverArmada: found.driverArmada || "",
      estimasiTiba: found.estimasiTiba || "",
      leadTime: found.leadTime || "",
      leadTimeNote: found.leadTimeNote || getLeadTimeBasis(found.moda),
      totalTagihan: Number(found.totalTagihan) || 0,
      createdAt: found.createdAt,
      issuedAt: found.issuedAt || "",
      shipmentId: found.shipmentId || ""
    }
  });
});

app.post("/api/bpjs-requests", submitLimiter, (req, res) => {
  const body = req.body || {};
  const nama = String(body.nama || "").trim().slice(0, 120);
  const hp = String(body.hp || "").trim().slice(0, 40);
  const layanan = String(body.layanan || "Klaim JHT").trim().slice(0, 140);
  if (!nama || !hp) {
    return res.status(400).json({ error: "Nama lengkap dan nomor WhatsApp/HP wajib diisi." });
  }
  const db = readDb();
  const list = Array.isArray(db.bpjsRequests) ? db.bpjsRequests : [];
  let code = String(body.id || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  if (!code || list.some((r: any) => String(r.id || "").toUpperCase() === code)) {
    code = `BPJ-${Math.floor(1000 + Math.random() * 9000)}`;
  }
  const nowStr = new Date().toLocaleString("id-ID");
  const docs = Array.isArray(body.dokumenSiap)
    ? body.dokumenSiap.map((d: any) => String(d || "").trim().slice(0, 40)).filter(Boolean).slice(0, 10)
    : [];
  const item = {
    id: code,
    status: "pending",
    nama,
    hp,
    email: String(body.email || "").trim().slice(0, 120),
    layanan,
    estimasiSaldo: String(body.estimasiSaldo || "").trim().slice(0, 80),
    dokumenSiap: docs,
    catatan: String(body.catatan || "").trim().slice(0, 500),
    catatanAdmin: "",
    createdAt: nowStr,
    updatedAt: nowStr,
  };
  db.bpjsRequests = [item, ...list];
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  res.json({ success: true, request: item });
});

app.get("/api/bpjs-requests/track/:code", trackLimiter, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const code = String(req.params.code || "").trim().toUpperCase();
  if (!code) {
    return res.status(400).json({ error: "Kode pengajuan BPJS wajib diisi." });
  }
  const db = readDb();
  const list = Array.isArray(db.bpjsRequests) ? db.bpjsRequests : [];
  const found = list.find((r: any) => String(r.id || "").toUpperCase() === code);
  if (!found) {
    return res.status(404).json({ error: `Kode pengajuan "${code}" tidak ditemukan.` });
  }
  res.json({
    success: true,
    request: {
      id: found.id,
      status: found.status || "pending",
      layanan: found.layanan || "Klaim JHT",
      estimasiSaldo: found.estimasiSaldo || "",
      dokumenSiap: Array.isArray(found.dokumenSiap) ? found.dokumenSiap : [],
      catatanAdmin: found.catatanAdmin || "",
      createdAt: found.createdAt || "",
      updatedAt: found.updatedAt || "",
    },
  });
});

app.post("/api/builder-requests", submitLimiter, (req, res) => {
  const body = req.body || {};
  const nama = String(body.nama || "").trim().slice(0, 120);
  const hp = String(body.hp || "").trim().slice(0, 40);
  const jenisPekerjaan = String(body.jenisPekerjaan || "Renovasi / Tukang Bangunan").trim().slice(0, 140);
  const lokasi = String(body.lokasi || "").trim().slice(0, 300);
  if (!nama || !hp || !lokasi) {
    return res.status(400).json({ error: "Nama lengkap, nomor WhatsApp/HP, dan lokasi proyek wajib diisi." });
  }
  const db = readDb();
  const list = Array.isArray(db.builderRequests) ? db.builderRequests : [];
  let code = String(body.id || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  if (!code || list.some((r: any) => String(r.id || "").toUpperCase() === code)) {
    code = `BGN-${Math.floor(1000 + Math.random() * 9000)}`;
  }
  const nowStr = new Date().toLocaleString("id-ID");
  const item = {
    id: code,
    status: "pending",
    nama,
    hp,
    jenisPekerjaan,
    sistemKerja: String(body.sistemKerja || "Borongan Tenaga").trim().slice(0, 80),
    lokasi,
    estimasiLuas: String(body.estimasiLuas || "").trim().slice(0, 80),
    targetMulai: String(body.targetMulai || "").trim().slice(0, 60),
    catatan: String(body.catatan || "").trim().slice(0, 500),
    catatanAdmin: "",
    createdAt: nowStr,
    updatedAt: nowStr,
  };
  db.builderRequests = [item, ...list];
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  res.json({ success: true, request: item });
});

app.get("/api/builder-requests/track/:code", trackLimiter, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const code = String(req.params.code || "").trim().toUpperCase();
  if (!code) {
    return res.status(400).json({ error: "Kode pesanan tukang bangunan wajib diisi." });
  }
  const db = readDb();
  const list = Array.isArray(db.builderRequests) ? db.builderRequests : [];
  const found = list.find((r: any) => String(r.id || "").toUpperCase() === code);
  if (!found) {
    return res.status(404).json({ error: `Kode pesanan "${code}" tidak ditemukan.` });
  }
  res.json({
    success: true,
    request: {
      id: found.id,
      status: found.status || "pending",
      jenisPekerjaan: found.jenisPekerjaan || "Renovasi / Tukang Bangunan",
      sistemKerja: found.sistemKerja || "",
      estimasiLuas: found.estimasiLuas || "",
      targetMulai: found.targetMulai || "",
      catatanAdmin: found.catatanAdmin || "",
      createdAt: found.createdAt || "",
      updatedAt: found.updatedAt || "",
    },
  });
});

app.post("/api/website-requests", submitLimiter, (req, res) => {
  const body = req.body || {};
  const nama = String(body.nama || "").trim().slice(0, 120);
  const hp = String(body.hp || "").trim().slice(0, 40);
  const paket = String(body.paket || "Paket Website Dasar UMKM").trim().slice(0, 140);
  if (!nama || !hp) {
    return res.status(400).json({ error: "Nama lengkap dan nomor WhatsApp/HP wajib diisi." });
  }
  const db = readDb();
  const list = Array.isArray(db.websiteRequests) ? db.websiteRequests : [];
  let code = String(body.id || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  if (!code || list.some((r: any) => String(r.id || "").toUpperCase() === code)) {
    code = `WEB-${Math.floor(1000 + Math.random() * 9000)}`;
  }
  const nowStr = new Date().toLocaleString("id-ID");
  const item = {
    id: code,
    status: "pending",
    nama,
    hp,
    paket,
    namaUsaha: String(body.namaUsaha || "").trim().slice(0, 140),
    domainPilihan: String(body.domainPilihan || "").trim().slice(0, 160),
    ekstensiDomain: body.ekstensiDomain === ".id" ? ".id" : ".com",
    biayaJasa: Math.max(0, Number(body.biayaJasa) || 499000),
    catatan: String(body.catatan || "").trim().slice(0, 500),
    catatanAdmin: "",
    createdAt: nowStr,
    updatedAt: nowStr,
  };
  db.websiteRequests = [item, ...list];
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  res.json({ success: true, request: item });
});

app.get("/api/website-requests/track/:code", trackLimiter, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const code = String(req.params.code || "").trim().toUpperCase();
  if (!code) {
    return res.status(400).json({ error: "Kode pesanan website wajib diisi." });
  }
  const db = readDb();
  const list = Array.isArray(db.websiteRequests) ? db.websiteRequests : [];
  const found = list.find((r: any) => String(r.id || "").toUpperCase() === code);
  if (!found) {
    return res.status(404).json({ error: `Kode pesanan "${code}" tidak ditemukan.` });
  }
  res.json({
    success: true,
    request: {
      id: found.id,
      status: found.status || "pending",
      paket: found.paket || "Paket Website Dasar UMKM",
      namaUsaha: found.namaUsaha || "",
      domainPilihan: found.domainPilihan || "",
      ekstensiDomain: found.ekstensiDomain || ".com",
      catatanAdmin: found.catatanAdmin || "",
      createdAt: found.createdAt || "",
      updatedAt: found.updatedAt || "",
    },
  });
});

app.post("/api/scrap-requests", submitLimiter, (req, res) => {
  const body = req.body || {};
  const nama = stripCtrl(body.nama, 120);
  const hp = stripCtrl(body.hp, 40);
  const jenisBarang = stripCtrl(body.jenisBarang || "Elektronik Bekas (PC/Laptop/Server/AC/TV)", 160);
  const lokasi = stripCtrl(body.lokasi, 300);
  if (!nama || !hp || !lokasi) {
    return res.status(400).json({ error: "Nama penjual, nomor WhatsApp/HP, dan lokasi jemput wajib diisi." });
  }
  const db = readDb();
  const list = Array.isArray(db.scrapRequests) ? db.scrapRequests : [];
  let code = String(body.id || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  if (!code || list.some((r: any) => String(r.id || "").toUpperCase() === code)) {
    code = `BKS-${Math.floor(1000 + Math.random() * 9000)}`;
  }
  const nowStr = new Date().toLocaleString("id-ID");
  const item = {
    id: code,
    status: "pending",
    nama,
    hp,
    jenisBarang,
    perkiraanBerat: String(body.perkiraanBerat || "").trim().slice(0, 80),
    lokasi,
    nilaiDeal: clampMoney(body.nilaiDeal, 0),
    catatan: stripCtrl(body.catatan, 500),
    catatanAdmin: "",
    createdAt: nowStr,
    updatedAt: nowStr,
  };
  db.scrapRequests = [item, ...list];
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  res.json({ success: true, request: item });
});

app.get("/api/scrap-requests/track/:code", trackLimiter, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const code = String(req.params.code || "").trim().toUpperCase();
  if (!code) {
    return res.status(400).json({ error: "Kode penawaran barang bekas wajib diisi." });
  }
  const db = readDb();
  const list = Array.isArray(db.scrapRequests) ? db.scrapRequests : [];
  const found = list.find((r: any) => String(r.id || "").toUpperCase() === code);
  if (!found) {
    return res.status(404).json({ error: `Kode penawaran "${code}" tidak ditemukan.` });
  }
  res.json({
    success: true,
    request: {
      id: found.id,
      status: found.status || "pending",
      jenisBarang: found.jenisBarang || "Elektronik Bekas",
      perkiraanBerat: found.perkiraanBerat || "",
      catatanAdmin: found.catatanAdmin || "",
      createdAt: found.createdAt || "",
      updatedAt: found.updatedAt || "",
    },
  });
});

function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

async function runWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const status = err?.status || err?.statusCode || 0;
      const isTransient = status >= 500 || status === 0;
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}

function readSchemaServices(): Array<{ name: string; description: string }> {
  const candidates = [
    path.join(process.cwd(), "prebuilt", "index.html"),
    path.join(process.cwd(), "dist", "index.html"),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const html = fs.readFileSync(file, "utf-8");
      const match = html.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i);
      if (!match) continue;
      const parsed = JSON.parse(match[1]);
      const graph = Array.isArray(parsed?.["@graph"]) ? parsed["@graph"] : [];
      const services: Array<{ name: string; description: string }> = [];
      for (const node of graph) {
        const items = node?.hasOfferCatalog?.itemListElement;
        if (Array.isArray(items)) {
          for (const it of items) {
            const name = String(it?.itemOffered?.name || "").trim();
            const desc = String(it?.itemOffered?.description || "").trim();
            if (name) services.push({ name, description: desc });
          }
        }
      }
      if (services.length > 0) return services;
    } catch {
      // ignore parse errors
    }
  }
  return [];
}

function readBlueprintModules(): Array<{ path: string; description: string }> {
  try {
    const bpPath = path.join(process.cwd(), "firebase-blueprint.json");
    if (!fs.existsSync(bpPath)) return [];
    const bp = JSON.parse(fs.readFileSync(bpPath, "utf-8"));
    const fsMap = bp?.firestore || {};
    return Object.entries(fsMap).map(([p, def]: [string, any]) => ({
      path: p,
      description: String(def?.description || "").trim(),
    }));
  } catch {
    return [];
  }
}

function buildDynamicAssistantKnowledge(activeMode: "admin" | "catalog") {
  const db = readDb();
  const services = readSchemaServices();
  const modules = readBlueprintModules();
  const company = db.company || INITIAL_COMPANY;

  const liveCounts: Record<string, number> = {};
  for (const [k, v] of Object.entries(db)) {
    if (Array.isArray(v)) {
      if (activeMode === "admin" || ["products", "shippingRates"].includes(k)) {
        liveCounts[k] = v.length;
      }
    }
  }

  const baseInfo: Record<string, any> = {
    perusahaan: {
      nama: company.nama,
      slogan: company.slogan,
      alamat: company.alamat,
      teleponWa: company.hp,
      email: company.email,
    },
    layananResmiTerdeteksiOtomatis: services,
    panduanLogistikResmi: {
      rumusVolumetrik: "Panjang × Lebar × Tinggi (cm) ÷ divisor. Darat & Kapal Laut ÷ 4000; Udara ÷ 5000 (express) atau ÷ 6000 (reguler/airline).",
      aturanLeadTime: {
        darat: "Dihitung dari pickup (penjemputan barang)",
        laut: "Dihitung dari keberangkatan kapal",
        udara: "Dihitung dari keberangkatan pesawat",
      },
      bookingDanIssued: "Pengguna dapat membuat Booking Cargo online (kode BKG-xxxx) dan cek status/Issued (ISS-KRM-xxxx) di website.",
      jasaBpjs: "Layanan pendampingan administrasi independen klaim BPJS Ketenagakerjaan (JHT < / > 10 juta, penggabungan KPJ, pengkinian data) dengan kode BPJ-xxxx. Tidak meminta PIN/OTP/password.",
      jasaTukangBangunan: "Layanan bangun baru, renovasi rumah/ruko/gudang, pasang keramik, cat, plafon gypsum, baja ringan/kanopi, listrik & plumbing (harian/borongan) dengan kode BGN-xxxx.",
      jasaPembuatanWebsite: "Layanan pembuatan website UMKM & bisnis (Solution All - Your Digital Partner): Paket Website Dasar UMKM mulai Rp 499.000, bebas pilih domain .com/.id gratis setahun, hosting gratis setahun, CMS anti pusing (edit sendiri), dan revisi gratis selama digarap — kode WEB-xxxx.",
      pembelianBarangBekas: "Layanan pembelian barang bekas elektronik (PC/laptop/server/AC/TV), baterai & aki bekas (lithium/VRLA/aki mobil & motor), kabel/logam/tembaga, serta limbah pabrik/non-B3 — kode BKS-xxxx. Tim survei & jemput ke lokasi.",
      cloudSync: "Terintegrasi dengan Google Cloud Firestore dan peta lokasi kantor interaktif Google Maps.",
    },
    jumlahDataLive: liveCounts,
  };

  if (activeMode === "admin") {
    baseInfo.modulCloudTerdeteksiOtomatis = modules;
    baseInfo.ringkasanAdminLive = {
      bookingPendingAtauConfirmed: (db.bookings || []).filter((b: any) => b?.status === "pending" || b?.status === "confirmed").length,
      bpjsMenungguAtauProses: (db.bpjsRequests || []).filter((r: any) => r?.status === "pending" || r?.status === "proses").length,
      tukangMenungguAtauSurvei: (db.builderRequests || []).filter((r: any) => r?.status === "pending" || r?.status === "survei" || r?.status === "proses").length,
      websiteAktif: (db.websiteRequests || []).filter((r: any) => r?.status === "pending" || r?.status === "desain" || r?.status === "revisi").length,
      barangBekasAktif: (db.scrapRequests || []).filter((r: any) => r?.status === "pending" || r?.status === "survei" || r?.status === "deal").length,
      tarifVendorExcel: Array.isArray(db.vendorRates) ? db.vendorRates.length : 0,
      fiturAdminTerbaru: [
        "Upload Excel/CSV multi-vendor langsung di Pengiriman Barang -> Tarif Ongkir (otomatis rekomendasi TERMURAH & TERCEPAT)",
        "Kelola Booking & Issued cargo (BKG-xxxx -> ISS-KRM-xxxx)",
        "Kelola Jasa Pendampingan Pencairan BPJS (BPJ-xxxx -> INV-BPJ-xxxx)",
        "Kelola Jasa Tukang Bangunan & Renovasi (BGN-xxxx -> INV-BGN-xxxx)",
        "Kelola Jasa Pembuatan Website UMKM & Bisnis (WEB-xxxx -> INV-WEB-xxxx)",
        "Kelola Pembelian Barang Bekas Elektronik, Baterai & Limbah (BKS-xxxx -> INV-BKS-xxxx)",
        "Sinkronisasi Google Cloud Firestore (auto-sync saat login Google Admin)",
      ],
    };
  }

  return baseInfo;
}

app.get("/api/ai/capabilities", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const mode = req.query.mode === "admin" ? "admin" : "catalog";
  res.json({
    autoUpdated: true,
    checkedAt: new Date().toISOString(),
    knowledge: buildDynamicAssistantKnowledge(mode),
  });
});

function formatRpLocal(val: any) {
  const num = Math.round(Number(val) || 0);
  return `Rp ${num.toLocaleString("id-ID")}`;
}

function parseLeadDaysLocal(str: any) {
  const s = String(str || "");
  const nums = s.match(/\d+/g);
  if (!nums || nums.length === 0) return 999;
  return Number(nums[0]) || 999;
}

function answerLocallyFromAppData(
  questionRaw: string,
  activeMode: "admin" | "catalog",
  dynamicKnowledge: Record<string, any>,
  systemContext: any
): string {
  const db = readDb();
  const qRaw = String(questionRaw || "").trim();
  const q = qRaw.toLowerCase();
  const ctx = systemContext && typeof systemContext === "object" ? systemContext : {};
  const company = db.company || INITIAL_COMPANY;
  const addr = company.alamat || "Palanyar, Kec. Cipeucang, Kabupaten Pandeglang, Banten 14722";
  const hp = company.hp || "0856-9431-0979";
  const email = company.email || "procurement@solutionallpeople.co.id";
  const bank = company.bank || "BCA 8830192831 a/n Solution All People";

  const products: any[] = Array.isArray(ctx.produk) && ctx.produk.length > 0
    ? ctx.produk
    : Array.isArray(ctx.products) && ctx.products.length > 0
    ? ctx.products
    : Array.isArray(db.products)
    ? db.products
    : [];

  const rates: any[] = Array.isArray(ctx.tarifOngkir) && ctx.tarifOngkir.length > 0
    ? ctx.tarifOngkir
    : Array.isArray(db.shippingRates)
    ? db.shippingRates
    : [];

  const vendorRates: any[] = Array.isArray(db.vendorRates) ? db.vendorRates : [];
  const bookings: any[] = Array.isArray(db.bookings) ? db.bookings : [];
  const shipments: any[] = Array.isArray(db.shipments) ? db.shipments : [];
  const bpjsList: any[] = Array.isArray(db.bpjsRequests) ? db.bpjsRequests : [];
  const builderList: any[] = Array.isArray(db.builderRequests) ? db.builderRequests : [];
  const websiteList: any[] = Array.isArray(db.websiteRequests) ? db.websiteRequests : [];
  const scrapList: any[] = Array.isArray(db.scrapRequests) ? db.scrapRequests : [];
  const sales: any[] = Array.isArray(db.sales) ? db.sales : [];
  const customers: any[] = Array.isArray(db.customers) ? db.customers : [];
  const kriLimit = Number(ctx?.ringkasanBisnis?.batasMinimumKRI ?? db.kriLimit ?? 5) || 5;

  // 1. Cek kode spesifik (BKG-, ISS-, BPJ-, BGN-, WEB-, BKS-, INV-)
  const codeMatch = qRaw.toUpperCase().match(/\b(?:BKG|ISS|BPJ|BGN|WEB|BKS|INV)-[A-Z0-9-]+\b/);
  if (codeMatch) {
    const code = codeMatch[0];
    if (code.startsWith("BKS-")) {
      const found = scrapList.find((r: any) => String(r?.id || "").toUpperCase() === code);
      if (found) {
        return [
          `♻️ **Status Penawaran Barang Bekas: ${found.id}**`,
          `• Kategori: **${found.jenisBarang || "Elektronik Bekas"}**`,
          `• Perkiraan Berat/Jumlah: **${found.perkiraanBerat || "-"}**`,
          `• Status: **${String(found.status || "pending").toUpperCase()}**`,
          activeMode === "admin" ? `• Penjual: ${found.nama || "-"} (${found.hp || "-"}) | Lokasi: ${found.lokasi || "-"}` : "",
          activeMode === "admin" && Number(found.nilaiDeal) > 0 ? `• Nilai Deal / Beli: **${formatRpLocal(found.nilaiDeal)}**${found.invoiceId ? ` (${found.invoiceId})` : ""}` : "",
          found.catatanAdmin ? `• Catatan Admin: ${found.catatanAdmin}` : "",
        ].filter(Boolean).join("\n");
      }
      return `Kode penawaran barang bekas **${code}** belum ditemukan di data aplikasi.`;
    }
    if (code.startsWith("WEB-")) {
      const found = websiteList.find((r: any) => String(r?.id || "").toUpperCase() === code);
      if (found) {
        return [
          `🌐 **Status Pesanan Website: ${found.id}**`,
          `• Paket: **${found.paket || "Paket Website Dasar UMKM"}**`,
          `• Domain Pilihan: **${found.domainPilihan || "-"}${found.domainPilihan && !String(found.domainPilihan).includes(".") ? (found.ekstensiDomain || ".com") : ""}**`,
          `• Status: **${String(found.status || "pending").toUpperCase()}**`,
          activeMode === "admin" ? `• Pemesan: ${found.nama || "-"} (${found.hp || "-"})` : "",
          activeMode === "admin" && Number(found.biayaJasa) > 0 ? `• Biaya Paket: **${formatRpLocal(found.biayaJasa)}**${found.invoiceId ? ` (${found.invoiceId})` : ""}` : "",
          found.catatanAdmin ? `• Catatan Admin: ${found.catatanAdmin}` : "",
        ].filter(Boolean).join("\n");
      }
      return `Kode pesanan website **${code}** belum ditemukan di data aplikasi.`;
    }
    if (code.startsWith("BKG-") || code.startsWith("ISS-")) {
      const found = bookings.find(
        (b: any) =>
          String(b?.id || "").toUpperCase() === code ||
          String(b?.noIssued || "").toUpperCase() === code
      );
      if (found) {
        return [
          `📦 **Data Booking/Issued: ${found.id}**`,
          `• Status: **${String(found.status || "pending").toUpperCase()}**${found.noIssued ? ` (No. Issued: **${found.noIssued}**)` : ""}`,
          `• Jalur/Moda: **${String(found.moda || "darat").toUpperCase()}** | Rute: ${found.asal || "Tangerang Raya"} → ${found.tujuan || "-"}`,
          `• Berat Chargeable: **${found.beratChargeable || found.beratKg || 0} kg** (${found.koli || 1} koli)`,
          `• Lead Time: ${found.leadTime || "-"} (${getLeadTimeBasis(found.moda)})`,
          activeMode === "admin" ? `• Pengirim: ${found.pengirim || "-"} (${found.hp || "-"})` : "",
          activeMode === "admin" && Number(found.totalTagihan) > 0 ? `• Total Tagihan: **${formatRpLocal(found.totalTagihan)}**` : "",
        ].filter(Boolean).join("\n");
      }
      const shp = shipments.find((s: any) => String(s?.resi || s?.id || "").toUpperCase() === code);
      if (shp) {
        return [
          `🚚 **Data Pengiriman: ${shp.resi || shp.id}**`,
          `• Status: **${String(shp.status || "-").toUpperCase()}**`,
          `• Rute: ${shp.asal || "Tangerang Raya"} → ${shp.tujuan || "-"}`,
          `• Layanan/Kurir: ${shp.kurir || shp.layanan || "SOLAP Cargo"}`,
        ].join("\n");
      }
      return `Kode **${code}** belum ditemukan di data aplikasi saat ini. Pastikan penulisan kode sudah benar atau cek di menu **Cek Booking / Issued**.`;
    }
    if (code.startsWith("BPJ-")) {
      const found = bpjsList.find((r: any) => String(r?.id || "").toUpperCase() === code);
      if (found) {
        return [
          `🛡️ **Status Pengajuan BPJS: ${found.id}**`,
          `• Layanan: **${found.layanan || "Klaim JHT"}**`,
          `• Status: **${String(found.status || "pending").toUpperCase()}**`,
          activeMode === "admin" ? `• Pemohon: ${found.nama || "-"} (${found.hp || "-"})` : "",
          activeMode === "admin" && Number(found.biayaJasa) > 0 ? `• Biaya Jasa: **${formatRpLocal(found.biayaJasa)}**${found.invoiceId ? ` (${found.invoiceId})` : ""}` : "",
          found.catatanAdmin ? `• Catatan Admin: ${found.catatanAdmin}` : "",
          ``,
          `_Catatan: Layanan pendampingan administrasi independen Solution All People (bukan situs resmi BPJS). Jangan bagikan PIN, OTP, atau password._`,
        ].filter((x) => x !== undefined && x !== "").join("\n");
      }
      return `Kode pengajuan BPJS **${code}** belum ditemukan di data aplikasi.`;
    }
    if (code.startsWith("BGN-")) {
      const found = builderList.find((r: any) => String(r?.id || "").toUpperCase() === code);
      if (found) {
        return [
          `🏗️ **Status Pesanan Tukang Bangunan: ${found.id}**`,
          `• Pekerjaan: **${found.jenisPekerjaan || "Renovasi"}** (${found.sistemKerja || "-"})`,
          `• Status: **${String(found.status || "pending").toUpperCase()}**`,
          activeMode === "admin" ? `• Pemesan: ${found.nama || "-"} (${found.hp || "-"}) | Lokasi: ${found.lokasi || "-"}` : "",
          activeMode === "admin" && Number(found.biayaJasa) > 0 ? `• Biaya / RAB: **${formatRpLocal(found.biayaJasa)}**${found.invoiceId ? ` (${found.invoiceId})` : ""}` : "",
          found.catatanAdmin ? `• Catatan Admin: ${found.catatanAdmin}` : "",
        ].filter(Boolean).join("\n");
      }
      return `Kode pesanan tukang **${code}** belum ditemukan di data aplikasi.`;
    }
    if (code.startsWith("INV-")) {
      if (activeMode !== "admin") {
        return `Detail invoice **${code}** bersifat internal. Silakan hubungi tim SOLAP di WhatsApp **${hp}** dengan menyertakan nomor invoice Anda.`;
      }
      const found = sales.find((x: any) => String(x?.id || "").toUpperCase() === code);
      if (found) {
        return [
          `🧾 **Invoice ${found.id}**`,
          `• Item: ${found.nama || "-"}`,
          `• Pembeli/Klien: ${found.pembeli || "-"}`,
          `• Jenis: **${found.jenisInvoice || "pembelian"}** | Status: **${String(found.status || "pending").toUpperCase()}**`,
          `• Total Tagihan: **${formatRpLocal(found.totalTagihan || found.hargaJual)}**`,
        ].join("\n");
      }
      return `Invoice **${code}** belum ditemukan di menu **Invoice** aplikasi.`;
    }
  }

  // 2. Kalkulator Volumetrik langsung (jika user mengetik dimensi P x L x T)
  const dimMatch = q.match(/(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)/);
  if (dimMatch) {
    const p = parseFloat(dimMatch[1].replace(",", ".")) || 0;
    const l = parseFloat(dimMatch[2].replace(",", ".")) || 0;
    const t = parseFloat(dimMatch[3].replace(",", ".")) || 0;
    const vol = p * l * t;
    const m3 = (vol / 1000000).toFixed(4);
    const w4000 = Math.round((vol / 4000) * 100) / 100;
    const w5000 = Math.round((vol / 5000) * 100) / 100;
    const w6000 = Math.round((vol / 6000) * 100) / 100;
    return [
      `📐 **Hasil Hitung Volumetrik (${p} × ${l} × ${t} cm)**`,
      `• Volume kubikasi: **${m3} m³**`,
      `• Darat & Kapal Laut (÷4000): **${w4000} kg** _(lead time dari pickup / keberangkatan kapal)_`,
      `• Udara Express (÷5000): **${w5000} kg** _(lead time dari keberangkatan pesawat)_`,
      `• Udara Reguler (÷6000): **${w6000} kg** _(lead time dari keberangkatan pesawat)_`,
      `• Berat tagihan (chargeable) adalah yang **terbesar** antara berat aktual vs berat volumetrik.`,
    ].join("\n");
  }

  // 3. Rumus Volumetrik
  if (/volum|kubikas|divisor|4000|5000|6000|dimensi/.test(q)) {
    return [
      `📐 **Rumus Berat Volumetrik SOLAP**`,
      `Rumus: **Panjang × Lebar × Tinggi (cm) ÷ divisor**`,
      `• **Cargo Darat & Laut (Kapal):** ÷ **4000**`,
      `• **Cargo Udara Express:** ÷ **5000**`,
      `• **Cargo Udara Reguler / Airline:** ÷ **6000**`,
      `• Berat yang ditagihkan adalah **nilai terbesar** antara berat aktual dan berat volumetrik.`,
      `• _Tips: Ketik langsung ukuran misalnya \`100x80x60\` untuk saya hitung otomatis._`,
    ].join("\n");
  }

  // 4. Aturan Lead Time
  if (/lead\s*time|estimasi|berapa\s*lama|sampai|durasi/.test(q)) {
    return [
      `⏱️ **Aturan Perhitungan Lead Time SOLAP**`,
      `• **Cargo Darat:** Dihitung sejak **pickup** (penjemputan barang).`,
      `• **Cargo Kapal Laut:** Dihitung sejak **keberangkatan kapal**.`,
      `• **Cargo Udara:** Dihitung sejak **keberangkatan pesawat**.`,
      rates.length > 0
        ? `• Saat ini terdapat **${rates.length} rute tarif ongkir** aktif di aplikasi.`
        : `• Untuk cek estimasi rute spesifik, silakan hubungi WhatsApp **${hp}**.`,
    ].join("\n");
  }

  // 5. Alamat, Kontak, WhatsApp, Google Maps
  if (/alamat|kantor|lokasi|maps|peta|whatsapp|\bwa\b|telp|telepon|\bhp\b|email|kontak|hubungi|nomor/.test(q)) {
    return [
      `📍 **Kontak & Lokasi Resmi ${company.nama || "Solution All People (SOLAP)"}**`,
      `• Alamat: **${addr}**`,
      `• Telepon / WhatsApp: **${hp}**`,
      `• Email: **${email}**`,
      `• Peta Google Maps interaktif tersedia langsung di halaman utama website.`,
      `• Wilayah operasional cargo: **Tangerang Raya** ke seluruh Indonesia.`,
    ].join("\n");
  }

  // 6. Jasa BPJS
  if (/bpjs|jht|kpj|pencairan|klaim|pengkinian|resign|phk/.test(q)) {
    const lines = [
      `🛡️ **Jasa Pendampingan Pencairan BPJS Ketenagakerjaan**`,
      `• Layanan meliputi: **Klaim JHT (saldo < 10 juta & > 10 juta)**, **resign/PHK**, **penggabungan kartu KPJ**, dan **pengkinian data**.`,
      `• Cara daftar: Klik tombol **AJUKAN PENDAMPINGAN** pada kartu Layanan Tambahan Non-Katalog untuk mendapatkan kode **BPJ-xxxx**.`,
      `• Lacak berkas: Klik **CEK STATUS PENGAJUAN** atau ketik kode \`BPJ-xxxx\` di chat ini.`,
      `• Konsultasi cepat via WhatsApp: **${hp}**.`,
    ];
    if (activeMode === "admin") {
      const pending = bpjsList.filter((r: any) => r?.status === "pending").length;
      const proses = bpjsList.filter((r: any) => r?.status === "proses").length;
      const selesai = bpjsList.filter((r: any) => r?.status === "selesai").length;
      const bpjsInv = sales.filter((x: any) => x?.jenisInvoice === "bpjs" || /^INV-BPJ-/.test(String(x?.id || ""))).length;
      lines.push(
        `• **Data Admin Live:** Total **${bpjsList.length}** pengajuan (Menunggu: ${pending}, Proses: ${proses}, Selesai: ${selesai}) | Invoice BPJS: **${bpjsInv}** (otomatis \`INV-BPJ-xxxx\`).`
      );
    }
    lines.push(`• _Catatan keamanan: Layanan independen oleh Solution All People (bukan situs resmi BPJS). Jangan pernah membagikan PIN, OTP, atau password akun Anda._`);
    return lines.join("\n");
  }

  // 7. Jasa Tukang Bangunan
  if (/tukang|bangunan|renovasi|keramik|granit|plafon|gypsum|baja ringan|kanopi|\bcat\b|plumbing|listrik|borongan|harian|survei|rab/.test(q)) {
    const lines = [
      `🏗️ **Jasa Tukang Bangunan & Renovasi SOLAP**`,
      `• Layanan: **Bangun baru**, **renovasi rumah/ruko/gudang**, **pasang keramik & granit**, **pengecatan**, **plafon gypsum**, **baja ringan/kanopi**, **listrik & plumbing**.`,
      `• Sistem kerja fleksibel: **Harian** atau **Borongan**.`,
      `• Cara pesan: Klik **PESAN JASA TUKANG** pada kartu Layanan Tambahan Non-Katalog untuk mendapatkan kode **BGN-xxxx**.`,
      `• Lacak jadwal: Klik **CEK STATUS PESANAN** atau ketik kode \`BGN-xxxx\` di chat ini.`,
    ];
    if (activeMode === "admin") {
      const pending = builderList.filter((r: any) => r?.status === "pending").length;
      const survei = builderList.filter((r: any) => r?.status === "survei").length;
      const proses = builderList.filter((r: any) => r?.status === "proses").length;
      const selesai = builderList.filter((r: any) => r?.status === "selesai").length;
      const bgnInv = sales.filter((x: any) => x?.jenisInvoice === "tukang" || /^INV-BGN-/.test(String(x?.id || ""))).length;
      lines.push(
        `• **Data Admin Live:** Total **${builderList.length}** pesanan (Menunggu: ${pending}, Survei: ${survei}, Proses: ${proses}, Selesai: ${selesai}) | Invoice Tukang: **${bgnInv}** (otomatis \`INV-BGN-xxxx\`).`
      );
    }
    return lines.join("\n");
  }

  // 7b. Jasa Pembuatan Website
  if (/website|\bweb\b|domain|\.com|\.id|hosting|cms|landing\s*page|toko\s*online|bikin\s*web|buat\s*web|499/.test(q)) {
    const lines = [
      `🌐 **Jasa Pembuatan Website UMKM & Bisnis — Solution All**`,
      `• **Paket Website Dasar UMKM:** Cuma **Rp 499.000**`,
      `• **Bebas pilih domain \`.com\` atau \`.id\`** — GRATIS setahun`,
      `• **Hosting gratis setahun**, tanpa ribet`,
      `• **CMS anti pusing** — edit sendiri, auto bisa`,
      `• **Revisi gratis** selama digarap`,
      `• Cara pesan: Klik **PESAN WEBSITE** pada kartu Layanan Tambahan • Non-Katalog untuk mendapat kode **WEB-xxxx**, atau chat WhatsApp **${hp}**.`,
    ];
    if (activeMode === "admin") {
      const pending = websiteList.filter((r: any) => r?.status === "pending").length;
      const desain = websiteList.filter((r: any) => r?.status === "desain").length;
      const revisi = websiteList.filter((r: any) => r?.status === "revisi").length;
      const selesai = websiteList.filter((r: any) => r?.status === "selesai").length;
      const webInv = sales.filter((x: any) => x?.jenisInvoice === "website" || /^INV-WEB-/.test(String(x?.id || ""))).length;
      lines.push(
        `• **Data Admin Live:** Total **${websiteList.length}** pesanan (Menunggu: ${pending}, Desain: ${desain}, Revisi: ${revisi}, Selesai: ${selesai}) | Invoice Website: **${webInv}** (otomatis \`INV-WEB-xxxx\`).`
      );
    }
    return lines.join("\n");
  }

  // 7c. Pembelian Barang Bekas Elektronik, Baterai & Limbah
  if (/bekas|limbah|baterai|batre|\baki\b|elektronik|rongsok|scrap|e-?waste|beli\s*barang\s*bekas|jual\s*barang\s*bekas|tembaga|besi\s*tua/.test(q)) {
    const lines = [
      `♻️ **Pembelian Barang Bekas Elektronik, Baterai & Limbah — SOLAP**`,
      `• Kami menerima: **Elektronik Bekas** (PC/Laptop/Server/AC/TV), **Baterai & Aki Bekas** (Lithium/VRLA/Aki Mobil & Motor), **Kabel/Logam/Tembaga**, serta **Limbah Pabrik / Non-B3**.`,
      `• Proses mudah: Klik **TAWARKAN BARANG** pada kartu Layanan Tambahan • Non-Katalog → tim survei & jemput ke lokasi dengan kode **BKS-xxxx**.`,
      `• Lacak penawaran: Klik **CEK STATUS** atau ketik kode \`BKS-xxxx\` di chat ini.`,
      `• Konsultasi cepat & kirim foto barang via WhatsApp: **${hp}**.`,
    ];
    if (activeMode === "admin") {
      const pending = scrapList.filter((r: any) => r?.status === "pending").length;
      const survei = scrapList.filter((r: any) => r?.status === "survei").length;
      const deal = scrapList.filter((r: any) => r?.status === "deal").length;
      const selesai = scrapList.filter((r: any) => r?.status === "selesai").length;
      const bksInv = sales.filter((x: any) => x?.jenisInvoice === "bekas" || /^INV-BKS-/.test(String(x?.id || ""))).length;
      lines.push(
        `• **Data Admin Live:** Total **${scrapList.length}** penawaran (Menunggu: ${pending}, Survei: ${survei}, Deal: ${deal}, Selesai: ${selesai}) | Invoice Bekas: **${bksInv}** (otomatis \`INV-BKS-xxxx\`).`
      );
    }
    return lines.join("\n");
  }

  // 8. Invoice & Keuangan (admin detail; catalog safe)
  if (/invoice|tagihan|omzet|profit|untung|penjualan|keuangan|lunas|rekening|bank|bayar/.test(q)) {
    if (activeMode !== "admin") {
      return [
        `💳 **Informasi Pembayaran Resmi SOLAP**`,
        `• Rekening resmi: **${bank}**`,
        `• Setelah memesan produk, booking cargo, jasa BPJS, jasa tukang bangunan, atau jasa website, tim admin akan mengonfirmasi tagihan/invoice resmi melalui WhatsApp **${hp}**.`,
      ].join("\n");
    }
    const totalOmzet = sales.reduce((a: number, s: any) => a + (Number(s?.totalTagihan || s?.hargaJual) || 0), 0);
    const totalProfit = sales.reduce((a: number, s: any) => a + (Number(s?.untung) || 0), 0);
    const invLunas = sales.filter((s: any) => s?.status === "lunas").length;
    const invPending = sales.filter((s: any) => s?.status === "pending").length;
    const invProduk = sales.filter((s: any) => !s?.jenisInvoice || s?.jenisInvoice === "pembelian").length;
    const invKrm = sales.filter((s: any) => s?.jenisInvoice === "pengiriman" || /^INV-KRM-/.test(String(s?.id || ""))).length;
    const invBpjs = sales.filter((s: any) => s?.jenisInvoice === "bpjs" || /^INV-BPJ-/.test(String(s?.id || ""))).length;
    const invBgn = sales.filter((s: any) => s?.jenisInvoice === "tukang" || /^INV-BGN-/.test(String(s?.id || ""))).length;
    const invWeb = sales.filter((s: any) => s?.jenisInvoice === "website" || /^INV-WEB-/.test(String(s?.id || ""))).length;
    const invBks = sales.filter((s: any) => s?.jenisInvoice === "bekas" || /^INV-BKS-/.test(String(s?.id || ""))).length;
    return [
      `🧾 **Ringkasan Invoice & Keuangan Live (Admin)**`,
      `• Total Invoice: **${sales.length}** (Lunas: **${invLunas}**, Pending: **${invPending}**)`,
      `• Rincian per Tab: Pembelian **${invProduk}** | Pengiriman **${invKrm}** | BPJS **${invBpjs}** | Tukang **${invBgn}** | Website **${invWeb}** | Barang Bekas **${invBks}**`,
      `• Total Omzet: **${formatRpLocal(totalOmzet)}** | Estimasi Profit: **${formatRpLocal(totalProfit)}**`,
      `• _Setiap pengajuan BPJS (\`BPJ-xxxx\`), Tukang (\`BGN-xxxx\`), Website (\`WEB-xxxx\`), & Barang Bekas (\`BKS-xxxx\`) otomatis membuat invoice terkait._`,
    ].join("\n");
  }

  // 9. Booking & Issued
  if (/booking|issued|awb|surat muat|lacak|resi|pengiriman aktif/.test(q)) {
    const lines = [
      `📝 **Booking Cargo Online & Cek Issued**`,
      `• Ajukan booking lewat tombol **Booking Cargo Online** di website untuk mendapat kode **BKG-xxxx**.`,
      `• Setelah dikonfirmasi transporter, nomor issued terbit sebagai **ISS-KRM-xxxx**.`,
      `• Ketik kode \`BKG-xxxx\` atau \`ISS-KRM-xxxx\` di sini untuk cek status langsung.`,
    ];
    if (activeMode === "admin") {
      const bPend = bookings.filter((b: any) => b?.status === "pending").length;
      const bConf = bookings.filter((b: any) => b?.status === "confirmed").length;
      const bIss = bookings.filter((b: any) => b?.status === "issued").length;
      lines.push(`• **Data Admin Live:** Booking Total **${bookings.length}** (Pending: ${bPend}, Confirmed: ${bConf}, Issued: ${bIss}) | Pengiriman Aktif: **${shipments.length}**.`);
    }
    return lines.join("\n");
  }

  // 10. Tarif Ongkir, Vendor, Termurah, Tercepat
  const matchedRates = rates.filter((r: any) => {
    const dest = String(r?.tujuan || "").toLowerCase();
    const orig = String(r?.asal || "").toLowerCase();
    const mod = String(r?.jalur || r?.moda || "").toLowerCase();
    const kur = String(r?.kurir || "").toLowerCase();
    return (dest && q.includes(dest)) || (orig && orig !== "tangerang raya" && q.includes(orig)) || (kur && kur.length > 3 && q.includes(kur)) || (mod && q.includes(mod) && /ongkir|tarif|harga|biaya/.test(q));
  });
  if (/ongkir|tarif|vendor|termurah|tercepat|cargo|kirim|ekspedisi|darat|udara|laut|kapal|trucking|charter/.test(q) || matchedRates.length > 0) {
    const pool = matchedRates.length > 0 ? matchedRates : rates;
    if (pool.length === 0) {
      return [
        `🚚 **Informasi Tarif Ongkir SOLAP**`,
        `• Saat ini belum ada data tarif ongkir yang tersimpan di tabel aplikasi.`,
        `• Untuk penawaran tarif Cargo Darat, Udara, atau Laut dari **Tangerang Raya**, silakan hubungi WhatsApp **${hp}** atau gunakan formulir **Booking Cargo Online**.`,
      ].join("\n");
    }
    const lines = [
      `🚚 **Data Tarif Ongkir Live (${pool.length} rute${matchedRates.length > 0 ? " cocok" : ""})**`,
    ];
    for (const r of pool.slice(0, 6)) {
      const jalur = String(r?.jalur || r?.moda || "darat").toUpperCase();
      const harga = Number(r?.hargaPerKg || 0);
      const min = r?.minBeratKg ?? r?.minBerat ?? "-";
      const vendorTag = activeMode === "admin" && r?.vendorName ? ` [Vendor: ${r.vendorName}]` : "";
      lines.push(`• ${r.asal || "Tangerang Raya"} → **${r.tujuan || "-"}** (${jalur}): **${harga > 0 ? formatRpLocal(harga) + "/kg" : "Hubungi Admin"}**, Min ${min} kg, LT ${r.leadTime || "-"}${vendorTag}`);
    }
    if (activeMode === "admin" && vendorRates.length > 0) {
      const withPrice = vendorRates.filter((v: any) => Number(v?.hargaPerKg) > 0);
      const cheapest = withPrice.length ? withPrice.reduce((a: any, b: any) => (Number(a.hargaPerKg) <= Number(b.hargaPerKg) ? a : b)) : null;
      const fastest = vendorRates.reduce((a: any, b: any) => (parseLeadDaysLocal(a.leadTime) <= parseLeadDaysLocal(b.leadTime) ? a : b));
      if (cheapest) lines.push(`• **Rekomendasi Termurah:** ${cheapest.vendorName || cheapest.kurir || "-"} (${cheapest.asal || "-"} → ${cheapest.tujuan || "-"}) **${formatRpLocal(cheapest.hargaPerKg)}/kg**`);
      if (fastest) lines.push(`• **Rekomendasi Tercepat:** ${fastest.vendorName || fastest.kurir || "-"} (${fastest.asal || "-"} → ${fastest.tujuan || "-"}) **${fastest.leadTime || "-"}**`);
    }
    return lines.join("\n");
  }

  // 11. Produk, Katalog, Stok, KRI
  const matchedProducts = products.filter((p: any) => {
    const nm = String(p?.nama || "").toLowerCase();
    const kt = String(p?.kategori || "").toLowerCase();
    return (nm && nm.length >= 3 && (q.includes(nm) || nm.split(/\s+/).some((w: string) => w.length >= 4 && q.includes(w)))) || (kt && kt.length >= 3 && q.includes(kt));
  });
  if (/produk|katalog|stok|\bkri\b|habis|menipis|apar|helm|sepatu|palet|\bk3\b|beli|harga/.test(q) || matchedProducts.length > 0) {
    if (activeMode === "admin" && /menipis|habis|\bkri\b/.test(q)) {
      const low = products.filter((p: any) => Number(p?.stok ?? 0) <= kriLimit);
      if (low.length === 0) {
        return `✅ **Status Stok Aman (KRI)**\nTidak ada produk dengan stok ≤ **${kriLimit}** saat ini (total **${products.length}** produk).`;
      }
      return [
        `⚠️ **Peringatan Stok Menipis (≤ ${kriLimit} unit): ${low.length} produk**`,
        ...low.slice(0, 10).map((p: any) => `• **${p.nama || "-"}** — Sisa stok: **${p.stok ?? 0}** unit (Harga jual: ${formatRpLocal(p.hargaJual ?? p.harga)})`),
      ].join("\n");
    }
    const pool = matchedProducts.length > 0 ? matchedProducts : products;
    if (pool.length === 0) {
      return `Saat ini katalog produk di aplikasi belum memiliki item yang tersimpan. Silakan tambahkan produk lewat menu **Produk** (Admin) atau hubungi WhatsApp **${hp}** untuk penawaran pengadaan K3/APAR.`;
    }
    const lines = [
      `🛒 **Daftar Produk Katalog Live (${pool.length} item${matchedProducts.length > 0 ? " cocok" : ""})**`,
    ];
    for (const p of pool.slice(0, 8)) {
      const harga = p.hargaJual ?? p.harga ?? 0;
      const stokInfo = `Stok: ${p.stok ?? 0}`;
      const modalInfo = activeMode === "admin" && p.hargaModal !== undefined ? ` | Modal: ${formatRpLocal(p.hargaModal)}` : "";
      lines.push(`• **${p.nama || "-"}** (${p.kategori || "Umum"}) — **${formatRpLocal(harga)}** | ${stokInfo}${modalInfo}`);
    }
    return lines.join("\n");
  }

  // 12. Ringkasan / Statistik / Fitur / Layanan Website
  const ctxSummary = ctx?.ringkasanBisnis || {};
  if (/ringkas|statistik|dashboard|jumlah|total|status|fitur|layanan|apa saja|bisa apa|cloud|firestore|excel|csv|halo|hai|hi|selamat|bantu|menu/.test(q) || q.length < 4) {
    if (activeMode === "admin") {
      const totProduk = ctxSummary.totalProduk ?? products.length;
      const totInv = ctxSummary.totalTransaksiInvoice ?? sales.length;
      const totCust = ctxSummary.totalPelanggan ?? customers.length;
      const totShip = ctxSummary.totalPengirimanAktif ?? shipments.length;
      const totRates = ctxSummary.totalTarifOngkir ?? rates.length;
      const totVendor = ctxSummary.totalTarifVendorExcel ?? vendorRates.length;
      const totBkg = bookings.length;
      const totBpjs = bpjsList.length;
      const totBgn = builderList.length;
      return [
        `📊 **Asisten Lokal SOLAP — Ringkasan Data Live (Admin)**`,
        `• Produk Katalog: **${totProduk}** | Pelanggan: **${totCust}** | Invoice: **${totInv}**`,
        `• Tarif Ongkir: **${totRates}** | Tarif Vendor Excel: **${totVendor}** | Pengiriman Aktif: **${totShip}**`,
        `• Booking & Issued: **${totBkg}** | Jasa BPJS: **${totBpjs}** | Tukang: **${totBgn}** | Website: **${websiteList.length}** | Barang Bekas: **${scrapList.length}**`,
        ``,
        `**Contoh pertanyaan yang bisa saya jawab langsung dari data aplikasi:**`,
        `• \`cek stok menipis\` / \`daftar produk\``,
        `• \`ringkasan invoice\` / \`status bpjs\` / \`status tukang\` / \`jasa website\` / \`barang bekas\``,
        `• \`tarif ongkir\` / \`vendor termurah\` / \`100x80x60\``,
        `• Ketik kode langsung: \`BKG-xxxx\`, \`BPJ-xxxx\`, \`BGN-xxxx\`, \`WEB-xxxx\`, \`BKS-xxxx\`, atau \`INV-xxxx\``,
      ].join("\n");
    }
    const svcs = Array.isArray(dynamicKnowledge?.layananResmiTerdeteksiOtomatis)
      ? dynamicKnowledge.layananResmiTerdeteksiOtomatis
      : [];
    const svcLines = svcs.length > 0
      ? svcs.slice(0, 6).map((s: any) => `• **${s.name}**`)
      : [
          `• **Cargo Darat, Trucking & Charter** (÷4000, dari pickup)`,
          `• **Cargo Udara** (÷5000 / ÷6000, dari keberangkatan pesawat)`,
          `• **Cargo Laut / Kapal** (÷4000, dari keberangkatan kapal)`,
          `• **Booking Cargo Online & Cek Issued**`,
          `• **Kalkulator Berat Volumetrik (÷4000 / ÷5000 / ÷6000)**`,
          `• **Portofolio, Mitra Pengiriman & Klien**`,
      ];
    return [
      `👋 **Halo! Saya Asisten Lokal SOLAP (${company.nama || "Solution All People"})**`,
      `Saya menjawab langsung berdasarkan data real-time yang ada di aplikasi ini:`,
      ...svcLines,
      ``,
      `**Coba tanyakan:**`,
      `• \`rumus volumetrik\` atau ketik ukuran \`100x80x60\``,
      `• \`tarif ongkir\` / \`booking cargo\` / \`alamat & whatsapp\``,
      `• \`visi & misi\` / \`portofolio & mitra\` / \`lacak resi\``,
      `• Atau ketik kode booking/issued seperti \`BKG-xxxx\` atau \`ISS-KRM-xxxx\``,
    ].join("\n");
  }

  // Fallback lokal yang jujur & membantu
  return [
    `ℹ️ Saya berjalan dalam **mode lokal** (membaca langsung data di aplikasi SOLAP). Pertanyaan "${qRaw}" belum cocok dengan kata kunci spesifik di data saat ini.`,
    activeMode === "admin"
      ? `Silakan coba: **ringkasan**, **stok menipis**, **invoice**, **tarif ongkir**, **jasa bpjs**, **tukang bangunan**, **jasa website**, **barang bekas**, **rumus volumetrik**, **alamat**, atau ketik kode \`BKG-\` / \`BPJ-\` / \`BGN-\` / \`WEB-\` / \`BKS-\` / \`INV-\`.`
      : `Silakan coba: **layanan cargo**, **tarif ongkir**, **rumus volumetrik** (mis. \`100x80x60\`), **booking cargo**, **visi & misi**, **portofolio & mitra**, **alamat & wa**, atau ketik kode \`BKG-\` / \`ISS-\`.`,
  ].join("\n");
}

app.post("/api/ai/assistant", aiLimiter, async (req, res) => {
  try {
    const { messages, mode, systemContext } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Pesan pertanyaan tidak boleh kosong." });
    }

    const trimmedHistory = messages
      .slice(-10)
      .map((m: any) => ({
        role: m?.role === "assistant" ? "assistant" : "user",
        text: String(m?.text || "").trim().slice(0, 2000),
      }))
      .filter((m: any) => m.text.length > 0);

    if (trimmedHistory.length === 0) {
      return res.status(400).json({ error: "Pertanyaan tidak valid." });
    }

    const latestMessage = trimmedHistory[trimmedHistory.length - 1];
    const activeMode: "admin" | "catalog" = mode === "admin" ? "admin" : "catalog";
    const dynamicKnowledge = buildDynamicAssistantKnowledge(activeMode);
    const replyText = answerLocallyFromAppData(
      latestMessage.text,
      activeMode,
      dynamicKnowledge,
      systemContext
    );

    return res.json({
      reply: replyText,
      model: "solap-local-engine",
      autoUpdated: true,
    });
  } catch (err: any) {
    console.error("Local assistant error:", err);
    return res.status(500).json({
      error: "Terjadi gangguan saat membaca data aplikasi. Silakan coba lagi.",
    });
  }
});

function getPublicBaseUrl(req: express.Request) {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, "");
  const protoRaw = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim().toLowerCase();
  const proto = protoRaw === "http" ? "http" : "https";
  const hostRaw = String(req.headers["x-forwarded-host"] || req.get("host") || "").split(",")[0].trim();
  const host = /^[a-zA-Z0-9.\-:]+$/.test(hostRaw) ? hostRaw : "";
  return host ? `${proto}://${host}` : "";
}

app.get("/robots.txt", (req, res) => {
  const baseUrl = getPublicBaseUrl(req);
  const sitemapLine = baseUrl ? `Sitemap: ${baseUrl}/sitemap.xml` : `Sitemap: /sitemap.xml`;
  res.type("text/plain; charset=utf-8").send(
    [
      "User-agent: *",
      "Allow: /",
      "Disallow: /api/",
      "",
      "User-agent: GPTBot",
      "Allow: /",
      "Disallow: /api/",
      "",
      "User-agent: OAI-SearchBot",
      "Allow: /",
      "Disallow: /api/",
      "",
      "User-agent: ClaudeBot",
      "Allow: /",
      "Disallow: /api/",
      "",
      "User-agent: PerplexityBot",
      "Allow: /",
      "Disallow: /api/",
      "",
      "User-agent: Google-Extended",
      "Allow: /",
      "Disallow: /api/",
      "",
      "User-agent: Applebot-Extended",
      "Allow: /",
      "Disallow: /api/",
      "",
      sitemapLine,
    ].join("\n")
  );
});

app.get("/sitemap.xml", (req, res) => {
  const baseUrl = getPublicBaseUrl(req);
  const loc = baseUrl ? `${baseUrl}/` : "/";
  const today = new Date().toISOString().slice(0, 10);
  res.type("application/xml; charset=utf-8").send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${loc}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n`
  );
});

app.get("/llms.txt", (req, res) => {
  const candidates = [
    path.join(process.cwd(), "dist", "llms.txt"),
    path.join(process.cwd(), "prebuilt", "llms.txt"),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      return res.type("text/plain; charset=utf-8").sendFile(file);
    }
  }
  return res.status(404).type("text/plain").send("Not found");
});

app.get("/firebase-applet-config.json", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const cfgPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (!fs.existsSync(cfgPath)) {
      return res.status(404).json({ error: "Firebase config not found" });
    }
    const raw = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
    return res.json({
      projectId: String(raw.projectId || ""),
      appId: String(raw.appId || ""),
      apiKey: String(raw.apiKey || ""),
      authDomain: String(raw.authDomain || ""),
      firestoreDatabaseId: String(raw.firestoreDatabaseId || ""),
      storageBucket: String(raw.storageBucket || ""),
      messagingSenderId: String(raw.messagingSenderId || ""),
      measurementId: String(raw.measurementId || ""),
      oAuthClientId: String(raw.oAuthClientId || ""),
    });
  } catch (err) {
    console.error("Error reading firebase config:", err);
    return res.status(500).json({ error: "Failed to read Firebase config" });
  }
});

app.get("/api/maps-embed-url", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const db = readDb();
  const defaultAddress =
    (db.company && typeof db.company.alamat === "string" && db.company.alamat.trim()) ||
    "Palanyar, Kec. Cipeucang, Kabupaten Pandeglang, Banten 14722";
  const query = String(req.query.q || defaultAddress).trim().slice(0, 300);
  const encodedQuery = encodeURIComponent(query);
  const mapsLink = `https://www.google.com/maps/search/?api=1&query=${encodedQuery}`;
  const directionsLink = `https://www.google.com/maps/dir/?api=1&destination=${encodedQuery}`;
  const apiKey = (process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || "").trim();

  if (apiKey) {
    const params = new URLSearchParams({
      key: apiKey,
      q: query,
      language: "id",
      region: "ID",
      zoom: "15",
    });
    return res.json({
      address: query,
      provider: "embed_v1",
      embedUrl: `https://www.google.com/maps/embed/v1/place?${params.toString()}`,
      mapsLink,
      directionsLink,
    });
  }

  return res.json({
    address: query,
    provider: "standard_embed",
    embedUrl: `https://maps.google.com/maps?q=${encodedQuery}&t=&z=15&ie=UTF8&iwloc=&output=embed`,
    mapsLink,
    directionsLink,
  });
});

async function startServer() {
  const hasSourceEntry = fs.existsSync(path.join(process.cwd(), "src", "main.tsx"));
  if (process.env.NODE_ENV !== "production" && hasSourceEntry) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    const prebuiltPath = path.join(process.cwd(), "prebuilt");
    const staticPath = fs.existsSync(path.join(distPath, "index.html"))
      ? distPath
      : prebuiltPath;
    app.use(express.static(staticPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(staticPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
