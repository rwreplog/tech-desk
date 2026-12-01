import { ensureBoardPrimaryView } from "./desk-files.js";
import { userProfile } from "./profile.js";
import { setBoardFilter, getActiveFilter, FILTER_SYNC_EVENT } from "./stats.js";
import { syncSnoozedToggleLabel } from "./snooze.js";
import { openBoardStarterPacksModal } from "./board-starter-packs.js";

const LS_BOARD_MODE = "kanban-board-mode";

/** @type {"standard" | "deep-work" | "planning"} */
let boardMode = "standard";

const MODE_BODY_CLASS = {
    "deep-work": "board-mode-deep-work",
    planning: "board-mode-planning"
};

function boardEl() {
    return document.querySelector("main.board");
}

function isBoardPrimaryView() {
    return (document.body.dataset.primaryView || "board") === "board";
}

function syncBoardLensContext() {
    const planningOn = boardMode === "planning" && isBoardPrimaryView();
    const context = document.getElementById("boardLensContext");
    const planningPanel = document.getElementById("planningPanel");
    const lens = document.getElementById("boardLens");

    if (planningPanel) planningPanel.hidden = !planningOn;
    if (context) context.hidden = !planningOn;

    lens?.classList.toggle("board-lens--planning", planningOn);
}

function syncBoardModeButtons() {
    document.querySelectorAll("[data-board-mode]").forEach((btn) => {
        const mode = btn.dataset.boardMode;
        const on = mode === boardMode;
        btn.classList.toggle("active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        if (mode === "planning") {
            btn.title = on ? "Exit planning mode" : "Hide Done and surface planning tools";
        } else if (mode === "deep-work") {
            btn.title = on ? "Exit deep work mode" : "Hide stats and dim Done";
        }
    });
}

function applyBoardModeClasses() {
    document.body.classList.remove("focus-mode", "board-mode-deep-work", "board-mode-planning");
    const cls = MODE_BODY_CLASS[boardMode];
    if (cls && isBoardPrimaryView()) document.body.classList.add(cls);
    syncBoardLensContext();
    void import("./theme-moments.js").then((m) => m.syncThemeMoments()).catch(() => {});
}

export function getBoardMode() {
    return boardMode;
}

/** @param {"standard" | "deep-work" | "planning"} mode */
export function setBoardMode(mode) {
    if (!userProfile.enableFocus && mode !== "standard") return;

    // Migrate away from removed focus mode
    if (mode === "focus") mode = "standard";

    if (boardMode === mode || mode === "standard") {
        boardMode = "standard";
        localStorage.setItem(LS_BOARD_MODE, "standard");
    } else {
        boardMode = mode;
        localStorage.setItem(LS_BOARD_MODE, mode);
    }

    applyBoardModeClasses();
    syncBoardModeButtons();
}

export async function toggleBoardMode(mode) {
    await ensureBoardPrimaryView();
    setBoardMode(boardMode === mode ? "standard" : mode);
}

export function syncBoardModesFromProfile() {
    const group = document.getElementById("boardModeGroup");
    const modeSep = document.getElementById("boardLensModeSep");
    const enabled = userProfile.enableFocus !== false;
    group?.classList.toggle("hidden", !enabled);
    modeSep?.classList.toggle("hidden", !enabled);
    if (!enabled && boardMode !== "standard") setBoardMode("standard");
}

/** Keep snoozed visibility in sync when any board filter changes. */
export function syncTodayViewUi() {
    const on = getActiveFilter() === "due-today";
    const board = boardEl();
    if (board) {
        if (on) {
            board.classList.add("board--show-snoozed");
            document.body.classList.add("board--show-snoozed");
        } else {
            const userWantsSnoozed = localStorage.getItem("kanban-show-snoozed") === "1";
            board.classList.toggle("board--show-snoozed", userWantsSnoozed);
            document.body.classList.toggle("board--show-snoozed", userWantsSnoozed);
        }
    }
    syncSnoozedToggleLabel();
    syncBoardLensContext();
}

export function initBoardViews() {
    document.addEventListener(FILTER_SYNC_EVENT, () => syncTodayViewUi());

    window.addEventListener("kanban:primary-view-changed", () => {
        applyBoardModeClasses();
    });

    const saved = localStorage.getItem(LS_BOARD_MODE);
    if (saved === "focus") {
        localStorage.setItem(LS_BOARD_MODE, "standard");
    } else if (
        userProfile.enableFocus !== false &&
        (saved === "deep-work" || saved === "planning")
    ) {
        boardMode = saved;
        applyBoardModeClasses();
    }

    document.querySelectorAll("[data-board-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const mode = btn.dataset.boardMode;
            if (mode === "focus") return;
            void toggleBoardMode(/** @type {"deep-work"|"planning"} */ (mode));
        });
    });

    document.getElementById("planningModeAddBtn")?.addEventListener("click", () => {
        document.getElementById("inlineAddBtn")?.click();
    });
    document.getElementById("planningModePacksBtn")?.addEventListener("click", () => {
        openBoardStarterPacksModal();
    });

    document.addEventListener("kanban-profile-applied", syncBoardModesFromProfile);

    syncBoardModesFromProfile();
    syncBoardModeButtons();
    syncBoardLensContext();
}
