import { ensureBoardPrimaryView } from "./desk-files.js";
import { toggleBoardMode } from "./board-views.js";
import { userProfile } from "./profile.js";

const VIEW_LABELS = {
    board: null,
    "desk-files": "Notebook",
    "note-compare": "Compare",
    music: "Music",
    "link-library": "Links",
    calendar: "Calendar",
    history: "History",
    snippets: "Snippets",
    people: "People",
    "focus-timer": "Focus Timer",
    habits: "Habits",
    scratchpad: "Scratch"
};

function syncNavbarWorkspaceLabel(view) {
    const el = document.getElementById("navbarWorkspaceLabel");
    if (!el) return;
    const label = VIEW_LABELS[view];
    if (!label) {
        el.hidden = true;
        el.textContent = "";
        return;
    }
    el.hidden = false;
    el.textContent = label;
}

function syncMobileBackButton(view) {
    const btn = document.getElementById("navbarMobileBackBtn");
    const label = document.getElementById("navbarMobileBackLabel");
    if (!btn || !label) return;

    const isBoard = !view || view === "board";
    if (isBoard || window.innerWidth > 768) {
        btn.hidden = true;
        return;
    }

    btn.hidden = false;
    label.textContent = VIEW_LABELS[view] || "Board";
}

function setMobileBoardToolsFabVisible(show) {
    const fab = document.getElementById("mobileBoardToolsFab");
    if (!fab) return;
    fab.hidden = !show || window.innerWidth > 768;
}

function closeMobileBoardToolsSheet() {
    const sheet = document.getElementById("mobileBoardToolsSheet");
    if (!sheet) return;
    sheet.hidden = true;
    sheet.setAttribute("aria-hidden", "true");
    document.body.classList.remove("mobile-board-tools-open");
}

function openMobileBoardToolsSheet() {
    const sheet = document.getElementById("mobileBoardToolsSheet");
    if (!sheet) return;
    sheet.hidden = false;
    sheet.setAttribute("aria-hidden", "false");
    document.body.classList.add("mobile-board-tools-open");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: sheet });
}

function syncMobileToolVisibility() {
    const map = {
        standupBtn: userProfile.enableStandup !== false,
        quickWinBtn: userProfile.enableQuickWin !== false,
        weeklyReviewBtn: userProfile.enableReview !== false
    };
    document.querySelectorAll(".mobile-board-tools-item[data-tool-trigger]").forEach((btn) => {
        const id = btn.getAttribute("data-tool-trigger");
        btn.hidden = id && map[id] === false;
    });
    document.querySelectorAll(".mobile-board-tools-item[data-board-mode]").forEach((btn) => {
        btn.hidden = userProfile.enableFocus === false;
    });
}

export function initMobileNavEnhancements() {
    document.getElementById("navbarMobileBackBtn")?.addEventListener("click", () => {
        void ensureBoardPrimaryView();
    });

    document.getElementById("mobileBoardToolsFab")?.addEventListener("click", openMobileBoardToolsSheet);
    document.getElementById("mobileBoardToolsBackdrop")?.addEventListener("click", closeMobileBoardToolsSheet);

    document.querySelectorAll(".mobile-board-tools-item[data-tool-trigger]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const id = btn.getAttribute("data-tool-trigger");
            document.getElementById(id)?.click();
            closeMobileBoardToolsSheet();
        });
    });

    document.querySelectorAll(".mobile-board-tools-item[data-board-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
            void toggleBoardMode(/** @type {"deep-work"|"planning"} */ (btn.dataset.boardMode));
            closeMobileBoardToolsSheet();
        });
    });

    window.addEventListener("kanban:primary-view-changed", (e) => {
        const view = e.detail?.view || document.body.dataset.primaryView || "board";
        syncNavbarWorkspaceLabel(view);
        syncMobileBackButton(view);
        setMobileBoardToolsFabVisible(view === "board");
    });

    document.addEventListener("kanban-profile-applied", () => {
        syncMobileToolVisibility();
    });

    window.addEventListener("resize", () => {
        syncMobileBackButton(document.body.dataset.primaryView || "board");
        setMobileBoardToolsFabVisible((document.body.dataset.primaryView || "board") === "board");
        if (window.innerWidth > 768) closeMobileBoardToolsSheet();
    });

    syncMobileToolVisibility();
    const initialView = document.body.dataset.primaryView || "board";
    syncNavbarWorkspaceLabel(initialView);
    syncMobileBackButton(initialView);
    setMobileBoardToolsFabVisible(initialView === "board");
}
