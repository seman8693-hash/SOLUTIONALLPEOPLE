import React, { useEffect, useMemo, useState } from "react";
import { Building2, CheckCircle2, Columns, Download, Edit3, Eye, Lock, Play, Printer, Save, X } from "lucide-react";
import {
  buildCompanyProfileHtml,
  downloadCompanyProfilePdf,
  loadCompanyProfileData,
  saveCompanyProfileSynced,
  type CompanyProfileData,
} from "./company-profile-pdf";
import { triggerIframePrint } from "./print-engine";
import { SolapVideoDemoPlayer } from "./CompanyVideoDemo";
import { CompanyProfilePreview } from "./CompanyProfilePreview";

declare global {
  interface Window {
    __SOLAP_OPEN_COMPANY_PROFILE?: (dbCompany?: Record<string, any>) => void;
  }
}

export function openCompanyProfileModal(dbCompany?: Record<string, any>) {
  if (typeof window !== "undefined" && window.__SOLAP_OPEN_COMPANY_PROFILE) {
    window.__SOLAP_OPEN_COMPANY_PROFILE(dbCompany);
  }
}

function readCloudIsAdmin(): boolean {
  try {
    return Boolean((window as any).__SOLAP_CLOUD?.getState?.()?.isAdmin);
  } catch {
    return false;
  }
}

export function GlobalCompanyProfileHost() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"split" | "preview" | "demo" | "edit">("split");
  const [isAdmin, setIsAdmin] = useState<boolean>(() => readCloudIsAdmin());
  const [profile, setProfile] = useState<CompanyProfileData>(() => loadCompanyProfileData());
  const [misiText, setMisiText] = useState("");
  const [keunggulanText, setKeunggulanText] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [liveSyncTick, setLiveSyncTick] = useState(0);
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    const syncAuth = () => {
      const adm = readCloudIsAdmin();
      setIsAdmin(adm);
      if (!adm) {
        setTab((prev) => (prev === "edit" ? "split" : prev));
      }
    };
    const syncPerm = () => {
      const loaded = loadCompanyProfileData();
      setProfile((prev) => ({
        ...prev,
        allowCustomerExport: loaded.allowCustomerExport,
      }));
    };
    window.addEventListener("solap-cloud-auth-changed", syncAuth);
    window.addEventListener("solap-compro-perm-changed", syncPerm);
    window.addEventListener("solap-cloud-hydrated", syncPerm);
    window.__SOLAP_OPEN_COMPANY_PROFILE = (dbCompany?: Record<string, any>) => {
      const loaded = loadCompanyProfileData(dbCompany);
      const adm = readCloudIsAdmin();
      setIsAdmin(adm);
      setProfile(loaded);
      setMisiText(loaded.misi.join("\n"));
      setKeunggulanText(loaded.keunggulan.join("\n"));
      setTab("split");
      setStatusMsg(null);
      setOpen(true);
      try {
        const curRates = JSON.parse(localStorage.getItem("sap_shipping_rates_v2") || "[]");
        if (!Array.isArray(curRates) || curRates.length === 0) {
          fetch("/api/public/store")
            .then((r) => (r.ok ? r.json() : null))
            .then((json) => {
              const srvRates = json?.shippingRates || json?.data?.shippingRates;
              if (Array.isArray(srvRates) && srvRates.length > 0) {
                localStorage.setItem("sap_shipping_rates_v2", JSON.stringify(srvRates));
                setLiveSyncTick((n) => n + 1);
              }
            })
            .catch(() => {});
        }
      } catch {}
    };
    return () => {
      window.removeEventListener("solap-cloud-auth-changed", syncAuth);
      window.removeEventListener("solap-compro-perm-changed", syncPerm);
      window.removeEventListener("solap-cloud-hydrated", syncPerm);
      delete window.__SOLAP_OPEN_COMPANY_PROFILE;
    };
  }, []);

  const currentProfile: CompanyProfileData = useMemo(
    () => ({
      ...profile,
      misi: misiText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
      keunggulan: keunggulanText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
    }),
    [profile, misiText, keunggulanText]
  );

  const canExport = isAdmin || Boolean(currentProfile.allowCustomerExport);

  useEffect(() => {
    if (!open || canExport) return;
    const blockKeys = (e: KeyboardEvent) => {
      const k = (e.key || "").toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === "p" || k === "s")) {
        e.preventDefault();
        setStatusMsg({
          type: "err",
          text: "Cetak & unduh Company Profile hanya tersedia untuk Admin / CEO atau dengan izin Admin.",
        });
      }
    };
    window.addEventListener("keydown", blockKeys, true);
    return () => window.removeEventListener("keydown", blockKeys, true);
  }, [open, canExport]);

  if (!open) return null;

  function handlePrint() {
    if (!canExport) {
      setStatusMsg({
        type: "err",
        text: "Akses cetak dikunci. Hanya Admin / CEO atau pelanggan dengan izin Admin yang dapat mencetak.",
      });
      return;
    }
    triggerIframePrint(buildCompanyProfileHtml(currentProfile, { viewOnly: false }));
  }

  async function handleDownloadPdf() {
    if (!canExport) {
      setStatusMsg({
        type: "err",
        text: "Akses unduh dikunci. Hanya Admin / CEO atau pelanggan dengan izin Admin yang dapat mengunduh PDF.",
      });
      return;
    }
    setDownloading(true);
    setStatusMsg(null);
    try {
      const fileName = await downloadCompanyProfilePdf(currentProfile);
      setStatusMsg({
        type: "ok",
        text: `Company Profile PDF berhasil diunduh: ${fileName}`,
      });
    } catch (err: any) {
      setStatusMsg({
        type: "err",
        text: err?.message || "Gagal membuat file PDF Company Profile.",
      });
    } finally {
      setDownloading(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin || !readCloudIsAdmin()) {
      setStatusMsg({
        type: "err",
        text: "Hanya Admin / CEO resmi yang dapat mengubah Company Profile.",
      });
      setTab("split");
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await saveCompanyProfileSynced(currentProfile);
      setStatusMsg({
        type: "ok",
        text:
          res.serverSynced || res.cloudSynced
            ? "Profil perusahaan disimpan & disinkronkan ke Website dan Cloud Firestore!"
            : "Profil perusahaan tersimpan di perangkat & siap diunduh sebagai PDF.",
      });
      setTab("preview");
    } catch (err: any) {
      setStatusMsg({
        type: "err",
        text: err?.message || "Gagal menyimpan profil perusahaan.",
      });
    } finally {
      setSaving(false);
    }
  }

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "8px 10px",
    borderRadius: 9,
    border: "1px solid #cbd5e1",
    fontSize: 12.5,
    color: "#0f172a",
    background: "#ffffff",
    boxSizing: "border-box",
  };
  const labelStyle: React.CSSProperties = {
    display: "block",
    fontSize: 11,
    fontWeight: 700,
    color: "#334155",
    marginBottom: 4,
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100000,
        background: "rgba(15, 23, 42, 0.76)",
        backdropFilter: "blur(3px)",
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
        className="solap-compro-modal-box"
        style={{
          maxWidth: tab === "split" ? 1540 : 1000,
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "13px 18px",
            background: "linear-gradient(135deg, #072947 0%, #0b5d94 100%)",
            color: "#ffffff",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <Building2 size={20} color="#fde68a" />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 800 }}>Company Profile Resmi SOLAP (PDF)</div>
              <div style={{ fontSize: 11.5, color: "#cbd5e1", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {currentProfile.nama} · {isAdmin ? "Mode Admin (Edit, Cetak & Unduh)" : canExport ? "Mode Izin Admin (Lihat, Cetak & Unduh)" : "Mode Lihat Saja · Cetak & Unduh Dikunci"}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Tutup"
            style={{
              background: "rgba(255,255,255,0.16)",
              color: "#ffffff",
              border: 0,
              borderRadius: 8,
              width: 34,
              height: 34,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Toolbar */}
        <div
          style={{
            padding: "10px 18px",
            background: "#f8fafc",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => setTab("split")}
              className={`solap-tab-btn ${tab === "split" ? "active-accent" : ""}`}
            >
              <Columns size={14} />
              Berdampingan (PDF + Video)
            </button>
            <button
              type="button"
              onClick={() => setTab("preview")}
              className={`solap-tab-btn ${tab === "preview" ? "active" : ""}`}
            >
              <Eye size={14} />
              Preview Dokumen (PDF)
            </button>
            <button
              type="button"
              onClick={() => setTab("demo")}
              className={`solap-tab-btn ${tab === "demo" ? "active" : ""}`}
            >
              <Play size={14} />
              Video Demo Interaktif
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setTab("edit")}
                className={`solap-tab-btn ${tab === "edit" ? "active" : ""}`}
              >
                <Edit3 size={14} />
                Edit Data Profil &amp; Legalitas
              </button>
            )}
          </div>

          {canExport ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={handlePrint}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "8px 14px",
                  borderRadius: 9,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#072947",
                }}
              >
                <Printer size={14} />
                Cetak A4
              </button>
              <button
                type="button"
                disabled={downloading}
                onClick={handleDownloadPdf}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "8px 16px",
                  borderRadius: 9,
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: downloading ? "wait" : "pointer",
                  border: 0,
                  background: "linear-gradient(180deg, #f59e0b 0%, #d97706 100%)",
                  color: "#ffffff",
                  boxShadow: "0 4px 12px rgba(217, 119, 6, 0.28)",
                }}
              >
                <Download size={15} />
                {downloading ? "Membuat PDF..." : "Unduh Company Profile (.PDF)"}
              </button>
            </div>
          ) : (
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 12px",
                borderRadius: 8,
                fontSize: 11.5,
                fontWeight: 700,
                background: "#f1f5f9",
                border: "1px solid #cbd5e1",
                color: "#475569",
              }}
            >
              <Lock size={13} />
              Lihat Saja · Cetak &amp; Unduh Khusus Admin
            </div>
          )}
        </div>

        {statusMsg && (
          <div
            style={{
              margin: "10px 18px 0",
              padding: "8px 12px",
              borderRadius: 9,
              fontSize: 12,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: 7,
              background: statusMsg.type === "ok" ? "#ecfdf5" : "#fef2f2",
              border: `1px solid ${statusMsg.type === "ok" ? "#a7f3d0" : "#fecaca"}`,
              color: statusMsg.type === "ok" ? "#065f46" : "#991b1b",
            }}
          >
            <CheckCircle2 size={15} />
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Body */}
        <div style={{ flex: 1, overflow: "auto", padding: 14, background: "#eef3f8" }}>
          {tab === "split" ? (
            <div className="solap-split-grid">
              {/* Left Column: PDF Preview */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  background: "#ffffff",
                  borderRadius: 14,
                  overflow: "hidden",
                  border: "1px solid #cbd5e1",
                  boxShadow: "0 4px 14px rgba(0,0,0,0.06)",
                  height: "100%",
                  minHeight: 0,
                  minWidth: 0,
                }}
              >
                <div
                  style={{
                    padding: "9px 14px",
                    background: "linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%)",
                    borderBottom: "1px solid #e2e8f0",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    fontSize: 12,
                    fontWeight: 700,
                    color: "#0f172a",
                    flexShrink: 0,
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
                    <Eye size={14} color="#0b5d94" />
                    Dokumen A4 Company Profile Resmi
                  </span>
                  <span style={{ fontSize: 11, color: "#64748b", fontWeight: 600, whiteSpace: "nowrap" }}>
                    5 Halaman A4 · {canExport ? "Admin" : "Lihat Saja"}
                  </span>
                </div>
                <div style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
                  <CompanyProfilePreview profile={currentProfile} viewOnly={!canExport} />
                </div>
              </div>

              {/* Right Column: Interactive Video Demo Walkthrough Player */}
              <div style={{ height: "100%", minHeight: 0, minWidth: 0, overflow: "hidden", borderRadius: 14 }}>
                <SolapVideoDemoPlayer compact={true} onOpenPdf={() => setTab("preview")} />
              </div>
            </div>
          ) : tab === "preview" ? (
            <div style={{ background: "#ffffff", borderRadius: 14, overflow: "hidden", border: "1px solid #cbd5e1", height: "74vh", boxShadow: "0 6px 18px rgba(7, 41, 71, 0.08)" }}>
              <CompanyProfilePreview profile={currentProfile} viewOnly={!canExport} />
            </div>
          ) : tab === "demo" ? (
            <div style={{ height: "74vh", borderRadius: 14, overflow: "hidden", boxShadow: "0 6px 18px rgba(7, 41, 71, 0.12)" }}>
              <SolapVideoDemoPlayer compact={false} onOpenPdf={() => setTab("preview")} />
            </div>
          ) : tab === "edit" && isAdmin ? (
            <form
              onSubmit={handleSaveProfile}
              style={{
                background: "#ffffff",
                borderRadius: 12,
                border: "1px solid #cbd5e1",
                padding: 16,
                display: "grid",
                gap: 12,
              }}
            >
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
                <div>
                  <label style={labelStyle}>Nama Perusahaan</label>
                  <input
                    required
                    style={inputStyle}
                    value={profile.nama}
                    onChange={(e) => setProfile({ ...profile, nama: e.target.value })}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Slogan / Tagline</label>
                  <input
                    style={inputStyle}
                    value={profile.tagline}
                    onChange={(e) => setProfile({ ...profile, tagline: e.target.value })}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Pimpinan / CEO</label>
                  <input
                    style={inputStyle}
                    value={profile.pimpinan}
                    onChange={(e) => setProfile({ ...profile, pimpinan: e.target.value })}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Legalitas / NIB / NPWP</label>
                  <input
                    style={inputStyle}
                    value={profile.legalitas}
                    onChange={(e) => setProfile({ ...profile, legalitas: e.target.value })}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Tahun Berdiri</label>
                  <input
                    style={inputStyle}
                    value={profile.tahunBerdiri}
                    onChange={(e) => setProfile({ ...profile, tahunBerdiri: e.target.value })}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Website Resmi</label>
                  <input
                    style={inputStyle}
                    value={profile.website}
                    onChange={(e) => setProfile({ ...profile, website: e.target.value })}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Telepon / HP Resmi</label>
                  <input
                    style={inputStyle}
                    value={profile.hp}
                    onChange={(e) => setProfile({ ...profile, hp: e.target.value })}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Nomor WhatsApp (62...)</label>
                  <input
                    style={inputStyle}
                    value={profile.wa}
                    onChange={(e) => setProfile({ ...profile, wa: e.target.value })}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Email Resmi</label>
                  <input
                    style={inputStyle}
                    value={profile.email}
                    onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Rekening Bank Resmi</label>
                  <input
                    style={inputStyle}
                    value={profile.bank}
                    onChange={(e) => setProfile({ ...profile, bank: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10 }}>
                <div>
                  <label style={labelStyle}>Alamat Kantor Pusat</label>
                  <input
                    style={inputStyle}
                    value={profile.alamat}
                    onChange={(e) => setProfile({ ...profile, alamat: e.target.value })}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Hub Operasional Utama</label>
                  <input
                    style={inputStyle}
                    value={profile.hubOperasional}
                    onChange={(e) => setProfile({ ...profile, hubOperasional: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label style={labelStyle}>Bidang Usaha</label>
                <input
                  style={inputStyle}
                  value={profile.bidangUsaha}
                  onChange={(e) => setProfile({ ...profile, bidangUsaha: e.target.value })}
                />
              </div>

              <div>
                <label style={labelStyle}>Tentang Perusahaan (Ringkasan Eksekutif)</label>
                <textarea
                  rows={3}
                  style={inputStyle}
                  value={profile.tentangKami}
                  onChange={(e) => setProfile({ ...profile, tentangKami: e.target.value })}
                />
              </div>

              <div>
                <label style={labelStyle}>Visi Perusahaan</label>
                <textarea
                  rows={2}
                  style={inputStyle}
                  value={profile.visi}
                  onChange={(e) => setProfile({ ...profile, visi: e.target.value })}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10 }}>
                <div>
                  <label style={labelStyle}>Misi Perusahaan (1 poin per baris)</label>
                  <textarea
                    rows={4}
                    style={inputStyle}
                    value={misiText}
                    onChange={(e) => setMisiText(e.target.value)}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Keunggulan Utama (1 poin per baris)</label>
                  <textarea
                    rows={4}
                    style={inputStyle}
                    value={keunggulanText}
                    onChange={(e) => setKeunggulanText(e.target.value)}
                  />
                </div>
              </div>

              <label
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 10,
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid #cbd5e1",
                  background: "#f8fafc",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={Boolean(profile.allowCustomerExport)}
                  onChange={(e) =>
                    setProfile({ ...profile, allowCustomerExport: e.target.checked })
                  }
                  style={{ marginTop: 2, width: 16, height: 16 }}
                />
                <span>
                  <span style={{ display: "block", fontSize: 12.5, fontWeight: 800, color: "#0f172a" }}>
                    Izinkan Pelanggan Cetak &amp; Unduh PDF
                  </span>
                  <span style={{ display: "block", fontSize: 11, color: "#64748b", marginTop: 2 }}>
                    Default nonaktif. Jika mati, tombol Cetak dan Unduh disembunyikan untuk pelanggan dan hanya Admin/CEO yang memiliki akses.
                  </span>
                </span>
              </label>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="submit"
                  disabled={saving}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "9px 16px",
                    borderRadius: 9,
                    border: 0,
                    background: "linear-gradient(180deg, #0e6fb3 0%, #094f82 100%)",
                    color: "#ffffff",
                    fontSize: 12.5,
                    fontWeight: 800,
                    cursor: saving ? "wait" : "pointer",
                  }}
                >
                  <Save size={14} />
                  {saving ? "Menyimpan..." : "Simpan & Sinkron Profil ke Website + Cloud"}
                </button>
              </div>
            </form>
          ) : null}
        </div>
      </div>
    </div>
  );
}
