/**
 * Review workspace: one place for the daily standup (Today), the weekly review and charts (This week),
 * the archive / activity tables (History) and the scheduled weekly CSVs (Saved CSVs).
 */
import { setPrimaryView } from "./desk-files.js";
import { userProfile } from "./profile.js";
import { loadStandup, loadWeeklyReview } from "./productivity.js";
import { loadWeeklyExportsList, clearWeeklyReviewPreview } from "./weekly-exports.js";
import { showHistoryPanel } from "./history-workspace.js";

const TABS = ["today", "week", "history", "exports"];
const LS_TAB = "kanban-review-view";
const PANEL_IDS = {
    today: "reviewViewToday",
    week: "reviewViewWeek",
    history: "reviewViewHistory",
    exports: "reviewViewExports"
};

let activeTab = "today";

function tabEnabled(tab) {
    if (tab === "today") return userProfile.enableStandup !== false;
    if (tab === "week") return userProfile.enableReview !== false;
    return true;
}

function firstEnabledTab(preferred) {
    if (preferred && TABS.includes(preferred) && tabEnabled(preferred)) return preferred;
    return TABS.find(tabEnabled) || "history";
}

/** Hides Today / This week when they're switched off in Settings → Sidebar & tools. */
export function syncReviewTabsVisibility() {
    document.querySelectorAll("[data-review-view]").forEach((btn) => {
        btn.hidden = !tabEnabled(btn.dataset.reviewView);
    });
    if (document.body?.dataset?.primaryView === "review" && !tabEnabled(activeTab)) {
        void showTab(firstEnabledTab());
    }
}

function syncHash(tab) {
    if (tab === "history") return; // history-workspace.js keeps #history/<archive|activity>
    try {
        const next = `#review/${tab}`;
        if (location.hash !== next) history.replaceState(null, "", `${location.pathname}${location.search}${next}`);
    } catch {
        /* ignore */
    }
}

async function showTab(tab, { historyTab } = {}) {
    activeTab = firstEnabledTab(tab);
    try {
        localStorage.setItem(LS_TAB, activeTab);
    } catch {
        /* ignore */
    }
    document.querySelectorAll("[data-review-view]").forEach((btn) => {
        const on = btn.dataset.reviewView === activeTab;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.querySelectorAll("[data-review-action]").forEach((btn) => {
        btn.hidden = btn.dataset.reviewAction !== activeTab;
    });
    for (const [tab, id] of Object.entries(PANEL_IDS)) {
        const el = document.getElementById(id);
        if (el) el.hidden = tab !== activeTab;
    }
    if (activeTab !== "exports") clearWeeklyReviewPreview();
    syncHash(activeTab);

    if (activeTab === "today") await loadStandup();
    else if (activeTab === "week") await loadWeeklyReview();
    else if (activeTab === "exports") await loadWeeklyExportsList();
    else if (activeTab === "history") showHistoryPanel(historyTab);

    const panel = document.getElementById(PANEL_IDS[activeTab]);
    if (typeof lucide !== "undefined" && panel) lucide.createIcons({ node: panel });
}

export function isReviewTabOpen(tab) {
    return document.body?.dataset?.primaryView === "review" && activeTab === tab;
}

/** @param {"today"|"week"|"history"|"exports"} [tab] */
export async function openReviewWorkspace(tab, { historyTab } = {}) {
    let next = tab;
    if (!next) {
        try {
            next = localStorage.getItem(LS_TAB) || undefined;
        } catch {
            /* ignore */
        }
    }
    setPrimaryView("review");
    await showTab(next, { historyTab });
}

export function initReviewWorkspace() {
    document.getElementById("reviewWorkspaceBtn")?.addEventListener("click", () => void openReviewWorkspace());
    document.querySelectorAll("[data-review-view]").forEach((btn) => {
        btn.addEventListener("click", () => void showTab(btn.dataset.reviewView));
    });
    document.addEventListener("kanban-profile-applied", syncReviewTabsVisibility);
}
