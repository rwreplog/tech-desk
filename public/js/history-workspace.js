import { showToast, tableLoadingSkeletonHtml } from "./ui.js";
import { logActivity } from "./gamification.js";
import { loadStats } from "./stats.js";
import { escapeHtml, escapeAttr, buildCardLabelsHtml, buildCardLinksHtml } from "./labels.js";
import { setPrimaryView } from "./desk-files.js";

const TAB_ARCHIVE = "archive";
const TAB_ACTIVITY = "activity";
const LS_TAB_KEY = "kanban-history-tab";
const LS_PAGE_SIZE_KEY = "kanban-history-page-size";
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

let archiveData = [];
let activityData = [];
let activeTab = TAB_ARCHIVE;

let archiveSortCol = "completed";
let archiveSortDir = "desc";
let activitySortCol = "time";
let activitySortDir = "desc";

let archivePage = 1;
let activityPage = 1;
let pageSize = 25;
let archiveSourceFilter = "all";
let activityActionFilter = "all";

function activityIconName(action) {
    const a = String(action || "");
    if (a.includes("Deleted")) return "trash-2";
    if (a.includes("Created")) return "plus-circle";
    if (a.includes("Completed")) return "check-circle-2";
    if (a.includes("Moved")) return "arrow-right-left";
    if (a.includes("Renamed")) return "pencil";
    if (a.includes("blocker") || a.includes("Blocker")) return "construction";
    if (a.includes("parked") || a.includes("Parked")) return "pause-circle";
    if (a.includes("archive") || a.includes("Archive")) return "archive";
    if (a.includes("Auto-archived")) return "timer";
    if (a.includes("Quick Win") || a.includes("win")) return "trophy";
    if (a.includes("Pinned") || a.includes("pin")) return "pin";
    return "history";
}

function formatDate(val) {
    if (!val) return "—";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString();
}

function isAutoArchived(card) {
    return card && (card.AutoArchived === "1" || card.AutoArchived === 1);
}

function archiveSourceCellHtml(card) {
    return isAutoArchived(card)
        ? `<span class="history-source-badge history-source-badge--auto" title="Auto-archived from Done after the configured number of days">Auto</span>`
        : `<span class="history-source-badge history-source-badge--manual">Manual</span>`;
}

function formatDateTime(val) {
    if (!val) return "—";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
    });
}

function isHistoryOpen() {
    return document.body?.dataset?.primaryView === "history";
}

function setActiveTab(tab) {
    activeTab = tab === TAB_ACTIVITY ? TAB_ACTIVITY : TAB_ARCHIVE;
    try {
        localStorage.setItem(LS_TAB_KEY, activeTab);
    } catch {
        /* ignore */
    }

    document.querySelectorAll(".history-tab").forEach((btn) => {
        const on = btn.dataset.historyTab === activeTab;
        btn.classList.toggle("active", on);
        btn.setAttribute("aria-selected", on ? "true" : "false");
    });

    const archivePanel = document.getElementById("historyPanelArchive");
    const activityPanel = document.getElementById("historyPanelActivity");
    if (archivePanel) {
        archivePanel.hidden = activeTab !== TAB_ARCHIVE;
        archivePanel.classList.toggle("history-panel--active", activeTab === TAB_ARCHIVE);
    }
    if (activityPanel) {
        activityPanel.hidden = activeTab !== TAB_ACTIVITY;
        activityPanel.classList.toggle("history-panel--active", activeTab === TAB_ACTIVITY);
    }

    const searchWrap = document.getElementById("historySearchWrap");
    if (searchWrap) searchWrap.hidden = activeTab !== TAB_ARCHIVE;

    if (document.body?.dataset?.primaryView === "history") syncHistoryHash();

    if (activeTab === TAB_ARCHIVE) renderArchiveTable();
    else renderActivityTable();
    syncHistoryDashActiveState();
}

function getArchiveFilter() {
    return (document.getElementById("historySearchInput")?.value || "").toLowerCase().trim();
}

function loadPageSizeFromStorage() {
    try {
        const n = parseInt(localStorage.getItem(LS_PAGE_SIZE_KEY), 10);
        if (PAGE_SIZE_OPTIONS.includes(n)) pageSize = n;
    } catch {
        /* ignore */
    }
}

function clampPage(page, totalPages) {
    const tp = Math.max(1, totalPages);
    return Math.min(Math.max(1, page), tp);
}

function renderHistoryPagination(pagerEl, { page, total, onPage }) {
    if (!pagerEl) return;
    const totalPages = Math.max(1, Math.ceil(total / pageSize) || 1);
    const pageClamped = clampPage(page, totalPages);
    if (pageClamped !== page) {
        onPage(pageClamped);
        return;
    }

    const start = total === 0 ? 0 : (pageClamped - 1) * pageSize + 1;
    const end = Math.min(pageClamped * pageSize, total);
    const rangeLabel =
        total === 0 ? "No rows" : `Showing ${start}–${end} of ${total}`;
    const prevDisabled = pageClamped <= 1 ? "disabled" : "";
    const nextDisabled = pageClamped >= totalPages ? "disabled" : "";

    const sizeOptions = PAGE_SIZE_OPTIONS.map(
        (n) =>
            `<option value="${n}"${n === pageSize ? " selected" : ""}>${n}</option>`
    ).join("");

    pagerEl.innerHTML = `
        <span class="history-pagination-meta">${rangeLabel}</span>
        <div class="history-pagination-controls">
            <label class="history-pagination-size">
                <span>Per page</span>
                <select class="history-page-size-select" aria-label="Rows per page">${sizeOptions}</select>
            </label>
            <div class="history-pagination-btns">
                <button type="button" class="history-pagination-btn" data-pager-action="prev" ${prevDisabled} aria-label="Previous page">Prev</button>
                <span class="history-pagination-meta">Page ${pageClamped} / ${totalPages}</span>
                <button type="button" class="history-pagination-btn" data-pager-action="next" ${nextDisabled} aria-label="Next page">Next</button>
            </div>
        </div>`;

    pagerEl.querySelector('[data-pager-action="prev"]')?.addEventListener("click", () => {
        if (pageClamped > 1) onPage(pageClamped - 1);
    });
    pagerEl.querySelector('[data-pager-action="next"]')?.addEventListener("click", () => {
        if (pageClamped < totalPages) onPage(pageClamped + 1);
    });
    pagerEl.querySelector(".history-page-size-select")?.addEventListener("change", (e) => {
        const n = parseInt(e.target.value, 10);
        if (!PAGE_SIZE_OPTIONS.includes(n)) return;
        pageSize = n;
        try {
            localStorage.setItem(LS_PAGE_SIZE_KEY, String(n));
        } catch {
            /* ignore */
        }
        onPage(1);
    });
}

function getFilteredSortedArchiveRows() {
    const query = getArchiveFilter();
    let rows = query
        ? archiveData.filter(
              (c) =>
                  (c.Title || "").toLowerCase().includes(query) ||
                  (c.Description || "").toLowerCase().includes(query) ||
                  (c.Labels || "").toLowerCase().includes(query) ||
                  (c.Tags || "").toLowerCase().includes(query)
          )
        : [...archiveData];

    if (archiveSourceFilter === "auto") {
        rows = rows.filter((c) => isAutoArchived(c));
    } else if (archiveSourceFilter === "manual") {
        rows = rows.filter((c) => !isAutoArchived(c));
    }

    const priOrder = { High: 0, Medium: 1, Low: 2 };
    rows.sort((a, b) => {
        let cmp = 0;
        if (archiveSortCol === "title") cmp = (a.Title || "").localeCompare(b.Title || "");
        else if (archiveSortCol === "source") {
            const sa = isAutoArchived(a) ? 1 : 0;
            const sb = isAutoArchived(b) ? 1 : 0;
            cmp = sa - sb;
        } else if (archiveSortCol === "priority")
            cmp = (priOrder[a.Priority] ?? 1) - (priOrder[b.Priority] ?? 1);
        else if (archiveSortCol === "labels")
            cmp = (a.Labels || "").localeCompare(b.Labels || "");
        else if (archiveSortCol === "completed")
            cmp = (a.CompletedAt || "").localeCompare(b.CompletedAt || "");
        else if (archiveSortCol === "created")
            cmp = (a.CreatedAt || "").localeCompare(b.CreatedAt || "");
        return archiveSortDir === "desc" ? -cmp : cmp;
    });
    return { rows, query };
}

function activityCategory(action) {
    const a = String(action || "");
    if (a.includes("Deleted")) return "deleted";
    if (a.includes("Created")) return "created";
    if (a.includes("Completed")) return "completed";
    if (a.includes("Moved")) return "moved";
    if (a.includes("archive") || a.includes("Archive") || a.includes("Auto-archived")) return "archived";
    return "other";
}

function animateDashCount(el, target) {
    if (!el) return;
    const end = Number(target) || 0;
    const start = Number(el.textContent) || 0;
    if (start === end) {
        el.textContent = String(end);
        return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        el.textContent = String(end);
        return;
    }
    const duration = 420;
    const t0 = performance.now();
    const tick = (now) => {
        const t = Math.min(1, (now - t0) / duration);
        const eased = 1 - (1 - t) * (1 - t);
        el.textContent = String(Math.round(start + (end - start) * eased));
        if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}

function syncHistoryDashActiveState() {
    document.querySelectorAll("[data-history-dash]").forEach((btn) => {
        const action = btn.dataset.historyDash;
        let active = false;
        if (action === "archive-all") active = activeTab === TAB_ARCHIVE && archiveSourceFilter === "all";
        else if (action === "archive-auto") active = activeTab === TAB_ARCHIVE && archiveSourceFilter === "auto";
        else if (action === "activity-all") active = activeTab === TAB_ACTIVITY && activityActionFilter === "all";
        else if (action === "activity-completed") active = activeTab === TAB_ACTIVITY && activityActionFilter === "completed";
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
}

function applyArchiveSourceFilter(source) {
    archiveSourceFilter = source;
    archivePage = 1;
    document.querySelectorAll(".history-source-filter").forEach((b) => {
        b.classList.toggle("active", b.dataset.source === archiveSourceFilter);
    });
    renderArchiveTable();
    syncHistoryDashActiveState();
}

function applyActivityActionFilter(filter) {
    activityActionFilter = filter;
    activityPage = 1;
    document.querySelectorAll(".history-activity-filter").forEach((b) => {
        b.classList.toggle("active", b.dataset.activityFilter === activityActionFilter);
    });
    renderActivityTable();
    syncHistoryDashActiveState();
}

function renderHistoryDashboard() {
    const dash = document.getElementById("historyDash");
    if (!dash) return;

    const archivedTotal = archiveData.length;
    const autoCount = archiveData.filter((c) => isAutoArchived(c)).length;
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const weekActivity = activityData.filter((log) => {
        const t = log.Timestamp ? new Date(log.Timestamp).getTime() : NaN;
        return Number.isFinite(t) && t >= weekAgo;
    });
    const completionsWeek = weekActivity.filter((log) =>
        String(log.Action || "").toLowerCase().includes("completed")
    ).length;

    const archivedEl = document.getElementById("historyDashArchived");
    const autoEl = document.getElementById("historyDashAuto");
    const weekActivityEl = document.getElementById("historyDashWeekActivity");
    const completionsEl = document.getElementById("historyDashCompletions");
    if (archivedEl) animateDashCount(archivedEl, archivedTotal);
    if (autoEl) animateDashCount(autoEl, autoCount);
    if (weekActivityEl) animateDashCount(weekActivityEl, weekActivity.length);
    if (completionsEl) animateDashCount(completionsEl, completionsWeek);

    const lead = document.getElementById("historyDashLead");
    if (lead) {
        if (archivedTotal === 0 && activityData.length === 0) {
            lead.textContent = "Archive and activity will appear here as you work on the board.";
        } else if (weekActivity.length === 0) {
            lead.textContent = "No activity logged in the last 7 days.";
        } else {
            const counts = {};
            weekActivity.forEach((log) => {
                const cat = activityCategory(log.Action);
                if (cat !== "other") counts[cat] = (counts[cat] || 0) + 1;
            });
            const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
            lead.textContent = top
                ? `Most common this week: ${top[0]} (${top[1]})`
                : `${weekActivity.length} events in the last 7 days`;
        }
    }

    dash.hidden = false;
    syncHistoryDashActiveState();
    if (typeof lucide !== "undefined") lucide.createIcons({ node: dash });
}

function markArchiveTextOverflow(tbody, selector, truncatedClass) {
    tbody.querySelectorAll(selector).forEach((btn) => {
        const text = btn.querySelector("[data-expand-text]");
        if (!text) return;
        const truncated = text.scrollWidth > text.clientWidth + 1;
        btn.classList.toggle(truncatedClass, truncated);
        if (!truncated) {
            btn.disabled = true;
            btn.setAttribute("aria-expanded", "false");
        }
    });
}

function wireArchiveExpandCells(tbody) {
    if (!tbody || tbody.dataset.expandCellsWired === "1") return;
    tbody.dataset.expandCellsWired = "1";
    tbody.addEventListener("click", (e) => {
        const titleBtn = e.target.closest(".history-title-cell");
        if (titleBtn && !titleBtn.disabled) {
            e.stopPropagation();
            const expanded = titleBtn.classList.toggle("is-expanded");
            titleBtn.setAttribute("aria-expanded", expanded ? "true" : "false");
            return;
        }
        const descBtn = e.target.closest(".history-desc-cell-btn");
        if (descBtn && !descBtn.disabled) {
            e.stopPropagation();
            const expanded = descBtn.classList.toggle("is-expanded");
            descBtn.setAttribute("aria-expanded", expanded ? "true" : "false");
            return;
        }
        const previewBtn = e.target.closest(".history-preview-btn");
        if (previewBtn) {
            e.stopPropagation();
            const previewId = previewBtn.getAttribute("aria-controls");
            const row = previewId ? document.getElementById(previewId) : null;
            if (!row) return;
            const open = row.hidden;
            row.hidden = !open;
            previewBtn.setAttribute("aria-expanded", open ? "true" : "false");
            previewBtn.classList.toggle("is-active", open);
        }
    });
}

function archivePreviewId(title) {
    return `history-preview-${encodeURIComponent(title).replace(/%/g, "")}`;
}

function archiveNotesSnippet(notes) {
    const raw = String(notes ?? "").trim();
    if (!raw) return "";
    const flat = raw.replace(/\s+/g, " ");
    const cut = flat.length > 220 ? `${flat.slice(0, 218)}…` : flat;
    return escapeHtml(cut);
}

function renderArchiveTable() {
    const tbody = document.getElementById("historyArchiveTbody");
    const countEl = document.getElementById("historyArchiveCount");
    const pagerEl = document.getElementById("historyArchivePagination");
    const tableWrap = document.querySelector("#historyPanelArchive .history-table-wrap");
    if (!tbody) return;

    const { rows, query } = getFilteredSortedArchiveRows();

    if (countEl) countEl.textContent = String(archiveData.length);

    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize) || 1);
    archivePage = clampPage(archivePage, totalPages);
    const pageRows = rows.slice((archivePage - 1) * pageSize, archivePage * pageSize);

    renderHistoryPagination(pagerEl, {
        page: archivePage,
        total: rows.length,
        onPage: (p) => {
            archivePage = p;
            renderArchiveTable();
            tableWrap?.scrollTo({ top: 0, behavior: "smooth" });
        }
    });

    if (rows.length === 0) {
        const emptyMsg = query
            ? "No matching archived cards"
            : archiveSourceFilter === "auto"
              ? "No auto-archived cards"
              : archiveSourceFilter === "manual"
                ? "No manually archived cards"
                : "No archived cards";
        tbody.innerHTML = `<tr><td colspan="8" class="history-table-empty">${escapeHtml(emptyMsg)}</td></tr>`;
        return;
    }

    tbody.innerHTML = pageRows
        .map((card) => {
            const title = card.Title || "";
            const titleAttr = escapeAttr(title);
            const labelsCell = buildCardLabelsHtml(card.Labels || "");
            const linksHtml = buildCardLinksHtml(card.Links || "");
            const p = card.Priority || "Medium";
            const desc = card.Description || "";
            const descText = desc ? escapeHtml(desc) : "—";
            const previewId = archivePreviewId(title);
            const labelsBlock =
                labelsCell || linksHtml
                    ? `<div class="history-archive-labels-block">${labelsCell}${linksHtml ? `<div class="history-archive-links">${linksHtml}</div>` : ""}</div>`
                    : "—";
            const notesBlock = archiveNotesSnippet(card.Notes);
            return `<tr class="history-archive-row" data-title="${titleAttr}">
                <td class="table-title"><button type="button" class="history-title-cell" aria-expanded="false" aria-label="Show full title"><span class="history-title-text" data-expand-text>${escapeHtml(title)}</span><i data-lucide="chevron-down" class="icon-sm history-title-expand-icon" aria-hidden="true"></i></button></td>
                <td class="history-source-cell">${archiveSourceCellHtml(card)}</td>
                <td><span class="priority-badge priority-${String(p).toLowerCase()}">${escapeHtml(p)}</span></td>
                <td class="table-labels-cell">${labelsBlock}</td>
                <td style="font-family:var(--font-mono);font-size:0.7rem;color:var(--text-muted);">${formatDate(card.CompletedAt)}</td>
                <td style="font-family:var(--font-mono);font-size:0.7rem;color:var(--text-muted);">${formatDate(card.CreatedAt)}</td>
                <td class="history-desc-cell"><button type="button" class="history-desc-cell-btn" aria-expanded="false" aria-label="Show full description"${desc ? "" : " disabled"}><span data-expand-text>${descText}</span><i data-lucide="chevron-down" class="icon-sm history-desc-expand-icon" aria-hidden="true"></i></button></td>
                <td class="table-actions">
                    <button type="button" class="table-action-btn history-preview-btn" aria-expanded="false" aria-controls="${previewId}" title="Show details" aria-label="Show card details"><i data-lucide="panel-bottom-open" class="icon-sm"></i></button>
                    <button type="button" class="table-action-btn history-restore-btn" data-title="${titleAttr}" title="Restore to To Do" aria-label="Restore to To Do"><i data-lucide="rotate-ccw" class="icon-sm"></i></button>
                    <button type="button" class="table-action-btn danger history-delete-btn" data-title="${titleAttr}" title="Delete permanently" aria-label="Delete permanently"><i data-lucide="trash-2" class="icon-sm"></i></button>
                </td>
            </tr>
            <tr class="history-archive-preview-row" id="${previewId}" hidden>
                <td colspan="8">
                    <div class="history-archive-preview">
                        ${labelsCell ? `<div class="history-archive-preview-block"><span class="history-archive-preview-label">Labels</span>${labelsCell}</div>` : ""}
                        ${linksHtml ? `<div class="history-archive-preview-block"><span class="history-archive-preview-label">Links</span>${linksHtml}</div>` : ""}
                        ${desc ? `<div class="history-archive-preview-block"><span class="history-archive-preview-label">Description</span><p>${escapeHtml(desc)}</p></div>` : ""}
                        ${notesBlock ? `<div class="history-archive-preview-block"><span class="history-archive-preview-label">Notes</span><p class="history-preview-notes">${notesBlock}</p></div>` : ""}
                        ${!labelsCell && !linksHtml && !desc && !notesBlock ? `<p class="history-archive-preview-empty">No extra details for this card.</p>` : ""}
                    </div>
                </td>
            </tr>`;
        })
        .join("");

    if (typeof lucide !== "undefined") lucide.createIcons({ node: tbody });

    wireArchiveExpandCells(tbody);
    requestAnimationFrame(() => {
        markArchiveTextOverflow(tbody, ".history-title-cell", "history-title-cell--truncated");
        markArchiveTextOverflow(tbody, ".history-desc-cell-btn", "history-desc-cell-btn--truncated");
    });

    tbody.querySelectorAll(".history-restore-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            void restoreCard(btn.dataset.title);
        });
    });
    tbody.querySelectorAll(".history-delete-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            void deleteArchivedCard(btn.dataset.title);
        });
    });
}

function getActivityFilter() {
    return (document.getElementById("historyActivitySearchInput")?.value || "").toLowerCase().trim();
}

function getFilteredSortedActivityRows() {
    const query = getActivityFilter();
    let rows = query
        ? activityData.filter((log) => {
              const blob = [log.Action, log.CardTitle, log.Details, log.Timestamp]
                  .map((x) => String(x || "").toLowerCase())
                  .join(" ");
              return blob.includes(query);
          })
        : [...activityData];

    if (activityActionFilter !== "all") {
        rows = rows.filter((log) => activityCategory(log.Action) === activityActionFilter);
    }

    rows.sort((a, b) => {
        let cmp = 0;
        if (activitySortCol === "action") cmp = (a.Action || "").localeCompare(b.Action || "");
        else if (activitySortCol === "card") cmp = (a.CardTitle || "").localeCompare(b.CardTitle || "");
        else if (activitySortCol === "details") cmp = (a.Details || "").localeCompare(b.Details || "");
        else cmp = (a.Timestamp || "").localeCompare(b.Timestamp || "");
        return activitySortDir === "desc" ? -cmp : cmp;
    });
    return { rows, query };
}

function renderActivityTable() {
    const tbody = document.getElementById("historyActivityTbody");
    const countEl = document.getElementById("historyActivityCount");
    const pagerEl = document.getElementById("historyActivityPagination");
    const tableWrap = document.querySelector("#historyPanelActivity .history-table-wrap");
    if (!tbody) return;

    const { rows, query } = getFilteredSortedActivityRows();

    if (countEl) countEl.textContent = String(activityData.length);

    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize) || 1);
    activityPage = clampPage(activityPage, totalPages);
    const pageRows = rows.slice((activityPage - 1) * pageSize, activityPage * pageSize);

    renderHistoryPagination(pagerEl, {
        page: activityPage,
        total: rows.length,
        onPage: (p) => {
            activityPage = p;
            renderActivityTable();
            tableWrap?.scrollTo({ top: 0, behavior: "smooth" });
        }
    });

    if (rows.length === 0) {
        const emptyMsg = query
            ? "No matching activity"
            : activityActionFilter !== "all"
              ? `No ${activityActionFilter} activity`
              : "No activity yet";
        tbody.innerHTML = `<tr><td colspan="4" class="history-table-empty">${escapeHtml(emptyMsg)}</td></tr>`;
        return;
    }

    tbody.innerHTML = pageRows
        .map((log) => {
            const icon = activityIconName(log.Action);
            const action = escapeHtml(log.Action || "");
            const title = log.CardTitle ? escapeHtml(String(log.CardTitle)) : "—";
            const details = log.Details ? escapeHtml(String(log.Details)) : "—";
            return `<tr class="history-activity-row">
                <td class="history-time-cell"><span class="history-activity-icon" aria-hidden="true"><i data-lucide="${icon}" class="icon-sm"></i></span>${formatDateTime(log.Timestamp)}</td>
                <td>${action}</td>
                <td class="table-title">${title}</td>
                <td class="history-details-cell">${details}</td>
            </tr>`;
        })
        .join("");

    if (typeof lucide !== "undefined") lucide.createIcons({ node: tbody });
}

async function fetchArchive() {
    const res = await fetch("/archive-cards");
    if (!res.ok) throw new Error("archive");
    archiveData = await res.json();
}

async function fetchActivity() {
    const res = await fetch("/activity-log");
    if (!res.ok) throw new Error("activity");
    activityData = await res.json();
}

export async function loadArchive() {
    if (!isHistoryOpen()) return;
    try {
        await fetchArchive();
        renderArchiveTable();
    } catch {
        const tbody = document.getElementById("historyArchiveTbody");
        if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="history-table-empty">Failed to load archive.</td></tr>';
    }
}

export async function loadActivity() {
    if (!isHistoryOpen()) return;
    try {
        await fetchActivity();
        renderActivityTable();
    } catch {
        const tbody = document.getElementById("historyActivityTbody");
        if (tbody) tbody.innerHTML = '<tr><td colspan="4" class="history-table-empty">Failed to load activity.</td></tr>';
    }
}

/** Called after new activity is logged while History workspace may be open. */
export function refreshActivityIfOpen() {
    if (!isHistoryOpen() || activeTab !== TAB_ACTIVITY) return;
    void loadActivity();
}

async function loadHistoryContent() {
    const archiveTbody = document.getElementById("historyArchiveTbody");
    const activityTbody = document.getElementById("historyActivityTbody");
    const dash = document.getElementById("historyDash");
    if (dash) dash.hidden = true;
    if (archiveTbody) archiveTbody.innerHTML = tableLoadingSkeletonHtml(8, 6);
    if (activityTbody) activityTbody.innerHTML = tableLoadingSkeletonHtml(4, 6);
    try {
        await Promise.all([fetchArchive(), fetchActivity()]);
        renderHistoryDashboard();
        setActiveTab(activeTab);
    } catch {
        showToast("Could not load history", "error");
        setActiveTab(activeTab);
    }
    if (typeof lucide !== "undefined") {
        const ws = document.getElementById("historyWorkspace");
        if (ws) lucide.createIcons({ node: ws });
    }
}

async function restoreCard(title) {
    if (!title) return;
    try {
        const res = await fetch("/restore", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title, targetStatus: "To Do" })
        });
        if (!res.ok) throw new Error();
        showToast(`Restored "${title}" to To Do`, "success");
        logActivity("Restored card from archive", title);
        archiveData = archiveData.filter((c) => c.Title !== title);
        renderArchiveTable();
        renderHistoryDashboard();
        loadStats();
        setTimeout(() => location.reload(), 600);
    } catch {
        showToast("Failed to restore card", "error");
    }
}

async function deleteArchivedCard(title) {
    if (!title || !confirm(`Permanently delete "${title}"?`)) return;
    try {
        const res = await fetch("/delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title })
        });
        if (!res.ok) throw new Error();
        showToast(`Deleted "${title}"`, "success");
        logActivity("Permanently deleted archived card", title);
        archiveData = archiveData.filter((c) => c.Title !== title);
        renderArchiveTable();
        renderHistoryDashboard();
        loadStats();
    } catch {
        showToast("Failed to delete card", "error");
    }
}

function wireTableSort(tableId, onSort) {
    const table = document.getElementById(tableId);
    if (!table || table.dataset.sortWired === "1") return;
    table.dataset.sortWired = "1";
    table.querySelectorAll(".history-sort").forEach((th) => {
        th.addEventListener("click", () => {
            const col = th.dataset.sort;
            onSort(col, th);
        });
    });
}

function syncHistoryHash() {
    try {
        const base = `${location.pathname}${location.search}`;
        const suffix =
            activeTab === TAB_ACTIVITY ? "#history/activity" : "#history/archive";
        if (document.body?.dataset?.primaryView === "history") {
            history.replaceState(null, "", `${base}${suffix}`);
        }
    } catch {
        /* ignore */
    }
}

export function openHistoryWorkspace(tab) {
    if (tab === TAB_ACTIVITY || tab === TAB_ARCHIVE) activeTab = tab;
    setPrimaryView("history");
    syncHistoryHash();
    void loadHistoryContent();
}

export function initHistoryWorkspace() {
    try {
        const saved = localStorage.getItem(LS_TAB_KEY);
        if (saved === TAB_ACTIVITY || saved === TAB_ARCHIVE) activeTab = saved;
    } catch {
        /* ignore */
    }

    document.getElementById("historyWorkspaceBtn")?.addEventListener("click", () => openHistoryWorkspace(activeTab));
    document.querySelectorAll(".history-tab").forEach((btn) => {
        btn.addEventListener("click", () => setActiveTab(btn.dataset.historyTab));
    });

    loadPageSizeFromStorage();

    document.getElementById("historySearchInput")?.addEventListener("input", () => {
        archivePage = 1;
        renderArchiveTable();
    });

    document.getElementById("historyArchiveSourceFilters")?.addEventListener("click", (e) => {
        const btn = e.target.closest(".history-source-filter");
        if (!btn) return;
        const next = btn.dataset.source;
        if (!next || next === archiveSourceFilter) return;
        applyArchiveSourceFilter(next);
    });

    document.getElementById("historyActivitySearchInput")?.addEventListener("input", () => {
        activityPage = 1;
        renderActivityTable();
    });

    document.getElementById("historyActivityFilters")?.addEventListener("click", (e) => {
        const btn = e.target.closest(".history-activity-filter");
        if (!btn) return;
        const next = btn.dataset.activityFilter;
        if (!next || next === activityActionFilter) return;
        applyActivityActionFilter(next);
    });

    document.getElementById("historyDash")?.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-history-dash]");
        if (!btn) return;
        const action = btn.dataset.historyDash;
        if (action === "archive-all") {
            setActiveTab(TAB_ARCHIVE);
            applyArchiveSourceFilter("all");
        } else if (action === "archive-auto") {
            setActiveTab(TAB_ARCHIVE);
            applyArchiveSourceFilter("auto");
        } else if (action === "activity-all") {
            setActiveTab(TAB_ACTIVITY);
            applyActivityActionFilter("all");
        } else if (action === "activity-completed") {
            setActiveTab(TAB_ACTIVITY);
            applyActivityActionFilter("completed");
        }
    });

    wireTableSort("historyArchiveTable", (col, th) => {
        if (archiveSortCol === col) archiveSortDir = archiveSortDir === "asc" ? "desc" : "asc";
        else {
            archiveSortCol = col;
            archiveSortDir = "asc";
        }
        archivePage = 1;
        document.querySelectorAll("#historyArchiveTable .history-sort").forEach((h) => {
            h.classList.remove("sorted-asc", "sorted-desc");
        });
        th.classList.add(`sorted-${archiveSortDir}`);
        renderArchiveTable();
    });

    wireTableSort("historyActivityTable", (col, th) => {
        if (activitySortCol === col) activitySortDir = activitySortDir === "asc" ? "desc" : "asc";
        else {
            activitySortCol = col;
            activitySortDir = "desc";
        }
        activityPage = 1;
        document.querySelectorAll("#historyActivityTable .history-sort").forEach((h) => {
            h.classList.remove("sorted-asc", "sorted-desc");
        });
        th.classList.add(`sorted-${activitySortDir}`);
        renderActivityTable();
    });

    // Default sort indicators
    document
        .querySelector('#historyArchiveTable .history-sort[data-sort="completed"]')
        ?.classList.add("sorted-desc");
    document
        .querySelector('#historyActivityTable .history-sort[data-sort="time"]')
        ?.classList.add("sorted-desc");
}
