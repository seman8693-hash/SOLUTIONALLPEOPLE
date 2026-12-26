import React from "react";
import {
  collectFleetRows,
  collectRouteRateRows,
  collectShowcaseLists,
  type CompanyProfileData,
} from "./company-profile-pdf";

interface CompanyProfilePreviewProps {
  profile: CompanyProfileData;
  viewOnly?: boolean;
}

export function CompanyProfilePreview({
  profile,
  viewOnly = false,
}: CompanyProfilePreviewProps) {
  const fleets = collectFleetRows();
  const rates = collectRouteRateRows();
  const showcase = collectShowcaseLists();
  const todayStr = new Date().toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  const blockAction = (e: React.SyntheticEvent) => {
    if (viewOnly) e.preventDefault();
  };

  return (
    <div
      className={viewOnly ? "solap-compro-viewonly" : ""}
      onContextMenu={blockAction}
      onCopy={blockAction}
      onCut={blockAction}
      onDragStart={blockAction}
      style={{
        position: "relative",
        height: "100%",
        overflowY: "auto",
        overflowX: "hidden",
        padding: 14,
        background: "#e8eff6",
        color: "#0f172a",
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        fontSize: 12,
        lineHeight: 1.5,
        letterSpacing: "normal",
        wordSpacing: "normal",
        userSelect: viewOnly ? "none" : "text",
        WebkitUserSelect: viewOnly ? "none" : "text",
        boxSizing: "border-box",
      }}
    >
      {viewOnly && (
        <div
          aria-hidden="true"
          style={{
            position: "sticky",
            top: 0,
            zIndex: 12,
            marginBottom: 10,
            padding: "6px 12px",
            borderRadius: 9,
            background: "rgba(7, 41, 71, 0.92)",
            color: "#fde68a",
            fontSize: 11,
            fontWeight: 700,
            textAlign: "center",
            boxShadow: "0 4px 12px rgba(7, 41, 71, 0.2)",
            pointerEvents: "none",
          }}
        >
          Mode Lihat Saja • Cetak &amp; Unduh Khusus Admin / CEO
        </div>
      )}

      {/* ==================== PAGE 1: COVER ==================== */}
      <section
        style={{
          position: "relative",
          overflow: "hidden",
          borderRadius: 20,
          padding: "22px 20px 18px",
          marginBottom: 14,
          color: "#ffffff",
          background:
            "radial-gradient(380px 260px at 8% 0%, rgba(42, 156, 222, 0.72), transparent 68%), radial-gradient(320px 220px at 96% 8%, rgba(4, 62, 108, 0.56), transparent 68%), linear-gradient(155deg, #0d68a5 0%, #094a7a 52%, #052e52 100%)",
          border: "1px solid rgba(186, 224, 248, 0.4)",
          boxShadow: "0 14px 30px -12px rgba(2, 24, 46, 0.55)",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 14,
          }}
        >
          <div style={{ flex: "1 1 240px", minWidth: 0 }}>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                background: "rgba(16, 185, 129, 0.22)",
                color: "#6ee7b7",
                border: "1px solid rgba(52, 211, 153, 0.4)",
                fontWeight: 800,
                fontSize: 9.5,
                padding: "3px 10px",
                borderRadius: 99,
                letterSpacing: "0.05em",
                textTransform: "uppercase",
                marginBottom: 8,
              }}
            >
              Company Profile Resmi • Solusi Cargo Nasional 2026
            </div>
            <h3
              style={{
                margin: 0,
                fontSize: 22,
                fontWeight: 900,
                lineHeight: 1.15,
                color: "#ffffff",
              }}
            >
              One Solution, For Everyone
            </h3>
            <div
              style={{
                marginTop: 5,
                fontSize: 13,
                fontWeight: 800,
                color: "#fde68a",
              }}
            >
              {profile.nama}
            </div>
            <div
              style={{
                margin: "3px 0 10px",
                fontSize: 11,
                color: "rgba(226, 242, 255, 0.94)",
              }}
            >
              {profile.bidangUsaha}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              <span
                style={{
                  padding: "4px 10px",
                  borderRadius: 8,
                  fontSize: 10,
                  fontWeight: 700,
                  background: "rgba(255, 255, 255, 0.14)",
                  color: "#ffffff",
                }}
              >
                Armada Darat, Kapal Laut &amp; Pesawat
              </span>
              <span
                style={{
                  padding: "4px 10px",
                  borderRadius: 8,
                  fontSize: 10,
                  fontWeight: 800,
                  background: "#fbbf24",
                  color: "#071e36",
                }}
              >
                LTL Eceran &amp; Charter FTL
              </span>
            </div>
          </div>

          <div
            style={{
              flexShrink: 0,
              width: 118,
              padding: "10px 10px 9px",
              borderRadius: 18,
              background: "linear-gradient(180deg, #ffffff 0%, #f1f6fb 80%, #e1edf7 100%)",
              border: "1px solid rgba(255, 255, 255, 0.96)",
              boxShadow: "0 5px 0 #8cb2cf, 0 12px 24px -8px rgba(2, 22, 44, 0.55)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              textAlign: "center",
              gap: 3,
            }}
          >
            <div
              style={{
                width: 68,
                height: 68,
                borderRadius: 14,
                overflow: "hidden",
                background: "#ffffff",
              }}
            >
              <img
                src="/assets/solap_emblem_1797612779851-DkB2JRb9.jpg"
                alt="Logo Resmi Solution All People (SOLAP)"
                draggable={!viewOnly}
                referrerPolicy="no-referrer"
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "50% 28%",
                  transform: "scale(1.25)",
                  display: "block",
                }}
              />
            </div>
            <span
              style={{
                fontSize: 14,
                fontWeight: 900,
                color: "#071e36",
                lineHeight: 1.05,
                textTransform: "lowercase",
              }}
            >
              solap
            </span>
            <span
              style={{
                fontSize: 7.5,
                fontWeight: 800,
                color: "#0b5d94",
                textTransform: "uppercase",
                whiteSpace: "nowrap",
              }}
            >
              Solution All People
            </span>
          </div>
        </div>

        {/* Cover Multi-Moda Banner */}
        <div
          style={{
            marginTop: 14,
            borderRadius: 14,
            overflow: "hidden",
            background: "#ffffff",
            padding: 3,
            boxShadow: "0 5px 0 #8cb2cf, 0 12px 24px -8px rgba(2, 22, 44, 0.5)",
          }}
        >
          <div style={{ position: "relative", borderRadius: 11, overflow: "hidden", background: "#052e52" }}>
            <img
              src="/assets/solap_multimodal_cover_1798284131472.jpg"
              alt="Armada Truk Cargo, Kapal Kontainer dan Pesawat Kargo SOLAP"
              draggable={!viewOnly}
              referrerPolicy="no-referrer"
              style={{ width: "100%", aspectRatio: "16 / 9", objectFit: "cover", display: "block" }}
            />
            <div
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: 0,
                padding: "7px 10px",
                background: "linear-gradient(180deg, rgba(4, 24, 46, 0.72) 0%, rgba(3, 19, 38, 0.94) 100%)",
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                gap: 6,
                color: "#ffffff",
              }}
            >
              <div>
                <div style={{ fontSize: 9, fontWeight: 900, display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 6, height: 6, borderRadius: 99, background: "#34d399", display: "inline-block" }} />
                  ARMADA DARAT
                </div>
                <div style={{ fontSize: 8, color: "#bae6fd" }}>Blind Van s/d Wingbox</div>
              </div>
              <div>
                <div style={{ fontSize: 9, fontWeight: 900, display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 6, height: 6, borderRadius: 99, background: "#38bdf8", display: "inline-block" }} />
                  KAPAL LAUT
                </div>
                <div style={{ fontSize: 8, color: "#bae6fd" }}>LCL &amp; Kontainer</div>
              </div>
              <div>
                <div style={{ fontSize: 9, fontWeight: 900, display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 6, height: 6, borderRadius: 99, background: "#fbbf24", display: "inline-block" }} />
                  PESAWAT UDARA
                </div>
                <div style={{ fontSize: 8, color: "#bae6fd" }}>Express Air Cargo</div>
              </div>
            </div>
          </div>
        </div>

        {/* 4 Highlight Cards */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 8,
            marginTop: 12,
          }}
        >
          {[
            { pill: "MODA DARAT", color: "#10b981", txt: "#fff", title: "Armada LTL & FTL", desc: "Blind Van, CDE, CDD, Fuso hingga Wingbox 54 m³." },
            { pill: "KAPAL LAUT", color: "#0b5d94", txt: "#fff", title: "Cargo Antar Pulau", desc: "LCL & kontainer terjadwal Sumatera–Papua." },
            { pill: "PESAWAT UDARA", color: "#f59e0b", txt: "#071e36", title: "Express Air Cargo", desc: "Prioritas cepat lintas bandara via hub CGK." },
            { pill: "STANDAR PRO", color: "#ea580c", txt: "#fff", title: "Packing & POD", desc: "5 standar packing industri & tracking 8-tahap." },
          ].map((c) => (
            <div
              key={c.pill}
              style={{
                background: "linear-gradient(180deg, #ffffff 0%, #f3f8fc 82%, #e6f0f8 100%)",
                borderRadius: 12,
                padding: "9px 10px",
                color: "#0b2d4d",
                boxShadow: "0 3px 0 #8cb2cf",
              }}
            >
              <span
                style={{
                  display: "inline-block",
                  background: c.color,
                  color: c.txt,
                  fontWeight: 900,
                  fontSize: 8,
                  padding: "2px 7px",
                  borderRadius: 99,
                  marginBottom: 4,
                }}
              >
                {c.pill}
              </span>
              <div style={{ fontWeight: 900, fontSize: 11, color: "#072947" }}>{c.title}</div>
              <div style={{ fontSize: 9.5, color: "#334155", marginTop: 2 }}>{c.desc}</div>
            </div>
          ))}
        </div>

        <div
          style={{
            marginTop: 12,
            padding: "10px 12px",
            borderRadius: 12,
            background: "rgba(3, 25, 48, 0.85)",
            border: "1px solid rgba(120, 188, 232, 0.35)",
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            gap: 8,
            fontSize: 10,
            color: "#e0f2fe",
          }}
        >
          <div>
            <div><strong>Hub:</strong> {profile.hubOperasional}</div>
            <div><strong>WA:</strong> {profile.hp} • {profile.website}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ color: "#fde68a", fontWeight: 800 }}>{profile.legalitas}</div>
            <div>Berdiri {profile.tahunBerdiri} • {profile.pimpinan}</div>
          </div>
        </div>
      </section>

      {/* ==================== PAGE 2: TENTANG & VISI MISI ==================== */}
      <article style={pageCardStyle}>
        <div style={bannerWrapStyle}>
          <img
            src="/assets/solap_section_about_1798285098827.jpg"
            alt="Tentang Perusahaan SOLAP"
            draggable={!viewOnly}
            referrerPolicy="no-referrer"
            style={{ width: "100%", height: 130, objectFit: "cover", display: "block" }}
          />
        </div>
        <div style={pageBadgeStyle}>Halaman 2 / 5</div>
        <h4 style={secTitleStyle}>1. Tentang Perusahaan</h4>
        <p style={{ margin: "0 0 10px", fontSize: 11.5, color: "#1e293b" }}>{profile.tentangKami}</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 7, marginBottom: 12 }}>
          {[
            ["MODA PENGIRIMAN", "Darat • Laut • Udara"],
            ["SKALA MUATAN", "LTL Eceran & FTL"],
            ["STANDAR PACKING", "5 Jenis + Kayu"],
            ["TRACKING DIGITAL", "8-Tahap & Foto POD"],
          ].map(([lbl, val]) => (
            <div
              key={lbl}
              style={{
                background: "#f4f8fc",
                border: "1px solid #cbd5e1",
                borderRadius: 9,
                padding: "7px 9px",
              }}
            >
              <div style={{ fontSize: 8.5, fontWeight: 800, color: "#0b5d94" }}>{lbl}</div>
              <div style={{ fontSize: 11, fontWeight: 800, color: "#072947", marginTop: 1 }}>{val}</div>
            </div>
          ))}
        </div>

        <h4 style={secTitleStyle}>2. Visi &amp; Misi</h4>
        <div
          style={{
            background: "#eff6ff",
            border: "1px solid #93c5fd",
            borderRadius: 9,
            padding: "9px 11px",
            marginBottom: 8,
            fontSize: 11.5,
          }}
        >
          <strong style={{ color: "#0b5d94" }}>VISI:</strong> {profile.visi}
        </div>
        <div
          style={{
            background: "#f8fafc",
            border: "1px solid #cbd5e1",
            borderRadius: 9,
            padding: "9px 11px",
            fontSize: 11,
          }}
        >
          <strong style={{ color: "#0b5d94" }}>MISI:</strong>
          <ol style={{ margin: "4px 0 0 18px", padding: 0 }}>
            {profile.misi.map((m, i) => (
              <li key={i} style={{ margin: "2px 0" }}>
                {m}
              </li>
            ))}
          </ol>
        </div>
      </article>

      {/* ==================== PAGE 3: LAYANAN & ARMADA FTL ==================== */}
      <article style={pageCardStyle}>
        <div style={bannerWrapStyle}>
          <img
            src="/assets/solap_section_fleet_1798285098912.jpg"
            alt="Armada FTL SOLAP"
            draggable={!viewOnly}
            referrerPolicy="no-referrer"
            style={{ width: "100%", height: 130, objectFit: "cover", display: "block" }}
          />
        </div>
        <div style={pageBadgeStyle}>Halaman 3 / 5</div>
        <h4 style={secTitleStyle}>3. Layanan Utama &amp; Standar Packing</h4>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8, marginBottom: 12 }}>
          <div style={infoBoxStyle}>
            <strong style={{ color: "#072947" }}>Cargo LTL &amp; Charter FTL</strong>
            <div style={{ fontSize: 10.5, color: "#334155", marginTop: 3 }}>
              Pengiriman reguler Darat, Laut, Udara serta sewa truk penuh (Blind Van s/d Wingbox 54 m³) ke seluruh Indonesia.
            </div>
          </div>
          <div style={infoBoxStyle}>
            <strong style={{ color: "#072947" }}>Pindahan, Packing &amp; Safety K3</strong>
            <div style={{ fontSize: 10.5, color: "#334155", marginTop: 3 }}>
              Jasa pindahan rumah/kantor, packing Kardus/Bubble/Kayu (P+L+T)÷3/Stretch/Pallet, dan pengadaan K3.
            </div>
          </div>
        </div>

        <h4 style={secTitleStyle}>4. Spesifikasi Armada FTL</h4>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 10.5 }}>
            <thead>
              <tr>
                <th style={thStyle}>Armada</th>
                <th style={thStyle}>Dimensi</th>
                <th style={thStyle}>Vol</th>
                <th style={thStyle}>Maks</th>
                <th style={thStyle}>Cakupan</th>
              </tr>
            </thead>
            <tbody>
              {fleets.map((f, i) => (
                <tr key={f.nama + i} style={{ background: i % 2 === 1 ? "#f8fafc" : "#ffffff" }}>
                  <td style={tdStyle}><strong>{f.nama}</strong></td>
                  <td style={tdStyle}>{f.dimensi}</td>
                  <td style={tdStyle}>{f.kapasitasM3}</td>
                  <td style={tdStyle}>{f.kapasitasKg}</td>
                  <td style={tdStyle}>{f.cakupan}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>

      {/* ==================== PAGE 4: RUTE, TARIF & KEUNGGULAN ==================== */}
      <article style={pageCardStyle}>
        <div style={bannerWrapStyle}>
          <img
            src="/assets/solap_section_routes_1798285100807.jpg"
            alt="Jaringan Rute SOLAP"
            draggable={!viewOnly}
            referrerPolicy="no-referrer"
            style={{ width: "100%", height: 130, objectFit: "cover", display: "block" }}
          />
        </div>
        <div style={pageBadgeStyle}>Halaman 4 / 5</div>
        <h4 style={secTitleStyle}>5. Jaringan Rute, Tarif Layanan &amp; Keunggulan</h4>
        <div style={{ overflowX: "auto", marginBottom: 10 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 10.5 }}>
            <thead>
              <tr>
                <th style={thStyle}>Asal / Hub</th>
                <th style={thStyle}>Tujuan</th>
                <th style={thStyle}>Moda</th>
                <th style={thStyle}>Tarif</th>
                <th style={thStyle}>Lead Time</th>
              </tr>
            </thead>
            <tbody>
              {rates.map((r, i) => (
                <tr key={r.tujuan + i} style={{ background: i % 2 === 1 ? "#f8fafc" : "#ffffff" }}>
                  <td style={tdStyle}>{r.asal}</td>
                  <td style={tdStyle}><strong>{r.tujuan}</strong></td>
                  <td style={tdStyle}>{r.moda}</td>
                  <td style={tdStyle}><strong>{r.harga}</strong></td>
                  <td style={tdStyle}>{r.leadTime}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={infoBoxStyle}>
          <strong style={{ color: "#072947" }}>Keunggulan Operasional:</strong>
          <ul style={{ margin: "4px 0 0 18px", padding: 0, fontSize: 10.5, color: "#334155" }}>
            {profile.keunggulan.map((k, i) => (
              <li key={i} style={{ margin: "2px 0" }}>
                {k}
              </li>
            ))}
          </ul>
          {showcase.partners.length > 0 && (
            <div style={{ marginTop: 6, fontSize: 10.5 }}>
              <strong>Mitra Pengiriman:</strong> {showcase.partners.join(", ")}
            </div>
          )}
          {showcase.clients.length > 0 && (
            <div style={{ marginTop: 3, fontSize: 10.5 }}>
              <strong>Klien:</strong> {showcase.clients.join(", ")}
            </div>
          )}
        </div>
      </article>

      {/* ==================== PAGE 5: APRESIASI & KONTAK RESMI ==================== */}
      <article style={{ ...pageCardStyle, marginBottom: 4 }}>
        <div style={bannerWrapStyle}>
          <img
            src="/assets/solap_page8_thanks_1798285320809.jpg"
            alt="Kemitraan dan Apresiasi Solution All People (SOLAP)"
            draggable={!viewOnly}
            referrerPolicy="no-referrer"
            style={{ width: "100%", height: 155, objectFit: "cover", display: "block" }}
          />
        </div>
        <div style={pageBadgeStyle}>Halaman 5 / 5</div>
        <div style={{ textAlign: "center", marginBottom: 12 }}>
          <div style={{ fontSize: 16, fontWeight: 900, color: "#072947", marginBottom: 4 }}>
            Terima Kasih Atas Kepercayaan Anda
          </div>
          <p style={{ margin: "0 auto", maxWidth: 460, color: "#475569", fontSize: 11 }}>
            Solution All People (SOLAP) siap menjadi mitra pengiriman logistik cargo darat, kapal laut, udara, charter armada FTL, packing standar industri, dan pengadaan perlengkapan K3 untuk bisnis maupun perorangan di seluruh Indonesia.
          </p>
        </div>

        <div
          style={{
            background: "#072947",
            color: "#ffffff",
            borderRadius: 12,
            padding: "13px 14px",
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            gap: 12,
            fontSize: 10.5,
            lineHeight: 1.55,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 900, color: "#fde68a", fontSize: 11.5, marginBottom: 4 }}>
              KONTAK RESMI &amp; REKENING PERUSAHAAN
            </div>
            <div><strong>Alamat:</strong> {profile.alamat}</div>
            <div><strong>Hub Ops:</strong> {profile.hubOperasional}</div>
            <div><strong>Telp / WA:</strong> {profile.hp} ({profile.wa})</div>
            <div><strong>Email:</strong> {profile.email}</div>
            <div><strong>Website:</strong> {profile.website}</div>
            <div><strong>Rekening:</strong> {profile.bank}</div>
          </div>
          <div style={{ textAlign: "right", minWidth: 140, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
            <div style={{ fontSize: 9.5, color: "#cbd5e1" }}>Diterbitkan: {todayStr}</div>
            <div style={{ borderTop: "1px solid #94a3b8", paddingTop: 4, marginTop: 28, fontWeight: 800, color: "#fde68a" }}>
              {profile.pimpinan}
            </div>
            <div style={{ fontSize: 9.5, color: "#e2e8f0" }}>{profile.nama}</div>
          </div>
        </div>
      </article>
    </div>
  );
}

const pageCardStyle: React.CSSProperties = {
  background: "#ffffff",
  border: "1px solid #cbd5e1",
  borderRadius: 14,
  padding: 14,
  marginBottom: 14,
  boxShadow: "0 4px 14px rgba(7, 41, 71, 0.06)",
};

const bannerWrapStyle: React.CSSProperties = {
  borderRadius: 12,
  overflow: "hidden",
  marginBottom: 10,
  boxShadow: "0 4px 12px rgba(2, 22, 44, 0.16)",
};

const pageBadgeStyle: React.CSSProperties = {
  fontSize: 9.5,
  fontWeight: 800,
  color: "#0b5d94",
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  marginBottom: 2,
};

const secTitleStyle: React.CSSProperties = {
  fontSize: 12.5,
  fontWeight: 900,
  color: "#072947",
  borderBottom: "2px solid #0b5d94",
  paddingBottom: 3,
  margin: "8px 0 8px",
  textTransform: "uppercase",
};

const infoBoxStyle: React.CSSProperties = {
  background: "#f8fafc",
  border: "1px solid #cbd5e1",
  borderRadius: 9,
  padding: "9px 11px",
};

const thStyle: React.CSSProperties = {
  background: "#072947",
  color: "#ffffff",
  textAlign: "left",
  padding: "5px 6px",
  fontWeight: 700,
};

const tdStyle: React.CSSProperties = {
  borderBottom: "1px solid #e2e8f0",
  padding: "5px 6px",
  color: "#1e293b",
};
