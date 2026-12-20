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
  slogan: 'Distributor & Procurement Perlengkapan K3 & Alat Pemadam Terpercaya',
  alamat: 'Kawasan Industri & Pergudangan Blok A4 No. 12, Cikarang - Bekasi',
  hp: '6285694310979',
  wa: '6285694310979',
  email: 'procurement@solutionallpeople.co.id',
  bank: 'BCA 8830192831 a/n CV. Solution All People'
};

const INITIAL_SHIPMENTS: any[] = [];

const INITIAL_SHIPPING_RATES: any[] = [];

function getInitialDb() {
  return {
    products: INITIAL_PRODUCTS,
    customers: INITIAL_CUSTOMERS,
    sales: INITIAL_SALES,
    chats: INITIAL_CHATS,
    shipments: INITIAL_SHIPMENTS,
    shippingRates: INITIAL_SHIPPING_RATES,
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
