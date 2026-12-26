import React, { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Subtitles,
  Volume2,
  VolumeX,
} from "lucide-react";

export interface DemoScene {
  id: number;
  chapter: string;
  title: string;
  subtitle: string;
  image: string;
  durationSec: number;
  narration: string;
  tags: string[];
  highlight: string;
}

const DEMO_SCENES: DemoScene[] = [
  {
    id: 0,
    chapter: "BAB 01",
    title: "Multi-Moda Cargo Nasional Terpadu",
    subtitle: "Darat, Kapal Kargo Laut & Express Air Cargo",
    image: "/assets/solap_multimodal_cover_1798284131472.jpg",
    durationSec: 7,
    narration:
      "Solution All People (SOLAP) mengintegrasikan jaringan distribusi multi-moda terlengkap: konvoi truk darat, kapal kontainer antar pulau, dan pesawat udara express dengan transparansi tarif dan standar profesional.",
    tags: ["Armada Darat", "Kapal Kontainer LCL/FCL", "Air Cargo CGK"],
    highlight: "One Solution, For Everyone • Tangerang Raya ke Seluruh Indonesia",
  },
  {
    id: 1,
    chapter: "BAB 02",
    title: "Kantor Pusat & Ruang Kendali Operasional",
    subtitle: "Hub Pasar Kemis, Tangerang Raya — Banten",
    image: "/assets/solap_section_about_1798285098827.jpg",
    durationSec: 7,
    narration:
      "Beroperasi resmi dengan NIB dan perizinan korporat, pusat kendali kami memantau pergerakan koli harian, audit selisih kubikasi, serta memastikan SLA penjemputan dan pengantaran tepat waktu.",
    tags: ["Headquarters Hub", "Legalitas Korporat", "Tim Logistik Berpengalaman"],
    highlight: "Sistem Terkomputerisasi 24/7 • Responsif & Akurat",
  },
  {
    id: 2,
    chapter: "BAB 03",
    title: "Spesifikasi Armada Truk Charter (FTL)",
    subtitle: "Kapasitas 4 m³ hingga 54 m³ Wingbox 20 Ton",
    image: "/assets/solap_section_fleet_1798285098912.jpg",
    durationSec: 7,
    narration:
      "Armada siap sewa eksklusif untuk kebutuhan industri, pabrik, dan proyek: Blind Van, Pickup Bak/Box, CDE Engkel, CDD Double, Fuso, Tronton, hingga Wingbox 54 m³ dengan kalkulator m³ otomatis.",
    tags: ["Blind Van s/d Wingbox", "Kalkulator Kubikasi", "Sewa Full Truk"],
    highlight: "8 Armada Utama • Multi-Drop & Jadwal Pickup Fleksibel",
  },
  {
    id: 3,
    chapter: "BAB 04",
    title: "Standar Keamanan 5 Jenis Packing Industri",
    subtitle: "Kardus, Bubble Wrap, Kayu (P+L+T)÷3, Stretch & Pallet",
    image: "/assets/solap_multimodal_cover_1798284131472.jpg",
    durationSec: 7,
    narration:
      "Deteksi otomatis barang rentan benturan (elektronik, mesin, kaca, cairan). Rumus biaya packing kayu terbuka secara jujur sehingga calon klien mendapatkan estimasi biaya yang pasti sebelum pengiriman.",
    tags: ["Packing Kayu Rumus Terbuka", "Stretch Film & Pallet", "Zero Hidden Cost"],
    highlight: "Biaya Packing Terpisah dari Ongkir • Transparansi Penuh",
  },
  {
    id: 4,
    chapter: "BAB 05",
    title: "Alur Pelacakan 8-Tahap & POD Digital",
    subtitle: "Dokumentasi Foto/Video Terkunci dari Pickup hingga Penerima",
    image: "/assets/solap_section_routes_1798285100807.jpg",
    durationSec: 7,
    narration:
      "Setiap pengiriman melewati 8 tahapan terstruktur: Pickup dengan foto, Verifikasi koli/kg, Penerimaan gudang, Cek selisih, Transit antarkota, Gudang cabang, Antar akhir, dan Bukti Serah Terima (POD) digital.",
    tags: ["8 Tahap Berurutan", "Bukti POD Foto Digital", "Audit Log Aman"],
    highlight: "Verifikasi Real-Time • Kepercayaan Klien Terjaga",
  },
  {
    id: 5,
    chapter: "BAB 06",
    title: "Kerjasama Kemitraan & Apresiasi",
    subtitle: "Terima Kasih Telah Mempercayakan Logistik Anda pada SOLAP",
    image: "/assets/solap_page8_thanks_1798285320809.jpg",
    durationSec: 7,
    narration:
      "Terima kasih atas kepercayaan Anda. Solution All People siap menjadi mitra pengiriman logistik cargo dan pengadaan terbaik untuk bisnis, UMKM, korporasi, serta perorangan di seluruh nusantara.",
    tags: ["Kerjasama B2B & B2C", "Kontrak Rutin Perusahaan", "Dukungan Penuh"],
    highlight: "Hubungi Hotline: 0856-9431-0979 • Solution All People",
  },
];

export function SolapVideoDemoPlayer({
  compact = false,
  onOpenPdf,
}: {
  compact?: boolean;
  onOpenPdf?: () => void;
}) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [showCaptions, setShowCaptions] = useState(true);
  const [progressRatio, setProgressRatio] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [imgError, setImgError] = useState(false);
  const playerRef = useRef<HTMLDivElement>(null);

  const curScene = DEMO_SCENES[activeIdx] || DEMO_SCENES[0];
  const totalDurationSec = DEMO_SCENES.reduce((acc, s) => acc + s.durationSec, 0);

  // Reset image fallback state when scene changes
  useEffect(() => {
    setImgError(false);
  }, [curScene.image]);

  // Optional Indonesian narration via Web Speech API
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    try {
      synth.cancel();
      if (isPlaying && !isMuted) {
        const utter = new SpeechSynthesisUtterance(curScene.narration);
        utter.lang = "id-ID";
        utter.rate = 1.02;
        const voices = synth.getVoices();
        const idVoice = voices.find((v) => v.lang.toLowerCase().startsWith("id"));
        if (idVoice) utter.voice = idVoice;
        synth.speak(utter);
      }
    } catch {
      // Ignore synthesis errors in restricted iframe/browser environments
    }
    return () => {
      try {
        synth.cancel();
      } catch {
        // ignore
      }
    };
  }, [isPlaying, isMuted, curScene.id, curScene.narration]);

  // Time ticker
  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = 100;
    const stepRatio = (intervalMs / 1000) / curScene.durationSec;
    const timer = setInterval(() => {
      setProgressRatio((prev) => {
        if (prev + stepRatio >= 1) {
          // Advance to next scene
          setActiveIdx((curr) => (curr + 1) % DEMO_SCENES.length);
          return 0;
        }
        return prev + stepRatio;
      });
    }, intervalMs);

    return () => clearInterval(timer);
  }, [isPlaying, curScene.durationSec]);

  // Overall elapsed time calculation
  const elapsedBeforeSec = DEMO_SCENES.slice(0, activeIdx).reduce((acc, s) => acc + s.durationSec, 0);
  const currentElapsedSec = Math.min(totalDurationSec, elapsedBeforeSec + progressRatio * curScene.durationSec);

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const handleNext = () => {
    setActiveIdx((curr) => (curr + 1) % DEMO_SCENES.length);
    setProgressRatio(0);
  };

  const handlePrev = () => {
    setActiveIdx((curr) => (curr - 1 + DEMO_SCENES.length) % DEMO_SCENES.length);
    setProgressRatio(0);
  };

  const handleSelectScene = (idx: number) => {
    setActiveIdx(idx);
    setProgressRatio(0);
  };

  const toggleFullscreen = () => {
    if (!playerRef.current) return;
    if (!document.fullscreenElement) {
      playerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  return (
    <div
      ref={playerRef}
      style={{
        display: "flex",
        flexDirection: "column",
        background: "linear-gradient(180deg, #051a30 0%, #031222 100%)",
        borderRadius: isFullscreen ? 0 : 14,
        overflow: "hidden",
        border: "1px solid #0e3b68",
        boxShadow: "0 18px 40px rgba(0,0,0,0.45)",
        color: "#ffffff",
        height: "100%",
        minHeight: compact ? 420 : 520,
        position: "relative",
        fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
        letterSpacing: "normal",
        wordSpacing: "normal",
      }}
    >
      {/* Top Header Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 14px",
          background: "rgba(4, 20, 38, 0.85)",
          borderBottom: "1px solid rgba(14, 59, 104, 0.7)",
          backdropFilter: "blur(6px)",
          gap: 10,
          zIndex: 10,
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
          <span
            style={{
              background: "linear-gradient(180deg, #f59e0b 0%, #d97706 100%)",
              color: "#051a30",
              fontWeight: 900,
              fontSize: 9.5,
              padding: "2px 8px",
              borderRadius: 99,
              letterSpacing: "0.04em",
              flexShrink: 0,
              whiteSpace: "nowrap",
            }}
          >
            HD 1080P DEMO
          </span>
          <div style={{ minWidth: 0, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            <span style={{ fontSize: 12.5, fontWeight: 800 }}>SOLAP System Walkthrough</span>
            <span style={{ fontSize: 11, color: "#94a3b8", marginLeft: 6 }}>
              • {curScene.chapter}: {curScene.title}
            </span>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          {onOpenPdf && (
            <button
              type="button"
              onClick={onOpenPdf}
              style={{
                background: "rgba(255,255,255,0.12)",
                color: "#e2e8f0",
                border: "1px solid rgba(255,255,255,0.2)",
                borderRadius: 7,
                padding: "4px 9px",
                fontSize: 11,
                fontWeight: 700,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              Lihat Profil
            </button>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Fullscreen"
            style={{
              background: "transparent",
              color: "#cbd5e1",
              border: 0,
              padding: 4,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
            }}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>

      {/* Main Screen (Stage) */}
      <div
        style={{
          flex: 1,
          position: "relative",
          overflow: "hidden",
          background: "#020b14",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: 280,
        }}
      >
        {/* Background photo or clean gradient fallback */}
        {imgError ? (
          <div
            style={{
              position: "absolute",
              inset: 0,
              background:
                "linear-gradient(135deg, #062544 0%, #0e4a7c 50%, #04182b 100%)",
            }}
          />
        ) : (
          <img
            key={curScene.image}
            src={curScene.image}
            alt={curScene.title}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              opacity: 0.88,
              transition: "opacity 0.5s ease-in-out, transform 8s ease-out",
              transform: isPlaying ? "scale(1.04)" : "scale(1.0)",
            }}
          />
        )}

        {/* Cinematic dark gradients for legibility */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "linear-gradient(180deg, rgba(3,18,34,0.4) 0%, rgba(3,18,34,0.1) 40%, rgba(3,18,34,0.92) 100%)",
            pointerEvents: "none",
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "radial-gradient(ellipse at 85% 15%, rgba(14,111,179,0.35) 0%, transparent 60%)",
            pointerEvents: "none",
          }}
        />

        {/* Top Floating Badge */}
        <div
          style={{
            position: "absolute",
            top: 14,
            left: 14,
            display: "flex",
            alignItems: "center",
            gap: 7,
            background: "rgba(4, 24, 46, 0.82)",
            border: "1px solid rgba(120, 188, 232, 0.4)",
            borderRadius: 99,
            padding: "4px 12px",
            fontSize: 11,
            fontWeight: 800,
            color: "#fde68a",
            backdropFilter: "blur(6px)",
            boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
          }}
        >
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#10b981" }} />
          {curScene.highlight}
        </div>

        {/* Play/Pause center overlay indicator on click */}
        <button
          type="button"
          onClick={() => setIsPlaying((p) => !p)}
          aria-label={isPlaying ? "Jeda" : "Putar"}
          style={{
            position: "absolute",
            zIndex: 5,
            width: 62,
            height: 62,
            borderRadius: "50%",
            background: isPlaying ? "rgba(4, 24, 46, 0.4)" : "rgba(245, 158, 11, 0.95)",
            border: "2px solid rgba(255,255,255,0.7)",
            color: isPlaying ? "#ffffff" : "#051a30",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
            transition: "all 0.2s ease",
            backdropFilter: "blur(4px)",
          }}
        >
          {isPlaying ? <Pause size={24} /> : <Play size={28} style={{ marginLeft: 3 }} />}
        </button>

        {/* Slide Bottom Overlay (Title, Tags & Narration Captions) */}
        <div
          style={{
            position: "absolute",
            left: 14,
            right: 14,
            bottom: 12,
            zIndex: 6,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div>
            <div style={{ fontSize: 11, fontWeight: 900, color: "#38bdf8", letterSpacing: ".06em" }}>
              {curScene.chapter} • {curScene.subtitle.toUpperCase()}
            </div>
            <h2
              style={{
                margin: "2px 0 6px",
                fontSize: compact ? 17 : 21,
                fontWeight: 900,
                color: "#ffffff",
                textShadow: "0 2px 8px rgba(0,0,0,0.7)",
                letterSpacing: "-.01em",
              }}
            >
              {curScene.title}
            </h2>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {curScene.tags.map((tag) => (
                <span
                  key={tag}
                  style={{
                    background: "rgba(255, 255, 255, 0.15)",
                    border: "1px solid rgba(255, 255, 255, 0.25)",
                    color: "#e2e8f0",
                    fontSize: 10,
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: 6,
                    backdropFilter: "blur(4px)",
                  }}
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>

          {/* Subtitles / Narration */}
          {showCaptions && (
            <div
              style={{
                background: "rgba(3, 14, 26, 0.9)",
                border: "1px solid rgba(14, 59, 104, 0.8)",
                padding: "8px 12px",
                borderRadius: 8,
                fontSize: compact ? 11 : 12,
                lineHeight: 1.5,
                color: "#f8fafc",
                boxShadow: "0 4px 14px rgba(0,0,0,0.4)",
              }}
            >
              <span style={{ color: "#fde68a", fontWeight: 800, marginRight: 6 }}>[Narasi]:</span>
              {curScene.narration}
            </div>
          )}
        </div>
      </div>

      {/* Progress Timeline Bar */}
      <div
        style={{
          height: 6,
          background: "rgba(255, 255, 255, 0.12)",
          position: "relative",
          cursor: "pointer",
        }}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const clickX = e.clientX - rect.left;
          const ratio = Math.max(0, Math.min(1, clickX / rect.width));
          const targetScene = Math.min(DEMO_SCENES.length - 1, Math.floor(ratio * DEMO_SCENES.length));
          handleSelectScene(targetScene);
        }}
      >
        {/* Total progress */}
        <div
          style={{
            height: "100%",
            width: `${(currentElapsedSec / totalDurationSec) * 100}%`,
            background: "linear-gradient(90deg, #38bdf8 0%, #f59e0b 100%)",
            transition: "width 0.1s linear",
          }}
        />
      </div>

      {/* Control Buttons & Chapter Bar */}
      <div
        style={{
          padding: "10px 14px",
          background: "rgba(4, 20, 38, 0.95)",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        {/* Left playback controls */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            onClick={handlePrev}
            aria-label="Scene Sebelumnya"
            style={{
              background: "rgba(255,255,255,0.08)",
              color: "#ffffff",
              border: 0,
              borderRadius: 6,
              padding: "6px 8px",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
            }}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={isPlaying ? "Jeda" : "Putar"}
            style={{
              background: isPlaying ? "rgba(255,255,255,0.15)" : "#f59e0b",
              color: isPlaying ? "#ffffff" : "#051a30",
              border: 0,
              borderRadius: 6,
              padding: "6px 12px",
              fontWeight: 800,
              fontSize: 11.5,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: 5,
            }}
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
            {isPlaying ? "Jeda" : "Putar"}
          </button>
          <button
            type="button"
            onClick={handleNext}
            aria-label="Scene Selanjutnya"
            style={{
              background: "rgba(255,255,255,0.08)",
              color: "#ffffff",
              border: 0,
              borderRadius: 6,
              padding: "6px 8px",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
            }}
          >
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveIdx(0);
              setProgressRatio(0);
              setIsPlaying(true);
            }}
            aria-label="Ulang dari awal"
            style={{
              background: "rgba(255,255,255,0.08)",
              color: "#94a3b8",
              border: 0,
              borderRadius: 6,
              padding: "6px 8px",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
            }}
          >
            <RotateCcw size={14} />
          </button>

          <span style={{ fontSize: 11.5, color: "#94a3b8", fontFamily: "monospace", marginLeft: 4 }}>
            {formatTime(currentElapsedSec)} / {formatTime(totalDurationSec)}
          </span>
        </div>

        {/* Right audio & CC toggles */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            onClick={() => setShowCaptions((c) => !c)}
            style={{
              background: showCaptions ? "#0e6fb3" : "rgba(255,255,255,0.08)",
              color: "#ffffff",
              border: 0,
              borderRadius: 6,
              padding: "5px 10px",
              fontSize: 11,
              fontWeight: 700,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: 4,
            }}
          >
            <Subtitles size={13} />
            CC
          </button>
          <button
            type="button"
            onClick={() => setIsMuted((m) => !m)}
            style={{
              background: isMuted ? "rgba(239, 68, 68, 0.2)" : "rgba(255,255,255,0.08)",
              color: isMuted ? "#fca5a5" : "#cbd5e1",
              border: 0,
              borderRadius: 6,
              padding: "5px 9px",
              fontSize: 11,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: 4,
            }}
          >
            {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            {isMuted ? "Mute" : "Suara"}
          </button>
        </div>
      </div>

      {/* Chapters Strip (Clickable thumbnails/pills) */}
      <div
        style={{
          display: "flex",
          gap: 6,
          padding: "8px 14px 12px",
          background: "#03101c",
          overflowX: "auto",
          borderTop: "1px solid rgba(14, 59, 104, 0.5)",
          scrollbarWidth: "none",
          msOverflowStyle: "none",
          WebkitOverflowScrolling: "touch",
        }}
      >
        {DEMO_SCENES.map((scene, i) => {
          const isActive = i === activeIdx;
          return (
            <button
              key={scene.id}
              type="button"
              onClick={() => handleSelectScene(i)}
              style={{
                flexShrink: 0,
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "5px 10px",
                borderRadius: 8,
                border: isActive ? "1px solid #38bdf8" : "1px solid rgba(255,255,255,0.1)",
                background: isActive ? "rgba(14, 111, 179, 0.35)" : "rgba(255,255,255,0.04)",
                color: isActive ? "#ffffff" : "#94a3b8",
                fontSize: 11,
                fontWeight: isActive ? 800 : 600,
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
            >
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: "50%",
                  background: isActive ? "#38bdf8" : "rgba(255,255,255,0.2)",
                  color: isActive ? "#051a30" : "#ffffff",
                  fontSize: 9,
                  fontWeight: 900,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {i + 1}
              </span>
              <span>{scene.title.split(" ")[0]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
