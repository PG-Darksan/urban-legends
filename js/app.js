/* ==========================================================================
   都市伝説アーカイブ — メインアプリケーションロジック
   ========================================================================== */
(function () {
  "use strict";

  const { CATEGORIES, TRUTH_META, LEGENDS } = window.UrbanLegendsData;
  const { TIMELINE_ERAS, MECHANISMS, GLOSSARY, QUIZ_QUESTIONS, QUIZ_RANKS } =
    window.UrbanLegendsKnowledge;

  const THEME_STORAGE = "urban-legends.theme.v1";
  const BOOKMARK_STORAGE = "urban-legends.bookmarks.v1";
  const STANCE_STORAGE = "urban-legends.stances.v1";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // Build quick lookup maps
  const legendById = new Map(LEGENDS.map((item) => [item.id, item]));
  const categoryById = new Map(CATEGORIES.map((cat) => [cat.id, cat]));

  // Application State
  const state = {
    category: "all",
    truthStatus: "all",
    sort: "code",
    query: "",
    glossaryQuery: "",
    bookmarks: loadSet(BOOKMARK_STORAGE),
    stances: loadObject(STANCE_STORAGE),
    filteredIds: LEGENDS.map((l) => l.id),
    activeModalId: null,
    quizIndex: 0,
    quizScore: 0,
    quizAnswered: false
  };

  function loadSet(key) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return new Set();
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? new Set(arr) : new Set();
    } catch (_) {
      return new Set();
    }
  }

  function saveSet(key, setObj) {
    try {
      window.localStorage.setItem(key, JSON.stringify(Array.from(setObj)));
    } catch (_) {}
  }

  function loadObject(key) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveObject(key, obj) {
    try {
      window.localStorage.setItem(key, JSON.stringify(obj));
    } catch (_) {}
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderPips(level, max, extraClass) {
    let out = "";
    for (let i = 1; i <= max; i += 1) {
      const on = i <= level ? (extraClass ? `is-on ${extraClass}` : "is-on") : "";
      out += `<span class="pip ${on}" aria-hidden="true"></span>`;
    }
    return out;
  }

  // --------------------------------------------------------------------------
  // Theme Switcher
  // --------------------------------------------------------------------------
  function applyTheme(theme) {
    const resolved = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", resolved);
    const moon = $("#theme-icon-moon");
    const sun = $("#theme-icon-sun");
    if (moon && sun) {
      moon.toggleAttribute("hidden", resolved === "light");
      sun.toggleAttribute("hidden", resolved === "dark");
    }
    try {
      window.localStorage.setItem(THEME_STORAGE, resolved);
    } catch (_) {}
  }

  function initTheme() {
    let saved = null;
    try {
      saved = window.localStorage.getItem(THEME_STORAGE);
    } catch (_) {}
    applyTheme(saved === "light" ? "light" : "dark");

    const toggle = $("#theme-toggle");
    if (toggle) {
      toggle.addEventListener("click", () => {
        const current = document.documentElement.getAttribute("data-theme");
        applyTheme(current === "light" ? "dark" : "light");
      });
    }
  }

  // --------------------------------------------------------------------------
  // Mobile Navigation
  // --------------------------------------------------------------------------
  function initMobileNav() {
    const btn = $("#mobile-menu-btn");
    const nav = $("#mobile-nav");
    if (!btn || !nav) return;

    btn.addEventListener("click", () => {
      const isOpen = nav.classList.toggle("is-open");
      btn.setAttribute("aria-expanded", String(isOpen));
    });

    $$("a", nav).forEach((link) => {
      link.addEventListener("click", () => {
        nav.classList.remove("is-open");
        btn.setAttribute("aria-expanded", "false");
      });
    });
  }

  // --------------------------------------------------------------------------
  // Visual Domain Doors
  // --------------------------------------------------------------------------
  function renderDomainGrid() {
    const container = $("#domain-grid");
    if (!container) return;

    container.innerHTML = CATEGORIES.map((cat) => {
      const count = LEGENDS.filter((l) => l.category === cat.id).length;
      const isActive = state.category === cat.id;
      return `
        <button
          type="button"
          class="domain-card ${isActive ? "is-active" : ""}"
          data-domain-id="${escapeHtml(cat.id)}"
          aria-pressed="${String(isActive)}"
        >
          <div class="domain-thumb">
            <img src="${escapeHtml(cat.image)}" alt="${escapeHtml(cat.name)}" loading="lazy" decoding="async" />
          </div>
          <div class="domain-body">
            <div class="domain-meta">
              <span>${escapeHtml(cat.en)}</span>
              <span>${count} FILES</span>
            </div>
            <div class="domain-title">${escapeHtml(cat.name)}</div>
            <div class="domain-sub">${escapeHtml(cat.shortDesc)}</div>
          </div>
        </button>
      `;
    }).join("");

    $$(".domain-card", container).forEach((card) => {
      card.addEventListener("click", () => {
        const id = card.getAttribute("data-domain-id");
        state.category = state.category === id ? "all" : id;
        renderArchive();
        const controls = $("#archive-controls");
        if (controls) {
          controls.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    });
  }

  // --------------------------------------------------------------------------
  // Archive Filtering, Sorting & Rendering
  // --------------------------------------------------------------------------
  function getFilteredLegends() {
    const q = state.query.trim().toLowerCase();

    const list = LEGENDS.filter((item) => {
      if (state.category === "saved") {
        if (!state.bookmarks.has(item.id)) return false;
      } else if (state.category !== "all" && item.category !== state.category) {
        return false;
      }

      if (state.truthStatus !== "all" && item.truthStatus !== state.truthStatus) {
        return false;
      }

      if (q) {
        const haystack = [
          item.code,
          item.title,
          item.subtitle,
          item.region,
          item.era,
          item.medium,
          item.summary,
          item.originHistory,
          item.verificationAnalysis,
          ...(item.keywords || [])
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      switch (state.sort) {
        case "newest":
          return b.yearNum - a.yearNum || a.code.localeCompare(b.code);
        case "oldest":
          return a.yearNum - b.yearNum || a.code.localeCompare(b.code);
        case "horror":
          return b.horrorLevel - a.horrorLevel || b.fameLevel - a.fameLevel;
        case "fame":
          return b.fameLevel - a.fameLevel || b.horrorLevel - a.horrorLevel;
        default:
          return LEGENDS.indexOf(a) - LEGENDS.indexOf(b);
      }
    });

    return list;
  }

  function renderCategoryTabs() {
    const container = $("#category-tabs");
    if (!container) return;

    const tabs = [
      { id: "all", label: "すべて", count: LEGENDS.length },
      ...CATEGORIES.map((c) => ({
        id: c.id,
        label: c.name,
        count: LEGENDS.filter((l) => l.category === c.id).length
      })),
      { id: "saved", label: "しおり保存", count: state.bookmarks.size }
    ];

    container.innerHTML = tabs
      .map(
        (t) => `
          <button
            type="button"
            class="filter-tab ${state.category === t.id ? "is-active" : ""}"
            data-cat="${escapeHtml(t.id)}"
            aria-pressed="${String(state.category === t.id)}"
          >
            <span>${escapeHtml(t.label)}</span>
            <span class="tab-count">${t.count}</span>
          </button>
        `
      )
      .join("");

    $$(".filter-tab", container).forEach((btn) => {
      btn.addEventListener("click", () => {
        state.category = btn.getAttribute("data-cat") || "all";
        renderArchive();
      });
    });
  }

  function renderArchive() {
    renderDomainGrid();
    renderCategoryTabs();

    const list = getFilteredLegends();
    state.filteredIds = list.map((l) => l.id);

    const summaryEl = $("#archive-result-summary");
    if (summaryEl) {
      summaryEl.textContent = `${list.length} / ${LEGENDS.length} FILES`;
    }

    const clearBtn = $("#archive-search-clear");
    if (clearBtn) {
      clearBtn.hidden = state.query.length === 0;
    }

    const grid = $("#dossier-grid");
    if (!grid) return;

    if (list.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <h3>該当する都市伝説ファイルが見つかりませんでした</h3>
          <p>${
            state.category === "saved"
              ? "まだ「しおり」に保存されたファイルがありません。気になるカードのブックマークアイコンを押して保存できます。"
              : "検索キーワードや検証ステータス・カテゴリの絞り込み条件を変更してお試しください。"
          }</p>
          <button type="button" class="btn btn-secondary btn-sm" id="reset-filters-btn">絞り込みをリセット</button>
        </div>
      `;
      const resetBtn = $("#reset-filters-btn", grid);
      if (resetBtn) {
        resetBtn.addEventListener("click", resetFilters);
      }
      return;
    }

    grid.innerHTML = list
      .map((item) => {
        const truth = TRUTH_META[item.truthStatus] || TRUTH_META.folklore;
        const cat = categoryById.get(item.category);
        const isSaved = state.bookmarks.has(item.id);

        return `
          <article class="dossier-card" data-legend-id="${escapeHtml(item.id)}" tabindex="0" role="button" aria-label="${escapeHtml(item.title)}のファイルを開く">
            <div class="dossier-card-head">
              <span class="dossier-id">${escapeHtml(item.code)} · ${escapeHtml(item.era)}</span>
              <button
                type="button"
                class="dossier-bookmark-btn ${isSaved ? "is-saved" : ""}"
                data-bookmark-id="${escapeHtml(item.id)}"
                aria-label="${isSaved ? "しおりから外す" : "しおりに保存"}"
                title="${isSaved ? "しおりから外す" : "しおりに保存"}"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="${isSaved ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
                </svg>
              </button>
            </div>

            <div class="dossier-title-group">
              <h3 class="dossier-title">${escapeHtml(item.title)}</h3>
              <p class="dossier-subtitle">${escapeHtml(item.region)}</p>
            </div>

            <div class="dossier-badges">
              <span class="stamp-badge ${truth.badgeClass}">${escapeHtml(truth.label)}</span>
              <span class="meta-chip">${escapeHtml(cat ? cat.name : "")}</span>
            </div>

            <p class="dossier-excerpt">${escapeHtml(item.summary)}</p>

            <div class="dossier-footer">
              <div class="meter-row">
                <span title="怖さレベル ${item.horrorLevel}/5">
                  怖さ
                  <span class="pip-meter" aria-label="怖さ ${item.horrorLevel} / 5">${renderPips(item.horrorLevel, 5, "")}</span>
                </span>
                <span title="知名度 ${item.fameLevel}/5">
                  知名度
                  <span class="pip-meter" aria-label="知名度 ${item.fameLevel} / 5">${renderPips(item.fameLevel, 5, "is-fame")}</span>
                </span>
              </div>
              <span class="dossier-open-hint">OPEN FILE →</span>
            </div>
          </article>
        `;
      })
      .join("");

    $$(".dossier-card", grid).forEach((card) => {
      const id = card.getAttribute("data-legend-id");
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-bookmark-id]")) return;
        openModal(id);
      });
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          if (e.target.closest("[data-bookmark-id]")) return;
          e.preventDefault();
          openModal(id);
        }
      });
    });

    $$("[data-bookmark-id]", grid).forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleBookmark(btn.getAttribute("data-bookmark-id"));
      });
    });
  }

  function resetFilters() {
    state.category = "all";
    state.truthStatus = "all";
    state.sort = "code";
    state.query = "";
    const searchInput = $("#archive-search");
    const truthSelect = $("#truth-filter");
    const sortSelect = $("#sort-select");
    if (searchInput) searchInput.value = "";
    if (truthSelect) truthSelect.value = "all";
    if (sortSelect) sortSelect.value = "code";
    renderArchive();
  }

  function toggleBookmark(id) {
    if (!id) return;
    if (state.bookmarks.has(id)) {
      state.bookmarks.delete(id);
    } else {
      state.bookmarks.add(id);
    }
    saveSet(BOOKMARK_STORAGE, state.bookmarks);
    renderArchive();
    if (state.activeModalId === id) {
      updateModalBookmarkBtn(id);
    }
  }

  function initArchiveControls() {
    const searchInput = $("#archive-search");
    const searchClear = $("#archive-search-clear");
    const truthSelect = $("#truth-filter");
    const sortSelect = $("#sort-select");
    const randomBtn = $("#random-legend-btn");
    const heroRandomBtn = $("#hero-random-btn");

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        state.query = searchInput.value;
        renderArchive();
      });
    }

    if (searchClear) {
      searchClear.addEventListener("click", () => {
        state.query = "";
        if (searchInput) {
          searchInput.value = "";
          searchInput.focus();
        }
        renderArchive();
      });
    }

    if (truthSelect) {
      truthSelect.addEventListener("change", () => {
        state.truthStatus = truthSelect.value;
        renderArchive();
      });
    }

    if (sortSelect) {
      sortSelect.addEventListener("change", () => {
        state.sort = sortSelect.value;
        renderArchive();
      });
    }

    function openRandomLegend() {
      const pool = state.filteredIds.length > 0 ? state.filteredIds : LEGENDS.map((l) => l.id);
      const randomId = pool[Math.floor(Math.random() * pool.length)];
      openModal(randomId);
    }

    if (randomBtn) randomBtn.addEventListener("click", openRandomLegend);
    if (heroRandomBtn) heroRandomBtn.addEventListener("click", openRandomLegend);
  }

  // --------------------------------------------------------------------------
  // Dossier Detail Modal
  // --------------------------------------------------------------------------
  function updateModalBookmarkBtn(id) {
    const btn = $("#modal-bookmark-btn");
    if (!btn) return;
    const isSaved = state.bookmarks.has(id);
    btn.classList.toggle("is-saved", isSaved);
    btn.setAttribute("aria-pressed", String(isSaved));
    btn.innerHTML = `
      <svg width="15" height="15" viewBox="0 0 24 24" fill="${isSaved ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
      </svg>
      <span>${isSaved ? "保存済み" : "しおり"}</span>
    `;
  }

  function renderStanceBlock(item) {
    const picked = state.stances[item.id] || null;
    let believePct = item.believeSeed;
    if (picked === "believe") {
      believePct = Math.min(92, item.believeSeed + 6);
    } else if (picked === "skeptic") {
      believePct = Math.max(8, item.believeSeed - 6);
    }
    const skepticPct = 100 - believePct;

    return `
      <div class="stance-box" id="modal-stance-box">
        <div class="stance-head">
          <span class="stance-title">あなたはこの都市伝説をどう捉えますか？</span>
          <span class="stance-note">${
            picked
              ? picked === "believe"
                ? "記録済み：ロマン・実在の可能性あり派"
                : "記録済み：民俗・科学的検証派"
              : "直感で選ぶとあなたの記録に反映されます"
          }</span>
        </div>
        <div class="stance-actions">
          <button type="button" class="stance-btn ${picked === "believe" ? "is-picked-believe" : ""}" data-stance="believe">
            あり得る・ロマンを感じる
          </button>
          <button type="button" class="stance-btn ${picked === "skeptic" ? "is-picked-skeptic" : ""}" data-stance="skeptic">
            創作・科学や心理で説明できる
          </button>
        </div>
        <div class="stance-bar" role="img" aria-label="ロマン派 ${believePct}% / 検証派 ${skepticPct}%">
          <div class="stance-bar-believe" style="width:${believePct}%"></div>
        </div>
        <div class="stance-labels">
          <span>ロマン・未解明派 ${believePct}%</span>
          <span>検証・合理派 ${skepticPct}%</span>
        </div>
      </div>
    `;
  }

  function openModal(id) {
    const item = legendById.get(id);
    if (!item) return;

    state.activeModalId = id;
    const modal = $("#dossier-modal");
    const truth = TRUTH_META[item.truthStatus] || TRUTH_META.folklore;
    const cat = categoryById.get(item.category);

    $("#modal-code").textContent = item.code;
    const stamp = $("#modal-stamp");
    stamp.textContent = truth.label;
    stamp.className = `stamp-badge ${truth.badgeClass}`;
    updateModalBookmarkBtn(id);

    const copyBtn = $("#modal-copy-link-btn");
    if (copyBtn) copyBtn.textContent = "共有リンク";

    const relatedHtml = (item.relatedIds || [])
      .map((rid) => legendById.get(rid))
      .filter(Boolean)
      .map(
        (rel) => `
          <button type="button" class="legend-chip-btn" data-open-related="${escapeHtml(rel.id)}">
            <span class="legend-chip-year">${escapeHtml(rel.code)}</span>
            <span>${escapeHtml(rel.title)}</span>
          </button>
        `
      )
      .join("");

    const keywordsHtml = (item.keywords || [])
      .map(
        (kw) => `
          <button type="button" class="meta-chip" data-search-kw="${escapeHtml(kw)}" style="cursor:pointer;">
            #${escapeHtml(kw)}
          </button>
        `
      )
      .join("");

    const body = $("#modal-body");
    body.innerHTML = `
      <h2 class="modal-title" id="modal-title">${escapeHtml(item.title)}</h2>
      <p class="modal-subtitle">${escapeHtml(item.subtitle)}</p>

      <div class="modal-meta-table">
        <div class="modal-meta-cell">
          <span class="modal-meta-label">分類</span>
          <span class="modal-meta-val">${escapeHtml(cat ? cat.name : "")}</span>
        </div>
        <div class="modal-meta-cell">
          <span class="modal-meta-label">主な舞台・地域</span>
          <span class="modal-meta-val">${escapeHtml(item.region)}</span>
        </div>
        <div class="modal-meta-cell">
          <span class="modal-meta-label">発生・流行年代</span>
          <span class="modal-meta-val">${escapeHtml(item.era)}</span>
        </div>
        <div class="modal-meta-cell">
          <span class="modal-meta-label">主な拡散媒体</span>
          <span class="modal-meta-val">${escapeHtml(item.medium)}</span>
        </div>
      </div>

      <div class="modal-section">
        <h3 class="modal-section-title">概要 — 語られている内容</h3>
        <p>${escapeHtml(item.summary)}</p>
      </div>

      <div class="modal-section">
        <h3 class="modal-section-title">発祥と拡散の歴史</h3>
        <p>${escapeHtml(item.originHistory)}</p>
      </div>

      <div class="modal-verification-box ${item.truthStatus === "mystery" ? "is-mystery" : ""}">
        <h4>調査・検証ノート（${escapeHtml(truth.label)}）</h4>
        <p>${escapeHtml(item.verificationAnalysis)}</p>
      </div>

      <div class="modal-section">
        <h3 class="modal-section-title">現代民俗学的・文化的ポイント</h3>
        <p>${escapeHtml(item.culturalNote)}</p>
      </div>

      ${renderStanceBlock(item)}

      <div class="modal-section">
        <h3 class="modal-section-title">キーワード（クリックでアーカイブ検索）</h3>
        <div class="modal-keywords">${keywordsHtml}</div>
      </div>

      ${
        relatedHtml
          ? `
            <div class="modal-section" style="margin-bottom:0;">
              <h3 class="modal-section-title">関連する都市伝説ファイル</h3>
              <div class="modal-related-list">${relatedHtml}</div>
            </div>
          `
          : ""
      }
    `;

    // Wire interactive elements inside modal body
    bindModalBodyEvents(item);

    // Update prev / next button labels
    const navList = state.filteredIds.includes(id) ? state.filteredIds : LEGENDS.map((l) => l.id);
    const idx = navList.indexOf(id);
    const prevId = navList[(idx - 1 + navList.length) % navList.length];
    const nextId = navList[(idx + 1) % navList.length];
    const prevBtn = $("#modal-prev-btn");
    const nextBtn = $("#modal-next-btn");
    if (prevBtn) {
      prevBtn.dataset.targetId = prevId;
      prevBtn.textContent = `← ${legendById.get(prevId).title}`;
    }
    if (nextBtn) {
      nextBtn.dataset.targetId = nextId;
      nextBtn.textContent = `${legendById.get(nextId).title} →`;
    }

    body.scrollTop = 0;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";

    // Reflect in URL hash cleanly without jumping scroll
    if (window.history && window.history.replaceState) {
      window.history.replaceState(null, "", `#file=${encodeURIComponent(id)}`);
    }
  }

  function bindModalBodyEvents(item) {
    const body = $("#modal-body");
    if (!body) return;

    $$("[data-stance]", body).forEach((btn) => {
      btn.addEventListener("click", () => {
        state.stances[item.id] = btn.getAttribute("data-stance");
        saveObject(STANCE_STORAGE, state.stances);
        const box = $("#modal-stance-box", body);
        if (box) {
          box.outerHTML = renderStanceBlock(item);
          bindModalBodyEvents(item);
        }
      });
    });

    $$("[data-open-related]", body).forEach((btn) => {
      btn.addEventListener("click", () => {
        openModal(btn.getAttribute("data-open-related"));
      });
    });

    $$("[data-search-kw]", body).forEach((btn) => {
      btn.addEventListener("click", () => {
        const kw = btn.getAttribute("data-search-kw") || "";
        closeModal();
        state.category = "all";
        state.truthStatus = "all";
        state.query = kw;
        const input = $("#archive-search");
        const truthSelect = $("#truth-filter");
        if (input) input.value = kw;
        if (truthSelect) truthSelect.value = "all";
        renderArchive();
        const archive = $("#archive");
        if (archive) archive.scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  function closeModal() {
    const modal = $("#dossier-modal");
    if (!modal || !modal.classList.contains("is-open")) return;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    state.activeModalId = null;
    if (window.history && window.history.replaceState && window.location.hash.startsWith("#file=")) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }

  function initModal() {
    const modal = $("#dossier-modal");
    const closeBtn = $("#modal-close-btn");
    const bookmarkBtn = $("#modal-bookmark-btn");
    const copyBtn = $("#modal-copy-link-btn");
    const prevBtn = $("#modal-prev-btn");
    const nextBtn = $("#modal-next-btn");

    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
      });
    }

    if (bookmarkBtn) {
      bookmarkBtn.addEventListener("click", () => {
        if (state.activeModalId) toggleBookmark(state.activeModalId);
      });
    }

    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        if (!state.activeModalId) return;
        const shareUrl = `${window.location.origin}${window.location.pathname}#file=${encodeURIComponent(state.activeModalId)}`;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard
            .writeText(shareUrl)
            .then(() => {
              copyBtn.textContent = "コピー済み ✓";
              window.setTimeout(() => {
                copyBtn.textContent = "共有リンク";
              }, 1800);
            })
            .catch(() => {
              copyBtn.textContent = "URL欄をコピー";
            });
        }
      });
    }

    if (prevBtn) {
      prevBtn.addEventListener("click", () => {
        if (prevBtn.dataset.targetId) openModal(prevBtn.dataset.targetId);
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        if (nextBtn.dataset.targetId) openModal(nextBtn.dataset.targetId);
      });
    }

    document.addEventListener("keydown", (e) => {
      if (!state.activeModalId) return;
      if (e.key === "Escape") {
        closeModal();
      } else if (e.key === "ArrowLeft" && prevBtn && prevBtn.dataset.targetId) {
        openModal(prevBtn.dataset.targetId);
      } else if (e.key === "ArrowRight" && nextBtn && nextBtn.dataset.targetId) {
        openModal(nextBtn.dataset.targetId);
      }
    });
  }

  // --------------------------------------------------------------------------
  // Timeline & Mechanisms & Glossary Renderers
  // --------------------------------------------------------------------------
  function renderTimeline() {
    const container = $("#timeline-list");
    if (!container) return;

    container.innerHTML = TIMELINE_ERAS.map((era) => {
      const chips = era.legendIds
        .map((id) => legendById.get(id))
        .filter(Boolean)
        .map(
          (item) => `
            <button type="button" class="legend-chip-btn" data-timeline-open="${escapeHtml(item.id)}">
              <span class="legend-chip-year">${item.yearNum}</span>
              <span>${escapeHtml(item.title)}</span>
            </button>
          `
        )
        .join("");

      return `
        <article class="timeline-item">
          <div class="timeline-head">
            <span class="timeline-era">${escapeHtml(era.era)}</span>
            <span class="timeline-medium">主要媒体：${escapeHtml(era.medium)}</span>
          </div>
          <h3 class="timeline-title">${escapeHtml(era.title)}</h3>
          <p class="timeline-body">${escapeHtml(era.body)}</p>
          <div class="timeline-chips">${chips}</div>
        </article>
      `;
    }).join("");

    $$("[data-timeline-open]", container).forEach((btn) => {
      btn.addEventListener("click", () => {
        openModal(btn.getAttribute("data-timeline-open"));
      });
    });
  }

  function renderMechanisms() {
    const container = $("#mechanism-list");
    if (!container) return;

    container.innerHTML = MECHANISMS.map(
      (m) => `
        <article class="mechanism-card">
          <div class="mechanism-top">
            <span class="mechanism-num">FACTOR ${escapeHtml(m.num)}</span>
            <h3 class="mechanism-title">${escapeHtml(m.title)}</h3>
          </div>
          <p class="mechanism-text">${escapeHtml(m.text)}</p>
          <p class="mechanism-example"><strong>${escapeHtml(m.exampleLabel)}</strong>${escapeHtml(m.example)}</p>
        </article>
      `
    ).join("");
  }

  function renderGlossary() {
    const container = $("#glossary-grid");
    if (!container) return;
    const q = state.glossaryQuery.trim().toLowerCase();

    const filtered = GLOSSARY.filter((g) => {
      if (!q) return true;
      return `${g.term} ${g.en} ${g.def}`.toLowerCase().includes(q);
    });

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="grid-column:1 / -1;">
          <h3>該当する用語がありません</h3>
          <p>別のキーワードでお試しください。</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered
      .map(
        (g) => `
          <article class="glossary-card">
            <div class="glossary-term-row">
              <h3 class="glossary-term">${escapeHtml(g.term)}</h3>
              <span class="glossary-en">${escapeHtml(g.en)}</span>
            </div>
            <p class="glossary-def">${escapeHtml(g.def)}</p>
          </article>
        `
      )
      .join("");
  }

  function initGlossarySearch() {
    const input = $("#glossary-search");
    if (!input) return;
    input.addEventListener("input", () => {
      state.glossaryQuery = input.value;
      renderGlossary();
    });
  }

  // --------------------------------------------------------------------------
  // Interactive 10-Question Folklore Quiz
  // --------------------------------------------------------------------------
  function renderQuiz() {
    const shell = $("#quiz-shell");
    if (!shell) return;

    const total = QUIZ_QUESTIONS.length;

    if (state.quizIndex >= total) {
      const rankInfo =
        QUIZ_RANKS.find((r) => state.quizScore >= r.min) || QUIZ_RANKS[QUIZ_RANKS.length - 1];
      shell.innerHTML = `
        <div class="quiz-result-box">
          <span class="quiz-result-rank">${escapeHtml(rankInfo.rank)}</span>
          <h3 class="quiz-result-score">${state.quizScore} / ${total} 問正解</h3>
          <p class="quiz-result-comment">${escapeHtml(rankInfo.comment)}</p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" id="quiz-retry-btn">もう一度挑戦する</button>
            <a href="#archive" class="btn btn-secondary">アーカイブで復習する</a>
          </div>
        </div>
      `;
      const retry = $("#quiz-retry-btn", shell);
      if (retry) {
        retry.addEventListener("click", () => {
          state.quizIndex = 0;
          state.quizScore = 0;
          state.quizAnswered = false;
          renderQuiz();
        });
      }
      return;
    }

    const q = QUIZ_QUESTIONS[state.quizIndex];
    const progressPct = Math.round(((state.quizIndex + (state.quizAnswered ? 1 : 0)) / total) * 100);
    const letters = ["A", "B", "C", "D"];

    shell.innerHTML = `
      <div class="quiz-progress-head">
        <span>QUESTION ${String(state.quizIndex + 1).padStart(2, "0")} / ${total}</span>
        <span>SCORE: ${state.quizScore}</span>
      </div>
      <div class="quiz-progress-bar" aria-hidden="true">
        <div class="quiz-progress-fill" style="width:${progressPct}%"></div>
      </div>
      <span class="quiz-q-cat">${escapeHtml(q.category)}</span>
      <h3 class="quiz-question">${escapeHtml(q.question)}</h3>
      <div class="quiz-options" id="quiz-options">
        ${q.options
          .map(
            (opt, i) => `
              <button type="button" class="quiz-option" data-opt-index="${i}">
                <span class="quiz-option-letter">${letters[i]}</span>
                <span>${escapeHtml(opt)}</span>
              </button>
            `
          )
          .join("")}
      </div>
      <div id="quiz-feedback-slot"></div>
    `;

    $$(".quiz-option", shell).forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.quizAnswered) return;
        state.quizAnswered = true;
        const chosen = Number(btn.getAttribute("data-opt-index"));
        const isCorrect = chosen === q.answer;
        if (isCorrect) state.quizScore += 1;

        $$(".quiz-option", shell).forEach((b, idx) => {
          b.disabled = true;
          if (idx === q.answer) b.classList.add("is-correct");
          if (idx === chosen && !isCorrect) b.classList.add("is-wrong");
        });

        const fill = $(".quiz-progress-fill", shell);
        if (fill) {
          fill.style.width = `${Math.round(((state.quizIndex + 1) / total) * 100)}%`;
        }

        const slot = $("#quiz-feedback-slot", shell);
        if (slot) {
          slot.innerHTML = `
            <div class="quiz-feedback">
              <p class="quiz-feedback-head ${isCorrect ? "is-correct" : "is-wrong"}">
                ${isCorrect ? "正解！" : `不正解 — 正解は「${letters[q.answer]}. ${escapeHtml(q.options[q.answer])}」`}
              </p>
              <p class="quiz-feedback-body">${escapeHtml(q.explanation)}</p>
              <button type="button" class="btn btn-primary btn-sm" id="quiz-next-btn">
                ${state.quizIndex + 1 < total ? "次の問題へ →" : "結果と調査官ランクを見る →"}
              </button>
            </div>
          `;
          const next = $("#quiz-next-btn", slot);
          if (next) {
            next.addEventListener("click", () => {
              state.quizIndex += 1;
              state.quizAnswered = false;
              renderQuiz();
            });
          }
        }
      });
    });
  }

  // --------------------------------------------------------------------------
  // Deep Link Check (#file=...)
  // --------------------------------------------------------------------------
  function checkInitialHash() {
    const hash = window.location.hash || "";
    if (hash.startsWith("#file=")) {
      const id = decodeURIComponent(hash.slice(6));
      if (legendById.has(id)) {
        openModal(id);
      }
    }
  }

  // --------------------------------------------------------------------------
  // Boot
  // --------------------------------------------------------------------------
  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    initMobileNav();
    initArchiveControls();
    initModal();
    initGlossarySearch();

    renderArchive();
    renderTimeline();
    renderMechanisms();
    renderGlossary();
    renderQuiz();
    checkInitialHash();

    if (window.UrbanLegendsCounter && typeof window.UrbanLegendsCounter.init === "function") {
      window.UrbanLegendsCounter.init();
    }
  });
})();
