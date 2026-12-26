import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import { GoogleGenAI } from "@google/genai";
import { createServer as createViteServer } from "vite";
import { CEO_EMAIL, optionalCeoAuth, requireCeoAuth } from "./server/auth.js";
import {
  runAuditorScanWithAi,
  runCeoOrchestrationReport,
  runExecutiveChat,
} from "./server/ai-executives.js";
import { buildCompanyMetrics } from "./server/finance-engine.js";
import {
  defaultErpConfig,
  defaultErpMaster,
  ensureErpDbContainers,
  normalizeErpConfig,
  normalizeErpMaster,
  normalizeIsoDate,
  syncEcosystemConnections,
} from "./server/erp-engine.js";
import {
  buildPackingMetadataPatch,
  buildPackingSummary,
  type PackingRateTier,
  type PackingStatus,
  type PackingType,
} from "./server/packing-engine.js";
import {
  buildMovingSummary,
  normalizeMovingRecord,
} from "./server/moving-engine.js";
import {
  buildPublicPushFeed,
  detectAndDispatchAutoPush,
  dispatchWebPush,
  getPushSubscriberStats,
  initWebPush,
  removePushSubscription,
  updateSubscriptionWatchlist,
  upsertPushSubscription,
} from "./server/push-engine.js";
import type {
  ApprovalCategory,
  AuditLogRecord,
  CeoApprovalRecord,
  ExecutiveRole,
} from "./server/types.js";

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
const INITIAL_SHIPMENTS: any[] = [];
const INITIAL_SHIPPING_RATES: any[] = [];
const INITIAL_VENDOR_RATES: any[] = [];
const INITIAL_BOOKINGS: any[] = [];
const INITIAL_BPJS_REQUESTS: any[] = [];
const INITIAL_BUILDER_REQUESTS: any[] = [];
const INITIAL_WEBSITE_REQUESTS: any[] = [];
const INITIAL_SCRAP_REQUESTS: any[] = [];

const INITIAL_COMPANY = {
  nama: "Solution All People (SOLAP)",
  slogan: "One Solution, For Everyone",
  alamat: "Palanyar, Kec. Cipeucang, Kabupaten Pandeglang, Banten 14722",
  hp: "0856-9431-0979",
  wa: "6285694310979",
  email: "procurement@solutionallpeople.co.id",
  bank: "BCA / Mandiri (Konfirmasi Admin SOLAP)",
};

function getLeadTimeBasis(moda: any): string {
  const m = String(moda || "darat").toLowerCase();
  if (m === "udara" || m === "air") return "Dihitung dari keberangkatan pesawat";
  if (m === "laut" || m === "kapal" || m === "sea") return "Dihitung dari keberangkatan kapal";
  return "Dihitung dari pickup";
}

function computeBookingWeights(
  beratRaw: any,
  pRaw: any,
  lRaw: any,
  tRaw: any,
  moda: string,
  customDiv?: any
) {
  const beratKg = Math.max(0, Number(beratRaw) || 0);
  const p = Math.max(0, Number(pRaw) || 0);
  const l = Math.max(0, Number(lRaw) || 0);
  const t = Math.max(0, Number(tRaw) || 0);
  const defaultDiv = moda === "udara" ? 6000 : 4000;
  const divNum = Number(customDiv);
  const divisor =
    Number.isFinite(divNum) && [4000, 5000, 6000].includes(divNum) ? divNum : defaultDiv;
  const volumeM3 =
    p > 0 && l > 0 && t > 0 ? Math.round(((p * l * t) / 1_000_000) * 1000) / 1000 : 0;
  const beratVolumetrik =
    p > 0 && l > 0 && t > 0 ? Math.ceil((p * l * t) / divisor) : 0;
  const beratChargeable = Math.max(beratKg, beratVolumetrik);
  return { beratKg, p, l, t, divisor, volumeM3, beratVolumetrik, beratChargeable };
}

const INITIAL_AUTH = {
  name: "CEO SOLUTION ALL PEOPLE",
  email: CEO_EMAIL,
};

function defaultUsersRoles() {
  const nowIso = new Date().toISOString();
  return [
    {
      id: "USR-CEO",
      email: CEO_EMAIL,
      name: "CEO Solution All People",
      role: "CEO",
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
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
    movingRequests: [],
    bpjsRequests: INITIAL_BPJS_REQUESTS,
    builderRequests: INITIAL_BUILDER_REQUESTS,
    websiteRequests: INITIAL_WEBSITE_REQUESTS,
    scrapRequests: INITIAL_SCRAP_REQUESTS,
    usersRoles: defaultUsersRoles(),
    transactions: [],
    expenses: [],
    receivables: [],
    liabilities: [],
    leads: [],
    quotations: [],
    orders: [],
    vendors: [],
    campaigns: [],
    operationsTasks: [],
    auditLogs: [],
    ceoApprovals: [],
    aiReports: [],
    aiConversations: [],
    erpConfig: defaultErpConfig(),
    erpMaster: defaultErpMaster(),
    erpOrders: [],
    purchases: [],
    otherIncomes: [],
    erpCosts: [],
    cashAdjustments: [],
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
      const requiredArrays: Array<[string, any[]]> = [
        ["products", INITIAL_PRODUCTS],
        ["customers", INITIAL_CUSTOMERS],
        ["sales", INITIAL_SALES],
        ["shipments", INITIAL_SHIPMENTS],
        ["shippingRates", INITIAL_SHIPPING_RATES],
        ["vendorRates", INITIAL_VENDOR_RATES],
        ["bookings", INITIAL_BOOKINGS],
        ["movingRequests", []],
        ["bpjsRequests", INITIAL_BPJS_REQUESTS],
        ["builderRequests", INITIAL_BUILDER_REQUESTS],
        ["websiteRequests", INITIAL_WEBSITE_REQUESTS],
        ["scrapRequests", INITIAL_SCRAP_REQUESTS],
        ["usersRoles", defaultUsersRoles()],
        ["transactions", []],
        ["expenses", []],
        ["receivables", []],
        ["liabilities", []],
        ["leads", []],
        ["quotations", []],
        ["orders", []],
        ["vendors", []],
        ["campaigns", []],
        ["operationsTasks", []],
        ["auditLogs", []],
        ["ceoApprovals", []],
        ["aiReports", []],
        ["aiConversations", []],
      ];
      for (const [k, defVal] of requiredArrays) {
        if (!Array.isArray(parsed[k])) {
          parsed[k] = defVal;
          changed = true;
        }
      }
      if (!parsed.usersRoles.some((u: any) => String(u?.email || "").toLowerCase() === CEO_EMAIL)) {
        parsed.usersRoles = [...defaultUsersRoles(), ...parsed.usersRoles];
        changed = true;
      }
      if (parsed.auth && "pass" in parsed.auth) {
        parsed.auth = { name: String(parsed.auth.name || "CEO SOLUTION ALL PEOPLE"), email: CEO_EMAIL };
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
      const erpInitChanged = ensureErpDbContainers(parsed);
      const synced = syncEcosystemConnections(parsed);
      if (changed || erpInitChanged || synced) {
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
    "movingRequests",
    "bpjsRequests",
    "builderRequests",
    "websiteRequests",
    "scrapRequests",
    "erpOrders",
    "purchases",
    "otherIncomes",
    "erpCosts",
    "cashAdjustments",
  ];
  for (const key of arrayKeys) {
    if (key in body) {
      if (!Array.isArray(body[key]) || body[key].length > MAX_ITEMS) return null;
      patch[key] = body[key];
    }
  }
  if ("erpConfig" in body) {
    if (!body.erpConfig || typeof body.erpConfig !== "object" || Array.isArray(body.erpConfig) || hasBadKey(body.erpConfig)) return null;
    patch.erpConfig = normalizeErpConfig(body.erpConfig);
  }
  if ("erpMaster" in body) {
    if (!body.erpMaster || typeof body.erpMaster !== "object" || Array.isArray(body.erpMaster) || hasBadKey(body.erpMaster)) return null;
    patch.erpMaster = normalizeErpMaster(body.erpMaster);
  }
  if ("chats" in body) {
    if (!body.chats || typeof body.chats !== "object" || Array.isArray(body.chats) || hasBadKey(body.chats)) return null;
    patch.chats = body.chats;
  }
  if ("auth" in body) {
    if (!body.auth || typeof body.auth !== "object" || Array.isArray(body.auth) || hasBadKey(body.auth)) return null;
    patch.auth = {
      name: stripCtrl(String(body.auth.name || "CEO SOLUTION ALL PEOPLE"), 80) || "CEO SOLUTION ALL PEOPLE",
      email: CEO_EMAIL,
    };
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

function sanitizeDbForResponse(db: Record<string, any>, isCeo: boolean) {
  if (isCeo) {
    const clone = { ...db };
    clone.auth = { name: String(db.auth?.name || "CEO SOLUTION ALL PEOPLE"), email: CEO_EMAIL };
    return clone;
  }
  // Public storefront receives ONLY public Cargo config & rates (zero private PII/financials)
  return {
    products: [],
    shippingRates: Array.isArray(db.shippingRates) ? db.shippingRates : [],
    company: db.company || INITIAL_COMPANY,
    promoBanner: db.promoBanner || null,
    showcase: db.showcase || null,
    ftlConfig: db.ftlConfig || null,
    kpiTarget: 100,
    kriLimit: 5,
    updatedAt: db.updatedAt || new Date().toISOString(),
  };
}

// Routes
app.get("/api/store-data", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const ceo = await optionalCeoAuth(req);
  const db = readDb();
  res.json(sanitizeDbForResponse(db, Boolean(ceo)));
});

app.post("/api/store-data", verifySameOrigin, requireCeoAuth, (req, res) => {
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
  ensureErpDbContainers(newDb);
  syncEcosystemConnections(newDb);
  writeDb(newDb);
  detectAndDispatchAutoPush(currentDb, newDb);
  res.json({ success: true, db: sanitizeDbForResponse(newDb, true) });
});

app.post("/api/products", verifySameOrigin, requireCeoAuth, (req, res) => {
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

app.post("/api/reset-data", verifySameOrigin, requireCeoAuth, (req, res) => {
  const defaultDb = getInitialDb();
  writeDb(defaultDb);
  res.json({ success: true, db: sanitizeDbForResponse(defaultDb, true) });
});

// Public LTL/FTL resi tracking endpoint (zero PII returned)
app.get("/api/shipments/track/:code", trackLimiter, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const code = String(req.params.code || "").trim().toUpperCase();
  if (!code) {
    return res.status(400).json({ error: "Nomor resi atau kode tracking wajib diisi." });
  }
  const db = readDb();
  const shipments = Array.isArray(db.shipments) ? db.shipments : [];
  const foundShipment = shipments.find(
    (s: any) =>
      String(s?.noResi || "").toUpperCase() === code ||
      String(s?.resi || "").toUpperCase() === code ||
      String(s?.id || "").toUpperCase() === code ||
      String(s?.bookingId || "").toUpperCase() === code ||
      String(s?.noIssued || "").toUpperCase() === code
  );
  const bookings = Array.isArray(db.bookings) ? db.bookings : [];
  const foundBooking = bookings.find(
    (b: any) =>
      String(b?.id || "").toUpperCase() === code ||
      String(b?.noIssued || "").toUpperCase() === code ||
      String(b?.shipmentId || "").toUpperCase() === code
  );
  if (!foundShipment && !foundBooking) {
    return res.status(404).json({ error: `Resi atau Booking "${code}" tidak ditemukan.` });
  }
  return res.json({
    success: true,
    shipment: foundShipment
      ? {
          id: foundShipment.id,
          noResi: foundShipment.noResi || foundShipment.resi || foundShipment.id,
          status: foundShipment.status || "diproses",
          tipeMuatan: foundShipment.tipeMuatan || foundBooking?.tipeMuatan || "ltl",
          armadaFtlNama: foundShipment.armadaFtlNama || foundBooking?.armadaFtlNama || "",
          asal: foundShipment.asal || foundBooking?.asal || "Tangerang Raya",
          tujuan: foundShipment.tujuan || foundBooking?.tujuan || "-",
          kurir: foundShipment.kurir || foundShipment.transporter || "SOLAP Cargo",
          estimasiTiba: foundShipment.estimasiTiba || foundBooking?.estimasiTiba || "-",
          catatan: foundShipment.catatan || foundShipment.posisiTerakhir || "",
          milestones: Array.isArray(foundShipment.milestones)
            ? foundShipment.milestones
            : Array.isArray(foundBooking?.milestones)
            ? foundBooking.milestones
            : [],
          updatedAt: foundShipment.updatedAt || "",
        }
      : null,
    booking: foundBooking
      ? {
          id: foundBooking.id,
          noIssued: foundBooking.noIssued || "",
          status: foundBooking.status,
          moda: foundBooking.moda,
          tipeMuatan: foundBooking.tipeMuatan || "ltl",
          armadaFtlNama: foundBooking.armadaFtlNama || "",
          asal: foundBooking.asal,
          tujuan: foundBooking.tujuan,
          beratChargeable: foundBooking.beratChargeable,
          volumeM3: foundBooking.volumeM3 || 0,
          estimasiTiba: foundBooking.estimasiTiba || "",
          leadTime: foundBooking.leadTime || "",
          shipmentId: foundBooking.shipmentId || "",
          milestones: Array.isArray(foundBooking.milestones) ? foundBooking.milestones : [],
        }
      : null,
  });
});

// ================= WEB PUSH NOTIFICATIONS & AUTO FEED =================
app.get("/api/push/vapid-public-key", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const publicKey = initWebPush();
  return res.json({ enabled: Boolean(publicKey), publicKey });
});

app.post("/api/push/subscribe", submitLimiter, (req, res) => {
  const result = upsertPushSubscription(req.body || {});
  if (!result.ok) {
    return res.status(400).json({ error: result.error || "Gagal menyimpan langganan notifikasi." });
  }
  return res.json({ success: true, totalSubscribers: result.count || 0 });
});

app.post("/api/push/unsubscribe", (req, res) => {
  removePushSubscription(req.body?.endpoint);
  return res.json({ success: true });
});

app.post("/api/push/watchlist", trackLimiter, (req, res) => {
  const ok = updateSubscriptionWatchlist(
    req.body?.endpoint,
    req.body?.watchedCodes,
    req.body?.topics
  );
  return res.json({ success: true, updated: ok });
});

app.get("/api/push/feed", trackLimiter, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const rawCodes = String(req.query.codes || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const db = readDb();
  return res.json(buildPublicPushFeed(db, rawCodes));
});

app.get("/api/company/push/stats", requireCeoAuth, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.json(getPushSubscriberStats());
});

app.post("/api/company/push/broadcast", verifySameOrigin, requireCeoAuth, async (req, res) => {
  const title = stripCtrl(req.body?.title || "Info Resmi SOLAP Cargo", 100);
  const body = stripCtrl(req.body?.body || "", 260);
  const kind = req.body?.kind === "promo" ? "promo" : "broadcast";
  if (!body) {
    return res.status(400).json({ error: "Isi pesan notifikasi wajib diisi." });
  }
  const db = readDb();
  const list = Array.isArray(db.pushAnnouncements) ? db.pushAnnouncements : [];
  const item = {
    id: `NTF-${Date.now()}`,
    kind,
    title,
    body,
    createdAt: new Date().toISOString(),
  };
  db.pushAnnouncements = [item, ...list].slice(0, 15);
  db.updatedAt = item.createdAt;
  writeDb(db);

  const stats = await dispatchWebPush(
    (s) => (kind === "promo" ? s.topics?.promo !== false : true),
    {
      kind,
      title,
      body,
      url: kind === "promo" ? "/?tab=promo" : "/",
      tag: `solap-broadcast-${item.id}`,
    }
  );
  return res.json({ success: true, item, ...stats });
});

// ================= SOLAP AI COMPANY ROUTES (CEO AUTH REQUIRED) =================

function appendAudit(
  db: Record<string, any>,
  entry: Omit<AuditLogRecord, "id" | "timestamp">
) {
  const log: AuditLogRecord = {
    id: `LOG-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  const existing = Array.isArray(db.auditLogs) ? db.auditLogs : [];
  db.auditLogs = [log, ...existing].slice(0, 1000);
  return log;
}

const EDITABLE_COLLECTIONS = new Set([
  "usersRoles",
  "customers",
  "transactions",
  "expenses",
  "receivables",
  "liabilities",
  "leads",
  "quotations",
  "orders",
  "vendors",
  "campaigns",
  "operationsTasks",
  "erpOrders",
  "purchases",
  "otherIncomes",
  "erpCosts",
  "cashAdjustments",
]);

app.get("/api/company/state", requireCeoAuth, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const db = readDb();
  const metrics = buildCompanyMetrics(db);
  return res.json({
    db: sanitizeDbForResponse(db, true),
    metrics,
    packingSummary: buildPackingSummary(db),
    movingSummary: buildMovingSummary(db),
    ceoUser: (req as any).ceoUser,
  });
});

app.get("/api/company/metrics", requireCeoAuth, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const db = readDb();
  return res.json(buildCompanyMetrics(db));
});

app.post("/api/company/records/:collection", verifySameOrigin, requireCeoAuth, (req, res) => {
  const col = String(req.params.collection || "");
  if (!EDITABLE_COLLECTIONS.has(col)) {
    return res.status(400).json({ error: "Koleksi modul bisnis tidak valid." });
  }
  const body = req.body || {};
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({ error: "Payload data tidak valid." });
  }
  const db = readDb();
  const ceo = (req as any).ceoUser;
  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);
  const idPrefixMap: Record<string, string> = {
    usersRoles: "USR",
    customers: "CUST",
    transactions: "TRX",
    expenses: "EXP",
    receivables: "AR",
    liabilities: "AP",
    leads: "LED",
    quotations: "QUO",
    orders: "ORD",
    vendors: "VND",
    campaigns: "CMP",
    operationsTasks: "OPS",
    erpOrders: "SLP",
    purchases: "PUR",
    otherIncomes: "INC",
    erpCosts: "C",
    cashAdjustments: "CF",
  };
  const id = `${idPrefixMap[col] || "REC"}-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`;
  let record: Record<string, any> = { id, createdAt: nowIso, updatedAt: nowIso };
  let createdApproval: CeoApprovalRecord | null = null;

  if (col === "transactions") {
    const tType = body.type === "expense" || body.type === "transfer" ? body.type : "income";
    const amount = clampMoney(body.amount, 0);
    const pStatus = body.paymentStatus === "paid" || body.paymentStatus === "partial" ? body.paymentStatus : "unpaid";
    const description = stripCtrl(body.description, 240);
    if (!description || amount <= 0) {
      return res.status(400).json({ error: "Deskripsi dan nominal transaksi (> 0) wajib diisi." });
    }
    const needsCeoGate = tType === "transfer" || (tType === "expense" && pStatus === "paid");
    record = {
      ...record,
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || "")) ? String(body.date) : todayStr,
      type: tType,
      category: stripCtrl(body.category || "Cargo Operations", 80),
      description,
      amount,
      paymentStatus: needsCeoGate ? "unpaid" : pStatus,
      paidAmount: needsCeoGate ? 0 : pStatus === "paid" ? amount : clampMoney(body.paidAmount, 0, amount),
      supportingEvidence: stripCtrl(body.supportingEvidence, 160),
      responsiblePerson: stripCtrl(body.responsiblePerson || ceo.name, 100),
      refId: stripCtrl(body.refId, 60),
      sourceModule: stripCtrl(body.sourceModule || "Finance Management", 80),
    };
    if (needsCeoGate) {
      createdApproval = {
        id: `APR-${Date.now()}`,
        category: "transfer_payment",
        title: `Persetujuan Pembayaran/Transfer: ${description}`,
        requestedBy: record.responsiblePerson,
        amount,
        problem: "Pembayaran keluar / transfer bank memerlukan otorisasi CEO sesuai Master Skill 2.0.",
        verifiedFacts: `Transaksi ${record.id} (${tType}) sebesar Rp ${amount.toLocaleString("id-ID")}, bukti: ${record.supportingEvidence || "Belum dilampirkan"}.`,
        assumptions: "Saldo kas mencukupi sesuai Available Cash di Dashboard CEO.",
        financialImpact: `Pengurangan Available Cash sebesar Rp ${amount.toLocaleString("id-ID")}.`,
        risks: record.supportingEvidence ? "Risiko normal operasional." : "Bukti dukung belum lengkap.",
        recommendedAction: "Verifikasi bukti dukung lalu klik Setujui untuk melepaskan pembayaran.",
        targetModule: "transactions",
        targetEntityId: record.id,
        payload: { desiredPaymentStatus: pStatus, desiredPaidAmount: amount },
        status: "pending",
        createdAt: nowIso,
      };
    }
  } else if (col === "expenses") {
    const amount = clampMoney(body.amount, 0);
    const description = stripCtrl(body.description, 240);
    if (!description || amount <= 0) {
      return res.status(400).json({ error: "Deskripsi dan nominal biaya (> 0) wajib diisi." });
    }
    const cat = ["fixed", "variable", "cogs", "vendor", "marketing", "admin"].includes(String(body.category))
      ? String(body.category)
      : "variable";
    const wantPaidNow = body.paymentStatus === "paid";
    record = {
      ...record,
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || "")) ? String(body.date) : todayStr,
      category: cat,
      description,
      vendorId: stripCtrl(body.vendorId, 60),
      vendorName: stripCtrl(body.vendorName, 120),
      amount,
      paymentStatus: "unpaid",
      paidAmount: 0,
      evidenceRef: stripCtrl(body.evidenceRef, 160),
      approvedByCeo: false,
      approvalId: "",
      responsiblePerson: stripCtrl(body.responsiblePerson || ceo.name, 100),
    };
    if (wantPaidNow || body.requestApproval === true) {
      const aprId = `APR-${Date.now()}`;
      record.approvalId = aprId;
      createdApproval = {
        id: aprId,
        category: "transfer_payment",
        title: `Persetujuan Pembayaran Biaya: ${description}`,
        requestedBy: record.responsiblePerson,
        amount,
        problem: "Pembayaran biaya memerlukan persetujuan CEO sebelum kas keluar dicatat lunas.",
        verifiedFacts: `Biaya ${record.id} kategori ${cat} nominal Rp ${amount.toLocaleString("id-ID")} (Vendor: ${record.vendorName || "-"}).`,
        assumptions: "Tagihan sesuai kesepakatan operasional SOLAP.",
        financialImpact: `Menambah Total Expenses & mengurangi kas sebesar Rp ${amount.toLocaleString("id-ID")}.`,
        risks: record.evidenceRef ? "Bukti tersedia." : "Belum ada nomor kwitansi/bukti.",
        recommendedAction: "Setujui di Approval Center untuk mencatat pembayaran & transaksi keluar.",
        targetModule: "expenses",
        targetEntityId: record.id,
        status: "pending",
        createdAt: nowIso,
      };
    }
  } else if (col === "receivables") {
    const customerName = stripCtrl(body.customerName, 140);
    const amount = clampMoney(body.amount, 0);
    if (!customerName || amount <= 0) {
      return res.status(400).json({ error: "Nama pelanggan dan nominal piutang (> 0) wajib diisi." });
    }
    const paidAmount = clampMoney(body.paidAmount, 0, amount);
    const balance = Math.max(0, amount - paidAmount);
    record = {
      ...record,
      customerName,
      invoiceId: stripCtrl(body.invoiceId, 60),
      bookingId: stripCtrl(body.bookingId, 60),
      amount,
      paidAmount,
      balance,
      dueDate: stripCtrl(body.dueDate || todayStr, 20),
      status: balance === 0 ? "paid" : paidAmount > 0 ? "partial" : body.status === "overdue" ? "overdue" : "open",
      notes: stripCtrl(body.notes, 300),
    };
  } else if (col === "liabilities") {
    const vendorName = stripCtrl(body.vendorName, 140);
    const amount = clampMoney(body.amount, 0);
    if (!vendorName || amount <= 0) {
      return res.status(400).json({ error: "Nama vendor dan nominal liabilitas (> 0) wajib diisi." });
    }
    const paidAmount = clampMoney(body.paidAmount, 0, amount);
    const balance = Math.max(0, amount - paidAmount);
    record = {
      ...record,
      vendorName,
      category: stripCtrl(body.category || "Vendor Cargo", 80),
      description: stripCtrl(body.description || "Kewajiban pembayaran vendor", 200),
      amount,
      paidAmount,
      balance,
      dueDate: stripCtrl(body.dueDate || todayStr, 20),
      status: balance === 0 ? "paid" : paidAmount > 0 ? "partial" : body.status === "overdue" ? "overdue" : "open",
    };
  } else if (col === "leads") {
    const customerName = stripCtrl(body.customerName, 140);
    const contact = stripCtrl(body.contact, 80);
    const serviceRequirement = stripCtrl(body.serviceRequirement, 200);
    if (!customerName || !contact || !serviceRequirement) {
      return res.status(400).json({ error: "Nama pelanggan, kontak, dan kebutuhan layanan wajib diisi." });
    }
    const validStages = ["NEW LEAD", "CONTACTED", "QUALIFIED", "QUOTATION", "NEGOTIATION", "WON", "LOST"];
    const stage = validStages.includes(String(body.stage || "").toUpperCase())
      ? String(body.stage).toUpperCase()
      : "NEW LEAD";
    record = {
      ...record,
      customerName,
      companyName: stripCtrl(body.companyName, 140),
      contact,
      serviceRequirement,
      estimatedValue: clampMoney(body.estimatedValue, 0),
      followUpDate: stripCtrl(body.followUpDate || todayStr, 20),
      stage,
      campaignId: stripCtrl(body.campaignId, 60),
      notes: stripCtrl(body.notes, 400),
      responsiblePerson: stripCtrl(body.responsiblePerson || "AI SALES", 100),
    };
  } else if (col === "quotations") {
    const customerName = stripCtrl(body.customerName, 140);
    const origin = stripCtrl(body.origin || "Tangerang Raya", 120);
    const destination = stripCtrl(body.destination, 120);
    if (!customerName || !destination) {
      return res.status(400).json({ error: "Nama pelanggan dan tujuan pengiriman wajib diisi." });
    }
    const vendorCost = clampMoney(body.vendorCost, 0);
    const sellingPrice = clampMoney(body.sellingPrice, 0);
    record = {
      ...record,
      leadId: stripCtrl(body.leadId, 60),
      customerName,
      origin,
      destination,
      mode: stripCtrl(body.mode || "Darat LTL", 60),
      weightOrFleet: stripCtrl(body.weightOrFleet, 80),
      vendorCost,
      sellingPrice,
      estimatedMargin: sellingPrice - vendorCost,
      validUntil: stripCtrl(body.validUntil || todayStr, 20),
      status: ["draft", "sent", "accepted", "rejected"].includes(String(body.status)) ? String(body.status) : "draft",
      createdByAi: Boolean(body.createdByAi),
      notes: stripCtrl(body.notes, 400),
    };
  } else if (col === "orders") {
    const customerName = stripCtrl(body.customerName, 140);
    const amount = clampMoney(body.amount, 0);
    if (!customerName || amount <= 0) {
      return res.status(400).json({ error: "Nama pelanggan dan nominal order (> 0) wajib diisi." });
    }
    const vendorCost = clampMoney(body.vendorCost, 0);
    record = {
      ...record,
      quotationId: stripCtrl(body.quotationId, 60),
      bookingId: stripCtrl(body.bookingId, 60),
      invoiceId: stripCtrl(body.invoiceId, 60),
      customerName,
      description: stripCtrl(body.description || "Order Cargo SOLAP", 240),
      amount,
      vendorCost,
      grossMargin: amount - vendorCost,
      status: ["confirmed", "in_progress", "completed", "cancelled"].includes(String(body.status))
        ? String(body.status)
        : "confirmed",
      orderDate: stripCtrl(body.orderDate || todayStr, 20),
    };
  } else if (col === "vendors") {
    const name = stripCtrl(body.name, 140);
    if (!name) {
      return res.status(400).json({ error: "Nama vendor/transporter wajib diisi." });
    }
    record = {
      ...record,
      name,
      serviceType: stripCtrl(body.serviceType || "Cargo Darat / FTL", 100),
      routes: stripCtrl(body.routes, 240),
      contact: stripCtrl(body.contact, 80),
      pic: stripCtrl(body.pic, 100),
      paymentTerms: stripCtrl(body.paymentTerms || "COD / Tempo", 80),
      rating: Math.min(5, Math.max(1, Number(body.rating) || 5)),
      status: body.status === "inactive" ? "inactive" : "active",
      notes: stripCtrl(body.notes, 300),
    };
  } else if (col === "campaigns") {
    const name = stripCtrl(body.name, 140);
    const channel = stripCtrl(body.channel || "Organik / WhatsApp", 80);
    if (!name) {
      return res.status(400).json({ error: "Nama kampanye wajib diisi." });
    }
    const budget = clampMoney(body.budget, 0);
    const isPaidAd = Boolean(body.isPaidAd) || (/ads|iklan|meta|google|tiktok/i.test(channel) && budget > 0);
    const wantActive = body.status === "active";
    record = {
      ...record,
      name,
      channel,
      budget,
      spent: clampMoney(body.spent, 0),
      leadsCount: Math.max(0, Math.round(Number(body.leadsCount) || 0)),
      qualifiedLeadsCount: Math.max(0, Math.round(Number(body.qualifiedLeadsCount) || 0)),
      ordersCount: Math.max(0, Math.round(Number(body.ordersCount) || 0)),
      attributedRevenue: clampMoney(body.attributedRevenue, 0),
      status: isPaidAd ? "pending_approval" : wantActive ? "active" : "draft",
      paidAdApprovalId: "",
      startDate: stripCtrl(body.startDate || todayStr, 20),
      endDate: stripCtrl(body.endDate, 20),
      notes: stripCtrl(body.notes, 300),
    };
    if (isPaidAd) {
      const aprId = `APR-${Date.now()}`;
      record.paidAdApprovalId = aprId;
      createdApproval = {
        id: aprId,
        category: "paid_ad",
        title: `Persetujuan Iklan Berbayar: ${name}`,
        requestedBy: "AI CMO",
        amount: budget,
        problem: "Publikasi iklan berbayar memerlukan persetujuan CEO sesuai Master Skill 2.0.",
        verifiedFacts: `Kampanye ${name} via ${channel} dengan anggaran Rp ${budget.toLocaleString("id-ID")}.`,
        assumptions: "Target akuisisi pelanggan cargo (LTL/FTL) dengan atribusi lead terukur.",
        financialImpact: `Komitmen anggaran marketing maksimal Rp ${budget.toLocaleString("id-ID")}.`,
        risks: "Risiko pembakaran anggaran jika CAC melebihi margin order.",
        recommendedAction: "Setujui kampanye bila target pasar dan materi promosi sudah diverifikasi.",
        targetModule: "campaigns",
        targetEntityId: record.id,
        status: "pending",
        createdAt: nowIso,
      };
    }
  } else if (col === "operationsTasks") {
    const title = stripCtrl(body.title, 160);
    if (!title) {
      return res.status(400).json({ error: "Judul tugas operasional wajib diisi." });
    }
    record = {
      ...record,
      title,
      sopRef: stripCtrl(body.sopRef, 80),
      assignee: stripCtrl(body.assignee || "Tim Operasional", 100),
      priority: ["low", "medium", "high", "critical"].includes(String(body.priority))
        ? String(body.priority)
        : "medium",
      status: ["todo", "in_progress", "blocked", "done"].includes(String(body.status))
        ? String(body.status)
        : "todo",
      dueDate: stripCtrl(body.dueDate || todayStr, 20),
      notes: stripCtrl(body.notes, 400),
    };
  } else if (col === "usersRoles") {
    const email = stripCtrl(body.email, 120).toLowerCase();
    const name = stripCtrl(body.name, 120);
    if (!email || !name) {
      return res.status(400).json({ error: "Email dan nama pengguna wajib diisi." });
    }
    record = {
      ...record,
      email,
      name,
      role: ["CEO", "ADMIN", "OPERATOR", "AUDITOR"].includes(String(body.role)) ? String(body.role) : "OPERATOR",
      active: body.active !== false,
    };
  } else if (col === "customers") {
    const nama = stripCtrl(body.nama || body.name, 140);
    if (!nama) {
      return res.status(400).json({ error: "Nama customer wajib diisi." });
    }
    const hp = stripCtrl(body.hp || body.phone, 40);
    const alamat = stripCtrl(body.alamat || body.address, 300);
    const kota = stripCtrl(body.kota || body.tujuan, 120);
    const totalOrders = Math.max(0, Math.round(Number(body.totalOrders ?? body.orderCount) || 0));
    const totalRevenue = clampMoney(body.totalRevenue ?? body.totalSpend, 0);
    record = {
      ...record,
      nama,
      name: nama,
      perusahaan: stripCtrl(body.perusahaan || body.companyName, 140),
      hp,
      phone: hp,
      email: stripCtrl(body.email, 120),
      alamat,
      address: alamat,
      kota,
      tujuan: kota,
      segmen: stripCtrl(body.segmen || "UMKM / Umum", 80),
      sumber: stripCtrl(body.sumber || "Input Manual CRM", 80),
      pic: stripCtrl(body.pic, 100),
      npwp: stripCtrl(body.npwp, 60),
      catatan: stripCtrl(body.catatan, 400),
      status: ["active", "prospek", "vip", "inactive"].includes(String(body.status)) ? String(body.status) : "active",
      totalOrders,
      orderCount: totalOrders,
      totalRevenue,
      totalSpend: totalRevenue,
      lastOrderDate: stripCtrl(body.lastOrderDate, 20),
      autoSyncedFrom: stripCtrl(body.autoSyncedFrom || "CRM Manual", 120),
    };
  } else if (col === "erpOrders") {
    ensureErpDbContainers(db);
    let orderId = stripCtrl(body.id, 60).replace(/[^a-zA-Z0-9_-]/g, "");
    if (!orderId) {
      orderId = `SLP-${Date.now().toString().slice(-5)}`;
    }
    const existingList = Array.isArray(db.erpOrders) ? db.erpOrders : [];
    if (existingList.some((x: any) => x?.id === orderId)) {
      const base = orderId;
      let n = 2;
      while (existingList.some((x: any) => x?.id === `${base}-${n}`)) n++;
      orderId = `${base}-${n}`;
    }
    const date = normalizeIsoDate(body.date, todayStr);
    const gross = clampMoney(body.gross, 0);
    const pass = clampMoney(body.pass, 0);
    const dp = clampMoney(body.dp, 0);
    const fee = clampMoney(body.fee, 0);
    const taxPct = Math.max(0, Math.min(100, Number(body.taxPct) || 0));
    const taxAmt = Math.round(gross * (taxPct / 100));
    record = {
      ...record,
      id: orderId,
      date,
      pillar: stripCtrl(body.pillar || "-", 80) || "-",
      region: stripCtrl(body.region || "-", 120) || "-",
      client: stripCtrl(body.client || "-", 140) || "-",
      inv: stripCtrl(body.inv || "-", 80) || "-",
      acc: stripCtrl(body.acc || "-", 80) || "-",
      note: stripCtrl(body.note || "-", 300) || "-",
      taxPct,
      taxAmt,
      gross,
      pass,
      dp,
      fee,
      status: stripCtrl(body.status || "DELIVERED", 40) || "DELIVERED",
      bast: body.bast === true || body.bast === "true",
      hold: body.hold === true || body.hold === "true",
      sourceType: "manual",
    };
    const yr = Number(date.split("-")[0]);
    if (!db.erpConfig.allYearsMode && Number.isFinite(yr) && yr >= 2000 && db.erpConfig.fiscalYear !== yr) {
      db.erpConfig.fiscalYear = yr;
    }
  } else if (col === "purchases") {
    ensureErpDbContainers(db);
    const amt = clampMoney(body.amt, 0);
    if (amt <= 0) {
      return res.status(400).json({ error: "Nominal pembelian / jasa (> 0) wajib diisi." });
    }
    const date = normalizeIsoDate(body.date, todayStr);
    record = {
      ...record,
      date,
      kind: String(body.kind || "").toUpperCase() === "JASA" ? "JASA" : "BARANG",
      pillar: stripCtrl(body.pillar || "-", 80) || "-",
      vendor: stripCtrl(body.vendor || "-", 140) || "-",
      ref: stripCtrl(body.ref || "-", 80) || "-",
      acc: stripCtrl(body.acc || "-", 80) || "-",
      amt,
      paid: body.paid === true || body.paid === "true",
      note: stripCtrl(body.note || "-", 300) || "-",
    };
    const yr = Number(date.split("-")[0]);
    if (!db.erpConfig.allYearsMode && Number.isFinite(yr) && yr >= 2000 && db.erpConfig.fiscalYear !== yr) {
      db.erpConfig.fiscalYear = yr;
    }
  } else if (col === "otherIncomes") {
    ensureErpDbContainers(db);
    const amt = clampMoney(body.amt, 0);
    if (amt <= 0) {
      return res.status(400).json({ error: "Nominal pendapatan lain (> 0) wajib diisi." });
    }
    const date = normalizeIsoDate(body.date, todayStr);
    record = {
      ...record,
      date,
      cat: stripCtrl(body.cat || "LAINNYA", 80) || "LAINNYA",
      amt,
      cash: body.cash !== false && body.cash !== "false",
      note: stripCtrl(body.note || "-", 300) || "-",
    };
    const yr = Number(date.split("-")[0]);
    if (!db.erpConfig.allYearsMode && Number.isFinite(yr) && yr >= 2000 && db.erpConfig.fiscalYear !== yr) {
      db.erpConfig.fiscalYear = yr;
    }
  } else if (col === "erpCosts") {
    ensureErpDbContainers(db);
    const amt = clampMoney(body.amt, 0);
    if (amt <= 0) {
      return res.status(400).json({ error: "Nominal biaya Cost Ledger (> 0) wajib diisi." });
    }
    const date = normalizeIsoDate(body.date, todayStr);
    record = {
      ...record,
      date,
      cat: stripCtrl(body.cat || "BIAYA_JALAN_RUTIN", 80) || "BIAYA_JALAN_RUTIN",
      amt,
      note: stripCtrl(body.note || "-", 300) || "-",
    };
  } else if (col === "cashAdjustments") {
    ensureErpDbContainers(db);
    const amt = clampMoney(body.amt, 0);
    if (amt <= 0) {
      return res.status(400).json({ error: "Nominal penyesuaian kas (> 0) wajib diisi." });
    }
    const date = normalizeIsoDate(body.date, todayStr);
    record = {
      ...record,
      date,
      ref: stripCtrl(body.ref || "KAS-ADJ", 80) || "KAS-ADJ",
      type: String(body.type || "").toUpperCase() === "OUT" ? "OUT" : "IN",
      amt,
      note: stripCtrl(body.note || "-", 300) || "-",
    };
    const yr = Number(date.split("-")[0]);
    if (!db.erpConfig.allYearsMode && Number.isFinite(yr) && yr >= 2000 && db.erpConfig.fiscalYear !== yr) {
      db.erpConfig.fiscalYear = yr;
    }
  }

  db[col] = [record, ...(Array.isArray(db[col]) ? db[col] : [])];
  if (createdApproval) {
    db.ceoApprovals = [createdApproval, ...(Array.isArray(db.ceoApprovals) ? db.ceoApprovals : [])];
  }
  syncEcosystemConnections(db);
  appendAudit(db, {
    actor: ceo.email,
    actorRole: "CEO",
    action: "CREATE_RECORD",
    module: col,
    entityId: record.id,
    severity: createdApproval ? "warning" : "info",
    summary: `Menambahkan ${col} (${record.id})${createdApproval ? ` — menunggu CEO Approval (${createdApproval.id})` : ""}.`,
  });
  db.updatedAt = nowIso;
  writeDb(db);
  return res.json({
    success: true,
    record,
    approvalCreated: createdApproval,
    metrics: buildCompanyMetrics(db),
  });
});

app.patch("/api/company/records/:collection/:id", verifySameOrigin, requireCeoAuth, (req, res) => {
  const col = String(req.params.collection || "");
  const id = String(req.params.id || "");
  if (!EDITABLE_COLLECTIONS.has(col) || !id) {
    return res.status(400).json({ error: "Parameter koleksi atau ID tidak valid." });
  }
  const db = readDb();
  const list = Array.isArray(db[col]) ? db[col] : [];
  const idx = list.findIndex((r: any) => r?.id === id);
  if (idx < 0) {
    return res.status(404).json({ error: `Data ${id} tidak ditemukan di ${col}.` });
  }
  const existing = list[idx];
  const patch = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const nowIso = new Date().toISOString();
  const ceo = (req as any).ceoUser;

  // Enforce CEO approval gate on expense payout & paid ads activation
  if (col === "expenses" && patch.paymentStatus === "paid" && !existing.approvedByCeo) {
    return res.status(409).json({
      error: "Pengeluaran hanya boleh berstatus LUNAS setelah disetujui melalui CEO Approval Center.",
    });
  }
  if (col === "campaigns" && patch.status === "active" && /ads|iklan|meta|google|tiktok/i.test(String(existing.channel || "")) && !existing.paidAdApprovalId) {
    return res.status(409).json({
      error: "Kampanye iklan berbayar wajib mendapat persetujuan CEO di Approval Center.",
    });
  }

  const updated = { ...existing, ...patch, id: existing.id, updatedAt: nowIso };
  if (col === "receivables" || col === "liabilities") {
    const amt = clampMoney(updated.amount, existing.amount || 0);
    const paid = clampMoney(updated.paidAmount, 0, amt);
    updated.amount = amt;
    updated.paidAmount = paid;
    updated.balance = Math.max(0, amt - paid);
    updated.status = updated.balance === 0 ? "paid" : paid > 0 ? "partial" : updated.status === "overdue" ? "overdue" : "open";
  }
  if (col === "quotations") {
    updated.estimatedMargin = clampMoney(updated.sellingPrice, 0) - clampMoney(updated.vendorCost, 0);
  }
  if (col === "orders") {
    updated.grossMargin = clampMoney(updated.amount, 0) - clampMoney(updated.vendorCost, 0);
  }
  if (col === "customers") {
    updated.nama = stripCtrl(updated.nama || updated.name, 140) || existing.nama || "Pelanggan";
    updated.name = updated.nama;
    updated.hp = stripCtrl(updated.hp ?? updated.phone ?? "", 40);
    updated.phone = updated.hp;
    updated.alamat = stripCtrl(updated.alamat ?? updated.address ?? "", 300);
    updated.address = updated.alamat;
    updated.kota = stripCtrl(updated.kota ?? updated.tujuan ?? "", 120);
    updated.tujuan = updated.kota;
    updated.totalOrders = Math.max(0, Math.round(Number(updated.totalOrders ?? updated.orderCount) || 0));
    updated.orderCount = updated.totalOrders;
    updated.totalRevenue = clampMoney(updated.totalRevenue ?? updated.totalSpend, 0);
    updated.totalSpend = updated.totalRevenue;
  }
  if (col === "erpOrders") {
    const gross = clampMoney(updated.gross, existing.gross || 0);
    const taxPct = Math.max(0, Math.min(100, Number(updated.taxPct ?? existing.taxPct) || 0));
    updated.date = normalizeIsoDate(updated.date, existing.date || nowIso.slice(0, 10));
    updated.gross = gross;
    updated.pass = clampMoney(updated.pass, existing.pass || 0);
    updated.dp = clampMoney(updated.dp, existing.dp || 0);
    updated.fee = clampMoney(updated.fee, existing.fee || 0);
    updated.taxPct = taxPct;
    updated.taxAmt = Math.round(gross * (taxPct / 100));
    updated.bast = updated.bast === true || updated.bast === "true";
    updated.hold = updated.hold === true || updated.hold === "true";
  }
  if (col === "purchases") {
    updated.date = normalizeIsoDate(updated.date, existing.date || nowIso.slice(0, 10));
    updated.kind = String(updated.kind || existing.kind).toUpperCase() === "JASA" ? "JASA" : "BARANG";
    updated.amt = clampMoney(updated.amt, existing.amt || 0);
    updated.paid = updated.paid === true || updated.paid === "true";
  }
  if (col === "otherIncomes") {
    updated.date = normalizeIsoDate(updated.date, existing.date || nowIso.slice(0, 10));
    updated.amt = clampMoney(updated.amt, existing.amt || 0);
    updated.cash = updated.cash !== false && updated.cash !== "false";
  }
  if (col === "erpCosts") {
    updated.date = normalizeIsoDate(updated.date, existing.date || nowIso.slice(0, 10));
    updated.amt = clampMoney(updated.amt, existing.amt || 0);
  }
  if (col === "cashAdjustments") {
    updated.date = normalizeIsoDate(updated.date, existing.date || nowIso.slice(0, 10));
    updated.type = String(updated.type || existing.type).toUpperCase() === "OUT" ? "OUT" : "IN";
    updated.amt = clampMoney(updated.amt, existing.amt || 0);
  }

  list[idx] = updated;
  db[col] = list;
  syncEcosystemConnections(db);
  appendAudit(db, {
    actor: ceo.email,
    actorRole: "CEO",
    action: "UPDATE_RECORD",
    module: col,
    entityId: id,
    severity: "info",
    summary: `Memperbarui ${col} (${id}).`,
  });
  db.updatedAt = nowIso;
  writeDb(db);
  return res.json({ success: true, record: updated, metrics: buildCompanyMetrics(db) });
});

app.post("/api/company/quotations/:id/convert", verifySameOrigin, requireCeoAuth, (req, res) => {
  const id = String(req.params.id || "");
  const db = readDb();
  const quotations = Array.isArray(db.quotations) ? db.quotations : [];
  const qIdx = quotations.findIndex((q: any) => q?.id === id);
  if (qIdx < 0) return res.status(404).json({ error: "Quotation tidak ditemukan." });
  const q = quotations[qIdx];
  const nowIso = new Date().toISOString();
  const ceo = (req as any).ceoUser;

  q.status = "accepted";
  q.updatedAt = nowIso;
  const orderId = `ORD-${Date.now().toString().slice(-6)}`;
  const order = {
    id: orderId,
    quotationId: q.id,
    customerName: q.customerName,
    description: `${q.mode || "Cargo"}: ${q.origin} -> ${q.destination} (${q.weightOrFleet || "-"})`,
    amount: clampMoney(q.sellingPrice, 0),
    vendorCost: clampMoney(q.vendorCost, 0),
    grossMargin: clampMoney(q.sellingPrice, 0) - clampMoney(q.vendorCost, 0),
    status: "confirmed",
    orderDate: nowIso.slice(0, 10),
    updatedAt: nowIso,
  };
  db.orders = [order, ...(Array.isArray(db.orders) ? db.orders : [])];

  if (order.amount > 0) {
    const ar = {
      id: `AR-${Date.now().toString().slice(-6)}`,
      customerName: q.customerName,
      amount: order.amount,
      paidAmount: 0,
      balance: order.amount,
      dueDate: nowIso.slice(0, 10),
      status: "open",
      notes: `Piutang otomatis dari Order ${orderId}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.receivables = [ar, ...(Array.isArray(db.receivables) ? db.receivables : [])];
  }

  syncEcosystemConnections(db);
  appendAudit(db, {
    actor: ceo.email,
    actorRole: "CEO",
    action: "CONVERT_QUOTATION",
    module: "orders",
    entityId: orderId,
    severity: "info",
    summary: `Konversi Quotation ${q.id} menjadi Confirmed Order ${orderId}.`,
  });
  db.updatedAt = nowIso;
  writeDb(db);
  return res.json({ success: true, order, metrics: buildCompanyMetrics(db) });
});

app.post("/api/company/records/:collection/:id/request-delete", verifySameOrigin, requireCeoAuth, (req, res) => {
  const col = String(req.params.collection || "");
  const id = String(req.params.id || "");
  if (!EDITABLE_COLLECTIONS.has(col) || !id) {
    return res.status(400).json({ error: "Target penghapusan tidak valid." });
  }
  const db = readDb();
  const ceo = (req as any).ceoUser;
  const nowIso = new Date().toISOString();
  const reason = stripCtrl(req.body?.reason || "Permintaan hapus permanen catatan bisnis", 240);
  const approval: CeoApprovalRecord = {
    id: `APR-DEL-${Date.now()}`,
    category: "permanent_delete",
    title: `Hapus Permanen ${col} #${id}`,
    requestedBy: ceo.email,
    amount: 0,
    problem: reason,
    verifiedFacts: `Target data ${id} di modul ${col}.`,
    assumptions: "Penghapusan permanen bersifat irreversible sesuai Master Skill 2.0.",
    financialImpact: "Data akan dihapus dari laporan berjalan.",
    risks: "Kehilangan histori bila bukan entri duplikat/batal.",
    recommendedAction: "Setujui hanya jika data benar-benar tidak valid atau duplikat.",
    targetModule: col,
    targetEntityId: id,
    status: "pending",
    createdAt: nowIso,
  };
  db.ceoApprovals = [approval, ...(Array.isArray(db.ceoApprovals) ? db.ceoApprovals : [])];
  appendAudit(db, {
    actor: ceo.email,
    actorRole: "CEO",
    action: "REQUEST_DELETE",
    module: "ceoApprovals",
    entityId: approval.id,
    severity: "warning",
    summary: `Mengajukan izin hapus permanen ${col}/${id} ke CEO Approval Center.`,
  });
  db.updatedAt = nowIso;
  writeDb(db);
  return res.json({ success: true, approval, metrics: buildCompanyMetrics(db) });
});

app.post("/api/company/approvals/request", verifySameOrigin, requireCeoAuth, (req, res) => {
  const body = req.body || {};
  const validCats: ApprovalCategory[] = [
    "transfer_payment",
    "financial_commitment",
    "contract",
    "paid_ad",
    "refund",
    "production_change",
    "permanent_delete",
  ];
  const category: ApprovalCategory = validCats.includes(body.category)
    ? body.category
    : "financial_commitment";
  const title = stripCtrl(body.title, 180);
  if (!title) return res.status(400).json({ error: "Judul pengajuan persetujuan wajib diisi." });
  const db = readDb();
  const ceo = (req as any).ceoUser;
  const nowIso = new Date().toISOString();
  const approval: CeoApprovalRecord = {
    id: `APR-${Date.now()}`,
    category,
    title,
    requestedBy: stripCtrl(body.requestedBy || ceo.email, 100),
    amount: clampMoney(body.amount, 0),
    problem: stripCtrl(body.problem || "Keputusan membutuhkan otorisasi CEO manusia.", 400),
    verifiedFacts: stripCtrl(body.verifiedFacts || "-", 400),
    assumptions: stripCtrl(body.assumptions || "-", 300),
    financialImpact: stripCtrl(body.financialImpact || "-", 300),
    risks: stripCtrl(body.risks || "-", 300),
    recommendedAction: stripCtrl(body.recommendedAction || "Tinjau dan putuskan oleh CEO.", 300),
    targetModule: stripCtrl(body.targetModule || "General", 80),
    targetEntityId: stripCtrl(body.targetEntityId || "", 80),
    status: "pending",
    createdAt: nowIso,
  };
  db.ceoApprovals = [approval, ...(Array.isArray(db.ceoApprovals) ? db.ceoApprovals : [])];
  appendAudit(db, {
    actor: ceo.email,
    actorRole: "CEO",
    action: "CREATE_APPROVAL_REQUEST",
    module: "ceoApprovals",
    entityId: approval.id,
    severity: "info",
    summary: `Pengajuan CEO Approval baru: ${approval.title}`,
  });
  db.updatedAt = nowIso;
  writeDb(db);
  return res.json({ success: true, approval, metrics: buildCompanyMetrics(db) });
});

app.post("/api/company/approvals/:id/decide", verifySameOrigin, requireCeoAuth, (req, res) => {
  const id = String(req.params.id || "");
  const decision = req.body?.decision === "approved" ? "approved" : req.body?.decision === "rejected" ? "rejected" : null;
  if (!decision) return res.status(400).json({ error: "Keputusan harus 'approved' atau 'rejected'." });

  const db = readDb();
  const list = Array.isArray(db.ceoApprovals) ? db.ceoApprovals : [];
  const idx = list.findIndex((a: any) => a?.id === id);
  if (idx < 0) return res.status(404).json({ error: "Pengajuan approval tidak ditemukan." });
  const approval = list[idx];
  if (approval.status !== "pending") {
    return res.status(409).json({ error: `Pengajuan ini sudah diputuskan (${approval.status}).` });
  }

  const ceo = (req as any).ceoUser;
  const nowIso = new Date().toISOString();
  approval.status = decision;
  approval.decisionNote = stripCtrl(req.body?.note || "", 300);
  approval.decidedBy = ceo.email;
  approval.decidedAt = nowIso;
  list[idx] = approval;
  db.ceoApprovals = list;

  // Execute approved gated actions atomically
  if (decision === "approved") {
    if (approval.category === "transfer_payment" && approval.targetModule === "expenses" && approval.targetEntityId) {
      const exps = Array.isArray(db.expenses) ? db.expenses : [];
      const eIdx = exps.findIndex((e: any) => e?.id === approval.targetEntityId);
      if (eIdx >= 0) {
        exps[eIdx].paymentStatus = "paid";
        exps[eIdx].paidAmount = exps[eIdx].amount;
        exps[eIdx].approvedByCeo = true;
        exps[eIdx].approvalId = approval.id;
        exps[eIdx].updatedAt = nowIso;
        db.expenses = exps;
        db.transactions = [
          {
            id: `TRX-${Date.now().toString().slice(-6)}`,
            date: nowIso.slice(0, 10),
            type: "expense",
            category: exps[eIdx].category,
            description: `[CEO Approved] ${exps[eIdx].description}`,
            amount: exps[eIdx].amount,
            paymentStatus: "paid",
            paidAmount: exps[eIdx].amount,
            supportingEvidence: exps[eIdx].evidenceRef || approval.id,
            responsiblePerson: ceo.email,
            refId: exps[eIdx].id,
            sourceModule: "CEO Approval Center",
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          ...(Array.isArray(db.transactions) ? db.transactions : []),
        ];
      }
    } else if (approval.category === "transfer_payment" && approval.targetModule === "transactions" && approval.targetEntityId) {
      const trxs = Array.isArray(db.transactions) ? db.transactions : [];
      const tIdx = trxs.findIndex((t: any) => t?.id === approval.targetEntityId);
      if (tIdx >= 0) {
        trxs[tIdx].paymentStatus = "paid";
        trxs[tIdx].paidAmount = trxs[tIdx].amount;
        trxs[tIdx].updatedAt = nowIso;
        db.transactions = trxs;
      }
    } else if (approval.category === "paid_ad" && approval.targetModule === "campaigns" && approval.targetEntityId) {
      const cmps = Array.isArray(db.campaigns) ? db.campaigns : [];
      const cIdx = cmps.findIndex((c: any) => c?.id === approval.targetEntityId);
      if (cIdx >= 0) {
        cmps[cIdx].status = "active";
        cmps[cIdx].paidAdApprovalId = approval.id;
        cmps[cIdx].updatedAt = nowIso;
        db.campaigns = cmps;
      }
    } else if (approval.category === "permanent_delete" && approval.targetModule && approval.targetEntityId && EDITABLE_COLLECTIONS.has(approval.targetModule)) {
      const targetArr = Array.isArray(db[approval.targetModule]) ? db[approval.targetModule] : [];
      db[approval.targetModule] = targetArr.filter((r: any) => r?.id !== approval.targetEntityId);
    } else if (approval.category === "refund" && approval.amount > 0) {
      db.transactions = [
        {
          id: `TRX-RFD-${Date.now().toString().slice(-6)}`,
          date: nowIso.slice(0, 10),
          type: "expense",
          category: "refund",
          description: `[Refund Disetujui] ${approval.title}`,
          amount: approval.amount,
          paymentStatus: "paid",
          paidAmount: approval.amount,
          supportingEvidence: approval.id,
          responsiblePerson: ceo.email,
          sourceModule: "CEO Approval Center",
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        ...(Array.isArray(db.transactions) ? db.transactions : []),
      ];
    }
  }

  syncEcosystemConnections(db);
  appendAudit(db, {
    actor: ceo.email,
    actorRole: "CEO",
    action: decision === "approved" ? "CEO_APPROVED" : "CEO_REJECTED",
    module: "ceoApprovals",
    entityId: approval.id,
    severity: decision === "approved" ? "warning" : "info",
    summary: `CEO ${decision === "approved" ? "MENYETUJUI" : "MENOLAK"}: ${approval.title}`,
    details: approval.decisionNote,
  });

  db.updatedAt = nowIso;
  writeDb(db);
  return res.json({ success: true, approval, metrics: buildCompanyMetrics(db) });
});

app.post("/api/company/executives/chat", verifySameOrigin, requireCeoAuth, aiLimiter, async (req, res) => {
  try {
    const execRaw = String(req.body?.executive || "CEO").toUpperCase();
    const validExecs: ExecutiveRole[] = ["CEO", "CFO", "CMO", "SALES", "COO", "LOGISTICS", "AUDITOR"];
    if (!validExecs.includes(execRaw as ExecutiveRole)) {
      return res.status(400).json({ error: "Peran AI Executive tidak valid." });
    }
    const executive = execRaw as ExecutiveRole;
    const message = stripCtrl(req.body?.message, 2500);
    if (!message) {
      return res.status(400).json({ error: "Pesan pertanyaan wajib diisi." });
    }

    const db = readDb();
    const historyForExec = (Array.isArray(db.aiConversations) ? db.aiConversations : [])
      .filter((c: any) => c?.executive === executive)
      .slice(-8)
      .map((c: any) => ({ role: c.role === "assistant" ? ("assistant" as const) : ("user" as const), text: String(c.text || "") }));

    const result = await runExecutiveChat(db, executive, [
      ...historyForExec,
      { role: "user", text: message },
    ]);

    const nowIso = new Date().toISOString();
    const userEntry = {
      id: `MSG-U-${Date.now()}`,
      executive,
      role: "user",
      text: message,
      timestamp: nowIso,
    };
    const aiEntry = {
      id: `MSG-A-${Date.now() + 1}`,
      executive,
      role: "assistant",
      text: result.reply,
      timestamp: new Date().toISOString(),
      model: result.model,
    };
    db.aiConversations = [
      ...(Array.isArray(db.aiConversations) ? db.aiConversations : []),
      userEntry,
      aiEntry,
    ].slice(-200);

    appendAudit(db, {
      actor: (req as any).ceoUser.email,
      actorRole: "CEO",
      action: "AI_EXECUTIVE_CONSULT",
      module: `AI ${executive}`,
      entityId: aiEntry.id,
      severity: "info",
      summary: `Konsultasi AI ${executive}: "${message.slice(0, 80)}"`,
    });

    db.updatedAt = nowIso;
    writeDb(db);
    return res.json({
      success: true,
      executive,
      reply: result.reply,
      model: result.model,
      entries: [userEntry, aiEntry],
    });
  } catch (err: any) {
    console.error("AI Executive chat error:", err);
    const code = Number(err?.statusCode || err?.status) || 500;
    return res.status(code >= 400 && code < 600 ? code : 500).json({
      error: err?.message || "Gagal menghubungi Gemini AI Executive.",
    });
  }
});

app.post("/api/company/executives/report", verifySameOrigin, requireCeoAuth, aiLimiter, async (req, res) => {
  try {
    const rtRaw = String(req.body?.reportType || "daily").toLowerCase();
    const reportType = rtRaw === "weekly" ? "weekly" : rtRaw === "executive_brief" ? "executive_brief" : "daily";
    const db = readDb();
    const { report, model } = await runCeoOrchestrationReport(db, reportType);
    db.aiReports = [report, ...(Array.isArray(db.aiReports) ? db.aiReports : [])].slice(0, 100);
    appendAudit(db, {
      actor: "AI CEO",
      actorRole: "CEO",
      action: "GENERATE_REPORT",
      module: "Reports and Analytics",
      entityId: report.id,
      severity: "info",
      summary: `AI CEO menyusun ${reportType.toUpperCase()} report untuk periode ${report.period}.`,
    });
    db.updatedAt = new Date().toISOString();
    writeDb(db);
    return res.json({ success: true, report, model });
  } catch (err: any) {
    console.error("AI CEO report error:", err);
    const code = Number(err?.statusCode || err?.status) || 500;
    return res.status(code >= 400 && code < 600 ? code : 500).json({
      error: err?.message || "Gagal membuat laporan AI CEO.",
    });
  }
});

app.post("/api/company/audit/scan", verifySameOrigin, requireCeoAuth, aiLimiter, async (req, res) => {
  try {
    const db = readDb();
    const { findings, report, auditLog, model } = await runAuditorScanWithAi(db);
    db.aiReports = [report, ...(Array.isArray(db.aiReports) ? db.aiReports : [])].slice(0, 100);
    db.auditLogs = [auditLog, ...(Array.isArray(db.auditLogs) ? db.auditLogs : [])].slice(0, 1000);
    db.updatedAt = new Date().toISOString();
    writeDb(db);
    return res.json({ success: true, findings, report, auditLog, model });
  } catch (err: any) {
    console.error("AI Auditor scan error:", err);
    const code = Number(err?.statusCode || err?.status) || 500;
    return res.status(code >= 400 && code < 600 ? code : 500).json({
      error: err?.message || "Gagal menjalankan AI Auditor Scan.",
    });
  }
});

app.get("/api/company/backup", requireCeoAuth, (req, res) => {
  const db = readDb();
  appendAudit(db, {
    actor: (req as any).ceoUser.email,
    actorRole: "CEO",
    action: "BACKUP_EXPORT",
    module: "Security & Backup",
    entityId: "store_db.json",
    severity: "info",
    summary: "CEO mengunduh backup database SOLAP AI COMPANY.",
  });
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Content-Disposition", `attachment; filename="solap-company-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  return res.send(JSON.stringify(sanitizeDbForResponse(db, true), null, 2));
});

app.post("/api/company/backup/restore", verifySameOrigin, requireCeoAuth, (req, res) => {
  const payload = req.body;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return res.status(400).json({ error: "Format file backup JSON tidak valid." });
  }
  const current = readDb();
  const allowedRestoreKeys = [
    "company", "promoBanner", "showcase", "ftlConfig", "shippingRates", "vendorRates",
    "bookings", "movingRequests", "shipments", "customers", "sales", "kpiTarget", "kriLimit",
    "transactions", "expenses", "receivables", "liabilities", "leads",
    "quotations", "orders", "vendors", "campaigns", "operationsTasks", "ceoApprovals", "aiReports",
    "erpConfig", "erpMaster", "erpOrders", "purchases", "otherIncomes", "erpCosts", "cashAdjustments",
  ];
  const merged = { ...current };
  for (const key of allowedRestoreKeys) {
    if (key in payload) merged[key] = payload[key];
  }
  ensureErpDbContainers(merged);
  syncEcosystemConnections(merged);
  appendAudit(merged, {
    actor: (req as any).ceoUser.email,
    actorRole: "CEO",
    action: "BACKUP_RESTORE",
    module: "Security & Backup",
    entityId: "store_db.json",
    severity: "warning",
    summary: "CEO memulihkan snapshot database SOLAP AI COMPANY.",
  });
  merged.updatedAt = new Date().toISOString();
  writeDb(merged);
  return res.json({ success: true, metrics: buildCompanyMetrics(merged) });
});

app.put("/api/company/erp/config", verifySameOrigin, requireCeoAuth, (req, res) => {
  const body = req.body || {};
  const db = readDb();
  ensureErpDbContainers(db);
  db.erpConfig = normalizeErpConfig({ ...db.erpConfig, ...body });
  appendAudit(db, {
    actor: (req as any).ceoUser.email,
    actorRole: "CEO",
    action: "ERP_CONFIG_UPDATE",
    module: "Mini-ERP & Neraca",
    entityId: String(db.erpConfig.fiscalYear),
    severity: "info",
    summary: `Memperbarui parameter Mini-ERP (Tahun ${db.erpConfig.fiscalYear}, Modal_0: Rp ${Number(db.erpConfig.modal0 || 0).toLocaleString("id-ID")}).`,
  });
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  return res.json({
    success: true,
    erpConfig: db.erpConfig,
    db: sanitizeDbForResponse(db, true),
    metrics: buildCompanyMetrics(db),
  });
});

app.put("/api/company/erp/master", verifySameOrigin, requireCeoAuth, (req, res) => {
  const body = req.body || {};
  const db = readDb();
  ensureErpDbContainers(db);
  db.erpMaster = normalizeErpMaster({ ...db.erpMaster, ...body });
  appendAudit(db, {
    actor: (req as any).ceoUser.email,
    actorRole: "CEO",
    action: "ERP_MASTER_UPDATE",
    module: "Mini-ERP & Neraca",
    entityId: "erpMaster",
    severity: "info",
    summary: "Memperbarui Master Kategori / Pilar / Akun Mini-ERP.",
  });
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  return res.json({
    success: true,
    erpMaster: db.erpMaster,
    db: sanitizeDbForResponse(db, true),
    metrics: buildCompanyMetrics(db),
  });
});

app.post("/api/company/erp/master/shift-year", verifySameOrigin, requireCeoAuth, (req, res) => {
  const fromYear = String(req.body?.fromYear || "").trim();
  const toYear = String(req.body?.toYear || "").trim();
  if (!/^\d{4}$/.test(fromYear) || !/^\d{4}$/.test(toYear)) {
    return res.status(400).json({ error: "Tahun asal dan tahun tujuan harus 4 digit (mis. 2026 ke 2027)." });
  }
  const db = readDb();
  ensureErpDbContainers(db);
  const shiftArr = (arr: any[]) =>
    (Array.isArray(arr) ? arr : []).map((it) => {
      if (!it || !it.date) return it;
      const d = String(it.date);
      if (d.startsWith(`${fromYear}-`)) {
        return { ...it, date: `${toYear}${d.slice(4)}` };
      }
      return it;
    });
  db.erpOrders = shiftArr(db.erpOrders);
  db.otherIncomes = shiftArr(db.otherIncomes);
  db.erpCosts = shiftArr(db.erpCosts);
  db.cashAdjustments = shiftArr(db.cashAdjustments);
  db.purchases = shiftArr(db.purchases);
  db.erpConfig = normalizeErpConfig({ ...db.erpConfig, fiscalYear: Number(toYear) });
  syncEcosystemConnections(db);
  appendAudit(db, {
    actor: (req as any).ceoUser.email,
    actorRole: "CEO",
    action: "ERP_ROLLOVER_YEAR",
    module: "Mini-ERP & Neraca",
    entityId: `${fromYear}->${toYear}`,
    severity: "warning",
    summary: `Rollover tahun data Mini-ERP dari ${fromYear} ke ${toYear}.`,
  });
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  return res.json({
    success: true,
    db: sanitizeDbForResponse(db, true),
    metrics: buildCompanyMetrics(db),
  });
});

app.post("/api/company/erp/reset-modal-base", verifySameOrigin, requireCeoAuth, (req, res) => {
  const db = readDb();
  ensureErpDbContainers(db);
  db.erpConfig = normalizeErpConfig({ ...db.erpConfig, baseModal: Number(db.erpConfig.modal0) || 0 });
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  return res.json({
    success: true,
    erpConfig: db.erpConfig,
    metrics: buildCompanyMetrics(db),
  });
});

app.post("/api/company/erp/import", verifySameOrigin, requireCeoAuth, (req, res) => {
  const d = req.body || {};
  if (!d || typeof d !== "object" || Array.isArray(d)) {
    return res.status(400).json({ error: "Format file JSON Mini-ERP tidak valid." });
  }
  const db = readDb();
  ensureErpDbContainers(db);
  const cfgIn = d.cfg || d.erpConfig;
  const masterIn = d.master || d.erpMaster;
  const ordersIn = Array.isArray(d.orders) ? d.orders : Array.isArray(d.erpOrders) ? d.erpOrders : null;
  const purIn = Array.isArray(d.purchases) ? d.purchases : null;
  const incIn = Array.isArray(d.incomes) ? d.incomes : Array.isArray(d.otherIncomes) ? d.otherIncomes : null;
  const costIn = Array.isArray(d.costs) ? d.costs : Array.isArray(d.erpCosts) ? d.erpCosts : null;
  const cfIn = Array.isArray(d.cfAdj) ? d.cfAdj : Array.isArray(d.cashAdjustments) ? d.cashAdjustments : null;

  if (cfgIn && typeof cfgIn === "object") db.erpConfig = normalizeErpConfig(cfgIn);
  if (masterIn && typeof masterIn === "object") db.erpMaster = normalizeErpMaster(masterIn);
  if (ordersIn) db.erpOrders = ordersIn.slice(0, 1000);
  if (purIn) db.purchases = purIn.slice(0, 1000);
  if (incIn) db.otherIncomes = incIn.slice(0, 1000);
  if (costIn) db.erpCosts = costIn.slice(0, 1000);
  if (cfIn) db.cashAdjustments = cfIn.slice(0, 1000);

  syncEcosystemConnections(db);
  appendAudit(db, {
    actor: (req as any).ceoUser.email,
    actorRole: "CEO",
    action: "ERP_IMPORT_JSON",
    module: "Mini-ERP & Neraca",
    entityId: "erp_workspace",
    severity: "warning",
    summary: "CEO mengimpor workspace JSON Mini-ERP v21.",
  });
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  return res.json({
    success: true,
    db: sanitizeDbForResponse(db, true),
    metrics: buildCompanyMetrics(db),
  });
});

app.post("/api/company/erp/clear", verifySameOrigin, requireCeoAuth, (req, res) => {
  const db = readDb();
  db.erpConfig = defaultErpConfig();
  db.erpMaster = defaultErpMaster();
  db.erpOrders = [];
  db.purchases = [];
  db.otherIncomes = [];
  db.erpCosts = [];
  db.cashAdjustments = [];
  appendAudit(db, {
    actor: (req as any).ceoUser.email,
    actorRole: "CEO",
    action: "ERP_CLEAR_WORKSPACE",
    module: "Mini-ERP & Neraca",
    entityId: "erp_workspace",
    severity: "warning",
    summary: "CEO mengosongkan workspace parameter & ledger Mini-ERP.",
  });
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  return res.json({
    success: true,
    db: sanitizeDbForResponse(db, true),
    metrics: buildCompanyMetrics(db),
  });
});

app.post("/api/company/sync-now", verifySameOrigin, requireCeoAuth, (req, res) => {
  const db = readDb();
  ensureErpDbContainers(db);
  const mutated = syncEcosystemConnections(db);
  appendAudit(db, {
    actor: (req as any).ceoUser.email,
    actorRole: "CEO",
    action: "ECOSYSTEM_SYNC",
    module: "SOLAP Ecosystem",
    entityId: "store_db.json",
    severity: "info",
    summary: `Sinkronisasi manual lintas modul Cargo -> CRM -> Finance -> Mini-ERP (${mutated ? "data diperbarui" : "sudah sinkron"}).`,
  });
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  return res.json({
    success: true,
    mutated,
    db: sanitizeDbForResponse(db, true),
    metrics: buildCompanyMetrics(db),
  });
});

app.post("/api/company/packing/auto-detect", verifySameOrigin, requireCeoAuth, (req, res) => {
  const db = readDb();
  const ceo = (req as any).ceoUser;
  const nowIso = new Date().toISOString();
  let updatedCount = 0;

  if (Array.isArray(db.bookings)) {
    db.bookings = db.bookings.map((b: any) => {
      if (!b || typeof b !== "object" || String(b.status || "").toLowerCase() === "cancelled") {
        return b;
      }
      const patch = buildPackingMetadataPatch(b);
      if (
        b.packingType !== patch.packingType ||
        b.packingRequired !== patch.packingRequired ||
        b.packingStatus !== patch.packingStatus ||
        b.packingEstMax !== patch.packingEstMax
      ) {
        updatedCount++;
        return { ...b, ...patch, packingUpdatedAt: nowIso };
      }
      return b;
    });
  }

  if (Array.isArray(db.shipments)) {
    db.shipments = db.shipments.map((s: any) => {
      if (!s || typeof s !== "object") return s;
      const patch = buildPackingMetadataPatch(s);
      if (
        s.packingType !== patch.packingType ||
        s.packingRequired !== patch.packingRequired ||
        s.packingStatus !== patch.packingStatus ||
        s.packingEstMax !== patch.packingEstMax
      ) {
        updatedCount++;
        return { ...s, ...patch, packingUpdatedAt: nowIso };
      }
      return s;
    });
  }

  ensureErpDbContainers(db);
  syncEcosystemConnections(db);
  appendAudit(db, {
    actor: ceo.email,
    actorRole: "CEO",
    action: "AUTO_DETECT_PACKING",
    module: "logistics-ops",
    entityId: "ALL_PACKING",
    severity: "info",
    summary: `Auto-deteksi packing selesai: ${updatedCount} data booking/resi diperbarui.`,
  });
  db.updatedAt = nowIso;
  writeDb(db);
  return res.json({
    success: true,
    updatedCount,
    packingSummary: buildPackingSummary(db),
    metrics: buildCompanyMetrics(db),
  });
});

app.patch("/api/company/packing/:source/:id", verifySameOrigin, requireCeoAuth, (req, res) => {
  const source = String(req.params.source || "");
  const id = String(req.params.id || "");
  if ((source !== "bookings" && source !== "shipments") || !id) {
    return res.status(400).json({ error: "Sumber data atau ID tidak valid." });
  }
  const db = readDb();
  const list = Array.isArray(db[source]) ? db[source] : [];
  const idx = list.findIndex((r: any) => String(r?.id) === id);
  if (idx < 0) {
    return res.status(404).json({ error: `Data ${id} tidak ditemukan di ${source}.` });
  }
  const existing = list[idx];
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const validTypes: PackingType[] = ["kardus", "bubble", "kayu", "stretch", "pallet", "tanpa_packing"];
  const validStatuses: PackingStatus[] = [
    "perlu_konfirmasi",
    "menunggu_packing",
    "selesai_packing",
    "tanpa_packing",
  ];
  const overrides: Partial<{
    packingType: PackingType;
    packingRateTier: PackingRateTier;
    packingStatus: PackingStatus;
    biayaPacking: number;
    packingNote: string;
  }> = {};
  if (validTypes.includes(body.packingType)) overrides.packingType = body.packingType;
  if (body.packingRateTier === "umum" || body.packingRateTier === "berat") {
    overrides.packingRateTier = body.packingRateTier;
  }
  if (validStatuses.includes(body.packingStatus)) overrides.packingStatus = body.packingStatus;
  if (body.biayaPacking !== undefined) {
    overrides.biayaPacking = clampMoney(body.biayaPacking, 0, 500_000_000);
  }
  if (body.packingNote !== undefined) {
    overrides.packingNote = stripCtrl(body.packingNote, 400);
  }

  const nowIso = new Date().toISOString();
  const patch = buildPackingMetadataPatch(existing, overrides);
  const updated: any = {
    ...existing,
    ...patch,
    packingUpdatedAt: nowIso,
    updatedAt: nowIso,
  };

  if (source === "bookings") {
    const oldPack = clampMoney(existing.biayaPacking, 0);
    const newPack = clampMoney(updated.biayaPacking, 0);
    const oldTotal = clampMoney(existing.totalTagihan, 0);
    const baseOngkir =
      clampMoney(existing.ongkirBorongan, 0) > 0
        ? clampMoney(existing.ongkirBorongan, 0)
        : clampMoney(existing.tarifPerKg, 0) > 0 && Number(existing.beratChargeable) > 0
        ? Math.round(clampMoney(existing.tarifPerKg, 0) * Number(existing.beratChargeable))
        : Math.max(0, oldTotal - oldPack - clampMoney(existing.asuransi, 0) + clampMoney(existing.diskonNominal, 0));
    updated.totalTagihan = Math.max(
      0,
      baseOngkir + newPack + clampMoney(existing.asuransi, 0) - clampMoney(existing.diskonNominal, 0)
    );
  }

  list[idx] = updated;
  const nextList = [...list];
  const prevDbSnapshot = {
    ...db,
    [source]: list.map((it: any, i: number) => (i === idx ? existing : it)),
  };
  db[source] = nextList;
  ensureErpDbContainers(db);
  syncEcosystemConnections(db);

  const ceo = (req as any).ceoUser;
  appendAudit(db, {
    actor: ceo.email,
    actorRole: "CEO",
    action: "UPDATE_PACKING",
    module: "logistics-ops",
    entityId: id,
    severity: "info",
    summary: `Memperbarui packing ${source} ${id}: ${patch.packingLabel} (${patch.packingStatus}), biaya Rp ${Number(patch.biayaPacking || 0).toLocaleString("id-ID")}.`,
  });
  db.updatedAt = nowIso;
  writeDb(db);
  detectAndDispatchAutoPush(prevDbSnapshot, db);
  return res.json({
    success: true,
    record: updated,
    packingSummary: buildPackingSummary(db),
    metrics: buildCompanyMetrics(db),
  });
});

app.post("/api/moving-requests", submitLimiter, (req, res) => {
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const nama = stripCtrl(body.nama || "", 120);
  const hp = stripCtrl(body.hp || "", 40);
  const tujuan = stripCtrl(body.tujuan || "", 180);
  if (!nama || !hp || !tujuan) {
    return res.status(400).json({ error: "Nama lengkap, nomor WhatsApp/HP, dan alamat tujuan wajib diisi." });
  }
  const db = readDb();
  const list = Array.isArray(db.movingRequests) ? db.movingRequests : [];
  let code = `MOV-${Math.floor(1000 + Math.random() * 9000)}`;
  let guard = 0;
  while (list.some((r: any) => String(r?.id || "").toUpperCase() === code) && guard < 20) {
    code = `MOV-${Math.floor(1000 + Math.random() * 9000)}`;
    guard++;
  }
  const nowIso = new Date().toISOString();
  const record = normalizeMovingRecord({
    ...body,
    id: code,
    status: "baru",
    sumber: "web",
    tarifPerRit: 0,
    biayaTenaga: 0,
    biayaTolParkir: 0,
    biayaPacking: 0,
    catatanAdmin: "",
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  if (!record) {
    return res.status(400).json({ error: "Data permintaan pindahan tidak valid." });
  }
  db.movingRequests = [record, ...list];
  appendAudit(db, {
    actor: nama,
    actorRole: "CUSTOMER",
    action: "CREATE_MOVING_REQUEST",
    module: "logistics-ops",
    entityId: record.id,
    severity: "info",
    summary: `Permintaan pindahan baru ${record.id} (${record.kategori}): ${record.asal} → ${record.tujuan} (${record.totalVolumeM3} m³, ${record.totalBeratKg} kg).`,
  });
  db.updatedAt = nowIso;
  writeDb(db);
  return res.json({ success: true, request: record });
});

app.get("/api/moving-requests/track/:code", trackLimiter, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const code = String(req.params.code || "").trim().toUpperCase();
  if (!code) {
    return res.status(400).json({ error: "Kode pindahan wajib diisi." });
  }
  const db = readDb();
  const list = Array.isArray(db.movingRequests) ? db.movingRequests : [];
  const raw = list.find((r: any) => String(r?.id || "").toUpperCase() === code);
  const found = normalizeMovingRecord(raw);
  if (!found) {
    return res.status(404).json({ error: `Kode pindahan "${code}" tidak ditemukan.` });
  }
  return res.json({
    success: true,
    request: {
      id: found.id,
      status: found.status,
      kategori: found.kategori,
      asal: found.asal,
      tujuan: found.tujuan,
      tanggalRencana: found.tanggalRencana,
      totalBeratKg: found.totalBeratKg,
      totalVolumeM3: found.totalVolumeM3,
      rekomendasiArmada: found.rekomendasiArmada,
      armadaDipilih: found.armadaDipilih,
      packingOption: found.packingOption,
      totalEstimasi: found.totalEstimasi,
      updatedAt: found.updatedAt,
    },
  });
});

app.post("/api/company/moving", verifySameOrigin, requireCeoAuth, (req, res) => {
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const nama = stripCtrl(body.nama || "", 120);
  const hp = stripCtrl(body.hp || "", 40);
  const tujuan = stripCtrl(body.tujuan || "", 180);
  if (!nama || !tujuan) {
    return res.status(400).json({ error: "Nama pelanggan dan tujuan pindahan wajib diisi." });
  }
  const db = readDb();
  const list = Array.isArray(db.movingRequests) ? db.movingRequests : [];
  let code = `MOV-${Math.floor(1000 + Math.random() * 9000)}`;
  let guard = 0;
  while (list.some((r: any) => String(r?.id || "").toUpperCase() === code) && guard < 20) {
    code = `MOV-${Math.floor(1000 + Math.random() * 9000)}`;
    guard++;
  }
  const nowIso = new Date().toISOString();
  const record = normalizeMovingRecord({
    ...body,
    id: code,
    nama,
    hp,
    tujuan,
    sumber: "admin",
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  if (!record) {
    return res.status(400).json({ error: "Data pindahan tidak valid." });
  }
  db.movingRequests = [record, ...list];
  const ceo = (req as any).ceoUser;
  appendAudit(db, {
    actor: ceo.email,
    actorRole: "CEO",
    action: "CREATE_MOVING_ADMIN",
    module: "logistics-ops",
    entityId: record.id,
    severity: "info",
    summary: `Menambahkan permintaan pindahan ${record.id} (${record.nama}): ${record.asal} → ${record.tujuan}.`,
  });
  db.updatedAt = nowIso;
  writeDb(db);
  return res.json({
    success: true,
    record,
    movingSummary: buildMovingSummary(db),
  });
});

app.patch("/api/company/moving/:id", verifySameOrigin, requireCeoAuth, (req, res) => {
  const id = String(req.params.id || "").trim().toUpperCase();
  if (!id) return res.status(400).json({ error: "ID pindahan tidak valid." });
  const db = readDb();
  const list = Array.isArray(db.movingRequests) ? db.movingRequests : [];
  const idx = list.findIndex((r: any) => String(r?.id || "").toUpperCase() === id);
  if (idx < 0) return res.status(404).json({ error: `Permintaan pindahan ${id} tidak ditemukan.` });
  const existing = list[idx];
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const nowIso = new Date().toISOString();
  const updated = normalizeMovingRecord({
    ...existing,
    ...body,
    id: existing.id,
    createdAt: existing.createdAt,
    updatedAt: nowIso,
  });
  if (!updated) return res.status(400).json({ error: "Perubahan data pindahan tidak valid." });
  list[idx] = updated;
  db.movingRequests = list;
  const ceo = (req as any).ceoUser;
  appendAudit(db, {
    actor: ceo.email,
    actorRole: "CEO",
    action: "UPDATE_MOVING",
    module: "logistics-ops",
    entityId: updated.id,
    severity: "info",
    summary: `Memperbarui pindahan ${updated.id}: status ${updated.status}, armada ${updated.armadaDipilih}, total Rp ${updated.totalEstimasi.toLocaleString("id-ID")}.`,
  });
  db.updatedAt = nowIso;
  writeDb(db);
  return res.json({
    success: true,
    record: updated,
    movingSummary: buildMovingSummary(db),
  });
});

app.delete("/api/company/moving/:id", verifySameOrigin, requireCeoAuth, (req, res) => {
  const id = String(req.params.id || "").trim().toUpperCase();
  if (!id) return res.status(400).json({ error: "ID pindahan tidak valid." });
  const db = readDb();
  const list = Array.isArray(db.movingRequests) ? db.movingRequests : [];
  const next = list.filter((r: any) => String(r?.id || "").toUpperCase() !== id);
  if (next.length === list.length) {
    return res.status(404).json({ error: `Permintaan pindahan ${id} tidak ditemukan.` });
  }
  db.movingRequests = next;
  const ceo = (req as any).ceoUser;
  appendAudit(db, {
    actor: ceo.email,
    actorRole: "CEO",
    action: "DELETE_MOVING",
    module: "logistics-ops",
    entityId: id,
    severity: "warning",
    summary: `Menghapus permintaan pindahan ${id}.`,
  });
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  return res.json({
    success: true,
    movingSummary: buildMovingSummary(db),
  });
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
  const bookingWithPacking = {
    ...booking,
    ...buildPackingMetadataPatch(booking, {
      packingType: body.packingType,
      packingRateTier: body.packingRateTier,
      packingStatus: body.packingStatus,
      biayaPacking,
      packingNote: body.packingNote,
    }),
    packingUpdatedAt: new Date().toISOString(),
  };
  db.bookings = [bookingWithPacking, ...bookings];
  ensureErpDbContainers(db);
  syncEcosystemConnections(db);
  db.updatedAt = new Date().toISOString();
  writeDb(db);
  res.json({ success: true, booking: bookingWithPacking });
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
      biayaPacking: Number(found.biayaPacking) || 0,
      packingRequired: Boolean(found.packingRequired),
      packingRequirementLabel: found.packingRequirementLabel || "",
      packingLabel: found.packingLabel || "",
      packingStatus: found.packingStatus || "",
      createdAt: found.createdAt,
      issuedAt: found.issuedAt || "",
      shipmentId: found.shipmentId || "",
      milestones: Array.isArray(found.milestones) ? found.milestones : [],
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
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.API_KEY,
  ];
  const apiKey = candidates
    .map((v) => String(v || "").trim())
    .find((v) => v && v !== "MY_GEMINI_API_KEY" && !v.startsWith("YOUR_"));
  if (!apiKey) return null;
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

  const movingList: any[] = Array.isArray(db.movingRequests) ? db.movingRequests : [];
  const ftlCfg = db.ftlConfig && typeof db.ftlConfig === "object" ? db.ftlConfig : {};
  const activeFleets = Array.isArray(ftlCfg.fleets)
    ? ftlCfg.fleets.filter((f: any) => f && f.active !== false)
    : [];
  const activeFtlPromos = Array.isArray(ftlCfg.promos)
    ? ftlCfg.promos.filter((p: any) => p && p.active !== false)
    : [];

  const baseInfo: Record<string, any> = {
    perusahaan: {
      nama: company.nama || "Solution All People (SOLAP)",
      slogan: company.slogan || "One Solution, For Everyone",
      alamat: company.alamat || "Palanyar, Kec. Cipeucang, Kabupaten Pandeglang, Banten 14722",
      teleponWa: company.hp || "0856-9431-0979",
      email: company.email || "procurement@solutionallpeople.co.id",
      wilayahCargo: "Tangerang Raya & Jabodetabek ke seluruh Indonesia (Pindahan/Moving dari Jabotabek).",
    },
    layananResmiTerdeteksiOtomatis: services,
    urutanBagianWebsitePublik: [
      "Banner Utama (Tombol: Hitung Ongkir, Cek Resi, Panduan Packing, Pindahan, Tentang Kami • Visi Misi)",
      "Promo & Kalkulator Ongkir LTL (Darat, Udara, Laut)",
      "Kalkulator FTL & Hitungan Kubikasi (m³)",
      "Layanan & Panduan Packing Barang (3 tab)",
      "Layanan Pindahan Rumah, Kos & Kantor / Moving (3 tab)",
      "5 Pertanyaan Utama (FAQ)",
      "Pricelist Cepat & Katalog",
      "Portofolio & Mitra",
      "Visi & Misi SOLAP",
      "Alamat & Peta Lokasi Kantor",
    ],
    panduanLogistikResmi: {
      rumusVolumetrik:
        "Panjang × Lebar × Tinggi (cm) ÷ divisor. Darat & Kapal Laut ÷ 4000; Udara ÷ 5000 (express) atau ÷ 6000 (reguler/airline). Berat tagihan adalah nilai terbesar antara berat aktual vs volumetrik.",
      rumusKubikasiFtl: "(Panjang × Lebar × Tinggi cm × Qty) ÷ 1.000.000 = m³.",
      aturanLeadTime: {
        darat: "Dihitung dari pickup (penjemputan barang)",
        laut: "Dihitung dari keberangkatan kapal",
        udara: "Dihitung dari keberangkatan pesawat",
      },
      bookingDanIssued:
        "Pelanggan dapat membuat Booking Cargo LTL & FTL online (kode BKG-xxxx), cek status/Issued (ISS-KRM-xxxx), serta lacak resi langsung melalui tombol Cek Resi di website.",
      armadaFtl:
        activeFleets.length > 0
          ? activeFleets.map((f: any) => f.nama || f.name).filter(Boolean)
          : [
              "Blind Van",
              "Pickup Box/Bak",
              "CDE Engkel Box",
              "CDE Engkel Bak Terbuka",
              "CDD Double Box",
              "Fuso Box/Bak",
              "Tronton Box",
              "Wingbox",
            ],
      promoFtlAktif: activeFtlPromos.length,
    },
    panduanPackingResmi: {
      pengertian:
        "Packing adalah perlindungan tambahan di luar kemasan bawaan agar barang lebih aman dari benturan, getaran, debu, kelembapan, dan tumpukan selama pengiriman. Biaya packing dihitung terpisah dari ongkir cargo.",
      limaJenisPacking: [
        "Packing Kardus — barang umum, pakaian, dokumen, perlengkapan rumah, kemasan pabrik.",
        "Bubble Wrap — lapisan peredam benturan untuk kaca, keramik, aksesori, dan elektronik.",
        "Packing Kayu — rangka peti/palang kayu kuat untuk TV, monitor, elektronik besar, mesin, barang rapuh & berat.",
        "Stretch Film — plastik lilit elastis untuk menyatukan beberapa koli & menahan debu/cipratan air ringan.",
        "Packing Pallet — tatakan kayu/plastik untuk banyak koli & muatan usaha agar aman ditumpuk/forklift.",
      ],
      barangWajibDipacking: [
        "Elektronik & Layar (TV LED/LCD, monitor, PC, laptop, printer, AC, kulkas, mesin cuci, audio)",
        "Barang Pecah Belah & Kaca (kaca, keramik, piring, gelas, guci, cermin, etalase, lampu, akuarium)",
        "Mesin, Sparepart & Barang Berat (mesin, genset, kompresor, pompa, panel, dinamo, alat proyek)",
        "Cairan, Kimia & Kemasan Botol (cat, oli, parfum, sirup, tinta, sabun cair, jerigen/drum)",
        "Muatan Berat (≥100 kg)",
      ],
      barangDisarankanDipacking: [
        "Furnitur & Perlengkapan Rumah (lemari, meja, sofa, kasur, kursi, rak)",
        "Banyak Koli & Muatan Usaha (≥5 koli, grosir, stok gudang/pabrik, UMKM, proyek)",
        "Barang Umum & Tekstil (pakaian, kain, sepatu, tas, buku, dokumen)",
      ],
      rumusPackingKayu:
        "(P + L + T cm) ÷ 3 × tarif acuan. Barang Umum: Rp3.000–4.500/cm; Mesin/Barang Berat: Rp8.000–12.000/cm. Belum termasuk ongkir cargo.",
      limaLangkahPesan: [
        "Pilih jenis packing",
        "Kirim foto & ukuran barang (P × L × T cm)",
        "Cek estimasi biaya packing",
        "Setujui penawaran",
        "Proses packing, lalu pengiriman",
      ],
    },
    layananPindahanResmi: {
      cakupan: "Pindahan Rumah, Kos & Kantor — Dari Jabotabek, melalui mitra angkutan SOLAP.",
      komponenEstimasi: [
        "01. Angkutan — tarif kendaraan per rit × jumlah rit.",
        "02. Tenaga angkat dan akses — cek kebutuhan tenaga, lantai atau lift, tol, dan parkir.",
        "03. Packing opsional — kardus atau peti kayu. Biaya hanya ditambahkan jika dipilih.",
      ],
      aturanPenting:
        "Tanpa packing, tidak ada biaya packing tambahan. Harga dan jadwal dikonfirmasi sebelum booking.",
      contohDaftarBarang:
        "Sofa (1× 200×80×80 cm, 35 kg = 1,280 m³) + Kardus (2× 60×40×40 cm, 10 kg = 0,192 m³) → Total contoh: 55 kg dan 1,472 m³.",
      caraPesan:
        "Buka bagian Pindahan Rumah, Kos & Kantor di website → Tab 2 (Cek Volume & Mobil) → Tab 3 (Minta Estimasi) untuk mendapat kode MOV-xxxx dan lanjut konfirmasi via WhatsApp.",
      dataYangDisiapkan: [
        "Nama, jumlah, dan foto barang",
        "Ukuran dan berat per barang",
        "Asal, tujuan, dan tanggal rencana",
        "Info lantai atau lift",
      ],
    },
    visiMisiResmi: {
      visi: "Menjadi mitra pengiriman cargo darat, udara, dan laut yang paling tepercaya, cepat, dan mudah dijangkau di Indonesia — menghubungkan bisnis maupun perorangan dari Tangerang Raya ke seluruh pelosok negeri.",
      pilar: ["Amanah", "Cepat", "Transparan", "Solutif"],
      misi: [
        "01. Pengiriman Multi-Moda Nasional (darat, udara, dan laut dari Tangerang Raya ke seluruh Indonesia).",
        "02. Tarif & Perhitungan Volume Transparan (Darat/Laut ÷4000, Udara ÷5000/÷6000).",
        "03. Booking Online & Pelacakan Mudah (kode BKG-xxxx, Issued/AWB/BL, cek resi kapan saja).",
        "04. Mitra Logistik Jangka Panjang untuk bisnis, UMKM, proyek, dan perorangan.",
      ],
    },
    jumlahDataLive: liveCounts,
  };

  if (activeMode === "admin") {
    baseInfo.modulCloudTerdeteksiOtomatis = modules;
    baseInfo.ringkasanAdminLive = {
      bookingPendingAtauConfirmed: (db.bookings || []).filter(
        (b: any) => b?.status === "pending" || b?.status === "confirmed"
      ).length,
      permintaanPindahanTotal: movingList.length,
      tarifVendorExcel: Array.isArray(db.vendorRates) ? db.vendorRates.length : 0,
      fiturAdminTerbaru: [
        "Dashboard CEO & Approval Center",
        "Keuangan, Finance Management & Mini-ERP v21",
        "Sales CRM Dashboard, Sumber Customer & Export Excel",
        "Otomatisasi Packing Cargo (Booking + Resi) & Manajemen Pindahan/Moving",
        "Upload Excel/CSV multi-vendor & Pricelist FTL per Kota/Kabupaten",
        "Sinkronisasi Google Cloud Firestore (akun tunggal CEO seman8693@gmail.com)",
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
  const movingList: any[] = Array.isArray(db.movingRequests) ? db.movingRequests : [];
  const shipments: any[] = Array.isArray(db.shipments) ? db.shipments : [];
  const bpjsList: any[] = Array.isArray(db.bpjsRequests) ? db.bpjsRequests : [];
  const builderList: any[] = Array.isArray(db.builderRequests) ? db.builderRequests : [];
  const websiteList: any[] = Array.isArray(db.websiteRequests) ? db.websiteRequests : [];
  const scrapList: any[] = Array.isArray(db.scrapRequests) ? db.scrapRequests : [];
  const sales: any[] = Array.isArray(db.sales) ? db.sales : [];
  const customers: any[] = Array.isArray(db.customers) ? db.customers : [];
  const kriLimit = Number(ctx?.ringkasanBisnis?.batasMinimumKRI ?? db.kriLimit ?? 5) || 5;

  // 1. Cek kode spesifik (BKG-, ISS-, MOV-, INV-, dan kode admin)
  const codeMatch = qRaw.toUpperCase().match(/\b(?:BKG|ISS|MOV|BPJ|BGN|WEB|BKS|INV)-[A-Z0-9-]+\b/);
  if (codeMatch) {
    const code = codeMatch[0];
    if (code.startsWith("MOV-")) {
      const found = movingList.find((r: any) => String(r?.id || "").toUpperCase() === code);
      if (found) {
        const estText = Number(found.totalEstimasi) > 0
          ? formatRpLocal(found.totalEstimasi)
          : "Menunggu konfirmasi mitra angkutan";
        return [
          `🏠 **Status Estimasi Pindahan: ${found.id}**`,
          `• Jenis: **Pindahan ${String(found.kategori || "rumah").toUpperCase()}**`,
          `• Status: **${String(found.status || "baru").replace(/_/g, " ").toUpperCase()}**`,
          `• Rute: ${found.asal || "Jabotabek"} → **${found.tujuan || "-"}**${found.tanggalRencana ? ` (Tgl: ${found.tanggalRencana})` : ""}`,
          `• Total Muatan: **${found.totalBeratKg || 0} kg** & **${Number(found.totalVolumeM3 || 0).toFixed(3).replace(".", ",")} m³**`,
          `• Armada: **${found.armadaDipilih || found.rekomendasiArmada || "-"}**`,
          `• Packing: **${found.packingOption === "tanpa_packing" ? "Tanpa Packing (Rp 0 tambahan)" : String(found.packingOption || "-").toUpperCase()}**`,
          `• Estimasi Biaya: **${estText}**`,
          activeMode === "admin" ? `• Customer: ${found.nama || "-"} (${found.hp || "-"})` : "",
          `_Harga dan jadwal dikonfirmasi sebelum booking._`,
        ].filter(Boolean).join("\n");
      }
      return `Kode estimasi pindahan **${code}** belum ditemukan di data website saat ini.`;
    }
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

  // 2. Kalkulator Volumetrik & Estimasi Packing Kayu langsung (jika user mengetik dimensi P x L x T)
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
    const avg = Math.round(((p + l + t) / 3) * 10) / 10;
    const isHeavy = /mesin|berat|genset|industri|kompresor/.test(q);
    const packMin = Math.round(avg * (isHeavy ? 8000 : 3000));
    const packMax = Math.round(avg * (isHeavy ? 12000 : 4500));
    const lines = [
      `📐 **Hasil Hitung Volumetrik & Kubikasi (${p} × ${l} × ${t} cm)**`,
      `• Volume kubikasi (FTL / Pindahan): **${m3} m³**`,
      `• Darat & Kapal Laut (÷4000): **${w4000} kg** _(lead time dari pickup / keberangkatan kapal)_`,
      `• Udara Express (÷5000): **${w5000} kg** _(lead time dari keberangkatan pesawat)_`,
      `• Udara Reguler (÷6000): **${w6000} kg** _(lead time dari keberangkatan pesawat)_`,
      `• **Estimasi Packing Kayu (${isHeavy ? "Mesin/Berat" : "Barang Umum"}):** rata-rata ${avg} cm → **${formatRpLocal(packMin)} – ${formatRpLocal(packMax)}** _(terpisah dari ongkir)_`,
      `• Berat tagihan (chargeable) adalah yang **terbesar** antara berat aktual vs berat volumetrik.`,
    ];
    return lines.join("\n");
  }

  // 2b. Layanan & Panduan Packing Barang
  if (/packing|kemas|kardus|bubble|peti\s*kayu|kayu|stretch|pallet|palet|pecah\s*belah|fragile/.test(q)) {
    return [
      `📦 **Layanan & Panduan Packing Barang SOLAP**`,
      `**Arti packing:** Perlindungan tambahan di luar kemasan bawaan agar barang lebih aman dari benturan, getaran, debu, kelembapan, dan tumpukan selama pengiriman. Biaya packing dihitung **terpisah** dari ongkir.`,
      ``,
      `**5 Jenis Packing:**`,
      `• **Packing Kardus** — pakaian, dokumen, barang umum & kemasan pabrik.`,
      `• **Bubble Wrap** — peredam benturan untuk kaca, keramik & elektronik.`,
      `• **Packing Kayu** — rangka peti kuat untuk TV, monitor, mesin & barang rapuh/berat.`,
      `• **Stretch Film** — plastik lilit untuk menyatukan koli & tahan debu/cipratan ringan.`,
      `• **Packing Pallet** — tatakan kayu/plastik untuk banyak koli & muatan usaha.`,
      ``,
      `**Barang yang WAJIB dipacking:** Elektronik & layar (TV/laptop/AC/kulkas), kaca/pecah belah, mesin/sparepart/berat, cairan/kimia/botol, dan muatan ≥100 kg.`,
      `**DISARANKAN:** Furnitur, banyak koli/muatan usaha (≥5 koli), serta barang umum & tekstil.`,
      ``,
      `**Rumus Estimasi Packing Kayu:** \`(P + L + T cm) ÷ 3 × tarif acuan\``,
      `• Barang umum: **Rp3.000–4.500/cm** | Mesin/barang berat: **Rp8.000–12.000/cm** _(belum termasuk ongkir)_.`,
      `• Ketik ukuran misalnya \`100x50x60 packing kayu\` untuk hitung otomatis, atau buka bagian **Panduan Packing** di website.`,
      `• **5 Langkah pesan:** Pilih jenis packing → kirim foto & ukuran → cek estimasi → setujui penawaran → packing lalu kirim.`,
    ].join("\n");
  }

  // 2c. Layanan Pindahan Rumah, Kos & Kantor (Moving)
  if (/pindah|moving|kos\b|kost\b|rumah|kantor|sofa|angkut|tenaga\s*angkat|\brit\b/.test(q)) {
    return [
      `🏠 **Layanan Pindahan Rumah, Kos & Kantor (Moving) — Dari Jabotabek**`,
      `Cek kendaraan, tenaga angkat, dan opsi packing sesuai kebutuhan melalui **mitra angkutan SOLAP**.`,
      ``,
      `**Apa yang masuk estimasi?**`,
      `• **01. Angkutan:** Tarif kendaraan per rit × jumlah rit.`,
      `• **02. Tenaga angkat & akses:** Kebutuhan tenaga, lantai atau lift, tol, dan parkir.`,
      `• **03. Packing opsional:** Kardus atau peti kayu. Biaya hanya ditambahkan jika dipilih.`,
      ``,
      `**Contoh daftar barang (ilustrasi di website):**`,
      `• Sofa: 1× (200×80×80 cm, 35 kg) = **1,280 m³**`,
      `• Kardus: 2× (60×40×40 cm, 10 kg) = **0,192 m³**`,
      `• Total contoh: **55 kg dan 1,472 m³**`,
      ``,
      `**Cara minta estimasi:** Buka bagian **Pindahan** di website → Tab **Cek Volume & Mobil** → Tab **Minta Estimasi** (mendapat kode **MOV-xxxx**). Siapkan nama, jumlah & foto barang, ukuran/berat, asal-tujuan, tanggal, serta info lantai/lift.`,
      `• **Penting:** _Tanpa packing, tidak ada biaya packing tambahan. Harga dan jadwal dikonfirmasi sebelum booking._`,
      `• Konsultasi WhatsApp: **${hp}**.`,
    ].join("\n");
  }

  // 2d. FTL / Full Truck Load & Kubikasi
  if (/\b(ftl|full\s*truck|cbm|m3|wingbox|tronton|fuso|cde|cdd|blind\s*van|pickup|engkel)\b/.test(q)) {
    const fc = db.ftlConfig && typeof db.ftlConfig === "object" ? db.ftlConfig : {};
    const fl = Array.isArray(fc.fleets) ? fc.fleets.filter((f: any) => f && f.active !== false) : [];
    const pr = Array.isArray(fc.promos) ? fc.promos.filter((p: any) => p && p.active !== false) : [];
    return [
      `🚛 **FTL (Full Truck Load) & Kalkulator Kubikasi SOLAP**`,
      `• Rumus kubikasi: **(P × L × T cm × Qty) ÷ 1.000.000 = m³**.`,
      `• Pilihan armada aktif: **${fl.length || 8} tipe** (Blind Van, Pickup Box/Bak, CDE Engkel Box/Bak Terbuka, CDD, Fuso, Tronton, hingga Wingbox).`,
      `• Promo FTL aktif di sistem: **${pr.length} promo**.`,
      `• Gunakan bagian **Kalkulator FTL & Hitungan Kubikasi** di halaman utama untuk rekomendasi truk otomatis dan lanjut booking online.`,
    ].join("\n");
  }

  // 2e. Visi & Misi
  if (/visi|misi|tentang\s*kami|siapa\s*solap|perusahaan\s*apa|profil/.test(q)) {
    return [
      `🎯 **Visi & Misi Solution All People (SOLAP)**`,
      `**Visi:** Menjadi mitra pengiriman cargo darat, udara, dan laut yang paling tepercaya, cepat, dan mudah dijangkau di Indonesia — menghubungkan bisnis maupun perorangan dari Tangerang Raya ke seluruh pelosok negeri.`,
      `**Pilar:** Amanah · Cepat · Transparan · Solutif`,
      ``,
      `**Misi:**`,
      `• **01.** Pengiriman multi-moda nasional (darat, udara, laut) yang aman dan tepat waktu.`,
      `• **02.** Tarif & perhitungan volumetrik transparan (Darat/Laut ÷4000, Udara ÷5000/÷6000).`,
      `• **03.** Booking online mudah (kode **BKG-xxxx**), penerbitan Issued/AWB/BL & cek resi kapan saja.`,
      `• **04.** Mitra logistik jangka panjang untuk UMKM, perusahaan, dan proyek.`,
    ].join("\n");
  }

  // 2f. 5 Pertanyaan Utama (FAQ)
  if (/faq|pertanyaan\s*utama|jangkauan|ke\s*mana\s*saja|bisa\s*kirim/.test(q)) {
    return [
      `❓ **5 Pertanyaan Utama Tentang SOLAP**`,
      `1. **SOLAP itu perusahaan apa?** Penyedia layanan koordinasi pengiriman cargo darat, udara, dan laut dari Tangerang Raya & Jabodetabek ke seluruh Indonesia.`,
      `2. **Bisa kirim ke mana saja?** Seluruh kota dan pulau di Indonesia (partai kecil LTL maupun penuh FTL).`,
      `3. **Berapa biayanya?** Menyesuaikan rute, moda, dan berat terbesar (aktual vs volumetrik ÷4000 / ÷5000 / ÷6000).`,
      `4. **Bagaimana cara pesan?** Cek ongkir → Booking Online (kode **BKG-xxxx**) → Konfirmasi WA **${hp}** → Pickup & terbit Issued/AWB/BL.`,
      `5. **Bagaimana cek paket?** Gunakan tombol **Cek Resi** di bagian atas atau ketik kode \`BKG-xxxx\` / \`ISS-KRM-xxxx\` / \`MOV-xxxx\` di chat ini.`,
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

  // 6. Jasa BPJS (hanya mode admin — tidak ditampilkan di asisten website publik)
  if (activeMode === "admin" && /bpjs|jht|kpj|pencairan|klaim|pengkinian|resign|phk/.test(q)) {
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

  // 7. Jasa Tukang Bangunan (hanya mode admin)
  if (activeMode === "admin" && /tukang|bangunan|renovasi|keramik|granit|plafon|gypsum|baja ringan|kanopi|\bcat\b|plumbing|listrik|borongan|harian|survei|rab/.test(q)) {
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

  // 7b. Jasa Pembuatan Website (hanya mode admin)
  if (activeMode === "admin" && /website|\bweb\b|domain|\.com|\.id|hosting|cms|landing\s*page|toko\s*online|bikin\s*web|buat\s*web|499/.test(q)) {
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

  // 7c. Pembelian Barang Bekas (hanya mode admin)
  if (activeMode === "admin" && /bekas|limbah|baterai|batre|\baki\b|elektronik|rongsok|scrap|e-?waste|beli\s*barang\s*bekas|jual\s*barang\s*bekas|tembaga|besi\s*tua/.test(q)) {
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
      const totInv = ctxSummary.totalTransaksiInvoice ?? sales.length;
      const totCust = ctxSummary.totalPelanggan ?? customers.length;
      const totShip = ctxSummary.totalPengirimanAktif ?? shipments.length;
      const totRates = ctxSummary.totalTarifOngkir ?? rates.length;
      const totVendor = ctxSummary.totalTarifVendorExcel ?? vendorRates.length;
      const totBkg = bookings.length;
      return [
        `📊 **Asisten Lokal SOLAP Cargo — Ringkasan Data Live (Admin)**`,
        `• Pelanggan CRM: **${totCust}** | Invoice Cargo: **${totInv}** | Booking & Issued: **${totBkg}**`,
        `• Tarif Ongkir: **${totRates}** | Tarif Vendor Excel: **${totVendor}** | Pengiriman & Resi Aktif: **${totShip}**`,
        ``,
        `**Contoh pertanyaan yang bisa saya jawab langsung dari data aplikasi:**`,
        `• \`ringkasan invoice\` / \`status booking\` / \`status pengiriman\``,
        `• \`tarif ongkir\` / \`vendor termurah\` / \`100x80x60\``,
        `• Ketik kode langsung: \`BKG-xxxx\`, \`ISS-KRM-xxxx\`, \`SOLAP-xxxx\`, atau \`INV-KRM-xxxx\``,
      ].join("\n");
    }
    const svcLines = [
      `• **Cargo LTL (Darat, Udara, Laut)** — Darat/Laut ÷4000, Udara ÷5000/÷6000`,
      `• **Cargo FTL & Kalkulator Kubikasi** — Blind Van hingga Wingbox`,
      `• **Layanan & Panduan Packing Barang** — 5 jenis packing, barang wajib & estimasi kayu`,
      `• **Layanan Pindahan Rumah, Kos & Kantor (Moving)** — dari Jabotabek, hitung m³ & cek armada`,
      `• **5 Pertanyaan Utama (FAQ), Pricelist & Katalog, Portofolio & Mitra**`,
      `• **Visi & Misi, Cek Resi & Peta Lokasi Kantor**`,
    ];
    return [
      `👋 **Halo! Saya Asisten Resmi SOLAP (${company.nama || "Solution All People"})**`,
      `Saya menjawab langsung sesuai informasi yang tampil di website publik ini:`,
      ...svcLines,
      ``,
      `**Coba tanyakan:**`,
      `• \`rumus volumetrik\` atau ketik ukuran \`100x80x60\``,
      `• \`info packing\` / \`barang wajib dipacking\` / \`100x50x60 packing kayu\``,
      `• \`info pindahan\` / \`cek armada FTL\` / \`tarif ongkir\``,
      `• \`visi & misi\` / \`FAQ\` / \`alamat & whatsapp\``,
      `• Atau ketik kode langsung: \`BKG-xxxx\`, \`ISS-KRM-xxxx\`, atau \`MOV-xxxx\``,
    ].join("\n");
  }

  // Fallback lokal yang jujur & 100% sesuai isi website publik
  return [
    `ℹ️ Saya menjawab sesuai informasi resmi yang ada di website publik SOLAP. Pertanyaan "${qRaw}" belum cocok dengan kata kunci spesifik saat ini.`,
    activeMode === "admin"
      ? `Silakan coba: **ringkasan**, **invoice**, **tarif ongkir**, **booking cargo**, **packing**, **pindahan**, **rumus volumetrik**, **alamat**, atau ketik kode \`BKG-\` / \`ISS-\` / \`MOV-\` / \`INV-\`.`
      : `Silakan coba: **tarif ongkir**, **rumus volumetrik** (mis. \`100x80x60\`), **packing barang**, **pindahan rumah/kos/kantor**, **FTL & kubikasi**, **FAQ**, **visi & misi**, **alamat & wa**, atau ketik kode \`BKG-\` / \`ISS-\` / \`MOV-\`.`,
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

    // For exact tracking codes or dimension calculations, answer deterministically first
    const upperQ = latestMessage.text.toUpperCase();
    const isCodeOrDimension =
      /\b(?:BKG|ISS|MOV|INV)-[A-Z0-9-]+\b/.test(upperQ) ||
      /(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)/.test(latestMessage.text.toLowerCase());

    if (isCodeOrDimension) {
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
    }

    const ai = createGeminiClient();
    if (ai) {
      const sys = [
        "SOP RESMI ASISTEN WEBSITE PUBLIK SOLAP (Solution All People):",
        "1. Jawab HANYA berdasarkan informasi yang benar-benar ada di website publik SOLAP: Cargo LTL (Darat, Udara, Laut), Cargo FTL & Kubikasi (Blind Van s/d Wingbox), Layanan & Panduan Packing Barang (arti packing, 5 jenis packing, barang WAJIB vs DISARANKAN, rumus kayu (P+L+T)÷3×tarif acuan, 5 langkah pesan), Layanan Pindahan Rumah/Kos/Kantor (Moving dari Jabotabek, 3 komponen estimasi, contoh 55 kg & 1,472 m³, aturan 'tanpa packing tidak ada biaya packing tambahan', kode MOV-xxxx), 5 Pertanyaan Utama (FAQ), Pricelist & Katalog, Portofolio & Mitra, Visi & Misi, Cek Resi/Booking/Issued (BKG-xxxx / ISS-KRM-xxxx), serta Alamat & Kontak resmi.",
        "2. DILARANG menyebutkan layanan di luar website publik (seperti BPJS, tukang bangunan, jasa website, barang bekas, alat K3/APAR) saat mode catalog.",
        "3. DILARANG mengarang tarif, diskon, estimasi waktu, nomor rekening, atau janji di luar data yang diberikan. Jika rute/tarif belum ada di data live, katakan dengan jujur dan arahkan ke Kalkulator Ongkir, Formulir Booking/Estimasi di website, atau WhatsApp resmi 0856-9431-0979.",
        activeMode === "catalog"
          ? "4. MODE PUBLIK (CATALOG): Jangan pernah membocorkan data internal admin (omzet, profit, modal, biaya vendor, data pribadi pelanggan lain, atau menu admin)."
          : "4. MODE ADMIN: Boleh merujuk ringkasan operasional yang tersedia di data live.",
        "5. Gunakan bahasa Indonesia yang ramah, ringkas, jelas, dan mudah dibaca (gunakan poin seperlunya).",
        "DATA RESMI REAL-TIME WEBSITE PUBLIK SOLAP:",
        JSON.stringify(dynamicKnowledge),
      ].join("\n\n");

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: "gemini-helium",
          system_instruction: sys,
          input: trimmedHistory.map((m) => `${m.role === "user" ? "Pengguna" : "SOLAP"}: ${m.text}`).join("\n\n"),
          store: false,
        })
      );
      const reply = String(interaction.output_text || "").trim();
      if (reply) {
        return res.json({
          reply,
          model: "gemini-helium",
          autoUpdated: true,
        });
      }
    }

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
    console.error("Assistant error:", err);
    return res.status(500).json({
      error: err?.message || "Terjadi gangguan saat memproses pertanyaan Anda. Silakan coba lagi.",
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
    app.get("/.well-known/assetlinks.json", (req, res) => {
      const candidates = [
        path.join(distPath, ".well-known", "assetlinks.json"),
        path.join(prebuiltPath, ".well-known", "assetlinks.json"),
      ];
      const filePath = candidates.find((p) => fs.existsSync(p));
      if (!filePath) return res.status(404).json({ error: "assetlinks.json not found" });
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
      return res.sendFile(filePath);
    });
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
