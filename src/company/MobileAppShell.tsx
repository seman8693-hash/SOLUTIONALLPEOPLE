import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Calculator,
  Camera,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  Home,
  LayoutDashboard,
  LogIn,
  LogOut,
  MapPin,
  MessageCircle,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
  Truck,
  User,
  X,
} from "lucide-react";

type MobileTab = "beranda" | "antrean" | "kalkulator" | "akun";
type ModaType = "darat" | "laut" | "udara5000" | "udara6000";

interface CloudState {
  ready?: boolean;
  signedIn?: boolean;
  isAdmin?: boolean;
  email?: string;
  displayName?: string;
}

function detectMobileOrInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
      document.referrer.startsWith("android-app://");
    const smallViewport = window.innerWidth < 768;
    const tabletOrPhoneStandalone = standalone && window.innerWidth < 1024;
    return smallViewport || tabletOrPhoneStandalone;
  } catch {
    return false;
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function formatRp(n: number): string {
  const num = Number(n) || 0;
  return "Rp " + Math.round(num).toLocaleString("id-ID");
}

function mapTrackStatusLabel(rawStatus: unknown): string {
  const s = String(rawStatus || "diproses").toLowerCase();
  if (s === "delivered" || s === "sampai" || s === "telah sampai" || s === "selesai") {
    return "Telah Sampai (POD)";
  }
  if (s === "perjalanan" || s === "dalam perjalanan" || s === "transit") {
    return "Dalam Perjalanan";
  }
  if (s === "berangkat" || s === "muat armada") {
    return "Berangkat / Muat Armada";
  }
  if (s === "kendala" || s === "retur") {
    return "Retur / Kendala";
  }
  if (s === "confirmed") return "Siap Jemput / Issued";
  if (s === "issued") return "Sudah Issued / Resi";
  if (s === "cancelled") return "Dibatalkan";
  return "Diproses / Tampung";
}

function isSelesaiStatus(item: any): boolean {
  const st = String(item?.trackingStatus || item?.status || "").toLowerCase();
  return st === "delivered" || st === "sampai" || st === "telah sampai" || st === "selesai";
}

function isSiapJemputStatus(item: any): boolean {
  const st = String(item?.trackingStatus || item?.status || "").toLowerCase();
  return st === "confirmed" || st === "issued" || st === "berangkat" || st === "perjalanan" || st === "dalam perjalanan";
}

function isCancelledStatus(item: any): boolean {
  const st = String(item?.trackingStatus || item?.status || "").toLowerCase();
  return st === "cancelled" || st === "batal";
}

export const MobileAppShell: React.FC = () => {
  const [isMobileEnv, setIsMobileEnv] = useState<boolean>(() => detectMobileOrInstalledApp());
  const [showFullWebsite, setShowFullWebsite] = useState<boolean>(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      const h = (window.location.hash || "").replace(/^#/, "").toLowerCase();
      return q.get("ceo") === "1" || q.get("admin") === "1" || h === "ceo" || h === "admin";
    } catch {
      return false;
    }
  });
  const [activeTab, setActiveTab] = useState<MobileTab>("beranda");
  const [cloudState, setCloudState] = useState<CloudState>(() => {
    try {
      return (window as any).__SOLAP_CLOUD?.getState?.() || {};
    } catch {
      return {};
    }
  });

  // Live store snapshots
  const [bookings, setBookings] = useState<any[]>(() => readJson("sap_bookings_v2", []));
  const [shipments, setShipments] = useState<any[]>(() => readJson("sap_shipments_v2", []));
  const [rates, setRates] = useState<any[]>(() => readJson("sap_shipping_rates_v2", []));
  const [products, setProducts] = useState<any[]>(() => readJson("sap_products_v2", []));

  // Volumetric calculator state
  const [dimP, setDimP] = useState<string>("60");
  const [dimL, setDimL] = useState<string>("40");
  const [dimT, setDimT] = useState<string>("40");
  const [koliInput, setKoliInput] = useState<string>("1");
  const [actualKg, setActualKg] = useState<string>("");
  const [moda, setModa] = useState<ModaType>("darat");
  const [calcRes, setCalcRes] = useState<{
    volKg: number;
    m3: number;
    chargeKg: number;
    minEstFee: number;
    sampleRoute: string;
  } | null>(null);

  // Search & queue filter
  const [queueFilter, setQueueFilter] = useState<"semua" | "tampung" | "siap" | "selesai">("semua");
  const [searchQ, setSearchQ] = useState<string>("");

  // Tracking lookup
  const [trackCode, setTrackCode] = useState<string>("");
  const [trackLoading, setTrackLoading] = useState<boolean>(false);
  const [trackResult, setTrackResult] = useState<any | null>(null);
  const [trackError, setTrackError] = useState<string>("");
  const timelineRef = useRef<HTMLDivElement | null>(null);

  // Quick Drop-Off / Booking Modal
  const [showDropOffModal, setShowDropOffModal] = useState<boolean>(false);
  const [dfPengirim, setDfPengirim] = useState<string>("");
  const [dfHp, setDfHp] = useState<string>("");
  const [dfAsal, setDfAsal] = useState<string>("Pasar Kemis, Tangerang");
  const [dfTujuan, setDfTujuan] = useState<string>("");
  const [dfBarang, setDfBarang] = useState<string>("");
  const [dfKoli, setDfKoli] = useState<string>("1");
  const [dfBerat, setDfBerat] = useState<string>("10");
  const [dfModa, setDfModa] = useState<"darat" | "udara" | "laut">("darat");
  const [dfPhoto, setDfPhoto] = useState<string>("");
  const [dfSaving, setDfSaving] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string>("");

  const secretTapRef = useRef<number[]>([]);
  const isAdmin = Boolean(cloudState?.isAdmin);

  function refreshFromLocal() {
    setBookings(readJson("sap_bookings_v2", []));
    setShipments(readJson("sap_shipments_v2", []));
    setRates(readJson("sap_shipping_rates_v2", []));
    setProducts(readJson("sap_products_v2", []));
  }

  function flashToast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? "" : prev));
    }, 3400);
  }

  useEffect(() => {
    const onResize = () => setIsMobileEnv(detectMobileOrInstalledApp());
    const mq = window.matchMedia("(display-mode: standalone)");
    window.addEventListener("resize", onResize);
    mq.addEventListener?.("change", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      mq.removeEventListener?.("change", onResize);
    };
  }, []);

  useEffect(() => {
    const shouldHideRoot = isMobileEnv && !showFullWebsite;
    document.documentElement.classList.toggle("solap-mobile-shell-on", shouldHideRoot);
    return () => {
      document.documentElement.classList.remove("solap-mobile-shell-on");
    };
  }, [isMobileEnv, showFullWebsite]);

  useEffect(() => {
    const syncAuth = (st?: CloudState) => {
      const next = st || (window as any).__SOLAP_CLOUD?.getState?.() || {};
      setCloudState(next);
    };
    const onEv = (ev: Event) => syncAuth((ev as CustomEvent).detail);
    const onData = () => refreshFromLocal();
    window.addEventListener("solap-cloud-auth-changed", onEv);
    window.addEventListener("solap-cloud-hydrated", onData);
    window.addEventListener("storage", onData);
    window.addEventListener("focus", onData);
    let unsub: (() => void) | null = null;
    const trySub = () => {
      const cl = (window as any).__SOLAP_CLOUD;
      if (cl?.subscribe) {
        unsub = cl.subscribe(syncAuth);
        return true;
      }
      return false;
    };
    let tmr: number | undefined;
    if (!trySub()) {
      tmr = window.setInterval(() => {
        if (trySub() && tmr) {
          window.clearInterval(tmr);
          tmr = undefined;
        }
      }, 200);
    }
    return () => {
      window.removeEventListener("solap-cloud-auth-changed", onEv);
      window.removeEventListener("solap-cloud-hydrated", onData);
      window.removeEventListener("storage", onData);
      window.removeEventListener("focus", onData);
      if (tmr) window.clearInterval(tmr);
      unsub?.();
    };
  }, []);

  // Re-render proof timeline when trackResult changes
  useEffect(() => {
    if (!timelineRef.current) return;
    if (trackResult && typeof (window as any).__SOLAP_RENDER_PROOF_TIMELINE === "function") {
      (window as any).__SOLAP_RENDER_PROOF_TIMELINE(
        timelineRef.current,
        trackResult.milestones || [],
        trackResult.code || trackCode
      );
    }
  }, [trackResult, trackCode]);

  const queueItems = useMemo(() => {
    const map = new Map<string, any>();
    for (const s of Array.isArray(shipments) ? shipments : []) {
      const code = String(s?.noResi || s?.noIssued || s?.id || "").trim().toUpperCase();
      if (!code || isCancelledStatus(s)) continue;
      map.set(code, {
        code,
        kind: "shipment",
        raw: s,
        id: s.id,
        pengirim: s.pengirim || s.nama || "Pelanggan",
        asal: s.asal || "Tangerang Raya",
        tujuan: s.tujuan || "Indonesia",
        koli: Number(s.koli) || 1,
        beratKg: Number(s.beratChargeable || s.beratKg) || 0,
        statusRaw: s.trackingStatus || s.status || "diproses",
        statusLabel: mapTrackStatusLabel(s.trackingStatus || s.status),
        milestones: Array.isArray(s.milestones) ? s.milestones : [],
        updatedAt: s.updatedAt || s.tanggal || "",
      });
    }
    for (const b of Array.isArray(bookings) ? bookings : []) {
      const linkCode = String(b?.noIssued || b?.shipmentId || b?.id || "").trim().toUpperCase();
      if (!linkCode || isCancelledStatus(b)) continue;
      if (!map.has(linkCode)) {
        map.set(linkCode, {
          code: linkCode,
          kind: "booking",
          raw: b,
          id: b.id,
          pengirim: b.pengirim || "Pelanggan",
          asal: b.asal || "Tangerang Raya",
          tujuan: b.tujuan || "Indonesia",
          koli: Number(b.koli) || 1,
          beratKg: Number(b.beratChargeable || b.beratKg) || 0,
          statusRaw: b.trackingStatus || b.status || "pending",
          statusLabel: mapTrackStatusLabel(b.trackingStatus || b.status),
          milestones: Array.isArray(b.milestones) ? b.milestones : [],
          updatedAt: b.updatedAt || b.createdAt || "",
        });
      }
    }
    return Array.from(map.values());
  }, [bookings, shipments]);

  const adminStats = useMemo(() => {
    let tampungKoli = 0;
    let siapJemput = 0;
    let selesaiPod = 0;
    for (const it of queueItems) {
      if (isSelesaiStatus(it.raw)) {
        selesaiPod++;
      } else if (isSiapJemputStatus(it.raw)) {
        siapJemput++;
      } else {
        tampungKoli += Number(it.koli) || 1;
      }
    }
    return { tampungKoli, siapJemput, selesaiPod };
  }, [queueItems]);

  const filteredQueue = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return queueItems.filter((it) => {
      if (queueFilter === "tampung" && (isSiapJemputStatus(it.raw) || isSelesaiStatus(it.raw))) return false;
      if (queueFilter === "siap" && !isSiapJemputStatus(it.raw)) return false;
      if (queueFilter === "selesai" && !isSelesaiStatus(it.raw)) return false;
      if (!q) return true;
      return (
        it.code.toLowerCase().includes(q) ||
        it.pengirim.toLowerCase().includes(q) ||
        it.tujuan.toLowerCase().includes(q)
      );
    });
  }, [queueItems, queueFilter, searchQ]);

  function handleCalculateVolumetrics() {
    const p = Math.max(0, Number(dimP) || 0);
    const l = Math.max(0, Number(dimL) || 0);
    const t = Math.max(0, Number(dimT) || 0);
    const koli = Math.max(1, Math.round(Number(koliInput) || 1));
    const act = Math.max(0, Number(actualKg) || 0);
    const div = moda === "udara5000" ? 5000 : moda === "udara6000" ? 6000 : 4000;
    const volKg = Math.round((((p * l * t) / div) * koli) * 100) / 100;
    const m3 = Math.round((((p * l * t) / 1000000) * koli) * 1000) / 1000;
    const chargeKg = Math.max(volKg, act, 1);

    const matchedRates = (Array.isArray(rates) ? rates : []).filter((r) => {
      const m = String(r?.kategoriRute || r?.moda || "darat").toLowerCase();
      if (moda.startsWith("udara")) return m === "udara";
      return m === moda;
    });
    const cheapest = matchedRates.reduce<any>(
      (best, cur) => (!best || (Number(cur?.hargaPerKg) || 9e9) < (Number(best?.hargaPerKg) || 9e9) ? cur : best),
      null
    );
    const unitPrice = Number(cheapest?.hargaPerKg) || (moda.startsWith("udara") ? 22000 : moda === "laut" ? 3500 : 3000);
    const minWt = Math.max(chargeKg, Number(cheapest?.minBerat) || 10);
    setCalcRes({
      volKg,
      m3,
      chargeKg,
      minEstFee: Math.round(minWt * unitPrice),
      sampleRoute: cheapest ? `${cheapest.asal || "Tangerang"} → ${cheapest.tujuan}` : "Estimasi Tarif Mulai",
    });
  }

  function jumpToFullWebsiteSection(selectorOrScrollId?: string, clickAdminBtn?: boolean) {
    setShowFullWebsite(true);
    setTimeout(() => {
      if (clickAdminBtn) {
        const btns = Array.from(document.querySelectorAll("header button, footer span"));
        const panelBtn = btns.find((el) => /Panel|Katalog/i.test(el.textContent || "") && /Panel/i.test(el.textContent || ""));
        if (panelBtn instanceof HTMLElement) panelBtn.click();
      }
      if (selectorOrScrollId) {
        const el = document.getElementById(selectorOrScrollId);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }, 120);
  }

  async function handleLookupTracking(customCode?: string) {
    const code = String(customCode ?? trackCode).trim().toUpperCase();
    if (!code) {
      setTrackError("Masukkan kode Booking (BKG-) atau No. Resi / Issued.");
      return;
    }
    setTrackCode(code);
    setTrackLoading(true);
    setTrackError("");
    setTrackResult(null);

    try {
      // 1. Check non-PII public cloud tracking first
      const pub = await (window as any).__SOLAP_CLOUD?.getPublicTracking?.(code);
      if (pub) {
        setTrackResult(pub);
        setTrackLoading(false);
        return;
      }

      // 2. Check Express API endpoints if available
      for (const ep of [
        `/api/shipments/track/${encodeURIComponent(code)}`,
        `/api/bookings/track/${encodeURIComponent(code)}`,
      ]) {
        try {
          const res = await fetch(ep);
          const ct = res.headers.get("content-type") || "";
          if (res.ok && ct.includes("application/json")) {
            const j = await res.json();
            const doc = j?.shipment || j?.booking || j;
            if (doc && (doc.noResi || doc.id || doc.noIssued)) {
              setTrackResult({
                code: doc.noResi || doc.noIssued || doc.id,
                tujuan: doc.tujuan || "Indonesia",
                moda: doc.moda || "darat",
                status: doc.trackingStatus || doc.status || "diproses",
                milestones: doc.milestones || [],
              });
              setTrackLoading(false);
              return;
            }
          }
        } catch {}
      }

      // 3. Fallback local device data (bookings/shipments created on this device)
      const localMatch = queueItems.find(
        (it) =>
          it.code === code ||
          String(it.id || "").toUpperCase() === code ||
          String(it.raw?.noIssued || "").toUpperCase() === code
      );
      if (localMatch) {
        setTrackResult({
          code: localMatch.code,
          tujuan: localMatch.tujuan,
          moda: localMatch.raw?.moda || "darat",
          status: localMatch.statusRaw,
          milestones: localMatch.milestones || [],
        });
        setTrackLoading(false);
        return;
      }

      setTrackError(`Kode "${code}" belum ditemukan. Pastikan kode benar atau hubungi CS WhatsApp.`);
    } catch {
      setTrackError("Gagal mengecek resi saat ini. Periksa koneksi internet Anda.");
    } finally {
      setTrackLoading(false);
    }
  }

  function handleOpenProofModal(item: any) {
    if (typeof (window as any).__SOLAP_OPEN_PROOF === "function") {
      (window as any).__SOLAP_OPEN_PROOF({
        code: item.code,
        tujuan: item.tujuan,
        moda: item.raw?.moda || "darat",
        status: item.statusRaw,
        milestones: item.milestones || [],
        onSave: (nextMilestones: any[], nextStatus?: string) => {
          applyQueueItemUpdate(item, nextStatus || item.statusRaw, nextMilestones);
        },
      });
    } else {
      flashToast("Modul Foto & POD sedang dimuat...");
    }
  }

  async function applyQueueItemUpdate(item: any, nextStatus: string, nextMilestones?: any[]) {
    const nowIso = new Date().toISOString();
    const curShipments = readJson<any[]>("sap_shipments_v2", []);
    const curBookings = readJson<any[]>("sap_bookings_v2", []);
    let touchedShipments = false;
    let touchedBookings = false;

    const updatedShipments = curShipments.map((s) => {
      const sCode = String(s?.noResi || s?.noIssued || s?.id || "").toUpperCase();
      if (s.id === item.id || sCode === item.code) {
        touchedShipments = true;
        return {
          ...s,
          status: nextStatus,
          trackingStatus: nextStatus,
          milestones: nextMilestones || s.milestones || [],
          updatedAt: nowIso,
        };
      }
      return s;
    });

    const updatedBookings = curBookings.map((b) => {
      const bCode = String(b?.noIssued || b?.shipmentId || b?.id || "").toUpperCase();
      if (b.id === item.id || bCode === item.code) {
        touchedBookings = true;
        return {
          ...b,
          trackingStatus: nextStatus,
          milestones: nextMilestones || b.milestones || [],
          updatedAt: nowIso,
        };
      }
      return b;
    });

    if (touchedShipments) {
      localStorage.setItem("sap_shipments_v2", JSON.stringify(updatedShipments));
      setShipments(updatedShipments);
    }
    if (touchedBookings) {
      localStorage.setItem("sap_bookings_v2", JSON.stringify(updatedBookings));
      setBookings(updatedBookings);
    }

    try {
      const cl = (window as any).__SOLAP_CLOUD;
      if (cl?.getState?.().isAdmin) {
        const patch: Record<string, any> = {};
        if (touchedShipments) patch.shipments = updatedShipments;
        if (touchedBookings) patch.bookings = updatedBookings;
        if (Object.keys(patch).length > 0) await cl.pushPatchToCloud(patch);
        await cl.savePublicTracking?.({
          code: item.code,
          tujuan: item.tujuan,
          moda: item.raw?.moda || "darat",
          status: nextStatus,
          milestones: nextMilestones || item.milestones || [],
        });
      }
    } catch {}
    flashToast(`Status ${item.code} diperbarui: ${mapTrackStatusLabel(nextStatus)}`);
  }

  async function handleQuickPhotoFile(file: File | null) {
    if (!file) return;
    try {
      const compressor = (window as any).__SOLAP_COMPRESS_IMAGE;
      if (typeof compressor === "function") {
        const compressed = await compressor(file);
        setDfPhoto(compressed);
      }
    } catch {
      flashToast("Gagal memproses foto. Coba foto lain.");
    }
  }

  async function handleSubmitDropOff(e: React.FormEvent) {
    e.preventDefault();
    if (!dfPengirim.trim() || !dfTujuan.trim()) {
      flashToast("Nama pengirim dan kota tujuan wajib diisi.");
      return;
    }
    setDfSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const bkgId = `BKG-${Math.floor(1000 + Math.random() * 9000)}`;
      const today = nowIso.slice(0, 10);
      const hm = new Date().toTimeString().slice(0, 5);
      const milestones = dfPhoto
        ? [
            {
              stage: "diterima_gudang",
              label: "Terima Barang (Pickup / Gudang)",
              active: true,
              tanggal: today,
              jam: hm,
              lokasi: dfAsal.trim() || "Hub Pasar Kemis, Tangerang",
              catatan: isAdmin ? "Diterima di titik tampung hub" : "Booking cargo dikirim dari aplikasi",
              photoUrl: dfPhoto,
              videoUrl: "",
              updatedAt: nowIso,
            },
          ]
        : [];
      const record = {
        id: bkgId,
        noIssued: isAdmin ? `ISS-${bkgId.slice(4)}` : "",
        status: isAdmin ? "confirmed" : "pending",
        trackingStatus: "diproses",
        moda: dfModa,
        pengirim: dfPengirim.trim(),
        hp: dfHp.trim() || "-",
        asal: dfAsal.trim() || "Pasar Kemis, Tangerang",
        tujuan: dfTujuan.trim(),
        jenisBarang: dfBarang.trim() || "Barang Cargo",
        koli: Math.max(1, Number(dfKoli) || 1),
        beratKg: Math.max(1, Number(dfBerat) || 1),
        beratChargeable: Math.max(1, Number(dfBerat) || 1),
        sumber: isAdmin ? "admin" : "web",
        milestones,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const nextBookings = [record, ...readJson<any[]>("sap_bookings_v2", [])];
      localStorage.setItem("sap_bookings_v2", JSON.stringify(nextBookings));
      setBookings(nextBookings);

      const cl = (window as any).__SOLAP_CLOUD;
      if (cl?.notifyBookingCreated) {
        await cl.notifyBookingCreated(record);
      }
      if (isAdmin && cl?.savePublicTracking) {
        await cl.savePublicTracking({
          code: record.noIssued || record.id,
          tujuan: record.tujuan,
          moda: record.moda,
          status: "diproses",
          milestones,
        });
      }

      setShowDropOffModal(false);
      setDfPengirim("");
      setDfHp("");
      setDfTujuan("");
      setDfBarang("");
      setDfPhoto("");
      flashToast(
        isAdmin
          ? `Barang masuk & tersinkron: ${record.noIssued || record.id}`
          : `Booking berhasil dibuat! Kode Anda: ${record.id}`
      );
      if (!isAdmin) {
        setTrackCode(record.id);
      }
    } catch {
      flashToast("Tersimpan lokal di HP. Akan tersinkron saat terhubung.");
    } finally {
      setDfSaving(false);
    }
  }

  function handleSecretBrandTap() {
    if (isAdmin) return;
    const now = Date.now();
    secretTapRef.current = secretTapRef.current.filter((t) => now - t < 2500);
    secretTapRef.current.push(now);
    if (secretTapRef.current.length >= 5) {
      secretTapRef.current = [];
      handleCeoLogin();
    }
  }

  async function handleCeoLogin() {
    try {
      const st = await (window as any).__SOLAP_CLOUD?.signInWithGoogle?.();
      if (st?.isAdmin) {
        setCloudState(st);
        await (window as any).__SOLAP_CLOUD?.pullAllFromCloud?.().catch(() => {});
        refreshFromLocal();
        setActiveTab("beranda");
        flashToast("Mode Hub Operasional CEO aktif!");
      } else {
        flashToast("Akses ditolak. Gunakan akun Google CEO resmi.");
      }
    } catch (err: any) {
      flashToast(err?.message || "Login Google dibatalkan.");
    }
  }

  async function handleCeoLogout() {
    try {
      await (window as any).__SOLAP_CLOUD?.signOutCloud?.();
      setCloudState({ isAdmin: false, signedIn: false });
      setActiveTab("beranda");
      flashToast("Keluar dari Mode CEO.");
    } catch {}
  }

  if (!isMobileEnv) return null;

  if (showFullWebsite) {
    return (
      <div className="solap-mob-backbar">
        <button
          type="button"
          className="solap-mob-backbtn"
          onClick={() => {
            setShowFullWebsite(false);
            refreshFromLocal();
          }}
        >
          <ArrowLeft size={14} />
          <span>Kembali ke Tampilan Aplikasi HP</span>
        </button>
        <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.9 }}>
          {isAdmin ? "Mode Website & CEO" : "Mode Website"}
        </span>
      </div>
    );
  }

  return (
    <div className="solap-mob-root">
      {toastMsg && (
        <div
          style={{
            position: "fixed",
            top: 14,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 10100,
            background: "#0b5d94",
            color: "#ffffff",
            border: "1px solid #7dd3fc",
            borderRadius: 9999,
            padding: "8px 16px",
            fontSize: 11.5,
            fontWeight: 800,
            boxShadow: "0 10px 26px rgba(0,0,0,0.45)",
            maxWidth: "90vw",
            textAlign: "center",
          }}
        >
          {toastMsg}
        </div>
      )}

      <div className="solap-mob-container">
        {/* TOP HEADER */}
        <div className="solap-mob-header">
          <div className="solap-mob-brand">
            <img src="/pwa-192x192.png" alt="Logo SOLAP" className="solap-mob-logo" />
            <div style={{ minWidth: 0 }}>
              <h1 className="solap-mob-title">SOLUTION ALL PEOPLE</h1>
              <div className="solap-mob-subline">
                <span className={isAdmin ? "solap-mob-dot-red" : "solap-mob-dot-green"} />
                <span>{isAdmin ? "BY EMAN SULAEMAN" : "SOLAP CARGO RESMI"}</span>
                <span className={isAdmin ? "solap-mob-badge-amber" : "solap-mob-badge-sky"}>
                  {isAdmin ? "HUB PRO" : "RESMI"}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label="Menu Akun atau Lacak"
            className="solap-mob-avatar-btn"
            onClick={() => setActiveTab("akun")}
          >
            <User size={18} />
          </button>
        </div>

        {/* LOCATION BAR */}
        <div className="solap-mob-locbar">
          <div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}>
            <MapPin size={13} color="#10b981" style={{ flexShrink: 0 }} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {isAdmin ? "Hub: " : "Area: "}
              <strong>{isAdmin ? "Pasar Kemis, Tangerang" : "Tangerang Raya & Indonesia"}</strong>
            </span>
          </div>
          <span>
            Status: <span className="solap-mob-online">Online</span>
          </span>
        </div>

        {/* TAB 1: BERANDA */}
        {activeTab === "beranda" && (
          <>
            {/* STATISTIK HARI INI */}
            <div className="solap-mob-card">
              <h2 className="solap-mob-card-title">
                {isAdmin ? "Statistik Hari Ini" : "Layanan Cargo Aktif"}
              </h2>
              <div className="solap-mob-stat-grid">
                {isAdmin ? (
                  <>
                    <div className="solap-mob-stat-tile solap-mob-stat-amber">
                      <span className="solap-mob-stat-lbl">Tampung</span>
                      <span className="solap-mob-stat-val">{adminStats.tampungKoli} Koli</span>
                    </div>
                    <div className="solap-mob-stat-tile solap-mob-stat-sky">
                      <span className="solap-mob-stat-lbl">Siap Jemput</span>
                      <span className="solap-mob-stat-val">{adminStats.siapJemput}</span>
                    </div>
                    <div className="solap-mob-stat-tile solap-mob-stat-emerald">
                      <span className="solap-mob-stat-lbl">Selesai POD</span>
                      <span className="solap-mob-stat-val">{adminStats.selesaiPod}</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="solap-mob-stat-tile solap-mob-stat-amber">
                      <span className="solap-mob-stat-lbl">Rute Tarif</span>
                      <span className="solap-mob-stat-val">{rates.length || 20}+</span>
                    </div>
                    <div className="solap-mob-stat-tile solap-mob-stat-sky">
                      <span className="solap-mob-stat-lbl">Moda</span>
                      <span className="solap-mob-stat-val" style={{ fontSize: 13 }}>
                        Darat•Laut•Udara
                      </span>
                    </div>
                    <div className="solap-mob-stat-tile solap-mob-stat-emerald">
                      <span className="solap-mob-stat-lbl">Armada</span>
                      <span className="solap-mob-stat-val" style={{ fontSize: 14 }}>
                        LTL &amp; FTL
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* 2 PRIMARY ACTION BUTTONS */}
            <div className="solap-mob-hero-grid">
              <button
                type="button"
                className="solap-mob-hero-btn solap-mob-hero-primary"
                onClick={() => setShowDropOffModal(true)}
              >
                {isAdmin ? <Camera size={26} color="#bae6fd" /> : <Package size={26} color="#bae6fd" />}
                <span className="solap-mob-hero-lbl">
                  {isAdmin ? (
                    <>
                      Terima Barang /<br />
                      Drop-Off
                    </>
                  ) : (
                    <>
                      Booking Cargo /<br />
                      Drop-Off
                    </>
                  )}
                </span>
              </button>

              <button
                type="button"
                className="solap-mob-hero-btn solap-mob-hero-secondary"
                onClick={() => setActiveTab(isAdmin ? "antrean" : "akun")}
              >
                {isAdmin ? <Truck size={26} color="#fbbf24" /> : <Search size={26} color="#fbbf24" />}
                <span className="solap-mob-hero-lbl">
                  {isAdmin ? (
                    <>
                      Serah Terima /<br />
                      Pick-up
                    </>
                  ) : (
                    <>
                      Lacak Resi &amp;<br />
                      Foto Barang
                    </>
                  )}
                </span>
              </button>
            </div>

            {/* QUICK TOOLS: KALKULATOR VOLUMETRIK */}
            <div className="solap-mob-section-hd">
              <span>Quick Tools</span>
            </div>
            <div className="solap-mob-card">
              <div style={{ fontSize: 13.5, fontWeight: 800, color: "#ffffff" }}>
                Kalkulator Volumetrik
              </div>
              <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
                (Darat/Laut: ÷4000 | Udara: ÷5000 / ÷6000)
              </div>
              <div className="solap-mob-pill-row">
                {(
                  [
                    ["darat", "Darat ÷4000"],
                    ["laut", "Laut ÷4000"],
                    ["udara5000", "Udara ÷5000"],
                    ["udara6000", "Udara ÷6000"],
                  ] as [ModaType, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`solap-mob-pill ${moda === key ? "active" : ""}`}
                    onClick={() => setModa(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="solap-mob-dim-row">
                <input
                  type="number"
                  inputMode="decimal"
                  aria-label="Panjang cm"
                  placeholder="P"
                  value={dimP}
                  onChange={(e) => setDimP(e.target.value)}
                  className="solap-mob-dim-input"
                />
                <span className="solap-mob-dim-x">×</span>
                <input
                  type="number"
                  inputMode="decimal"
                  aria-label="Lebar cm"
                  placeholder="L"
                  value={dimL}
                  onChange={(e) => setDimL(e.target.value)}
                  className="solap-mob-dim-input"
                />
                <span className="solap-mob-dim-x">×</span>
                <input
                  type="number"
                  inputMode="decimal"
                  aria-label="Tinggi cm"
                  placeholder="T"
                  value={dimT}
                  onChange={(e) => setDimT(e.target.value)}
                  className="solap-mob-dim-input"
                />
                <button
                  type="button"
                  className="solap-mob-gold-btn"
                  onClick={handleCalculateVolumetrics}
                >
                  Hitung Berat &amp; Fee
                </button>
              </div>
              {calcRes && (
                <div
                  style={{
                    marginTop: 10,
                    padding: "9px 11px",
                    borderRadius: 11,
                    background: "rgba(3, 22, 46, 0.85)",
                    border: "1px solid rgba(56, 189, 248, 0.3)",
                    fontSize: 11.5,
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800 }}>
                    <span>Berat Volumetrik: {calcRes.volKg} kg</span>
                    <span style={{ color: "#38bdf8" }}>{calcRes.m3} m³</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#cbd5e1", fontSize: 11 }}>
                    <span>{calcRes.sampleRoute}</span>
                    <strong style={{ color: "#fbbf24" }}>{formatRp(calcRes.minEstFee)}</strong>
                  </div>
                </div>
              )}
            </div>

            {/* ADMIN QUEUE OR CUSTOMER ROUTES/TRACK */}
            {isAdmin ? (
              <>
                <div className="solap-mob-section-hd">
                  <span>Active Transit / Antrean Titik Tampung</span>
                </div>
                <div className="solap-mob-section-sub" style={{ marginTop: -8 }}>
                  (Current Queue / Consolidations)
                </div>

                {queueItems.slice(0, 6).length === 0 ? (
                  <div className="solap-mob-card" style={{ fontSize: 12, color: "#94a3b8", textAlign: "center" }}>
                    Belum ada antrean aktif. Ketuk <strong>Terima Barang / Drop-Off</strong> untuk input resi baru.
                  </div>
                ) : (
                  queueItems.slice(0, 6).map((it) => (
                    <div key={it.code} className="solap-mob-queue-item">
                      <div className="solap-mob-queue-top">
                        <span className="solap-mob-queue-code">{it.code}</span>
                        <span className="solap-mob-queue-qty">
                          {it.koli} Koli ({it.beratKg || 1} kg)
                        </span>
                      </div>
                      <div className="solap-mob-queue-meta">
                        Pengirim: <strong style={{ color: "#e2e8f0" }}>{it.pengirim}</strong>
                      </div>
                      <div className="solap-mob-queue-foot">
                        <div className="solap-mob-queue-meta">
                          <div>
                            Status: <span style={{ color: "#38bdf8", fontWeight: 700 }}>{it.statusLabel}</span>
                          </div>
                          <div>
                            Tujuan: <span style={{ color: "#e2e8f0" }}>{it.tujuan}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="solap-mob-pod-btn"
                          onClick={() => handleOpenProofModal(it)}
                        >
                          <Camera size={12} />
                          <span>Foto / POD</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </>
            ) : (
              <>
                <div className="solap-mob-section-hd">
                  <span>Layanan &amp; Rute Populer</span>
                  <button
                    type="button"
                    onClick={() => jumpToFullWebsiteSection()}
                    style={{
                      background: "transparent",
                      border: 0,
                      color: "#38bdf8",
                      fontSize: 11,
                      fontWeight: 800,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <span>Lihat Semua</span>
                    <ExternalLink size={11} />
                  </button>
                </div>

                {(rates.slice(0, 4).length > 0
                  ? rates.slice(0, 4)
                  : [
                      { id: "R1", asal: "Tangerang Raya", tujuan: "Surabaya", hargaPerKg: 3500, kategoriRute: "darat", leadTime: "2-3 Hari" },
                      { id: "R2", asal: "Tangerang Raya", tujuan: "Makassar", hargaPerKg: 8500, kategoriRute: "laut", leadTime: "5-7 Hari" },
                    ]
                ).map((rt: any, idx: number) => (
                  <div key={rt.id || idx} className="solap-mob-queue-item">
                    <div className="solap-mob-queue-top">
                      <span className="solap-mob-queue-code">
                        {rt.asal || "Tangerang"} → {rt.tujuan}
                      </span>
                      <span className="solap-mob-queue-qty" style={{ color: "#fbbf24" }}>
                        {formatRp(rt.hargaPerKg)}/kg
                      </span>
                    </div>
                    <div className="solap-mob-queue-foot">
                      <div className="solap-mob-queue-meta">
                        Moda: <strong style={{ color: "#38bdf8", textTransform: "uppercase" }}>{rt.kategoriRute || rt.moda || "Darat"}</strong> • Est: {rt.leadTime || "Reguler"}
                      </div>
                      <button
                        type="button"
                        className="solap-mob-pod-btn"
                        onClick={() => {
                          setDfTujuan(rt.tujuan || "");
                          setDfModa((rt.kategoriRute || rt.moda || "darat").toLowerCase() === "udara" ? "udara" : (rt.kategoriRute || rt.moda || "darat").toLowerCase() === "laut" ? "laut" : "darat");
                          setShowDropOffModal(true);
                        }}
                      >
                        <Package size={12} />
                        <span>Booking</span>
                      </button>
                    </div>
                  </div>
                ))}

                <div className="solap-mob-hero-grid" style={{ marginTop: 2 }}>
                  <button
                    type="button"
                    className="solap-mob-card"
                    style={{ textAlign: "left", cursor: "pointer", padding: "11px 12px" }}
                    onClick={() => jumpToFullWebsiteSection("solap-ftl-kubikasi")}
                  >
                    <div style={{ fontSize: 12, fontWeight: 900, color: "#7dd3fc" }}>Kalkulator FTL (m³)</div>
                    <div style={{ fontSize: 10.5, color: "#cbd5e1", marginTop: 2 }}>Sewa truk penuh &amp; kubikasi</div>
                  </button>
                  <button
                    type="button"
                    className="solap-mob-card"
                    style={{ textAlign: "left", cursor: "pointer", padding: "11px 12px" }}
                    onClick={() => jumpToFullWebsiteSection()}
                  >
                    <div style={{ fontSize: 12, fontWeight: 900, color: "#fbbf24" }}>Pindahan, Packing &amp; Web</div>
                    <div style={{ fontSize: 10.5, color: "#cbd5e1", marginTop: 2 }}>Buka layanan website lengkap</div>
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {/* TAB 2: ANTREAN (ADMIN) OR TARIF & KATALOG (CUSTOMER) */}
        {activeTab === "antrean" && (
          <>
            <div className="solap-mob-card">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <h2 className="solap-mob-card-title" style={{ margin: 0 }}>
                  {isAdmin ? "Tampung & Antrean Resi" : "Tarif Ongkir & Katalog Produk"}
                </h2>
                <button
                  type="button"
                  className="solap-mob-pod-btn"
                  onClick={() => jumpToFullWebsiteSection()}
                >
                  <ExternalLink size={12} />
                  <span>Website Lengkap</span>
                </button>
              </div>
              <input
                type="search"
                className="solap-mob-input"
                placeholder={isAdmin ? "Cari BKG, ISS, pengirim, atau tujuan..." : "Cari kota tujuan atau nama produk..."}
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
              />
              {isAdmin && (
                <div className="solap-mob-pill-row" style={{ marginTop: 9 }}>
                  {(
                    [
                      ["semua", "Semua"],
                      ["tampung", "Tampung"],
                      ["siap", "Berangkat / Jemput"],
                      ["selesai", "Selesai POD"],
                    ] as ["semua" | "tampung" | "siap" | "selesai", string][]
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      className={`solap-mob-pill ${queueFilter === k ? "active" : ""}`}
                      onClick={() => setQueueFilter(k)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {isAdmin ? (
              filteredQueue.length === 0 ? (
                <div className="solap-mob-card" style={{ textAlign: "center", fontSize: 12, color: "#94a3b8" }}>
                  Tidak ada antrean yang cocok.
                </div>
              ) : (
                filteredQueue.map((it) => (
                  <div key={it.code} className="solap-mob-queue-item">
                    <div className="solap-mob-queue-top">
                      <span className="solap-mob-queue-code">{it.code}</span>
                      <span className="solap-mob-queue-qty">
                        {it.koli} Koli ({it.beratKg || 1} kg)
                      </span>
                    </div>
                    <div className="solap-mob-queue-meta">
                      Pengirim: <strong style={{ color: "#e2e8f0" }}>{it.pengirim}</strong> • {it.asal} → {it.tujuan}
                    </div>
                    <div className="solap-mob-pill-row" style={{ marginTop: 4 }}>
                      {[
                        ["diproses", "Tampung"],
                        ["berangkat", "Berangkat"],
                        ["perjalanan", "Perjalanan"],
                        ["Telah Sampai", "Selesai POD"],
                      ].map(([stVal, stLbl]) => {
                        const active = mapTrackStatusLabel(it.statusRaw) === mapTrackStatusLabel(stVal);
                        return (
                          <button
                            key={stVal}
                            type="button"
                            className={`solap-mob-pill ${active ? "active" : ""}`}
                            onClick={() => applyQueueItemUpdate(it, stVal)}
                          >
                            {stLbl}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        className="solap-mob-pod-btn"
                        style={{ marginLeft: "auto" }}
                        onClick={() => handleOpenProofModal(it)}
                      >
                        <Camera size={12} />
                        <span>Foto / POD</span>
                      </button>
                    </div>
                  </div>
                ))
              )
            ) : (
              <>
                {rates
                  .filter((r) => {
                    const q = searchQ.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      String(r?.tujuan || "").toLowerCase().includes(q) ||
                      String(r?.asal || "").toLowerCase().includes(q) ||
                      String(r?.kategoriRute || "").toLowerCase().includes(q)
                    );
                  })
                  .slice(0, 25)
                  .map((rt: any, idx: number) => (
                    <div key={rt.id || idx} className="solap-mob-queue-item">
                      <div className="solap-mob-queue-top">
                        <span className="solap-mob-queue-code">
                          {rt.asal || "Tangerang"} → {rt.tujuan}
                        </span>
                        <span className="solap-mob-queue-qty" style={{ color: "#fbbf24" }}>
                          {formatRp(rt.hargaPerKg)}/kg
                        </span>
                      </div>
                      <div className="solap-mob-queue-foot">
                        <div className="solap-mob-queue-meta">
                          {String(rt.kategoriRute || rt.moda || "darat").toUpperCase()} • Min {rt.minBerat || 1} kg • {rt.leadTime || "Reguler"}
                        </div>
                        <button
                          type="button"
                          className="solap-mob-pod-btn"
                          onClick={() => {
                            setDfTujuan(rt.tujuan || "");
                            setShowDropOffModal(true);
                          }}
                        >
                          Pesan
                        </button>
                      </div>
                    </div>
                  ))}
                {products
                  .filter((p) => {
                    const q = searchQ.trim().toLowerCase();
                    if (!q) return true;
                    return String(p?.nama || "").toLowerCase().includes(q);
                  })
                  .slice(0, 12)
                  .map((pr: any, idx: number) => (
                    <div key={pr.id || idx} className="solap-mob-queue-item">
                      <div className="solap-mob-queue-top">
                        <span className="solap-mob-queue-code">{pr.nama}</span>
                        <span className="solap-mob-queue-qty" style={{ color: "#34d399" }}>
                          {formatRp(pr.hargaJual)}
                        </span>
                      </div>
                      <div className="solap-mob-queue-meta">
                        Kategori: {pr.kategori || "Produk"} • Stok: {pr.stok ?? 0}
                      </div>
                    </div>
                  ))}
              </>
            )}
          </>
        )}

        {/* TAB 3: KALKULATOR */}
        {activeTab === "kalkulator" && (
          <div className="solap-mob-card">
            <h2 className="solap-mob-card-title">Kalkulator Volumetrik &amp; Kubikasi</h2>
            <div style={{ fontSize: 11.5, color: "#94a3b8", marginBottom: 8 }}>
              Darat &amp; Kapal Laut: P×L×T ÷ 4000 | Udara: ÷ 5000 (Express) atau ÷ 6000 (Reguler)
            </div>
            <div className="solap-mob-pill-row" style={{ marginBottom: 10 }}>
              {(
                [
                  ["darat", "Darat ÷4000"],
                  ["laut", "Laut ÷4000"],
                  ["udara5000", "Udara ÷5000"],
                  ["udara6000", "Udara ÷6000"],
                ] as [ModaType, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`solap-mob-pill ${moda === key ? "active" : ""}`}
                  onClick={() => setModa(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
              <div>
                <div style={{ fontSize: 10, color: "#cbd5e1", marginBottom: 3 }}>Panjang (cm)</div>
                <input type="number" className="solap-mob-input" value={dimP} onChange={(e) => setDimP(e.target.value)} />
              </div>
              <div>
                <div style={{ fontSize: 10, color: "#cbd5e1", marginBottom: 3 }}>Lebar (cm)</div>
                <input type="number" className="solap-mob-input" value={dimL} onChange={(e) => setDimL(e.target.value)} />
              </div>
              <div>
                <div style={{ fontSize: 10, color: "#cbd5e1", marginBottom: 3 }}>Tinggi (cm)</div>
                <input type="number" className="solap-mob-input" value={dimT} onChange={(e) => setDimT(e.target.value)} />
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
              <div>
                <div style={{ fontSize: 10, color: "#cbd5e1", marginBottom: 3 }}>Jumlah Koli</div>
                <input type="number" className="solap-mob-input" value={koliInput} onChange={(e) => setKoliInput(e.target.value)} />
              </div>
              <div>
                <div style={{ fontSize: 10, color: "#cbd5e1", marginBottom: 3 }}>Berat Timbang (kg, opsional)</div>
                <input type="number" className="solap-mob-input" placeholder="0" value={actualKg} onChange={(e) => setActualKg(e.target.value)} />
              </div>
            </div>
            <button
              type="button"
              className="solap-mob-gold-btn"
              style={{ width: "100%", marginTop: 11, padding: "11px 14px", fontSize: 12.5 }}
              onClick={handleCalculateVolumetrics}
            >
              Hitung Berat Volumetrik, Kubikasi &amp; Fee
            </button>

            {calcRes && (
              <div
                style={{
                  marginTop: 12,
                  padding: 12,
                  borderRadius: 12,
                  background: "rgba(3, 22, 46, 0.9)",
                  border: "1px solid rgba(56, 189, 248, 0.35)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  fontSize: 12,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#94a3b8" }}>Berat Volumetrik:</span>
                  <strong>{calcRes.volKg} kg</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#94a3b8" }}>Total Kubikasi (CBM):</span>
                  <strong style={{ color: "#38bdf8" }}>{calcRes.m3} m³</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#94a3b8" }}>Berat Ditagihkan:</span>
                  <strong>{calcRes.chargeKg} kg</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#94a3b8" }}>{calcRes.sampleRoute}:</span>
                  <strong style={{ color: "#fbbf24" }}>{formatRp(calcRes.minEstFee)}</strong>
                </div>
              </div>
            )}

            <button
              type="button"
              className="solap-mob-pod-btn"
              style={{ width: "100%", justifyContent: "center", marginTop: 10, padding: "10px 12px" }}
              onClick={() => jumpToFullWebsiteSection("solap-ftl-kubikasi")}
            >
              <Truck size={14} />
              <span>Buka Kalkulator FTL (Full Truck Load) Lengkap</span>
            </button>
          </div>
        )}

        {/* TAB 4: AKUN & PANEL (ADMIN) OR LACAK & BANTUAN (CUSTOMER) */}
        {activeTab === "akun" && (
          <>
            {/* LACAK RESI & BUKTI FOTO/VIDEO */}
            <div className="solap-mob-card">
              <h2 className="solap-mob-card-title">Lacak Resi &amp; Dokumentasi Foto/Video</h2>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="text"
                  className="solap-mob-input"
                  placeholder="Contoh: BKG-1234 / ISS-1234"
                  value={trackCode}
                  onChange={(e) => setTrackCode(e.target.value)}
                />
                <button
                  type="button"
                  className="solap-mob-gold-btn"
                  onClick={() => handleLookupTracking()}
                  disabled={trackLoading}
                >
                  {trackLoading ? "..." : "Lacak"}
                </button>
              </div>
              {trackError && (
                <div style={{ marginTop: 8, fontSize: 11.5, color: "#fca5a5", fontWeight: 700 }}>{trackError}</div>
              )}
              {trackResult && (
                <div
                  style={{
                    marginTop: 10,
                    padding: 12,
                    borderRadius: 12,
                    background: "#ffffff",
                    color: "#0f172a",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <strong style={{ fontSize: 13 }}>{trackResult.code}</strong>
                    <span
                      style={{
                        background: "#dbeafe",
                        color: "#0b5d94",
                        fontSize: 10.5,
                        fontWeight: 900,
                        padding: "3px 8px",
                        borderRadius: 9999,
                      }}
                    >
                      {mapTrackStatusLabel(trackResult.status)}
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: "#475569", marginBottom: 8 }}>
                    Tujuan: <strong>{trackResult.tujuan || "Indonesia"}</strong> • Moda: {String(trackResult.moda || "darat").toUpperCase()}
                  </div>
                  <div ref={timelineRef} />
                </div>
              )}
            </div>

            {isAdmin ? (
              <div className="solap-mob-card">
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                  <div
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 12,
                      background: "rgba(16, 185, 129, 0.2)",
                      border: "1px solid rgba(52, 211, 153, 0.5)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <ShieldCheck size={20} color="#34d399" />
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 900 }}>Akun CEO Aktif</div>
                    <div style={{ fontSize: 11, color: "#cbd5e1" }}>{cloudState.email}</div>
                  </div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <button
                    type="button"
                    className="solap-mob-gold-btn"
                    style={{ width: "100%", padding: "11px 12px", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
                    onClick={() => jumpToFullWebsiteSection(undefined, true)}
                  >
                    <LayoutDashboard size={15} />
                    <span>Buka Dashboard CEO &amp; ERP Lengkap</span>
                  </button>
                  <button
                    type="button"
                    className="solap-mob-pod-btn"
                    style={{ width: "100%", padding: "10px 12px", justifyContent: "center" }}
                    onClick={async () => {
                      await (window as any).__SOLAP_CLOUD?.pullAllFromCloud?.().catch(() => {});
                      refreshFromLocal();
                      flashToast("Data Hub tersinkron dari Cloud!");
                    }}
                  >
                    <RefreshCw size={14} />
                    <span>Sinkron Data Cloud Sekarang</span>
                  </button>
                  <button
                    type="button"
                    className="solap-mob-pod-btn"
                    style={{ width: "100%", padding: "10px 12px", justifyContent: "center" }}
                    onClick={() => jumpToFullWebsiteSection()}
                  >
                    <ExternalLink size={14} />
                    <span>Lihat Mode Website Lengkap</span>
                  </button>
                  <button
                    type="button"
                    className="solap-mob-pod-btn"
                    style={{ width: "100%", padding: "10px 12px", justifyContent: "center", borderColor: "rgba(248,113,113,0.45)", color: "#fecaca" }}
                    onClick={handleCeoLogout}
                  >
                    <LogOut size={14} />
                    <span>Keluar Mode CEO</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="solap-mob-card">
                <h2 className="solap-mob-card-title">Bantuan &amp; Layanan Resmi</h2>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <a
                    href="https://wa.me/6285694310979"
                    target="_blank"
                    rel="noreferrer"
                    className="solap-mob-gold-btn"
                    style={{
                      textDecoration: "none",
                      textAlign: "center",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 7,
                      padding: "11px 12px",
                    }}
                  >
                    <MessageCircle size={15} />
                    <span>Chat WhatsApp CS (0856-9431-0979)</span>
                  </a>
                  <button
                    type="button"
                    className="solap-mob-pod-btn"
                    style={{ width: "100%", padding: "10px 12px", justifyContent: "center" }}
                    onClick={() => jumpToFullWebsiteSection()}
                  >
                    <ExternalLink size={14} />
                    <span>Buka Katalog, Pindahan &amp; Jasa Lengkap</span>
                  </button>
                </div>
                <div
                  onClick={handleSecretBrandTap}
                  style={{
                    marginTop: 14,
                    paddingTop: 10,
                    borderTop: "1px solid rgba(148, 163, 184, 0.2)",
                    textAlign: "center",
                    fontSize: 10.5,
                    color: "#94a3b8",
                    userSelect: "none",
                  }}
                >
                  © 2026 Solution All People (SOLAP Cargo)
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* FIXED BOTTOM NAVIGATION BAR */}
      <nav className="solap-mob-nav" aria-label="Navigasi Aplikasi">
        <button
          type="button"
          className={`solap-mob-nav-btn ${activeTab === "beranda" ? "active" : ""}`}
          onClick={() => setActiveTab("beranda")}
        >
          <Home size={19} />
          <span>Beranda</span>
        </button>
        <button
          type="button"
          className={`solap-mob-nav-btn ${activeTab === "antrean" ? "active" : ""}`}
          onClick={() => setActiveTab("antrean")}
        >
          <ClipboardList size={19} />
          <span>{isAdmin ? "Tampung / Antrean" : "Tarif & Produk"}</span>
        </button>
        <button
          type="button"
          className={`solap-mob-nav-btn ${activeTab === "kalkulator" ? "active" : ""}`}
          onClick={() => setActiveTab("kalkulator")}
        >
          <Calculator size={19} />
          <span>Kalkulator</span>
        </button>
        <button
          type="button"
          className={`solap-mob-nav-btn ${activeTab === "akun" ? "active" : ""}`}
          onClick={() => setActiveTab("akun")}
        >
          {isAdmin ? <LogIn size={19} /> : <Search size={19} />}
          <span>{isAdmin ? "Akun & Panel" : "Lacak & CS"}</span>
        </button>
      </nav>

      {/* QUICK DROP-OFF / BOOKING MODAL */}
      {showDropOffModal && (
        <div className="solap-mob-modal-bg" onClick={() => setShowDropOffModal(false)}>
          <form className="solap-mob-modal" onSubmit={handleSubmitDropOff} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 900 }}>
                  {isAdmin ? "Terima Barang / Drop-Off Hub" : "Booking Cargo Online"}
                </div>
                <div style={{ fontSize: 11, color: "#94a3b8" }}>
                  {isAdmin ? "Langsung masuk antrean hub & foto terima" : "Dapatkan kode booking BKG otomatis"}
                </div>
              </div>
              <button
                type="button"
                className="solap-mob-avatar-btn"
                onClick={() => setShowDropOffModal(false)}
                aria-label="Tutup form"
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <input
                required
                placeholder="Nama Pengirim"
                className="solap-mob-input"
                value={dfPengirim}
                onChange={(e) => setDfPengirim(e.target.value)}
              />
              <input
                placeholder="No. HP / WhatsApp"
                className="solap-mob-input"
                value={dfHp}
                onChange={(e) => setDfHp(e.target.value)}
              />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <input
                placeholder="Asal / Hub"
                className="solap-mob-input"
                value={dfAsal}
                onChange={(e) => setDfAsal(e.target.value)}
              />
              <input
                required
                placeholder="Kota Tujuan"
                className="solap-mob-input"
                value={dfTujuan}
                onChange={(e) => setDfTujuan(e.target.value)}
              />
            </div>
            <input
              placeholder="Jenis Barang (mis. Elektronik, Sparepart, Koli)"
              className="solap-mob-input"
              value={dfBarang}
              onChange={(e) => setDfBarang(e.target.value)}
            />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
              <input
                type="number"
                placeholder="Koli"
                className="solap-mob-input"
                value={dfKoli}
                onChange={(e) => setDfKoli(e.target.value)}
              />
              <input
                type="number"
                placeholder="Berat kg"
                className="solap-mob-input"
                value={dfBerat}
                onChange={(e) => setDfBerat(e.target.value)}
              />
              <select
                className="solap-mob-input"
                value={dfModa}
                onChange={(e) => setDfModa(e.target.value as any)}
              >
                <option value="darat">Darat</option>
                <option value="laut">Laut</option>
                <option value="udara">Udara</option>
              </select>
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <label className="solap-mob-pod-btn" style={{ cursor: "pointer" }}>
                <Camera size={13} />
                <span>{dfPhoto ? "Ganti Foto Barang" : "Ambil / Upload Foto Barang"}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  style={{ display: "none" }}
                  onChange={(e) => handleQuickPhotoFile(e.target.files?.[0] || null)}
                />
              </label>
              {dfPhoto && (
                <span style={{ fontSize: 11, color: "#34d399", display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 700 }}>
                  <CheckCircle2 size={13} /> Foto siap
                </span>
              )}
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
              <button
                type="submit"
                disabled={dfSaving}
                className="solap-mob-gold-btn"
                style={{ flex: 1, padding: "11px 14px", fontSize: 12.5 }}
              >
                {dfSaving ? "Menyimpan..." : isAdmin ? "Simpan Barang Masuk" : "Kirim Booking Cargo"}
              </button>
              <button
                type="button"
                className="solap-mob-pod-btn"
                onClick={() => {
                  setShowDropOffModal(false);
                  jumpToFullWebsiteSection();
                }}
              >
                Form Lengkap
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
