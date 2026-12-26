import React, { useEffect, useState } from "react";
import {
  Bell,
  BellRing,
  CheckCheck,
  Package,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import {
  addWatchedTrackingCode,
  clearAllNotifications,
  dispatchOsPushNotification,
  enableCustomerPushNotifications,
  getCustomerNotifications,
  getPushPreferences,
  getWatchedTrackingCodes,
  isStandalonePwa,
  markAllNotificationsRead,
  markNotificationRead,
  removeWatchedTrackingCode,
  savePushPreferences,
  startCustomerPushMonitors,
  type CustomerNotificationItem,
  type PushPreferences,
} from "./push-notifications";

declare global {
  interface Window {
    __SOLAP_OPEN_NOTIFICATION_CENTER?: () => void;
  }
}

export function openNotificationCenterModal() {
  if (typeof window !== "undefined" && window.__SOLAP_OPEN_NOTIFICATION_CENTER) {
    window.__SOLAP_OPEN_NOTIFICATION_CENTER();
  }
}

function fmtTimeId(iso: string): string {
  try {
    return new Date(iso).toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function GlobalNotificationHost() {
  const [open, setOpen] = useState(false);
  const [showPostInstallBanner, setShowPostInstallBanner] = useState(false);
  const [activating, setActivating] = useState(false);
  const [notifications, setNotifications] = useState<CustomerNotificationItem[]>(() =>
    getCustomerNotifications()
  );
  const [prefs, setPrefs] = useState<PushPreferences>(() => getPushPreferences());
  const [watchedCodes, setWatchedCodes] = useState<string[]>(() => getWatchedTrackingCodes());
  const [codeInput, setCodeInput] = useState("");
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [permission, setPermission] = useState<string>(() =>
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );

  useEffect(() => {
    const stopMonitors = startCustomerPushMonitors();

    window.__SOLAP_OPEN_NOTIFICATION_CENTER = () => {
      setNotifications(getCustomerNotifications());
      setPrefs(getPushPreferences());
      setWatchedCodes(getWatchedTrackingCodes());
      if (typeof Notification !== "undefined") setPermission(Notification.permission);
      setStatusBanner(null);
      setOpen(true);
    };

    const syncLocal = () => {
      setNotifications(getCustomerNotifications());
      setPrefs(getPushPreferences());
      setWatchedCodes(getWatchedTrackingCodes());
      if (typeof Notification !== "undefined") setPermission(Notification.permission);
    };

    const checkShouldPromptAfterInstall = (force = false) => {
      if (typeof Notification === "undefined") return;
      const curPerm = Notification.permission;
      setPermission(curPerm);
      if (curPerm === "granted") {
        enableCustomerPushNotifications({ sendWelcome: false }).catch(() => {});
        setShowPostInstallBanner(false);
        return;
      }
      const p = getPushPreferences();
      if (curPerm === "default" && (force || (isStandalonePwa() && !p.promptDismissed))) {
        setShowPostInstallBanner(true);
      }
    };

    const onAppInstalled = () => {
      // Customer just finished installing PWA / APK -> prompt push permission immediately
      savePushPreferences({ promptDismissed: false });
      checkShouldPromptAfterInstall(true);
    };

    checkShouldPromptAfterInstall(false);

    window.addEventListener("solap-notifications-changed", syncLocal);
    window.addEventListener("solap-push-prefs-changed", syncLocal);
    window.addEventListener("solap-watchlist-changed", syncLocal);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      stopMonitors();
      delete window.__SOLAP_OPEN_NOTIFICATION_CENTER;
      window.removeEventListener("solap-notifications-changed", syncLocal);
      window.removeEventListener("solap-push-prefs-changed", syncLocal);
      window.removeEventListener("solap-watchlist-changed", syncLocal);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  async function handleActivatePush() {
    setActivating(true);
    setStatusBanner(null);
    try {
      const res = await enableCustomerPushNotifications({ sendWelcome: true });
      setPermission(res.permission);
      setPrefs(getPushPreferences());
      setNotifications(getCustomerNotifications());
      if (res.granted) {
        setShowPostInstallBanner(false);
        setStatusBanner(
          "Notifikasi Promo & Update Kiriman otomatis aktif di perangkat ini!"
        );
      } else {
        setStatusBanner(
          res.permission === "denied"
            ? "Izin notifikasi diblokir browser. Aktifkan lewat Setelan Situs di browser HP Anda."
            : "Izin notifikasi belum disetujui."
        );
      }
    } finally {
      setActivating(false);
    }
  }

  function handleAddCode(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = codeInput.trim().toUpperCase();
    if (!cleaned) return;
    const next = addWatchedTrackingCode(cleaned);
    setWatchedCodes(next);
    setCodeInput("");
    setStatusBanner(`Resi/Booking ${cleaned} dipantau otomatis untuk notifikasi status & packing.`);
  }

  function handleJumpToTarget(item: CustomerNotificationItem) {
    markNotificationRead(item.id);
    setOpen(false);
    try {
      window.dispatchEvent(
        new CustomEvent("solap-open-notification-target", {
          detail: {
            kind: item.kind,
            code: item.code || "",
            url: item.url || "/",
          },
        })
      );
    } catch {}
  }

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <>
      {/* AUTO POST-INSTALL PUSH OPT-IN CARD (appears automatically after customer installs PWA / opens standalone APK) */}
      {showPostInstallBanner && !open && (
        <div
          role="dialog"
          aria-label="Aktifkan Notifikasi Otomatis SOLAP"
          style={{
            position: "fixed",
            left: 12,
            right: 12,
            bottom: 84,
            zIndex: 99980,
            display: "flex",
            justifyContent: "center",
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              pointerEvents: "auto",
              width: "100%",
              maxWidth: 460,
              background: "linear-gradient(150deg, #0b2442 0%, #07192f 100%)",
              border: "1px solid rgba(94, 234, 212, 0.45)",
              borderRadius: 18,
              padding: "14px 16px",
              color: "#f8fafc",
              boxShadow: "0 20px 44px rgba(2, 6, 23, 0.65)",
              fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", gap: 11 }}>
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 12,
                  background: "rgba(20, 184, 166, 0.2)",
                  border: "1px solid rgba(94, 234, 212, 0.4)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <BellRing size={19} color="#5eead4" />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: "#ffffff" }}>
                  Aktifkan Notifikasi Promo &amp; Kiriman Otomatis
                </div>
                <div style={{ fontSize: 11.5, color: "#cbd5e1", lineHeight: 1.45, marginTop: 3 }}>
                  Dapatkan pemberitahuan instan saat ada <strong>promo cargo terbaru</strong>, resi{" "}
                  <strong>issued</strong>, konfirmasi <strong>packing</strong>, hingga barang tiba (POD).
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 11, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    disabled={activating}
                    onClick={handleActivatePush}
                    style={{
                      padding: "8px 14px",
                      borderRadius: 10,
                      border: 0,
                      background: "linear-gradient(135deg, #14b8a6 0%, #0d9488 100%)",
                      color: "#042f2e",
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <Sparkles size={13} />
                    {activating ? "Mengaktifkan..." : "Aktifkan Sekarang"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      savePushPreferences({ promptDismissed: true });
                      setShowPostInstallBanner(false);
                    }}
                    style={{
                      padding: "8px 12px",
                      borderRadius: 10,
                      border: "1px solid rgba(148, 163, 184, 0.35)",
                      background: "transparent",
                      color: "#cbd5e1",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Nanti
                  </button>
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup banner notifikasi"
                onClick={() => {
                  savePushPreferences({ promptDismissed: true });
                  setShowPostInstallBanner(false);
                }}
                style={{
                  background: "transparent",
                  border: 0,
                  color: "#94a3b8",
                  cursor: "pointer",
                  padding: 4,
                }}
              >
                <X size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* NOTIFICATION CENTER & PREFERENCES MODAL */}
      {open && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100100,
            background: "rgba(2, 6, 23, 0.78)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 12,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: 520,
              maxHeight: "90vh",
              background: "#0b192c",
              border: "1px solid rgba(56, 189, 248, 0.25)",
              borderRadius: 20,
              color: "#f8fafc",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              boxShadow: "0 25px 60px rgba(0, 0, 0, 0.6)",
              fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
            }}
          >
            {/* Header */}
            <div
              style={{
                padding: "14px 16px",
                background: "linear-gradient(135deg, #072947 0%, #0b5d94 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 11,
                    background: "rgba(255,255,255,0.14)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Bell size={18} color="#fcd34d" />
                </div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 800 }}>
                    Push Notifikasi &amp; Info Kiriman
                  </div>
                  <div style={{ fontSize: 11, color: "#bae6fd" }}>
                    {permission === "granted" && prefs.enabled
                      ? "Aktif Otomatis • Promo & Status Resi Real-Time"
                      : permission === "denied"
                        ? "Izin Browser Diblokir"
                        : "Belum Diaktifkan di Perangkat Ini"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup Pusat Notifikasi"
                onClick={() => setOpen(false)}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  border: "1px solid rgba(255,255,255,0.22)",
                  background: "rgba(255,255,255,0.1)",
                  color: "#ffffff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: 14, display: "grid", gap: 12 }}>
              {statusBanner && (
                <div
                  style={{
                    padding: "9px 12px",
                    borderRadius: 10,
                    background: "rgba(20, 184, 166, 0.16)",
                    border: "1px solid rgba(94, 234, 212, 0.45)",
                    fontSize: 12,
                    color: "#99f6e4",
                    fontWeight: 600,
                  }}
                >
                  {statusBanner}
                </div>
              )}

              {/* Push Permission & Topic Switches */}
              <div
                style={{
                  background: "rgba(15, 34, 58, 0.9)",
                  border: "1px solid rgba(51, 65, 85, 0.8)",
                  borderRadius: 14,
                  padding: 12,
                  display: "grid",
                  gap: 10,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: "#ffffff" }}>
                      Push Notification Otomatis
                    </div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>
                      Masuk ke HP bahkan saat aplikasi diminimize
                    </div>
                  </div>
                  {permission !== "granted" ? (
                    <button
                      type="button"
                      disabled={activating}
                      onClick={handleActivatePush}
                      style={{
                        padding: "7px 12px",
                        borderRadius: 10,
                        border: 0,
                        background: "#14b8a6",
                        color: "#042f2e",
                        fontSize: 11.5,
                        fontWeight: 800,
                        cursor: "pointer",
                      }}
                    >
                      {activating ? "Memproses..." : "Aktifkan"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const nextEnabled = !prefs.enabled;
                        setPrefs(savePushPreferences({ enabled: nextEnabled }));
                      }}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 10,
                        border: "1px solid rgba(94, 234, 212, 0.4)",
                        background: prefs.enabled ? "rgba(16, 185, 129, 0.2)" : "rgba(71, 85, 105, 0.4)",
                        color: prefs.enabled ? "#6ee7b7" : "#cbd5e1",
                        fontSize: 11.5,
                        fontWeight: 800,
                        cursor: "pointer",
                      }}
                    >
                      {prefs.enabled ? "AKTIF" : "NONAKTIF"}
                    </button>
                  )}
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 7,
                      fontSize: 11.5,
                      color: "#e2e8f0",
                      background: "rgba(2, 6, 23, 0.45)",
                      padding: "8px 10px",
                      borderRadius: 10,
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={prefs.promo}
                      onChange={(e) => setPrefs(savePushPreferences({ promo: e.target.checked }))}
                    />
                    <span>Info Promo &amp; Diskon</span>
                  </label>
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 7,
                      fontSize: 11.5,
                      color: "#e2e8f0",
                      background: "rgba(2, 6, 23, 0.45)",
                      padding: "8px 10px",
                      borderRadius: 10,
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={prefs.shipment}
                      onChange={(e) => setPrefs(savePushPreferences({ shipment: e.target.checked }))}
                    />
                    <span>Status Kiriman &amp; POD</span>
                  </label>
                </div>

                {permission === "granted" && prefs.enabled && (
                  <button
                    type="button"
                    onClick={() =>
                      dispatchOsPushNotification({
                        title: "Uji Notifikasi SOLAP Cargo",
                        body: "Push notification promo & update status resi siap berjalan otomatis!",
                        kind: "info",
                        url: "/",
                        tag: `test-${Date.now()}`,
                      })
                    }
                    style={{
                      padding: "7px 10px",
                      borderRadius: 9,
                      border: "1px solid rgba(56, 189, 248, 0.35)",
                      background: "rgba(14, 165, 233, 0.14)",
                      color: "#7dd3fc",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Kirim Uji Coba Notifikasi ke Perangkat
                  </button>
                )}
              </div>

              {/* Watchlist Resi / Booking Customer */}
              <div
                style={{
                  background: "rgba(15, 34, 58, 0.9)",
                  border: "1px solid rgba(51, 65, 85, 0.8)",
                  borderRadius: 14,
                  padding: 12,
                  display: "grid",
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 800, color: "#5eead4" }}>
                  Pantau Resi / Kode Booking Otomatis ({watchedCodes.length})
                </div>
                <form onSubmit={handleAddCode} style={{ display: "flex", gap: 6 }}>
                  <input
                    placeholder="Contoh: BKG-1234 atau ISS-5678"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
                    style={{
                      flex: 1,
                      padding: "8px 10px",
                      borderRadius: 9,
                      border: "1px solid rgba(71, 85, 105, 0.8)",
                      background: "#061121",
                      color: "#ffffff",
                      fontSize: 12,
                    }}
                  />
                  <button
                    type="submit"
                    style={{
                      padding: "8px 12px",
                      borderRadius: 9,
                      border: 0,
                      background: "#f59e0b",
                      color: "#0f172a",
                      fontSize: 11.5,
                      fontWeight: 800,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      cursor: "pointer",
                    }}
                  >
                    <Plus size={14} />
                    Pantau
                  </button>
                </form>
                {watchedCodes.length > 0 ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {watchedCodes.map((c) => (
                      <span
                        key={c}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          padding: "4px 9px",
                          borderRadius: 8,
                          background: "rgba(2, 6, 23, 0.65)",
                          border: "1px solid rgba(94, 234, 212, 0.35)",
                          fontSize: 11,
                          fontWeight: 700,
                          color: "#99f6e4",
                        }}
                      >
                        <Package size={11} />
                        {c}
                        <button
                          type="button"
                          aria-label={`Hapus pantauan ${c}`}
                          onClick={() => setWatchedCodes(removeWatchedTrackingCode(c))}
                          style={{
                            background: "transparent",
                            border: 0,
                            color: "#94a3b8",
                            cursor: "pointer",
                            padding: 0,
                            display: "flex",
                          }}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>
                    Booking baru &amp; resi yang Anda lacak otomatis masuk ke daftar pantauan di sini.
                  </div>
                )}
              </div>

              {/* Inbox Riwayat Notifikasi */}
              <div style={{ display: "grid", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: "#ffffff" }}>
                    Kotak Masuk Notifikasi ({unreadCount} baru)
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        style={{
                          background: "transparent",
                          border: "1px solid rgba(94, 234, 212, 0.35)",
                          borderRadius: 8,
                          padding: "4px 8px",
                          color: "#5eead4",
                          fontSize: 10.5,
                          fontWeight: 700,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          cursor: "pointer",
                        }}
                      >
                        <CheckCheck size={12} /> Tandai Dibaca
                      </button>
                    )}
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        onClick={clearAllNotifications}
                        style={{
                          background: "transparent",
                          border: "1px solid rgba(244, 63, 94, 0.35)",
                          borderRadius: 8,
                          padding: "4px 8px",
                          color: "#fda4af",
                          fontSize: 10.5,
                          fontWeight: 700,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          cursor: "pointer",
                        }}
                      >
                        <Trash2 size={12} /> Bersihkan
                      </button>
                    )}
                  </div>
                </div>

                {notifications.length === 0 ? (
                  <div
                    style={{
                      padding: 18,
                      textAlign: "center",
                      borderRadius: 12,
                      background: "rgba(15, 34, 58, 0.65)",
                      border: "1px dashed rgba(71, 85, 105, 0.7)",
                      fontSize: 11.5,
                      color: "#94a3b8",
                    }}
                  >
                    Belum ada notifikasi masuk. Saat ada promo baru atau pembaruan resi kiriman, pemberitahuan akan muncul otomatis di sini.
                  </div>
                ) : (
                  notifications.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => handleJumpToTarget(it)}
                      style={{
                        textAlign: "left",
                        padding: "10px 12px",
                        borderRadius: 12,
                        border: it.read
                          ? "1px solid rgba(51, 65, 85, 0.7)"
                          : "1px solid rgba(20, 184, 166, 0.6)",
                        background: it.read
                          ? "rgba(15, 34, 58, 0.65)"
                          : "rgba(20, 184, 166, 0.14)",
                        color: "#f8fafc",
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 10,
                        cursor: "pointer",
                      }}
                    >
                      <div
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 9,
                          background:
                            it.kind === "promo"
                              ? "rgba(245, 158, 11, 0.2)"
                              : "rgba(20, 184, 166, 0.2)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          marginTop: 2,
                        }}
                      >
                        {it.kind === "promo" ? (
                          <Tag size={14} color="#fcd34d" />
                        ) : (
                          <Truck size={14} color="#5eead4" />
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                          <span style={{ fontSize: 12, fontWeight: 800, color: "#ffffff" }}>
                            {it.title}
                          </span>
                          <span style={{ fontSize: 9.5, color: "#94a3b8", flexShrink: 0 }}>
                            {fmtTimeId(it.createdAt)}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: "#cbd5e1", lineHeight: 1.4, marginTop: 2 }}>
                          {it.body}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
