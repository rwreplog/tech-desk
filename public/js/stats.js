import { fitBoardFilters } from "./filter-overflow.js";
import { parseDateLocal } from "./utils.js";
import { openEditModal, openDeleteModal } from "./cards.js";
import { buildCardLabelsHtml, escapeAttr, escapeHtml } from "./labels.js";
import { ensureBoardPrimaryView } from "./desk-files.js";
import { bumpCountIfChanged } from "./ambient-counts.js";
import { isDoingStatus, formatDisplayDate } from "./utils.js";

let activeFilter = null;
/** @type {null | { id: string, name: string, any: string[], label?: string }} */
let activeView = null;
const cardCountCallbacks = [];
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

export async function loadStats() {
    const res = await fetch("/stats", { cache: "no-store" });
    if (!res.ok) return;
    const stats = await res.json();

    animateStatValue(document.getElementById("statTotal"), stats.total);
    animateStatValue(document.getElementById("statWeek"), stats.completedThisWeek);
    animateStatValue(document.getElementById("statAvg"), stats.avgCompletionDays);

    const total = stats.toDo + stats.doing + stats.done;
    const progress = total > 0 ? Math.round((stats.done / total) * 100) : 0;
    document.getElementById("progressPercent").textContent = progress + "%";

    updateFilterCounts();
    loadBurndown();
    loadActivityHeatmap();
}

/** Tall, wide monitors stack the charts (see wide.css), which leaves room for a whole year. */
const heatmapYearQuery = window.matchMedia("(min-width: 1700px) and (min-height: 1200px)");
heatmapYearQuery.addEventListener("change", () => void loadActivityHeatmap());

/** A label over the first column of each month, unless the next month's label would touch it. */
function heatmapMonthLabels(start, columns) {
    const months = [];
    for (let col = 0; col < columns; col++) {
        const d = new Date(start);
        d.setDate(d.getDate() + col * 7);
        const name = d.toLocaleDateString(undefined, { month: "short" });
        if (months.at(-1)?.name !== name) months.push({ name, col });
    }
    return months
        .filter((m, i) => (months[i + 1]?.col ?? columns) - m.col >= (i === months.length - 1 ? 2 : 3))
        .map((m) => `<span style="grid-column:${m.col + 1}">${m.name}</span>`)
        .join("");
}

function renderHeatmapSummary(counts, start, weeks) {
    const el = document.getElementById("activityHeatmapSummary");
    if (!el) return;
    const shown = Object.entries(counts).filter(([key]) => new Date(`${key}T12:00:00`) >= start);
    const total = shown.reduce((n, [, c]) => n + c, 0);
    const days = shown.filter(([, c]) => c > 0).length;
    const period = weeks > 26 ? "year" : "6 months";
    el.textContent = total
        ? `${total} finished on ${days} day${days === 1 ? "" : "s"}, last ${period}`
        : `Nothing finished in the last ${period}`;
}

async function loadActivityHeatmap() {
    const chart = document.getElementById("activityHeatmapChart");
    const popover = document.getElementById("activityHeatmapPopover");
    if (!chart) return;
    try {
        const res = await fetch(`/activity-heatmap?weeks=${heatmapYearQuery.matches ? 52 : 26}`, { cache: "no-store" });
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

        const columns = Math.ceil(cells.length / 7);
        chart.innerHTML = `<div class="activity-heatmap" style="--heatmap-columns:${columns}">
            <div class="activity-heatmap-months" aria-hidden="true">${heatmapMonthLabels(start, columns)}</div>
            <div class="activity-heatmap-days" aria-hidden="true"><span>Mon</span><span>Wed</span><span>Fri</span></div>
            <div class="activity-heatmap-grid">${cells.join("")}</div>
        </div>`;
        renderHeatmapSummary(counts, start, weeks);
        chart.setAttribute("aria-label", `Activity heatmap, ${weeks} weeks of completions`);
        wireActivityHeatmapInteractivity(chart, popover);
    } catch {
        chart.innerHTML = `<p class="activity-heatmap-empty">Could not load activity heatmap.</p>`;
        popover?.setAttribute("hidden", "");
    }
}

let burndownDays = []; // what the chart shows now; the hover details read from here

/** Gridline spacing (1, 2, 5, 10, 20…) that gives at most five lines above zero. */
function niceStep(max) {
    for (let unit = 1; ; unit *= 10) {
        const step = [1, 2, 5].map((n) => n * unit).find((n) => max / n <= 5);
        if (step) return step;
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
        const step = niceStep(maxVal);
        const top = Math.ceil(maxVal / step) * step;
        const lines = [];
        for (let v = 0; v <= top; v += step) lines.push(`<span style="bottom:${(v / top) * 100}%">${v}</span>`);
        const days = data.map((d, i) => {
            const showDate = i === 0 || i === data.length - 1 || i === Math.floor(data.length / 2);
            const dateLabel = new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
            const tip = `${dateLabel}: ${d.remaining} open, ${d.completed} completed (cumulative)`;
            return `<button type="button" class="burndown-day" data-burndown-index="${i}" aria-label="${escapeAttr(tip)}">
                    <div class="burndown-day-bars">
                        <div class="burndown-bar burndown-bar--open" style="height:${((d.remaining || 0) / top) * 100}%"></div>
                        <div class="burndown-bar burndown-bar--done" style="height:${((d.completed || 0) / top) * 100}%"></div>
                    </div>
                    <span class="burndown-day-label">${showDate ? escapeHtml(dateLabel) : "&nbsp;"}</span>
                </button>`;
        });
        chart.innerHTML = `<div class="burndown-scale" aria-hidden="true">${lines.join("")}</div>${days.join("")}`;
        burndownDays = data;
        chart.setAttribute("aria-label", "14-day burndown: open vs completed cumulative counts");
        wireBurndownInteractivity(chart, popover);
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

function wireBurndownInteractivity(chart, popover) {
    if (!chart || chart.dataset.burndownWired === "1") return;
    chart.dataset.burndownWired = "1";

    chart.addEventListener("mouseover", (e) => {
        const dayEl = e.target.closest(".burndown-day");
        if (!dayEl || !chart.contains(dayEl)) return;
        const idx = parseInt(dayEl.dataset.burndownIndex || "", 10);
        const day = burndownDays[idx];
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
        showBurndownPopover(popover, dayEl, burndownDays[idx]);
    });

    chart.addEventListener("focusout", () => {
        hideBurndownPopover(popover);
    });
}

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
        const valid = ["planned", "overdue", "high", "due-week", "due-today", "doing-aging"];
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

export function updateFilterCounts() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const oneWeekFromNow = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
    const cards = document.querySelectorAll(".board .card");

    let overdueCount = 0,
        highCount = 0,
        weekCount = 0,
        todayDueCount = 0,
        agingDoingCount = 0,
        plannedCount = 0;

    cards.forEach((card) => {
        if (card.dataset.today === "1" && card.closest(".column")?.dataset.column) plannedCount++;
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
        if (filter === "planned") count = plannedCount;
        else if (filter === "overdue") count = overdueCount;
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
    fitBoardFilters();
}

function clearHighlights() {
    document.querySelectorAll(".search-highlight").forEach((mark) => {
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

    nodes.forEach((node) => {
        const idx = node.textContent.toLowerCase().indexOf(query);
        if (idx === -1) return;
        const before = node.textContent.slice(0, idx);
        const match = node.textContent.slice(idx, idx + query.length);
        const after = node.textContent.slice(idx + query.length);
        const mark = document.createElement("mark");
        mark.className = "search-highlight";
        mark.textContent = match;
        const frag = document.createDocumentFragment();
        if (before) frag.appendChild(document.createTextNode(before));
        frag.appendChild(mark);
        if (after) frag.appendChild(document.createTextNode(after));
        node.parentNode.replaceChild(frag, node);
    });
}

/** One board condition (a filter button, or one part of a saved view). */
function matchesCondition(card, key, { dueDateOnly, today, oneWeekFromNow, priority, column }) {
    if (key === "planned") return card.dataset.today === "1";
    if (key === "overdue") return Boolean(dueDateOnly && dueDateOnly < today && column !== "Done");
    if (key === "high") return priority === "High";
    if (key === "due-week")
        return Boolean(dueDateOnly && dueDateOnly <= oneWeekFromNow && dueDateOnly >= today && column !== "Done");
    if (key === "due-today") return Boolean(dueDateOnly && dueDateOnly.getTime() === today.getTime() && column !== "Done");
    if (key === "doing-aging")
        return (
            isDoingStatus(column) &&
            !(card.classList.contains("parked") || card.dataset.parked === "1") &&
            (card.classList.contains("aging") || card.classList.contains("stale"))
        );
    return true;
}

/** A saved view: cards matching any of its conditions (and its label, when it has one). Null shows all cards. */
export function setBoardView(view) {
    activeView = view || null;
    if (activeView) {
        activeFilter = null;
        document.querySelectorAll(".filter-btn[data-filter]").forEach((btn) => btn.classList.remove("active"));
        persistBoardFilter();
    }
    applyFilters();
    fitBoardFilters();
}

export function getBoardView() {
    return activeView;
}

export const BOARD_VIEW_EVENT = "kanban-board-view";

function dropBoardView() {
    if (!activeView) return;
    activeView = null;
    document.dispatchEvent(new CustomEvent(BOARD_VIEW_EVENT));
}

export function applyFilters() {
    const searchInput = document.getElementById("searchInput");
    const query = searchInput.value.toLowerCase().trim();
    const cards = document.querySelectorAll(".card");
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const oneWeekFromNow = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);

    clearHighlights();

    cards.forEach((card) => {
        const title = card.dataset.title.toLowerCase();
        const description = card.dataset.description.toLowerCase();
        const notes = card.dataset.notes.toLowerCase();
        const priority = card.dataset.priority;
        const dueDateOnly = parseDateLocal(card.dataset.dueDate);
        const labels = (card.dataset.labels || "").toLowerCase();
        const column = card.closest(".column").dataset.column;

        const matchesSearch =
            !query || title.includes(query) || description.includes(query) || notes.includes(query) || labels.includes(query);
        const ctx = { dueDateOnly, today, oneWeekFromNow, priority, column, labels };
        let matchesFilter = true;
        if (activeView) {
            const label = String(activeView.label || "")
                .toLowerCase()
                .trim();
            const anyOk = !activeView.any?.length || activeView.any.some((key) => matchesCondition(card, key, ctx));
            const labelOk = !label || labels.split(",").some((l) => l.trim() === label);
            matchesFilter = anyOk && labelOk;
        } else if (activeFilter) {
            matchesFilter = matchesCondition(card, activeFilter, ctx);
        }

        if (matchesSearch && matchesFilter) {
            card.classList.remove("filtered-out");
            if (query) {
                const titleEl = card.querySelector(".card-title-text") || card.querySelector(".card-header strong");
                const descEl = card.querySelector(".card-content p");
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
    const filtering = Boolean(activeFilter || activeView) || query.length > 0;

    document.querySelectorAll(".column").forEach((column) => {
        const total = column.querySelectorAll(".cards .card").length;
        const visible = column.querySelectorAll(".cards .card:not(.filtered-out)").length;
        column.classList.toggle("column--filtered-view", filtering && total > 0 && visible > 0 && visible < total);
    });
}

function syncColumnFilterEmptyStates() {
    const searchInput = document.getElementById("searchInput");
    const query = searchInput?.value?.trim() || "";
    const hasSearch = query.length > 0;
    const hasFilter = Boolean(activeFilter || activeView);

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

function clearActiveFilter() {
    activeFilter = null;
    document.querySelectorAll(".filter-btn").forEach((btn) => btn.classList.remove("active"));
    persistBoardFilter();
}

function setFilter(filter) {
    dropBoardView();
    if (activeFilter === filter) {
        clearActiveFilter();
    } else {
        activeFilter = filter;
        document.querySelectorAll(".filter-btn").forEach((btn) => {
            btn.classList.toggle("active", btn.dataset.filter === filter);
        });
    }
    applyFilters();
    persistBoardFilter();
    fitBoardFilters();
}

/** Apply a board filter from outside the filter bar (e.g. WIP banner). */
export function setBoardFilter(filter) {
    dropBoardView();
    if (!filter) {
        clearActiveFilter();
        applyFilters();
        return;
    }
    activeFilter = filter;
    document.querySelectorAll(".filter-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.filter === filter);
    });
    applyFilters();
    persistBoardFilter();
    fitBoardFilters();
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
    cardCountCallbacks.forEach((fn) => fn());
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
    document.querySelectorAll(".filter-btn[data-filter]").forEach((btn) => {
        btn.addEventListener("click", () => setFilter(btn.dataset.filter));
    });

    restoreBoardFilter();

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
    document.querySelectorAll(".table-sort").forEach((th) => {
        th.addEventListener("click", () => {
            const col = th.dataset.sort;
            if (tableSortCol === col) tableSortDir = tableSortDir === "asc" ? "desc" : "asc";
            else {
                tableSortCol = col;
                tableSortDir = "asc";
            }
            document.querySelectorAll(".table-sort").forEach((h) => h.classList.remove("sorted-asc", "sorted-desc"));
            th.classList.add(`sorted-${tableSortDir}`);
            persistTableSort();
            populateTable();
        });
    });

    /** The board card behind a table row (by id: titles can repeat). */
    function cardForRow(el) {
        const id = el.closest("tr[data-card-id]")?.dataset.cardId;
        return id ? document.querySelector(`.board .card[data-id="${CSS.escape(id)}"]`) : null;
    }

    const tableViewBody = document.getElementById("tableViewBody");
    if (tableViewBody && !tableViewBody.dataset.rowOpenBound) {
        tableViewBody.dataset.rowOpenBound = "1";
        tableViewBody.addEventListener("click", (e) => {
            if (e.target.closest(".table-actions") || e.target.closest("button")) return;
            const card = cardForRow(e.target);
            if (card) openEditModal(card);
        });
    }

    function populateTable() {
        const tbody = document.getElementById("tableViewBody");
        if (!tbody) return;

        const cards = Array.from(document.querySelectorAll(".card"));
        const rows = cards.map((card) => ({
            id: card.dataset.id || "",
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

        const statusMap = { "To Do": "todo", Doing: "doing", Done: "done" };

        tbody.innerHTML = rows
            .map((r) => {
                const statusClass = statusMap[r.status] || (isDoingStatus(r.status) ? "doing" : "todo");
                const dueDateStr = r.dueDate ? formatDisplayDate(r.dueDate + "T00:00:00") : "—";
                const createdStr = r.created ? formatDisplayDate(r.created) : "—";
                const labelsCell = buildCardLabelsHtml(r.labels || "");
                return `<tr class="table-row-card" data-card-id="${escapeAttr(r.id)}">
                <td class="table-title">${escapeAttr(r.title)}</td>
                <td><span class="table-status status-${statusClass}">${r.status}</span></td>
                <td><span class="priority-badge priority-${r.priority.toLowerCase()}">${r.priority}</span></td>
                <td>${dueDateStr}</td>
                <td class="table-labels-cell">${labelsCell || "—"}</td>
                <td class="table-created">${createdStr}</td>
                <td class="table-actions">
                    <button type="button" class="table-action-btn table-edit-btn row-action" title="Edit" aria-label="Edit ${escapeAttr(r.title)}"><i data-lucide="pencil" class="icon-sm"></i></button>
                    <button type="button" class="table-action-btn table-delete-btn danger row-action" title="Delete" aria-label="Delete ${escapeAttr(r.title)}"><i data-lucide="trash-2" class="icon-sm"></i></button>
                </td>
            </tr>`;
            })
            .join("");

        if (typeof lucide !== "undefined") lucide.createIcons();

        tbody.querySelectorAll(".table-edit-btn").forEach((btn) => {
            btn.addEventListener("click", () => {
                const card = cardForRow(btn);
                if (card) openEditModal(card);
            });
        });
        tbody.querySelectorAll(".table-delete-btn").forEach((btn) => {
            btn.addEventListener("click", () => {
                const card = cardForRow(btn);
                if (card) openDeleteModal(card);
            });
        });
    }
}
