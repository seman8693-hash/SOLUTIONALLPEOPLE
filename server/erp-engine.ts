import type {
  CashAdjustmentRecord,
  ErpAnalyticsSummary,
  ErpCashflowEvent,
  ErpConfig,
  ErpCostRecord,
  ErpMaster,
  ErpOrderRecord,
  ErpPillarRow,
  ErpQuarterStatRow,
  OtherIncomeRecord,
  PurchaseRecord,
  QuarterCode,
} from "./types.js";

function num(val: any): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function clampMoney(val: any, fallback = 0, maxVal = 100_000_000_000): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, maxVal) : fallback;
}

function stripCtrl(val: any, maxLen: number): string {
  return String(val ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLen);
}

export function normalizeIsoDate(raw: any, fallbackDate?: string): string {
  const s = String(raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  // Support DD/MM/YYYY or D/M/YYYY from Indonesian toLocaleDateString/toLocaleString
  const idMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (idMatch) {
    const dd = idMatch[1].padStart(2, "0");
    const mm = idMatch[2].padStart(2, "0");
    const yyyy = idMatch[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  const parsed = s ? new Date(s) : null;
  if (parsed && !Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return fallbackDate || new Date().toISOString().slice(0, 10);
}

export function getQuarter(dateStr: string): QuarterCode {
  const m = Number(String(dateStr || "2026-01-01").split("-")[1] || 1);
  if (m <= 3) return "Q1";
  if (m <= 6) return "Q2";
  if (m <= 9) return "Q3";
  return "Q4";
}

export function defaultErpConfig(): ErpConfig {
  return {
    fiscalYear: new Date().getFullYear(),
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
  };
}

export function defaultErpMaster(): ErpMaster {
  return {
    pillars: [],
    orderStatuses: [],
    incCats: [],
    costCats: [],
    accounts: [],
  };
}

export function normalizeErpConfig(raw: any): ErpConfig {
  const def = defaultErpConfig();
  const c = raw && typeof raw === "object" ? raw : {};
  const validQs: QuarterCode[] = ["Q1", "Q2", "Q3", "Q4"];
  const quarters = Array.isArray(c.quarters)
    ? c.quarters.filter((q: any): q is QuarterCode => validQs.includes(q))
    : def.quarters;
  const upMode =
    c.upMode === "AUTO" || c.upMode === "MANUAL" || c.upMode === "AUTO_SYNC"
      ? c.upMode
      : "AUTO_SYNC";
  return {
    fiscalYear:
      Number.isFinite(Number(c.fiscalYear)) && Number(c.fiscalYear) >= 2000 && Number(c.fiscalYear) <= 2100
        ? Math.round(Number(c.fiscalYear))
        : def.fiscalYear,
    allYearsMode: Boolean(c.allYearsMode),
    quarters: quarters.length ? quarters : ["Q1", "Q2", "Q3", "Q4"],
    pillarFilter: stripCtrl(c.pillarFilter || "ALL", 80) || "ALL",
    modal0: clampMoney(c.modal0, 0),
    baseModal: clampMoney(c.baseModal, 0),
    targetOmzet: clampMoney(c.targetOmzet, 0),
    fc0: clampMoney(c.fc0, 0),
    startMonth: /^\d{4}-\d{2}$/.test(String(c.startMonth || "")) ? String(c.startMonth) : "",
    upMode,
    upRate: Math.max(0, Math.min(1000, num(c.upRate))),
    upManualPct: Math.max(0, Math.min(1000, num(c.upManualPct))),
    upCap: Math.max(0, Math.min(1000, num(c.upCap))),
    cmrTarget: Math.max(0, Math.min(100, num(c.cmrTarget))),
    modalBepPct: Math.max(0, Math.min(1000, num(c.modalBepPct))),
  };
}

export function normalizeErpMaster(raw: any): ErpMaster {
  const m = raw && typeof raw === "object" ? raw : {};
  const cleanList = (arr: any) =>
    Array.from(
      new Set(
        (Array.isArray(arr) ? arr : [])
          .map((x: any) => stripCtrl(x, 80))
          .filter(Boolean)
      )
    ).slice(0, 60);
  return {
    pillars: cleanList(m.pillars),
    orderStatuses: cleanList(m.orderStatuses),
    incCats: cleanList(m.incCats),
    costCats: cleanList(m.costCats),
    accounts: cleanList(m.accounts),
  };
}

export function ensureErpDbContainers(db: Record<string, any>): boolean {
  let changed = false;
  if (!db.erpConfig || typeof db.erpConfig !== "object" || Array.isArray(db.erpConfig)) {
    db.erpConfig = defaultErpConfig();
    changed = true;
  } else {
    db.erpConfig = normalizeErpConfig(db.erpConfig);
  }
  if (!db.erpMaster || typeof db.erpMaster !== "object" || Array.isArray(db.erpMaster)) {
    db.erpMaster = defaultErpMaster();
    changed = true;
  } else {
    db.erpMaster = normalizeErpMaster(db.erpMaster);
  }
  for (const key of ["erpOrders", "purchases", "otherIncomes", "erpCosts", "cashAdjustments"]) {
    if (!Array.isArray(db[key])) {
      db[key] = [];
      changed = true;
    }
  }
  return changed;
}

export function evalErpOrder(o: Partial<ErpOrderRecord>): {
  gate: "LOLOS" | "GAGAL_DP_50%" | "GAGAL_BAST" | "HOLD_DISPUTE";
  ready: boolean;
  net: number;
} {
  const gross = num(o.gross);
  const pass = num(o.pass);
  const dp = num(o.dp);
  let gate: "LOLOS" | "GAGAL_DP_50%" | "GAGAL_BAST" | "HOLD_DISPUTE" = "LOLOS";
  if (o.pillar === "Digital & AI" && dp < 0.5 * gross) gate = "GAGAL_DP_50%";
  else if (!o.bast) gate = "GAGAL_BAST";
  else if (o.hold) gate = "HOLD_DISPUTE";

  const stUp = String(o.status || "").toUpperCase();
  const isDone = ["DELIVERED", "DONE", "SELESAI", "PAID", "LUNAS", "COMPLETED"].includes(stUp) || !stUp || stUp === "-";
  const ready = isDone && gate === "LOLOS";
  return { gate, ready, net: gross - pass };
}

export function getQuarterUpPct(cfg: ErpConfig, q: QuarterCode, upRate: number, upCap: number): number {
  if (cfg.upMode === "MANUAL") {
    return Math.min(upCap, Math.max(0, num(cfg.upManualPct)));
  }
  const qIdx = { Q1: 3, Q2: 6, Q3: 9, Q4: 12 }[q] || 3;
  return Math.min(upCap, Math.max(0, (qIdx - 1) * upRate));
}

export function buildErpCashflow(
  orders: ErpOrderRecord[],
  costs: ErpCostRecord[],
  incomes: OtherIncomeRecord[],
  cfAdj: CashAdjustmentRecord[],
  modalAwal: number,
  year: number,
  purchases: PurchaseRecord[] = [],
  allYearsMode = false
): ErpCashflowEvent[] {
  const events: Array<Omit<ErpCashflowEvent, "bal">> = [];
  events.push({
    id: null,
    date: `${year}-01-01`,
    ref: "MODAL_AWAL",
    type: "Modal Tetap",
    inAmt: modalAwal,
    outAmt: 0,
    editable: false,
  });

  const matchYear = (d: string) => allYearsMode || !year || String(d || "").startsWith(String(year));
  const mapDate = (d: string) => (allYearsMode && d ? `${year}${String(d).slice(4)}` : d || `${year}-01-01`);

  for (const o of orders) {
    const stUp = String(o.status || "").toUpperCase();
    if (stUp === "CANCELLED" || stUp === "BATAL") continue;
    if (!matchYear(o.date)) continue;
    const d = mapDate(o.date);
    const e = evalErpOrder(o);
    if (num(o.dp) > 0) {
      events.push({
        id: null,
        date: d,
        ref: o.id,
        type: `DP / Kas Masuk (${o.pillar || "-"})`,
        inAmt: num(o.dp),
        outAmt: 0,
        editable: false,
      });
    }
    if (num(o.pass) > 0) {
      events.push({
        id: null,
        date: d,
        ref: o.id,
        type: "Pass-Through Cost",
        inAmt: 0,
        outAmt: num(o.pass),
        editable: false,
      });
    }
    if (e.ready && num(o.fee) > 0) {
      events.push({
        id: null,
        date: d,
        ref: o.id,
        type: "Fee Mitra (READY)",
        inAmt: 0,
        outAmt: num(o.fee),
        editable: false,
      });
    }
  }

  for (const c of costs) {
    if (!matchYear(c.date)) continue;
    events.push({
      id: null,
      date: mapDate(c.date),
      ref: c.id,
      type: `${c.cat || "COST"} — ${c.note || "-"}`,
      inAmt: 0,
      outAmt: num(c.amt),
      editable: false,
    });
  }

  for (const i of incomes) {
    if (!i.cash || !matchYear(i.date)) continue;
    events.push({
      id: null,
      date: mapDate(i.date),
      ref: i.id,
      type: `Pendapatan Lain (${i.cat || "LAINNYA"}) — ${i.note || "-"}`,
      inAmt: num(i.amt),
      outAmt: 0,
      editable: false,
    });
  }

  for (const a of cfAdj) {
    if (!matchYear(a.date)) continue;
    events.push({
      id: a.id,
      date: mapDate(a.date),
      ref: a.ref || a.id,
      type: `Penyesuaian — ${a.note || "-"}`,
      inAmt: a.type === "IN" ? num(a.amt) : 0,
      outAmt: a.type === "OUT" ? num(a.amt) : 0,
      editable: true,
    });
  }

  for (const p of purchases) {
    if (!p.paid || !matchYear(p.date)) continue;
    events.push({
      id: null,
      date: mapDate(p.date),
      ref: p.id,
      type: `${p.kind === "JASA" ? "Jasa" : "Pembelian"} (${p.vendor || "-"}) — ${p.note || "-"}`,
      inAmt: 0,
      outAmt: num(p.amt),
      editable: false,
    });
  }

  events.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  let bal = 0;
  return events.map((ev) => {
    bal += ev.inAmt - ev.outAmt;
    return { ...ev, bal };
  });
}

function computeQuarterStats(
  orders: ErpOrderRecord[],
  costs: ErpCostRecord[],
  incomes: OtherIncomeRecord[],
  purchases: PurchaseRecord[],
  cfg: ErpConfig,
  q: QuarterCode,
  upRateVal: number,
  upCapVal: number,
  cmrT: number,
  modalDeltaBepQ: number
): ErpQuarterStatRow {
  const active = orders.filter((o) => {
    const st = String(o.status || "").toUpperCase();
    return st !== "CANCELLED" && st !== "BATAL";
  });
  const gross = active.reduce((s, o) => s + num(o.gross), 0);
  const pass = active.reduce((s, o) => s + num(o.pass), 0);
  const piutang = active.reduce((s, o) => s + Math.max(0, num(o.gross) - num(o.dp)), 0);
  let readyFee = 0;
  let lockedFee = 0;
  let holdCount = 0;
  for (const o of active) {
    const e = evalErpOrder(o);
    if (e.ready) readyFee += num(o.fee);
    else lockedFee += num(o.fee);
    if (o.hold) holdCount += 1;
  }
  const costLedger = costs.reduce((s, c) => s + num(c.amt), 0);
  const purchaseTotal = purchases.reduce((s, p) => s + num(p.amt), 0);
  const fcQ = num(cfg.fc0) * 3;
  const upPct = getQuarterUpPct(cfg, q, upRateVal, upCapVal);
  const bufferAutoUp = fcQ * (upPct / 100);
  const fcBerjalan = fcQ + bufferAutoUp + costLedger + modalDeltaBepQ;
  const bepBerjalan = cmrT > 0 ? fcBerjalan / cmrT : 0;
  const otherIncome = incomes.reduce((s, i) => s + num(i.amt), 0);
  const totalRevenue = gross + otherIncome;
  const netMargin = totalRevenue - pass;
  const labaRugi = netMargin - fcBerjalan - purchaseTotal - readyFee;
  const targetQ = num(cfg.targetOmzet) * 3;
  const diffTarget = gross - targetQ;
  const pctTarget = targetQ > 0 ? (diffTarget / targetQ) * 100 : 0;

  return {
    quarter: q,
    active: cfg.quarters.includes(q),
    gross,
    otherIncome,
    totalRevenue,
    pass,
    netMargin,
    piutang,
    readyFee,
    lockedFee,
    holdCount,
    costLedger,
    purchaseTotal,
    fcQ,
    upPct,
    bufferAutoUp,
    fcBerjalan,
    bepBerjalan,
    labaRugi,
    targetQ,
    diffTarget,
    pctTarget,
  };
}

export function buildErpSummary(db: Record<string, any>): ErpAnalyticsSummary {
  const cfg = normalizeErpConfig(db.erpConfig);
  const master = normalizeErpMaster(db.erpMaster);
  const allOrders: ErpOrderRecord[] = Array.isArray(db.erpOrders) ? db.erpOrders : [];
  const allCosts: ErpCostRecord[] = Array.isArray(db.erpCosts) ? db.erpCosts : [];
  const allIncomes: OtherIncomeRecord[] = Array.isArray(db.otherIncomes) ? db.otherIncomes : [];
  const allPurchases: PurchaseRecord[] = Array.isArray(db.purchases) ? db.purchases : [];
  const allCfAdj: CashAdjustmentRecord[] = Array.isArray(db.cashAdjustments) ? db.cashAdjustments : [];

  const year = cfg.fiscalYear || new Date().getFullYear();
  const activeQuarters: QuarterCode[] = cfg.quarters.length ? cfg.quarters : ["Q1", "Q2", "Q3", "Q4"];
  const pillar = cfg.pillarFilter || "ALL";
  const allY = cfg.allYearsMode;

  const modalAwal = num(cfg.modal0);
  const targetBln = num(cfg.targetOmzet);
  const upRateVal = num(cfg.upRate);
  const upCapVal = num(cfg.upCap) > 0 ? num(cfg.upCap) : Math.max(50, upRateVal * 11);
  const cmrT = num(cfg.cmrTarget) / 100;
  const modalBepFactor = Math.max(0, num(cfg.modalBepPct) / 100);
  const deltaModal = Math.max(0, modalAwal - num(cfg.baseModal));
  const modalDeltaBepYear = deltaModal * modalBepFactor;
  const modalDeltaBepQ = modalDeltaBepYear / 4;

  const matchY = (d: string) => allY || Number(String(d || "").split("-")[0]) === year;
  const ordersYear = allOrders.filter((o) => matchY(o.date));
  const costsYear = allCosts.filter((c) => matchY(c.date));
  const incomesYear = allIncomes.filter((i) => matchY(i.date));
  const purchasesYear = allPurchases.filter((p) => matchY(p.date));

  const ordersFiltered = ordersYear.filter(
    (o) => activeQuarters.includes(getQuarter(o.date)) && (pillar === "ALL" || o.pillar === pillar)
  );
  const purchasesFiltered = purchasesYear.filter(
    (p) => activeQuarters.includes(getQuarter(p.date)) && (pillar === "ALL" || p.pillar === pillar)
  );

  const allQs: QuarterCode[] = ["Q1", "Q2", "Q3", "Q4"];
  const quarterRows: ErpQuarterStatRow[] = allQs.map((q) => {
    const oq = ordersYear.filter((o) => getQuarter(o.date) === q && (pillar === "ALL" || o.pillar === pillar));
    const cq = costsYear.filter((c) => getQuarter(c.date) === q);
    const iq = incomesYear.filter((i) => getQuarter(i.date) === q);
    const pq = purchasesYear.filter((p) => getQuarter(p.date) === q && (pillar === "ALL" || p.pillar === pillar));
    return computeQuarterStats(oq, cq, iq, pq, cfg, q, upRateVal, upCapVal, cmrT, modalDeltaBepQ);
  });

  let sumGross = 0;
  let sumPass = 0;
  let sumNet = 0;
  let sumCost = 0;
  let sumPur = 0;
  let sumOtherInc = 0;
  let sumFcQ = 0;
  let sumAutoUp = 0;
  let sumReady = 0;
  let sumLocked = 0;
  let sumPiutang = 0;
  let sumHold = 0;
  let sumLaba = 0;
  let sumBep = 0;

  for (const sq of quarterRows) {
    if (!sq.active) continue;
    sumGross += sq.gross;
    sumPass += sq.pass;
    sumNet += sq.netMargin;
    sumCost += sq.costLedger;
    sumPur += sq.purchaseTotal;
    sumOtherInc += sq.otherIncome;
    sumFcQ += sq.fcQ;
    sumAutoUp += sq.bufferAutoUp;
    sumReady += sq.readyFee;
    sumLocked += sq.lockedFee;
    sumPiutang += sq.piutang;
    sumHold += sq.holdCount;
    sumLaba += sq.labaRugi;
    sumBep += sq.bepBerjalan;
  }

  const targetSelected = targetBln * activeQuarters.length * 3;
  const diffTarget = sumGross - targetSelected;
  const pctVar = targetSelected > 0 ? (diffTarget / targetSelected) * 100 : 0;

  const pillarSet = new Set<string>(master.pillars);
  for (const o of ordersFiltered) {
    if (o.pillar && o.pillar !== "-") pillarSet.add(o.pillar);
  }
  const pillarRows: ErpPillarRow[] = Array.from(pillarSet).map((p) => {
    const op = ordersFiltered.filter((o) => {
      const st = String(o.status || "").toUpperCase();
      return st !== "CANCELLED" && st !== "BATAL" && o.pillar === p;
    });
    const g = op.reduce((s, o) => s + num(o.gross), 0);
    const pa = op.reduce((s, o) => s + num(o.pass), 0);
    let rFee = 0;
    let lFee = 0;
    for (const o of op) {
      const e = evalErpOrder(o);
      if (e.ready) rFee += num(o.fee);
      else lFee += num(o.fee);
    }
    return {
      pillar: p,
      orderCount: op.length,
      gross: g,
      pass: pa,
      netMargin: g - pa,
      readyFee: rFee,
      lockedFee: lFee,
    };
  });

  const stokCap = modalAwal * 0.5;
  const sisaStok = stokCap - sumPass;
  const jalanCap = modalAwal * 0.25;
  const bastCap = modalAwal * 0.15;
  const klaimCap = modalAwal * 0.1;

  // Cashflow & Full-Year Balance Sheet
  const cashflow = buildErpCashflow(
    allOrders,
    allCosts,
    allIncomes,
    allCfAdj,
    modalAwal,
    year,
    allPurchases,
    allY
  );
  const kasAkhir = cashflow.length ? cashflow[cashflow.length - 1].bal : 0;

  // Unfiltered full-year stats for Balance Sheet
  let yGross = 0;
  let yPass = 0;
  let yCost = 0;
  let yFc = 0;
  let yUp = 0;
  let yReady = 0;
  let yLocked = 0;
  let yPiutang = 0;
  for (const q of allQs) {
    const sq = computeQuarterStats(
      ordersYear.filter((o) => getQuarter(o.date) === q),
      costsYear.filter((c) => getQuarter(c.date) === q),
      incomesYear.filter((i) => getQuarter(i.date) === q),
      purchasesYear.filter((p) => getQuarter(p.date) === q),
      cfg,
      q,
      upRateVal,
      upCapVal,
      cmrT,
      modalDeltaBepQ
    );
    yGross += sq.gross;
    yPass += sq.pass;
    yCost += sq.costLedger;
    yFc += sq.fcQ;
    yUp += sq.bufferAutoUp;
    yReady += sq.readyFee;
    yLocked += sq.lockedFee;
    yPiutang += sq.piutang;
  }
  const yPurAll = purchasesYear.reduce((s, p) => s + num(p.amt), 0);
  const yHutangPur = purchasesYear.filter((p) => !p.paid).reduce((s, p) => s + num(p.amt), 0);
  const yIncAll = incomesYear.reduce((s, i) => s + num(i.amt), 0);
  const yLaba = yGross + yIncAll - yPass - (yFc + yUp + yCost + yPurAll + yReady);

  const totalAset = kasAkhir + yPiutang;
  const totalLiab = yReady + yLocked + yHutangPur;
  const ekuitasTotal = modalAwal + yLaba;
  const totalKewajibanEkuitas = totalLiab + ekuitasTotal;
  const selisihNeraca = totalAset - totalKewajibanEkuitas;

  return {
    fiscalYear: year,
    allYearsMode: allY,
    activeQuarters,
    pillarFilter: pillar,
    deltaModal,
    modalDeltaBepYear,
    modalDeltaBepQ,
    activePeriodSummary: {
      gross: sumGross,
      pass: sumPass,
      netMargin: sumNet,
      costLedger: sumCost,
      purchaseTotal: purchasesFiltered.reduce((s, p) => s + num(p.amt), 0) || sumPur,
      otherIncome: sumOtherInc,
      fcQ: sumFcQ,
      bufferAutoUp: sumAutoUp,
      modalDeltaBepActive: modalDeltaBepQ * activeQuarters.length,
      readyFee: sumReady,
      lockedFee: sumLocked,
      holdCount: sumHold,
      piutang: sumPiutang,
      bepBerjalan: sumBep,
      labaRugi: sumLaba,
      targetSelected,
      diffTarget,
      pctVar,
    },
    allocation: {
      stokCap,
      sisaStok,
      jalanCap,
      bastCap,
      klaimCap,
    },
    balanceSheet: {
      kasAkhir,
      piutangUsaha: yPiutang,
      totalAset,
      hutangFeeReady: yReady,
      cadanganLocked: yLocked,
      hutangPembelian: yHutangPur,
      modalAwal,
      labaTahunBerjalan: yLaba,
      totalKewajibanEkuitas,
      selisihNeraca,
    },
    quarterRows,
    pillarRows,
    cashflow,
    totalOrdersCount: allOrders.length,
    yearOrdersCount: ordersYear.length,
    filteredOrdersCount: ordersFiltered.length,
  };
}

/**
 * Automatic Cross-Module Synchronization Engine (Idempotent)
 * Links: Cargo Bookings <-> Cargo Shipments <-> Cargo Invoices <-> CRM Orders <-> Receivables <-> Transactions <-> Expenses <-> Mini-ERP Orders & Cost Ledger
 */
export function syncEcosystemConnections(db: Record<string, any>): boolean {
  let mutated = ensureErpDbContainers(db);

  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);

  const bookings: any[] = Array.isArray(db.bookings) ? db.bookings : [];
  const shipments: any[] = Array.isArray(db.shipments) ? db.shipments : [];
  const sales: any[] = Array.isArray(db.sales) ? db.sales : [];
  const expenses: any[] = Array.isArray(db.expenses) ? db.expenses : [];
  const transactions: any[] = Array.isArray(db.transactions) ? [...db.transactions] : [];
  const receivables: any[] = Array.isArray(db.receivables) ? [...db.receivables] : [];
  const orders: any[] = Array.isArray(db.orders) ? [...db.orders] : [];
  const erpOrders: ErpOrderRecord[] = Array.isArray(db.erpOrders) ? [...db.erpOrders] : [];
  const erpCosts: ErpCostRecord[] = Array.isArray(db.erpCosts) ? [...db.erpCosts] : [];
  const erpMaster: ErpMaster = normalizeErpMaster(db.erpMaster);

  const findShipmentFor = (bookingId?: string, shipmentId?: string, invId?: string) => {
    return shipments.find(
      (sh) =>
        (shipmentId && sh?.id === shipmentId) ||
        (bookingId && sh?.bookingId === bookingId) ||
        (invId && (sh?.invoiceId === invId || sh?.id === invId))
    );
  };
  const isShipDelivered = (sh: any) =>
    Boolean(sh && ["selesai", "terkirim", "delivered", "closed", "pod"].includes(String(sh.status || "").toLowerCase()));

  const ensurePillar = (p: string) => {
    if (p && p !== "-" && !erpMaster.pillars.includes(p)) {
      erpMaster.pillars.push(p);
      mutated = true;
    }
  };

  // 1. Confirmed / Issued Cargo Bookings -> CRM Orders & Mini-ERP Orders
  for (const b of bookings) {
    if (!b?.id) continue;
    const st = String(b.status || "").toLowerCase();
    if (st !== "confirmed" && st !== "issued") continue;
    const gross = clampMoney(b.totalTagihan || b.ongkirBorongan, 0);
    const linkedShip = findShipmentFor(b.id, b.shipmentId, b.invoiceId);
    const delivered = isShipDelivered(linkedShip);
    const dateStr = normalizeIsoDate(b.issuedAt || b.createdAt, todayStr);

    // Sync CRM Order
    let ordIdx = orders.findIndex((o) => o?.bookingId === b.id || o?.id === `ORD-${b.id}`);
    if (ordIdx < 0 && gross > 0) {
      orders.unshift({
        id: `ORD-${b.id}`,
        bookingId: b.id,
        invoiceId: b.invoiceId || "",
        customerName: stripCtrl(b.pengirim || "Pelanggan Cargo", 140) || "Pelanggan Cargo",
        description: `${String(b.tipeMuatan || "LTL").toUpperCase()} ${b.moda || "darat"}: ${b.asal || "-"} -> ${b.tujuan || "-"}`,
        amount: gross,
        vendorCost: 0,
        grossMargin: gross,
        status: delivered ? "completed" : "confirmed",
        orderDate: dateStr,
        updatedAt: nowIso,
      });
      mutated = true;
    } else if (ordIdx >= 0 && !orders[ordIdx].invoiceId) {
      const existingOrd = orders[ordIdx];
      const nextStatus = delivered ? "completed" : existingOrd.status || "confirmed";
      if (b.invoiceId || existingOrd.status !== nextStatus || (gross > 0 && num(existingOrd.amount) === 0)) {
        orders[ordIdx] = {
          ...existingOrd,
          invoiceId: b.invoiceId || existingOrd.invoiceId || "",
          amount: gross > 0 ? gross : num(existingOrd.amount),
          status: nextStatus,
          updatedAt: nowIso,
        };
        mutated = true;
      }
    }

    // If booking has an invoice, step 2 handles the ERP Order so they merge cleanly
    const hasLinkedSale = sales.some(
      (s) => s?.id && (s.id === b.invoiceId || s.bookingId === b.id || s.refId === b.id)
    );
    if (!hasLinkedSale && gross > 0) {
      const erpIdx = erpOrders.findIndex(
        (eo) => eo.bookingId === b.id || eo.id === `ERP-${b.id}`
      );
      const nextStatus = delivered ? "DELIVERED" : st === "issued" ? "IN_TRANSIT" : "DROP_VERIFIED";
      if (erpIdx < 0) {
        ensurePillar("Logistics");
        erpOrders.unshift({
          id: `ERP-${b.id}`,
          date: dateStr,
          pillar: "Logistics",
          region: stripCtrl(b.tujuan || "-", 100) || "-",
          client: stripCtrl(b.pengirim || "-", 140) || "-",
          inv: stripCtrl(b.noIssued || b.id, 80) || b.id,
          acc: erpMaster.accounts[0] || "-",
          note: `Auto-Sync Booking ${b.id} (${b.asal || "-"} → ${b.tujuan || "-"})`,
          taxPct: 0,
          taxAmt: 0,
          gross,
          pass: 0,
          dp: 0,
          fee: 0,
          status: nextStatus,
          bast: delivered,
          hold: false,
          sourceType: "booking",
          sourceId: b.id,
          bookingId: b.id,
          shipmentId: linkedShip?.id || b.shipmentId || "",
          updatedAt: nowIso,
        });
        mutated = true;
      } else {
        const cur = erpOrders[erpIdx];
        if (cur.status !== nextStatus || (delivered && !cur.bast) || cur.gross !== gross) {
          erpOrders[erpIdx] = {
            ...cur,
            gross: gross > 0 ? gross : cur.gross,
            status: cur.status === "CANCELLED" ? "CANCELLED" : nextStatus,
            bast: cur.bast || delivered,
            shipmentId: linkedShip?.id || b.shipmentId || cur.shipmentId || "",
            updatedAt: nowIso,
          };
          mutated = true;
        }
      }
    }
  }

  // 2. Cargo Invoices (sales) -> CRM Orders, Receivables, Income Transactions & Mini-ERP Orders
  for (const s of sales) {
    if (!s?.id || s?.status === "cancelled") continue;
    const gross = clampMoney(s.totalTagihan || s.hargaJual, 0);
    if (gross <= 0) continue;
    const dp =
      s.status === "lunas"
        ? gross
        : s.status === "dp"
        ? Math.min(gross, clampMoney(s.dpAmount, 0))
        : 0;
    const passFromSale =
      num(s.hargaModal) > 0
        ? Math.min(gross, num(s.hargaModal))
        : s.untung !== undefined && num(s.untung) >= 0 && num(s.untung) <= gross
        ? Math.max(0, gross - num(s.untung))
        : 0;
    const linkedBkId = String(
      s.bookingId || (s.refId && bookings.some((bk) => bk?.id === s.refId) ? s.refId : "") || ""
    );
    const linkedShip = findShipmentFor(linkedBkId, s.shipmentId, s.id);
    const delivered = isShipDelivered(linkedShip);
    const dateStr = normalizeIsoDate(s.tanggal || s.createdAt, todayStr);
    const clientName = stripCtrl(s.pembeli || "Pelanggan Cargo", 140) || "Pelanggan Cargo";

    // CRM Order sync
    const ordIdx = orders.findIndex(
      (o) =>
        o?.invoiceId === s.id ||
        (linkedBkId && o?.bookingId === linkedBkId) ||
        o?.id === `ORD-${s.id}`
    );
    const targetOrdStatus = delivered || s.status === "lunas" ? "completed" : "confirmed";
    if (ordIdx < 0) {
      orders.unshift({
        id: `ORD-${s.id}`,
        bookingId: linkedBkId,
        invoiceId: s.id,
        customerName: clientName,
        description: stripCtrl(s.nama || `Invoice Cargo ${s.id}`, 240),
        amount: gross,
        vendorCost: passFromSale,
        grossMargin: gross - passFromSale,
        status: targetOrdStatus,
        orderDate: dateStr,
        updatedAt: nowIso,
      });
      mutated = true;
    } else {
      const curO = orders[ordIdx];
      const nextVendorCost = curO.vendorCost > 0 ? curO.vendorCost : passFromSale;
      if (
        curO.invoiceId !== s.id ||
        num(curO.amount) !== gross ||
        curO.status !== targetOrdStatus
      ) {
        orders[ordIdx] = {
          ...curO,
          bookingId: curO.bookingId || linkedBkId,
          invoiceId: s.id,
          amount: gross,
          vendorCost: nextVendorCost,
          grossMargin: gross - nextVendorCost,
          status: curO.status === "cancelled" ? "cancelled" : targetOrdStatus,
          updatedAt: nowIso,
        };
        mutated = true;
      }
    }

    // Receivable sync
    const balance = Math.max(0, gross - dp);
    const arStatus = balance === 0 ? "paid" : dp > 0 ? "partial" : "open";
    const arIdx = receivables.findIndex(
      (r) => r?.invoiceId === s.id || r?.id === `AR-${s.id}`
    );
    if (arIdx < 0) {
      receivables.unshift({
        id: `AR-${s.id}`,
        customerName: clientName,
        invoiceId: s.id,
        bookingId: linkedBkId,
        amount: gross,
        paidAmount: dp,
        balance,
        dueDate: dateStr,
        status: arStatus,
        notes: `Piutang otomatis dari Invoice ${s.id}`,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      mutated = true;
    } else {
      const curAr = receivables[arIdx];
      if (num(curAr.amount) !== gross || num(curAr.paidAmount) !== dp || curAr.status !== arStatus) {
        receivables[arIdx] = {
          ...curAr,
          customerName: clientName,
          amount: gross,
          paidAmount: dp,
          balance,
          status: arStatus,
          updatedAt: nowIso,
        };
        mutated = true;
      }
    }

    // Transaction sync (when cash entered via Lunas / DP)
    if (dp > 0) {
      const txIdx = transactions.findIndex(
        (t) => t?.refId === s.id || t?.id === `TRX-${s.id}`
      );
      const paySt = dp >= gross ? "paid" : "partial";
      if (txIdx < 0) {
        transactions.unshift({
          id: `TRX-${s.id}`,
          date: dateStr,
          type: "income",
          category: "Cargo Operations",
          description: `Pembayaran Invoice ${s.id} (${clientName})`,
          amount: dp,
          paymentStatus: paySt,
          paidAmount: dp,
          supportingEvidence: s.id,
          responsiblePerson: "SOLAP Auto-Sync",
          refId: s.id,
          sourceModule: "Invoice Cargo (Auto-Sync)",
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        mutated = true;
      } else {
        const curT = transactions[txIdx];
        if (num(curT.amount) !== dp || num(curT.paidAmount) !== dp || curT.paymentStatus !== paySt) {
          transactions[txIdx] = {
            ...curT,
            amount: dp,
            paidAmount: dp,
            paymentStatus: paySt,
            updatedAt: nowIso,
          };
          mutated = true;
        }
      }
    }

    // Mini-ERP Order sync (upgrade booking ERP order if one exists)
    const erpIdx = erpOrders.findIndex(
      (eo) =>
        eo.invoiceId === s.id ||
        eo.id === `ERP-${s.id}` ||
        (linkedBkId && (eo.bookingId === linkedBkId || eo.id === `ERP-${linkedBkId}`))
    );
    const nextErpStatus = delivered
      ? "DELIVERED"
      : s.status === "lunas"
      ? "PAID"
      : "IN_TRANSIT";
    if (erpIdx < 0) {
      ensurePillar("Logistics");
      erpOrders.unshift({
        id: `ERP-${s.id}`,
        date: dateStr,
        pillar: "Logistics",
        region: stripCtrl(linkedShip?.tujuan || s.tujuan || "-", 100) || "-",
        client: clientName,
        inv: s.id,
        acc: erpMaster.accounts[0] || "-",
        note: stripCtrl(s.nama || `Invoice Cargo ${s.id}`, 240),
        taxPct: 0,
        taxAmt: 0,
        gross,
        pass: passFromSale,
        dp,
        fee: 0,
        status: nextErpStatus,
        bast: delivered,
        hold: false,
        sourceType: "sale",
        sourceId: s.id,
        bookingId: linkedBkId,
        invoiceId: s.id,
        shipmentId: linkedShip?.id || s.shipmentId || "",
        updatedAt: nowIso,
      });
      mutated = true;
    } else {
      const curEo = erpOrders[erpIdx];
      const keepPass = curEo.pass > 0 ? curEo.pass : passFromSale;
      const keepBast = curEo.bast || delivered;
      if (
        curEo.invoiceId !== s.id ||
        curEo.gross !== gross ||
        curEo.dp !== dp ||
        curEo.status !== nextErpStatus ||
        curEo.bast !== keepBast
      ) {
        erpOrders[erpIdx] = {
          ...curEo,
          sourceType: "sale",
          invoiceId: s.id,
          inv: s.id,
          client: clientName,
          gross,
          pass: keepPass,
          dp,
          status: curEo.status === "CANCELLED" ? "CANCELLED" : nextErpStatus,
          bast: keepBast,
          shipmentId: linkedShip?.id || s.shipmentId || curEo.shipmentId || "",
          updatedAt: nowIso,
        };
        mutated = true;
      }
    }
  }

  // 3. Standalone CRM Orders (not linked to booking or sale) -> Mini-ERP Orders
  for (const o of orders) {
    if (!o?.id || o?.status === "cancelled" || o.invoiceId || o.bookingId) continue;
    const gross = clampMoney(o.amount, 0);
    if (gross <= 0) continue;
    const linkedAr = receivables.find(
      (r) => r?.notes && String(r.notes).includes(o.id)
    );
    const dp = linkedAr ? Math.min(gross, num(linkedAr.paidAmount)) : 0;
    const erpIdx = erpOrders.findIndex(
      (eo) => eo.orderId === o.id || eo.id === `ERP-${o.id}`
    );
    const stMap =
      o.status === "completed" ? "DELIVERED" : o.status === "in_progress" ? "IN_TRANSIT" : "DROP_VERIFIED";
    if (erpIdx < 0) {
      ensurePillar("Logistics");
      erpOrders.unshift({
        id: `ERP-${o.id}`,
        date: normalizeIsoDate(o.orderDate, todayStr),
        pillar: "Logistics",
        region: "-",
        client: stripCtrl(o.customerName || "-", 140) || "-",
        inv: o.quotationId || o.id,
        acc: erpMaster.accounts[0] || "-",
        note: stripCtrl(o.description || o.id, 240),
        taxPct: 0,
        taxAmt: 0,
        gross,
        pass: clampMoney(o.vendorCost, 0),
        dp,
        fee: 0,
        status: stMap,
        bast: o.status === "completed",
        hold: false,
        sourceType: "order",
        sourceId: o.id,
        orderId: o.id,
        updatedAt: nowIso,
      });
      mutated = true;
    } else {
      const curEo = erpOrders[erpIdx];
      if (curEo.gross !== gross || (dp > curEo.dp && dp <= gross)) {
        erpOrders[erpIdx] = {
          ...curEo,
          gross,
          dp: Math.max(curEo.dp, dp),
          updatedAt: nowIso,
        };
        mutated = true;
      }
    }
  }

  // 4. Finance Management Expenses -> Mini-ERP Cost Ledger (idempotent via sourceExpenseId)
  const expCatMap: Record<string, string> = {
    fixed: "FIXED_COST",
    admin: "ADMIN_BANK",
    marketing: "MARKETING",
    variable: "BIAYA_JALAN_RUTIN",
    vendor: "BIAYA_VENDOR",
    cogs: "COGS_CARGO",
  };
  const validExpIds = new Set(expenses.map((e) => e?.id).filter(Boolean));
  // Remove orphaned mirrored costs if an expense was deleted via approval
  const filteredCosts = erpCosts.filter(
    (c) => !c.sourceExpenseId || validExpIds.has(c.sourceExpenseId)
  );
  if (filteredCosts.length !== erpCosts.length) {
    mutated = true;
  }
  for (const e of expenses) {
    if (!e?.id) continue;
    const amt = clampMoney(e.amount, 0);
    if (amt <= 0) continue;
    const dateStr = normalizeIsoDate(e.date, todayStr);
    const cat = expCatMap[String(e.category || "variable")] || "BIAYA_JALAN_RUTIN";
    const cIdx = filteredCosts.findIndex(
      (c) => c.sourceExpenseId === e.id || c.id === `COST-${e.id}`
    );
    if (cIdx < 0) {
      filteredCosts.unshift({
        id: `COST-${e.id}`,
        date: dateStr,
        cat,
        amt,
        note: stripCtrl(e.description || e.vendorName || e.id, 240),
        sourceExpenseId: e.id,
        updatedAt: nowIso,
      });
      mutated = true;
    } else {
      const curC = filteredCosts[cIdx];
      if (curC.amt !== amt || curC.date !== dateStr || curC.cat !== cat) {
        filteredCosts[cIdx] = {
          ...curC,
          date: dateStr,
          cat,
          amt,
          note: stripCtrl(e.description || e.vendorName || e.id, 240),
          updatedAt: nowIso,
        };
        mutated = true;
      }
    }
  }

  // 5. Cross-Module CRM Customers Auto-Sync (bookings, sales, leads, orders, erpOrders -> db.customers)
  const existingCustomers: any[] = Array.isArray(db.customers) ? db.customers : [];
  const normPhone = (raw: any) => {
    const digits = String(raw || "").replace(/\D+/g, "");
    if (!digits) return "";
    if (digits.startsWith("62")) return "0" + digits.slice(2);
    return digits;
  };
  const normName = (raw: any) => stripCtrl(raw, 140).toLowerCase();

  type CustDraft = {
    id: string;
    nama: string;
    hp: string;
    email: string;
    perusahaan: string;
    alamat: string;
    kota: string;
    segmen: string;
    sumber: string;
    pic: string;
    npwp: string;
    catatan: string;
    status: "active" | "prospek" | "vip" | "inactive";
    totalOrders: number;
    totalRevenue: number;
    lastOrderDate: string;
    sources: Set<string>;
    createdAt: string;
    updatedAt: string;
    extra: Record<string, any>;
  };

  const custList: CustDraft[] = [];
  const phoneIndex = new Map<string, number>();
  const nameIndex = new Map<string, number>();

  const registerIndices = (c: CustDraft, idx: number) => {
    const pKey = normPhone(c.hp);
    const nKey = normName(c.nama);
    if (pKey && pKey.length >= 6 && !phoneIndex.has(pKey)) phoneIndex.set(pKey, idx);
    if (nKey && nKey !== "-" && nKey !== "pelanggan" && nKey !== "pelanggan cargo" && !nameIndex.has(nKey)) {
      nameIndex.set(nKey, idx);
    }
  };

  for (let i = 0; i < existingCustomers.length; i++) {
    const raw = existingCustomers[i];
    if (!raw || typeof raw !== "object") continue;
    const nama = stripCtrl(raw.nama || raw.name || "", 140);
    if (!nama) continue;
    const hp = stripCtrl(raw.hp || raw.phone || "", 40);
    const draft: CustDraft = {
      id: stripCtrl(raw.id || `CUST-${100 + i}`, 60),
      nama,
      hp,
      email: stripCtrl(raw.email || "", 120),
      perusahaan: stripCtrl(raw.perusahaan || raw.companyName || "", 140),
      alamat: stripCtrl(raw.alamat || raw.address || "", 300),
      kota: stripCtrl(raw.kota || raw.tujuan || raw.region || "", 120),
      segmen: stripCtrl(raw.segmen || "", 80),
      sumber: stripCtrl(raw.sumber || "", 80),
      pic: stripCtrl(raw.pic || "", 100),
      npwp: stripCtrl(raw.npwp || "", 60),
      catatan: stripCtrl(raw.catatan || "", 400),
      status: ["active", "prospek", "vip", "inactive"].includes(String(raw.status))
        ? raw.status
        : "active",
      totalOrders: 0,
      totalRevenue: 0,
      lastOrderDate: stripCtrl(raw.lastOrderDate || "", 20),
      sources: new Set(
        String(raw.autoSyncedFrom || "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean)
      ),
      createdAt: String(raw.createdAt || nowIso),
      updatedAt: String(raw.updatedAt || nowIso),
      extra: { ...raw },
    };
    const idx = custList.length;
    custList.push(draft);
    registerIndices(draft, idx);
  }

  const upsertCustomer = (input: {
    nama: string;
    hp?: string;
    email?: string;
    perusahaan?: string;
    alamat?: string;
    kota?: string;
    sumber?: string;
    segmen?: string;
    catatan?: string;
    status?: "active" | "prospek" | "vip" | "inactive";
    sourceTag: string;
    orderDate?: string;
    addOrderCount?: number;
    addRevenue?: number;
  }) => {
    const cleanName = stripCtrl(input.nama, 140);
    if (!cleanName || cleanName === "-" || cleanName.toLowerCase() === "pelanggan cargo") return;
    const cleanHp = stripCtrl(input.hp || "", 40);
    const pKey = normPhone(cleanHp);
    const nKey = normName(cleanName);

    let idx = pKey && pKey.length >= 6 ? phoneIndex.get(pKey) : undefined;
    if (idx === undefined && nKey) idx = nameIndex.get(nKey);

    if (idx === undefined) {
      const created: CustDraft = {
        id: `CUST-${Date.now().toString().slice(-5)}-${custList.length + 1}`,
        nama: cleanName,
        hp: cleanHp,
        email: stripCtrl(input.email || "", 120),
        perusahaan: stripCtrl(input.perusahaan || "", 140),
        alamat: stripCtrl(input.alamat || "", 300),
        kota: stripCtrl(input.kota || "", 120),
        segmen: stripCtrl(input.segmen || "UMKM / Umum", 80),
        sumber: stripCtrl(input.sumber || input.sourceTag, 80),
        pic: "",
        npwp: "",
        catatan: stripCtrl(input.catatan || "", 400),
        status: input.status || "active",
        totalOrders: Math.max(0, num(input.addOrderCount)),
        totalRevenue: Math.max(0, num(input.addRevenue)),
        lastOrderDate: input.orderDate || "",
        sources: new Set([input.sourceTag]),
        createdAt: nowIso,
        updatedAt: nowIso,
        extra: {},
      };
      idx = custList.length;
      custList.push(created);
      registerIndices(created, idx);
    } else {
      const cur = custList[idx];
      if (!cur.hp && cleanHp) cur.hp = cleanHp;
      if (!cur.email && input.email) cur.email = stripCtrl(input.email, 120);
      if (!cur.perusahaan && input.perusahaan) cur.perusahaan = stripCtrl(input.perusahaan, 140);
      if (!cur.alamat && input.alamat) cur.alamat = stripCtrl(input.alamat, 300);
      if (!cur.kota && input.kota) cur.kota = stripCtrl(input.kota, 120);
      if (!cur.sumber && input.sumber) cur.sumber = stripCtrl(input.sumber, 80);
      if (!cur.segmen && input.segmen) cur.segmen = stripCtrl(input.segmen, 80);
      if (!cur.catatan && input.catatan) cur.catatan = stripCtrl(input.catatan, 400);
      if (input.status === "active" && cur.status === "prospek") cur.status = "active";
      cur.totalOrders += Math.max(0, num(input.addOrderCount));
      cur.totalRevenue += Math.max(0, num(input.addRevenue));
      if (input.orderDate && (!cur.lastOrderDate || input.orderDate > cur.lastOrderDate)) {
        cur.lastOrderDate = input.orderDate;
      }
      cur.sources.add(input.sourceTag);
      registerIndices(cur, idx);
    }
  };

  // Track which bookings are already billed in sales so order counts & revenue don't double-count
  const saleBookingIds = new Set<string>();
  for (const s of sales) {
    if (s?.bookingId) saleBookingIds.add(String(s.bookingId));
    if (s?.refId) saleBookingIds.add(String(s.refId));
  }

  for (const s of sales) {
    if (!s?.id || s?.status === "cancelled") continue;
    const rev = clampMoney(s.totalTagihan || s.hargaJual, 0);
    const dStr = normalizeIsoDate(s.tanggal || s.createdAt, todayStr);
    upsertCustomer({
      nama: s.pembeli || "",
      hp: s.hpPembeli || s.hp || "",
      alamat: s.alamat || "",
      kota: s.tujuan || "",
      sumber: s.sumber === "booking" ? "Booking Online" : "Invoice Cargo",
      sourceTag: "Invoice Cargo",
      orderDate: dStr,
      addOrderCount: 1,
      addRevenue: rev,
    });
  }

  for (const b of bookings) {
    if (!b?.id || String(b.status || "").toLowerCase() === "cancelled") continue;
    const st = String(b.status || "").toLowerCase();
    const isCounted = (st === "confirmed" || st === "issued") && !saleBookingIds.has(b.id);
    const rev = isCounted ? clampMoney(b.totalTagihan || b.ongkirBorongan, 0) : 0;
    const dStr = normalizeIsoDate(b.issuedAt || b.createdAt, todayStr);
    upsertCustomer({
      nama: b.pengirim || "",
      hp: b.hp || "",
      email: b.email || "",
      alamat: b.alamatPickup || "",
      kota: b.tujuan || "",
      sumber: b.sumber === "admin" ? "Admin Cargo" : "Booking Website",
      segmen: b.tipeMuatan === "ftl" ? "Korporat / FTL" : "Reguler LTL",
      status: st === "pending" ? "prospek" : "active",
      sourceTag: "Booking Cargo",
      orderDate: isCounted ? dStr : "",
      addOrderCount: isCounted ? 1 : 0,
      addRevenue: rev,
    });
  }

  for (const l of Array.isArray(db.leads) ? db.leads : []) {
    if (!l?.customerName) continue;
    upsertCustomer({
      nama: l.customerName,
      hp: l.contact || "",
      perusahaan: l.companyName || "",
      sumber: l.campaignId ? `Kampanye ${l.campaignId}` : "Sales CRM Lead",
      segmen: /ftl|truk|wingbox|fuso|tronton|pabrik|pt\b|cv\b/i.test(`${l.companyName || ""} ${l.serviceRequirement || ""}`)
        ? "Korporat / B2B"
        : "UMKM / Umum",
      status: l.stage === "WON" ? "active" : "prospek",
      catatan: l.notes || l.serviceRequirement || "",
      sourceTag: "Sales Lead",
    });
  }

  for (const o of orders) {
    if (!o?.id || o.status === "cancelled" || o.bookingId || o.invoiceId) continue;
    const rev = clampMoney(o.amount, 0);
    upsertCustomer({
      nama: o.customerName || "",
      sumber: "CRM Order",
      sourceTag: "CRM Order",
      orderDate: normalizeIsoDate(o.orderDate, todayStr),
      addOrderCount: 1,
      addRevenue: rev,
    });
  }

  for (const eo of erpOrders) {
    const st = String(eo?.status || "").toUpperCase();
    if (!eo?.id || st === "CANCELLED" || st === "BATAL" || eo.bookingId || eo.invoiceId || eo.orderId) continue;
    const rev = clampMoney(eo.gross, 0);
    upsertCustomer({
      nama: eo.client || "",
      kota: eo.region || "",
      sumber: "Mini-ERP Order",
      segmen: eo.pillar || "",
      sourceTag: "Mini-ERP",
      orderDate: normalizeIsoDate(eo.date, todayStr),
      addOrderCount: 1,
      addRevenue: rev,
    });
  }

  const finalCustomers = custList.map((c) => {
    const ordersTotal = c.totalOrders > 0 ? c.totalOrders : num(c.extra.totalOrders ?? c.extra.orderCount);
    const revTotal = c.totalRevenue > 0 ? c.totalRevenue : num(c.extra.totalRevenue ?? c.extra.totalSpend);
    const autoSyncedFrom = Array.from(c.sources).join(", ");
    return {
      ...c.extra,
      id: c.id,
      nama: c.nama,
      name: c.nama,
      perusahaan: c.perusahaan,
      hp: c.hp,
      phone: c.hp,
      email: c.email,
      alamat: c.alamat,
      address: c.alamat,
      kota: c.kota,
      tujuan: c.kota,
      segmen: c.segmen || "UMKM / Umum",
      sumber: c.sumber || (c.sources.size ? Array.from(c.sources)[0] : "Input Manual CRM"),
      pic: c.pic,
      npwp: c.npwp,
      catatan: c.catatan,
      status: revTotal >= 50_000_000 && c.status === "active" ? "vip" : c.status,
      totalOrders: ordersTotal,
      orderCount: ordersTotal,
      totalRevenue: revTotal,
      totalSpend: revTotal,
      lastOrderDate: c.lastOrderDate,
      autoSyncedFrom,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    };
  });

  if (JSON.stringify(existingCustomers) !== JSON.stringify(finalCustomers)) {
    db.customers = finalCustomers;
    mutated = true;
  }

  db.transactions = transactions;
  db.receivables = receivables;
  db.orders = orders;
  db.erpOrders = erpOrders;
  db.erpCosts = filteredCosts;
  db.erpMaster = erpMaster;

  return mutated;
}

