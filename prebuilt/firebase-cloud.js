import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  writeBatch,
  query,
  limit,
  onSnapshot,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js";

const OperationType = {
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LIST: "list",
  GET: "get",
  WRITE: "write",
};

const ADMIN_EMAIL = "seman8693@gmail.com";
const DEFAULT_LIMIT = 300;
const BATCH_CHUNK = 350;

let app = null;
let auth = null;
let db = null;
let googleProvider = null;
let currentUser = null;
let authReady = false;
let initDone = false;
let pendingPatch = {};
let debounceTimer = null;
const listeners = new Set();

function notify() {
  const snapshot = getState();
  listeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // ignore subscriber errors
    }
  });
  try {
    window.dispatchEvent(new CustomEvent("solap-cloud-auth-changed", { detail: snapshot }));
  } catch {}
}

function getState() {
  const email = currentUser?.email || "";
  const verified = Boolean(currentUser?.emailVerified);
  return {
    ready: initDone && authReady,
    signedIn: Boolean(currentUser),
    email,
    displayName: currentUser?.displayName || "",
    emailVerified: verified,
    isAdmin: Boolean(currentUser && verified && email.toLowerCase() === ADMIN_EMAIL),
  };
}

function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error:", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function safeId(raw, fallbackPrefix = "ITEM") {
  const cleaned = String(raw || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 120);
  return cleaned || `${fallbackPrefix}_${Date.now()}_${Math.floor(Math.random() * 999)}`;
}

function trunc(val, maxLen) {
  return String(val ?? "").trim().slice(0, maxLen);
}

function nonNeg(val, fallback = 0, maxVal = 100000000000) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, maxVal) : fallback;
}

function sanitizePublicPayload(item, isPublicCreate, extra = {}) {
  const src = item && typeof item === "object" ? { ...item } : {};
  if (isPublicCreate) {
    src.status = "pending";
    if ("catatanAdmin" in src || extra.clearAdminNote) src.catatanAdmin = "";
    if ("noIssued" in src || extra.clearIssued) src.noIssued = "";
    if (extra.clearLinks) {
      src.shipmentId = "";
      src.invoiceId = "";
    }
  }
  const priorityKeys = [
    "id", "noIssued", "status", "trackingStatus", "stageIndex", "podLocked",
    "moda", "tipeMuatan", "pengirim", "hp", "email", "penerima", "hpPenerima",
    "asal", "tujuan", "alamatPickup", "jenisBarang", "koli", "beratKg",
    "panjangCm", "lebarCm", "tinggiCm", "divisorVolumetrik", "volumeM3",
    "beratVolumetrik", "beratChargeable", "tarifPerKg", "ongkirBorongan",
    "biayaPacking", "asuransi", "diskonNominal", "totalTagihan", "estimasiBiaya",
    "packingRequired", "packingRequirementLabel", "packingCategory", "packingType",
    "packingLabel", "packingRecommendation", "packingRateTier", "packingAvgCm",
    "packingEstMin", "packingEstMax", "packingStatus", "packingNote",
    "packingUpdatedAt", "promoLabel", "promoFtlLabel", "armadaId", "armadaNama",
    "armadaFtlId", "armadaFtlNama", "kabupaten", "multiDropCount", "multiDropFee",
    "milestones", "auditLogs", "mediaItems", "sumber", "createdAt", "updatedAt"
  ];
  const out = {};
  const addEntry = (k, v) => {
    if (Object.keys(out).length >= 59) return;
    if (k === "__proto__" || k === "constructor" || k === "prototype") return;
    if (v === undefined) return;
    out[k] = v;
  };
  for (const pk of priorityKeys) {
    if (pk in src) addEntry(pk, src[pk]);
  }
  for (const [k, v] of Object.entries(src)) {
    if (!(k in out)) addEntry(k, v);
  }
  return out;
}

function ensurePrefixId(raw, prefix) {
  const base = String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "_").slice(0, 28);
  const full = base.startsWith(prefix + "-") ? base : `${prefix}-${Math.floor(1000 + Math.random() * 9000)}`;
  return full.slice(0, 32);
}

function normModa(val) {
  const m = String(val || "darat").toLowerCase();
  if (m === "udara" || m === "air") return "udara";
  if (m === "laut" || m === "kapal" || m === "sea") return "laut";
  return "darat";
}

function normBookingStatus(val) {
  const st = String(val || "pending").toLowerCase();
  if (st === "confirmed" || st === "issued" || st === "cancelled") return st;
  return "pending";
}

function mapProductDoc(item) {
  const id = safeId(item?.id, "PRD");
  return {
    id,
    data: {
      id,
      nama: trunc(item?.nama || item?.name || "Produk SOLAP", 200) || "Produk SOLAP",
      kategori: trunc(item?.kategori || "", 100),
      hargaJual: nonNeg(item?.hargaJual, 0),
      stok: nonNeg(item?.stok, 0),
      payload: item && typeof item === "object" ? item : {},
      updatedAt: serverTimestamp(),
    },
  };
}

function mapShippingRateDoc(item) {
  const id = safeId(item?.id, "RATE");
  return {
    id,
    data: {
      id,
      asal: trunc(item?.asal || "Tangerang Raya", 120) || "Tangerang Raya",
      tujuan: trunc(item?.tujuan || "Indonesia", 120) || "Indonesia",
      kategoriRute: normModa(item?.kategoriRute || item?.moda),
      hargaPerKg: nonNeg(item?.hargaPerKg, 0),
      minBerat: nonNeg(item?.minBerat, 1),
      leadTime: trunc(item?.leadTime || "-", 80),
      vendorName: trunc(item?.vendorName || "", 120),
      kurir: trunc(item?.kurir || "SOLAP Cargo", 120),
      layanan: trunc(item?.layanan || "Reguler Cargo", 120),
      catatan: trunc(item?.catatan || "", 400),
      updatedAt: serverTimestamp(),
    },
  };
}

function mapVendorRateDoc(item) {
  const id = safeId(item?.id, "VR");
  return {
    id,
    data: {
      id,
      vendorName: trunc(item?.vendorName || "Vendor Umum", 120) || "Vendor Umum",
      asal: trunc(item?.asal || "Tangerang Raya", 120) || "Tangerang Raya",
      tujuan: trunc(item?.tujuan || "Indonesia", 120) || "Indonesia",
      kategoriRute: normModa(item?.kategoriRute || item?.moda),
      hargaPerKg: nonNeg(item?.hargaPerKg, 0),
      minBerat: nonNeg(item?.minBerat, 1),
      leadTime: trunc(item?.leadTime || "-", 80),
      layanan: trunc(item?.layanan || "Reguler Cargo", 120),
      catatan: trunc(item?.catatan || "", 400),
      updatedAt: serverTimestamp(),
    },
  };
}

function mapBookingDoc(item, isPublicCreate = false) {
  const id = isPublicCreate ? ensurePrefixId(item?.id, "BKG") : safeId(item?.id, "BKG");
  const moda = normModa(item?.moda);
  const leadNote =
    moda === "udara"
      ? "Dihitung dari keberangkatan pesawat"
      : moda === "laut"
      ? "Dihitung dari keberangkatan kapal"
      : "Dihitung dari pickup";
  const rawHp = trunc(item?.hp || "", 40);
  const safeHp = rawHp.length >= 5 ? rawHp : "00000";
  return {
    id,
    data: {
      id,
      noIssued: isPublicCreate ? "" : trunc(item?.noIssued || "", 80),
      status: isPublicCreate ? "pending" : normBookingStatus(item?.status),
      moda,
      pengirim: trunc(item?.pengirim || "Pelanggan", 120) || "Pelanggan",
      hp: safeHp,
      asal: trunc(item?.asal || "Tangerang Raya", 120) || "Tangerang Raya",
      tujuan: trunc(item?.tujuan || "Indonesia", 120) || "Indonesia",
      jenisBarang: trunc(item?.jenisBarang || "Barang Cargo", 160),
      koli: nonNeg(item?.koli, 1),
      beratKg: nonNeg(item?.beratKg, 0),
      panjangCm: nonNeg(item?.panjangCm, 0),
      lebarCm: nonNeg(item?.lebarCm, 0),
      tinggiCm: nonNeg(item?.tinggiCm, 0),
      divisorVolumetrik: nonNeg(item?.divisorVolumetrik, moda === "udara" ? 6000 : 4000),
      volumeM3: nonNeg(item?.volumeM3, 0),
      beratVolumetrik: nonNeg(item?.beratVolumetrik, 0),
      beratChargeable: nonNeg(item?.beratChargeable, 0),
      leadTimeNote: trunc(item?.leadTimeNote || leadNote, 120),
      totalTagihan: nonNeg(item?.totalTagihan, 0),
      payload: sanitizePublicPayload(item, isPublicCreate, { clearIssued: true, clearLinks: true }),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  };
}

function mapShipmentDoc(item) {
  const id = safeId(item?.id, "SHP");
  return {
    id,
    data: {
      id,
      noResi: trunc(item?.noResi || id, 100),
      status: trunc(item?.status || "diproses", 60),
      payload: item && typeof item === "object" ? item : {},
      updatedAt: serverTimestamp(),
    },
  };
}

function mapCustomerDoc(item) {
  const id = safeId(item?.id, "CUST");
  return {
    id,
    data: {
      id,
      nama: trunc(item?.nama || item?.name || "Customer", 150) || "Customer",
      payload: item && typeof item === "object" ? item : {},
      updatedAt: serverTimestamp(),
    },
  };
}

function mapSaleDoc(item) {
  const id = safeId(item?.id, "INV");
  return {
    id,
    data: {
      id,
      status: trunc(item?.status || "pending", 40),
      payload: item && typeof item === "object" ? item : {},
      updatedAt: serverTimestamp(),
    },
  };
}

function normBpjsStatus(val) {
  const st = String(val || "pending").toLowerCase();
  if (st === "proses" || st === "selesai" || st === "batal") return st;
  return "pending";
}

function mapBpjsDoc(item, isPublicCreate = false) {
  const id = isPublicCreate ? ensurePrefixId(item?.id, "BPJ") : safeId(item?.id, "BPJ");
  return {
    id,
    data: {
      id,
      status: isPublicCreate ? "pending" : normBpjsStatus(item?.status),
      nama: trunc(item?.nama || "Pemohon", 120) || "Pemohon",
      hp: trunc(item?.hp || "00000", 40) || "00000",
      layanan: trunc(item?.layanan || "Klaim JHT", 140) || "Klaim JHT",
      estimasiSaldo: trunc(item?.estimasiSaldo || "", 80),
      catatanAdmin: isPublicCreate ? "" : trunc(item?.catatanAdmin || "", 400),
      payload: sanitizePublicPayload(item, isPublicCreate, { clearAdminNote: true }),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  };
}

function normBuilderStatus(val) {
  const st = String(val || "pending").toLowerCase();
  if (st === "survei" || st === "proses" || st === "selesai" || st === "batal") return st;
  return "pending";
}

function mapBuilderDoc(item, isPublicCreate = false) {
  const id = isPublicCreate ? ensurePrefixId(item?.id, "BGN") : safeId(item?.id, "BGN");
  return {
    id,
    data: {
      id,
      status: isPublicCreate ? "pending" : normBuilderStatus(item?.status),
      nama: trunc(item?.nama || "Pemesan", 120) || "Pemesan",
      hp: trunc(item?.hp || "00000", 40) || "00000",
      jenisPekerjaan: trunc(item?.jenisPekerjaan || "Renovasi / Tukang Bangunan", 140) || "Renovasi / Tukang Bangunan",
      sistemKerja: trunc(item?.sistemKerja || "Borongan Tenaga", 80),
      lokasi: trunc(item?.lokasi || "Indonesia", 300) || "Indonesia",
      estimasiLuas: trunc(item?.estimasiLuas || "", 80),
      catatanAdmin: isPublicCreate ? "" : trunc(item?.catatanAdmin || "", 400),
      payload: sanitizePublicPayload(item, isPublicCreate, { clearAdminNote: true }),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  };
}

function normWebsiteStatus(val) {
  const st = String(val || "pending").toLowerCase();
  if (st === "desain" || st === "revisi" || st === "selesai" || st === "batal") return st;
  return "pending";
}

function mapWebsiteDoc(item, isPublicCreate = false) {
  const id = isPublicCreate ? ensurePrefixId(item?.id, "WEB") : safeId(item?.id, "WEB");
  return {
    id,
    data: {
      id,
      status: isPublicCreate ? "pending" : normWebsiteStatus(item?.status),
      nama: trunc(item?.nama || "Pemesan", 120) || "Pemesan",
      hp: trunc(item?.hp || "00000", 40) || "00000",
      paket: trunc(item?.paket || "Paket Website Dasar UMKM", 140) || "Paket Website Dasar UMKM",
      namaUsaha: trunc(item?.namaUsaha || "", 140),
      domainPilihan: trunc(item?.domainPilihan || "", 160),
      ekstensiDomain: trunc(item?.ekstensiDomain || ".com", 20),
      catatanAdmin: isPublicCreate ? "" : trunc(item?.catatanAdmin || "", 400),
      payload: sanitizePublicPayload(item, isPublicCreate, { clearAdminNote: true }),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  };
}

function normScrapStatus(val) {
  const st = String(val || "pending").toLowerCase();
  if (st === "survei" || st === "deal" || st === "selesai" || st === "batal") return st;
  return "pending";
}

function mapScrapDoc(item, isPublicCreate = false) {
  const id = isPublicCreate ? ensurePrefixId(item?.id, "BKS") : safeId(item?.id, "BKS");
  return {
    id,
    data: {
      id,
      status: isPublicCreate ? "pending" : normScrapStatus(item?.status),
      nama: trunc(item?.nama || "Penjual", 120) || "Penjual",
      hp: trunc(item?.hp || "00000", 40) || "00000",
      jenisBarang: trunc(item?.jenisBarang || "Elektronik Bekas", 160) || "Elektronik Bekas",
      perkiraanBerat: trunc(item?.perkiraanBerat || "", 80),
      lokasi: trunc(item?.lokasi || "Indonesia", 300) || "Indonesia",
      catatanAdmin: isPublicCreate ? "" : trunc(item?.catatanAdmin || "", 400),
      payload: sanitizePublicPayload(item, isPublicCreate, { clearAdminNote: true }),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  };
}

function normMovingStatus(val) {
  const st = String(val || "baru").toLowerCase();
  return ["baru", "cek_armada", "penawaran_dikirim", "deal", "selesai", "batal"].includes(st) ? st : "baru";
}

function normMovingKategori(val) {
  const k = String(val || "rumah").toLowerCase();
  return ["rumah", "kos", "kantor"].includes(k) ? k : "rumah";
}

function normMovingPacking(val) {
  const p = String(val || "tanpa_packing").toLowerCase();
  return ["tanpa_packing", "kardus", "kayu", "kombinasi"].includes(p) ? p : "tanpa_packing";
}

function mapMovingDoc(item, isPublicCreate = false) {
  const id = isPublicCreate ? ensurePrefixId(item?.id, "MOV") : safeId(item?.id, "MOV").toUpperCase();
  const status = isPublicCreate ? "baru" : normMovingStatus(item?.status);
  const kategori = normMovingKategori(item?.kategori);
  const packingOption = normMovingPacking(item?.packingOption);
  const sumber = isPublicCreate ? "web" : item?.sumber === "admin" ? "admin" : "web";
  const biayaAngkutan = isPublicCreate ? 0 : nonNeg(item?.biayaAngkutan, 0);
  const biayaTenaga = isPublicCreate ? 0 : nonNeg(item?.biayaTenaga, 0);
  const biayaTolParkir = isPublicCreate ? 0 : nonNeg(item?.biayaTolParkir, 0);
  const biayaPacking = isPublicCreate || packingOption === "tanpa_packing" ? 0 : nonNeg(item?.biayaPacking, 0);
  const totalEstimasi = isPublicCreate ? 0 : nonNeg(item?.totalEstimasi, 0);
  const catatanAdmin = isPublicCreate ? "" : trunc(item?.catatanAdmin || "", 500);
  const safeItems = Array.isArray(item?.items)
    ? item.items.slice(0, 60).filter((r) => r && typeof r === "object").map((r) => ({
        nama: trunc(r.nama || "Barang", 120) || "Barang",
        jumlah: Math.max(1, Math.min(500, Math.round(nonNeg(r.jumlah, 1, 500)))),
        panjangCm: Math.round(nonNeg(r.panjangCm, 0, 2000)),
        lebarCm: Math.round(nonNeg(r.lebarCm, 0, 2000)),
        tinggiCm: Math.round(nonNeg(r.tinggiCm, 0, 2000)),
        beratKg: Math.round(nonNeg(r.beratKg, 0, 50000) * 100) / 100,
        volumeTotalM3: Math.round(nonNeg(r.volumeTotalM3, 0, 1000) * 1000) / 1000,
        beratTotalKg: Math.round(nonNeg(r.beratTotalKg, 0, 500000) * 100) / 100,
      }))
    : [];
  const nowIso = new Date().toISOString();
  const payload = {
    id,
    status,
    kategori,
    nama: trunc(item?.nama || "Pelanggan", 120) || "Pelanggan",
    hp: trunc(item?.hp || "00000", 40) || "00000",
    email: trunc(item?.email || "", 120),
    asal: trunc(item?.asal || "Jabotabek", 180) || "Jabotabek",
    tujuan: trunc(item?.tujuan || "Jabotabek", 180) || "Jabotabek",
    tanggalRencana: trunc(item?.tanggalRencana || "", 40),
    infoAkses: trunc(item?.infoAkses || "", 240),
    infoFoto: trunc(item?.infoFoto || "", 300),
    items: safeItems,
    totalItemQty: Math.round(nonNeg(item?.totalItemQty, 0, 10000)),
    totalBeratKg: Math.round(nonNeg(item?.totalBeratKg, 0, 500000) * 100) / 100,
    totalVolumeM3: Math.round(nonNeg(item?.totalVolumeM3, 0, 5000) * 1000) / 1000,
    rekomendasiArmada: trunc(item?.rekomendasiArmada || "", 160),
    armadaDipilih: trunc(item?.armadaDipilih || "", 120),
    jumlahRit: Math.max(1, Math.min(20, Math.round(nonNeg(item?.jumlahRit, 1, 20)))),
    tarifPerRit: isPublicCreate ? 0 : Math.round(nonNeg(item?.tarifPerRit, 0, 500000000)),
    biayaAngkutan,
    jumlahTenaga: Math.round(nonNeg(item?.jumlahTenaga, 0, 20)),
    biayaTenaga,
    biayaTolParkir,
    packingOption,
    biayaPacking,
    totalEstimasi,
    catatanCustomer: trunc(item?.catatanCustomer || "", 500),
    catatanAdmin,
    sumber,
    createdAt: trunc(item?.createdAt || nowIso, 60) || nowIso,
    updatedAt: trunc(nowIso, 60),
  };
  return {
    id,
    data: {
      id,
      status,
      kategori,
      nama: payload.nama,
      hp: payload.hp,
      email: payload.email,
      asal: payload.asal,
      tujuan: payload.tujuan,
      tanggalRencana: payload.tanggalRencana,
      infoAkses: payload.infoAkses,
      infoFoto: payload.infoFoto,
      totalItemQty: payload.totalItemQty,
      totalBeratKg: payload.totalBeratKg,
      totalVolumeM3: payload.totalVolumeM3,
      rekomendasiArmada: payload.rekomendasiArmada,
      armadaDipilih: payload.armadaDipilih,
      jumlahRit: payload.jumlahRit,
      tarifPerRit: payload.tarifPerRit,
      biayaAngkutan,
      jumlahTenaga: payload.jumlahTenaga,
      biayaTenaga,
      biayaTolParkir,
      packingOption,
      biayaPacking,
      totalEstimasi,
      catatanCustomer: payload.catatanCustomer,
      catatanAdmin,
      sumber,
      payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  };
}

async function syncCollectionFull(colName, items, mapper) {
  if (!db || !Array.isArray(items)) return 0;
  let existingIds = [];
  try {
    const snap = await getDocs(query(collection(db, colName), limit(DEFAULT_LIMIT)));
    existingIds = snap.docs.map((d) => d.id);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }

  const desired = new Map();
  for (const item of items.slice(0, DEFAULT_LIMIT)) {
    const mapped = mapper(item);
    desired.set(mapped.id, mapped.data);
  }

  const ops = [];
  for (const [id, data] of desired.entries()) {
    ops.push({ type: "set", id, data });
  }
  for (const oldId of existingIds) {
    if (!desired.has(oldId)) {
      ops.push({ type: "delete", id: oldId });
    }
  }

  for (let i = 0; i < ops.length; i += BATCH_CHUNK) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + BATCH_CHUNK);
    for (const op of slice) {
      const ref = doc(db, colName, op.id);
      if (op.type === "set") {
        batch.set(ref, op.data);
      } else {
        batch.delete(ref);
      }
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, colName);
    }
  }
  return desired.size;
}

async function pushPatchToCloud(patch) {
  if (!db || !getState().isAdmin) return { synced: false, reason: "not_admin" };
  if (!patch || typeof patch !== "object") return { synced: false, reason: "empty" };

  const counts = {};
  if (Array.isArray(patch.products)) {
    counts.products = await syncCollectionFull("products", patch.products, mapProductDoc);
  }
  if (Array.isArray(patch.shippingRates)) {
    counts.shippingRates = await syncCollectionFull("shipping_rates", patch.shippingRates, mapShippingRateDoc);
  }
  if (Array.isArray(patch.vendorRates)) {
    counts.vendorRates = await syncCollectionFull("vendor_rates", patch.vendorRates, mapVendorRateDoc);
  }
  if (Array.isArray(patch.bookings)) {
    counts.bookings = await syncCollectionFull("bookings", patch.bookings, (b) => mapBookingDoc(b, false));
  }
  if (Array.isArray(patch.bpjsRequests)) {
    counts.bpjsRequests = await syncCollectionFull("bpjs_requests", patch.bpjsRequests, (r) => mapBpjsDoc(r, false));
  }
  if (Array.isArray(patch.builderRequests)) {
    counts.builderRequests = await syncCollectionFull("builder_requests", patch.builderRequests, (r) => mapBuilderDoc(r, false));
  }
  if (Array.isArray(patch.websiteRequests)) {
    counts.websiteRequests = await syncCollectionFull("website_requests", patch.websiteRequests, (r) => mapWebsiteDoc(r, false));
  }
  if (Array.isArray(patch.scrapRequests)) {
    counts.scrapRequests = await syncCollectionFull("scrap_requests", patch.scrapRequests, (r) => mapScrapDoc(r, false));
  }
  if (Array.isArray(patch.movingRequests)) {
    counts.movingRequests = await syncCollectionFull("moving_requests", patch.movingRequests, (r) => mapMovingDoc(r, false));
  }
  if (Array.isArray(patch.shipments)) {
    counts.shipments = await syncCollectionFull("shipments", patch.shipments, mapShipmentDoc);
  }
  if (Array.isArray(patch.customers)) {
    counts.customers = await syncCollectionFull("customers", patch.customers, mapCustomerDoc);
  }
  if (Array.isArray(patch.sales)) {
    counts.sales = await syncCollectionFull("sales", patch.sales, mapSaleDoc);
  }
  const mapGenericCompanyDoc = (item, fallbackPrefix) => {
    const id = safeId(item?.id, fallbackPrefix);
    return {
      id,
      data: {
        id,
        status: trunc(item?.status || item?.stage || item?.type || "active", 60),
        summary: trunc(item?.title || item?.description || item?.name || item?.customerName || item?.summary || id, 400),
        payload: sanitizePublicPayload(item, false),
        updatedAt: serverTimestamp(),
      },
    };
  };
  const companyCols = [
    ["usersRoles", "users_roles", "USR"],
    ["transactions", "transactions", "TRX"],
    ["expenses", "expenses", "EXP"],
    ["receivables", "receivables", "AR"],
    ["liabilities", "liabilities", "AP"],
    ["leads", "leads", "LED"],
    ["quotations", "quotations", "QUO"],
    ["orders", "orders", "ORD"],
    ["vendors", "vendors", "VND"],
    ["campaigns", "campaigns", "CMP"],
    ["operationsTasks", "operations_tasks", "OPS"],
    ["ceoApprovals", "ceo_approvals", "APR"],
    ["aiReports", "ai_reports", "RPT"],
    ["erpOrders", "erp_orders", "SLP"],
    ["purchases", "purchases", "PUR"],
    ["otherIncomes", "other_incomes", "INC"],
    ["erpCosts", "erp_costs", "C"],
    ["cashAdjustments", "cash_adjustments", "CF"],
  ];
  for (const [key, fsCol, pfx] of companyCols) {
    if (Array.isArray(patch[key])) {
      counts[key] = await syncCollectionFull(fsCol, patch[key], (it) => mapGenericCompanyDoc(it, pfx));
    }
  }
  if (Array.isArray(patch.auditLogs) && patch.auditLogs.length > 0) {
    try {
      const existingSnap = await getDocs(query(collection(db, "audit_logs"), limit(DEFAULT_LIMIT)));
      const existingSet = new Set(existingSnap.docs.map((d) => d.id));
      const newLogs = patch.auditLogs
        .filter((lg) => lg?.id && !existingSet.has(safeId(lg.id, "LOG")))
        .slice(0, 50);
      if (newLogs.length > 0) {
        const batch = writeBatch(db);
        for (const lg of newLogs) {
          const id = safeId(lg.id, "LOG");
          batch.set(doc(db, "audit_logs", id), {
            id,
            action: trunc(lg.action || "EVENT", 80) || "EVENT",
            severity: ["info", "warning", "critical"].includes(lg.severity) ? lg.severity : "info",
            payload: sanitizePublicPayload(lg, false),
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
        counts.auditLogs = newLogs.length;
      }
    } catch (err) {
      console.error("Audit log append sync skipped:", err);
    }
  }
  if (patch.company && typeof patch.company === "object") {
    try {
      await setDoc(doc(db, "settings", "company"), {
        nama: trunc(patch.company.nama || "SOLUTION ALL PEOPLE", 150) || "SOLUTION ALL PEOPLE",
        slogan: trunc(patch.company.slogan || "", 240),
        alamat: trunc(patch.company.alamat || "", 300),
        hp: trunc(patch.company.hp || "", 40),
        wa: trunc(patch.company.wa || "", 40),
        email: trunc(patch.company.email || "", 120),
        bank: trunc(patch.company.bank || "", 200),
        updatedAt: serverTimestamp(),
      });
      counts.company = 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "settings/company");
    }
  }
  if (typeof patch.kpiTarget === "number" || typeof patch.kriLimit === "number" || patch.chats) {
    try {
      const existingSnap = await getDoc(doc(db, "settings", "workspace"));
      const prev = existingSnap.exists() ? existingSnap.data() : {};
      await setDoc(doc(db, "settings", "workspace"), {
        kpiTarget: nonNeg(patch.kpiTarget ?? prev.kpiTarget, 100),
        kriLimit: nonNeg(patch.kriLimit ?? prev.kriLimit, 5),
        chats: patch.chats && typeof patch.chats === "object" ? patch.chats : prev.chats || {},
        updatedAt: serverTimestamp(),
      });
      counts.workspace = 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "settings/workspace");
    }
  }
  if (patch.promoBanner && typeof patch.promoBanner === "object") {
    try {
      const sanitized = sanitizePromoBanner(patch.promoBanner);
      await setDoc(doc(db, "settings", "promo_banner"), {
        ...sanitized,
        updatedAt: serverTimestamp(),
      });
      counts.promoBanner = 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "settings/promo_banner");
    }
  }
  if (patch.showcase && typeof patch.showcase === "object") {
    try {
      const sanitized = sanitizeShowcase(patch.showcase);
      await setDoc(doc(db, "settings", "showcase"), {
        ...sanitized,
        updatedAt: serverTimestamp(),
      });
      counts.showcase = 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "settings/showcase");
    }
  }

  if (patch.ftlConfig && typeof patch.ftlConfig === "object") {
    try {
      const sanitized = sanitizeFtlConfig(patch.ftlConfig);
      await setDoc(doc(db, "settings", "ftl_config"), {
        ...sanitized,
        updatedAt: serverTimestamp(),
      });
      counts.ftlConfig = 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "settings/ftl_config");
    }
  }

  if ((patch.erpConfig && typeof patch.erpConfig === "object") || (patch.erpMaster && typeof patch.erpMaster === "object")) {
    try {
      const existingSnap = await getDoc(doc(db, "settings", "erp_workspace"));
      const prev = existingSnap.exists() ? existingSnap.data() : {};
      await setDoc(doc(db, "settings", "erp_workspace"), {
        erpConfig: patch.erpConfig && typeof patch.erpConfig === "object" ? patch.erpConfig : prev.erpConfig || {},
        erpMaster: patch.erpMaster && typeof patch.erpMaster === "object" ? patch.erpMaster : prev.erpMaster || {},
        updatedAt: serverTimestamp(),
      });
      counts.erpWorkspace = 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "settings/erp_workspace");
    }
  }
  return { synced: true, counts };
}

function cleanEventSvg(raw) {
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
}

function sanitizeEventBanner(raw) {
  const ev = raw && typeof raw === "object" ? raw : {};
  const sd = String(ev.startDate || "").trim();
  const ed = String(ev.endDate || "").trim();
  return {
    enabled: ev.enabled === true,
    label: trunc(ev.label || "", 80),
    subtitle: trunc(ev.subtitle || "", 180),
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(sd) ? sd : "",
    endDate: /^\d{4}-\d{2}-\d{2}$/.test(ed) ? ed : "",
    preset: trunc(ev.preset || "", 40),
    svgCode: cleanEventSvg(ev.svgCode),
  };
}

function sanitizePromoBanner(raw) {
  const pb = raw && typeof raw === "object" ? raw : {};
  const list = Array.isArray(pb.items) ? pb.items.slice(0, 30) : [];
  const items = list
    .filter((it) => it && typeof it === "object")
    .map((it, idx) => {
      const m = String(it.moda || "darat").toLowerCase();
      const moda = m === "udara" || m === "laut" ? m : "darat";
      const c = String(it.color || "green").toLowerCase();
      const color = ["green", "gold", "orange", "blue"].includes(c) ? c : "green";
      const tipe = String(it.tipe || "promo").toLowerCase() === "bundling" ? "bundling" : "promo";
      return {
        id: safeId(it.id, `PRM_${idx + 1}`).slice(0, 40),
        badge: trunc(it.badge || "PROMO", 32) || "PROMO",
        color,
        moda,
        asal: trunc(it.asal || "Tangerang Raya", 120) || "Tangerang Raya",
        tujuan: trunc(it.tujuan || "Indonesia", 120) || "Indonesia",
        harga: nonNeg(it.harga, 0, 1000000000),
        satuan: trunc(it.satuan || "/kg", 24) || "/kg",
        estimasi: trunc(it.estimasi || "1-3 Hari Kerja", 80),
        catatan: trunc(it.catatan || "", 160),
        tipe,
        paketDetail: trunc(it.paketDetail || "", 200),
        active: it.active !== false,
      };
    });
  return {
    title: trunc(pb.title || "Kirim Paket Lebih Hemat, Lebih Cepat", 140) || "Kirim Paket Lebih Hemat, Lebih Cepat",
    subtitle: trunc(pb.subtitle || "", 240),
    ctaText: trunc(pb.ctaText || "Pesan Sekarang", 60) || "Pesan Sekarang",
    contactText: trunc(pb.contactText || "Hubungi kami untuk penawaran terbaik", 120) || "Hubungi kami untuk penawaran terbaik",
    items,
    eventBanner: sanitizeEventBanner(pb.eventBanner),
  };
}

function scheduleAutoPush(patch) {
  if (!getState().isAdmin) return;
  pendingPatch = { ...pendingPatch, ...patch };
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(async () => {
    const toPush = pendingPatch;
    pendingPatch = {};
    debounceTimer = null;
    try {
      await pushPatchToCloud(toPush);
    } catch (err) {
      console.error("Auto cloud push failed:", err);
    }
  }, 1200);
}

async function savePromoBanner(rawCfg) {
  if (!db) return { synced: false, reason: "not_ready", message: "Modul Cloud Firestore belum siap." };
  if (!getState().isAdmin) {
    return {
      synced: false,
      reason: "not_admin",
      message: "Silakan login Google Admin (" + ADMIN_EMAIL + ") agar promo otomatis masuk ke Cloud Firestore.",
    };
  }
  const sanitized = sanitizePromoBanner(rawCfg);
  try {
    await setDoc(doc(db, "settings", "promo_banner"), {
      ...sanitized,
      updatedAt: serverTimestamp(),
    });
    try {
      localStorage.setItem("sap_promo_banner_v1", JSON.stringify(sanitized));
      window.dispatchEvent(new CustomEvent("solap-promo-updated", { detail: sanitized }));
    } catch {}
    return { synced: true, data: sanitized };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, "settings/promo_banner");
    } catch (wrapped) {
      return { synced: false, reason: "error", message: wrapped.message };
    }
  }
}

async function pullPromoBanner() {
  if (!db) return null;
  try {
    const pbSnap = await getDoc(doc(db, "settings", "promo_banner"));
    if (pbSnap.exists()) {
      const pb = sanitizePromoBanner(pbSnap.data());
      try {
        localStorage.setItem("sap_promo_banner_v1", JSON.stringify(pb));
        window.dispatchEvent(new CustomEvent("solap-promo-updated", { detail: pb }));
      } catch {}
      return pb;
    }
  } catch (err) {
    console.error("Promo banner cloud pull skipped:", err);
  }
  return null;
}

function safeShowcaseImage(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s) || /^\/assets\//.test(s)) return s.slice(0, 500);
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[a-zA-Z0-9+/=]+$/i.test(s) && s.length <= 35000) return s;
  return "";
}

function sanitizeShowcase(raw) {
  const sc = raw && typeof raw === "object" ? raw : {};
  const mapList = (arr, prefix, mapper) =>
    (Array.isArray(arr) ? arr.slice(0, 24) : [])
      .filter((it) => it && typeof it === "object")
      .map((it, idx) => ({
        id: safeId(it.id, `${prefix}_${idx + 1}`).slice(0, 40),
        ...mapper(it),
        imageUrl: safeShowcaseImage(it.imageUrl),
        active: it.active !== false,
      }));
  return {
    title: trunc(sc.title || "Portofolio, Mitra Pengiriman & Klien SOLAP", 140) || "Portofolio, Mitra Pengiriman & Klien SOLAP",
    subtitle: trunc(sc.subtitle || "Dokumentasi pengiriman, jaringan mitra ekspedisi, serta perusahaan yang mempercayakan kebutuhan cargo darat, udara, dan laut kepada SOLAP.", 240),
    portfolios: mapList(sc.portfolios, "PTF", (it) => ({
      judul: trunc(it.judul || "Proyek SOLAP", 140) || "Proyek SOLAP",
      kategori: trunc(it.kategori || "Cargo Darat", 60) || "Cargo Darat",
      lokasi: trunc(it.lokasi || "", 120),
      periode: trunc(it.periode || "", 40),
      deskripsi: trunc(it.deskripsi || "", 320),
    })),
    partners: mapList(sc.partners, "MTR", (it) => ({
      nama: trunc(it.nama || "Mitra Ekspedisi", 120) || "Mitra Ekspedisi",
      layanan: trunc(it.layanan || "Multi-Moda", 60) || "Multi-Moda",
      wilayah: trunc(it.wilayah || "", 120),
      deskripsi: trunc(it.deskripsi || "", 240),
    })),
    clients: mapList(sc.clients, "CLN", (it) => ({
      nama: trunc(it.nama || "Klien SOLAP", 120) || "Klien SOLAP",
      sektor: trunc(it.sektor || "", 80),
      layanan: trunc(it.layanan || "", 120),
      testimoni: trunc(it.testimoni || "", 280),
    })),
  };
}

async function saveShowcase(rawCfg) {
  if (!db) return { synced: false, reason: "not_ready", message: "Modul Cloud Firestore belum siap." };
  if (!getState().isAdmin) {
    return {
      synced: false,
      reason: "not_admin",
      message: "Silakan login Google Admin (" + ADMIN_EMAIL + ") agar portofolio, mitra & klien otomatis masuk ke Cloud Firestore.",
    };
  }
  const sanitized = sanitizeShowcase(rawCfg);
  const estBytes = JSON.stringify(sanitized).length;
  if (estBytes > 850000) {
    return {
      synced: false,
      reason: "too_large",
      message: "Ukuran total gambar terlalu besar untuk 1 dokumen Firestore. Gunakan URL gambar atau kurangi jumlah foto.",
    };
  }
  try {
    await setDoc(doc(db, "settings", "showcase"), {
      ...sanitized,
      updatedAt: serverTimestamp(),
    });
    try {
      localStorage.setItem("sap_showcase_v1", JSON.stringify(sanitized));
      window.dispatchEvent(new CustomEvent("solap-showcase-updated", { detail: sanitized }));
    } catch {}
    return { synced: true, data: sanitized };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, "settings/showcase");
    } catch (wrapped) {
      return { synced: false, reason: "error", message: wrapped.message };
    }
  }
}

async function pullShowcase() {
  if (!db) return null;
  try {
    const scSnap = await getDoc(doc(db, "settings", "showcase"));
    if (scSnap.exists()) {
      const sc = sanitizeShowcase(scSnap.data());
      try {
        localStorage.setItem("sap_showcase_v1", JSON.stringify(sc));
        window.dispatchEvent(new CustomEvent("solap-showcase-updated", { detail: sc }));
      } catch {}
      return sc;
    }
  } catch (err) {
    console.error("Showcase cloud pull skipped:", err);
  }
  return null;
}

function sanitizeFtlConfig(raw) {
  const fc = raw && typeof raw === "object" ? raw : {};
  const clampNum = (v, max) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0;
  };
  const safeDate = (v) => {
    const d = String(v || "").trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "";
  };
  const fleets = (Array.isArray(fc.fleets) ? fc.fleets.slice(0, 20) : [])
    .filter((it) => it && typeof it === "object")
    .map((it, idx) => {
      const p = clampNum(it.panjangCm, 2500);
      const l = clampNum(it.lebarCm, 500);
      const t = clampNum(it.tinggiCm, 500);
      const autoM3 = p > 0 && l > 0 && t > 0 ? Math.round(((p * l * t) / 1000000) * 100) / 100 : 0;
      const capM3 = clampNum(it.kapasitasM3, 500) || autoM3;
      return {
        id: trunc(String(it.id || "FTL-" + (idx + 1)).replace(/[^a-zA-Z0-9_-]/g, "_"), 40) || "FTL-" + (idx + 1),
        nama: trunc(it.nama || "Armada FTL", 80) || "Armada FTL",
        panjangCm: p,
        lebarCm: l,
        tinggiCm: t,
        kapasitasM3: capM3,
        kapasitasKg: clampNum(it.kapasitasKg, 100000),
        hargaDasar: clampNum(it.hargaDasar, 1000000000),
        estimasiRute: trunc(it.estimasiRute || "", 120),
        active: it.active !== false,
      };
    });
  const promos = (Array.isArray(fc.promos) ? fc.promos.slice(0, 20) : [])
    .filter((it) => it && typeof it === "object")
    .map((it, idx) => {
      const tipeDiskon = String(it.tipeDiskon || "persen").toLowerCase() === "nominal" ? "nominal" : "persen";
      const nilaiDiskon = tipeDiskon === "persen" ? Math.min(clampNum(it.nilaiDiskon, 100), 100) : clampNum(it.nilaiDiskon, 1000000000);
      return {
        id: trunc(String(it.id || "FPR-" + (idx + 1)).replace(/[^a-zA-Z0-9_-]/g, "_"), 40) || "FPR-" + (idx + 1),
        label: trunc(it.label || "Promo FTL", 80) || "Promo FTL",
        tipeDiskon,
        nilaiDiskon,
        armadaId: trunc(String(it.armadaId || "").replace(/[^a-zA-Z0-9_-]/g, "_"), 40),
        minM3: clampNum(it.minM3, 500),
        startDate: safeDate(it.startDate),
        endDate: safeDate(it.endDate),
        catatan: trunc(it.catatan || "", 180),
        active: it.active !== false,
      };
    });
  const routes = (Array.isArray(fc.routes) ? fc.routes.slice(0, 500) : [])
    .filter((it) => it && typeof it === "object")
    .map((it, idx) => ({
      id: trunc(String(it.id || "FRT-" + (idx + 1)).replace(/[^a-zA-Z0-9_-]/g, "_"), 40) || "FRT-" + (idx + 1),
      asal: trunc(it.asal || "Tangerang Raya", 120) || "Tangerang Raya",
      tujuan: trunc(it.tujuan || "", 120),
      kabupaten: trunc(it.kabupaten || "", 120),
      armadaId: trunc(String(it.armadaId || "").replace(/[^a-zA-Z0-9_-]/g, "_"), 40),
      harga: clampNum(it.harga, 1000000000),
      biayaMultiDrop: clampNum(it.biayaMultiDrop, 100000000),
      estimasiHari: trunc(it.estimasiHari || "", 60),
      catatan: trunc(it.catatan || "", 160),
      active: it.active !== false,
    }))
    .filter((it) => (it.tujuan.length > 0 || it.kabupaten.length > 0) && it.armadaId.length > 0);
  return {
    title: trunc(fc.title || "Kalkulator FTL (Full Truck Load) & Hitungan Kubikasi", 140) || "Kalkulator FTL (Full Truck Load) & Hitungan Kubikasi",
    subtitle: trunc(fc.subtitle || "Hitung total kubikasi (m³) dari dimensi barang, dapatkan rekomendasi armada FTL otomatis, cek estimasi tarif, dan nikmati promo aktif.", 240),
    enabled: fc.enabled !== false,
    multiDropFee: clampNum(fc.multiDropFee, 100000000),
    fleets,
    routes,
    promos,
  };
}

async function saveFtlConfig(rawCfg) {
  if (!db) return { synced: false, reason: "offline" };
  const sanitized = sanitizeFtlConfig(rawCfg);
  const st = getState();
  if (!st.isAdmin) {
    try {
      await fetch("/api/store-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ftlConfig: sanitized }),
      });
    } catch {}
    return { synced: false, reason: "not_admin" };
  }
  try {
    await setDoc(doc(db, "settings", "ftl_config"), {
      ...sanitized,
      updatedAt: serverTimestamp(),
    });
    try {
      localStorage.setItem("sap_ftl_config_v1", JSON.stringify(sanitized));
      window.dispatchEvent(new CustomEvent("solap-ftl-updated", { detail: sanitized }));
    } catch {}
    return { synced: true };
  } catch (err) {
    console.error("FTL config cloud save error:", err);
    try {
      handleFirestoreError(err, OperationType.WRITE, "settings/ftl_config");
    } catch {}
    return { synced: false, reason: String((err && err.message) || err || "error") };
  }
}

async function pullFtlConfig() {
  if (!db) return null;
  try {
    const fcSnap = await getDoc(doc(db, "settings", "ftl_config"));
    if (fcSnap.exists()) {
      const fc = sanitizeFtlConfig(fcSnap.data());
      try {
        localStorage.setItem("sap_ftl_config_v1", JSON.stringify(fc));
        window.dispatchEvent(new CustomEvent("solap-ftl-updated", { detail: fc }));
      } catch {}
      return fc;
    }
  } catch (err) {
    console.error("FTL config cloud pull skipped:", err);
  }
  return null;
}


async function notifyBookingCreated(booking) {
  await initPromise;
  if (!booking || !db) return;
  try {
    const isAdm = getState().isAdmin;
    const mapped = mapBookingDoc(booking, !isAdm);
    await setDoc(doc(db, "bookings", mapped.id), mapped.data);
  } catch (err) {
    console.error("Cloud booking sync skipped:", err);
  }
}

async function notifyBpjsCreated(reqItem) {
  if (!reqItem || !db) return;
  try {
    const isAdm = getState().isAdmin;
    const mapped = mapBpjsDoc(reqItem, !isAdm);
    await setDoc(doc(db, "bpjs_requests", mapped.id), mapped.data);
  } catch (err) {
    console.error("Cloud BPJS sync skipped:", err);
  }
}

async function notifyBuilderCreated(reqItem) {
  if (!reqItem || !db) return;
  try {
    const isAdm = getState().isAdmin;
    const mapped = mapBuilderDoc(reqItem, !isAdm);
    await setDoc(doc(db, "builder_requests", mapped.id), mapped.data);
  } catch (err) {
    console.error("Cloud Builder sync skipped:", err);
  }
}

async function notifyWebsiteCreated(reqItem) {
  if (!reqItem || !db) return;
  try {
    const isAdm = getState().isAdmin;
    const mapped = mapWebsiteDoc(reqItem, !isAdm);
    await setDoc(doc(db, "website_requests", mapped.id), mapped.data);
  } catch (err) {
    console.error("Cloud Website sync skipped:", err);
  }
}

async function notifyScrapCreated(reqItem) {
  if (!reqItem || !db) return;
  try {
    const isAdm = getState().isAdmin;
    const mapped = mapScrapDoc(reqItem, !isAdm);
    await setDoc(doc(db, "scrap_requests", mapped.id), mapped.data);
  } catch (err) {
    console.error("Cloud Scrap sync skipped:", err);
  }
}

async function notifyMovingCreated(reqItem) {
  await initPromise;
  if (!reqItem || !db) {
    throw new Error("Layanan database cloud belum siap. Muat ulang halaman lalu coba lagi.");
  }
  const isAdm = getState().isAdmin;
  const mapped = mapMovingDoc(reqItem, !isAdm);
  await setDoc(doc(db, "moving_requests", mapped.id), mapped.data);
  return mapped.data.payload;
}

const origFetch = (...args) => globalThis.fetch(...args);

async function pullPublicFromCloud() {
  if (!db) return null;
  const patch = {};
  try {
    const [pSnap, rSnap, cSnap, pbSnap, scSnap, fcSnap] = await Promise.all([
      getDocs(query(collection(db, "products"), limit(DEFAULT_LIMIT))),
      getDocs(query(collection(db, "shipping_rates"), limit(DEFAULT_LIMIT))),
      getDoc(doc(db, "settings", "company")),
      getDoc(doc(db, "settings", "promo_banner")),
      getDoc(doc(db, "settings", "showcase")),
      getDoc(doc(db, "settings", "ftl_config")),
    ]);
    if (!pSnap.empty) {
      patch.products = pSnap.docs.map((d) => {
        const x = d.data();
        return x.payload && Object.keys(x.payload).length ? x.payload : { id: d.id, nama: x.nama, kategori: x.kategori, hargaJual: x.hargaJual, stok: x.stok };
      });
    }
    if (!rSnap.empty) {
      patch.shippingRates = rSnap.docs.map((d) => {
        const x = d.data();
        return {
          id: d.id,
          asal: x.asal,
          tujuan: x.tujuan,
          kategoriRute: x.kategoriRute,
          hargaPerKg: x.hargaPerKg,
          minBerat: x.minBerat || 1,
          leadTime: x.leadTime || "-",
          vendorName: x.vendorName || "",
          kurir: x.kurir || "SOLAP Cargo",
          layanan: x.layanan || "Reguler Cargo",
          catatan: x.catatan || "",
          updatedAt: new Date().toLocaleDateString("id-ID"),
        };
      });
    }
    if (cSnap.exists()) {
      const c = cSnap.data();
      patch.company = {
        nama: c.nama,
        slogan: c.slogan || "",
        alamat: c.alamat || "",
        hp: c.hp || "",
        wa: c.wa || "",
        email: c.email || "",
        bank: c.bank || "",
      };
    }
    if (pbSnap.exists()) {
      patch.promoBanner = sanitizePromoBanner(pbSnap.data());
    }
    if (scSnap.exists()) {
      patch.showcase = sanitizeShowcase(scSnap.data());
    }
    if (fcSnap.exists()) {
      patch.ftlConfig = sanitizeFtlConfig(fcSnap.data());
    }
  } catch (err) {
    console.error("Public cloud pull skipped:", err);
    return null;
  }
  return Object.keys(patch).length ? patch : null;
}

async function pullAllFromCloud() {
  if (!db || !getState().isAdmin) {
    throw new Error("Silakan hubungkan akun Google Admin terlebih dahulu.");
  }
  const patch = {};
  const listCols = [
    ["products", "products", (d) => {
      const x = d.data();
      return x.payload && Object.keys(x.payload).length ? x.payload : { id: d.id, nama: x.nama, kategori: x.kategori, hargaJual: x.hargaJual, stok: x.stok };
    }],
    ["shipping_rates", "shippingRates", (d) => {
      const x = d.data();
      return { id: d.id, asal: x.asal, tujuan: x.tujuan, kategoriRute: x.kategoriRute, hargaPerKg: x.hargaPerKg, minBerat: x.minBerat || 1, leadTime: x.leadTime || "-", vendorName: x.vendorName || "", kurir: x.kurir || "SOLAP Cargo", layanan: x.layanan || "Reguler Cargo", catatan: x.catatan || "", updatedAt: new Date().toLocaleDateString("id-ID") };
    }],
    ["vendor_rates", "vendorRates", (d) => {
      const x = d.data();
      return { id: d.id, vendorName: x.vendorName, asal: x.asal, tujuan: x.tujuan, kategoriRute: x.kategoriRute, hargaPerKg: x.hargaPerKg, minBerat: x.minBerat || 1, leadTime: x.leadTime || "-", layanan: x.layanan || "Reguler Cargo", catatan: x.catatan || "", updatedAt: new Date().toLocaleDateString("id-ID") };
    }],
    ["bookings", "bookings", (d) => d.data().payload || d.data()],
    ["bpjs_requests", "bpjsRequests", (d) => d.data().payload || d.data()],
    ["builder_requests", "builderRequests", (d) => d.data().payload || d.data()],
    ["website_requests", "websiteRequests", (d) => d.data().payload || d.data()],
    ["scrap_requests", "scrapRequests", (d) => d.data().payload || d.data()],
    ["moving_requests", "movingRequests", (d) => d.data().payload || d.data()],
    ["shipments", "shipments", (d) => d.data().payload || d.data()],
    ["customers", "customers", (d) => d.data().payload || d.data()],
    ["sales", "sales", (d) => d.data().payload || d.data()],
    ["users_roles", "usersRoles", (d) => d.data().payload || d.data()],
    ["transactions", "transactions", (d) => d.data().payload || d.data()],
    ["expenses", "expenses", (d) => d.data().payload || d.data()],
    ["receivables", "receivables", (d) => d.data().payload || d.data()],
    ["liabilities", "liabilities", (d) => d.data().payload || d.data()],
    ["leads", "leads", (d) => d.data().payload || d.data()],
    ["quotations", "quotations", (d) => d.data().payload || d.data()],
    ["orders", "orders", (d) => d.data().payload || d.data()],
    ["vendors", "vendors", (d) => d.data().payload || d.data()],
    ["campaigns", "campaigns", (d) => d.data().payload || d.data()],
    ["operations_tasks", "operationsTasks", (d) => d.data().payload || d.data()],
    ["ceo_approvals", "ceoApprovals", (d) => d.data().payload || d.data()],
    ["ai_reports", "aiReports", (d) => d.data().payload || d.data()],
    ["erp_orders", "erpOrders", (d) => d.data().payload || d.data()],
    ["purchases", "purchases", (d) => d.data().payload || d.data()],
    ["other_incomes", "otherIncomes", (d) => d.data().payload || d.data()],
    ["erp_costs", "erpCosts", (d) => d.data().payload || d.data()],
    ["cash_adjustments", "cashAdjustments", (d) => d.data().payload || d.data()],
    ["audit_logs", "auditLogs", (d) => d.data().payload || d.data()],
  ];

  for (const [colName, key, mapper] of listCols) {
    try {
      const snap = await getDocs(query(collection(db, colName), limit(DEFAULT_LIMIT)));
      if (!snap.empty) {
        patch[key] = snap.docs.map(mapper);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, colName);
    }
  }

  try {
    const cSnap = await getDoc(doc(db, "settings", "company"));
    if (cSnap.exists()) {
      const c = cSnap.data();
      patch.company = { nama: c.nama, slogan: c.slogan || "", alamat: c.alamat || "", hp: c.hp || "", wa: c.wa || "", email: c.email || "", bank: c.bank || "" };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, "settings/company");
  }

  try {
    const wSnap = await getDoc(doc(db, "settings", "workspace"));
    if (wSnap.exists()) {
      const w = wSnap.data();
      patch.kpiTarget = nonNeg(w.kpiTarget, 100);
      patch.kriLimit = nonNeg(w.kriLimit, 5);
      if (w.chats && typeof w.chats === "object") patch.chats = w.chats;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, "settings/workspace");
  }

  try {
    const pbSnap = await getDoc(doc(db, "settings", "promo_banner"));
    if (pbSnap.exists()) {
      patch.promoBanner = sanitizePromoBanner(pbSnap.data());
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, "settings/promo_banner");
  }

  try {
    const scSnap = await getDoc(doc(db, "settings", "showcase"));
    if (scSnap.exists()) {
      patch.showcase = sanitizeShowcase(scSnap.data());
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, "settings/showcase");
  }

  try {
    const fcSnap = await getDoc(doc(db, "settings", "ftl_config"));
    if (fcSnap.exists()) {
      patch.ftlConfig = sanitizeFtlConfig(fcSnap.data());
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, "settings/ftl_config");
  }

  try {
    const ewSnap = await getDoc(doc(db, "settings", "erp_workspace"));
    if (ewSnap.exists()) {
      const ew = ewSnap.data();
      if (ew.erpConfig && typeof ew.erpConfig === "object") patch.erpConfig = ew.erpConfig;
      if (ew.erpMaster && typeof ew.erpMaster === "object") patch.erpMaster = ew.erpMaster;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, "settings/erp_workspace");
  }

  if (Object.keys(patch).length > 0) {
    savePatchToLocalStorage(patch);
    await saveLocalStoreJson(patch);
  }
  return patch;
}

async function getAuthHeaders(extra = {}) {
  const headers = { ...extra };
  try {
    if (auth?.currentUser) {
      const tok = await auth.currentUser.getIdToken();
      if (tok) headers["Authorization"] = "Bearer " + tok;
    }
  } catch {}
  return headers;
}

async function fetchLocalStoreJson() {
  try {
    const headers = await getAuthHeaders();
    const res = await origFetch("/api/store-data", { cache: "no-store", headers });
    const ct = res.headers.get("content-type") || "";
    if (!res.ok || !ct.includes("application/json")) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function saveLocalStoreJson(patch) {
  try {
    const headers = await getAuthHeaders({ "Content-Type": "application/json" });
    const res = await origFetch("/api/store-data", {
      method: "POST",
      headers,
      body: JSON.stringify(patch),
    });
    const ct = res.headers.get("content-type") || "";
    return res.ok && ct.includes("application/json");
  } catch {
    return false;
  }
}

function savePatchToLocalStorage(patch) {
  try {
    if (Array.isArray(patch.products)) localStorage.setItem("sap_products_v2", JSON.stringify(patch.products));
    if (Array.isArray(patch.shippingRates)) localStorage.setItem("sap_shipping_rates_v2", JSON.stringify(patch.shippingRates));
    if (Array.isArray(patch.vendorRates)) localStorage.setItem("sap_vendor_rates_v2", JSON.stringify(patch.vendorRates));
    if (Array.isArray(patch.bookings)) localStorage.setItem("sap_bookings_v2", JSON.stringify(patch.bookings));
    if (Array.isArray(patch.bpjsRequests)) localStorage.setItem("sap_bpjs_v2", JSON.stringify(patch.bpjsRequests));
    if (Array.isArray(patch.builderRequests)) localStorage.setItem("sap_builder_v2", JSON.stringify(patch.builderRequests));
    if (Array.isArray(patch.websiteRequests)) localStorage.setItem("sap_website_v2", JSON.stringify(patch.websiteRequests));
    if (Array.isArray(patch.scrapRequests)) localStorage.setItem("sap_scrap_v2", JSON.stringify(patch.scrapRequests));
    if (Array.isArray(patch.movingRequests)) localStorage.setItem("sap_moving_v1", JSON.stringify(patch.movingRequests));
    if (Array.isArray(patch.shipments)) localStorage.setItem("sap_shipments_v2", JSON.stringify(patch.shipments));
    if (Array.isArray(patch.customers)) localStorage.setItem("sap_customers_v2", JSON.stringify(patch.customers));
    if (Array.isArray(patch.sales)) localStorage.setItem("sap_sales_v2", JSON.stringify(patch.sales));
    if (patch.company && typeof patch.company === "object") localStorage.setItem("sap_company_v2", JSON.stringify(patch.company));
    if (patch.promoBanner && typeof patch.promoBanner === "object") {
      localStorage.setItem("sap_promo_banner_v1", JSON.stringify(sanitizePromoBanner(patch.promoBanner)));
      window.dispatchEvent(new CustomEvent("solap-promo-updated", { detail: patch.promoBanner }));
    }
    if (patch.showcase && typeof patch.showcase === "object") {
      const sc = sanitizeShowcase(patch.showcase);
      localStorage.setItem("sap_showcase_v1", JSON.stringify(sc));
      window.dispatchEvent(new CustomEvent("solap-showcase-updated", { detail: sc }));
    }
    if (patch.ftlConfig && typeof patch.ftlConfig === "object") {
      const fc = sanitizeFtlConfig(patch.ftlConfig);
      localStorage.setItem("sap_ftl_config_v1", JSON.stringify(fc));
      window.dispatchEvent(new CustomEvent("solap-ftl-updated", { detail: fc }));
    }
  } catch {
    // ignore storage quota errors
  }
}

function readLocalStorageStore() {
  const safeRead = (k, fallback) => {
    try {
      const raw = localStorage.getItem(k);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };
  return {
    products: safeRead("sap_products_v2", []),
    shippingRates: safeRead("sap_shipping_rates_v2", []),
    vendorRates: safeRead("sap_vendor_rates_v2", []),
    bookings: safeRead("sap_bookings_v2", []),
    bpjsRequests: safeRead("sap_bpjs_v2", []),
    builderRequests: safeRead("sap_builder_v2", []),
    websiteRequests: safeRead("sap_website_v2", []),
    scrapRequests: safeRead("sap_scrap_v2", []),
    movingRequests: safeRead("sap_moving_v1", []),
    shipments: safeRead("sap_shipments_v2", []),
    customers: safeRead("sap_customers_v2", []),
    sales: safeRead("sap_sales_v2", []),
    company: safeRead("sap_company_v2", {}),
    promoBanner: safeRead("sap_promo_banner_v1", null),
    showcase: safeRead("sap_showcase_v1", null),
    ftlConfig: safeRead("sap_ftl_config_v1", null),
    kpiTarget: Number(safeRead("sap_kpi_target", 100)) || 100,
    kriLimit: Number(safeRead("sap_kri_limit", 5)) || 5,
    chats: safeRead("sap_chats_v2", {}),
  };
}

async function syncNow() {
  if (!getState().isAdmin) {
    throw new Error("Login Google Admin (" + ADMIN_EMAIL + ") diperlukan untuk sinkronisasi ke cloud.");
  }
  const dbData = (await fetchLocalStoreJson()) || readLocalStorageStore();
  return pushPatchToCloud({
    products: dbData.products || [],
    shippingRates: dbData.shippingRates || [],
    vendorRates: dbData.vendorRates || [],
    bookings: dbData.bookings || [],
    bpjsRequests: dbData.bpjsRequests || [],
    builderRequests: dbData.builderRequests || [],
    websiteRequests: dbData.websiteRequests || [],
    scrapRequests: dbData.scrapRequests || [],
    movingRequests: dbData.movingRequests || [],
    shipments: dbData.shipments || [],
    customers: dbData.customers || [],
    sales: dbData.sales || [],
    usersRoles: dbData.usersRoles || [],
    transactions: dbData.transactions || [],
    expenses: dbData.expenses || [],
    receivables: dbData.receivables || [],
    liabilities: dbData.liabilities || [],
    leads: dbData.leads || [],
    quotations: dbData.quotations || [],
    orders: dbData.orders || [],
    vendors: dbData.vendors || [],
    campaigns: dbData.campaigns || [],
    operationsTasks: dbData.operationsTasks || [],
    ceoApprovals: dbData.ceoApprovals || [],
    aiReports: dbData.aiReports || [],
    erpOrders: dbData.erpOrders || [],
    purchases: dbData.purchases || [],
    otherIncomes: dbData.otherIncomes || [],
    erpCosts: dbData.erpCosts || [],
    cashAdjustments: dbData.cashAdjustments || [],
    auditLogs: dbData.auditLogs || [],
    company: dbData.company || {},
    ...(dbData.erpConfig ? { erpConfig: dbData.erpConfig } : {}),
    ...(dbData.erpMaster ? { erpMaster: dbData.erpMaster } : {}),
    ...(dbData.promoBanner ? { promoBanner: dbData.promoBanner } : {}),
    ...(dbData.showcase ? { showcase: dbData.showcase } : {}),
    ...(dbData.ftlConfig ? { ftlConfig: dbData.ftlConfig } : {}),
    kpiTarget: typeof dbData.kpiTarget === "number" ? dbData.kpiTarget : 100,
    kriLimit: typeof dbData.kriLimit === "number" ? dbData.kriLimit : 5,
    chats: dbData.chats || {},
  });
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

let resolveAuthReady = null;
const authReadyPromise = new Promise((resolve) => {
  resolveAuthReady = resolve;
});

async function fetchFirebaseConfig() {
  const delays = [0, 700, 1600, 3000];
  for (let i = 0; i < delays.length; i++) {
    if (delays[i] > 0) {
      await new Promise((resolve) => setTimeout(resolve, delays[i]));
    }
    try {
      const res = await origFetch("/firebase-applet-config.json", { cache: "no-store" });
      if (!res.ok) continue;
      const text = await res.text();
      if (!text || text.trim()[0] !== "{") continue;
      const parsed = JSON.parse(text);
      if (parsed && parsed.projectId && parsed.firestoreDatabaseId) {
        try {
          localStorage.setItem("sap_fb_cfg_cache_v1", JSON.stringify(parsed));
        } catch {}
        return parsed;
      }
    } catch {
      // retry on transient network or rate-limit errors
    }
  }
  try {
    const cached = localStorage.getItem("sap_fb_cfg_cache_v1");
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && parsed.projectId && parsed.firestoreDatabaseId) return parsed;
    }
  } catch {}
  return null;
}

async function initFirebase() {
  try {
    const cfg = await fetchFirebaseConfig();
    if (!cfg || !cfg.projectId || !cfg.firestoreDatabaseId) {
      if (resolveAuthReady) {
        resolveAuthReady();
        resolveAuthReady = null;
      }
      return;
    }
    app = getApps().length ? getApp() : initializeApp(cfg);
    // CRITICAL: always pass explicit firestoreDatabaseId
    db = getFirestore(app, cfg.firestoreDatabaseId);
    auth = getAuth(app);
    googleProvider = new GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: "select_account", login_hint: ADMIN_EMAIL });
    initDone = true;

    testConnection();

    onAuthStateChanged(auth, (user) => {
      if (user) {
        const em = String(user.email || "").toLowerCase();
        const ver = Boolean(user.emailVerified);
        if (!ver || em !== ADMIN_EMAIL) {
          signOut(auth).catch(() => {});
          currentUser = null;
          authReady = true;
          if (resolveAuthReady) {
            resolveAuthReady();
            resolveAuthReady = null;
          }
          notify();
          return;
        }
      }
      currentUser = user || null;
      authReady = true;
      if (resolveAuthReady) {
        resolveAuthReady();
        resolveAuthReady = null;
      }
      notify();
    });

    // Hydrate empty local store with public catalog/rates from cloud once on boot,
    // and ALWAYS refresh public promo_banner (1 lightweight doc read) so Cloudflare/all devices stay in sync.
    (async () => {
      const local = (await fetchLocalStoreJson()) || readLocalStorageStore();
      const localEmpty =
        (!Array.isArray(local.products) || local.products.length === 0) &&
        (!Array.isArray(local.shippingRates) || local.shippingRates.length === 0);
      if (localEmpty) {
        const pubPatch = await pullPublicFromCloud();
        if (pubPatch && (pubPatch.products?.length || pubPatch.shippingRates?.length || pubPatch.company || pubPatch.promoBanner || pubPatch.showcase || pubPatch.ftlConfig)) {
          savePatchToLocalStorage(pubPatch);
          await saveLocalStoreJson(pubPatch);
          window.dispatchEvent(new CustomEvent("solap-cloud-hydrated", { detail: pubPatch }));
        }
      } else {
        await Promise.all([pullPromoBanner(), pullShowcase(), pullFtlConfig()]);
      }
    })().catch(() => {});
  } catch (err) {
    console.error("Firebase cloud init error:", err);
    if (resolveAuthReady) {
      resolveAuthReady();
      resolveAuthReady = null;
    }
  }
}

const initPromise = initFirebase();

function formatAuthError(err) {
  const code = String(err?.code || "");
  if (code === "auth/popup-blocked") {
    return "Popup login Google diblokir oleh browser. Silakan izinkan popup untuk situs ini lalu coba lagi.";
  }
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
    return "Jendela login Google ditutup sebelum selesai. Silakan klik Masuk lagi dan pilih akun " + ADMIN_EMAIL + ".";
  }
  if (code === "auth/unauthorized-domain") {
    return "Domain (" + window.location.hostname + ") belum terdaftar di Authorized Domains Firebase Auth.";
  }
  if (code === "auth/network-request-failed") {
    return "Koneksi ke layanan login Google gagal. Periksa jaringan internet Anda lalu coba lagi.";
  }
  return String(err?.message || "Gagal login dengan Akun Google CEO.");
}

function sanitizeTrackingMilestones(raw) {
  const list = Array.isArray(raw) ? raw.slice(0, 10) : [];
  const validStages = new Set(["diterima_gudang", "berangkat", "perjalanan", "diterima_cust"]);
  return list
    .filter((it) => it && typeof it === "object")
    .map((it) => {
      const stage = validStages.has(String(it.stage || "")) ? String(it.stage) : "diterima_gudang";
      const rawPhoto = String(it.photoUrl || "").trim();
      let photoUrl = "";
      if (/^https?:\/\//i.test(rawPhoto)) photoUrl = rawPhoto.slice(0, 600);
      else if (/^data:image\/(jpeg|jpg|png|webp);base64,[a-zA-Z0-9+/=]+$/i.test(rawPhoto) && rawPhoto.length <= 220000) {
        photoUrl = rawPhoto;
      }
      const rawVideo = String(it.videoUrl || "").trim();
      const videoUrl = /^https?:\/\//i.test(rawVideo) ? rawVideo.slice(0, 600) : "";
      return {
        stage,
        label: trunc(it.label || stage, 80),
        active: Boolean(it.active),
        tanggal: trunc(it.tanggal || "", 20),
        jam: trunc(it.jam || "", 12),
        lokasi: trunc(it.lokasi || "", 140),
        catatan: trunc(it.catatan || "", 260),
        photoUrl,
        videoUrl,
        updatedAt: trunc(it.updatedAt || "", 40),
      };
    });
}

async function savePublicTracking(codes, info) {
  await initPromise;
  if (!db) return { synced: false, reason: "offline", message: "Cloud Firestore belum siap." };
  if (!getState().isAdmin) {
    return {
      synced: false,
      reason: "not_admin",
      message: "Login Google CEO (" + ADMIN_EMAIL + ") diperlukan untuk publikasi ke Tracking Website.",
    };
  }
  const codeList = (Array.isArray(codes) ? codes : [codes])
    .map((c) => safeId(String(c || "").toUpperCase(), "").slice(0, 120))
    .filter((c) => c.length >= 2);
  if (codeList.length === 0) {
    return { synced: false, reason: "no_code", message: "Kode tracking tidak valid." };
  }
  const milestones = sanitizeTrackingMilestones(info?.milestones);
  const estSize = JSON.stringify(milestones).length;
  if (estSize > 850000) {
    return {
      synced: false,
      reason: "too_large",
      message: "Total ukuran foto melebihi batas dokumen cloud (1MB). Kurangi foto atau gunakan link https://.",
    };
  }
  try {
    const basePayload = {
      status: trunc(info?.status || "diproses", 60),
      originCity: trunc(info?.originCity || "Tangerang Raya", 120),
      destCity: trunc(info?.destCity || "-", 120),
      moda: trunc(info?.moda || "darat", 40),
      koli: nonNeg(info?.koli, 0),
      weightKg: nonNeg(info?.weightKg, 0),
      milestones,
      updatedAt: serverTimestamp(),
    };
    const uniqueCodes = Array.from(new Set(codeList));
    for (const c of uniqueCodes) {
      await setDoc(doc(db, "tracking_public", c), {
        code: c,
        ...basePayload,
      });
    }
    return { synced: true, codes: uniqueCodes };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, "tracking_public");
    } catch (wrapped) {
      return { synced: false, reason: "error", message: wrapped.message };
    }
  }
}

async function getPublicTracking(codes) {
  await initPromise;
  if (!db) return null;
  const codeList = Array.from(
    new Set(
      (Array.isArray(codes) ? codes : [codes])
        .map((c) => safeId(String(c || "").toUpperCase(), "").slice(0, 120))
        .filter((c) => c.length >= 2)
    )
  );
  for (const c of codeList) {
    try {
      const snap = await getDoc(doc(db, "tracking_public", c));
      if (snap.exists()) {
        const d = snap.data();
        return {
          code: d.code || c,
          status: d.status || "",
          originCity: d.originCity || "",
          destCity: d.destCity || "",
          moda: d.moda || "",
          koli: Number(d.koli) || 0,
          weightKg: Number(d.weightKg) || 0,
          milestones: sanitizeTrackingMilestones(d.milestones),
        };
      }
    } catch {
      // Try next candidate code
    }
  }
  return null;
}

window.__SOLAP_CLOUD = {
  getState,
  subscribe(cb) {
    listeners.add(cb);
    cb(getState());
    return () => listeners.delete(cb);
  },
  async signInWithGoogle() {
    await initPromise;
    if (!auth || !googleProvider) throw new Error("Firebase Cloud belum siap. Muat ulang halaman.");
    let cred;
    try {
      cred = await signInWithPopup(auth, googleProvider);
    } catch (err) {
      throw new Error(formatAuthError(err));
    }
    const pickedEmail = String(cred?.user?.email || "").toLowerCase();
    const verified = Boolean(cred?.user?.emailVerified);
    if (!verified || pickedEmail !== ADMIN_EMAIL) {
      try {
        await signOut(auth);
      } catch {}
      currentUser = null;
      notify();
      throw new Error(
        "Akun " + (pickedEmail || "(tidak dikenal)") + " bukan akun CEO resmi. Gunakan akun Google CEO: " + ADMIN_EMAIL + "."
      );
    }
    currentUser = cred.user;
    authReady = true;
    notify();
    return getState();
  },
  async signOutCloud() {
    await initPromise;
    if (!auth) return;
    await signOut(auth);
    currentUser = null;
    notify();
  },
  async getIdToken(forceRefresh = false) {
    await initPromise;
    await authReadyPromise;
    if (!auth?.currentUser) return "";
    return auth.currentUser.getIdToken(forceRefresh);
  },
  syncNow,
  pullAllFromCloud,
  pullPublicFromCloud,
  pushPatchToCloud,
  savePromoBanner,
  pullPromoBanner,
  saveShowcase,
  pullShowcase,
  saveFtlConfig,
  pullFtlConfig,
  savePublicTracking,
  getPublicTracking,
  async watchPublicPromos(onUpdate) {
    await initPromise;
    if (!db || typeof onUpdate !== "function") return () => {};
    let active = true;
    const unsubs = [];
    try {
      const unsubBanner = onSnapshot(
        doc(db, "settings", "promo_banner"),
        (snap) => {
          if (!active || !snap.exists()) return;
          const pb = sanitizePromoBanner(snap.data());
          try {
            localStorage.setItem("sap_promo_banner_v1", JSON.stringify(pb));
            window.dispatchEvent(new CustomEvent("solap-promo-updated", { detail: pb }));
          } catch {}
          try {
            onUpdate({ source: "promo_banner", promoBanner: pb });
          } catch {}
        },
        (err) => {
          console.warn("watchPublicPromos(promo_banner) error:", err?.message || err);
        }
      );
      unsubs.push(unsubBanner);
    } catch {}
    try {
      const unsubFtl = onSnapshot(
        doc(db, "settings", "ftl_config"),
        (snap) => {
          if (!active || !snap.exists()) return;
          const fc = sanitizeFtlConfig(snap.data());
          try {
            localStorage.setItem("sap_ftl_config_v1", JSON.stringify(fc));
            window.dispatchEvent(new CustomEvent("solap-ftl-updated", { detail: fc }));
          } catch {}
          try {
            onUpdate({ source: "ftl_config", ftlConfig: fc });
          } catch {}
        },
        (err) => {
          console.warn("watchPublicPromos(ftl_config) error:", err?.message || err);
        }
      );
      unsubs.push(unsubFtl);
    } catch {}
    return () => {
      active = false;
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  },
  async watchPublicTrackingCodes(codes, onUpdate) {
    await initPromise;
    if (!db || typeof onUpdate !== "function") return () => {};
    const codeList = Array.from(
      new Set(
        (Array.isArray(codes) ? codes : [codes])
          .map((c) => safeId(String(c || "").toUpperCase(), "").slice(0, 120))
          .filter((c) => c.length >= 2)
      )
    ).slice(0, 5);
    let active = true;
    const unsubs = codeList.map((code) => {
      try {
        return onSnapshot(
          doc(db, "tracking_public", code),
          (snap) => {
            if (!active || !snap.exists()) return;
            const d = snap.data();
            try {
              onUpdate({
                code: d.code || code,
                tracking: {
                  code: d.code || code,
                  status: d.status || "",
                  originCity: d.originCity || "",
                  destCity: d.destCity || "",
                  moda: d.moda || "",
                  koli: Number(d.koli) || 0,
                  weightKg: Number(d.weightKg) || 0,
                  milestones: sanitizeTrackingMilestones(d.milestones),
                },
              });
            } catch {}
          },
          (err) => {
            console.warn("watchPublicTrackingCodes(" + code + ") error:", err?.message || err);
          }
        );
      } catch {
        return () => {};
      }
    });
    return () => {
      active = false;
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  },
  notifyStoreSaved(patch) {
    if (patch && typeof patch === "object") {
      scheduleAutoPush(patch);
    }
  },
  notifyBookingCreated,
  notifyBpjsCreated,
  notifyBuilderCreated,
  notifyWebsiteCreated,
  notifyScrapCreated,
  notifyMovingCreated,
};
