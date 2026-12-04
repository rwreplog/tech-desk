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
    review: "Review",
    people: "People",
    "focus-timer": "Focus timer"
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

/** Calendar and People are one place: the switch in their headers moves between them */
document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-page-switch]");
    if (!btn || btn.getAttribute("aria-current") === "page") return;
    if (btn.dataset.pageSwitch === "people") void import("./people-workspace.js").then((m) => m.openPeopleWorkspace());
    else void import("./calendar-workspace.js").then((m) => m.openCalendarWorkspace());
});

/** Phones: highlight the bottom tab for the current workspace (People counts as Calendar, Compare as Notebook). */
function syncMobileTabBar(view) {
    const owner = { people: "calendar", "note-compare": "desk-files" }[view] || view;
    let matched = false;
    document.querySelectorAll("#mobileTabBar [data-tab-view]").forEach((btn) => {
        const on = btn.dataset.tabView === owner;
        matched ||= on;
        btn.classList.toggle("is-active", on);
        if (on) btn.setAttribute("aria-current", "page");
        else btn.removeAttribute("aria-current");
    });
    document.getElementById("mobileMoreBtn")?.classList.toggle("is-active", !matched);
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
        musicPlayerBtn: userProfile.enableMusic !== false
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

    document.getElementById("mobileMoreBtn")?.addEventListener("click", openMobileBoardToolsSheet);
    document.querySelectorAll("#mobileTabBar [data-tab-view]").forEach((btn) => {
        btn.addEventListener("click", () => {
            void import("./desk-files.js").then(async (m) => {
                if (btn.dataset.tabView === "board") {
                    await m.ensureBoardPrimaryView();
                    m.setPrimaryView("board");
                } else {
                    m.openPrimaryView(btn.dataset.tabView);
                }
            });
        });
    });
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
        syncMobileTabBar(view);
    });

    document.addEventListener("kanban-profile-applied", () => {
        syncMobileToolVisibility();
    });

    window.addEventListener("resize", () => {
        syncMobileBackButton(document.body.dataset.primaryView || "board");
        if (window.innerWidth > 768) closeMobileBoardToolsSheet();
    });

    syncMobileToolVisibility();
    const initialView = document.body.dataset.primaryView || "board";
    syncNavbarWorkspaceLabel(initialView);
    syncMobileBackButton(initialView);
    syncMobileTabBar(initialView);
}
