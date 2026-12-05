/* ==========================================================================
   都市伝説アーカイブ — 来客数カウンターモジュール
   Abacus API（全体集計・本日JST集計）＋ ブラウザ個人訪問数＋オフラインフォールバック
   ========================================================================== */
(function () {
  "use strict";

  const API_BASE = "https://abacus.jasoncameron.dev";
  const NAMESPACE = "urban-legends-pg-darksan";
  const TOTAL_KEY = "visitors-total";

  const STORAGE_PERSONAL = "urban-legends.personal-visits.v1";
  const STORAGE_SESSION_PERSONAL = "urban-legends.session-personal.v1";
  const STORAGE_DAY_COUNTED = "urban-legends.counted-day.v1";
  const STORAGE_CACHE = "urban-legends.counter-cache.v1";
  const FETCH_TIMEOUT_MS = 7000;

  function getJstDateString() {
    const now = new Date();
    const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    const y = jst.getUTCFullYear();
    const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
    const d = String(jst.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function safeGet(storage, key) {
    try {
      return storage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function safeSet(storage, key, val) {
    try {
      storage.setItem(key, val);
    } catch (_) {}
  }

  function isLocalEnvironment() {
    const proto = window.location.protocol;
    const host = window.location.hostname;
    return !/^https?:$/.test(proto) || host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0";
  }

  function recordPersonalVisits() {
    let visits = 1;
    const prevRaw = parseInt(safeGet(window.localStorage, STORAGE_PERSONAL) || "0", 10);
    const prev = Number.isFinite(prevRaw) && prevRaw >= 0 ? prevRaw : 0;
    const countedInSession = safeGet(window.sessionStorage, STORAGE_SESSION_PERSONAL) === "1";

    if (countedInSession) {
      visits = Math.max(1, prev);
    } else {
      visits = prev + 1;
      safeSet(window.localStorage, STORAGE_PERSONAL, String(visits));
      safeSet(window.sessionStorage, STORAGE_SESSION_PERSONAL, "1");
    }
    return visits;
  }

  function readCache(todayKey) {
    const raw = safeGet(window.localStorage, STORAGE_CACHE);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.total === "number" && parsed.total > 0) {
        return {
          total: parsed.total,
          today: parsed.todayKey === todayKey && typeof parsed.today === "number" ? parsed.today : 1
        };
      }
    } catch (_) {}
    return null;
  }

  function writeCache(todayKey, total, today) {
    safeSet(window.localStorage, STORAGE_CACHE, JSON.stringify({ todayKey, total, today }));
  }

  function renderOdometer(el, value) {
    if (!el) return;
    const n = Math.max(1, Math.floor(Number(value) || 1));
    const digits = String(n).padStart(6, "0").split("");
    el.innerHTML =
      digits.map((d) => `<span class="odometer-digit">${d}</span>`).join("") +
      `<span class="odometer-unit">名</span>`;
    el.setAttribute("aria-label", `累計来客数 ${n.toLocaleString("ja-JP")} 名`);
  }

  function updateDom({ total, today, personal, isLive, statusText }) {
    const headerCount = document.getElementById("header-visitor-count");
    const headerDot = document.getElementById("header-live-dot");
    const heroOdometer = document.getElementById("hero-visitor-odometer");
    const heroToday = document.getElementById("hero-visitor-today");
    const heroDot = document.getElementById("hero-live-dot");
    const footerTotal = document.getElementById("footer-visitor-count");
    const footerToday = document.getElementById("footer-today-count");
    const footerPersonal = document.getElementById("personal-visit-count");
    const footerDot = document.getElementById("visitor-status-dot");
    const statusNote = document.getElementById("visitor-status-note");

    const fmtTotal = Math.max(1, Math.floor(total)).toLocaleString("ja-JP");
    const fmtToday = Math.max(1, Math.floor(today)).toLocaleString("ja-JP");
    const fmtPersonal = Math.max(1, Math.floor(personal)).toLocaleString("ja-JP");

    if (headerCount) headerCount.textContent = fmtTotal;
    if (footerTotal) footerTotal.textContent = fmtTotal;
    if (footerToday) footerToday.textContent = fmtToday;
    if (footerPersonal) footerPersonal.textContent = fmtPersonal;
    if (heroToday) heroToday.textContent = `本日 ${fmtToday} 名`;
    renderOdometer(heroOdometer, total);

    [headerDot, heroDot, footerDot].forEach((dot) => {
      if (dot) dot.classList.toggle("is-fallback", !isLive);
    });
    if (statusNote) statusNote.textContent = statusText;
  }

  async function callAbacus(mode, key) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : 0;
    try {
      const url = `${API_BASE}/${mode}/${encodeURIComponent(NAMESPACE)}/${encodeURIComponent(key)}`;
      const res = await window.fetch(url, {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        headers: { Accept: "application/json" },
        signal: controller ? controller.signal : undefined
      });
      if (res.status === 404 && mode === "get") {
        return { notFound: true };
      }
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (!data) return null;
      const raw = data.value !== undefined ? data.value : data.count;
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0) return null;
      return { value: num };
    } catch (_) {
      return null;
    } finally {
      if (timer) window.clearTimeout(timer);
    }
  }

  async function initVisitorCounter() {
    const personal = recordPersonalVisits();
    const todayStr = getJstDateString();
    const todayKey = `visitors-day-${todayStr}`;
    const isLocal = isLocalEnvironment();
    const alreadyCountedToday = safeGet(window.localStorage, STORAGE_DAY_COUNTED) === todayStr;
    const cached = readCache(todayKey);

    // Show immediate local/cached baseline while live query resolves
    updateDom({
      total: cached ? Math.max(cached.total, personal) : personal,
      today: cached ? Math.max(cached.today, 1) : 1,
      personal,
      isLive: false,
      statusText: isLocal ? "集計データを確認中（ローカル環境）..." : "オンライン集計へ接続中..."
    });

    if (typeof window.fetch !== "function" || !/^https?:$/.test(window.location.protocol)) {
      updateDom({
        total: cached ? Math.max(cached.total, personal) : personal,
        today: cached ? Math.max(cached.today, 1) : 1,
        personal,
        isLive: false,
        statusText: "オフライン記録（ローカル表示）"
      });
      return;
    }

    const mode = isLocal || alreadyCountedToday ? "get" : "hit";

    const [totalRes, todayRes] = await Promise.all([
      callAbacus(mode, TOTAL_KEY),
      callAbacus(mode, todayKey)
    ]);

    let resolvedTotal = totalRes && typeof totalRes.value === "number" ? totalRes.value : null;
    if (totalRes && totalRes.notFound && !isLocal) {
      const initT = await callAbacus("hit", TOTAL_KEY);
      if (initT && typeof initT.value === "number") resolvedTotal = initT.value;
    }

    let resolvedToday = todayRes && typeof todayRes.value === "number" ? todayRes.value : null;
    if (todayRes && todayRes.notFound && !isLocal) {
      const initD = await callAbacus("hit", todayKey);
      if (initD && typeof initD.value === "number") resolvedToday = initD.value;
    }

    if (resolvedTotal !== null) {
      const finalTotal = Math.max(1, Math.floor(resolvedTotal));
      const finalToday = resolvedToday !== null ? Math.max(1, Math.floor(resolvedToday)) : 1;
      writeCache(todayKey, finalTotal, finalToday);
      if (mode === "hit" && !alreadyCountedToday) {
        safeSet(window.localStorage, STORAGE_DAY_COUNTED, todayStr);
      }
      updateDom({
        total: finalTotal,
        today: finalToday,
        personal,
        isLive: true,
        statusText: isLocal
          ? "全体集計に接続済み（ローカル閲覧は非加算）"
          : "全訪問者リアルタイム集計（JST日別対応）"
      });
      return;
    }

    // Fallback when API is unreachable or keys not yet initialized on localhost
    const fallbackTotal = cached ? Math.max(cached.total, personal) : personal;
    const fallbackToday = cached ? Math.max(cached.today, 1) : 1;
    updateDom({
      total: fallbackTotal,
      today: fallbackToday,
      personal,
      isLive: false,
      statusText: isLocal
        ? "ローカル環境プレビュー（公開後に全体集計を開始）"
        : "ローカル計測モード（ブラウザ記録）"
    });
  }

  window.UrbanLegendsCounter = {
    init: initVisitorCounter
  };
})();
