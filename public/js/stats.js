import { fitBoardFilters } from "./filter-overflow.js";
import { parseDateLocal } from "./utils.js";
import { openEditModal, openDeleteModal } from "./cards.js";
import { buildCardLabelsHtml, escapeAttr } from "./labels.js";
import { ensureBoardPrimaryView } from "./desk-files.js";
import { bumpCountIfChanged } from "./ambient-counts.js";
import { isDoingStatus, formatDisplayDate } from "./utils.js";

let activeFilter = null;
/** @type {null | { id: string, name: string, any: string[], label?: string }} */
let activeView = null;
const cardCountCallbacks = [];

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

    const total = stats.toDo + stats.doing + stats.done;
    const progress = total > 0 ? Math.round((stats.done / total) * 100) : 0;
    document.getElementById("progressPercent").textContent = progress + "%";

    updateFilterCounts();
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

/** A quiet count on a sidebar item (overdue on Board, blockers on Review); hidden at zero. */
function setNavBadge(id, n, describe) {
    const badge = document.getElementById(id);
    if (!badge) return;
    const btn = badge.closest(".side-nav-item");
    if (!btn.dataset.baseTitle) btn.dataset.baseTitle = btn.title;
    badge.hidden = n === 0;
    badge.setAttribute("aria-hidden", n === 0 ? "true" : "false");
    btn.classList.toggle("side-nav-item--has-badge", n > 0);
    if (n > 0) {
        badge.textContent = n > 9 ? "9+" : String(n);
        badge.setAttribute("aria-label", describe(n));
        btn.title = `${btn.dataset.baseTitle} · ${describe(n)}`;
    } else {
        badge.removeAttribute("aria-label");
        btn.title = btn.dataset.baseTitle;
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
        plannedCount = 0,
        blockerCount = 0;

    cards.forEach((card) => {
        if (card.dataset.today === "1" && card.closest(".column")?.dataset.column) plannedCount++;
        const priority = card.dataset.priority;
        const dueDateOnly = parseDateLocal(card.dataset.dueDate);
        const column = card.closest(".column")?.dataset.column;
        if (!column || column === "Done") return;

        if (priority === "High") highCount++;
        if (card.dataset.blocker === "1") blockerCount++;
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

    setNavBadge("boardNavBadge", overdueCount, (n) => `${n} overdue card${n === 1 ? "" : "s"}`);
    setNavBadge("reviewNavBadge", blockerCount, (n) => `${n} blocker${n === 1 ? "" : "s"} on the board`);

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
const FILTERS_APPLIED_EVENT = "kanban:filters-applied";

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
    document.dispatchEvent(new CustomEvent(FILTERS_APPLIED_EVENT));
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
        document.body.classList.toggle("board-table-mode", mode === "table");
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

    document.addEventListener(FILTERS_APPLIED_EVENT, () => {
        if (tableContainer && tableContainer.style.display === "block") populateTable();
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

        // The table shows what the board shows: search, filters and saved views apply here too
        const cards = Array.from(document.querySelectorAll(".board .card:not(.filtered-out)"));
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
        if (!rows.length) {
            const filtering = document.querySelector(".board .card.filtered-out");
            tbody.innerHTML = `<tr class="table-empty-row"><td colspan="7">${filtering ? "No cards match your search or filter." : "No cards yet."}</td></tr>`;
        }

        if (typeof lucide !== "undefined") lucide.createIcons({ node: tbody });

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
