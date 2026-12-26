export type NotificationKind = "promo" | "shipment" | "info";

export interface CustomerNotificationItem {
  id: string;
  sigKey: string;
  kind: NotificationKind;
  title: string;
  body: string;
  code?: string;
  url?: string;
  createdAt: string;
  read: boolean;
}

export interface PushPreferences {
  enabled: boolean;
  promo: boolean;
  shipment: boolean;
  promptDismissed: boolean;
}

const NOTIF_LIST_KEY = "sap_customer_notifications_v1";
const PUSH_PREFS_KEY = "sap_push_prefs_v1";
const SEEN_SIGS_KEY = "sap_push_seen_snapshot_v1";
const WATCHED_CODES_KEY = "sap_watched_tracking_codes_v1";

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, val: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {}
}

export function getPushPreferences(): PushPreferences {
  const saved = safeReadJson<Partial<PushPreferences>>(PUSH_PREFS_KEY, {});
  const granted = typeof Notification !== "undefined" && Notification.permission === "granted";
  return {
    enabled: saved.enabled !== undefined ? Boolean(saved.enabled) : granted,
    promo: saved.promo !== false,
    shipment: saved.shipment !== false,
    promptDismissed: Boolean(saved.promptDismissed),
  };
}

export function savePushPreferences(patch: Partial<PushPreferences>): PushPreferences {
  const next = { ...getPushPreferences(), ...patch };
  safeWriteJson(PUSH_PREFS_KEY, next);
  try {
    window.dispatchEvent(new CustomEvent("solap-push-prefs-changed", { detail: next }));
  } catch {}
  syncCurrentSubscriptionWatchlist().catch(() => {});
  return next;
}

export function getCustomerNotifications(): CustomerNotificationItem[] {
  const list = safeReadJson<CustomerNotificationItem[]>(NOTIF_LIST_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function getUnreadNotificationCount(): number {
  return getCustomerNotifications().filter((n) => !n.read).length;
}

export function markAllNotificationsRead() {
  const next = getCustomerNotifications().map((n) => ({ ...n, read: true }));
  safeWriteJson(NOTIF_LIST_KEY, next);
  dispatchNotifChanged();
}

export function markNotificationRead(id: string) {
  const next = getCustomerNotifications().map((n) => (n.id === id ? { ...n, read: true } : n));
  safeWriteJson(NOTIF_LIST_KEY, next);
  dispatchNotifChanged();
}

export function clearAllNotifications() {
  safeWriteJson(NOTIF_LIST_KEY, []);
  dispatchNotifChanged();
}

function dispatchNotifChanged() {
  try {
    window.dispatchEvent(new CustomEvent("solap-notifications-changed"));
  } catch {}
}

export function getWatchedTrackingCodes(): string[] {
  const manual = safeReadJson<string[]>(WATCHED_CODES_KEY, []);
  const bookings = safeReadJson<any[]>("sap_bookings_v2", []);
  const shipments = safeReadJson<any[]>("sap_shipments_v2", []);
  const collected: string[] = [];

  for (const c of Array.isArray(manual) ? manual : []) {
    collected.push(String(c || "").trim().toUpperCase());
  }
  for (const b of Array.isArray(bookings) ? bookings.slice(0, 10) : []) {
    if (b?.noIssued) collected.push(String(b.noIssued).trim().toUpperCase());
    if (b?.id) collected.push(String(b.id).trim().toUpperCase());
  }
  for (const s of Array.isArray(shipments) ? shipments.slice(0, 8) : []) {
    if (s?.noResi) collected.push(String(s.noResi).trim().toUpperCase());
    if (s?.id) collected.push(String(s.id).trim().toUpperCase());
  }

  return Array.from(
    new Set(collected.filter((c) => /^[A-Z0-9_-]{3,40}$/.test(c)))
  ).slice(0, 15);
}

export function addWatchedTrackingCode(rawCode: string): string[] {
  const code = String(rawCode || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "");
  if (code.length < 3) return getWatchedTrackingCodes();
  const manual = safeReadJson<string[]>(WATCHED_CODES_KEY, []);
  const nextManual = Array.from(new Set([code, ...(Array.isArray(manual) ? manual : [])])).slice(0, 15);
  safeWriteJson(WATCHED_CODES_KEY, nextManual);
  try {
    window.dispatchEvent(new CustomEvent("solap-watchlist-changed", { detail: getWatchedTrackingCodes() }));
  } catch {}
  syncCurrentSubscriptionWatchlist().catch(() => {});
  return getWatchedTrackingCodes();
}

export function removeWatchedTrackingCode(rawCode: string): string[] {
  const code = String(rawCode || "").trim().toUpperCase();
  const manual = safeReadJson<string[]>(WATCHED_CODES_KEY, []);
  const nextManual = (Array.isArray(manual) ? manual : []).filter((c) => String(c).toUpperCase() !== code);
  safeWriteJson(WATCHED_CODES_KEY, nextManual);
  try {
    window.dispatchEvent(new CustomEvent("solap-watchlist-changed", { detail: getWatchedTrackingCodes() }));
  } catch {}
  syncCurrentSubscriptionWatchlist().catch(() => {});
  return getWatchedTrackingCodes();
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

async function getSwRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration("/");
    if (existing) return existing;
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null;
  }
}

export async function dispatchOsPushNotification(payload: {
  title: string;
  body: string;
  kind: NotificationKind;
  code?: string;
  url?: string;
  tag?: string;
}) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const prefs = getPushPreferences();
  if (!prefs.enabled) return;

  try {
    const reg = await getSwRegistration();
    if (reg) {
      if (reg.active) {
        reg.active.postMessage({
          type: "SOLAP_SHOW_NOTIFICATION",
          payload,
        });
        return;
      }
      await reg.showNotification(payload.title, {
        body: payload.body,
        icon: "/pwa-192x192.png",
        badge: "/pwa-192x192.png",
        tag: payload.tag || `solap-${payload.kind}-${payload.code || "info"}`,
        data: { url: payload.url || "/", kind: payload.kind, code: payload.code || "" },
      });
      return;
    }
  } catch {}

  try {
    const n = new Notification(payload.title, {
      body: payload.body,
      icon: "/pwa-192x192.png",
      tag: payload.tag || `solap-${payload.kind}-${payload.code || "info"}`,
    });
    n.onclick = () => {
      window.focus();
      try {
        window.dispatchEvent(
          new CustomEvent("solap-open-notification-target", {
            detail: { kind: payload.kind, code: payload.code || "", url: payload.url || "/" },
          })
        );
      } catch {}
    };
  } catch {}
}

function recordAndPushNotification(input: {
  sigKey: string;
  kind: NotificationKind;
  title: string;
  body: string;
  code?: string;
  url?: string;
  skipOsPush?: boolean;
}) {
  const prefs = getPushPreferences();
  if (input.kind === "promo" && !prefs.promo) return;
  if (input.kind === "shipment" && !prefs.shipment) return;

  const list = getCustomerNotifications();
  if (list.some((it) => it.sigKey === input.sigKey)) return;

  const entry: CustomerNotificationItem = {
    id: `NTF-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
    sigKey: input.sigKey,
    kind: input.kind,
    title: input.title,
    body: input.body,
    code: input.code || "",
    url: input.url || "/",
    createdAt: new Date().toISOString(),
    read: false,
  };
  const next = [entry, ...list].slice(0, 40);
  safeWriteJson(NOTIF_LIST_KEY, next);
  dispatchNotifChanged();

  if (!input.skipOsPush) {
    dispatchOsPushNotification({
      title: input.title,
      body: input.body,
      kind: input.kind,
      code: input.code,
      url: input.url,
      tag: input.sigKey,
    }).catch(() => {});
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function subscribeWebPushToServer(): Promise<boolean> {
  try {
    const reg = await getSwRegistration();
    if (!reg || !("pushManager" in reg)) return false;

    const keyRes = await fetch("/api/push/vapid-public-key", { cache: "no-store" });
    const ct = keyRes.headers.get("content-type") || "";
    if (!keyRes.ok || !ct.includes("application/json")) return false;
    const keyData = await keyRes.json();
    if (!keyData?.enabled || !keyData?.publicKey) return false;

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(String(keyData.publicKey)) as unknown as BufferSource,
      });
    }
    const prefs = getPushPreferences();
    await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subscription: sub.toJSON(),
        watchedCodes: getWatchedTrackingCodes(),
        topics: { promo: prefs.promo, shipment: prefs.shipment },
      }),
    });
    return true;
  } catch {
    return false;
  }
}

export async function syncCurrentSubscriptionWatchlist(): Promise<void> {
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration("/");
    if (!reg || !("pushManager" in reg)) return;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;
    const prefs = getPushPreferences();
    await fetch("/api/push/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: sub.endpoint,
        watchedCodes: getWatchedTrackingCodes(),
        topics: { promo: prefs.promo, shipment: prefs.shipment },
      }),
    });
  } catch {}
}

export async function enableCustomerPushNotifications(options?: { sendWelcome?: boolean }): Promise<{
  granted: boolean;
  permission: NotificationPermission | "unsupported";
  webPushSubscribed: boolean;
}> {
  if (typeof Notification === "undefined") {
    return { granted: false, permission: "unsupported", webPushSubscribed: false };
  }

  let perm: NotificationPermission = Notification.permission;
  if (perm === "default") {
    try {
      perm = await Notification.requestPermission();
    } catch {
      perm = Notification.permission;
    }
  }

  if (perm !== "granted") {
    savePushPreferences({ enabled: false, promptDismissed: perm === "denied" });
    return { granted: false, permission: perm, webPushSubscribed: false };
  }

  savePushPreferences({ enabled: true, promo: true, shipment: true, promptDismissed: true });
  await getSwRegistration();
  const webPushSubscribed = await subscribeWebPushToServer();

  if (options?.sendWelcome !== false) {
    recordAndPushNotification({
      sigKey: `welcome-${new Date().toISOString().slice(0, 10)}`,
      kind: "info",
      title: "Notifikasi SOLAP Cargo Aktif!",
      body: "Promo terbaru LTL/FTL serta update resi, packing & pengiriman akan muncul otomatis di HP Anda.",
      url: "/",
    });
  }

  return { granted: true, permission: perm, webPushSubscribed };
}

function getSeenMap(): Record<string, string> {
  return safeReadJson<Record<string, string>>(SEEN_SIGS_KEY, {});
}

function setSeenMap(map: Record<string, string>) {
  safeWriteJson(SEEN_SIGS_KEY, map);
}

export function processPromoBannerSnapshot(pb: any) {
  if (!pb || typeof pb !== "object") return;
  const activeItems = (Array.isArray(pb.items) ? pb.items : []).filter((x: any) => x?.active !== false);
  const ev = pb.eventBanner?.enabled ? `${pb.eventBanner.label || ""}|${pb.eventBanner.subtitle || ""}|${pb.eventBanner.endDate || ""}` : "";
  const sig = JSON.stringify({
    ev,
    items: activeItems.map((x: any) => `${x.id}:${x.asal}->${x.tujuan}:${x.harga}:${x.satuan}:${x.badge}`),
  });

  const seen = getSeenMap();
  const prev = seen["promo_ltl"];
  if (!prev) {
    seen["promo_ltl"] = sig;
    setSeenMap(seen);
    return;
  }
  if (prev === sig) return;
  seen["promo_ltl"] = sig;
  setSeenMap(seen);

  let title = "Promo Baru SOLAP Cargo!";
  let body = "Ada penawaran tarif promo cargo terbaru. Cek detailnya sekarang.";
  if (pb.eventBanner?.enabled && pb.eventBanner?.label) {
    title = `Event Promo: ${pb.eventBanner.label}`;
    body = pb.eventBanner.subtitle || "Promo spesial pengiriman darat, laut, dan udara telah dibuka.";
  } else if (activeItems.length > 0) {
    const top = activeItems[0];
    title = `Promo ${String(top.moda || "Cargo").toUpperCase()}: ${top.asal || "Tangerang"} → ${top.tujuan || "Indonesia"}`;
    body = `Tarif promo Rp ${Number(top.harga || 0).toLocaleString("id-ID")}${top.satuan || "/kg"}${top.estimasi ? " • " + top.estimasi : ""}.`;
  }

  recordAndPushNotification({
    sigKey: `promo-ltl-${hashSimple(sig)}`,
    kind: "promo",
    title,
    body,
    url: "/?tab=promo",
  });
}

export function processFtlPromoSnapshot(fc: any) {
  if (!fc || typeof fc !== "object") return;
  const promos = (Array.isArray(fc.promos) ? fc.promos : []).filter((x: any) => x?.active !== false);
  const sig = JSON.stringify(
    promos.map((x: any) => `${x.id}:${x.label}:${x.tipeDiskon}:${x.nilaiDiskon}:${x.armadaId}`)
  );
  const seen = getSeenMap();
  const prev = seen["promo_ftl"];
  if (!prev) {
    seen["promo_ftl"] = sig;
    setSeenMap(seen);
    return;
  }
  if (prev === sig) return;
  seen["promo_ftl"] = sig;
  setSeenMap(seen);

  if (promos.length === 0) return;
  const top = promos[0];
  const discTxt =
    top.tipeDiskon === "nominal"
      ? `Rp ${Number(top.nilaiDiskon || 0).toLocaleString("id-ID")}`
      : `${Number(top.nilaiDiskon || 0)}%`;
  recordAndPushNotification({
    sigKey: `promo-ftl-${hashSimple(sig)}`,
    kind: "promo",
    title: `Promo Sewa Truk FTL: ${top.label}`,
    body: `Nikmati diskon ${discTxt} untuk pengiriman Full Truck Load (FTL).`,
    url: "/?tab=promo",
  });
}

export function processShipmentSnapshot(codeRaw: string, data: any) {
  const code = String(codeRaw || data?.code || data?.noResi || data?.noIssued || data?.id || "")
    .trim()
    .toUpperCase();
  if (!code || !data || typeof data !== "object") return;

  const milestones = Array.isArray(data.milestones) ? data.milestones : [];
  const activeMs = milestones.filter((m: any) => m?.active);
  const lastMs = activeMs[activeMs.length - 1];

  const sigObj = {
    status: String(data.status || ""),
    trackingStatus: String(data.trackingStatus || ""),
    noIssued: String(data.noIssued || ""),
    packingStatus: String(data.packingStatus || ""),
    biayaPacking: Number(data.biayaPacking) || 0,
    podLocked: Boolean(data.podLocked),
    activeCount: activeMs.length,
    lastStage: String(lastMs?.stage || ""),
    lastNote: String(lastMs?.catatan || ""),
    lastPhoto: Boolean(lastMs?.photoUrl),
  };
  const sig = JSON.stringify(sigObj);
  const key = `ship:${code}`;
  const seen = getSeenMap();
  const prevRaw = seen[key];

  if (!prevRaw) {
    seen[key] = sig;
    setSeenMap(seen);
    return;
  }
  if (prevRaw === sig) return;

  let prevObj: Partial<typeof sigObj> = {};
  try {
    prevObj = JSON.parse(prevRaw);
  } catch {}
  seen[key] = sig;
  setSeenMap(seen);

  const displayCode = String(data.noIssued || data.noResi || code).toUpperCase();
  let title = `Update Kiriman ${displayCode}`;
  let body = lastMs?.label
    ? `${lastMs.label}${lastMs.lokasi ? " • " + lastMs.lokasi : ""}`
    : `Status kiriman diperbarui: ${String(data.status || data.trackingStatus || "Diproses").toUpperCase()}`;

  if (!prevObj.noIssued && sigObj.noIssued) {
    title = `Resi Issued Terbit: ${sigObj.noIssued}`;
    body = `Kiriman ${code} (${data.originCity || data.asal || "Tangerang"} → ${data.destCity || data.tujuan || "Tujuan"}) sudah diterbitkan.`;
  } else if (sigObj.podLocked && !prevObj.podLocked) {
    title = `Kiriman ${displayCode} Diterima (POD)`;
    body = `Paket telah tiba & diterima di tujuan (${data.destCity || data.tujuan || "-"}).`;
  } else if (
    prevObj.packingStatus !== sigObj.packingStatus ||
    prevObj.biayaPacking !== sigObj.biayaPacking
  ) {
    title = `Update Packing Kiriman ${displayCode}`;
    body = `Packing: ${sigObj.packingStatus || "Dikonfirmasi"}${sigObj.biayaPacking > 0 ? " • Rp " + sigObj.biayaPacking.toLocaleString("id-ID") : ""}.`;
  } else if (sigObj.lastPhoto && !prevObj.lastPhoto) {
    title = `Foto Bukti Baru: ${displayCode}`;
    body = `Dokumentasi terbaru di tahap ${lastMs?.label || "Operasional"} telah diunggah hub.`;
  } else if (lastMs?.label) {
    title = `Progres Kiriman ${displayCode}`;
    body = `${lastMs.label}${lastMs.lokasi ? " • " + lastMs.lokasi : ""}${lastMs.catatan ? " — " + lastMs.catatan : ""}`;
  }

  recordAndPushNotification({
    sigKey: `ship-${displayCode}-${hashSimple(sig)}`,
    kind: "shipment",
    title,
    body,
    code: displayCode,
    url: `/?track=${encodeURIComponent(displayCode)}`,
  });
}

function hashSimple(str: string): string {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(36);
}

let monitorsStarted = false;

export function startCustomerPushMonitors(): () => void {
  if (typeof window === "undefined" || monitorsStarted) return () => {};
  monitorsStarted = true;

  let unsubPromo: (() => void) | null = null;
  let unsubTrack: (() => void) | null = null;
  let serverFeedSupported = true;

  const setupTrackListeners = async () => {
    if (unsubTrack) {
      unsubTrack();
      unsubTrack = null;
    }
    const codes = getWatchedTrackingCodes();
    const cl = (window as any).__SOLAP_CLOUD;
    if (codes.length > 0 && cl?.watchPublicTrackingCodes) {
      try {
        unsubTrack = await cl.watchPublicTrackingCodes(codes, ({ code, tracking }: any) => {
          processShipmentSnapshot(code, tracking);
        });
      } catch {}
    }
  };

  const setupPromoListeners = async () => {
    const cl = (window as any).__SOLAP_CLOUD;
    if (cl?.watchPublicPromos) {
      try {
        unsubPromo = await cl.watchPublicPromos((ev: any) => {
          if (ev?.promoBanner) processPromoBannerSnapshot(ev.promoBanner);
          if (ev?.ftlConfig) processFtlPromoSnapshot(ev.ftlConfig);
        });
      } catch {}
    }
  };

  const pollServerFeed = async () => {
    if (!serverFeedSupported) return;
    try {
      const codes = getWatchedTrackingCodes();
      const qs = codes.length ? `?codes=${encodeURIComponent(codes.join(","))}` : "";
      const res = await fetch(`/api/push/feed${qs}`, { cache: "no-store" });
      const ct = res.headers.get("content-type") || "";
      if (!res.ok || !ct.includes("application/json")) {
        serverFeedSupported = false;
        return;
      }
      const feed = await res.json();
      if (feed?.promoBanner) processPromoBannerSnapshot(feed.promoBanner);
      if (feed?.ftlConfig) processFtlPromoSnapshot(feed.ftlConfig);
      if (Array.isArray(feed?.shipments)) {
        for (const sh of feed.shipments) {
          processShipmentSnapshot(sh.code || sh.noResi || sh.id, sh);
        }
      }
      if (Array.isArray(feed?.announcements) && feed.announcements.length > 0) {
        const latest = feed.announcements[0];
        if (latest?.id && latest?.body) {
          const seen = getSeenMap();
          if (!seen[`ann:${latest.id}`]) {
            seen[`ann:${latest.id}`] = "1";
            setSeenMap(seen);
            recordAndPushNotification({
              sigKey: `ann-${latest.id}`,
              kind: latest.kind === "promo" ? "promo" : "info",
              title: latest.title || "Info Resmi SOLAP Cargo",
              body: latest.body,
              url: latest.kind === "promo" ? "/?tab=promo" : "/",
            });
          }
        }
      }
    } catch {
      serverFeedSupported = false;
    }
  };

  // Seed initial promo states quietly & start listeners
  processPromoBannerSnapshot(safeReadJson("sap_promo_banner_v1", null));
  processFtlPromoSnapshot(safeReadJson("sap_ftl_config_v1", null));
  setupPromoListeners();
  setupTrackListeners();
  pollServerFeed();

  // If already granted & installed, ensure Web Push subscription is registered silently
  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    subscribeWebPushToServer().catch(() => {});
  }

  const onPromoUpdated = (e: Event) => {
    const detail = (e as CustomEvent).detail || safeReadJson("sap_promo_banner_v1", null);
    processPromoBannerSnapshot(detail);
  };
  const onFtlUpdated = (e: Event) => {
    const detail = (e as CustomEvent).detail || safeReadJson("sap_ftl_config_v1", null);
    processFtlPromoSnapshot(detail);
  };
  const onWatchlistChanged = () => {
    setupTrackListeners();
    pollServerFeed();
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      pollServerFeed();
    }
  };
  const onSwMessage = (event: MessageEvent) => {
    if (event.data?.type === "SOLAP_NOTIFICATION_CLICK") {
      try {
        window.dispatchEvent(
          new CustomEvent("solap-open-notification-target", { detail: event.data })
        );
      } catch {}
    }
  };

  window.addEventListener("solap-promo-updated", onPromoUpdated);
  window.addEventListener("solap-ftl-updated", onFtlUpdated);
  window.addEventListener("solap-watchlist-changed", onWatchlistChanged);
  document.addEventListener("visibilitychange", onVisibility);
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", onSwMessage);
  }
  const timer = window.setInterval(pollServerFeed, 45000);

  return () => {
    monitorsStarted = false;
    window.clearInterval(timer);
    if (unsubPromo) unsubPromo();
    if (unsubTrack) unsubTrack();
    window.removeEventListener("solap-promo-updated", onPromoUpdated);
    window.removeEventListener("solap-ftl-updated", onFtlUpdated);
    window.removeEventListener("solap-watchlist-changed", onWatchlistChanged);
    document.removeEventListener("visibilitychange", onVisibility);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.removeEventListener("message", onSwMessage);
    }
  };
}
