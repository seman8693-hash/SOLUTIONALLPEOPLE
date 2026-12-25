import React, { useEffect, useMemo, useState } from "react";
import { Printer, X, FileText, Tag, Receipt } from "lucide-react";
import {
  PRINT_DOC_LABELS,
  PRINT_PAPER_LABELS,
  fromBooking,
  fromMovingRecord,
  fromOrder,
  fromPackingItem,
  fromSale,
  fromShipment,
  renderPrintHtml,
  triggerIframePrint,
  type PrintDocType,
  type PrintPaperSize,
  type PrintableDoc,
} from "./print-engine";

interface PrintRequest {
  doc: PrintableDoc;
  defaultType?: PrintDocType;
  defaultPaper?: PrintPaperSize;
}

declare global {
  interface Window {
    __SOLAP_OPEN_PRINT?: (
      doc: PrintableDoc,
      defaultType?: PrintDocType,
      defaultPaper?: PrintPaperSize
    ) => void;
    __SOLAP_OPEN_PRINT_RAW?: (
      kind: "booking" | "shipment" | "sale" | "order" | "packing" | "moving",
      record: Record<string, any>,
      company?: Record<string, any>,
      defaultPaper?: PrintPaperSize
    ) => void;
  }
}

const PAPER_OPTIONS: Array<{ value: PrintPaperSize; label: string; group: string }> = [
  { value: "A4", label: "A4 Standar", group: "Biasa" },
  { value: "A5", label: "A5 Ringkas", group: "Biasa" },
  { value: "THERMAL_100x150", label: "Label 100×150 mm", group: "Termal" },
  { value: "THERMAL_80", label: "Struk 80 mm", group: "Termal" },
  { value: "THERMAL_58", label: "Struk 58 mm", group: "Termal" },
];

const DOC_OPTIONS: PrintDocType[] = ["RESI", "DO", "INVOICE", "LABEL", "PACKING", "MOVING"];

export function openPrintCenter(
  doc: PrintableDoc,
  defaultType?: PrintDocType,
  defaultPaper?: PrintPaperSize
) {
  if (typeof window !== "undefined" && window.__SOLAP_OPEN_PRINT) {
    window.__SOLAP_OPEN_PRINT(doc, defaultType, defaultPaper);
  }
}

export function GlobalPrintCenterHost() {
  const [req, setReq] = useState<PrintRequest | null>(null);
  const [docType, setDocType] = useState<PrintDocType>("RESI");
  const [paper, setPaper] = useState<PrintPaperSize>("THERMAL_100x150");
  const [koliIdx, setKoliIdx] = useState<number>(0);

  useEffect(() => {
    window.__SOLAP_OPEN_PRINT = (doc, defaultType, defaultPaper) => {
      const nextType = defaultType || doc.docType || "RESI";
      const nextPaper =
        defaultPaper ||
        (nextType === "LABEL"
          ? "THERMAL_100x150"
          : nextType === "INVOICE" || nextType === "DO" || nextType === "MOVING"
          ? "A4"
          : "THERMAL_100x150");
      setDocType(nextType);
      setPaper(nextPaper);
      setKoliIdx(0);
      setReq({ doc, defaultType: nextType, defaultPaper: nextPaper });
    };

    window.__SOLAP_OPEN_PRINT_RAW = (kind, record, company, defaultPaper) => {
      let doc: PrintableDoc;
      if (kind === "booking") doc = fromBooking(record, company);
      else if (kind === "shipment") doc = fromShipment(record, company);
      else if (kind === "sale") doc = fromSale(record, company);
      else if (kind === "order") doc = fromOrder(record, company);
      else if (kind === "packing") doc = fromPackingItem(record as any, company);
      else doc = fromMovingRecord(record as any, company);
      window.__SOLAP_OPEN_PRINT?.(doc, doc.docType, defaultPaper);
    };

    return () => {
      delete window.__SOLAP_OPEN_PRINT;
      delete window.__SOLAP_OPEN_PRINT_RAW;
    };
  }, []);

  const previewHtml = useMemo(() => {
    if (!req) return "";
    return renderPrintHtml(req.doc, paper, docType, koliIdx > 0 ? koliIdx : undefined);
  }, [req, paper, docType, koliIdx]);

  if (!req) return null;

  const isThermal = paper.startsWith("THERMAL_");
  const totalKoli = Math.max(1, Number(req.doc.koli) || 1);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 99999,
        background: "rgba(15, 23, 42, 0.72)",
        backdropFilter: "blur(3px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 14,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) setReq(null);
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 980,
          maxHeight: "92vh",
          background: "#ffffff",
          borderRadius: 16,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "0 25px 60px rgba(0,0,0,0.35)",
          fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "12px 18px",
            background: "#072947",
            color: "#fff",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Printer size={20} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>
                Pusat Cetak &amp; Print Termal SOLAP
              </div>
              <div style={{ fontSize: 11.5, color: "#cbd5e1" }}>
                Kode: <strong style={{ color: "#fff" }}>{req.doc.refCode}</strong> •{" "}
                {req.doc.receiverName || req.doc.senderName}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReq(null)}
            aria-label="Tutup"
            style={{
              background: "rgba(255,255,255,0.14)",
              color: "#fff",
              border: 0,
              borderRadius: 8,
              width: 34,
              height: 34,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Controls */}
        <div
          style={{
            padding: "12px 18px",
            borderBottom: "1px solid #e2e8f0",
            background: "#f8fafc",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
            <span style={{ fontSize: 11.5, fontWeight: 800, color: "#475569", marginRight: 4, display: "inline-flex", alignItems: "center", gap: 4 }}>
              <FileText size={13} /> Dokumen:
            </span>
            {DOC_OPTIONS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setDocType(t)}
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: docType === t ? "1.5px solid #0b5d94" : "1px solid #cbd5e1",
                  background: docType === t ? "#0b5d94" : "#fff",
                  color: docType === t ? "#fff" : "#1e293b",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {PRINT_DOC_LABELS[t]}
              </button>
            ))}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
            <span style={{ fontSize: 11.5, fontWeight: 800, color: "#475569", marginRight: 4, display: "inline-flex", alignItems: "center", gap: 4 }}>
              {isThermal ? <Receipt size={13} /> : <Tag size={13} />} Ukuran Kertas:
            </span>
            {PAPER_OPTIONS.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => setPaper(p.value)}
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: paper === p.value ? "1.5px solid #0f766e" : "1px solid #cbd5e1",
                  background: paper === p.value ? "#0f766e" : "#fff",
                  color: paper === p.value ? "#fff" : "#1e293b",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {p.group === "Termal" ? "🖨 " : "📄 "}
                {p.label}
              </button>
            ))}

            {docType === "LABEL" && totalKoli > 1 ? (
              <label
                style={{
                  marginLeft: "auto",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#334155",
                }}
              >
                Label Koli:
                <select
                  value={koliIdx}
                  onChange={(e) => setKoliIdx(Number(e.target.value) || 0)}
                  style={{
                    padding: "4px 8px",
                    borderRadius: 6,
                    border: "1px solid #cbd5e1",
                    background: "#fff",
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  <option value={0}>Semua ({totalKoli} Koli)</option>
                  {Array.from({ length: totalKoli }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      Koli {n} / {totalKoli}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
        </div>

        {/* Live Preview */}
        <div
          style={{
            flex: 1,
            minHeight: 340,
            background: "#e2e8f0",
            padding: 14,
            display: "flex",
            justifyContent: "center",
            overflow: "auto",
          }}
        >
          <iframe
            title="Preview Cetak SOLAP"
            srcDoc={previewHtml}
            sandbox="allow-same-origin"
            style={{
              width:
                paper === "THERMAL_58"
                  ? 260
                  : paper === "THERMAL_80"
                  ? 330
                  : paper === "THERMAL_100x150"
                  ? 410
                  : paper === "A5"
                  ? 580
                  : "100%",
              maxWidth: "100%",
              minHeight: isThermal ? 480 : 560,
              background: "#fff",
              border: "1px solid #cbd5e1",
              borderRadius: 8,
              boxShadow: "0 10px 25px rgba(0,0,0,0.12)",
            }}
          />
        </div>

        {/* Footer */}
        <div
          style={{
            padding: "12px 18px",
            borderTop: "1px solid #e2e8f0",
            background: "#fff",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <div style={{ fontSize: 12, color: "#475569" }}>
            Format aktif: <strong>{PRINT_PAPER_LABELS[paper]}</strong>
            {isThermal ? " — atur Margin: None / Default printer termal di dialog cetak." : " — bisa juga pilih Save as PDF."}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={() => setReq(null)}
              style={{
                padding: "9px 14px",
                borderRadius: 10,
                border: "1px solid #cbd5e1",
                background: "#fff",
                color: "#334155",
                fontWeight: 700,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={() => triggerIframePrint(previewHtml)}
              style={{
                padding: "9px 18px",
                borderRadius: 10,
                border: 0,
                background: "#072947",
                color: "#fff",
                fontWeight: 800,
                fontSize: 13,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
              }}
            >
              <Printer size={16} />
              {isThermal ? "Print Termal Sekarang" : "Cetak / Save PDF"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
