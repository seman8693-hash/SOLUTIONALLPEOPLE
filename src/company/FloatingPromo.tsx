import React, { useEffect, useRef, useState } from "react";
import { Gift, X } from "lucide-react";

interface PromoItem {
  id: string;
  label: string;
  active: boolean;
  expires: string;
  source: "event" | "banner" | "ftl" | "default";
  matchText?: string;
}

const DEFAULT_PROMOS: PromoItem[] = [
  {
    id: "PDG-CORRIDOR",
    label: "Promo Bandung–Jakarta–Tangerang–Pandeglang: Min. 10 Kg",
    active: true,
    expires: "2026-12-31",
    source: "default",
    matchText: "bandung",
  },
];

const ROTATE_MS = 5500;
const DISMISS_COOLDOWN_MS = 60000;

function readActivePromos(): PromoItem[] {
  const today = new Date().toISOString().slice(0, 10);
  const found: PromoItem[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: PromoItem) => {
    const key = `${item.id}::${item.label}`.toLowerCase();
    if (!item.label.trim() || seen.has(key)) return;
    seen.add(key);
    found.push(item);
  };

  // 1) Admin-configured promo banner & event banner
  try {
    const raw = localStorage.getItem("sap_promo_banner_v1");
    if (raw) {
      const cfg = JSON.parse(raw);
      const ev = cfg?.eventBanner;
      if (
        ev?.enabled &&
        ev?.title &&
        (!ev.startDate || String(ev.startDate).slice(0, 10) <= today) &&
        (!ev.endDate || String(ev.endDate).slice(0, 10) >= today)
      ) {
        pushUnique({
          id: String(ev.id || "EVENT-ACTIVE"),
          label: String(ev.title),
          active: true,
          expires: String(ev.endDate || "2099-12-31").slice(0, 10),
          source: "event",
          matchText: String(ev.title),
        });
      }
      if (Array.isArray(cfg?.items)) {
        cfg.items.forEach((it: any, idx: number) => {
          if (
            it &&
            it.active !== false &&
            it.title &&
            (!it.startDate || String(it.startDate).slice(0, 10) <= today) &&
            (!it.endDate || String(it.endDate).slice(0, 10) >= today)
          ) {
            pushUnique({
              id: String(it.id || `PROMO-${idx}`),
              label: String(it.title),
              active: true,
              expires: String(it.endDate || "2099-12-31").slice(0, 10),
              source: "banner",
              matchText: String(it.route || it.title || ""),
            });
          }
        });
      }
    }
  } catch {
    // ignore malformed localStorage
  }

  // 2) Active FTL promos if configured
  try {
    const ftlRaw = localStorage.getItem("sap_ftl_config_v1");
    if (ftlRaw) {
      const ftl = JSON.parse(ftlRaw);
      if (Array.isArray(ftl?.promos)) {
        ftl.promos.forEach((p: any, idx: number) => {
          const title = String(p?.label || p?.nama || p?.title || "").trim();
          const exp = String(p?.endDate || p?.expires || "2099-12-31").slice(0, 10);
          if (p && p.active !== false && title && exp >= today) {
            pushUnique({
              id: String(p.id || `FTL-PROMO-${idx}`),
              label: title,
              active: true,
              expires: exp,
              source: "ftl",
              matchText: title,
            });
          }
        });
      }
    }
  } catch {
    // ignore malformed localStorage
  }

  // 3) Default active promos (always shown when active & unexpired)
  DEFAULT_PROMOS.forEach((p) => {
    if (p.active && p.expires >= today) pushUnique(p);
  });

  return found;
}

function isMobileShellActive(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.classList.contains("solap-mobile-shell-on");
}

function pulseHighlight(el: Element) {
  if (!(el instanceof HTMLElement)) return;
  el.classList.remove("solap-promo-highlight");
  // Force reflow so repeated clicks re-trigger highlight animation
  void el.offsetWidth;
  el.classList.add("solap-promo-highlight");
  window.setTimeout(() => el.classList.remove("solap-promo-highlight"), 2800);
}

function scrollToMatchingPromo(promo: PromoItem) {
  const needle = String(promo.matchText || promo.label || "").toLowerCase();

  // FTL promo -> jump directly to FTL promo strip / calculator
  if (promo.source === "ftl") {
    const ftlTarget =
      document.querySelector(".solap-ftl-promos") ||
      document.getElementById("solap-ftl-kubikasi") ||
      document.getElementById("solap-kalkulator-cargo");
    if (ftlTarget) {
      ftlTarget.scrollIntoView({ behavior: "smooth", block: "center" });
      pulseHighlight(ftlTarget);
      return;
    }
  }

  // Banner/Event/Default promo -> try exact matching promo card first
  const cards = Array.from(document.querySelectorAll(".solap-promo-card"));
  if (cards.length > 0) {
    const tokens = needle
      .replace(/[^a-z0-9]+/gi, " ")
      .split(" ")
      .filter((t) => t.length >= 4);

    let bestCard: Element | null = null;
    let bestScore = 0;
    for (const card of cards) {
      const txt = (card.textContent || "").toLowerCase();
      if (needle && txt.includes(needle)) {
        bestCard = card;
        bestScore = 999;
        break;
      }
      const score = tokens.reduce((acc, tk) => (txt.includes(tk) ? acc + 1 : acc), 0);
      if (score > bestScore) {
        bestScore = score;
        bestCard = card;
      }
    }

    const chosen = bestScore > 0 && bestCard ? bestCard : cards[0];
    chosen.scrollIntoView({ behavior: "smooth", block: "center" });
    pulseHighlight(chosen);
    return;
  }

  // Fallback to promo banner wrapper, calculator, or booking section
  const fallback =
    document.querySelector(".solap-promo-cards") ||
    document.querySelector(".solap-promo-inner") ||
    document.getElementById("solap-kalkulator-cargo") ||
    document.getElementById("booking");

  if (fallback) {
    fallback.scrollIntoView({ behavior: "smooth", block: "center" });
    pulseHighlight(fallback);
    return;
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
}

export function FloatingPromo() {
  const [hiddenOnMobile, setHiddenOnMobile] = useState<boolean>(() => isMobileShellActive());
  const [promos, setPromos] = useState<PromoItem[]>(() => readActivePromos());
  const [activeIdx, setActiveIdx] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  const dismissedAtRef = useRef<number>(0);
  const lastSignatureRef = useRef<string>("");
  const reopenTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const syncAll = () => {
      const mobile = isMobileShellActive();
      setHiddenOnMobile(mobile);

      const list = readActivePromos();
      const sig = list.map((p) => `${p.id}:${p.label}`).join("|");
      setPromos(list);

      // If a new promo appears or list changes, always show immediately
      if (sig && sig !== lastSignatureRef.current) {
        lastSignatureRef.current = sig;
        dismissedAtRef.current = 0;
        setDismissed(false);
        setActiveIdx(0);
        if (reopenTimerRef.current) {
          window.clearTimeout(reopenTimerRef.current);
          reopenTimerRef.current = null;
        }
      } else if (dismissedAtRef.current > 0 && Date.now() - dismissedAtRef.current >= DISMISS_COOLDOWN_MS) {
        dismissedAtRef.current = 0;
        setDismissed(false);
      }
    };

    const classObserver = new MutationObserver(syncAll);
    classObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    const handleScroll = () => {
      const y = window.scrollY || window.pageYOffset || 0;
      if (y < 120 && dismissedAtRef.current > 0) {
        dismissedAtRef.current = 0;
        setDismissed(false);
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("storage", syncAll);
    window.addEventListener("solap-cloud-hydrated", syncAll);
    window.addEventListener("solap-cloud-auth-changed", syncAll);
    syncAll();

    // Re-check periodically so newly added promos from cloud/server appear right away
    const poll = window.setInterval(syncAll, 8000);

    return () => {
      classObserver.disconnect();
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("storage", syncAll);
      window.removeEventListener("solap-cloud-hydrated", syncAll);
      window.removeEventListener("solap-cloud-auth-changed", syncAll);
      window.clearInterval(poll);
      if (reopenTimerRef.current) {
        window.clearTimeout(reopenTimerRef.current);
      }
    };
  }, []);

  // Rotate through multiple active promos automatically
  useEffect(() => {
    if (promos.length <= 1 || dismissed || hiddenOnMobile) return;
    const timer = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % promos.length);
    }, ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [promos.length, dismissed, hiddenOnMobile]);

  function handleDismiss() {
    dismissedAtRef.current = Date.now();
    setDismissed(true);
    if (reopenTimerRef.current) window.clearTimeout(reopenTimerRef.current);
    reopenTimerRef.current = window.setTimeout(() => {
      dismissedAtRef.current = 0;
      setDismissed(false);
    }, DISMISS_COOLDOWN_MS);
  }

  if (hiddenOnMobile || dismissed || promos.length === 0) return null;

  const current = promos[activeIdx % promos.length];

  return (
    <div id="floatingPromo" className="solap-float-promo-pill" role="region" aria-label="Promo aktif">
      <button
        type="button"
        id="promoAction"
        className="solap-float-promo-text"
        onClick={() => scrollToMatchingPromo(current)}
        title="Klik untuk melihat detail promo"
      >
        <Gift size={15} style={{ flexShrink: 0 }} />
        <span>{current.label}</span>
        {promos.length > 1 && (
          <span
            style={{
              fontSize: 10,
              fontWeight: 800,
              padding: "1px 6px",
              borderRadius: 99,
              background: "rgba(15, 23, 42, 0.14)",
              flexShrink: 0,
            }}
          >
            {(activeIdx % promos.length) + 1}/{promos.length}
          </span>
        )}
      </button>
      <button
        type="button"
        className="solap-float-promo-close"
        aria-label="Tutup promo"
        onClick={handleDismiss}
      >
        <X size={13} />
      </button>
    </div>
  );
}
