import { parseDateLocal } from './utils.js';
import { openEditModal, openDeleteModal } from './cards.js';
import { buildCardLabelsHtml, escapeAttr, escapeHtml, getLabelPalette, resolveColorForLabelName } from './labels.js';
import { ensureBoardPrimaryView } from './desk-files.js';
import { bumpCountIfChanged } from "./ambient-counts.js";
import { isDoingStatus } from "./utils.js";

let activeFilter = null;
let activeLabelFilter = null;
let cardCountCallbacks = [];
let activityHeatmapDetailData = {};
let activityHeatmapCounts = {};

export function getActiveFilter() {
    return activeFilter;
}

export const FILTER_SYNC_EVENT = "kanban-filters-sync";

function syncTodayViewSideEffects() {
    document.dispatchEvent(new CustomEvent(FILTER_SYNC_EVENT));
}

export function onCardCountsUpdated(fn) {
    cardCountCallbacks.push(fn);
}

function animateStatValue(el, newValue) {
    if (!el) return;
    const oldValue = el.textContent;
    if (oldValue !== String(newValue)) {
        el.textContent = newValue;
        el.classList.add("updated");
        setTimeout(() => el.classList.remove("updated"), 400);
    }
}

/** When /stats JSON is missing labelMix (cached SW response, etc.), mirror server logic from visible cards. */
function buildLabelMixFromBoardDom() {
    const cards = document.querySelectorAll(".board .card:not(.filtered-out)");
    if (cards.length === 0) return null;

    const palette = getLabelPalette();
    const counts = new Map();
    cards.forEach((card) => {
        const labels = (card.dataset.labels || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        if (labels.length === 0) {
            counts.set("Unlabeled", (counts.get("Unlabeled") || 0) + 1);
        } else {
            labels.forEach((lab) => counts.set(lab, (counts.get(lab) || 0) + 1));
        }
    });

    const totalCards = cards.length;
    const totalAssignments = [...counts.values()].reduce((a, b) => a + b, 0);
    const items = [...counts.entries()]
        .map(([name, count]) => ({
            name,
            count,
            color: resolveColorForLabelName(palette, name)
        }))
        .sort((a, b) => b.count - a.count);

    return { items, totalCards, totalAssignments };
}

/** Full-panel overlay in #statsBusy; use for initial dashboard fetch only (not every card update). */
export function setStatsPanelLoading(on) {
    const panel = document.getElementById("statsPanel");
    const busy = document.getElementById("statsBusy");
    panel?.setAttribute("aria-busy", on ? "true" : "false");
    if (busy) busy.hidden = !on;
}

export async function loadStats() {
    const res = await fetch("/stats", { cache: "no-store" });
    if (!res.ok) {
        let mix = buildLabelMixFromBoardDom();
        if (!mix) mix = { totalCards: 0, totalAssignments: 0, items: [] };
        renderLabelMix(mix);
        syncMetricsGridColumnCount();
        return;
    }
    const stats = await res.json();

    animateStatValue(document.getElementById("statTotal"), stats.total);
    animateStatValue(document.getElementById("statToDo"), stats.toDo);
    animateStatValue(document.getElementById("statDoing"), stats.doing);
    animateStatValue(document.getElementById("statDone"), stats.done);
    animateStatValue(document.getElementById("statWeek"), stats.completedThisWeek);
    animateStatValue(document.getElementById("statAvg"), stats.avgCompletionDays);
    animateStatValue(document.getElementById("statArchived"), stats.archived || 0);

    if (stats.overdue > 0) {
        document.getElementById("overdueCard").style.display = "block";
        animateStatValue(document.getElementById("statOverdue"), stats.overdue);
    } else {
        document.getElementById("overdueCard").style.display = "none";
    }
    syncMetricsGridColumnCount();

    const total = stats.toDo + stats.doing + stats.done;
    const progress = total > 0 ? Math.round((stats.done / total) * 100) : 0;
    document.getElementById("progressPercent").textContent = progress + "%";
    document.getElementById("progressFill").style.width = progress + "%";
    const progressTrack = document.getElementById("progressBarTrack");
    if (progressTrack) progressTrack.setAttribute("aria-valuenow", String(progress));

    let mix = stats.labelMix;
    if (!mix) {
        mix = buildLabelMixFromBoardDom();
    }
    if (!mix) {
        const tc = Number(stats.total);
        if (!Number.isFinite(tc) || tc === 0) {
            mix = { totalCards: 0, totalAssignments: 0, items: [] };
        }
    }
    renderLabelMix(mix);
    updateFilterCounts();
    loadBurndown();
    loadActivityHeatmap();
}

async function loadActivityHeatmap() {
    const chart = document.getElementById("activityHeatmapChart");
    const popover = document.getElementById("activityHeatmapPopover");
    if (!chart) return;
    try {
        const res = await fetch("/activity-heatmap", { cache: "no-store" });
        if (!res.ok) throw new Error("heatmap");
        const data = await res.json();
        const counts = data.counts || {};
        activityHeatmapCounts = counts;
        activityHeatmapDetailData = data.details || {};
        const weeks = Number(data.weeks) || 26;
        const values = Object.values(counts);
        const max = Math.max(...values, 1);

        const today = new Date();
        today.setHours(12, 0, 0, 0);
        const start = new Date(today);
        start.setDate(start.getDate() - weeks * 7 + 1);
        while (start.getDay() !== 0) start.setDate(start.getDate() - 1);

        const cells = [];
        const cursor = new Date(start);
        while (cursor <= today) {
            const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
            const count = counts[key] || 0;
            const level = count === 0 ? 0 : Math.min(4, Math.ceil((count / max) * 4));
            const label = cursor.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
            const tip = count === 0 ? `${label}: no completions` : `${label}: ${count} completion${count === 1 ? "" : "s"}`;
            cells.push(
                `<button type="button" class="activity-heatmap-cell activity-heatmap-cell--l${level}" data-heatmap-key="${escapeAttr(key)}" title="${escapeAttr(tip)}" aria-label="${escapeAttr(tip)}"></button>`
            );
            cursor.setDate(cursor.getDate() + 1);
        }

        if (cells.length === 0) {
            chart.innerHTML = `<p class="activity-heatmap-empty">Not enough history yet.</p>`;
            popover?.setAttribute("hidden", "");
            return;
        }

        chart.innerHTML = `<div class="activity-heatmap-grid" style="--heatmap-weeks:${weeks}">${cells.join("")}</div>`;
        chart.setAttribute("aria-label", `Activity heatmap, ${weeks} weeks of completions`);
        wireActivityHeatmapInteractivity(chart, popover);
    } catch {
        chart.innerHTML = `<p class="activity-heatmap-empty">Could not load activity heatmap.</p>`;
        popover?.setAttribute("hidden", "");
    }
}

async function loadBurndown() {
    const chart = document.getElementById("burndownChart");
    const popover = document.getElementById("burndownDetailPopover");
    if (!chart) return;
    try {
        const res = await fetch("/burndown", { cache: "no-store" });
        if (!res.ok) throw new Error("burndown");
        const data = await res.json();
        if (!Array.isArray(data) || data.length === 0) {
            chart.innerHTML = `<p class="burndown-empty">Not enough history yet.</p>`;
            chart.setAttribute("aria-label", "Burndown chart empty");
            popover?.setAttribute("hidden", "");
            return;
        }
        const maxVal = Math.max(...data.map((d) => Math.max(d.remaining || 0, d.completed || 0)), 1);
        chart.innerHTML = data
            .map((d, i) => {
                const openH = Math.max(((d.remaining || 0) / maxVal) * 100, 4);
                const doneH = Math.max(((d.completed || 0) / maxVal) * 100, 4);
                const showDate = i === 0 || i === data.length - 1 || i === Math.floor(data.length / 2);
                const dateLabel = new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric"
                });
                const tip = `${dateLabel}: ${d.remaining} open, ${d.completed} completed (cumulative)`;
                return `<button type="button" class="burndown-day" data-burndown-index="${i}" title="${escapeAttr(tip)}" aria-label="${escapeAttr(tip)}">
                    <div class="burndown-day-bars">
                        <div class="burndown-bar burndown-bar--open" style="height:${openH}%"></div>
                        <div class="burndown-bar burndown-bar--done" style="height:${doneH}%"></div>
                    </div>
                    ${showDate ? `<span class="burndown-day-label">${escapeHtml(dateLabel)}</span>` : `<span class="burndown-day-label burndown-day-label--spacer"></span>`}
                </button>`;
            })
            .join("");
        chart.setAttribute("aria-label", "14-day burndown: open vs completed cumulative counts");
        wireBurndownInteractivity(chart, popover, data);
    } catch {
        chart.innerHTML = `<p class="burndown-empty">Could not load burndown.</p>`;
        popover?.setAttribute("hidden", "");
    }
}

function formatBurndownCardList(titles, limit = 6) {
    const list = Array.isArray(titles) ? titles.filter(Boolean) : [];
    if (list.length === 0) return `<p class="burndown-detail-empty">None</p>`;
    const shown = list.slice(0, limit);
    const more = list.length - shown.length;
    return `<ul class="burndown-detail-list">${shown.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}${more > 0 ? `<li class="burndown-detail-more">+${more} more</li>` : ""}</ul>`;
}

function hideBurndownPopover(popover) {
    if (!popover) return;
    popover.hidden = true;
    popover.replaceChildren();
}

function showBurndownPopover(popover, dayEl, day) {
    if (!popover || !dayEl || !day) return;
    const dateLabel = new Date(`${day.date}T12:00:00`).toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric"
    });
    popover.innerHTML = `<div class="burndown-detail-head"><strong>${escapeHtml(dateLabel)}</strong><span>${day.remaining} open · ${day.completed} done</span></div>
        <div class="burndown-detail-section burndown-detail-section--done"><span class="burndown-detail-label">Completed this day</span>${formatBurndownCardList(day.completedOnDay)}</div>
        <div class="burndown-detail-section burndown-detail-section--open"><span class="burndown-detail-label">Still open</span>${formatBurndownCardList(day.openCards)}</div>`;
    popover.hidden = false;

    const wrap = dayEl.closest(".burndown-chart-wrap");
    const wrapRect = wrap?.getBoundingClientRect();
    const dayRect = dayEl.getBoundingClientRect();
    if (!wrapRect) return;

    const centerX = dayRect.left - wrapRect.left + dayRect.width / 2;
    popover.style.left = `${Math.max(12, Math.min(centerX, wrapRect.width - 12))}px`;
    popover.style.top = `${Math.max(8, dayRect.top - wrapRect.top - 8)}px`;

    requestAnimationFrame(() => {
        const popW = popover.offsetWidth;
        const maxLeft = Math.max(12, wrapRect.width - 12);
        let left = parseFloat(popover.style.left) || centerX;
        left = Math.max(popW / 2 + 4, Math.min(left, maxLeft - popW / 2));
        popover.style.left = `${left}px`;
    });
}

function formatHeatmapDetailList(titles, limit = 6) {
    const list = Array.isArray(titles) ? titles.filter(Boolean) : [];
    if (list.length === 0) return `<p class="chart-detail-empty">None</p>`;
    const shown = list.slice(0, limit);
    const more = list.length - shown.length;
    return `<ul class="chart-detail-list">${shown.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}${more > 0 ? `<li class="chart-detail-more">+${more} more</li>` : ""}</ul>`;
}

function hideChartDetailPopover(popover) {
    if (!popover) return;
    popover.hidden = true;
    popover.replaceChildren();
}

function showActivityHeatmapPopover(popover, cellEl, key) {
    if (!popover || !cellEl || !key) return;
    const detail = activityHeatmapDetailData[key] || { completions: [], wins: [] };
    const completions = detail.completions || [];
    const wins = detail.wins || [];
    const aggregateCount = activityHeatmapCounts[key] || 0;
    const total = completions.length + wins.length || aggregateCount;
    const dateLabel = new Date(`${key}T12:00:00`).toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric"
    });
    const summary =
        completions.length || wins.length
            ? `${completions.length} completion${completions.length === 1 ? "" : "s"} · ${wins.length} quick win${wins.length === 1 ? "" : "s"}`
            : aggregateCount > 0
              ? `${aggregateCount} event${aggregateCount === 1 ? "" : "s"}`
              : "No activity";

    let bodyHtml;
    if ((completions.length || wins.length) === 0 && aggregateCount > 0) {
        bodyHtml = `<div class="chart-detail-section"><span class="chart-detail-label">Activity</span><p class="chart-detail-empty">${aggregateCount} completion${aggregateCount === 1 ? "" : "s"} or quick win${aggregateCount === 1 ? "" : "s"} this day. Restart the app server for names.</p></div>`;
    } else {
        bodyHtml = `<div class="chart-detail-section chart-detail-section--done"><span class="chart-detail-label">Completions (${completions.length})</span>${formatHeatmapDetailList(completions)}</div>
        <div class="chart-detail-section chart-detail-section--win"><span class="chart-detail-label">Quick wins (${wins.length})</span>${formatHeatmapDetailList(wins)}</div>`;
    }

    popover.innerHTML = `<div class="chart-detail-head"><strong>${escapeHtml(dateLabel)}</strong><span>${escapeHtml(summary)}</span></div>${bodyHtml}`;
    popover.hidden = false;

    const wrap = cellEl.closest(".activity-heatmap-chart-wrap");
    const wrapRect = wrap?.getBoundingClientRect();
    const cellRect = cellEl.getBoundingClientRect();
    if (!wrapRect) return;

    const centerX = cellRect.left - wrapRect.left + cellRect.width / 2;
    popover.style.left = `${Math.max(12, Math.min(centerX, wrapRect.width - 12))}px`;
    popover.style.top = `${Math.max(8, cellRect.top - wrapRect.top - 8)}px`;

    requestAnimationFrame(() => {
        const popW = popover.offsetWidth;
        const maxLeft = Math.max(12, wrapRect.width - 12);
        let left = parseFloat(popover.style.left) || centerX;
        left = Math.max(popW / 2 + 4, Math.min(left, maxLeft - popW / 2));
        popover.style.left = `${left}px`;
    });
}

function wireActivityHeatmapInteractivity(chart, popover) {
    const wrap = chart?.closest(".activity-heatmap-chart-wrap");
    const host = wrap || chart;
    if (!host || host.dataset.heatmapWired === "1") return;
    host.dataset.heatmapWired = "1";

    host.addEventListener("mouseover", (e) => {
        const cellEl = e.target.closest(".activity-heatmap-cell");
        if (!cellEl || !host.contains(cellEl)) return;
        const key = cellEl.dataset.heatmapKey;
        if (!key) return;
        host.querySelectorAll(".activity-heatmap-cell.is-active").forEach((el) => el.classList.remove("is-active"));
        cellEl.classList.add("is-active");
        showActivityHeatmapPopover(popover, cellEl, key);
    });

    host.addEventListener("mouseleave", (e) => {
        if (e.relatedTarget instanceof Node && host.contains(e.relatedTarget)) return;
        host.querySelectorAll(".activity-heatmap-cell.is-active").forEach((el) => el.classList.remove("is-active"));
        hideChartDetailPopover(popover);
    });

    host.addEventListener("focusin", (e) => {
        const cellEl = e.target.closest(".activity-heatmap-cell");
        if (!cellEl) return;
        showActivityHeatmapPopover(popover, cellEl, cellEl.dataset.heatmapKey);
    });

    host.addEventListener("focusout", (e) => {
        if (e.relatedTarget instanceof Node && host.contains(e.relatedTarget)) return;
        hideChartDetailPopover(popover);
    });
}

function wireBurndownInteractivity(chart, popover, data) {
    if (!chart || chart.dataset.burndownWired === "1") return;
    chart.dataset.burndownWired = "1";

    chart.addEventListener("mouseover", (e) => {
        const dayEl = e.target.closest(".burndown-day");
        if (!dayEl || !chart.contains(dayEl)) return;
        const idx = parseInt(dayEl.dataset.burndownIndex || "", 10);
        const day = data[idx];
        if (!day) return;
        chart.querySelectorAll(".burndown-day.is-active").forEach((el) => el.classList.remove("is-active"));
        dayEl.classList.add("is-active");
        showBurndownPopover(popover, dayEl, day);
    });

    chart.addEventListener("mouseleave", (e) => {
        if (e.relatedTarget instanceof Node && chart.contains(e.relatedTarget)) return;
        chart.querySelectorAll(".burndown-day.is-active").forEach((el) => el.classList.remove("is-active"));
        hideBurndownPopover(popover);
    });

    chart.addEventListener("focusin", (e) => {
        const dayEl = e.target.closest(".burndown-day");
        if (!dayEl) return;
        const idx = parseInt(dayEl.dataset.burndownIndex || "", 10);
        showBurndownPopover(popover, dayEl, data[idx]);
    });

    chart.addEventListener("focusout", () => {
        hideBurndownPopover(popover);
    });
}

/** When #overdueCard is hidden, metrics ribbon uses 7 columns instead of 8. */
function syncMetricsGridColumnCount() {
    const grid = document.getElementById("statsSnapshotMetrics");
    const overdue = document.getElementById("overdueCard");
    if (!grid || !overdue) return;
    const hidden = overdue.style.display === "none" || window.getComputedStyle(overdue).display === "none";
    grid.classList.toggle("stats-snapshot-metrics--cols-7", hidden);
}

/** localStorage key kept stable so existing users keep their collapsed state. */
const STATS_DETAILS_COLLAPSED_LS = "statsCollapsed";
const LS_BOARD_FILTER = "kanban-board-filter";
const LS_TABLE_SORT = "kanban-table-sort";

function persistBoardFilter() {
    try {
        if (activeFilter) localStorage.setItem(LS_BOARD_FILTER, activeFilter);
        else localStorage.removeItem(LS_BOARD_FILTER);
    } catch {
        /* ignore */
    }
}

function restoreBoardFilter() {
    try {
        const saved = localStorage.getItem(LS_BOARD_FILTER);
        const valid = ["overdue", "high", "due-week", "due-today", "doing-aging"];
        if (saved === "today") {
            localStorage.removeItem(LS_BOARD_FILTER);
            return;
        }
        if (saved && valid.includes(saved)) {
            activeFilter = saved;
            document.querySelectorAll(".filter-btn[data-filter]").forEach((btn) => {
                btn.classList.toggle("active", btn.dataset.filter === saved);
            });
            applyFilters();
        }
    } catch {
        /* ignore */
    }
}

function syncStatsDashboardCollapsedUi() {
    const statsHeader = document.getElementById("statsHeader");
    const statsPanel = document.getElementById("statsPanel");
    if (!statsHeader || !statsPanel) return;
    const collapsed = statsPanel.classList.contains("collapsed");
    statsHeader.setAttribute("aria-expanded", collapsed ? "false" : "true");
}

function initDashboardDetailsCollapse() {
    const statsHeader = document.getElementById("statsHeader");
    const statsPanel = document.getElementById("statsPanel");
    if (!statsHeader || !statsPanel) return;

    try {
        // Collapsed (stat row only) unless the user expanded it before — keeps cards above the fold.
        if (localStorage.getItem(STATS_DETAILS_COLLAPSED_LS) !== "false") {
            statsPanel.classList.add("collapsed");
        }
    } catch {
        /* ignore */
    }
    syncStatsDashboardCollapsedUi();

    statsHeader.addEventListener("click", () => {
        statsPanel.classList.toggle("collapsed");
        try {
            localStorage.setItem(STATS_DETAILS_COLLAPSED_LS, statsPanel.classList.contains("collapsed") ? "true" : "false");
        } catch {
            /* ignore */
        }
        syncStatsDashboardCollapsedUi();
        if (typeof lucide !== "undefined") lucide.createIcons();
    });

    statsHeader.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            statsHeader.click();
        }
    });
}

function labelMixContrastColor(bgHex) {
    const raw = String(bgHex || "").trim();
    if (!/^#?[0-9a-fA-F]{6}$/i.test(raw)) return "var(--text-primary)";
    const hex = raw.startsWith("#") ? raw.slice(1) : raw;
    const n = parseInt(hex, 16);
    if (!Number.isFinite(n)) return "var(--text-primary)";
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return lum > 0.58 ? "#0f172a" : "#f8fafc";
}

function renderLabelMix(labelMix) {
    const host = document.getElementById("labelMixChart");
    const hint = document.getElementById("labelMixHint");
    if (!host) return;

    if (!labelMix) {
        host.className = "label-mix-chart label-mix-chart--empty";
        host.innerHTML = `<p class="label-mix-empty-msg">Label mix could not be loaded. Try refreshing the page.</p>`;
        if (hint) hint.textContent = "";
        return;
    }
    const totalCards = Number(labelMix.totalCards);
    if (!Number.isFinite(totalCards) || totalCards < 1) {
        host.className = "label-mix-chart label-mix-chart--empty";
        host.innerHTML = `<p class="label-mix-empty-msg">No cards in To Do, Doing, or Done.</p>`;
        if (hint) hint.textContent = "";
        return;
    }

    const total = labelMix.totalAssignments || 1;
    const summary = `${labelMix.totalCards} active card${labelMix.totalCards === 1 ? "" : "s"} · ${labelMix.totalAssignments} label slot${labelMix.totalAssignments === 1 ? "" : "s"}`;
    if (hint) hint.textContent = summary;

    if (labelMix.items.length === 0) {
        host.className = "label-mix-chart label-mix-chart--empty";
        host.innerHTML = `<p class="label-mix-empty-msg">No labels on active cards.</p>`;
        if (typeof lucide !== "undefined") lucide.createIcons();
        return;
    }

    host.className = "label-mix-chart label-mix-chart--strip";
    const frs = labelMix.items.map((item) => `${Math.max(Number(item.count) || 0, 1)}fr`).join(" ");
    const segments = labelMix.items
        .map((item) => {
            const pct = Math.round((item.count / total) * 100);
            const name = escapeHtml(item.name);
            const tip = `${item.name}: ${item.count} (${pct}% of label slots)`;
            const col = /^#[0-9a-fA-F]{6}$/.test(String(item.color || "").trim())
                ? String(item.color).trim()
                : "#4f6bff";
            const fg = labelMixContrastColor(col);
            return `<button type="button" class="label-mix-strip-seg" data-label="${escapeAttr(item.name)}" style="background:${col};color:${fg}" title="${escapeAttr(tip)} — click to filter board" aria-pressed="false"><span class="label-mix-strip-seg-inner">${name} <span class="label-mix-pct">${pct}%</span></span></button>`;
        })
        .join("");
    host.innerHTML = `<div class="label-mix-strip" style="grid-template-columns:${frs}">${segments}</div>`;
    syncLabelMixActiveState();

    if (typeof lucide !== "undefined") lucide.createIcons();
}

function updateFilterCounts() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const oneWeekFromNow = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
    const cards = document.querySelectorAll(".board .card");

    let overdueCount = 0,
        highCount = 0,
        weekCount = 0,
        todayDueCount = 0,
        agingDoingCount = 0;

    cards.forEach((card) => {
        const priority = card.dataset.priority;
        const dueDateOnly = parseDateLocal(card.dataset.dueDate);
        const column = card.closest(".column")?.dataset.column;
        if (!column || column === "Done") return;

        if (priority === "High") highCount++;
        if (dueDateOnly && dueDateOnly < today) overdueCount++;
        if (dueDateOnly && dueDateOnly.getTime() === today.getTime()) todayDueCount++;
        if (dueDateOnly && dueDateOnly <= oneWeekFromNow && dueDateOnly >= today) weekCount++;
        if (
            isDoingStatus(column) &&
            !(card.classList.contains("parked") || card.dataset.parked === "1") &&
            (card.classList.contains("aging") || card.classList.contains("stale"))
        ) {
            agingDoingCount++;
        }
    });

    document.querySelectorAll(".filter-btn[data-filter]").forEach((btn) => {
        const filter = btn.dataset.filter;
        let count = 0;
        if (filter === "overdue") count = overdueCount;
        else if (filter === "high") count = highCount;
        else if (filter === "due-week") count = weekCount;
        else if (filter === "due-today") count = todayDueCount;
        else if (filter === "doing-aging") count = agingDoingCount;

        let countEl = btn.querySelector(".filter-count");
        if (count > 0) {
            if (!countEl) {
                countEl = document.createElement("span");
                countEl.className = "filter-count";
                btn.appendChild(countEl);
            }
            bumpCountIfChanged(countEl, count, `filter-${filter}`);
            countEl.hidden = false;
        } else if (countEl) {
            countEl.remove();
        }
    });
}

function clearHighlights() {
    document.querySelectorAll('.search-highlight').forEach(mark => {
        const parent = mark.parentNode;
        parent.replaceChild(document.createTextNode(mark.textContent), mark);
        parent.normalize();
    });
}

function highlightText(el, query) {
    if (!el || !query) return;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    nodes.forEach(node => {
        const idx = node.textContent.toLowerCase().indexOf(query);
        if (idx === -1) return;
        const before = node.textContent.slice(0, idx);
        const match = node.textContent.slice(idx, idx + query.length);
        const after = node.textContent.slice(idx + query.length);
        const mark = document.createElement('mark');
        mark.className = 'search-highlight';
        mark.textContent = match;
        const frag = document.createDocumentFragment();
        if (before) frag.appendChild(document.createTextNode(before));
        frag.appendChild(mark);
        if (after) frag.appendChild(document.createTextNode(after));
        node.parentNode.replaceChild(frag, node);
    });
}

export function applyFilters() {
    const searchInput = document.getElementById("searchInput");
    const query = searchInput.value.toLowerCase().trim();
    const cards = document.querySelectorAll(".card");
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const oneWeekFromNow = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);

    clearHighlights();

    cards.forEach(card => {
        const title = card.dataset.title.toLowerCase();
        const description = card.dataset.description.toLowerCase();
        const notes = card.dataset.notes.toLowerCase();
        const priority = card.dataset.priority;
        const dueDateOnly = parseDateLocal(card.dataset.dueDate);
        const labels = (card.dataset.labels || "").toLowerCase();
        const column = card.closest(".column").dataset.column;

        let matchesSearch =
            !query ||
            title.includes(query) ||
            description.includes(query) ||
            notes.includes(query) ||
            labels.includes(query);
        let matchesFilter = true;

        if (activeFilter === "overdue") {
            matchesFilter = dueDateOnly && dueDateOnly < today && column !== "Done";
        } else if (activeFilter === "high") {
            matchesFilter = priority === "High";
        } else if (activeFilter === "due-week") {
            matchesFilter = dueDateOnly && dueDateOnly <= oneWeekFromNow && dueDateOnly >= today && column !== "Done";
        } else if (activeFilter === "due-today") {
            matchesFilter = dueDateOnly && dueDateOnly.getTime() === today.getTime() && column !== "Done";
        } else if (activeFilter === "doing-aging") {
            matchesFilter =
                isDoingStatus(column) &&
                !(card.classList.contains("parked") || card.dataset.parked === "1") &&
                (card.classList.contains("aging") || card.classList.contains("stale"));
        }

        if (matchesFilter && activeLabelFilter) {
            const cardLabels = (card.dataset.labels || "")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
            if (activeLabelFilter === "Unlabeled") {
                matchesFilter = cardLabels.length === 0;
            } else {
                matchesFilter = cardLabels.includes(activeLabelFilter);
            }
        }

        if (matchesSearch && matchesFilter) {
            card.classList.remove("filtered-out");
            if (query) {
                const titleEl = card.querySelector('.card-title-text') || card.querySelector('.card-header strong');
                const descEl = card.querySelector('.card-content p');
                highlightText(titleEl, query);
                highlightText(descEl, query);
            }
        } else {
            card.classList.add("filtered-out");
        }
    });

    updateCardCounts();
    syncTodayViewSideEffects();
    syncColumnFilterEmptyStates();
    syncColumnFilterTint();
}

function syncColumnFilterTint() {
    const searchInput = document.getElementById("searchInput");
    const query = searchInput?.value?.trim() || "";
    const filtering = Boolean(activeFilter) || Boolean(activeLabelFilter) || query.length > 0;

    document.querySelectorAll(".column").forEach((column) => {
        const total = column.querySelectorAll(".cards .card").length;
        const visible = column.querySelectorAll(".cards .card:not(.filtered-out)").length;
        column.classList.toggle(
            "column--filtered-view",
            filtering && total > 0 && visible > 0 && visible < total
        );
    });
}

function syncColumnFilterEmptyStates() {
    const searchInput = document.getElementById("searchInput");
    const query = searchInput?.value?.trim() || "";
    const hasSearch = query.length > 0;
    const hasFilter = Boolean(activeFilter);

    document.querySelectorAll(".column").forEach((column) => {
        const el = column.querySelector(".column-filter-empty");
        const textEl = column.querySelector(".column-filter-empty-text");
        if (!el) return;

        const total = column.querySelectorAll(".cards .card").length;
        const visible = column.querySelectorAll(".cards .card:not(.filtered-out)").length;
        const show = (hasFilter || hasSearch) && total > 0 && visible === 0;

        if (textEl) {
            if (hasFilter && hasSearch) {
                textEl.textContent = "No cards match this filter or search";
            } else if (hasSearch) {
                textEl.textContent = "No cards match your search";
            } else {
                textEl.textContent = "No cards match this filter";
            }
        }

        el.hidden = !show;
    });
}

function syncLabelMixActiveState() {
    const host = document.getElementById("labelMixChart");
    if (!host) return;
    host.querySelectorAll(".label-mix-strip-seg").forEach((seg) => {
        const active = seg.dataset.label === activeLabelFilter;
        seg.classList.toggle("is-active", active);
        seg.setAttribute("aria-pressed", active ? "true" : "false");
    });
    const clearBtn = document.getElementById("labelMixClearBtn");
    if (clearBtn) clearBtn.hidden = !activeLabelFilter;
}

function setBoardLabelFilter(label) {
    if (!label || activeLabelFilter === label) {
        activeLabelFilter = null;
    } else {
        activeLabelFilter = label;
    }
    syncLabelMixActiveState();
    applyFilters();
}

export function clearBoardLabelFilter() {
    activeLabelFilter = null;
    syncLabelMixActiveState();
    applyFilters();
}

function clearActiveFilter() {
    activeFilter = null;
    document.querySelectorAll(".filter-btn").forEach(btn => btn.classList.remove("active"));
    persistBoardFilter();
}

function setFilter(filter) {
    if (activeFilter === filter) {
        clearActiveFilter();
    } else {
        activeFilter = filter;
        document.querySelectorAll(".filter-btn").forEach(btn => {
            btn.classList.toggle("active", btn.dataset.filter === filter);
        });
    }
    applyFilters();
    persistBoardFilter();
}

/** Apply a board filter from outside the filter bar (e.g. WIP banner). */
export function setBoardFilter(filter) {
    if (!filter) {
        clearActiveFilter();
        applyFilters();
        return;
    }
    activeFilter = filter;
    document.querySelectorAll(".filter-btn").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.filter === filter);
    });
    applyFilters();
    persistBoardFilter();
}

export function updateCardCounts() {
    document.querySelectorAll(".column").forEach((column) => {
        const visibleCards = column.querySelectorAll(".card:not(.filtered-out)").length;
        const countEl = column.querySelector(".card-count");
        if (countEl) {
            const col = column.dataset.column || "unknown";
            bumpCountIfChanged(countEl, visibleCards, `column-${col}`);
        }
    });
    updateFilterCounts();
    cardCountCallbacks.forEach(fn => fn());
}

function syncSearchUi() {
    const wrap = document.querySelector(".navbar-search");
    const input = document.getElementById("searchInput");
    const clearBtn = document.getElementById("searchClearBtn");
    if (!wrap || !input || !clearBtn) return;
    const has = input.value.trim().length > 0;
    wrap.classList.toggle("has-query", has);
    clearBtn.hidden = !has;
    if (has && typeof lucide !== "undefined") lucide.createIcons();
}

export function initStats() {
    // Search
    const searchInput = document.getElementById("searchInput");
    const searchClearBtn = document.getElementById("searchClearBtn");
    searchInput?.addEventListener("input", () => {
        clearActiveFilter();
        applyFilters();
        syncSearchUi();
    });
    searchClearBtn?.addEventListener("click", () => {
        if (!searchInput) return;
        searchInput.value = "";
        searchInput.focus();
        clearActiveFilter();
        applyFilters();
        syncSearchUi();
    });
    syncSearchUi();

    // Filter buttons
    document.querySelectorAll(".filter-btn[data-filter]").forEach(btn => {
        btn.addEventListener("click", () => setFilter(btn.dataset.filter));
    });

    restoreBoardFilter();

    const labelMixChart = document.getElementById("labelMixChart");
    if (labelMixChart && labelMixChart.dataset.labelMixWired !== "1") {
        labelMixChart.dataset.labelMixWired = "1";
        labelMixChart.addEventListener("click", (e) => {
            const seg = e.target.closest(".label-mix-strip-seg");
            if (!seg?.dataset.label) return;
            setBoardLabelFilter(seg.dataset.label);
        });
    }
    document.getElementById("labelMixClearBtn")?.addEventListener("click", () => {
        clearBoardLabelFilter();
    });

    syncMetricsGridColumnCount();
    initDashboardDetailsCollapse();
    updateFilterCounts();

    // View toggle (normal / table). "Compact" control is collapse-all cards — see cards.js.
    const viewNormal = document.getElementById("viewNormal");
    if (localStorage.getItem("compactView") === "true") {
        localStorage.setItem("boardCollapseAll", "true");
        localStorage.removeItem("compactView");
    }
    document.body.classList.remove("compact-view");

    const viewTable = document.getElementById("viewTable");
    const board = document.querySelector(".board");
    const tableContainer = document.getElementById("tableViewContainer");

    let tableSortCol = null;
    let tableSortDir = "asc";

    try {
        const raw = localStorage.getItem(LS_TABLE_SORT);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.col) {
                tableSortCol = parsed.col;
                tableSortDir = parsed.dir === "desc" ? "desc" : "asc";
                document.querySelectorAll(".table-sort").forEach((h) => {
                    h.classList.remove("sorted-asc", "sorted-desc");
                    if (h.dataset.sort === tableSortCol) {
                        h.classList.add(`sorted-${tableSortDir}`);
                    }
                });
            }
        }
    } catch {
        /* ignore */
    }

    function persistTableSort() {
        if (!tableSortCol) return;
        try {
            localStorage.setItem(LS_TABLE_SORT, JSON.stringify({ col: tableSortCol, dir: tableSortDir }));
        } catch {
            /* ignore */
        }
    }

    function setView(mode) {
        viewNormal?.classList.toggle("active", mode === "normal");
        viewTable?.classList.toggle("active", mode === "table");

        if (board) board.style.display = mode === "table" ? "none" : "";
        if (tableContainer) tableContainer.style.display = mode === "table" ? "block" : "none";

        if (mode === "normal") {
            document.dispatchEvent(new CustomEvent("kanban:expand-all-cards"));
        }

        if (mode === "table") populateTable();
        localStorage.setItem("viewMode", mode);
    }

    viewNormal?.addEventListener("click", () => {
        void (async () => {
            await ensureBoardPrimaryView();
            setView("normal");
        })();
    });
    viewTable?.addEventListener("click", () => {
        void (async () => {
            await ensureBoardPrimaryView();
            setView("table");
        })();
    });

    const savedView = localStorage.getItem("viewMode");
    if (savedView === "table") setView("table");
    else if (savedView === "compact") {
        localStorage.setItem("boardCollapseAll", "true");
        localStorage.setItem("viewMode", "normal");
    }

    // Table sort
    document.querySelectorAll(".table-sort").forEach(th => {
        th.addEventListener("click", () => {
            const col = th.dataset.sort;
            if (tableSortCol === col) tableSortDir = tableSortDir === "asc" ? "desc" : "asc";
            else { tableSortCol = col; tableSortDir = "asc"; }
            document.querySelectorAll(".table-sort").forEach(h => h.classList.remove("sorted-asc", "sorted-desc"));
            th.classList.add(`sorted-${tableSortDir}`);
            persistTableSort();
            populateTable();
        });
    });

    const tableViewBody = document.getElementById("tableViewBody");
    if (tableViewBody && !tableViewBody.dataset.rowOpenBound) {
        tableViewBody.dataset.rowOpenBound = "1";
        tableViewBody.addEventListener("click", (e) => {
            if (e.target.closest(".table-actions") || e.target.closest("button")) return;
            const tr = e.target.closest("tr[data-card-title]");
            if (!tr) return;
            const title = tr.dataset.cardTitle;
            if (!title) return;
            const card = document.querySelector(`.card[data-title="${CSS.escape(title)}"]`);
            if (card) openEditModal(card);
        });
    }

    function populateTable() {
        const tbody = document.getElementById("tableViewBody");
        if (!tbody) return;

        const cards = Array.from(document.querySelectorAll(".card"));
        let rows = cards.map(card => ({
            el: card,
            title: card.dataset.title || "",
            status: card.closest(".column")?.dataset.column || "",
            priority: card.dataset.priority || "Medium",
            dueDate: card.dataset.dueDate || "",
            labels: card.dataset.labels || "",
            created: card.dataset.created || ""
        }));

        if (tableSortCol) {
            const priOrder = { High: 0, Medium: 1, Low: 2 };
            rows.sort((a, b) => {
                let cmp = 0;
                if (tableSortCol === "title") cmp = a.title.localeCompare(b.title);
                else if (tableSortCol === "status") cmp = a.status.localeCompare(b.status);
                else if (tableSortCol === "priority") cmp = (priOrder[a.priority] ?? 1) - (priOrder[b.priority] ?? 1);
                else if (tableSortCol === "due") cmp = (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
                else if (tableSortCol === "labels") cmp = (a.labels || "").localeCompare(b.labels || "");
                else if (tableSortCol === "created") cmp = (a.created || "").localeCompare(b.created || "");
                return tableSortDir === "desc" ? -cmp : cmp;
            });
        }

        const statusMap = { "To Do": "todo", "Doing": "doing", "Done": "done" };

        tbody.innerHTML = rows.map(r => {
            const statusClass = statusMap[r.status] || (isDoingStatus(r.status) ? "doing" : "todo");
            const dueDateStr = r.dueDate ? new Date(r.dueDate + "T00:00:00").toLocaleDateString() : "—";
            const createdStr = r.created ? new Date(r.created).toLocaleDateString() : "—";
            const labelsCell = buildCardLabelsHtml(r.labels || "");
            return `<tr class="table-row-card" data-card-title="${escapeAttr(r.title)}">
                <td class="table-title">${escapeAttr(r.title)}</td>
                <td><span class="table-status status-${statusClass}">${r.status}</span></td>
                <td><span class="priority-badge priority-${r.priority.toLowerCase()}">${r.priority}</span></td>
                <td>${dueDateStr}</td>
                <td class="table-labels-cell">${labelsCell || "—"}</td>
                <td style="font-family:var(--font-mono);font-size:0.7rem;color:var(--text-muted);">${createdStr}</td>
                <td class="table-actions">
                    <button class="table-action-btn table-edit-btn"><i data-lucide="pencil" class="icon-sm"></i></button>
                    <button class="table-action-btn table-delete-btn danger"><i data-lucide="trash-2" class="icon-sm"></i></button>
                </td>
            </tr>`;
        }).join("");

        if (typeof lucide !== 'undefined') lucide.createIcons();

        tbody.querySelectorAll(".table-edit-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const title = btn.closest("tr").dataset.cardTitle;
                const card = document.querySelector(`.card[data-title="${CSS.escape(title)}"]`);
                if (card) openEditModal(card);
            });
        });
        tbody.querySelectorAll(".table-delete-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const title = btn.closest("tr").dataset.cardTitle;
                const card = document.querySelector(`.card[data-title="${CSS.escape(title)}"]`);
                if (card) openDeleteModal(card);
            });
        });
    }
}
