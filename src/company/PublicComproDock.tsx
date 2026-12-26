import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUp, Building2, Download, Eye, Lock, Maximize2, Play, Printer } from "lucide-react";
import {
  buildCompanyProfileHtml,
  downloadCompanyProfilePdf,
  loadCompanyProfileData,
  type CompanyProfileData,
} from "./company-profile-pdf";
import { triggerIframePrint } from "./print-engine";
import { SolapVideoDemoPlayer } from "./CompanyVideoDemo";
import { openCompanyProfileModal } from "./CompanyProfileModal";
import { CompanyProfilePreview } from "./CompanyProfilePreview";

function isMobileShellActive() {
  if (typeof document === "undefined") return false;
  return document.documentElement.classList.contains("solap-mobile-shell-on");
}

function readCloudIsAdmin(): boolean {
  try {
    return Boolean((window as any).__SOLAP_CLOUD?.getState?.()?.isAdmin);
  } catch {
    return false;
  }
}

export function PublicComproDock() {
  const [mountNode, setMountNode] = useState<HTMLElement | null>(null);
  const [hiddenOnMobile, setHiddenOnMobile] = useState<boolean>(() => isMobileShellActive());
  const [isAdmin, setIsAdmin] = useState<boolean>(() => readCloudIsAdmin());
  const [profile, setProfile] = useState<CompanyProfileData>(() => loadCompanyProfileData());
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Sync mobile-shell visibility class changes
  useEffect(() => {
    const syncClass = () => {
      setHiddenOnMobile(isMobileShellActive());
    };
    const syncData = () => {
      setIsAdmin(readCloudIsAdmin());
      setProfile(loadCompanyProfileData());
    };

    const classObserver = new MutationObserver(syncClass);
    classObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    window.addEventListener("solap-cloud-hydrated", syncData);
    window.addEventListener("solap-cloud-auth-changed", syncData);
    window.addEventListener("solap-compro-perm-changed", syncData);
    syncClass();

    return () => {
      classObserver.disconnect();
      window.removeEventListener("solap-cloud-hydrated", syncData);
      window.removeEventListener("solap-cloud-auth-changed", syncData);
      window.removeEventListener("solap-compro-perm-changed", syncData);
    };
  }, []);

  // Create a sibling DOM container right after #root (safe from React 19 reconciliation inside #root)
  useEffect(() => {
    const id = "solap-public-compro-mount";
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement("div");
      el.id = id;
      const rootEl = document.getElementById("root");
      if (rootEl && rootEl.parentNode) {
        rootEl.parentNode.insertBefore(el, rootEl.nextSibling);
      } else {
        document.body.appendChild(el);
      }
    }
    setMountNode(el);
  }, []);

  const canExport = isAdmin || Boolean(profile.allowCustomerExport);

  function handlePrint() {
    if (!canExport) return;
    triggerIframePrint(buildCompanyProfileHtml(profile, { viewOnly: false }));
  }

  async function handleDownload() {
    if (!canExport) return;
    setDownloading(true);
    setNotice(null);
    try {
      const fileName = await downloadCompanyProfilePdf(profile);
      setNotice(`PDF berhasil diunduh: ${fileName}`);
      window.setTimeout(() => setNotice(null), 4000);
    } catch {
      setNotice("Gagal membuat file PDF. Silakan coba lagi.");
      window.setTimeout(() => setNotice(null), 4000);
    } finally {
      setDownloading(false);
    }
  }

  function handleJumpToSection() {
    const sec = document.getElementById("solap-public-compro-section");
    if (sec) {
      sec.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      openCompanyProfileModal();
    }
  }

  if (hiddenOnMobile) return null;

  const sectionUi = (
    <section
      id="solap-public-compro-section"
      aria-label="Company Profile Resmi dan Video Demo SOLAP"
      style={{
        position: "relative",
        zIndex: 20,
        scrollMarginTop: 72,
        background: "linear-gradient(180deg, #eef4f9 0%, #f8fafc 100%)",
        borderTop: "1px solid #cbd5e1",
        borderBottom: "1px solid #cbd5e1",
        padding: "28px 16px 36px",
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        letterSpacing: "normal",
        wordSpacing: "normal",
      }}
    >
      <div style={{ maxWidth: 1360, margin: "0 auto" }}>
        {/* Clean Header Bar */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "flex-end",
            justifyContent: "space-between",
            gap: 14,
            marginBottom: 16,
          }}
        >
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: "#0b5d94", marginBottom: 4 }}>
              Dokumen Perusahaan · 5 Halaman A4 · Video Demo 6 Bab
            </div>
            <h2
              style={{
                margin: 0,
                fontSize: "clamp(1.3rem, 2.2vw, 1.75rem)",
                fontWeight: 800,
                color: "#072947",
                letterSpacing: "-0.02em",
                lineHeight: 1.2,
              }}
            >
              Company Profile Resmi &amp; Video Demo
            </h2>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "9px 14px",
                borderRadius: 10,
                fontSize: 12.5,
                fontWeight: 700,
                cursor: "pointer",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#072947",
                whiteSpace: "nowrap",
              }}
            >
              <ArrowUp size={14} />
              Kembali ke Website
            </button>
            <button
              type="button"
              onClick={() => openCompanyProfileModal()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "9px 14px",
                borderRadius: 10,
                fontSize: 12.5,
                fontWeight: 700,
                cursor: "pointer",
                border: "1px solid #0284c7",
                background: "#0284c7",
                color: "#ffffff",
                whiteSpace: "nowrap",
              }}
            >
              <Maximize2 size={14} />
              Buka Layar Penuh
            </button>
            {canExport ? (
              <>
                <button
                  type="button"
                  onClick={handlePrint}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "9px 14px",
                    borderRadius: 10,
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: "pointer",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: "#072947",
                    whiteSpace: "nowrap",
                  }}
                >
                  <Printer size={14} />
                  Cetak A4
                </button>
                <button
                  type="button"
                  disabled={downloading}
                  onClick={handleDownload}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "9px 16px",
                    borderRadius: 10,
                    fontSize: 12.5,
                    fontWeight: 800,
                    cursor: downloading ? "wait" : "pointer",
                    border: 0,
                    background: "linear-gradient(180deg, #f59e0b 0%, #d97706 100%)",
                    color: "#ffffff",
                    boxShadow: "0 4px 12px rgba(217, 119, 6, 0.25)",
                    whiteSpace: "nowrap",
                  }}
                >
                  <Download size={14} />
                  {downloading ? "Membuat PDF..." : "Unduh PDF"}
                </button>
              </>
            ) : (
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "8px 12px",
                  borderRadius: 10,
                  fontSize: 12,
                  fontWeight: 700,
                  background: "#ffffff",
                  border: "1px solid #cbd5e1",
                  color: "#475569",
                  whiteSpace: "nowrap",
                }}
              >
                <Lock size={13} />
                Lihat Saja · Cetak &amp; Unduh Khusus Admin
              </div>
            )}
          </div>
        </div>

        {notice && (
          <div
            role="status"
            style={{
              marginBottom: 12,
              padding: "9px 14px",
              borderRadius: 10,
              fontSize: 12.5,
              fontWeight: 700,
              background: "#ecfdf5",
              border: "1px solid #a7f3d0",
              color: "#065f46",
            }}
          >
            {notice}
          </div>
        )}

        {/* Side-by-Side PDF Preview + Interactive Video Demo */}
        <div className="solap-split-grid">
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              background: "#ffffff",
              borderRadius: 14,
              overflow: "hidden",
              border: "1px solid #cbd5e1",
              boxShadow: "0 6px 20px rgba(7, 41, 71, 0.08)",
              height: "100%",
              minHeight: 0,
              minWidth: 0,
            }}
          >
            <div
              style={{
                padding: "10px 14px",
                background: "#f8fafc",
                borderBottom: "1px solid #e2e8f0",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                fontSize: 12.5,
                fontWeight: 700,
                color: "#072947",
                flexShrink: 0,
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                <Eye size={14} color="#0b5d94" />
                Company Profile (PDF)
              </span>
              <span style={{ fontSize: 11.5, fontWeight: 600, color: "#64748b", whiteSpace: "nowrap" }}>
                5 Halaman A4 · {canExport ? "Admin" : "Lihat Saja"}
              </span>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
              <CompanyProfilePreview profile={profile} viewOnly={!canExport} />
            </div>
          </div>

          <div style={{ height: "100%", minHeight: 0, minWidth: 0, overflow: "hidden", borderRadius: 14 }}>
            <SolapVideoDemoPlayer
              compact
              onOpenPdf={() => openCompanyProfileModal()}
            />
          </div>
        </div>
      </div>
    </section>
  );

  return (
    <>
      {mountNode ? createPortal(sectionUi, mountNode) : null}

      {/* Above-the-fold quick dock on Desktop so it's always immediately reachable */}
      <div
        className="solap-compro-floating-dock"
        style={{
          position: "fixed",
          bottom: 18,
          left: 18,
          zIndex: 9994,
          display: "flex",
          alignItems: "center",
          gap: 6,
          background: "linear-gradient(135deg, #072947 0%, #0b5d94 100%)",
          border: "1px solid rgba(186, 224, 248, 0.35)",
          borderRadius: 12,
          padding: 6,
          boxShadow: "0 12px 28px rgba(4, 28, 52, 0.38)",
          fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
        }}
      >
        <button
          type="button"
          onClick={() => openCompanyProfileModal()}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "8px 14px",
            borderRadius: 8,
            border: 0,
            background: "linear-gradient(180deg, #f59e0b 0%, #d97706 100%)",
            color: "#071e36",
            fontSize: 12.5,
            fontWeight: 800,
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          <Building2 size={15} />
          Company Profile + Video Demo
        </button>
        <button
          type="button"
          onClick={handleJumpToSection}
          title="Lihat di halaman"
          aria-label="Lihat bagian Company Profile dan Video Demo di halaman"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            padding: "8px 11px",
            borderRadius: 8,
            border: "1px solid rgba(255,255,255,0.22)",
            background: "rgba(255,255,255,0.12)",
            color: "#ffffff",
            fontSize: 12,
            fontWeight: 700,
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          <Play size={13} />
          Lihat
        </button>
      </div>
    </>
  );
}
