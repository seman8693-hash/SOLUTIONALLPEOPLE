import fs from "fs";
import path from "path";
import * as webpushNamespace from "web-push";

const webpush: typeof import("web-push") = (webpushNamespace as any).default || webpushNamespace;

const DATA_DIR = path.join(process.cwd(), "data_store");
const VAPID_FILE = path.join(DATA_DIR, "vapid_keys.json");
const SUBS_FILE = path.join(DATA_DIR, "push_subscriptions.json");

export interface PushTopics {
  promo: boolean;
  shipment: boolean;
}

export interface StoredPushSub {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  watchedCodes: string[];
  topics: PushTopics;
  updatedAt: string;
}

export interface PushPayload {
  kind: "promo" | "shipment" | "broadcast" | "info";
  title: string;
  body: string;
  code?: string;
  url?: string;
  tag?: string;
  requireInteraction?: boolean;
}

let vapidReady = false;
let cachedPublicKey = "";

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function initWebPush(): string {
  if (vapidReady && cachedPublicKey) return cachedPublicKey;
  try {
    let pub = String(process.env.VAPID_PUBLIC_KEY || "").trim();
    let priv = String(process.env.VAPID_PRIVATE_KEY || "").trim();

    if (!pub || !priv) {
      ensureDataDir();
      if (fs.existsSync(VAPID_FILE)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(VAPID_FILE, "utf-8"));
          if (parsed?.publicKey && parsed?.privateKey) {
            pub = String(parsed.publicKey).trim();
            priv = String(parsed.privateKey).trim();
          }
        } catch {}
      }
      if (!pub || !priv) {
        const generated = webpush.generateVAPIDKeys();
        pub = generated.publicKey;
        priv = generated.privateKey;
        fs.writeFileSync(
          VAPID_FILE,
          JSON.stringify({ publicKey: pub, privateKey: priv, createdAt: new Date().toISOString() }, null, 2),
          "utf-8"
        );
      }
    }

    webpush.setVapidDetails("mailto:procurement@solutionallpeople.co.id", pub, priv);
    cachedPublicKey = pub;
    vapidReady = true;
    return pub;
  } catch (err) {
    console.warn("WebPush init skipped:", err);
    return "";
  }
}

function readSubs(): StoredPushSub[] {
  try {
    if (!fs.existsSync(SUBS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(SUBS_FILE, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSubs(subs: StoredPushSub[]) {
  try {
    ensureDataDir();
    const tmp = `${SUBS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(subs.slice(0, 2000), null, 2), "utf-8");
    fs.renameSync(tmp, SUBS_FILE);
  } catch (err) {
    console.warn("Failed to write push subscriptions:", err);
  }
}

function normalizeCodes(raw: any): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((c) => String(c || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, ""))
        .filter((c) => c.length >= 2 && c.length <= 60)
    )
  ).slice(0, 25);
}

export function upsertPushSubscription(body: any): { ok: boolean; error?: string; count?: number } {
  const sub = body?.subscription || body;
  const endpoint = String(sub?.endpoint || "").trim();
  const p256dh = String(sub?.keys?.p256dh || "").trim();
  const auth = String(sub?.keys?.auth || "").trim();

  if (!/^https:\/\/.{8,600}$/i.test(endpoint) || !p256dh || !auth) {
    return { ok: false, error: "Subscription Web Push tidak valid." };
  }

  const watchedCodes = normalizeCodes(body?.watchedCodes);
  const topics: PushTopics = {
    promo: body?.topics?.promo !== false,
    shipment: body?.topics?.shipment !== false,
  };

  const subs = readSubs();
  const nextEntry: StoredPushSub = {
    endpoint,
    expirationTime: typeof sub.expirationTime === "number" ? sub.expirationTime : null,
    keys: { p256dh, auth },
    watchedCodes,
    topics,
    updatedAt: new Date().toISOString(),
  };
  const idx = subs.findIndex((s) => s.endpoint === endpoint);
  if (idx >= 0) {
    const mergedCodes = Array.from(new Set([...(subs[idx].watchedCodes || []), ...watchedCodes])).slice(0, 25);
    subs[idx] = { ...nextEntry, watchedCodes: watchedCodes.length ? watchedCodes : mergedCodes };
  } else {
    subs.unshift(nextEntry);
  }
  writeSubs(subs);
  return { ok: true, count: subs.length };
}

export function updateSubscriptionWatchlist(endpointRaw: any, watchedCodesRaw: any, topicsRaw?: any) {
  const endpoint = String(endpointRaw || "").trim();
  if (!endpoint) return false;
  const subs = readSubs();
  const idx = subs.findIndex((s) => s.endpoint === endpoint);
  if (idx < 0) return false;
  const watchedCodes = normalizeCodes(watchedCodesRaw);
  const topics: PushTopics = {
    promo: topicsRaw?.promo !== undefined ? Boolean(topicsRaw.promo) : subs[idx].topics?.promo !== false,
    shipment: topicsRaw?.shipment !== undefined ? Boolean(topicsRaw.shipment) : subs[idx].topics?.shipment !== false,
  };
  subs[idx] = {
    ...subs[idx],
    watchedCodes,
    topics,
    updatedAt: new Date().toISOString(),
  };
  writeSubs(subs);
  return true;
}

export function removePushSubscription(endpointRaw: any) {
  const endpoint = String(endpointRaw || "").trim();
  if (!endpoint) return;
  const subs = readSubs().filter((s) => s.endpoint !== endpoint);
  writeSubs(subs);
}

export function getPushSubscriberStats() {
  const subs = readSubs();
  return {
    total: subs.length,
    promoEnabled: subs.filter((s) => s.topics?.promo !== false).length,
    shipmentEnabled: subs.filter((s) => s.topics?.shipment !== false).length,
  };
}

export async function dispatchWebPush(
  filterFn: (sub: StoredPushSub) => boolean,
  payload: PushPayload
): Promise<{ sent: number; failed: number }> {
  const pub = initWebPush();
  if (!pub) return { sent: 0, failed: 0 };
  const subs = readSubs();
  const targets = subs.filter(filterFn);
  if (targets.length === 0) return { sent: 0, failed: 0 };

  const jsonPayload = JSON.stringify({
    title: payload.title,
    body: payload.body,
    kind: payload.kind,
    code: payload.code || "",
    url: payload.url || "/",
    tag: payload.tag || `solap-${payload.kind}-${payload.code || "all"}`,
    requireInteraction: Boolean(payload.requireInteraction),
  });

  const expiredEndpoints = new Set<string>();
  let sent = 0;
  let failed = 0;

  await Promise.all(
    targets.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            expirationTime: sub.expirationTime ?? null,
            keys: sub.keys,
          },
          jsonPayload
        );
        sent += 1;
      } catch (err: any) {
        failed += 1;
        const status = Number(err?.statusCode || 0);
        if (status === 404 || status === 410) {
          expiredEndpoints.add(sub.endpoint);
        }
      }
    })
  );

  if (expiredEndpoints.size > 0) {
    writeSubs(subs.filter((s) => !expiredEndpoints.has(s.endpoint)));
  }
  return { sent, failed };
}

function summarizePromoSig(db: Record<string, any>): string {
  const pb = db?.promoBanner || {};
  const fc = db?.ftlConfig || {};
  const items = Array.isArray(pb.items) ? pb.items.filter((x: any) => x?.active !== false) : [];
  const ftlPromos = Array.isArray(fc.promos) ? fc.promos.filter((x: any) => x?.active !== false) : [];
  return JSON.stringify({
    title: pb.title || "",
    ev: pb.eventBanner?.enabled ? `${pb.eventBanner?.label || ""}|${pb.eventBanner?.endDate || ""}` : "",
    items: items.map((x: any) => `${x.id}:${x.asal}->${x.tujuan}:${x.harga}:${x.satuan}`),
    ftl: ftlPromos.map((x: any) => `${x.id}:${x.label}:${x.nilaiDiskon}`),
  });
}

function shipmentFingerprint(rec: any): string {
  if (!rec || typeof rec !== "object") return "";
  const ms = Array.isArray(rec.milestones) ? rec.milestones : [];
  const activeMs = ms.filter((m: any) => m?.active).map((m: any) => `${m.stage}:${m.lokasi || ""}:${m.tanggal || ""}`);
  return JSON.stringify({
    status: rec.status || "",
    noIssued: rec.noIssued || "",
    trackingStatus: rec.trackingStatus || "",
    stageIndex: rec.stageIndex ?? -1,
    packingStatus: rec.packingStatus || "",
    biayaPacking: Number(rec.biayaPacking) || 0,
    podLocked: Boolean(rec.podLocked),
    ms: activeMs,
  });
}

export function detectAndDispatchAutoPush(prevDb: Record<string, any>, nextDb: Record<string, any>) {
  try {
    // 1. Auto Push on Promo Changes
    const prevPromoSig = summarizePromoSig(prevDb);
    const nextPromoSig = summarizePromoSig(nextDb);
    if (prevPromoSig !== nextPromoSig) {
      const pb = nextDb?.promoBanner || {};
      const activeItems = Array.isArray(pb.items) ? pb.items.filter((x: any) => x?.active !== false) : [];
      const ftlPromos = Array.isArray(nextDb?.ftlConfig?.promos)
        ? nextDb.ftlConfig.promos.filter((x: any) => x?.active !== false)
        : [];

      let title = "Promo Terbaru SOLAP Cargo!";
      let body = "Cek tarif promo LTL & armada FTL terbaru langsung di aplikasi.";
      if (pb?.eventBanner?.enabled && pb?.eventBanner?.label) {
        title = `Event Promo: ${pb.eventBanner.label}`;
        body = pb.eventBanner.subtitle || "Nikmati tarif hemat pengiriman cargo dari Tangerang Raya.";
      } else if (activeItems.length > 0) {
        const top = activeItems[0];
        title = `Promo ${String(top.moda || "Cargo").toUpperCase()}: ${top.asal || "Tangerang"} → ${top.tujuan || "Indonesia"}`;
        body = `Mulai Rp ${Number(top.harga || 0).toLocaleString("id-ID")}${top.satuan || "/kg"}${top.estimasi ? " (" + top.estimasi + ")" : ""}. Booking langsung di aplikasi!`;
      } else if (ftlPromos.length > 0) {
        const fp = ftlPromos[0];
        title = `Promo Armada FTL: ${fp.label}`;
        body = `Diskon ${fp.tipeDiskon === "nominal" ? "Rp " + Number(fp.nilaiDiskon || 0).toLocaleString("id-ID") : fp.nilaiDiskon + "%"} untuk sewa truk FTL.`;
      }

      dispatchWebPush((s) => s.topics?.promo !== false, {
        kind: "promo",
        title,
        body,
        url: "/?tab=promo",
        tag: "solap-promo-update",
      }).catch(() => {});
    }

    // 2. Auto Push on Booking / Shipment Updates
    const prevBookings = new Map<string, any>(
      (Array.isArray(prevDb?.bookings) ? prevDb.bookings : []).map((b: any) => [String(b?.id || ""), b])
    );
    const nextBookings = Array.isArray(nextDb?.bookings) ? nextDb.bookings : [];

    for (const b of nextBookings) {
      const id = String(b?.id || "").trim();
      if (!id) continue;
      const old = prevBookings.get(id);
      if (!old) continue;
      if (shipmentFingerprint(old) === shipmentFingerprint(b)) continue;

      const codes = Array.from(
        new Set([id, b?.noIssued, b?.shipmentId].map((x) => String(x || "").trim().toUpperCase()).filter(Boolean))
      );
      const displayCode = String(b?.noIssued || id).toUpperCase();
      let title = `Update Kiriman ${displayCode}`;
      let body = `Status terbaru: ${String(b?.trackingStatus || b?.status || "Diperbarui").toUpperCase()}`;

      if (!old.noIssued && b.noIssued) {
        title = `Resi Issued Terbit: ${b.noIssued}`;
        body = `Booking ${id} (${b.asal || "Tangerang"} → ${b.tujuan || "Tujuan"}) telah diterbitkan nomor resi resmi.`;
      } else if (old.status !== b.status) {
        title = `Status Booking ${displayCode}: ${String(b.status).toUpperCase()}`;
        body = `Pengiriman ${b.asal || "Tangerang"} → ${b.tujuan || "Tujuan"} diperbarui.`;
      } else if (old.packingStatus !== b.packingStatus || Number(old.biayaPacking || 0) !== Number(b.biayaPacking || 0)) {
        title = `Update Packing Kiriman ${displayCode}`;
        body = `Status packing: ${b.packingStatus || "Dikonfirmasi"}${Number(b.biayaPacking) > 0 ? " • Biaya Rp " + Number(b.biayaPacking).toLocaleString("id-ID") : ""}.`;
      } else if (b.podLocked && !old.podLocked) {
        title = `Kiriman ${displayCode} Telah Diterima (POD)`;
        body = `Barang telah sampai di tujuan (${b.tujuan || "-"}) dan POD resmi telah dikunci.`;
      } else if ((b.stageIndex ?? -1) !== (old.stageIndex ?? -1)) {
        const ms = Array.isArray(b.milestones) ? b.milestones.filter((m: any) => m?.active) : [];
        const latest = ms[ms.length - 1];
        title = `Progres Kiriman ${displayCode}`;
        body = latest?.label ? `Tahap: ${latest.label}${latest.lokasi ? " (" + latest.lokasi + ")" : ""}` : body;
      }

      dispatchWebPush(
        (s) => s.topics?.shipment !== false && s.watchedCodes.some((wc) => codes.includes(wc)),
        {
          kind: "shipment",
          code: displayCode,
          title,
          body,
          url: `/?track=${encodeURIComponent(displayCode)}`,
          tag: `solap-ship-${displayCode}`,
          requireInteraction: true,
        }
      ).catch(() => {});
    }

    const prevShips = new Map<string, any>(
      (Array.isArray(prevDb?.shipments) ? prevDb.shipments : []).map((s: any) => [String(s?.id || ""), s])
    );
    const nextShips = Array.isArray(nextDb?.shipments) ? nextDb.shipments : [];

    for (const sh of nextShips) {
      const id = String(sh?.id || "").trim();
      if (!id) continue;
      const old = prevShips.get(id);
      if (!old) continue;
      if (shipmentFingerprint(old) === shipmentFingerprint(sh)) continue;

      const codes = Array.from(
        new Set(
          [id, sh?.noResi, sh?.resi, sh?.bookingId, sh?.noIssued]
            .map((x) => String(x || "").trim().toUpperCase())
            .filter(Boolean)
        )
      );
      const displayCode = String(sh?.noResi || sh?.noIssued || id).toUpperCase();
      const ms = Array.isArray(sh.milestones) ? sh.milestones.filter((m: any) => m?.active) : [];
      const latest = ms[ms.length - 1];
      const title = sh.podLocked
        ? `Kiriman ${displayCode} Selesai (POD)`
        : `Update Resi ${displayCode}`;
      const body = latest?.label
        ? `${latest.label}${latest.lokasi ? " • " + latest.lokasi : ""}`
        : `Status kiriman: ${String(sh.status || "Diperbarui").toUpperCase()}`;

      dispatchWebPush(
        (s) => s.topics?.shipment !== false && s.watchedCodes.some((wc) => codes.includes(wc)),
        {
          kind: "shipment",
          code: displayCode,
          title,
          body,
          url: `/?track=${encodeURIComponent(displayCode)}`,
          tag: `solap-ship-${displayCode}`,
          requireInteraction: true,
        }
      ).catch(() => {});
    }
  } catch (err) {
    console.warn("Auto push check failed:", err);
  }
}

export function buildPublicPushFeed(db: Record<string, any>, rawCodes: string[]) {
  const pb = db?.promoBanner || null;
  const fc = db?.ftlConfig || null;
  const wantedCodes = normalizeCodes(rawCodes).slice(0, 10);

  const shipmentsOut: Record<string, any>[] = [];
  if (wantedCodes.length > 0) {
    const bookings = Array.isArray(db?.bookings) ? db.bookings : [];
    const ships = Array.isArray(db?.shipments) ? db.shipments : [];

    for (const code of wantedCodes) {
      const sh = ships.find((s: any) =>
        [s?.id, s?.noResi, s?.resi, s?.bookingId, s?.noIssued]
          .map((x) => String(x || "").trim().toUpperCase())
          .includes(code)
      );
      const bk = bookings.find((b: any) =>
        [b?.id, b?.noIssued, b?.shipmentId]
          .map((x) => String(x || "").trim().toUpperCase())
          .includes(code)
      );
      if (sh || bk) {
        const src = sh || bk;
        shipmentsOut.push({
          code,
          id: src.id || code,
          noIssued: bk?.noIssued || sh?.noIssued || "",
          noResi: sh?.noResi || bk?.noIssued || bk?.id || code,
          status: bk?.status || sh?.status || "diproses",
          trackingStatus: src.trackingStatus || sh?.status || bk?.status || "diproses",
          stageIndex: Number.isFinite(Number(src.stageIndex)) ? Number(src.stageIndex) : -1,
          packingStatus: bk?.packingStatus || sh?.packingStatus || "",
          biayaPacking: Number(bk?.biayaPacking ?? sh?.biayaPacking ?? 0) || 0,
          podLocked: Boolean(src.podLocked || bk?.podLocked),
          asal: src.asal || bk?.asal || "Tangerang Raya",
          tujuan: src.tujuan || bk?.tujuan || "-",
          moda: src.moda || bk?.moda || "darat",
          milestones: Array.isArray(src.milestones)
            ? src.milestones
            : Array.isArray(bk?.milestones)
            ? bk.milestones
            : [],
          updatedAt: src.updatedAt || bk?.updatedAt || "",
        });
      }
    }
  }

  return {
    promoSignature: summarizePromoSig(db),
    promoBanner: pb,
    ftlConfig: fc
      ? {
          title: fc.title || "",
          enabled: fc.enabled !== false,
          promos: Array.isArray(fc.promos) ? fc.promos : [],
        }
      : null,
    announcements: Array.isArray(db?.pushAnnouncements) ? db.pushAnnouncements.slice(0, 10) : [],
    shipments: shipmentsOut,
    updatedAt: db?.updatedAt || new Date().toISOString(),
  };
}
