import { userProfile } from "./profile.js";
import { parseQuickCapture } from "./quick-parse.js";
import { getLabelPalette } from "./labels.js";
import { getBoardColumns } from "./utils.js";
import { onCardCountsUpdated, setBoardFilter } from "./stats.js";
import { scrollToDoingAndHighlight } from "./board-move-dom.js";
import { activeDaysFromCardDataset, parseDateLocal } from "./utils.js";
import { shouldShowStatusBanner, registerStatusBannerFingerprint, syncStatusBannerDockLayout } from "./status-banners.js";

const LS_EOD_DISMISS = "kanban-eod-dismissed-date";

let drawerOpen = false;
let tickTimer = null;

function parseQuickCaptureInput() {
    const text = document.getElementById("quickCaptureInput")?.value || "";
    return parseQuickCapture(text, {
        labels: getLabelPalette().map((l) => l.name),
        columns: getBoardColumns()
    });
}

function shortDue(ymd) {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

/** Shows what the shorthand understood, and names the column on the button. */
function syncQuickCaptureSubmitState() {
    const input = document.getElementById("quickCaptureInput");
    const submit = document.getElementById("quickCaptureSubmit");
    const preview = document.getElementById("quickCapturePreview");
    const label = document.getElementById("quickCaptureSubmitLabel");
    const parsed = parseQuickCaptureInput();
    if (submit) submit.disabled = !parsed.title;
    const cols = getBoardColumns();
    const target = cols.find((c) => c.key === (parsed.status || "To Do"));
    if (label) label.textContent = `Add to ${target?.label || "To Do"}`;
    if (!preview) return;
    const order = { due: 0, priority: 1, label: 2, status: 3 };
    const chips = [...parsed.tokens].sort((a, b) => order[a.type] - order[b.type]).map((t) => {
        if (t.type === "due") return `<span class="qc-chip qc-chip--due"><i data-lucide="calendar" class="icon-sm" aria-hidden="true"></i>Due ${escapeHtml(shortDue(t.value))}</span>`;
        if (t.type === "priority") return `<span class="qc-chip qc-chip--priority priority-${t.value.toLowerCase()}">${escapeHtml(t.value)} priority</span>`;
        if (t.type === "label") return `<span class="qc-chip qc-chip--label">#${escapeHtml(t.value)}</span>`;
        if (t.type === "status") return `<span class="qc-chip qc-chip--status">→ ${escapeHtml(t.display || t.value)}</span>`;
        return "";
    });
    preview.innerHTML = chips.length && parsed.title ? `<span class="qc-title">${escapeHtml(parsed.title)}</span>${chips.join("")}` : "";
    if (chips.length && typeof lucide !== "undefined") lucide.createIcons({ node: preview });
}

function wipLimit() {
    const n = userProfile.wipLimitDoing;
    if (typeof n !== "number" || !Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(50, n));
}

function doingCount() {
    return document.querySelectorAll('.cards[data-kind="doing"] .card:not(.card--snoozed)').length;
}

function doingAgingCounts() {
    let aging = 0;
    let stale = 0;
    document.querySelectorAll('.cards[data-kind="doing"] .card:not(.card--snoozed)').forEach((card) => {
        if (card.classList.contains("parked") || card.dataset.parked === "1") return;
        if (card.classList.contains("stale")) stale += 1;
        else if (card.classList.contains("aging")) aging += 1;
    });
    return { aging, stale };
}

function upsertColumnHeaderHint(columnName, className, text, title) {
    // The WIP hint covers all in-progress columns; it sits on the first one.
    const header =
        columnName === "Doing"
            ? document.querySelector('.column[data-kind="doing"] .column-header h2')
            : document.querySelector(`.column[data-column="${CSS.escape(columnName)}"] .column-header h2`);
    if (!header) return;

    let hint = header.querySelector(".column-meta-hint");
    if (!text) {
        hint?.remove();
        return;
    }

    if (!hint) {
        hint = document.createElement("span");
        hint.className = "column-meta-hint";
        hint.setAttribute("aria-hidden", "true");
        header.appendChild(hint);
    }

    hint.className = `column-meta-hint ${className}`.trim();
    hint.textContent = text;
    if (title) hint.title = title;
    else hint.removeAttribute("title");
}

function todoOverdueCount() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let count = 0;
    document.querySelectorAll('.column[data-column="To Do"] .card:not(.card--snoozed):not(.filtered-out)').forEach((card) => {
        const due = parseDateLocal(card.dataset.dueDate);
        if (due && due < today) count += 1;
    });
    return count;
}

function doneThisWeekCount() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const day = today.getDay();
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - ((day + 6) % 7));
    let count = 0;
    document.querySelectorAll('.column[data-column="Done"] .card').forEach((card) => {
        const raw = card.dataset.completedAt;
        if (!raw) return;
        const completed = new Date(raw);
        if (Number.isNaN(completed.getTime())) return;
        const completedDay = new Date(completed.getFullYear(), completed.getMonth(), completed.getDate());
        if (completedDay >= weekStart && completedDay <= today) count += 1;
    });
    return count;
}

function refreshDoingColumnHint(aging, stale, count, limit) {
    const parts = [];
    if (limit && count > limit) parts.push(`WIP ${count}/${limit}`);
    if (stale > 0) parts.push(`${stale} stale`);
    else if (aging > 0) parts.push(`${aging} aging`);

    const text = parts.join(" · ");
    const variant =
        stale > 0 ? "column-meta-hint--stale" : aging > 0 ? "column-meta-hint--aging" : "column-meta-hint--wip";
    const title =
        stale > 0
            ? `${stale} card${stale === 1 ? "" : "s"} in Doing 14+ days`
            : aging > 0
              ? `${aging} card${aging === 1 ? "" : "s"} in Doing 7+ days`
              : `Doing WIP ${count}/${limit}`;

    upsertColumnHeaderHint("Doing", variant, text, parts.length ? title : "");
}

function refreshTodoColumnHint() {
    const overdue = todoOverdueCount();
    upsertColumnHeaderHint(
        "To Do",
        "column-meta-hint--overdue",
        overdue > 0 ? `${overdue} overdue` : "",
        overdue > 0 ? `${overdue} To Do card${overdue === 1 ? "" : "s"} past due date` : ""
    );
}

function refreshDoneColumnHint() {
    const week = doneThisWeekCount();
    upsertColumnHeaderHint(
        "Done",
        "column-meta-hint--week",
        week > 0 ? `${week} this week` : "",
        week > 0 ? `${week} card${week === 1 ? "" : "s"} completed this week` : ""
    );
}

export function refreshDeskProductivityHints() {
    const banner = document.getElementById("wipLimitBanner");
    const content = document.getElementById("wipLimitBannerContent");
    if (!banner || !content) return;

    const limit = wipLimit();
    const n = doingCount();
    const { aging, stale } = doingAgingCounts();
    const segments = [];

    if (limit && n > limit) {
        segments.push({
            kind: "wip",
            text: `Doing has ${n} cards — your soft WIP limit is ${limit}. Finish in-progress work before pulling in more.`
        });
    }
    if (stale > 0) {
        segments.push({
            kind: "stale",
            text: `${stale} card${stale === 1 ? "" : "s"} in Doing ${stale === 1 ? "has" : "have"} been there 14+ days — finish, park, or move back.`
        });
    } else if (aging > 0) {
        segments.push({
            kind: "aging",
            text: `${aging} card${aging === 1 ? "" : "s"} in Doing ${aging === 1 ? "has" : "have"} been there 7+ days.`
        });
    }

    refreshDoingColumnHint(aging, stale, n, limit);
    refreshTodoColumnHint();
    refreshDoneColumnHint();

    if (segments.length === 0) {
        banner.hidden = true;
        content.replaceChildren();
        banner.className = "wip-limit-banner wip-limit-banner--interactive status-banner";
        syncStatusBannerDockLayout();
        return;
    }

    const fingerprint = `${segments.map((s) => s.kind).join("-")}|${n}|${aging}|${stale}|${limit}`;
    registerStatusBannerFingerprint("wip", fingerprint);

    banner.className = `wip-limit-banner wip-limit-banner--interactive status-banner wip-limit-banner--${segments.map((s) => s.kind).join("-")}`;
    content.replaceChildren(
        ...segments.map((s) => {
            const span = document.createElement("span");
            span.className = `wip-limit-banner-segment wip-limit-banner-segment--${s.kind}`;
            span.textContent = s.text;
            return span;
        })
    );

    banner.hidden = !shouldShowStatusBanner("wip", fingerprint);
    syncStatusBannerDockLayout();
}

function localDateKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function populateEndOfDayModal() {
    const modal = document.getElementById("endOfDayModal");
    if (!modal) return;

    const t = (kind) => String(document.querySelectorAll(`.board .cards[data-kind="${kind}"] .card`).length);
    const elTodo = modal.querySelector("[data-eod-stat='todo']");
    const elDoing = modal.querySelector("[data-eod-stat='doing']");
    const elDone = modal.querySelector("[data-eod-stat='done']");
    if (elTodo) elTodo.textContent = t("todo");
    if (elDoing) elDoing.textContent = t("doing");
    if (elDone) elDone.textContent = t("done");

    const hour = typeof userProfile.endOfDayPromptHour === "number" ? userProfile.endOfDayPromptHour : 17;
    const sub = modal.querySelector("[data-eod-hour-label]");
    if (sub) sub.textContent = String(hour);

    const reviewBtn = document.getElementById("endOfDayReviewBtn");
    if (reviewBtn) reviewBtn.hidden = !userProfile.enableReview;

    const listWrap = document.getElementById("eodDoingListWrap");
    const listEl = document.getElementById("eodDoingList");
    if (listWrap && listEl) {
        const doingCards = Array.from(
            document.querySelectorAll('.cards[data-kind="doing"] .card:not(.card--snoozed)')
        );
        if (doingCards.length === 0) {
            listWrap.hidden = true;
            listEl.replaceChildren();
        } else {
            listWrap.hidden = false;
            listEl.innerHTML = doingCards
                .map((card) => {
                    const title = escapeHtml(card.dataset.title || "Untitled");
                    const days = activeDaysFromCardDataset(card.dataset);
                    let meta = "";
                    let variant = "doing";
                    if (card.classList.contains("stale")) {
                        meta = `${days}d stale`;
                        variant = "danger";
                    } else if (card.classList.contains("aging")) {
                        meta = `${days}d aging`;
                        variant = "aging";
                    } else if (days > 0) {
                        meta = `${days}d in Doing`;
                    }
                    return `<li class="productivity-item productivity-item--${variant}">
                        <span class="productivity-item__icon" aria-hidden="true"><i data-lucide="hammer" class="icon-sm"></i></span>
                        <div class="productivity-item__body">
                            <div class="productivity-item__text">${title}</div>
                            ${meta ? `<div class="productivity-item__meta">${escapeHtml(meta)}</div>` : ""}
                        </div>
                    </li>`;
                })
                .join("");
        }
    }
}

function escapeHtml(s) {
    return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function showEndOfDayModal() {
    const modal = document.getElementById("endOfDayModal");
    if (!modal || !userProfile.enableEndOfDayPrompt) return;
    populateEndOfDayModal();
    modal.classList.add("open");
    document.body.style.overflow = "hidden";
    if (typeof lucide !== "undefined") lucide.createIcons({ node: modal });
}

function hideEndOfDayModal() {
    const modal = document.getElementById("endOfDayModal");
    if (!modal) return;
    modal.classList.remove("open");
    document.body.style.overflow = "";
}

export function maybeShowEndOfDayPrompt() {
    if (!userProfile.enableEndOfDayPrompt) return;
    const hourRaw = userProfile.endOfDayPromptHour;
    const hour = typeof hourRaw === "number" && Number.isFinite(hourRaw) ? Math.min(23, Math.max(0, hourRaw)) : 17;
    if (new Date().getHours() < hour) return;
    if (localStorage.getItem(LS_EOD_DISMISS) === localDateKey()) return;
    const modal = document.getElementById("endOfDayModal");
    if (modal?.classList.contains("open")) return;
    showEndOfDayModal();
}

export function syncDeskProductivityFromProfile() {
    const fab = document.getElementById("quickCaptureFab");
    const enabled = userProfile.enableQuickCapture !== false;
    if (fab) fab.hidden = !enabled;

    if (!enabled && drawerOpen) closeQuickCaptureDrawer();

    refreshDeskProductivityHints();
}

export function isQuickCaptureDrawerOpen() {
    return drawerOpen;
}

function quickCaptureDisabledForCurrentView() {
    const v = document.body?.dataset?.primaryView;
    return v === "note-compare" || v === "link-library";
}

export function toggleQuickCaptureDrawer() {
    if (userProfile.enableQuickCapture === false) return;
    if (drawerOpen) closeQuickCaptureDrawer();
    else if (!quickCaptureDisabledForCurrentView()) openQuickCaptureDrawer();
}

export function openQuickCaptureDrawer() {
    if (userProfile.enableQuickCapture === false) return;
    if (quickCaptureDisabledForCurrentView()) return;
    const drawer = document.getElementById("quickCaptureDrawer");
    const backdrop = document.getElementById("quickCaptureBackdrop");
    if (!drawer || !backdrop) return;
    drawerOpen = true;
    drawer.classList.add("open");
    backdrop.classList.add("open");
    backdrop.setAttribute("aria-hidden", "false");
    const input = document.getElementById("quickCaptureInput");
    syncQuickCaptureSubmitState();
    setTimeout(() => input?.focus(), 50);
    if (typeof lucide !== "undefined") lucide.createIcons({ node: drawer });
}

export function closeQuickCaptureDrawer() {
    const drawer = document.getElementById("quickCaptureDrawer");
    const backdrop = document.getElementById("quickCaptureBackdrop");
    const input = document.getElementById("quickCaptureInput");
    drawerOpen = false;
    drawer?.classList.remove("open");
    backdrop?.classList.remove("open");
    backdrop?.setAttribute("aria-hidden", "true");
    if (input) input.value = "";
    syncQuickCaptureSubmitState();
}

function dismissEndOfDayForToday() {
    localStorage.setItem(LS_EOD_DISMISS, localDateKey());
    hideEndOfDayModal();
}

export function initDeskProductivity() {
    onCardCountsUpdated(() => refreshDeskProductivityHints());

    const banner = document.getElementById("wipLimitBanner");
    banner?.addEventListener("click", async (e) => {
        if (banner.hidden) return;
        if (e.target instanceof Element && e.target.closest("[data-dismiss-banner]")) return;
        const { aging, stale } = doingAgingCounts();
        if (aging > 0 || stale > 0) setBoardFilter("doing-aging");
        await scrollToDoingAndHighlight();
    });
    banner?.addEventListener("keydown", async (e) => {
        if (banner.hidden || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        const { aging, stale } = doingAgingCounts();
        if (aging > 0 || stale > 0) setBoardFilter("doing-aging");
        await scrollToDoingAndHighlight();
    });
    if (banner && !banner.hasAttribute("tabindex")) {
        banner.setAttribute("tabindex", "0");
    }

    document.addEventListener("kanban-profile-applied", () => {
        syncDeskProductivityFromProfile();
        maybeShowEndOfDayPrompt();
    });

    document.getElementById("quickCaptureFab")?.addEventListener("click", () => openQuickCaptureDrawer());

    document.getElementById("quickCaptureBackdrop")?.addEventListener("click", () => closeQuickCaptureDrawer());

    document.getElementById("quickCaptureClose")?.addEventListener("click", () => closeQuickCaptureDrawer());

    document.getElementById("quickCaptureInput")?.addEventListener("input", syncQuickCaptureSubmitState);

    document.getElementById("quickCaptureForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const input = document.getElementById("quickCaptureInput");
        const submit = document.getElementById("quickCaptureSubmit");
        const parsed = parseQuickCaptureInput();
        if (!parsed.title) return;

        submit.disabled = true;
        submit.classList.add("is-busy");

        const { createCardOnBoard } = await import("./board.js");
        const result = await createCardOnBoard(
            {
                title: parsed.title,
                status: parsed.status || "To Do",
                priority: parsed.priority || "Medium",
                dueDate: parsed.dueDate || "",
                labels: parsed.labels.join(",")
            },
            { closeAddModal: false, scrollToCard: true }
        );
        submit.classList.remove("is-busy");
        syncQuickCaptureSubmitState();
        if (result.ok) {
            closeQuickCaptureDrawer();
        }
    });

    document.getElementById("endOfDayDismiss")?.addEventListener("click", () => dismissEndOfDayForToday());

    document.getElementById("endOfDayReviewBtn")?.addEventListener("click", () => {
        dismissEndOfDayForToday();
        void import("./review-workspace.js").then((m) => m.openReviewWorkspace("week"));
    });

    document.getElementById("endOfDayModal")?.addEventListener("click", (e) => {
        if (e.target === e.currentTarget) dismissEndOfDayForToday();
    });

    document.getElementById("endOfDayCloseX")?.addEventListener("click", () => dismissEndOfDayForToday());

    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(() => {
        refreshDeskProductivityHints();
        maybeShowEndOfDayPrompt();
    }, 60 * 1000);

    document.addEventListener(
        "keydown",
        (e) => {
            if (e.key !== "Escape") return;
            const m = document.getElementById("endOfDayModal");
            if (!m?.classList.contains("open")) return;
            e.preventDefault();
            dismissEndOfDayForToday();
        },
        true
    );

    syncDeskProductivityFromProfile();
    syncQuickCaptureSubmitState();
    refreshDeskProductivityHints();
    setTimeout(() => maybeShowEndOfDayPrompt(), 4000);
}
