import { maybeRunSetup } from "./setup.js";
import { initWhatsNew } from "./whats-new.js";
import { initSession } from "./session.js";
import { initCardLinkFavicons } from "./card-link-favicons.js";
import { initFocusTrapping, initMarkdown } from "./utils.js";
import { initAskDialog } from "./ask-dialog.js";
import { initPrint } from "./print.js";
import { initFilterOverflow } from "./filter-overflow.js";
import { initBoardSavedViews } from "./board-saved-views.js";
import { initDeviceLook } from "./device-look.js";
import { initCardForms } from "./card-form.js";
import { initLabelsFromPage, setLinkRules } from "./labels.js";
import { loadProfile, initProfile } from "./profile.js";
import { initNavTooltips } from "./nav-tooltips.js";
import { initActivityLog } from "./activity-log.js";
import { loadTemplates, initTemplates } from "./templates.js";
import { loadStats, initStats } from "./stats.js";
import { initCards, openEditModal } from "./cards.js";
import { openForm, closeForm, initBoard } from "./board.js";
import { initLiveBoard, syncBoardNow } from "./live-board.js";
import { initProductivity } from "./productivity.js";
import { initMobile } from "./mobile.js";
import { initHistoryWorkspace } from "./history-workspace.js";
import { initWritingRoom, isWritingRoomOpen, closeWritingRoom } from "./writing-room.js";
import {
    initDeskProductivity,
    toggleQuickCaptureDrawer,
    closeQuickCaptureDrawer,
    isQuickCaptureDrawerOpen
} from "./desk-productivity.js";
import { userProfile } from "./profile.js";
import { initSnooze } from "./snooze.js";
import { initDeskFiles, ensureBoardPrimaryView, sheetHasKeyboard } from "./desk-files.js";
import { initMusicPlayer } from "./music-player.js";
import { initNoteCompare } from "./note-compare.js";
import { initWeeklyExports } from "./weekly-exports.js";
import { initLinkLibrary } from "./link-library.js";
import { initCalendarWorkspace } from "./calendar-workspace.js";
import { initPeopleWorkspace } from "./people-workspace.js";
import { initFocusTimerWorkspace } from "./focus-timer-workspace.js";
import { syncCalendarPresenceUi, initWorkspaceOutTodayBar } from "./calendar-briefing.js";
import { initTodayRail } from "./today-rail.js";
import { initNavbarToday } from "./navbar-today.js";
import { initReviewWorkspace } from "./review-workspace.js";
import { initNewMenu, isNewMenuOpen, closeNewMenu } from "./new-menu.js";
import { initSettingsData } from "./settings-data.js";
import { initDueReminders } from "./due-reminders.js";
import { initPwaUpdateAndRegister } from "./pwa-update.js";
import { initBoardViews } from "./board-views.js";
import { initCardUi } from "./card-ui.js";
import { initMobileNavEnhancements } from "./workspace-ui.js";
import { initSubtasksInline } from "./subtasks-inline.js";
import { initMorningRoutine, runMorningRoutine } from "./morning-routine.js";
import { initStatusBanners } from "./status-banners.js";
import { initCommandPalette, isCommandPaletteOpen, closeCommandPalette, openCommandPalette } from "./command-palette.js";
import { initThemeMoments } from "./theme-moments.js";

// Reload board from server (SSR page)
document.getElementById("navbarRefreshBtn")?.addEventListener("click", () => {
    window.location.reload();
});

// Settings → Music player off: hide the player from first paint (the profile confirms it a moment later).
try {
    if (localStorage.getItem("kanbanEnableMusic") === "false") document.body.classList.add("music-disabled");
} catch {
    /* ignore */
}

initPwaUpdateAndRegister();
initStatusBanners();

// Initialize all modules
initFocusTrapping();
initMarkdown();
initAskDialog();
initPrint();
initDeviceLook();
initFilterOverflow();
initLabelsFromPage();
setLinkRules(window.__linkRules);
initProfile();
initNavTooltips();
initActivityLog();
initTemplates();
initStats();
initBoardSavedViews();
initCards();
initBoard();
void syncBoardNow({ force: true });
initLiveBoard();
initCardForms();
initDeskProductivity();
initSnooze();
initBoardViews();
initCardUi();
initSubtasksInline();
initMorningRoutine();
initThemeMoments();
initCommandPalette();
initMobileNavEnhancements();
initProductivity();
initMobile();
initHistoryWorkspace();
initWritingRoom();
initDeskFiles();
initMusicPlayer();
initNoteCompare();
initWeeklyExports();
initLinkLibrary();
initCalendarWorkspace();
initReviewWorkspace();
initNewMenu();
initSettingsData();
initSession();
initWhatsNew();
initCardLinkFavicons();
initDueReminders();
initPeopleWorkspace();
initFocusTimerWorkspace();
initWorkspaceOutTodayBar();
initTodayRail();
initNavbarToday();
void syncCalendarPresenceUi();

// Load async data
loadProfile();
void (async () => {
    await loadStats();
    if (!(await maybeRunSetup())) void runMorningRoutine();
})();
loadTemplates();

// Keyboard navigation state
let selectedCard = null;

function selectCard(card) {
    if (selectedCard) selectedCard.classList.remove("kb-selected");
    selectedCard = card;
    if (card) {
        card.classList.add("kb-selected");
        card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
}

function getVisibleCards() {
    return Array.from(document.querySelectorAll(".card:not(.filtered-out)"));
}

function navigateCards(direction) {
    const cards = getVisibleCards();
    if (cards.length === 0) return;

    if (!selectedCard || !document.body.contains(selectedCard)) {
        selectCard(cards[0]);
        return;
    }

    const idx = cards.indexOf(selectedCard);
    if (direction === "down" && idx < cards.length - 1) selectCard(cards[idx + 1]);
    else if (direction === "up" && idx > 0) selectCard(cards[idx - 1]);
    else if (direction === "left" || direction === "right") {
        const currentCol = selectedCard.closest(".column");
        const columns = Array.from(document.querySelectorAll(".column"));
        const colIdx = columns.indexOf(currentCol);
        const nextColIdx = direction === "right" ? colIdx + 1 : colIdx - 1;
        if (nextColIdx >= 0 && nextColIdx < columns.length) {
            const nextColCards = Array.from(columns[nextColIdx].querySelectorAll(".card:not(.filtered-out)"));
            if (nextColCards.length > 0) selectCard(nextColCards[0]);
        }
    }
}

// Modal X-button close handlers
document.querySelectorAll(".modal-close").forEach((btn) => {
    btn.addEventListener("click", () => {
        const overlay = btn.closest(".modal-overlay");
        if (overlay) overlay.classList.remove("open");
        const kbdOverlay = btn.closest(".kbd-modal-overlay");
        if (kbdOverlay) kbdOverlay.classList.remove("open");
    });
});

// Click-on-overlay to close. Some modals only dismiss via Cancel / Save / × (no backdrop close).
const MODAL_NO_BACKDROP_CLOSE = new Set(["addModal", "editModal", "linkLibraryEditModal", "linkLibraryListModal"]);
document.querySelectorAll(".modal-overlay").forEach((overlay) => {
    if (MODAL_NO_BACKDROP_CLOSE.has(overlay.id)) return;
    overlay.addEventListener("click", (e) => {
        if (e.target === overlay) overlay.classList.remove("open");
    });
});

// Help modal
function toggleHelpModal() {
    const kbdOvl = document.getElementById("kbdModalOverlay");
    if (!kbdOvl) return;
    kbdOvl.classList.toggle("open");
    if (kbdOvl.classList.contains("open") && typeof lucide !== "undefined") {
        lucide.createIcons({ node: kbdOvl });
    }
}

const helpTabs = [...document.querySelectorAll(".help-tabs [role=tab]")];
function showHelpTab(tab) {
    helpTabs.forEach((t) => {
        const on = t === tab;
        t.classList.toggle("is-active", on);
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
        document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
}
helpTabs.forEach((tab, i) => {
    tab.addEventListener("click", () => showHelpTab(tab));
    tab.addEventListener("keydown", (e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        e.stopPropagation(); // the arrows also move between cards
        const next = helpTabs[(i + step + helpTabs.length) % helpTabs.length];
        showHelpTab(next);
        next.focus();
    });
});

const kbdHintBtn = document.getElementById("kbdHintBtn");
const kbdModalOverlay = document.getElementById("kbdModalOverlay");
if (kbdHintBtn && kbdModalOverlay) {
    kbdHintBtn.addEventListener("click", () => toggleHelpModal());
    kbdModalOverlay.addEventListener("click", (e) => {
        if (e.target === kbdModalOverlay) kbdModalOverlay.classList.remove("open");
    });
}

// Global keyboard shortcuts
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isNewMenuOpen()) {
        e.preventDefault();
        closeNewMenu();
        return;
    }

    if (e.key === "Escape" && isCommandPaletteOpen()) {
        e.preventDefault();
        closeCommandPalette();
        return;
    }

    if (e.key === "Escape" && isWritingRoomOpen()) {
        e.preventDefault();
        closeWritingRoom();
        return;
    }

    if (e.key === "Escape" && isQuickCaptureDrawerOpen()) {
        e.preventDefault();
        closeQuickCaptureDrawer();
        return;
    }

    if (e.key === "Escape") {
        const focusComplete = document.getElementById("focusCompleteModal");
        if (focusComplete?.classList.contains("open")) {
            e.preventDefault();
            focusComplete.classList.remove("open");
            return;
        }
        const morning = document.getElementById("morningBriefingModal");
        if (morning?.classList.contains("open")) {
            e.preventDefault();
            morning.classList.remove("open");
            return;
        }
    }

    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "k" || e.key === "K")) {
        if (userProfile.enableQuickCapture !== false) {
            e.preventDefault();
            toggleQuickCaptureDrawer();
        }
        return;
    }

    // A spreadsheet note's grid gets every key (N, /, ? and Escape are cell typing and editing there)
    if (sheetHasKeyboard()) return;

    const kbTarget = e.target instanceof Element ? e.target : e.target?.parentElement;
    const inNativeField =
        kbTarget && (kbTarget.tagName === "INPUT" || kbTarget.tagName === "TEXTAREA" || kbTarget.tagName === "SELECT");
    /** TipTap / ProseMirror uses contenteditable, not textarea — skip board shortcuts so j k l h type normally */
    const inRichText = kbTarget && kbTarget.isContentEditable;

    if (inNativeField) {
        if (e.key === "Escape") {
            kbTarget.blur();
            closeForm();
        }
        return;
    }
    if (inRichText && e.key !== "Escape") {
        return;
    }

    // "N" for a new card (browsers keep Ctrl+N for a new window).
    if ((e.key === "n" || e.key === "N") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        void (async () => {
            await ensureBoardPrimaryView();
            openForm();
        })();
        return;
    }

    if (e.key === "/") {
        e.preventDefault();
        const pv = document.body?.dataset?.primaryView || "board";
        const boardSearch = document.getElementById("searchInput");
        const deskSearch = document.getElementById("deskFilesSearch");
        const linkSearch = document.getElementById("linkLibrarySearch");
        const historyArchiveSearch = document.getElementById("historySearchInput");
        const historyActivitySearch = document.getElementById("historyActivitySearchInput");
        if (pv === "review" && !document.getElementById("reviewViewHistory")?.hidden) {
            const archivePanel = document.getElementById("historyPanelArchive");
            if (archivePanel && !archivePanel.hidden) historyArchiveSearch?.focus();
            else historyActivitySearch?.focus();
        } else if (boardSearch && pv === "board") boardSearch.focus();
        else if (pv === "link-library") linkSearch?.focus();
        else if (pv === "desk-files") deskSearch?.focus();
        else void openCommandPalette();
    }

    if (e.key === "?") {
        toggleHelpModal();
        return;
    }

    if (e.key === "Escape") {
        const kbdOvl = document.getElementById("kbdModalOverlay");
        if (kbdOvl?.classList.contains("open")) {
            kbdOvl.classList.remove("open");
            return;
        }
        if (document.body?.dataset?.primaryView && document.body.dataset.primaryView !== "board") {
            e.preventDefault();
            void ensureBoardPrimaryView();
            return;
        }
        if (selectedCard) {
            selectCard(null);
            return;
        }
        closeForm();
        document.querySelectorAll(".modal-overlay.open").forEach((m) => m.classList.remove("open"));
    }

    // Arrow key card navigation
    if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        navigateCards("down");
    }
    if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        navigateCards("up");
    }
    if (e.key === "ArrowLeft" || e.key === "h") {
        e.preventDefault();
        navigateCards("left");
    }
    if (e.key === "ArrowRight" || e.key === "l") {
        e.preventDefault();
        navigateCards("right");
    }

    if (e.key === "Enter" && selectedCard) {
        e.preventDefault();
        openEditModal(selectedCard);
    }
});
