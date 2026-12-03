// Saved board views: a name and a few conditions ("any of overdue, High, aging"), optionally one label.
// Kept in this browser. Choosing one replaces the filter buttons; using a filter button drops the view.
import { setBoardView, getBoardView, BOARD_VIEW_EVENT } from "./stats.js";
import { initDropMenu } from "./drop-menu.js";
import { escapeAttr, escapeHtml } from "./labels.js";
import { showToast } from "./ui.js";

const LS_VIEWS = "kanban-board-views";
const LS_ACTIVE = "kanban-board-view";

export const CONDITIONS = [
    ["planned", "Planned for today"],
    ["overdue", "Overdue"],
    ["high", "High priority"],
    ["due-today", "Due today"],
    ["due-week", "Due this week"],
    ["doing-aging", "Aging in Doing"]
];

const STARTERS = [
    { id: "attention", name: "Needs attention", any: ["overdue", "high", "doing-aging"] },
    { id: "today", name: "Today", any: ["planned", "due-today", "overdue"] },
    { id: "week", name: "This week", any: ["planned", "due-week", "overdue"] }
];

function loadViews() {
    try {
        const raw = JSON.parse(localStorage.getItem(LS_VIEWS) || "null");
        if (Array.isArray(raw)) return raw.filter((v) => v && v.id && v.name);
    } catch {
        /* ignore */
    }
    return STARTERS.map((v) => ({ ...v }));
}

let views = loadViews();

function saveViews() {
    localStorage.setItem(LS_VIEWS, JSON.stringify(views));
}

function describe(view) {
    const parts = (view.any || []).map((k) => CONDITIONS.find(([c]) => c === k)?.[1]).filter(Boolean);
    const any = parts.length ? parts.join(" or ") : "Any card";
    return view.label ? `${any}, labeled ${view.label}` : any;
}

function choose(view) {
    setBoardView(view);
    if (view) localStorage.setItem(LS_ACTIVE, view.id);
    else localStorage.removeItem(LS_ACTIVE);
    sync();
}

function sync() {
    const active = getBoardView();
    const btn = document.getElementById("boardViewsBtn");
    const name = document.getElementById("boardViewsName");
    if (name) name.textContent = active ? active.name : "All cards";
    btn?.classList.toggle("active", Boolean(active));
    if (!active) localStorage.removeItem(LS_ACTIVE);
    const panel = document.getElementById("boardViewsPanel");
    if (!panel) return;
    const row = (v) => `<div class="board-views-row">
            <button type="button" class="board-views-item" data-view="${escapeAttr(v.id)}" aria-pressed="${active?.id === v.id}" title="${escapeAttr(describe(v))}">
                <span class="board-views-item-name">${escapeHtml(v.name)}</span>
                <span class="board-views-item-desc">${escapeHtml(describe(v))}</span>
            </button>
            <button type="button" class="icon-btn board-views-delete" data-view-delete="${escapeAttr(v.id)}" title="Delete this view" aria-label="Delete ${escapeAttr(v.name)}"><i data-lucide="x" class="icon-sm" aria-hidden="true"></i></button>
        </div>`;
    panel.innerHTML = `
        <button type="button" class="board-views-item" data-view="" aria-pressed="${!active}"><span class="board-views-item-name">All cards</span></button>
        ${views.map(row).join("")}
        <div class="board-views-sep" role="separator"></div>
        <button type="button" class="board-views-new" data-view-new><i data-lucide="plus" class="icon-sm" aria-hidden="true"></i> New view…</button>`;
    if (typeof lucide !== "undefined") lucide.createIcons({ node: panel });
}

function openEditor() {
    const modal = document.getElementById("boardViewModal");
    const form = document.getElementById("boardViewForm");
    if (!modal || !form) return;
    form.reset();
    const labels = new Set();
    document.querySelectorAll(".board .card[data-labels]").forEach((c) =>
        c.dataset.labels
            .split(",")
            .map((l) => l.trim())
            .filter(Boolean)
            .forEach((l) => labels.add(l))
    );
    document.getElementById("boardViewLabels").innerHTML = [...labels]
        .sort()
        .map((l) => `<option value="${escapeAttr(l)}"></option>`)
        .join("");
    modal.classList.add("open");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: modal });
    setTimeout(() => form.elements.name.focus(), 50);
}

function closeEditor() {
    document.getElementById("boardViewModal")?.classList.remove("open");
    document.getElementById("boardViewsBtn")?.focus();
}

export function initBoardSavedViews() {
    const btn = document.getElementById("boardViewsBtn");
    const panel = document.getElementById("boardViewsPanel");
    if (!btn || !panel) return;
    initDropMenu(btn, panel);
    panel.addEventListener("click", (e) => {
        const del = e.target.closest("[data-view-delete]");
        if (del) {
            const id = del.dataset.viewDelete;
            const gone = views.find((v) => v.id === id);
            views = views.filter((v) => v.id !== id);
            saveViews();
            if (getBoardView()?.id === id) choose(null);
            else sync();
            if (gone) showToast(`Deleted the view "${gone.name}"`, "success");
            return;
        }
        if (e.target.closest("[data-view-new]")) return openEditor();
        const item = e.target.closest("[data-view]");
        if (item) choose(views.find((v) => v.id === item.dataset.view) || null);
    });
    document.addEventListener(BOARD_VIEW_EVENT, sync);

    const form = document.getElementById("boardViewForm");
    form?.addEventListener("submit", (e) => {
        e.preventDefault();
        const name = form.elements.name.value.trim();
        const any = [...form.querySelectorAll('input[name="any"]:checked')].map((i) => i.value);
        const label = form.elements.label.value.trim();
        if (!name) return form.elements.name.focus();
        if (!any.length && !label) {
            showToast("Pick at least one condition or a label", "error");
            return;
        }
        const view = { id: `v${Date.now().toString(36)}`, name, any, ...(label ? { label } : {}) };
        views.push(view);
        saveViews();
        closeEditor();
        choose(view);
    });
    document.getElementById("boardViewCancel")?.addEventListener("click", closeEditor);
    document.getElementById("boardViewCloseX")?.addEventListener("click", closeEditor);

    const saved = views.find((v) => v.id === localStorage.getItem(LS_ACTIVE));
    if (saved) setBoardView(saved);
    sync();
}
