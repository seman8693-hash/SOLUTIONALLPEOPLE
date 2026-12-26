import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Building2,
  Mail,
  MapPin,
  MessageCircle,
  Truck,
  X,
} from "lucide-react";
import { loadCompanyProfileData, type CompanyProfileData } from "./company-profile-pdf";
import { openCompanyProfileModal } from "./CompanyProfileModal";

interface FooterLinkItem {
  label: string;
  soon?: boolean;
  onClick?: () => void;
}

interface InfoModalContent {
  title: string;
  body: string;
  ctaLabel?: string;
  ctaHref?: string;
}

function isMobileShellActive(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.classList.contains("solap-mobile-shell-on");
}

function scrollToIdOrSelector(selectors: string[]) {
  for (const sel of selectors) {
    const el = sel.startsWith("#")
      ? document.getElementById(sel.slice(1))
      : document.querySelector(sel);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      return true;
    }
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
  return false;
}

const SOCIAL_LINKS = [
  { id: "ig", label: "Instagram", svg: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="2" width="20" height="20" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  )},
  { id: "x", label: "X", svg: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <path d="M18.244 2H21.5l-7.11 8.126L22.75 22h-6.55l-5.13-6.705L5.2 22H1.94l7.6-8.686L1.5 2h6.71l4.64 6.13L18.244 2zm-1.14 18h1.805L7.23 3.9H5.29L17.104 20z" />
    </svg>
  )},
  { id: "fb", label: "Facebook", svg: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
      <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
    </svg>
  )},
  { id: "yt", label: "YouTube", svg: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.2 3.6-6.2 3.6z" />
    </svg>
  )},
  { id: "in", label: "LinkedIn", svg: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
      <path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9h4v12H3V9zm7 0h3.8v1.7h.05c.53-.98 1.83-2 3.77-2 4.03 0 4.78 2.65 4.78 6.1V21h-4v-5.4c0-1.29-.02-2.95-1.8-2.95-1.8 0-2.08 1.4-2.08 2.85V21h-4V9z" />
    </svg>
  )},
  { id: "tt", label: "TikTok", svg: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
      <path d="M16.6 5.82s.51.5 0 0A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5c-1.42 0-2.6-1.16-2.6-2.6 0-1.72 1.66-3.01 3.37-2.48V9.66c-3.45-.46-6.47 2.22-6.47 5.64 0 3.33 2.76 5.7 5.69 5.7 3.14 0 5.69-2.55 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3s-1.88.09-3.24-1.48z" />
    </svg>
  )},
  { id: "th", label: "Threads", svg: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 12a7 7 0 1 0-3 5.7" />
      <path d="M16 12a4 4 0 1 1-4-4c2.5 0 4 1.5 4 4v1.5a2 2 0 0 0 4 0V12" />
    </svg>
  )},
];

export function SolapFooter() {
  const [mountNode, setMountNode] = useState<HTMLElement | null>(null);
  const [hiddenOnMobile, setHiddenOnMobile] = useState<boolean>(() => isMobileShellActive());
  const [profile, setProfile] = useState<CompanyProfileData>(() => loadCompanyProfileData());
  const [helpOpen, setHelpOpen] = useState(false);
  const [infoModal, setInfoModal] = useState<InfoModalContent | null>(null);

  useEffect(() => {
    const syncClass = () => setHiddenOnMobile(isMobileShellActive());
    const syncProfile = () => setProfile(loadCompanyProfileData());

    const observer = new MutationObserver(syncClass);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    window.addEventListener("solap-cloud-hydrated", syncProfile);
    window.addEventListener("solap-cloud-auth-changed", syncProfile);
    syncClass();

    return () => {
      observer.disconnect();
      window.removeEventListener("solap-cloud-hydrated", syncProfile);
      window.removeEventListener("solap-cloud-auth-changed", syncProfile);
    };
  }, []);

  useEffect(() => {
    const id = "solap-public-footer-mount";
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement("div");
      el.id = id;
      const comproMount = document.getElementById("solap-public-compro-mount");
      if (comproMount && comproMount.parentNode) {
        comproMount.parentNode.insertBefore(el, comproMount.nextSibling);
      } else {
        const rootEl = document.getElementById("root");
        if (rootEl && rootEl.parentNode) {
          rootEl.parentNode.insertBefore(el, rootEl.nextSibling);
        } else {
          document.body.appendChild(el);
        }
      }
    }
    setMountNode(el);
  }, []);

  if (hiddenOnMobile) return null;

  const waDigits = String(profile.wa || "6285694310979").replace(/[^\d]/g, "") || "6285694310979";
  const waHref = `https://wa.me/${waDigits}?text=${encodeURIComponent(
    "Halo CS Solution All People (SOLAP), saya ingin tanya layanan pengiriman cargo."
  )}`;

  const showSoon = (featureName: string) => {
    setInfoModal({
      title: `${featureName} — Segera Hadir (Soon)`,
      body: `Layanan ${featureName} saat ini sedang dalam tahap persiapan oleh tim Solution All People (SOLAP). Untuk kebutuhan pengiriman atau pertanyaan segera, silakan hubungi Customer Service kami.`,
      ctaLabel: "Chat WhatsApp CS",
      ctaHref: waHref,
    });
  };

  const layananItems: FooterLinkItem[] = [
    {
      label: "Pengiriman",
      onClick: () => scrollToIdOrSelector(["#solap-kalkulator-cargo", "#booking"]),
    },
    { label: "Pengiriman Internasional", soon: true },
    { label: "COD", soon: true },
    { label: "Fulfillment", soon: true },
    {
      label: "Korporasi",
      onClick: () => scrollToIdOrSelector(["#solap-public-compro-section"]),
    },
    { label: "Daftar jadi Mitra", soon: true },
    { label: "Lokasi Mitra", soon: true },
  ];

  const promoItems: FooterLinkItem[] = [
    {
      label: "Promo terbaru",
      onClick: () =>
        scrollToIdOrSelector([".solap-promo-cards", ".solap-promo-inner", "#solap-kalkulator-cargo"]),
    },
    { label: "Info Seller", soon: true },
    { label: "Info Mitra", soon: true },
  ];

  const infoItems: FooterLinkItem[] = [
    {
      label: "Dangerous Goods",
      onClick: () =>
        setInfoModal({
          title: "Ketentuan Barang Berbahaya (Dangerous Goods)",
          body: "Barang mudah terbakar, bahan peledak, cairan kimia korosif, gas bertekanan, dan material berbahaya lainnya memerlukan pengecekan serta izin khusus sebelum pengiriman. Hubungi tim CS SOLAP untuk verifikasi jenis muatan Anda.",
          ctaLabel: "Tanya CS via WhatsApp",
          ctaHref: waHref,
        }),
    },
    { label: "Karantina", soon: true },
    {
      label: "FAQ",
      onClick: () =>
        setInfoModal({
          title: "Pertanyaan Umum (FAQ) SOLAP",
          body: "SOLAP melayani pengiriman cargo Darat, Laut, Udara (LTL eceran) dan charter truk penuh (FTL Blind Van s/d Wingbox 54 m³). Tersedia 5 standar packing termasuk packing kayu dan pelacakan 8-tahap dengan bukti foto POD digital.",
          ctaLabel: "Cek Tarif & Booking",
          ctaHref: undefined,
        }),
    },
    {
      label: "Tentang kami",
      onClick: () => scrollToIdOrSelector(["#solap-public-compro-section"]),
    },
    { label: "Karir", soon: true },
    {
      label: "Notifikasi Perlambatan Layanan",
      onClick: () =>
        setInfoModal({
          title: "Informasi Operasional & Cuaca",
          body: "Seluruh rute darat, laut, dan udara SOLAP berjalan normal. Apabila terjadi kendala cuaca ekstrem, antrean pelabuhan, atau jadwal penerbangan, tim operasional kami akan menginformasikan pembaruan secara langsung kepada pelanggan.",
        }),
    },
  ];

  const renderLinkItem = (item: FooterLinkItem) => (
    <li key={item.label} style={{ margin: 0, padding: 0 }}>
      <button
        type="button"
        onClick={() => (item.soon ? showSoon(item.label) : item.onClick?.())}
        className="solap-footer-link"
      >
        <span>{item.label}</span>
        {item.soon && <span className="solap-footer-soon">Soon</span>}
      </button>
    </li>
  );

  const footerUi = (
    <>
      <footer
        id="solap-public-footer"
        className="solap-pub-footer"
        aria-label="Footer Solution All People (SOLAP)"
      >
        <div className="solap-pub-footer-inner">
          {/* Column 1: Brand + Social Icons */}
          <div className="solap-footer-brand-col">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
              <img
                src="/assets/solap_emblem_1797612779851-DkB2JRb9.jpg"
                alt="Logo Solution All People (SOLAP)"
                referrerPolicy="no-referrer"
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  objectFit: "cover",
                  objectPosition: "50% 28%",
                  border: "1px solid #cbd5e1",
                  flexShrink: 0,
                }}
              />
              <div>
                <div
                  style={{
                    fontSize: 22,
                    fontWeight: 900,
                    color: "#072947",
                    lineHeight: 1,
                    letterSpacing: "-0.02em",
                  }}
                >
                  solap
                </div>
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: 800,
                    color: "#0b5d94",
                    letterSpacing: "0.06em",
                    textTransform: "uppercase",
                    marginTop: 3,
                  }}
                >
                  Solution All People
                </div>
              </div>
            </div>

            <div className="solap-footer-socials">
              {SOCIAL_LINKS.map((soc) => (
                <button
                  key={soc.id}
                  type="button"
                  aria-label={`${soc.label} SOLAP`}
                  title={`${soc.label} SOLAP (Soon)`}
                  onClick={() => showSoon(`Akun ${soc.label} resmi SOLAP`)}
                  className="solap-footer-social-btn"
                >
                  {soc.svg}
                </button>
              ))}
            </div>
          </div>

          {/* Column 2: Layanan kami */}
          <div>
            <h3 className="solap-footer-heading">Layanan kami</h3>
            <ul className="solap-footer-list">{layananItems.map(renderLinkItem)}</ul>
          </div>

          {/* Column 3: Promo & tips */}
          <div>
            <h3 className="solap-footer-heading">Promo &amp; tips</h3>
            <ul className="solap-footer-list">{promoItems.map(renderLinkItem)}</ul>
          </div>

          {/* Column 4: Informasi lain */}
          <div>
            <h3 className="solap-footer-heading">Informasi lain</h3>
            <ul className="solap-footer-list">{infoItems.map(renderLinkItem)}</ul>
          </div>

          {/* Column 5: Kantor pusat & Customer Service */}
          <div style={{ display: "grid", gap: 18, alignContent: "start" }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
              <MapPin size={18} color="#475569" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <h3 className="solap-footer-heading" style={{ marginBottom: 4 }}>
                  Kantor pusat
                </h3>
                <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.55 }}>
                  {profile.alamat}
                </div>
                {profile.hubOperasional && (
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 3 }}>
                    Hub: {profile.hubOperasional}
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
              <Mail size={18} color="#475569" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <h3 className="solap-footer-heading" style={{ marginBottom: 4 }}>
                  Customer Service
                </h3>
                <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.6 }}>
                  <div>Email:</div>
                  <a
                    href={`mailto:${profile.email}`}
                    style={{ color: "#0b5d94", fontWeight: 600, textDecoration: "none" }}
                  >
                    {profile.email}
                  </a>
                  <div style={{ marginTop: 2 }}>
                    Telepon:{" "}
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "#0f172a", fontWeight: 600, textDecoration: "none" }}
                    >
                      {profile.hp}
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </footer>

      {/* Dark navy brand & copyright bar placed at the VERY BOTTOM of the page */}
      <div className="solap-bottom-ocean-footer" role="contentinfo" aria-label="Footer Solution All People">
        <div className="solap-bottom-ocean-inner">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12 }}>
            <img
              src="/assets/solap_emblem_1797612779851-DkB2JRb9.jpg"
              alt="Logo Solution All People"
              referrerPolicy="no-referrer"
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                objectFit: "cover",
                objectPosition: "50% 28%",
                background: "#ffffff",
                padding: 2,
                boxShadow: "0 4px 12px rgba(0,0,0,0.28)",
              }}
            />
            <div style={{ textAlign: "left" }}>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 900,
                  letterSpacing: "0.06em",
                  color: "#ffffff",
                  lineHeight: 1.15,
                  textTransform: "uppercase",
                }}
              >
                SOLUTION ALL PEOPLE
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 10,
                  fontWeight: 700,
                  letterSpacing: "0.1em",
                  color: "#cbd5e1",
                  textTransform: "uppercase",
                  marginTop: 2,
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    background: "#ef4444",
                    display: "inline-block",
                  }}
                />
                <span>BY EMAN SULAEMAN</span>
              </div>
            </div>
          </div>

          <div
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              letterSpacing: "0.09em",
              color: "#e2e8f0",
              textTransform: "uppercase",
            }}
          >
            SOLAP CARGO — PENGIRIMAN DARAT, UDARA &amp; LAUT KE SELURUH INDONESIA
          </div>

          <div
            style={{
              width: "100%",
              maxWidth: 1120,
              borderTop: "1px solid rgba(148, 163, 184, 0.28)",
              paddingTop: 18,
              fontSize: 10.5,
              letterSpacing: "0.08em",
              color: "#cbd5e1",
              textTransform: "uppercase",
            }}
          >
            <span
              style={{ userSelect: "none", cursor: "default" }}
              onClick={() => {
                const orig = document.querySelector("#root footer.solap-footer-ocean span");
                if (orig instanceof HTMLElement) orig.click();
              }}
            >
              © 2026 Solution All People. Professional Business Partner. All Rights Reserved.
            </span>
          </div>
        </div>
      </div>

      {/* Unified 3D Male CS Mascot replacing the original bottom-right orange chat FAB */}
      <div className="solap-floating-cs-wrap">
        <button
          type="button"
          className="solap-footer-cs-btn"
          onClick={() => {
            const origFab = document.querySelector("#root button.solap-fab-3d");
            if (origFab instanceof HTMLElement) {
              origFab.click();
              return;
            }
            setHelpOpen((prev) => !prev);
          }}
          aria-label="Hai, ada yang bisa dibantu? Hubungi CS SOLAP"
        >
          <span className="solap-footer-cs-dot" aria-hidden="true" />
          <span className="solap-footer-cs-img-wrap">
            <img
              src="/assets/solap_cs_male_3d_1798293934045.jpg"
              alt="Customer Service 3D Solution All People"
              referrerPolicy="no-referrer"
              className="solap-footer-cs-img"
            />
          </span>
          <span className="solap-footer-cs-bubble">
            Hai, ada yang
            <br />
            bisa dibantu?
          </span>
        </button>

        {helpOpen && (
          <div className="solap-footer-cs-popover" role="dialog" aria-label="Bantuan Cepat SOLAP">
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 8,
              }}
            >
              <strong style={{ fontSize: 13, color: "#072947" }}>Bantuan Cepat SOLAP</strong>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label="Tutup bantuan"
                style={{
                  border: 0,
                  background: "#f1f5f9",
                  borderRadius: 6,
                  width: 24,
                  height: 24,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  color: "#475569",
                }}
              >
                <X size={14} />
              </button>
            </div>
            <div style={{ display: "grid", gap: 7 }}>
              <a
                href={waHref}
                target="_blank"
                rel="noreferrer"
                className="solap-footer-popover-action primary"
              >
                <MessageCircle size={14} />
                Chat WhatsApp CS ({profile.hp})
              </a>
              <button
                type="button"
                className="solap-footer-popover-action"
                onClick={() => {
                  setHelpOpen(false);
                  scrollToIdOrSelector(["#solap-kalkulator-cargo", "#booking"]);
                }}
              >
                <Truck size={14} />
                Cek Tarif &amp; Booking Cargo
              </button>
              <button
                type="button"
                className="solap-footer-popover-action"
                onClick={() => {
                  setHelpOpen(false);
                  openCompanyProfileModal();
                }}
              >
                <Building2 size={14} />
                Lihat Company Profile &amp; Demo
              </button>
            </div>
          </div>
        )}
      </div>

      {/* In-Page Info / Soon Modal (no window.alert) */}
      {infoModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100020,
            background: "rgba(15, 23, 42, 0.55)",
            backdropFilter: "blur(3px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setInfoModal(null);
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: 440,
              background: "#ffffff",
              borderRadius: 16,
              padding: 20,
              boxShadow: "0 20px 50px rgba(7, 41, 71, 0.28)",
              fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <h4 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: "#072947" }}>
                {infoModal.title}
              </h4>
              <button
                type="button"
                aria-label="Tutup"
                onClick={() => setInfoModal(null)}
                style={{
                  border: 0,
                  background: "#f1f5f9",
                  borderRadius: 8,
                  width: 30,
                  height: 30,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  color: "#475569",
                  flexShrink: 0,
                }}
              >
                <X size={16} />
              </button>
            </div>
            <p style={{ margin: "10px 0 18px", fontSize: 13.5, lineHeight: 1.6, color: "#334155" }}>
              {infoModal.body}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                onClick={() => setInfoModal(null)}
                style={{
                  padding: "8px 14px",
                  borderRadius: 9,
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#334155",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Tutup
              </button>
              {infoModal.ctaHref ? (
                <a
                  href={infoModal.ctaHref}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    padding: "8px 15px",
                    borderRadius: 9,
                    border: 0,
                    background: "linear-gradient(180deg, #0e6fb3 0%, #094f82 100%)",
                    color: "#ffffff",
                    fontSize: 12.5,
                    fontWeight: 700,
                    textDecoration: "none",
                  }}
                >
                  {infoModal.ctaLabel || "Hubungi CS"}
                </a>
              ) : infoModal.ctaLabel ? (
                <button
                  type="button"
                  onClick={() => {
                    setInfoModal(null);
                    scrollToIdOrSelector(["#solap-kalkulator-cargo", "#booking"]);
                  }}
                  style={{
                    padding: "8px 15px",
                    borderRadius: 9,
                    border: 0,
                    background: "linear-gradient(180deg, #f59e0b 0%, #d97706 100%)",
                    color: "#071e36",
                    fontSize: 12.5,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  {infoModal.ctaLabel}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </>
  );

  return mountNode ? createPortal(footerUi, mountNode) : null;
}
