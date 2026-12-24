import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Database,
  Download,
  Edit3,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type {
  CashAdjustmentRecord,
  CompanySnapshotMetrics,
  ErpConfig,
  ErpCostRecord,
  ErpMaster,
  ErpOrderRecord,
  OtherIncomeRecord,
  PurchaseRecord,
  QuarterCode,
  UpMode,
} from "../../server/types";
import {
  clearErpWorkspace,
  createCompanyRecord,
  fmtIdr,
  importErpBackup,
  pushCloudSnapshot,
  requestDeleteCompanyRecord,
  resetErpModalBase,
  shiftErpYear,
  triggerEcosystemSync,
  updateCompanyRecord,
  updateErpConfig,
  updateErpMaster,
  type CompanyDbSlice,
} from "./api";

interface Props {
  db: CompanyDbSlice;
  metrics: CompanySnapshotMetrics;
  onStateChanged: () => void;
  onNavigate: (section: string) => void;
}

type ErpTab =
  | "orders"
  | "purchases"
  | "income"
  | "costs"
  | "pnl"
  | "quarterly"
  | "balance"
  | "cashflow";

const ALL_QUARTERS: QuarterCode[] = ["Q1", "Q2", "Q3", "Q4"];

const STANDARD_SOLAP_MASTER: ErpMaster = {
  pillars: ["Logistics", "Digital & AI", "Fulfillment", "Commerce"],
  orderStatuses: ["DRAFT", "DROP_VERIFIED", "IN_TRANSIT", "DELIVERED", "PAID", "CANCELLED"],
  incCats: ["JASA_KONSULTASI", "KOMISI_PARTNER", "SEWA_TITIK_KUMPUL", "HIBAH_PROMO", "LAINNYA"],
  costCats: ["BIAYA_JALAN_RUTIN", "FIXED_COST", "TOOLS_AI", "ADMIN_BANK", "KLAIM_RETUR", "VENDOR_LOGISTIK"],
  accounts: ["BCA Operasional", "Mandiri Giro", "Kas Tunai", "QRIS / Virtual Account"],
};

function getQuarterFromDate(dateStr?: string): QuarterCode {
  const m = Number(String(dateStr || "2026-01-01").split("-")[1] || 1);
  if (m <= 3) return "Q1";
  if (m <= 6) return "Q2";
  if (m <= 9) return "Q3";
  return "Q4";
}

function evalOrderGate(o: Partial<ErpOrderRecord>) {
  const gross = Number(o.gross) || 0;
  const pass = Number(o.pass) || 0;
  const dp = Number(o.dp) || 0;
  let gate: "LOLOS" | "GAGAL_DP_50%" | "GAGAL_BAST" | "HOLD_DISPUTE" = "LOLOS";
  if (o.pillar === "Digital & AI" && dp < 0.5 * gross) gate = "GAGAL_DP_50%";
  else if (!o.bast) gate = "GAGAL_BAST";
  else if (o.hold) gate = "HOLD_DISPUTE";
  const stUp = String(o.status || "").toUpperCase();
  const isDone = ["DELIVERED", "DONE", "SELESAI", "PAID", "LUNAS", "COMPLETED"].includes(stUp) || !stUp || stUp === "-";
  const ready = isDone && gate === "LOLOS";
  return { gate, ready, net: gross - pass };
}

function downloadCsvFile(rows: Array<Array<string | number>>, filename: string) {
  const csv = rows
    .map((row) =>
      row
        .map((cell) => {
          const str = String(cell ?? "");
          return str.includes(",") || str.includes('"') || str.includes("\n")
            ? `"${str.replace(/"/g, '""')}"`
            : str;
        })
        .join(",")
    )
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function MiniErpWorkspace({ db, metrics, onStateChanged, onNavigate }: Props) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const currentYear = new Date().getFullYear();

  const serverCfg: ErpConfig = useMemo(
    () =>
      db.erpConfig || {
        fiscalYear: currentYear,
        allYearsMode: false,
        quarters: ["Q1", "Q2", "Q3", "Q4"],
        pillarFilter: "ALL",
        modal0: 0,
        baseModal: 0,
        targetOmzet: 0,
        fc0: 0,
        startMonth: "",
        upMode: "AUTO_SYNC",
        upRate: 0,
        upManualPct: 0,
        upCap: 0,
        cmrTarget: 0,
        modalBepPct: 0,
      },
    [db.erpConfig, currentYear]
  );

  const master: ErpMaster = useMemo(
    () =>
      db.erpMaster || {
        pillars: [],
        orderStatuses: [],
        incCats: [],
        costCats: [],
        accounts: [],
      },
    [db.erpMaster]
  );

  const [cfg, setCfg] = useState<ErpConfig>(serverCfg);
  const prevSyncedRef = useRef({
    modal0: serverCfg.modal0,
    fc0: serverCfg.fc0,
    targetOmzet: serverCfg.targetOmzet,
  });

  useEffect(() => {
    setCfg(serverCfg);
    prevSyncedRef.current = {
      modal0: serverCfg.modal0,
      fc0: serverCfg.fc0,
      targetOmzet: serverCfg.targetOmzet,
    };
  }, [serverCfg]);

  const [activeTab, setActiveTab] = useState<ErpTab>("orders");
  const [masterOpen, setMasterOpen] = useState(
    () => master.pillars.length === 0 && master.orderStatuses.length === 0
  );
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Master inputs
  const [masterInputs, setMasterInputs] = useState<Record<keyof ErpMaster, string>>({
    pillars: "",
    orderStatuses: "",
    incCats: "",
    costCats: "",
    accounts: "",
  });
  const [editingMaster, setEditingMaster] = useState<{
    kind: keyof ErpMaster;
    idx: number;
    val: string;
  } | null>(null);

  // Year rollover inputs
  const [yrFrom, setYrFrom] = useState(String(serverCfg.fiscalYear));
  const [yrTo, setYrTo] = useState(String(serverCfg.fiscalYear + 1));

  // Tab 1: Orders form
  const emptyOrderForm = {
    id: "",
    date: todayStr,
    pillar: "",
    region: "",
    gross: "",
    pass: "",
    dp: "",
    fee: "",
    status: "DELIVERED",
    client: "",
    inv: "",
    taxPct: "",
    acc: "",
    bast: "true",
    hold: "false",
    note: "",
  };
  const [editOrderId, setEditOrderId] = useState<string | null>(null);
  const [orderForm, setOrderForm] = useState(emptyOrderForm);

  // Tab 2: Purchases form
  const emptyPurForm = {
    date: todayStr,
    kind: "BARANG" as "BARANG" | "JASA",
    pillar: "",
    vendor: "",
    ref: "",
    acc: "",
    amt: "",
    paid: "true",
    note: "",
  };
  const [editPurId, setEditPurId] = useState<string | null>(null);
  const [purForm, setPurForm] = useState(emptyPurForm);

  // Tab 3: Other Income form
  const emptyIncForm = {
    date: todayStr,
    cat: "JASA_KONSULTASI",
    amt: "",
    cash: "true",
    note: "",
  };
  const [editIncId, setEditIncId] = useState<string | null>(null);
  const [incForm, setIncForm] = useState(emptyIncForm);

  // Tab 4: Cost Ledger form
  const emptyCostForm = {
    date: todayStr,
    cat: "BIAYA_JALAN_RUTIN",
    amt: "",
    note: "",
  };
  const [editCostId, setEditCostId] = useState<string | null>(null);
  const [costForm, setCostForm] = useState(emptyCostForm);

  // Tab 8: Cashflow Adjustment form
  const emptyCfForm = {
    date: todayStr,
    ref: "",
    type: "IN" as "IN" | "OUT",
    amt: "",
    note: "",
  };
  const [editCfId, setEditCfId] = useState<string | null>(null);
  const [cfForm, setCfForm] = useState(emptyCfForm);

  async function runAction(fn: () => Promise<string | void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      onStateChanged();
    } catch (err: any) {
      setError(err?.message || "Gagal memproses aksi Mini-ERP.");
    } finally {
      setBusy(false);
    }
  }

  async function persistConfig(nextCfg: ErpConfig, customMsg?: string) {
    setCfg(nextCfg);
    await runAction(async () => {
      const res = await updateErpConfig(nextCfg);
      pushCloudSnapshot(res.db);
      return customMsg;
    });
  }

  function applyAutoSyncChange(source: keyof ErpConfig, rawVal: number): ErpConfig {
    const next: ErpConfig = { ...cfg, [source]: rawVal };
    if (next.upMode !== "AUTO_SYNC") {
      return next;
    }
    const prev = prevSyncedRef.current;
    const rate = Number(next.upRate) || 0;
    const cap = Number(next.upCap) || 0;
    const fc = Number(next.fc0) || 0;
    const tgt = Number(next.targetOmzet) || 0;
    const mod = Number(next.modal0) || 0;

    if (source === "upRate") {
      const syncedManual = Number((rate * 11).toFixed(2));
      next.upManualPct = syncedManual;
      if (cap === 0 || cap < syncedManual) next.upCap = syncedManual;
    } else if (source === "upManualPct") {
      const man = Number(next.upManualPct) || 0;
      next.upRate = Number((man / 11).toFixed(2));
      if (cap === 0 || cap < man) next.upCap = Number(man.toFixed(2));
    } else if (source === "upCap") {
      if (cap > 0 && (Number(next.upManualPct) || 0) > cap) {
        next.upManualPct = cap;
      }
    } else if (source === "modal0" && mod > 0) {
      if (prev.modal0 > 0) {
        const ratio = mod / prev.modal0;
        if (fc > 0) next.fc0 = Math.round(fc * ratio);
        if (tgt > 0) next.targetOmzet = Math.round(tgt * ratio);
      } else {
        if (!fc) next.fc0 = Math.round(mod * 0.08);
        if (!tgt) next.targetOmzet = Math.round(mod * 0.2);
      }
      if (!(Number(next.upRate) || 0)) {
        next.upRate = 5;
        next.upManualPct = 55;
        if (!(Number(next.upCap) || 0)) next.upCap = 55;
      }
      if (!(Number(next.cmrTarget) || 0)) next.cmrTarget = 40;
      if (!(Number(next.modalBepPct) || 0)) next.modalBepPct = 25;
    } else if (source === "fc0" && prev.fc0 > 0 && fc > 0) {
      const ratio = fc / prev.fc0;
      if (tgt > 0) next.targetOmzet = Math.round(tgt * ratio);
    } else if (source === "targetOmzet" && prev.targetOmzet > 0 && tgt > 0) {
      const ratio = tgt / prev.targetOmzet;
      if (fc > 0) next.fc0 = Math.round(fc * ratio);
    }

    prevSyncedRef.current = {
      modal0: Number(next.modal0) || 0,
      fc0: Number(next.fc0) || 0,
      targetOmzet: Number(next.targetOmzet) || 0,
    };
    return next;
  }

  function handleQuarterToggle(q: QuarterCode) {
    const exists = cfg.quarters.includes(q);
    const nextQ = exists ? cfg.quarters.filter((x) => x !== q) : [...cfg.quarters, q];
    const sorted = ALL_QUARTERS.filter((item) => nextQ.includes(item));
    persistConfig({ ...cfg, quarters: sorted.length ? sorted : [q] });
  }

  const allOrders: ErpOrderRecord[] = Array.isArray(db.erpOrders) ? db.erpOrders : [];
  const allPurchases: PurchaseRecord[] = Array.isArray(db.purchases) ? db.purchases : [];
  const allIncomes: OtherIncomeRecord[] = Array.isArray(db.otherIncomes) ? db.otherIncomes : [];
  const allCosts: ErpCostRecord[] = Array.isArray(db.erpCosts) ? db.erpCosts : [];

  const summary = metrics.erpSummary;
  const year = summary?.fiscalYear || cfg.fiscalYear || currentYear;
  const allY = summary ? summary.allYearsMode : cfg.allYearsMode;
  const activeQs = summary?.activeQuarters?.length ? summary.activeQuarters : cfg.quarters;
  const pillarFilterVal = summary?.pillarFilter || cfg.pillarFilter || "ALL";

  const matchYear = (d?: string) => allY || Number(String(d || "").split("-")[0]) === year;
  const ordersYear = allOrders.filter((o) => matchYear(o.date));
  const ordersFiltered = ordersYear.filter(
    (o) =>
      activeQs.includes(getQuarterFromDate(o.date)) &&
      (pillarFilterVal === "ALL" || o.pillar === pillarFilterVal)
  );
  const purchasesFiltered = allPurchases.filter(
    (p) =>
      matchYear(p.date) &&
      activeQs.includes(getQuarterFromDate(p.date)) &&
      (pillarFilterVal === "ALL" || p.pillar === pillarFilterVal)
  );
  const incomesFiltered = allIncomes.filter(
    (i) => matchYear(i.date) && activeQs.includes(getQuarterFromDate(i.date))
  );
  const costsFiltered = allCosts.filter(
    (c) => matchYear(c.date) && activeQs.includes(getQuarterFromDate(c.date))
  );

  // Merge custom options with saved master lists so dropdowns remain clean & non-destructive
  const pillarOptions = Array.from(
    new Set([...master.pillars, ...allOrders.map((o) => o.pillar).filter((x) => x && x !== "-")])
  );
  const statusOptions = Array.from(
    new Set([
      ...master.orderStatuses,
      "DRAFT",
      "DROP_VERIFIED",
      "IN_TRANSIT",
      "DELIVERED",
      "PAID",
      "CANCELLED",
    ])
  );
  const incCatOptions = Array.from(
    new Set([...master.incCats, "JASA_KONSULTASI", "KOMISI_PARTNER", "SEWA_TITIK_KUMPUL", "HIBAH_PROMO", "LAINNYA"])
  );
  const costCatOptions = Array.from(
    new Set([...master.costCats, "BIAYA_JALAN_RUTIN", "FIXED_COST", "TOOLS_AI", "ADMIN_BANK", "KLAIM_RETUR"])
  );
  const accountOptions = Array.from(new Set([...master.accounts]));

  // Active period KPI values from server engine
  const ap = summary?.activePeriodSummary;
  const alloc = summary?.allocation;
  const bs = summary?.balanceSheet;
  const targetSel = ap?.targetSelected || 0;
  const diffTarget = ap?.diffTarget || 0;
  const pctVar = ap?.pctVar || 0;
  const barFill = targetSel > 0 ? Math.max(0, Math.min(100, ((ap?.gross || 0) / targetSel) * 100)) : 0;

  // Exports
  function handleExportErpJson() {
    const payload = {
      cfg: serverCfg,
      master,
      orders: allOrders,
      purchases: allPurchases,
      incomes: allIncomes,
      costs: allCosts,
      cfAdj: db.cashAdjustments || [],
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `solap_erp_v21_backup_${todayStr}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setNotice("Backup JSON Mini-ERP v21 berhasil diunduh.");
  }

  function handleExportQuarterCsv() {
    const rows: Array<Array<string | number>> = [
      ["kuartal", "omzet", "pass_through", "net_margin", "cost_ledger", "fee_ready", "laba_rugi", "target_q", "varians_idr"],
    ];
    for (const q of summary?.quarterRows || []) {
      rows.push([
        `${q.quarter} ${year}`,
        q.gross,
        q.pass,
        q.netMargin,
        q.costLedger,
        q.readyFee,
        q.labaRugi,
        q.targetQ,
        q.diffTarget,
      ]);
    }
    downloadCsvFile(rows, `solap_q1_q4_${year}.csv`);
    setNotice(`CSV rekap Q1–Q4 ${year} berhasil diunduh.`);
  }

  function handleExportCashflowCsv() {
    const rows: Array<Array<string | number>> = [["date", "ref", "type", "cash_in", "cash_out", "balance"]];
    for (const ev of summary?.cashflow || []) {
      rows.push([ev.date, ev.ref, ev.type, ev.inAmt, ev.outAmt, ev.bal]);
    }
    downloadCsvFile(rows, `solap_cashflow_${year}.csv`);
    setNotice(`CSV Cashflow ${year} berhasil diunduh.`);
  }

  function handleExportPayoutCsv() {
    const rows: Array<Array<string | number>> = [
      ["id_order", "pillar", "region", "gate_status", "payout_status", "fee_ready"],
    ];
    for (const o of allOrders) {
      const ev = evalOrderGate(o);
      rows.push([o.id, o.pillar, o.region, ev.gate, ev.ready ? "READY" : "LOCKED", ev.ready ? o.fee : 0]);
    }
    downloadCsvFile(rows, "solap_payout_queue.csv");
    setNotice("CSV Antrian Payout Mitra berhasil diunduh.");
  }

  async function saveMasterChange(nextMaster: ErpMaster, msg: string) {
    await runAction(async () => {
      const res = await updateErpMaster(nextMaster);
      pushCloudSnapshot(res.db);
      return msg;
    });
  }

  return (
    <div className="solap-cmp-wrap">
      {/* HERO & TOP ACTION BAR */}
      <div className="solap-cmp-hero">
        <div>
          <div className="solap-cmp-hero-eyebrow">
            SOLAP MINI-ERP v21 — TERKONEKSI OTOMATIS DENGAN CARGO, CRM &amp; FINANCE
          </div>
          <h2 className="solap-cmp-hero-title">
            Pilah Q1–Q4, Breakdown Pilar, Neraca Tahunan &amp; Auto-BEP
          </h2>
          <p className="solap-cmp-hero-sub">
            Booking, Invoice Cargo, Biaya Finance, dan Order CRM tersinkron otomatis ke Ledger Mini-ERP &amp;
            Neraca Tahunan.
          </p>
        </div>
        <div className="solap-cmp-actions">
          <button
            type="button"
            className="solap-cmp-btn solap-cmp-btn-gold"
            disabled={busy}
            onClick={() =>
              runAction(async () => {
                const res = await triggerEcosystemSync();
                pushCloudSnapshot(res.db);
                return res.mutated
                  ? "Sinkronisasi ekosistem berhasil: Cargo, CRM, Finance & Mini-ERP diperbarui."
                  : "Semua modul sudah sinkron 100%.";
              })
            }
          >
            <RefreshCw size={14} />
            Sinkronkan Ekosistem
          </button>
          <button type="button" className="solap-cmp-btn" onClick={handleExportErpJson}>
            <Download size={14} />
            Backup JSON
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = () => {
                runAction(async () => {
                  const parsed = JSON.parse(String(reader.result || "{}"));
                  const res = await importErpBackup(parsed);
                  pushCloudSnapshot(res.db);
                  return "Import workspace Mini-ERP JSON berhasil dipulihkan & disinkronkan.";
                });
              };
              reader.readAsText(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="solap-cmp-btn"
            disabled={busy}
            onClick={() => importInputRef.current?.click()}
          >
            <Upload size={14} />
            Import JSON
          </button>
          <button type="button" className="solap-cmp-btn" onClick={handleExportQuarterCsv}>
            Export Q1–Q4 CSV
          </button>
          <button type="button" className="solap-cmp-btn" onClick={handleExportCashflowCsv}>
            Export Cashflow CSV
          </button>
          <button type="button" className="solap-cmp-btn" onClick={handleExportPayoutCsv}>
            Export Payout CSV
          </button>
          {!confirmClear ? (
            <button
              type="button"
              className="solap-cmp-btn solap-cmp-btn-danger"
              disabled={busy}
              onClick={() => setConfirmClear(true)}
            >
              <Trash2 size={14} />
              Kosongkan Data
            </button>
          ) : (
            <div style={{ display: "inline-flex", gap: 6 }}>
              <button
                type="button"
                className="solap-cmp-btn solap-cmp-btn-danger"
                disabled={busy}
                onClick={() => {
                  setConfirmClear(false);
                  runAction(async () => {
                    const res = await clearErpWorkspace();
                    pushCloudSnapshot(res.db);
                    return "Workspace parameter & ledger Mini-ERP berhasil dikosongkan.";
                  });
                }}
              >
                <Check size={14} />
                Ya, Kosongkan
              </button>
              <button
                type="button"
                className="solap-cmp-btn"
                onClick={() => setConfirmClear(false)}
              >
                <X size={14} />
                Batal
              </button>
            </div>
          )}
        </div>
      </div>

      {error ? <div className="solap-cmp-alert solap-cmp-alert-crit">{error}</div> : null}
      {notice ? <div className="solap-cmp-alert solap-cmp-alert-ok">{notice}</div> : null}

      {/* 5 MINI-ERP TOP KPI CARDS */}
      <div className="solap-cmp-kpi-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">Kuartal Aktif</span>
            <span className="solap-cmp-status solap-cmp-status-ok">
              {allY ? "SEMUA TAHUN" : `BUKU ${year}`}
            </span>
          </div>
          <div className="solap-cmp-kpi-val">
            {activeQs.join("+")} {year}
          </div>
          <div className="solap-cmp-kpi-meta">
            Order tampil: {ordersFiltered.length} • Total Order ERP: {allOrders.length}
          </div>
        </div>

        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">BEP Terpilih</span>
            <span
              className={`solap-cmp-status ${
                (ap?.bepBerjalan || 0) > 0 ? "solap-cmp-status-ok" : "solap-cmp-status-empty"
              }`}
            >
              {(ap?.bepBerjalan || 0) > 0 ? "AUTO-BEP" : "BELUM ADA DATA"}
            </span>
          </div>
          <div className="solap-cmp-kpi-val">{fmtIdr(ap?.bepBerjalan || 0)}</div>
          <div className="solap-cmp-kpi-meta">
            Selisih Modal: {fmtIdr(summary?.deltaModal || 0)} • +BEP:{" "}
            {fmtIdr(ap?.modalDeltaBepActive || 0)}
          </div>
        </div>

        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">Laba / Rugi Terpilih</span>
            <span
              className={`solap-cmp-status ${
                (ap?.labaRugi || 0) >= 0 ? "solap-cmp-status-ok" : "solap-cmp-status-danger"
              }`}
            >
              {(ap?.labaRugi || 0) >= 0 ? "UNTUNG" : "RUGI"}
            </span>
          </div>
          <div
            className="solap-cmp-kpi-val"
            style={{ color: (ap?.labaRugi || 0) >= 0 ? "#166534" : "#991b1b" }}
          >
            {fmtIdr(ap?.labaRugi || 0)}
          </div>
          <div className="solap-cmp-kpi-meta">
            Gross: {fmtIdr(ap?.gross || 0)} • Net Margin: {fmtIdr(ap?.netMargin || 0)}
          </div>
        </div>

        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">Kas Akhir Tahun</span>
            <span className="solap-cmp-status solap-cmp-status-partial">CASHFLOW</span>
          </div>
          <div
            className="solap-cmp-kpi-val"
            style={{ color: (bs?.kasAkhir || 0) >= 0 ? "#166534" : "#991b1b" }}
          >
            {fmtIdr(bs?.kasAkhir || 0)}
          </div>
          <div className="solap-cmp-kpi-meta">
            Piutang Usaha: {fmtIdr(bs?.piutangUsaha || 0)}
          </div>
        </div>

        <div className="solap-cmp-kpi">
          <div className="solap-cmp-kpi-top">
            <span className="solap-cmp-kpi-label">Varians Target</span>
            <span
              className={`solap-cmp-status ${
                diffTarget < 0 ? "solap-cmp-status-danger" : "solap-cmp-status-ok"
              }`}
            >
              {diffTarget < 0 ? "BELUM CAPAI" : "ON TRACK"}
            </span>
          </div>
          <div
            className="solap-cmp-kpi-val"
            style={{ color: diffTarget < 0 ? "#991b1b" : "#166534" }}
          >
            {pctVar > 0 ? "+" : ""}
            {pctVar.toFixed(1)}%
          </div>
          <div className="solap-cmp-kpi-meta">
            Selisih: {fmtIdr(diffTarget)} (Target {fmtIdr(targetSel)})
          </div>
        </div>
      </div>

      {/* PARAMETER, PEMILAH PERIODE & PILAR */}
      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <h3 className="solap-cmp-card-title">
            <Layers size={17} />
            Parameter, Pemilah Periode &amp; Pilar
          </h3>
          <div className="solap-erp-chip-group">
            <span style={{ fontSize: 12, fontWeight: 700, color: "#526a82" }}>Tahun:</span>
            <input
              type="number"
              className="solap-cmp-input"
              style={{ width: 92, padding: "5px 8px" }}
              value={cfg.fiscalYear}
              onChange={(e) => setCfg({ ...cfg, fiscalYear: Number(e.target.value) || currentYear })}
              onBlur={() => persistConfig(cfg)}
            />
            <label className="solap-erp-chip">
              <input
                type="checkbox"
                checked={cfg.allYearsMode}
                onChange={(e) => persistConfig({ ...cfg, allYearsMode: e.target.checked })}
              />
              Semua Tahun
            </label>
            {ALL_QUARTERS.map((q) => (
              <label key={q} className="solap-erp-chip">
                <input
                  type="checkbox"
                  checked={cfg.quarters.includes(q)}
                  onChange={() => handleQuarterToggle(q)}
                />
                {q}
              </label>
            ))}
            {ALL_QUARTERS.map((q) => (
              <button
                key={`only-${q}`}
                type="button"
                className="solap-cmp-btn"
                style={{ padding: "5px 9px", fontSize: 11.5 }}
                onClick={() => persistConfig({ ...cfg, quarters: [q] })}
              >
                Hanya {q}
              </button>
            ))}
            <button
              type="button"
              className="solap-cmp-btn"
              style={{ padding: "5px 9px", fontSize: 11.5 }}
              onClick={() => persistConfig({ ...cfg, quarters: ["Q1", "Q2", "Q3", "Q4"] })}
            >
              Semua
            </button>
          </div>
        </div>

        <div className="solap-cmp-form-grid" style={{ marginBottom: 0 }}>
          <div className="solap-cmp-field">
            <label>Filter Pilar</label>
            <select
              className="solap-cmp-select"
              value={cfg.pillarFilter}
              onChange={(e) => persistConfig({ ...cfg, pillarFilter: e.target.value })}
            >
              <option value="ALL">Semua Pilar</option>
              {pillarOptions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="solap-cmp-field">
            <label>Modal Awal Pembelian (Modal_0)</label>
            <input
              type="number"
              className="solap-cmp-input"
              value={cfg.modal0}
              onChange={(e) => setCfg(applyAutoSyncChange("modal0", Number(e.target.value) || 0))}
              onBlur={() => persistConfig(cfg, "Parameter Modal_0 & Auto-Sync disimpan.")}
            />
            <div style={{ fontSize: 11, color: "#526a82", marginTop: 2 }}>
              Base: {fmtIdr(cfg.baseModal)} • Selisih:{" "}
              <strong style={{ color: (summary?.deltaModal || 0) > 0 ? "#166534" : undefined }}>
                {fmtIdr(summary?.deltaModal || 0)}
              </strong>{" "}
              <button
                type="button"
                style={{
                  background: "none",
                  border: 0,
                  padding: 0,
                  color: "#0b5d94",
                  fontWeight: 800,
                  cursor: "pointer",
                  fontSize: 11,
                  textDecoration: "underline",
                }}
                onClick={() =>
                  runAction(async () => {
                    const res = await resetErpModalBase();
                    setCfg(res.erpConfig);
                    return `Base Modal ditetapkan ke ${fmtIdr(res.erpConfig.baseModal)}.`;
                  })
                }
              >
                Set Base
              </button>
            </div>
          </div>

          <div className="solap-cmp-field">
            <label>Target Omzet / Bln</label>
            <input
              type="number"
              className="solap-cmp-input"
              value={cfg.targetOmzet}
              onChange={(e) => setCfg(applyAutoSyncChange("targetOmzet", Number(e.target.value) || 0))}
              onBlur={() => persistConfig(cfg)}
            />
          </div>

          <div className="solap-cmp-field">
            <label>FC Dasar Tetap / Bln</label>
            <input
              type="number"
              className="solap-cmp-input"
              value={cfg.fc0}
              onChange={(e) => setCfg(applyAutoSyncChange("fc0", Number(e.target.value) || 0))}
              onBlur={() => persistConfig(cfg)}
            />
          </div>

          <div className="solap-cmp-field">
            <label>Bulan Mulai (YYYY-MM)</label>
            <input
              type="month"
              className="solap-cmp-input"
              value={cfg.startMonth}
              onChange={(e) => persistConfig({ ...cfg, startMonth: e.target.value })}
            />
          </div>

          <div className="solap-cmp-field">
            <label>Mode Auto-Up</label>
            <select
              className="solap-cmp-select"
              value={cfg.upMode}
              onChange={(e) => {
                const mode = e.target.value as UpMode;
                let updated: ErpConfig = { ...cfg, upMode: mode };
                if (mode === "AUTO_SYNC") {
                  const syncedManual = Number(((Number(updated.upRate) || 0) * 11).toFixed(2));
                  updated.upManualPct = syncedManual;
                  if (!updated.upCap || updated.upCap < syncedManual) updated.upCap = syncedManual;
                }
                persistConfig(updated);
              }}
            >
              <option value="AUTO_SYNC">AUTO + SYNC (1 Berubah Semua Berubah)</option>
              <option value="AUTO">AUTO (Ikut Bulan)</option>
              <option value="MANUAL">MANUAL (Input %)</option>
            </select>
          </div>

          <div className="solap-cmp-field">
            <label>Auto-Up / Bln (%) [AUTO]</label>
            <input
              type="number"
              step="0.5"
              className="solap-cmp-input"
              value={cfg.upRate}
              onChange={(e) => setCfg(applyAutoSyncChange("upRate", Number(e.target.value) || 0))}
              onBlur={() => persistConfig(cfg)}
            />
          </div>

          <div className="solap-cmp-field">
            <label>Auto-Up Manual (%) [MANUAL]</label>
            <input
              type="number"
              step="0.5"
              className="solap-cmp-input"
              value={cfg.upManualPct}
              onChange={(e) => setCfg(applyAutoSyncChange("upManualPct", Number(e.target.value) || 0))}
              onBlur={() => persistConfig(cfg)}
            />
          </div>

          <div className="solap-cmp-field">
            <label>Cap Auto-Up (%)</label>
            <input
              type="number"
              step="1"
              className="solap-cmp-input"
              value={cfg.upCap}
              onChange={(e) => setCfg(applyAutoSyncChange("upCap", Number(e.target.value) || 0))}
              onBlur={() => persistConfig(cfg)}
            />
          </div>

          <div className="solap-cmp-field">
            <label>CMR Target (%)</label>
            <input
              type="number"
              step="0.1"
              className="solap-cmp-input"
              value={cfg.cmrTarget}
              onChange={(e) => setCfg({ ...cfg, cmrTarget: Number(e.target.value) || 0 })}
              onBlur={() => persistConfig(cfg)}
            />
          </div>

          <div className="solap-cmp-field">
            <label>Selisih Modal Masuk BEP (%)</label>
            <input
              type="number"
              step="1"
              className="solap-cmp-input"
              value={cfg.modalBepPct}
              onChange={(e) => setCfg({ ...cfg, modalBepPct: Math.max(0, Number(e.target.value) || 0) })}
              onBlur={() => persistConfig(cfg)}
            />
          </div>

          <div className="solap-cmp-field" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="solap-cmp-btn solap-cmp-btn-primary"
              disabled={busy}
              onClick={() => persistConfig(cfg, "Parameter & periode Mini-ERP berhasil disimpan.")}
            >
              <CheckCircle2 size={14} />
              Simpan Parameter
            </button>
          </div>
        </div>
      </div>

      {/* ALOKASI MODAL 50/25/15/10 & VARIANS TARGET */}
      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <h3 className="solap-cmp-card-title">Alokasi Modal Awal Pembelian &amp; Varians Target</h3>
        </div>
        <div className="solap-erp-alloc-grid">
          <div className="solap-erp-alloc-box">
            <span className="solap-cmp-kpi-label">Stok / Pass-Through (50%)</span>
            <strong style={{ fontSize: 17, color: "#072947" }}>{fmtIdr(alloc?.stokCap || 0)}</strong>
            <span style={{ fontSize: 12, color: "#526a82" }}>
              Sisa kuota:{" "}
              <strong style={{ color: (alloc?.sisaStok || 0) >= 0 ? "#166534" : "#991b1b" }}>
                {fmtIdr(alloc?.sisaStok || 0)}
              </strong>
            </span>
          </div>
          <div className="solap-erp-alloc-box">
            <span className="solap-cmp-kpi-label">Buffer Kas &amp; Jalan (25%)</span>
            <strong style={{ fontSize: 17, color: "#072947" }}>{fmtIdr(alloc?.jalanCap || 0)}</strong>
            <span style={{ fontSize: 12, color: "#526a82" }}>Cost ledger: {fmtIdr(ap?.costLedger || 0)}</span>
          </div>
          <div className="solap-erp-alloc-box">
            <span className="solap-cmp-kpi-label">BAST &amp; Operasional (15%)</span>
            <strong style={{ fontSize: 17, color: "#072947" }}>{fmtIdr(alloc?.bastCap || 0)}</strong>
            <span style={{ fontSize: 12, color: "#526a82" }}>
              FC dasar ({activeQs.length * 3} bln): {fmtIdr(ap?.fcQ || 0)}
            </span>
          </div>
          <div className="solap-erp-alloc-box">
            <span className="solap-cmp-kpi-label">Cadangan Klaim / HOLD (10%)</span>
            <strong style={{ fontSize: 17, color: "#072947" }}>{fmtIdr(alloc?.klaimCap || 0)}</strong>
            <span style={{ fontSize: 12, color: "#526a82" }}>HOLD aktif: {ap?.holdCount || 0} order</span>
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, gap: 8, flexWrap: "wrap" }}>
            <span>Varians Omzet vs Target Kuartal Terpilih</span>
            <strong style={{ color: diffTarget < 0 ? "#991b1b" : "#166534" }}>
              {fmtIdr(ap?.gross || 0)} / {fmtIdr(targetSel)} ({pctVar > 0 ? "+" : ""}
              {pctVar.toFixed(1)}% | {fmtIdr(diffTarget)})
            </strong>
          </div>
          <div className="solap-cmp-progress">
            <div
              className="solap-cmp-progress-bar"
              style={{
                width: `${barFill}%`,
                background: diffTarget < 0 ? "#991b1b" : "#166534",
              }}
            />
          </div>
        </div>
      </div>

      {/* MASTER KATEGORI & ROLLOVER TAHUN */}
      <div className="solap-cmp-card">
        <div className="solap-cmp-card-head">
          <h3 className="solap-cmp-card-title">
            Master Jenis Kerja (Pilar) &amp; Kategori (Tambah / Edit / Hapus)
          </h3>
          <div className="solap-cmp-actions">
            <button
              type="button"
              className="solap-cmp-btn"
              disabled={busy}
              onClick={() =>
                saveMasterChange(
                  {
                    pillars: Array.from(new Set([...master.pillars, ...STANDARD_SOLAP_MASTER.pillars])),
                    orderStatuses: Array.from(
                      new Set([...master.orderStatuses, ...STANDARD_SOLAP_MASTER.orderStatuses])
                    ),
                    incCats: Array.from(new Set([...master.incCats, ...STANDARD_SOLAP_MASTER.incCats])),
                    costCats: Array.from(new Set([...master.costCats, ...STANDARD_SOLAP_MASTER.costCats])),
                    accounts: Array.from(new Set([...master.accounts, ...STANDARD_SOLAP_MASTER.accounts])),
                  },
                  "Kategori standar SOLAP berhasil dimuat ke Master."
                )
              }
            >
              <Database size={14} />
              Muat Kategori Standar SOLAP
            </button>
            <button
              type="button"
              className="solap-cmp-btn solap-cmp-btn-primary"
              onClick={() => setMasterOpen((v) => !v)}
            >
              {masterOpen ? "Sembunyikan Master" : "Buka Master"}
            </button>
          </div>
        </div>

        {masterOpen ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 12 }}>
            {(
              [
                ["pillars", "Jenis Kerja / Pilar", "Nama pilar baru"],
                ["orderStatuses", "Status Order", "Status order baru"],
                ["incCats", "Kategori Pendapatan Lain", "Kategori pendapatan baru"],
                ["costCats", "Kategori Cost / Biaya", "Kategori biaya baru"],
                ["accounts", "Akun Kas / Bank / Rekening", "Contoh: BCA / Kas Tunai / QRIS"],
              ] as Array<[keyof ErpMaster, string, string]>
            ).map(([kind, title, ph]) => (
              <div key={kind} className="solap-erp-alloc-box">
                <strong style={{ fontSize: 13, color: "#072947", marginBottom: 4 }}>{title}</strong>
                <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                  <input
                    className="solap-cmp-input"
                    placeholder={ph}
                    value={masterInputs[kind]}
                    onChange={(e) => setMasterInputs({ ...masterInputs, [kind]: e.target.value })}
                  />
                  <button
                    type="button"
                    className="solap-cmp-btn solap-cmp-btn-primary"
                    disabled={busy}
                    onClick={() => {
                      const val = masterInputs[kind].trim();
                      if (!val) return;
                      if (master[kind].includes(val)) return;
                      const nextM = { ...master, [kind]: [...master[kind], val] };
                      setMasterInputs({ ...masterInputs, [kind]: "" });
                      saveMasterChange(nextM, `Item "${val}" ditambahkan ke ${title}.`);
                    }}
                  >
                    Tambah
                  </button>
                </div>
                <div className="solap-erp-chip-group">
                  {master[kind].length === 0 ? (
                    <span style={{ fontSize: 12, color: "#526a82" }}>BELUM ADA DATA — tambahkan di atas.</span>
                  ) : (
                    master[kind].map((item, idx) => (
                      <span key={`${kind}-${item}-${idx}`} className="solap-erp-chip">
                        {editingMaster && editingMaster.kind === kind && editingMaster.idx === idx ? (
                          <>
                            <input
                              className="solap-cmp-input"
                              style={{ width: 120, padding: "2px 6px", fontSize: 11.5 }}
                              value={editingMaster.val}
                              onChange={(e) => setEditingMaster({ ...editingMaster, val: e.target.value })}
                            />
                            <button
                              type="button"
                              className="solap-cmp-btn solap-cmp-btn-green"
                              style={{ padding: "2px 6px", fontSize: 11 }}
                              onClick={() => {
                                const nxt = editingMaster.val.trim();
                                if (!nxt) return;
                                const list = [...master[kind]];
                                list[idx] = nxt;
                                setEditingMaster(null);
                                saveMasterChange({ ...master, [kind]: list }, `Item ${title} diperbarui.`);
                              }}
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              className="solap-cmp-btn"
                              style={{ padding: "2px 6px", fontSize: 11 }}
                              onClick={() => setEditingMaster(null)}
                            >
                              Batal
                            </button>
                          </>
                        ) : (
                          <>
                            <span>{item}</span>
                            <button
                              type="button"
                              className="solap-cmp-btn"
                              style={{ padding: "2px 6px", fontSize: 10.5 }}
                              onClick={() => setEditingMaster({ kind, idx, val: item })}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="solap-cmp-btn solap-cmp-btn-danger"
                              style={{ padding: "2px 6px", fontSize: 10.5 }}
                              onClick={() => {
                                const list = master[kind].filter((_, i) => i !== idx);
                                saveMasterChange({ ...master, [kind]: list }, `Item "${item}" dihapus dari ${title}.`);
                              }}
                            >
                              x
                            </button>
                          </>
                        )}
                      </span>
                    ))
                  )}
                </div>
              </div>
            ))}

            <div className="solap-erp-alloc-box">
              <strong style={{ fontSize: 13, color: "#072947", marginBottom: 4 }}>
                Edit Tahun Data (Rollover / Koreksi)
              </strong>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
                <input
                  type="number"
                  className="solap-cmp-input"
                  style={{ width: 110 }}
                  placeholder="Tahun asal"
                  value={yrFrom}
                  onChange={(e) => setYrFrom(e.target.value)}
                />
                <input
                  type="number"
                  className="solap-cmp-input"
                  style={{ width: 110 }}
                  placeholder="Tahun tujuan"
                  value={yrTo}
                  onChange={(e) => setYrTo(e.target.value)}
                />
                <button
                  type="button"
                  className="solap-cmp-btn solap-cmp-btn-primary"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      const fY = Number(yrFrom);
                      const tY = Number(yrTo);
                      const res = await shiftErpYear(fY, tY);
                      pushCloudSnapshot(res.db);
                      return `Data tahun ${fY} berhasil dipindahkan ke ${tY}.`;
                    })
                  }
                >
                  Pindahkan Tahun
                </button>
              </div>
              <span style={{ fontSize: 11.5, color: "#526a82" }}>
                Mengubah tahun pada Order, Pendapatan, Cost, Pembelian, dan Penyesuaian Kas sekaligus agar siap
                dipakai lintas tahun.
              </span>
            </div>
          </div>
        ) : null}
      </div>

      {/* 8 MINI-ERP TABS */}
      <div className="solap-cmp-tabs">
        {(
          [
            ["orders", `Orders & Hard Gate (${ordersFiltered.length})`],
            ["purchases", `Pembelian & Jasa (${purchasesFiltered.length})`],
            ["income", `Pendapatan Lain (${incomesFiltered.length})`],
            ["costs", `Cost Ledger (${costsFiltered.length})`],
            ["pnl", "Laba Rugi (P&L)"],
            ["quarterly", "Pilah Q1–Q4 & Pilar"],
            ["balance", "Neraca Tahunan"],
            ["cashflow", "Cashflow Berjalan"],
          ] as Array<[ErpTab, string]>
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            className={`solap-cmp-tab ${activeTab === k ? "solap-cmp-tab-active" : ""}`}
            onClick={() => setActiveTab(k)}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* TAB 1: ORDERS & HARD GATE */}
      {activeTab === "orders" ? (
        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              <ShieldCheck size={17} />
              {editOrderId ? `Edit Order: ${editOrderId}` : "Tambah Order & Hard Gate Otomatis"}
            </h3>
            <span style={{ fontSize: 12, color: "#526a82" }}>
              Menampilkan {ordersFiltered.length} / {ordersYear.length} di {allY ? "Semua Tahun" : year} ({allOrders.length} total)
            </span>
          </div>

          <form
            className="solap-cmp-form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                const payload = {
                  id: orderForm.id.trim(),
                  date: orderForm.date || todayStr,
                  pillar: orderForm.pillar || "-",
                  region: orderForm.region.trim() || "-",
                  client: orderForm.client.trim() || "-",
                  inv: orderForm.inv.trim() || "-",
                  acc: orderForm.acc || "-",
                  note: orderForm.note.trim() || "-",
                  taxPct: Number(orderForm.taxPct) || 0,
                  gross: Number(orderForm.gross) || 0,
                  pass: Number(orderForm.pass) || 0,
                  dp: Number(orderForm.dp) || 0,
                  fee: Number(orderForm.fee) || 0,
                  status: orderForm.status || "DELIVERED",
                  bast: orderForm.bast === "true",
                  hold: orderForm.hold === "true",
                };
                if (editOrderId) {
                  await updateCompanyRecord("erpOrders", editOrderId, payload);
                  setEditOrderId(null);
                  setOrderForm(emptyOrderForm);
                  return `Order ${editOrderId} berhasil diperbarui.`;
                } else {
                  const res = await createCompanyRecord("erpOrders", payload);
                  setOrderForm(emptyOrderForm);
                  return `Order ${res.record.id} tersimpan & dievaluasi Hard Gate.`;
                }
              });
            }}
          >
            <div className="solap-cmp-field">
              <label>ID Order (kosong = auto)</label>
              <input
                className="solap-cmp-input"
                placeholder="SLP-2026-005"
                value={orderForm.id}
                disabled={Boolean(editOrderId)}
                onChange={(e) => setOrderForm({ ...orderForm, id: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Tanggal</label>
              <input
                type="date"
                className="solap-cmp-input"
                value={orderForm.date}
                onChange={(e) => setOrderForm({ ...orderForm, date: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Pilar</label>
              <select
                className="solap-cmp-select"
                value={orderForm.pillar}
                onChange={(e) => setOrderForm({ ...orderForm, pillar: e.target.value })}
              >
                <option value="">-- Pilih / Kosong --</option>
                {pillarOptions.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Wilayah</label>
              <input
                className="solap-cmp-input"
                placeholder="Tangerang"
                value={orderForm.region}
                onChange={(e) => setOrderForm({ ...orderForm, region: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Gross Billing (Rp)</label>
              <input
                type="number"
                className="solap-cmp-input"
                placeholder="0"
                value={orderForm.gross}
                onChange={(e) => setOrderForm({ ...orderForm, gross: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Pass-Through Cost (Rp)</label>
              <input
                type="number"
                className="solap-cmp-input"
                placeholder="0"
                value={orderForm.pass}
                onChange={(e) => setOrderForm({ ...orderForm, pass: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>DP / Kas Masuk (Rp)</label>
              <input
                type="number"
                className="solap-cmp-input"
                placeholder="0"
                value={orderForm.dp}
                onChange={(e) => setOrderForm({ ...orderForm, dp: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Fee Mitra (Rp)</label>
              <input
                type="number"
                className="solap-cmp-input"
                placeholder="0"
                value={orderForm.fee}
                onChange={(e) => setOrderForm({ ...orderForm, fee: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Status Order</label>
              <select
                className="solap-cmp-select"
                value={orderForm.status}
                onChange={(e) => setOrderForm({ ...orderForm, status: e.target.value })}
              >
                {statusOptions.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Klien / Mitra</label>
              <input
                className="solap-cmp-input"
                placeholder="Nama klien / mitra"
                value={orderForm.client}
                onChange={(e) => setOrderForm({ ...orderForm, client: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>No. Invoice / Ref</label>
              <input
                className="solap-cmp-input"
                placeholder="INV-001"
                value={orderForm.inv}
                onChange={(e) => setOrderForm({ ...orderForm, inv: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Pajak (%)</label>
              <input
                type="number"
                step="0.5"
                className="solap-cmp-input"
                placeholder="0"
                value={orderForm.taxPct}
                onChange={(e) => setOrderForm({ ...orderForm, taxPct: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Akun Kas/Bank</label>
              <select
                className="solap-cmp-select"
                value={orderForm.acc}
                onChange={(e) => setOrderForm({ ...orderForm, acc: e.target.value })}
              >
                <option value="">-- Pilih / Kosong --</option>
                {accountOptions.map((ac) => (
                  <option key={ac} value={ac}>
                    {ac}
                  </option>
                ))}
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>BAST Foto</label>
              <select
                className="solap-cmp-select"
                value={orderForm.bast}
                onChange={(e) => setOrderForm({ ...orderForm, bast: e.target.value })}
              >
                <option value="true">YA</option>
                <option value="false">TIDAK</option>
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>HOLD Dispute</label>
              <select
                className="solap-cmp-select"
                value={orderForm.hold}
                onChange={(e) => setOrderForm({ ...orderForm, hold: e.target.value })}
              >
                <option value="false">TIDAK</option>
                <option value="true">YA</option>
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Catatan Order</label>
              <input
                className="solap-cmp-input"
                placeholder="Catatan pengiriman / termin"
                value={orderForm.note}
                onChange={(e) => setOrderForm({ ...orderForm, note: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field" style={{ justifyContent: "flex-end", flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
              <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                <Plus size={14} />
                {editOrderId ? "Update Order" : "Tambah Order"}
              </button>
              {editOrderId ? (
                <button
                  type="button"
                  className="solap-cmp-btn"
                  onClick={() => {
                    setEditOrderId(null);
                    setOrderForm(emptyOrderForm);
                  }}
                >
                  Batal
                </button>
              ) : null}
            </div>
          </form>

          {ordersFiltered.length === 0 ? (
            <div className="solap-cmp-empty">
              BELUM ADA DATA order pada periode &amp; filter pilar terpilih.
            </div>
          ) : (
            <div className="solap-cmp-table-wrap">
              <table className="solap-cmp-table">
                <thead>
                  <tr>
                    <th>ID / Sumber</th>
                    <th>Tgl / Q</th>
                    <th>Pilar</th>
                    <th>Klien / Wilayah</th>
                    <th className="solap-erp-num">Gross</th>
                    <th className="solap-erp-num">Pajak</th>
                    <th className="solap-erp-num">Pass-Through</th>
                    <th className="solap-erp-num">Net Margin</th>
                    <th className="solap-erp-num">Kas Masuk</th>
                    <th>Status &amp; Gate</th>
                    <th className="solap-erp-num">Fee Mitra</th>
                    <th>Payout</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {ordersFiltered.map((o) => {
                    const ev = evalOrderGate(o);
                    return (
                      <tr key={o.id}>
                        <td>
                          <strong>{o.id}</strong>
                          <div style={{ fontSize: 10.5, color: "#526a82" }}>
                            {o.sourceType && o.sourceType !== "manual"
                              ? `AUTO: ${o.sourceType.toUpperCase()}`
                              : "MANUAL ERP"}
                          </div>
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {o.date} ({getQuarterFromDate(o.date)})
                        </td>
                        <td>{o.pillar || "-"}</td>
                        <td>
                          <strong>{o.client || "-"}</strong>
                          <div style={{ fontSize: 11, color: "#526a82" }}>{o.region || "-"}</div>
                        </td>
                        <td className="solap-erp-num">{fmtIdr(o.gross)}</td>
                        <td className="solap-erp-num">{fmtIdr(o.taxAmt || 0)}</td>
                        <td className="solap-erp-num">{fmtIdr(o.pass)}</td>
                        <td className="solap-erp-num">{fmtIdr(ev.net)}</td>
                        <td className="solap-erp-num">{fmtIdr(o.dp)}</td>
                        <td>
                          <div>{o.status}</div>
                          <span
                            className={`solap-cmp-status ${
                              ev.gate === "LOLOS" ? "solap-cmp-status-ok" : "solap-cmp-status-danger"
                            }`}
                          >
                            {ev.gate}
                          </span>
                        </td>
                        <td className="solap-erp-num">{fmtIdr(o.fee)}</td>
                        <td>
                          <span
                            className={`solap-cmp-status ${
                              ev.ready ? "solap-cmp-status-ok" : "solap-cmp-status-danger"
                            }`}
                          >
                            {ev.ready ? "READY" : "LOCKED"}
                          </span>
                        </td>
                        <td style={{ whiteSpace: "nowrap", display: "flex", gap: 6 }}>
                          <button
                            type="button"
                            className="solap-cmp-btn"
                            onClick={() => {
                              setEditOrderId(o.id);
                              setOrderForm({
                                id: o.id,
                                date: o.date || todayStr,
                                pillar: o.pillar || "",
                                region: o.region || "",
                                gross: String(o.gross ?? ""),
                                pass: String(o.pass ?? ""),
                                dp: String(o.dp ?? ""),
                                fee: String(o.fee ?? ""),
                                status: o.status || "DELIVERED",
                                client: o.client || "",
                                inv: o.inv || "",
                                taxPct: String(o.taxPct ?? ""),
                                acc: o.acc || "",
                                bast: String(Boolean(o.bast)),
                                hold: String(Boolean(o.hold)),
                                note: o.note || "",
                              });
                            }}
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            type="button"
                            className="solap-cmp-btn solap-cmp-btn-danger"
                            onClick={() =>
                              runAction(async () => {
                                const res = await requestDeleteCompanyRecord("erpOrders", o.id, `Order ERP ${o.id}`);
                                return `Permintaan hapus ${o.id} dikirim ke CEO Approval Center (${res.approval.id}).`;
                              })
                            }
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 2: PEMBELIAN & JASA */}
      {activeTab === "purchases" ? (
        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              {editPurId ? `Edit Pembelian / Jasa: ${editPurId}` : "Tambah Pembelian (Barang/Stok) & Jasa"}
            </h3>
          </div>
          <form
            className="solap-cmp-form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                const payload = {
                  date: purForm.date || todayStr,
                  kind: purForm.kind,
                  pillar: purForm.pillar || "-",
                  vendor: purForm.vendor.trim() || "-",
                  ref: purForm.ref.trim() || "-",
                  acc: purForm.acc || "-",
                  amt: Number(purForm.amt) || 0,
                  paid: purForm.paid === "true",
                  note: purForm.note.trim() || "-",
                };
                if (editPurId) {
                  await updateCompanyRecord("purchases", editPurId, payload);
                  setEditPurId(null);
                  setPurForm(emptyPurForm);
                  return `Pembelian/Jasa ${editPurId} berhasil diperbarui.`;
                }
                const res = await createCompanyRecord("purchases", payload);
                setPurForm(emptyPurForm);
                return `${payload.kind} ${res.record.id} tersimpan.`;
              });
            }}
          >
            <div className="solap-cmp-field">
              <label>Tanggal</label>
              <input
                type="date"
                className="solap-cmp-input"
                value={purForm.date}
                onChange={(e) => setPurForm({ ...purForm, date: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Jenis</label>
              <select
                className="solap-cmp-select"
                value={purForm.kind}
                onChange={(e) => setPurForm({ ...purForm, kind: e.target.value as "BARANG" | "JASA" })}
              >
                <option value="BARANG">Pembelian Barang / Stok</option>
                <option value="JASA">Pembelian Jasa / Vendor</option>
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Pilar / Jenis Kerja</label>
              <select
                className="solap-cmp-select"
                value={purForm.pillar}
                onChange={(e) => setPurForm({ ...purForm, pillar: e.target.value })}
              >
                <option value="">-- Pilih / Kosong --</option>
                {pillarOptions.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Vendor / Supplier</label>
              <input
                className="solap-cmp-input"
                value={purForm.vendor}
                onChange={(e) => setPurForm({ ...purForm, vendor: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>No. Ref / Invoice</label>
              <input
                className="solap-cmp-input"
                value={purForm.ref}
                onChange={(e) => setPurForm({ ...purForm, ref: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Akun Kas/Bank</label>
              <select
                className="solap-cmp-select"
                value={purForm.acc}
                onChange={(e) => setPurForm({ ...purForm, acc: e.target.value })}
              >
                <option value="">-- Pilih / Kosong --</option>
                {accountOptions.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Nominal (IDR) *</label>
              <input
                type="number"
                min={1}
                required
                className="solap-cmp-input"
                value={purForm.amt}
                onChange={(e) => setPurForm({ ...purForm, amt: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Status Bayar</label>
              <select
                className="solap-cmp-select"
                value={purForm.paid}
                onChange={(e) => setPurForm({ ...purForm, paid: e.target.value })}
              >
                <option value="true">LUNAS (Kas Keluar)</option>
                <option value="false">HUTANG (Belum Bayar)</option>
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Keterangan Barang / Jasa</label>
              <input
                className="solap-cmp-input"
                value={purForm.note}
                onChange={(e) => setPurForm({ ...purForm, note: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field" style={{ justifyContent: "flex-end", flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
              <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                <Plus size={14} />
                {editPurId ? "Update Pembelian" : "Tambah Pembelian / Jasa"}
              </button>
              {editPurId ? (
                <button
                  type="button"
                  className="solap-cmp-btn"
                  onClick={() => {
                    setEditPurId(null);
                    setPurForm(emptyPurForm);
                  }}
                >
                  Batal
                </button>
              ) : null}
            </div>
          </form>

          {purchasesFiltered.length === 0 ? (
            <div className="solap-cmp-empty">BELUM ADA DATA pembelian &amp; jasa di periode terpilih.</div>
          ) : (
            <div className="solap-cmp-table-wrap">
              <table className="solap-cmp-table">
                <thead>
                  <tr>
                    <th>Tanggal / Q</th>
                    <th>Jenis</th>
                    <th>Pilar</th>
                    <th>Vendor / Ref</th>
                    <th>Keterangan</th>
                    <th>Akun</th>
                    <th>Status</th>
                    <th className="solap-erp-num">Nominal</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {purchasesFiltered.map((p) => (
                    <tr key={p.id}>
                      <td>
                        {p.date} ({getQuarterFromDate(p.date)})
                      </td>
                      <td>
                        <strong>{p.kind}</strong>
                      </td>
                      <td>{p.pillar}</td>
                      <td>
                        {p.vendor} <span style={{ fontSize: 11, color: "#526a82" }}>({p.ref})</span>
                      </td>
                      <td>{p.note}</td>
                      <td>{p.acc}</td>
                      <td>
                        <span
                          className={`solap-cmp-status ${
                            p.paid ? "solap-cmp-status-ok" : "solap-cmp-status-empty"
                          }`}
                        >
                          {p.paid ? "LUNAS" : "HUTANG"}
                        </span>
                      </td>
                      <td className="solap-erp-num">{fmtIdr(p.amt)}</td>
                      <td style={{ whiteSpace: "nowrap", display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="solap-cmp-btn"
                          onClick={() => {
                            setEditPurId(p.id);
                            setPurForm({
                              date: p.date || todayStr,
                              kind: p.kind,
                              pillar: p.pillar || "",
                              vendor: p.vendor || "",
                              ref: p.ref || "",
                              acc: p.acc || "",
                              amt: String(p.amt ?? ""),
                              paid: String(Boolean(p.paid)),
                              note: p.note || "",
                            });
                          }}
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          className="solap-cmp-btn solap-cmp-btn-danger"
                          onClick={() =>
                            runAction(async () => {
                              const res = await requestDeleteCompanyRecord(
                                "purchases",
                                p.id,
                                `Pembelian ${p.vendor}`
                              );
                              return `Permintaan hapus ${p.id} dikirim ke CEO Approval (${res.approval.id}).`;
                            })
                          }
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 3: PENDAPATAN LAIN */}
      {activeTab === "income" ? (
        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              {editIncId ? `Edit Pendapatan: ${editIncId}` : "Tambah Pendapatan Lain / Non-Order"}
            </h3>
          </div>
          <form
            className="solap-cmp-form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                const payload = {
                  date: incForm.date || todayStr,
                  cat: incForm.cat,
                  amt: Number(incForm.amt) || 0,
                  cash: incForm.cash === "true",
                  note: incForm.note.trim() || "-",
                };
                if (editIncId) {
                  await updateCompanyRecord("otherIncomes", editIncId, payload);
                  setEditIncId(null);
                  setIncForm(emptyIncForm);
                  return `Pendapatan ${editIncId} berhasil diperbarui.`;
                }
                const res = await createCompanyRecord("otherIncomes", payload);
                setIncForm(emptyIncForm);
                return `Pendapatan lain ${res.record.id} berhasil disimpan.`;
              });
            }}
          >
            <div className="solap-cmp-field">
              <label>Tanggal</label>
              <input
                type="date"
                className="solap-cmp-input"
                value={incForm.date}
                onChange={(e) => setIncForm({ ...incForm, date: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Kategori</label>
              <select
                className="solap-cmp-select"
                value={incForm.cat}
                onChange={(e) => setIncForm({ ...incForm, cat: e.target.value })}
              >
                {incCatOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Nominal (IDR) *</label>
              <input
                type="number"
                min={1}
                required
                className="solap-cmp-input"
                value={incForm.amt}
                onChange={(e) => setIncForm({ ...incForm, amt: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Masuk Kas?</label>
              <select
                className="solap-cmp-select"
                value={incForm.cash}
                onChange={(e) => setIncForm({ ...incForm, cash: e.target.value })}
              >
                <option value="true">YA (Kas Masuk)</option>
                <option value="false">TIDAK (Akrual/Piutang)</option>
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Keterangan</label>
              <input
                className="solap-cmp-input"
                value={incForm.note}
                onChange={(e) => setIncForm({ ...incForm, note: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field" style={{ justifyContent: "flex-end", flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
              <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                <Plus size={14} />
                {editIncId ? "Update Pendapatan" : "Tambah Pendapatan"}
              </button>
              {editIncId ? (
                <button
                  type="button"
                  className="solap-cmp-btn"
                  onClick={() => {
                    setEditIncId(null);
                    setIncForm(emptyIncForm);
                  }}
                >
                  Batal
                </button>
              ) : null}
            </div>
          </form>

          {incomesFiltered.length === 0 ? (
            <div className="solap-cmp-empty">BELUM ADA DATA pendapatan lain di periode terpilih.</div>
          ) : (
            <div className="solap-cmp-table-wrap">
              <table className="solap-cmp-table">
                <thead>
                  <tr>
                    <th>Tanggal / Q</th>
                    <th>Kategori</th>
                    <th>Keterangan</th>
                    <th>Kas?</th>
                    <th className="solap-erp-num">Nominal</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {incomesFiltered.map((inc) => (
                    <tr key={inc.id}>
                      <td>
                        {inc.date} ({getQuarterFromDate(inc.date)})
                      </td>
                      <td>
                        <strong>{inc.cat}</strong>
                      </td>
                      <td>{inc.note}</td>
                      <td>
                        <span
                          className={`solap-cmp-status ${
                            inc.cash ? "solap-cmp-status-ok" : "solap-cmp-status-empty"
                          }`}
                        >
                          {inc.cash ? "KAS" : "PIUTANG"}
                        </span>
                      </td>
                      <td className="solap-erp-num">{fmtIdr(inc.amt)}</td>
                      <td style={{ whiteSpace: "nowrap", display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="solap-cmp-btn"
                          onClick={() => {
                            setEditIncId(inc.id);
                            setIncForm({
                              date: inc.date || todayStr,
                              cat: inc.cat || "LAINNYA",
                              amt: String(inc.amt ?? ""),
                              cash: String(Boolean(inc.cash)),
                              note: inc.note || "",
                            });
                          }}
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          className="solap-cmp-btn solap-cmp-btn-danger"
                          onClick={() =>
                            runAction(async () => {
                              const res = await requestDeleteCompanyRecord("otherIncomes", inc.id, inc.note || inc.id);
                              return `Permintaan hapus ${inc.id} dikirim ke CEO Approval (${res.approval.id}).`;
                            })
                          }
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 4: COST LEDGER */}
      {activeTab === "costs" ? (
        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              {editCostId ? `Edit Cost Ledger: ${editCostId}` : "Tambah Cost Ledger"}
            </h3>
            <span style={{ fontSize: 12, color: "#526a82" }}>
              Biaya berstatus Paid dari Finance Expenses otomatis masuk ke ledger ini.
            </span>
          </div>
          <form
            className="solap-cmp-form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                const payload = {
                  date: costForm.date || todayStr,
                  cat: costForm.cat,
                  amt: Number(costForm.amt) || 0,
                  note: costForm.note.trim() || "-",
                };
                if (editCostId) {
                  await updateCompanyRecord("erpCosts", editCostId, payload);
                  setEditCostId(null);
                  setCostForm(emptyCostForm);
                  return `Cost ${editCostId} berhasil diperbarui.`;
                }
                const res = await createCompanyRecord("erpCosts", payload);
                setCostForm(emptyCostForm);
                return `Cost ${res.record.id} berhasil dicatat.`;
              });
            }}
          >
            <div className="solap-cmp-field">
              <label>Tanggal</label>
              <input
                type="date"
                className="solap-cmp-input"
                value={costForm.date}
                onChange={(e) => setCostForm({ ...costForm, date: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Kategori Cost</label>
              <select
                className="solap-cmp-select"
                value={costForm.cat}
                onChange={(e) => setCostForm({ ...costForm, cat: e.target.value })}
              >
                {costCatOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Nominal (IDR) *</label>
              <input
                type="number"
                min={1}
                required
                className="solap-cmp-input"
                value={costForm.amt}
                onChange={(e) => setCostForm({ ...costForm, amt: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Keterangan</label>
              <input
                className="solap-cmp-input"
                placeholder="BBM/tol rute Banten-Tangerang"
                value={costForm.note}
                onChange={(e) => setCostForm({ ...costForm, note: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field" style={{ justifyContent: "flex-end", flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
              <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                <Plus size={14} />
                {editCostId ? "Update Cost" : "Tambah Cost"}
              </button>
              {editCostId ? (
                <button
                  type="button"
                  className="solap-cmp-btn"
                  onClick={() => {
                    setEditCostId(null);
                    setCostForm(emptyCostForm);
                  }}
                >
                  Batal
                </button>
              ) : null}
            </div>
          </form>

          {costsFiltered.length === 0 ? (
            <div className="solap-cmp-empty">BELUM ADA DATA biaya di Cost Ledger periode terpilih.</div>
          ) : (
            <div className="solap-cmp-table-wrap">
              <table className="solap-cmp-table">
                <thead>
                  <tr>
                    <th>Tanggal / Q</th>
                    <th>Kategori / Sumber</th>
                    <th>Keterangan</th>
                    <th className="solap-erp-num">Nominal</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {costsFiltered.map((c) => (
                    <tr key={c.id}>
                      <td>
                        {c.date} ({getQuarterFromDate(c.date)})
                      </td>
                      <td>
                        <strong>{c.cat}</strong>
                        {c.sourceExpenseId ? (
                          <div style={{ fontSize: 10.5, color: "#0b5d94" }}>
                            AUTO EXPENSE ({c.sourceExpenseId})
                          </div>
                        ) : null}
                      </td>
                      <td>{c.note}</td>
                      <td className="solap-erp-num">{fmtIdr(c.amt)}</td>
                      <td style={{ whiteSpace: "nowrap", display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="solap-cmp-btn"
                          onClick={() => {
                            setEditCostId(c.id);
                            setCostForm({
                              date: c.date || todayStr,
                              cat: c.cat || "BIAYA_JALAN_RUTIN",
                              amt: String(c.amt ?? ""),
                              note: c.note || "",
                            });
                          }}
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          className="solap-cmp-btn solap-cmp-btn-danger"
                          onClick={() =>
                            runAction(async () => {
                              const res = await requestDeleteCompanyRecord("erpCosts", c.id, c.note || c.id);
                              return `Permintaan hapus ${c.id} dikirim ke CEO Approval (${res.approval.id}).`;
                            })
                          }
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 5: LABA RUGI (P&L) */}
      {activeTab === "pnl" ? (
        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              Laporan Laba Rugi (P&amp;L) — {activeQs.join(", ")} {year} ({pillarFilterVal})
            </h3>
          </div>
          <div className="solap-cmp-table-wrap">
            <table className="solap-cmp-table">
              <thead>
                <tr>
                  <th>Pos Laba Rugi</th>
                  <th className="solap-erp-num">Nilai (IDR)</th>
                  <th>Keterangan</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Omzet Kotor (Gross Billing)</td>
                  <td className="solap-erp-num" style={{ color: "#166534", fontWeight: 700 }}>
                    {fmtIdr(ap?.gross || 0)}
                  </td>
                  <td>Order non-CANCELLED</td>
                </tr>
                <tr>
                  <td>Pendapatan Lain / Non-Order</td>
                  <td className="solap-erp-num" style={{ color: "#166534", fontWeight: 700 }}>
                    {fmtIdr(ap?.otherIncome || 0)}
                  </td>
                  <td>Komisi / sewa / jasa tambahan</td>
                </tr>
                <tr>
                  <td>Pass-Through Cost</td>
                  <td className="solap-erp-num" style={{ color: "#991b1b", fontWeight: 700 }}>
                    -{fmtIdr(ap?.pass || 0)}
                  </td>
                  <td>Biaya langsung / vendor perjalanan</td>
                </tr>
                <tr className="solap-erp-total-row">
                  <td>Net Margin</td>
                  <td className="solap-erp-num">{fmtIdr(ap?.netMargin || 0)}</td>
                  <td>(Gross + Pendapatan Lain) - Pass-Through</td>
                </tr>
                <tr>
                  <td>Fixed Cost Dasar ({activeQs.length * 3} bln)</td>
                  <td className="solap-erp-num" style={{ color: "#991b1b", fontWeight: 700 }}>
                    -{fmtIdr(ap?.fcQ || 0)}
                  </td>
                  <td>Acuan tetap</td>
                </tr>
                <tr>
                  <td>Buffer Auto-Up (akumulasi kuartal)</td>
                  <td className="solap-erp-num" style={{ color: "#991b1b", fontWeight: 700 }}>
                    -{fmtIdr(ap?.bufferAutoUp || 0)}
                  </td>
                  <td>Sesuai kuartal aktif</td>
                </tr>
                <tr>
                  <td>Selisih Modal Masuk BEP</td>
                  <td className="solap-erp-num" style={{ color: "#991b1b", fontWeight: 700 }}>
                    -{fmtIdr(ap?.modalDeltaBepActive || 0)}
                  </td>
                  <td>
                    Delta Modal ({fmtIdr(summary?.deltaModal || 0)}) × {cfg.modalBepPct}% / 4Q
                  </td>
                </tr>
                <tr>
                  <td>Cost Ledger</td>
                  <td className="solap-erp-num" style={{ color: "#991b1b", fontWeight: 700 }}>
                    -{fmtIdr(ap?.costLedger || 0)}
                  </td>
                  <td>Biaya tercatat &amp; terbayar</td>
                </tr>
                <tr>
                  <td>Pembelian Barang &amp; Jasa</td>
                  <td className="solap-erp-num" style={{ color: "#991b1b", fontWeight: 700 }}>
                    -{fmtIdr(ap?.purchaseTotal || 0)}
                  </td>
                  <td>PO / vendor / jasa</td>
                </tr>
                <tr>
                  <td>Fee Mitra Siap Cair (READY)</td>
                  <td className="solap-erp-num" style={{ color: "#991b1b", fontWeight: 700 }}>
                    -{fmtIdr(ap?.readyFee || 0)}
                  </td>
                  <td>Order lolos Hard Gate</td>
                </tr>
                <tr className="solap-erp-total-row">
                  <td>Laba / Rugi Bersih</td>
                  <td
                    className="solap-erp-num"
                    style={{ color: (ap?.labaRugi || 0) >= 0 ? "#166534" : "#991b1b" }}
                  >
                    {fmtIdr(ap?.labaRugi || 0)}
                  </td>
                  <td>{(ap?.labaRugi || 0) >= 0 ? "UNTUNG" : "RUGI"}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* TAB 6: PILAH Q1-Q4 & PILAR */}
      {activeTab === "quarterly" ? (
        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">Rekap Terpilah per Kuartal (Q1, Q2, Q3, Q4)</h3>
          </div>
          <div className="solap-cmp-table-wrap">
            <table className="solap-cmp-table">
              <thead>
                <tr>
                  <th>Kuartal</th>
                  <th className="solap-erp-num">Omzet</th>
                  <th className="solap-erp-num">Pass-Through</th>
                  <th className="solap-erp-num">Net Margin</th>
                  <th className="solap-erp-num">Cost Ledger</th>
                  <th className="solap-erp-num">Fee READY</th>
                  <th className="solap-erp-num">Laba/Rugi</th>
                  <th className="solap-erp-num">Varians Target</th>
                </tr>
              </thead>
              <tbody>
                {(summary?.quarterRows || []).map((q) => (
                  <tr key={q.quarter} style={{ opacity: q.active ? 1 : 0.55 }}>
                    <td>
                      <strong>
                        {q.quarter} {year}
                      </strong>{" "}
                      {q.active ? <span className="solap-cmp-status solap-cmp-status-ok">AKTIF</span> : null}
                    </td>
                    <td className="solap-erp-num">{fmtIdr(q.gross)}</td>
                    <td className="solap-erp-num">{fmtIdr(q.pass)}</td>
                    <td className="solap-erp-num">{fmtIdr(q.netMargin)}</td>
                    <td className="solap-erp-num">{fmtIdr(q.costLedger)}</td>
                    <td className="solap-erp-num">{fmtIdr(q.readyFee)}</td>
                    <td
                      className="solap-erp-num"
                      style={{ color: q.labaRugi >= 0 ? "#166534" : "#991b1b", fontWeight: 700 }}
                    >
                      {fmtIdr(q.labaRugi)}
                    </td>
                    <td
                      className="solap-erp-num"
                      style={{ color: q.diffTarget < 0 ? "#991b1b" : "#166534", fontWeight: 700 }}
                    >
                      {q.pctTarget > 0 ? "+" : ""}
                      {q.pctTarget.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h4 style={{ margin: "20px 0 10px", fontSize: 14, fontWeight: 800, color: "#072947" }}>
            Breakdown per Pilar (Pada Kuartal Terpilih)
          </h4>
          {(summary?.pillarRows || []).length === 0 ? (
            <div className="solap-cmp-empty">
              BELUM ADA DATA pilar. Tambahkan pilar di Master atau melalui Order &amp; Cargo Booking.
            </div>
          ) : (
            <div className="solap-cmp-table-wrap">
              <table className="solap-cmp-table">
                <thead>
                  <tr>
                    <th>Pilar</th>
                    <th className="solap-erp-num">Order Aktif</th>
                    <th className="solap-erp-num">Omzet</th>
                    <th className="solap-erp-num">Pass-Through</th>
                    <th className="solap-erp-num">Net Margin</th>
                    <th className="solap-erp-num">Fee READY</th>
                    <th className="solap-erp-num">Fee LOCKED</th>
                  </tr>
                </thead>
                <tbody>
                  {(summary?.pillarRows || []).map((p) => (
                    <tr key={p.pillar}>
                      <td>
                        <strong>{p.pillar}</strong>
                      </td>
                      <td className="solap-erp-num">{p.orderCount}</td>
                      <td className="solap-erp-num">{fmtIdr(p.gross)}</td>
                      <td className="solap-erp-num">{fmtIdr(p.pass)}</td>
                      <td className="solap-erp-num">{fmtIdr(p.netMargin)}</td>
                      <td className="solap-erp-num">{fmtIdr(p.readyFee)}</td>
                      <td className="solap-erp-num">{fmtIdr(p.lockedFee)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 7: NERACA TAHUNAN */}
      {activeTab === "balance" ? (
        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              Neraca Tahunan (Balance Sheet) — Tahun Buku {year}
            </h3>
            <span
              className={`solap-cmp-status ${
                Math.abs(bs?.selisihNeraca || 0) <= 1 ? "solap-cmp-status-ok" : "solap-cmp-status-empty"
              }`}
            >
              {Math.abs(bs?.selisihNeraca || 0) <= 1
                ? "SEIMBANG (0)"
                : `SELISIH: ${fmtIdr(bs?.selisihNeraca || 0)}`}
            </span>
          </div>

          <div className="solap-cmp-two-col">
            <div>
              <h4 style={{ margin: "0 0 8px", fontSize: 13.5, fontWeight: 800, color: "#072947" }}>ASET</h4>
              <table className="solap-cmp-table">
                <tbody>
                  <tr>
                    <td>Kas &amp; Setara Kas (Cashflow)</td>
                    <td className="solap-erp-num">{fmtIdr(bs?.kasAkhir || 0)}</td>
                  </tr>
                  <tr>
                    <td>Piutang Usaha (Gross - DP)</td>
                    <td className="solap-erp-num">{fmtIdr(bs?.piutangUsaha || 0)}</td>
                  </tr>
                  <tr className="solap-erp-total-row">
                    <td>Total Aset</td>
                    <td className="solap-erp-num">{fmtIdr(bs?.totalAset || 0)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div>
              <h4 style={{ margin: "0 0 8px", fontSize: 13.5, fontWeight: 800, color: "#072947" }}>
                KEWAJIBAN &amp; EKUITAS
              </h4>
              <table className="solap-cmp-table">
                <tbody>
                  <tr>
                    <td>Hutang Fee Mitra READY</td>
                    <td className="solap-erp-num">{fmtIdr(bs?.hutangFeeReady || 0)}</td>
                  </tr>
                  <tr>
                    <td>Cadangan / Kewajiban LOCKED</td>
                    <td className="solap-erp-num">{fmtIdr(bs?.cadanganLocked || 0)}</td>
                  </tr>
                  <tr>
                    <td>Hutang Pembelian &amp; Jasa</td>
                    <td className="solap-erp-num">{fmtIdr(bs?.hutangPembelian || 0)}</td>
                  </tr>
                  <tr>
                    <td>Modal Awal Tetap</td>
                    <td className="solap-erp-num">{fmtIdr(bs?.modalAwal || 0)}</td>
                  </tr>
                  <tr>
                    <td>Laba / Rugi Tahun Berjalan</td>
                    <td
                      className="solap-erp-num"
                      style={{
                        color: (bs?.labaTahunBerjalan || 0) >= 0 ? "#166534" : "#991b1b",
                        fontWeight: 700,
                      }}
                    >
                      {fmtIdr(bs?.labaTahunBerjalan || 0)}
                    </td>
                  </tr>
                  <tr className="solap-erp-total-row">
                    <td>Total Kewajiban &amp; Ekuitas</td>
                    <td className="solap-erp-num">{fmtIdr(bs?.totalKewajibanEkuitas || 0)}</td>
                  </tr>
                </tbody>
              </table>

              <div className="solap-erp-alloc-box" style={{ marginTop: 14 }}>
                <strong style={{ fontSize: 13, color: "#072947" }}>
                  Edit Tahun Data (Rollover / Koreksi)
                </strong>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                  <input
                    type="number"
                    className="solap-cmp-input"
                    style={{ width: 115 }}
                    value={yrFrom}
                    onChange={(e) => setYrFrom(e.target.value)}
                  />
                  <input
                    type="number"
                    className="solap-cmp-input"
                    style={{ width: 115 }}
                    value={yrTo}
                    onChange={(e) => setYrTo(e.target.value)}
                  />
                  <button
                    type="button"
                    className="solap-cmp-btn solap-cmp-btn-primary"
                    disabled={busy}
                    onClick={() =>
                      runAction(async () => {
                        const fY = Number(yrFrom);
                        const tY = Number(yrTo);
                        const res = await shiftErpYear(fY, tY);
                        pushCloudSnapshot(res.db);
                        return `Rollover data dari ${fY} ke ${tY} selesai.`;
                      })
                    }
                  >
                    <RotateCcw size={13} />
                    Pindahkan Tahun
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 8: CASHFLOW BERJALAN */}
      {activeTab === "cashflow" ? (
        <div className="solap-cmp-card">
          <div className="solap-cmp-card-head">
            <h3 className="solap-cmp-card-title">
              Cashflow Berjalan (Tambah / Edit / Hapus Penyesuaian Kas)
            </h3>
            <button type="button" className="solap-cmp-btn" onClick={() => onNavigate("finance")}>
              Buka Finance Ledger
            </button>
          </div>
          <form
            className="solap-cmp-form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                const payload = {
                  date: cfForm.date || `${year}-01-01`,
                  ref: cfForm.ref.trim() || "KAS-ADJ",
                  type: cfForm.type,
                  amt: Number(cfForm.amt) || 0,
                  note: cfForm.note.trim() || "-",
                };
                if (editCfId) {
                  await updateCompanyRecord("cashAdjustments", editCfId, payload);
                  setEditCfId(null);
                  setCfForm(emptyCfForm);
                  return `Penyesuaian kas ${editCfId} diperbarui.`;
                }
                const res = await createCompanyRecord("cashAdjustments", payload);
                setCfForm(emptyCfForm);
                return `Penyesuaian kas ${res.record.ref} (${fmtIdr(payload.amt)}) tersimpan.`;
              });
            }}
          >
            <div className="solap-cmp-field">
              <label>Tanggal</label>
              <input
                type="date"
                className="solap-cmp-input"
                value={cfForm.date}
                onChange={(e) => setCfForm({ ...cfForm, date: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Referensi</label>
              <input
                className="solap-cmp-input"
                placeholder="KAS-ADJ-01"
                value={cfForm.ref}
                onChange={(e) => setCfForm({ ...cfForm, ref: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Jenis</label>
              <select
                className="solap-cmp-select"
                value={cfForm.type}
                onChange={(e) => setCfForm({ ...cfForm, type: e.target.value as "IN" | "OUT" })}
              >
                <option value="IN">Kas Masuk (+)</option>
                <option value="OUT">Kas Keluar (-)</option>
              </select>
            </div>
            <div className="solap-cmp-field">
              <label>Nominal (IDR) *</label>
              <input
                type="number"
                min={1}
                required
                className="solap-cmp-input"
                value={cfForm.amt}
                onChange={(e) => setCfForm({ ...cfForm, amt: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field">
              <label>Keterangan</label>
              <input
                className="solap-cmp-input"
                placeholder="Suntikan kas / koreksi mutasi"
                value={cfForm.note}
                onChange={(e) => setCfForm({ ...cfForm, note: e.target.value })}
              />
            </div>
            <div className="solap-cmp-field" style={{ justifyContent: "flex-end", flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
              <button type="submit" className="solap-cmp-btn solap-cmp-btn-primary" disabled={busy}>
                <Plus size={14} />
                {editCfId ? "Update Penyesuaian" : "Tambah Penyesuaian Kas"}
              </button>
              {editCfId ? (
                <button
                  type="button"
                  className="solap-cmp-btn"
                  onClick={() => {
                    setEditCfId(null);
                    setCfForm(emptyCfForm);
                  }}
                >
                  Batal
                </button>
              ) : null}
            </div>
          </form>

          <div className="solap-cmp-table-wrap">
            <table className="solap-cmp-table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Referensi</th>
                  <th>Jenis / Sumber</th>
                  <th className="solap-erp-num">Kas Masuk</th>
                  <th className="solap-erp-num">Kas Keluar</th>
                  <th className="solap-erp-num">Saldo Berjalan</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {(summary?.cashflow || []).map((ev, idx) => (
                  <tr key={`${ev.ref}-${ev.date}-${idx}`}>
                    <td style={{ whiteSpace: "nowrap" }}>{ev.date}</td>
                    <td>
                      <strong>{ev.ref}</strong>
                    </td>
                    <td>{ev.type}</td>
                    <td className="solap-erp-num" style={{ color: "#166534", fontWeight: 700 }}>
                      {ev.inAmt ? fmtIdr(ev.inAmt) : "-"}
                    </td>
                    <td className="solap-erp-num" style={{ color: "#991b1b", fontWeight: 700 }}>
                      {ev.outAmt ? fmtIdr(ev.outAmt) : "-"}
                    </td>
                    <td className="solap-erp-num">
                      <strong>{fmtIdr(ev.bal)}</strong>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {ev.editable && ev.id ? (
                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            type="button"
                            className="solap-cmp-btn"
                            onClick={() => {
                              const found = (db.cashAdjustments || []).find((a) => a.id === ev.id);
                              if (!found) return;
                              setEditCfId(found.id);
                              setCfForm({
                                date: found.date,
                                ref: found.ref,
                                type: found.type,
                                amt: String(found.amt),
                                note: found.note,
                              });
                            }}
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            type="button"
                            className="solap-cmp-btn solap-cmp-btn-danger"
                            onClick={() =>
                              runAction(async () => {
                                const res = await requestDeleteCompanyRecord(
                                  "cashAdjustments",
                                  ev.id!,
                                  `Penyesuaian Kas ${ev.ref}`
                                );
                                return `Permintaan hapus ${ev.ref} dikirim ke CEO Approval (${res.approval.id}).`;
                              })
                            }
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ) : (
                        <span style={{ color: "#526a82" }}>AUTO</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="solap-cmp-alert solap-cmp-alert-warn" style={{ alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <AlertTriangle size={15} />
          <span>
            <strong>Hard Gate Mitra &amp; Rekonsiliasi Neraca:</strong> Order Digital &amp; AI butuh DP &ge; 50%,
            semua order wajib BAST &amp; bebas Dispute agar Fee Mitra berstatus READY. Penghapusan permanen ledger
            melewati CEO Approval Center.
          </span>
        </div>
      </div>
    </div>
  );
}
