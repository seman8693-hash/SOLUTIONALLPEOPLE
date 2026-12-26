import React, { useCallback, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ShieldAlert, LogIn, RefreshCw } from "lucide-react";
import "./company.css";

// Prevent benign ResizeObserver loop notification exceptions from surfacing
if (typeof window !== "undefined") {
  try {
    if (window.ResizeObserver) {
      const NativeResizeObserver = window.ResizeObserver;
      window.ResizeObserver = class ResizeObserver extends NativeResizeObserver {
        constructor(callback: ResizeObserverCallback) {
          super((entries, observer) => {
            window.requestAnimationFrame(() => {
              try {
                callback(entries, observer);
              } catch {}
            });
          });
        }
      };
    }
    window.addEventListener(
      "error",
      (e: ErrorEvent) => {
        const msg = e?.message || (e as any)?.error?.message || "";
        if (
          typeof msg === "string" &&
          (msg.includes("ResizeObserver loop") ||
            (msg.includes("ResizeObserver") && msg.includes("undelivered notifications")))
        ) {
          e.stopImmediatePropagation?.();
          e.stopPropagation?.();
          e.preventDefault?.();
          return true;
        }
      },
      true
    );
    window.addEventListener("unhandledrejection", (e: PromiseRejectionEvent) => {
      const reason = e?.reason?.message || String(e?.reason || "");
      if (typeof reason === "string" && reason.includes("ResizeObserver")) {
        e.preventDefault?.();
      }
    });
  } catch {}
}
import { fetchCompanyState, type CompanyStateResponse } from "./api";
import { CeoDashboard } from "./CeoDashboard";
import { ExecutiveCenter } from "./ExecutiveCenter";
import { ApprovalCenter } from "./ApprovalCenter";
import { BusinessModules } from "./BusinessModules";
import { MiniErpWorkspace } from "./MiniErpWorkspace";
import { GlobalPrintCenterHost } from "./PrintCenterModal";
import { GlobalProofModalHost } from "./TrackingProofModal";
import { GlobalCompanyProfileHost } from "./CompanyProfileModal";
import { PublicComproDock } from "./PublicComproDock";
import { SolapFooter } from "./SolapFooter";
import { FloatingPromo } from "./FloatingPromo";
import { GlobalNotificationHost } from "./NotificationCenterModal";
import { PwaWidget } from "./PwaWidget";
import { MobileAppShell } from "./MobileAppShell";

type CompanySection =
  | "ceo-dashboard"
  | "ai-executives"
  | "ceo-approvals"
  | "finance"
  | "mini-erp"
  | "sales-crm"
  | "marketing"
  | "operations"
  | "logistics-ops"
  | "audit-trail"
  | "reports";

interface HostProps {
  section: string;
  onNavigate: (next: string) => void;
}

function CompanySuiteHost({ section, onNavigate }: HostProps) {
  const [state, setState] = useState<CompanyStateResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    setAuthError(null);
    try {
      const data = await fetchCompanyState();
      setState(data);
    } catch (err: any) {
      setAuthError(err?.message || "Gagal memuat SOLAP COMPANY.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadState();
    const handleAuthEv = () => {
      loadState();
    };
    window.addEventListener("solap-cloud-auth-changed", handleAuthEv);
    return () => window.removeEventListener("solap-cloud-auth-changed", handleAuthEv);
  }, [loadState]);

  async function handleGoogleSignIn() {
    setAuthError(null);
    try {
      const st = await (window as any).__SOLAP_CLOUD?.signInWithGoogle?.();
      if (!st || !st.isAdmin) {
        setAuthError("Akses ditolak. Gunakan akun Google CEO resmi: seman8693@gmail.com.");
        return;
      }
      await loadState();
    } catch (err: any) {
      setAuthError(err?.message || "Gagal login Akun Google CEO.");
    }
  }

  if (authError && !state) {
    return (
      <div className="solap-cmp-wrap">
        <div className="solap-cmp-card" style={{ maxWidth: 620, margin: "20px auto", textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 10 }}>
            <ShieldAlert size={36} color="#0b5d94" />
          </div>
          <h3 style={{ margin: "0 0 8px", fontSize: 18, fontWeight: 800, color: "#072947" }}>
            Autentikasi Akun CEO SOLAP COMPANY Diperlukan
          </h3>
          <p style={{ margin: "0 0 16px", fontSize: 13.5, color: "#475569", lineHeight: 1.55 }}>
            {authError}
          </p>
          <div style={{ display: "flex", justifyContent: "center", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="solap-cmp-btn solap-cmp-btn-primary" onClick={handleGoogleSignIn}>
              <LogIn size={15} />
              Masuk dengan Google CEO (seman8693@gmail.com)
            </button>
            <button type="button" className="solap-cmp-btn" onClick={loadState}>
              <RefreshCw size={15} />
              Coba Lagi
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="solap-cmp-wrap">
        <div className="solap-cmp-card">
          <div style={{ fontSize: 14, fontWeight: 700, color: "#0b5d94" }}>
            Memuat data terpadu SOLAP COMPANY dari backend...
          </div>
        </div>
      </div>
    );
  }

  const normalized: CompanySection = (
    [
      "ceo-dashboard",
      "ai-executives",
      "ceo-approvals",
      "finance",
      "mini-erp",
      "sales-crm",
      "marketing",
      "operations",
      "logistics-ops",
      "audit-trail",
      "reports",
    ].includes(section)
      ? section
      : "ceo-dashboard"
  ) as CompanySection;

  if (normalized === "ceo-dashboard") {
    return (
      <CeoDashboard
        db={state.db}
        metrics={state.metrics}
        packingSummary={state.packingSummary}
        movingSummary={state.movingSummary}
        loading={loading}
        onRefresh={loadState}
        onNavigate={onNavigate}
      />
    );
  }

  if (normalized === "ai-executives") {
    return <ExecutiveCenter db={state.db} onStateChanged={loadState} onNavigate={onNavigate} />;
  }

  if (normalized === "ceo-approvals") {
    return <ApprovalCenter db={state.db} onStateChanged={loadState} />;
  }

  if (normalized === "mini-erp") {
    return (
      <MiniErpWorkspace
        db={state.db}
        metrics={state.metrics}
        onStateChanged={loadState}
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <BusinessModules
      section={normalized}
      db={state.db}
      metrics={state.metrics}
      packingSummary={state.packingSummary}
      movingSummary={state.movingSummary}
      onStateChanged={loadState}
      onNavigate={onNavigate}
    />
  );
}

const roots = new WeakMap<HTMLElement, Root>();

export function mountSolapCompany(
  el: HTMLElement | null,
  section: string,
  onNavigate: (next: string) => void
) {
  if (!el) return;
  let root = roots.get(el);
  if (!root) {
    root = createRoot(el);
    roots.set(el, root);
  }
  root.render(<CompanySuiteHost section={section} onNavigate={onNavigate} />);
}

export function unmountSolapCompany(el: HTMLElement | null) {
  if (!el) return;
  const root = roots.get(el);
  if (root) {
    root.unmount();
    roots.delete(el);
  }
}

(window as any).__SOLAP_COMPANY_MOUNT = mountSolapCompany;
(window as any).__SOLAP_COMPANY_UNMOUNT = unmountSolapCompany;

function ensureGlobalPrintHost() {
  if (typeof document === "undefined") return;
  const id = "solap-global-print-host";
  if (document.getElementById(id)) return;
  const div = document.createElement("div");
  div.id = id;
  document.body.appendChild(div);
  createRoot(div).render(
    <>
      <MobileAppShell />
      <GlobalPrintCenterHost />
      <GlobalProofModalHost />
      <GlobalCompanyProfileHost />
      <PublicComproDock />
      <SolapFooter />
      <FloatingPromo />
      <GlobalNotificationHost />
      <PwaWidget />
    </>
  );
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", ensureGlobalPrintHost, { once: true });
  } else {
    ensureGlobalPrintHost();
  }
}

try {
  window.dispatchEvent(new CustomEvent("solap-company-ready"));
} catch {}
