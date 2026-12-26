import React, { useEffect, useState } from "react";
import { Bell, Download, Smartphone, WifiOff, X, Share } from "lucide-react";
import { getUnreadNotificationCount } from "./push-notifications";
import { openNotificationCenterModal } from "./NotificationCenterModal";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  return isOnline;
}

export const PwaWidget: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem("solap_pwa_dismissed") === "1";
    } catch {
      return false;
    }
  });
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [unreadNotifs, setUnreadNotifs] = useState<number>(() => getUnreadNotificationCount());

  useEffect(() => {
    const sync = () => setUnreadNotifs(getUnreadNotificationCount());
    window.addEventListener("solap-notifications-changed", sync);
    return () => window.removeEventListener("solap-notifications-changed", sync);
  }, []);

  function handleDismiss() {
    setDismissed(true);
    try {
      sessionStorage.setItem("solap_pwa_dismissed", "1");
    } catch {
      // ignore storage errors
    }
  }

  return (
    <>
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-20 sm:bottom-4 left-4 z-[9995] flex items-center gap-2 rounded-full bg-amber-500 px-3.5 py-2 text-xs font-black text-white shadow-lg border border-amber-300"
        >
          <WifiOff size={14} className="shrink-0" />
          <span>Mode Offline — Data tersimpan ditampilkan</span>
        </div>
      )}

      {!isInstalled && !dismissed && (isInstallable || isIOS) && (
        <div className="fixed bottom-20 sm:bottom-4 right-3 sm:right-4 z-[9995] flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (isInstallable) {
                install().catch(() => {});
              } else if (isIOS) {
                setShowIOSGuide(true);
              }
            }}
            className="flex items-center gap-2 rounded-full bg-[#094a7a] hover:bg-[#0b5d94] text-white px-4 py-2.5 text-xs font-black uppercase tracking-wider shadow-xl border border-sky-300/40 transition cursor-pointer"
          >
            {isInstallable ? <Download size={15} /> : <Smartphone size={15} />}
            <span>{isInstallable ? "Install Aplikasi SOLAP" : "Install di iPhone"}</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Sembunyikan tombol install"
            title="Sembunyikan"
            className="w-8 h-8 rounded-full bg-slate-900/85 hover:bg-slate-900 text-white flex items-center justify-center shadow-lg border border-white/20 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {isInstalled &&
        typeof document !== "undefined" &&
        !document.documentElement.classList.contains("solap-mobile-shell-on") && (
          <div className="fixed bottom-4 right-4 z-[9995]">
            <button
              type="button"
              onClick={() => openNotificationCenterModal()}
              className="flex items-center gap-2 rounded-full bg-[#094a7a] hover:bg-[#0b5d94] text-white px-3.5 py-2 text-xs font-black shadow-xl border border-sky-300/40 cursor-pointer"
            >
              <Bell size={14} className="text-amber-300" />
              <span>Notifikasi</span>
              {unreadNotifs > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-[10px] leading-none text-white">
                  {unreadNotifs}
                </span>
              )}
            </button>
          </div>
        )}

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[10120] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="bg-white w-full max-w-sm rounded-3xl border border-slate-200 p-6 shadow-2xl text-slate-800 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#094a7a] text-white flex items-center justify-center">
                  <Smartphone size={18} />
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-900">Install di iPhone / iPad</h3>
                  <p className="text-[11px] font-semibold text-slate-500">SOLAP Cargo App (PWA)</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1.5 hover:bg-slate-100 rounded-xl text-slate-500"
              >
                <X size={16} />
              </button>
            </div>
            <ol className="space-y-2 text-xs text-slate-700 leading-relaxed list-decimal pl-4 font-medium">
              <li>
                Ketuk tombol <strong className="inline-flex items-center gap-1"><Share size={12} /> Bagikan (Share)</strong> di bilah bawah Safari.
              </li>
              <li>
                Geser ke bawah dan pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.
              </li>
              <li>
                Ketuk <strong>Tambah (Add)</strong> — ikon SOLAP Cargo langsung muncul di layar utama HP Anda.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black uppercase tracking-wider cursor-pointer"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
};
