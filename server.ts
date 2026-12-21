import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import { GoogleGenAI } from "@google/genai";
import { createServer as createViteServer } from "vite";

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "20mb" }));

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
  nama: 'CV. SOLUTION ALL PEOPLE',
  slogan: 'Cargo Darat, Udara, Laut & Pengadaan Perlengkapan K3 Terpercaya',
  alamat: 'Palanyar, Kec. Cipeucang, Kabupaten Pandeglang, Banten 14722',
  hp: '0856-9431-0979',
  wa: '6285694310979',
  email: 'procurement@solutionallpeople.co.id',
  bank: 'BCA 8830192831 a/n CV. Solution All People'
};

const INITIAL_SHIPMENTS: any[] = [];

const INITIAL_SHIPPING_RATES: any[] = [];

const INITIAL_VENDOR_RATES: any[] = [];

const INITIAL_BOOKINGS: any[] = [];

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
  const patch: Record<string, any> = {};
  if ("products" in body) {
    if (!Array.isArray(body.products)) return null;
    patch.products = body.products;
  }
  if ("sales" in body) {
    if (!Array.isArray(body.sales)) return null;
    patch.sales = body.sales;
  }
  if ("customers" in body) {
    if (!Array.isArray(body.customers)) return null;
    patch.customers = body.customers;
  }
  if ("shipments" in body) {
    if (!Array.isArray(body.shipments)) return null;
    patch.shipments = body.shipments;
  }
  if ("shippingRates" in body) {
    if (!Array.isArray(body.shippingRates)) return null;
    patch.shippingRates = body.shippingRates;
  }
  if ("vendorRates" in body) {
    if (!Array.isArray(body.vendorRates)) return null;
    patch.vendorRates = body.vendorRates;
  }
  if ("bookings" in body) {
    if (!Array.isArray(body.bookings)) return null;
    patch.bookings = body.bookings;
  }
  if ("chats" in body) {
    if (!body.chats || typeof body.chats !== "object" || Array.isArray(body.chats)) return null;
    patch.chats = body.chats;
  }
  if ("auth" in body) {
    if (!body.auth || typeof body.auth !== "object" || Array.isArray(body.auth)) return null;
    patch.auth = body.auth;
  }
  if ("company" in body) {
    if (!body.company || typeof body.company !== "object" || Array.isArray(body.company)) return null;
    patch.company = body.company;
  }
  if ("kpiTarget" in body) {
    if (typeof body.kpiTarget !== "number" || !Number.isFinite(body.kpiTarget)) return null;
    patch.kpiTarget = body.kpiTarget;
  }
  if ("kriLimit" in body) {
    if (typeof body.kriLimit !== "number" || !Number.isFinite(body.kriLimit)) return null;
    patch.kriLimit = body.kriLimit;
  }
  return patch;
}

// Routes
app.get("/api/store-data", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const db = readDb();
  res.json(db);
});

app.post("/api/store-data", (req, res) => {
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

app.post("/api/products", (req, res) => {
  const { products } = req.body || {};
  if (Array.isArray(products)) {
    const db = readDb();
    db.products = products;
    db.updatedAt = new Date().toISOString();
    writeDb(db);
    return res.json({ success: true, products });
  }
  res.status(400).json({ error: "Invalid products" });
});

app.post("/api/reset-data", (req, res) => {
  const defaultDb = getInitialDb();
  writeDb(defaultDb);
  res.json({ success: true, db: defaultDb });
});

app.post("/api/bookings", (req, res) => {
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
  let code = String(body.id || "").trim().toUpperCase();
  if (!code || bookings.some((b: any) => b.id === code)) {
    const tag = moda === "udara" ? "UDR" : moda === "laut" ? "LUT" : "DRT";
    code = `BKG-${tag}-${Math.floor(1000 + Math.random() * 9000)}`;
  }
  const nowStr = new Date().toLocaleString("id-ID");
  const booking = {
    id: code,
    noIssued: "",
    status: body.status === "confirmed" ? "confirmed" : "pending",
    moda,
    pengirim,
    hp,
    email: String(body.email || "").trim().slice(0, 120),
    penerima: String(body.penerima || "").trim().slice(0, 120),
    hpPenerima: String(body.hpPenerima || "").trim().slice(0, 40),
    asal,
    tujuan,
    alamatPickup: String(body.alamatPickup || "").trim().slice(0, 300),
    jenisBarang: String(body.jenisBarang || "Barang Cargo").trim().slice(0, 160),
    koli: Math.max(1, Number(body.koli) || 1),
    beratKg: w.beratKg,
    panjangCm: w.p,
    lebarCm: w.l,
    tinggiCm: w.t,
    divisorVolumetrik: w.divisor,
    volumeM3: w.volumeM3,
    beratVolumetrik: w.beratVolumetrik,
    beratChargeable: w.beratChargeable,
    tglKirim: String(body.tglKirim || "").trim().slice(0, 40),
    catatan: String(body.catatan || "").trim().slice(0, 500),
    transporter: String(body.transporter || "").trim().slice(0, 120),
    driverArmada: String(body.driverArmada || "").trim().slice(0, 120),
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

app.get("/api/bookings/track/:code", (req, res) => {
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

function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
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

app.post("/api/ai/assistant", async (req, res) => {
  try {
    const ai = createGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error:
          "Kunci API Gemini belum dikonfigurasi di server. Silakan periksa GEMINI_API_KEY di panel Settings > Secrets.",
      });
    }

    const { messages, mode, systemContext } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Pesan pertanyaan tidak boleh kosong." });
    }

    const trimmedHistory = messages
      .slice(-10)
      .map((m: any) => ({
        role: m?.role === "assistant" ? "Asisten AI SOLAP" : "Pengguna",
        text: String(m?.text || "").trim().slice(0, 2000),
      }))
      .filter((m: any) => m.text.length > 0);

    if (trimmedHistory.length === 0) {
      return res.status(400).json({ error: "Pertanyaan tidak valid." });
    }

    const latestMessage = trimmedHistory[trimmedHistory.length - 1];
    const priorHistory = trimmedHistory.slice(0, -1);

    const activeMode = mode === "admin" ? "admin" : "catalog";
    const serializedContext = JSON.stringify(systemContext || {}, null, 2).slice(0, 24000);

    const systemInstruction = `Kamu adalah Asisten AI resmi di dalam sistem **Solution All People (SOLAP)** — perusahaan trading, pengadaan perlengkapan K3 & APAR, serta layanan logistik cargo SOLAP (Darat, Udara, Laut).

Peranmu adalah menjawab pertanyaan pengguna di dalam sistem dengan akurat, ramah, ringkas, dan menggunakan Bahasa Indonesia yang jelas dan profesional.

Mode Aktif Pengguna: ${activeMode === "admin" ? "DASHBOARD ADMIN (Pengelola internal)" : "KATALOG PELANGGAN (Publik / Pembeli)"}.

Aturan Penting:
1. Jawab HANYA berdasarkan data sistem aktual yang diberikan di bawah ini serta panduan resmi SOLAP. Jangan mengarang harga produk, stok, tarif ongkir, atau nomor resi yang tidak ada di data.
2. Semua ekspedisi/kurir pengiriman dalam sistem menggunakan layanan SOLAP (SOLAP Cargo, SOLAP Express, SOLAP Air Cargo, SOLAP Sea Cargo, SOLAP Direct).
3. Jika mode = "catalog", JANGAN membocorkan data internal rahasia admin seperti harga modal (hargaModal), margin keuntungan/profit, data omzet internal, atau kredensial login admin. Fokus bantu pelanggan tentang spesifikasi produk, harga jual & diskon, minimal order, tarif pengiriman SOLAP, pelacakan resi yang ditanyakan, dan cara memesan/menggunakan katalog.
4. Jika mode = "admin", kamu boleh membantu admin menganalisis data inventaris, stok menipis (di bawah batas minimum KRI), ringkasan penjualan/profit, tarif ongkir SOLAP, status resi pengiriman, dan panduan menggunakan fitur Admin (seperti Export/Import Excel, Share Katalog Publik, Cetak Invoice/Surat Jalan, dan Restock).
5. Gunakan format poin-poin singkat yang mudah dibaca jika menjelaskan beberapa item atau angka Rupiah.

DATA SISTEM AKTUAL (LIVE):
${serializedContext}`;

    const formattedInput =
      priorHistory.length > 0
        ? `Riwayat Percakapan Sebelumnya:\n${priorHistory
            .map((m) => `${m.role}: ${m.text}`)
            .join("\n")}\n\nPertanyaan Terbaru Pengguna:\n${latestMessage.text}`
        : latestMessage.text;

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: formattedInput,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: "low" },
        store: false,
      })
    );

    const replyText = interaction.output_text?.trim();
    if (!replyText) {
      return res.status(502).json({
        error: "Asisten AI tidak mengembalikan jawaban. Silakan coba ajukan pertanyaan lagi.",
      });
    }

    return res.json({
      reply: replyText,
      model: "gemini-4-hydrogen",
    });
  } catch (err: any) {
    console.error("AI Assistant error:", err);
    const status = err?.status || err?.statusCode || 500;
    const rawMsg = String(err?.message || "");

    if (status === 401 || status === 403 || rawMsg.includes("API_KEY_INVALID") || rawMsg.includes("PERMISSION_DENIED")) {
      return res.status(status).json({
        error: "Akses Gemini API ditolak atau API Key tidak valid. Periksa API Key di panel Settings > Secrets.",
      });
    }
    if (status === 429 || rawMsg.includes("RESOURCE_EXHAUSTED")) {
      return res.status(429).json({
        error: "Kuota permintaan AI sedang penuh (Rate Limit). Tunggu sebentar atau periksa tier API key di Settings > Secrets.",
      });
    }
    return res.status(500).json({
      error: "Terjadi gangguan saat menghubungi Asisten AI. Silakan coba beberapa saat lagi.",
    });
  }
});

function getPublicBaseUrl(req: express.Request) {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, "");
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.get("host") || "").split(",")[0].trim();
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
      solution_id: "gmp_mcp_codeassist_v1_aistudio",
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
