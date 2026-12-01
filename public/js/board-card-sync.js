import { activeDaysFromCardDataset } from "./utils.js";
import { syncCardStatusBadges } from "./labels.js";

/** Column order for board quick-move buttons (must match board.js). */
const COLUMN_ORDER = ["To Do", "Doing", "Done"];

/** Left grip — same Lucide icon as link library / music library drag handles. */
export const CARD_DRAG_HANDLE_HTML = `<span class="card-drag-handle" data-drag-handle aria-label="Drag to move" title="Drag to move"><i data-lucide="grip-vertical" class="icon-sm" aria-hidden="true"></i></span>`;

/** Clear pin / blocker / parked / snooze on the card DOM (matches Done move server behavior). */
export function clearCardWorkflowFlags(card) {
    if (!(card instanceof HTMLElement)) return;
    card.dataset.pinned = "";
    card.dataset.blocker = "";
    card.dataset.parked = "";
    card.dataset.parkedAt = "";
    card.dataset.parkedMsAccum = "0";
    card.dataset.snoozeUntil = "";
    card.classList.remove("pinned", "parked", "card--snoozed");
    const pinBtn = card.querySelector(".pin-btn");
    if (pinBtn) pinBtn.title = "Pin to top";
    const blockerBtn = card.querySelector(".blocker-btn");
    if (blockerBtn) blockerBtn.title = "Mark as blocker";
    syncCardStatusBadges(card);
}

/** Apply server move response to card DOM (column timer + aging classes). */
export function finalizeCardMove(card, newStatus, moveData = {}) {
    if (!(card instanceof HTMLElement) || !newStatus) return;
    if (moveData.statusEnteredAt) {
        card.dataset.statusEntered = moveData.statusEnteredAt;
    }
    if (newStatus === "Done" || moveData.clearedStatuses) {
        clearCardWorkflowFlags(card);
        void import("./snooze.js")
            .then((m) => {
                m.refreshSnoozedBanner?.();
                m.updateColumnHeaderCounts?.();
            })
            .catch(() => {});
    }
    syncCardDomAfterStatusChange(card, newStatus);
}

/**
 * Refresh column-specific card DOM after status changes without a full reload.
 * (Border color follows the parent `.column` automatically; class names and optional blocks do not.)
 * @param {HTMLElement} card
 * @param {string} newStatus - "To Do" | "Doing" | "Done"
 */
export function syncCardDomAfterStatusChange(card, newStatus) {
    if (!(card instanceof HTMLElement) || !newStatus) return;

    const dayCount = activeDaysFromCardDataset(card.dataset);
    const notDone = newStatus !== "Done";
    const isParked = card.classList.contains("parked") || card.dataset.parked === "1";
    card.classList.toggle("aging", !isParked && dayCount >= 7 && notDone);
    card.classList.toggle("stale", !isParked && dayCount >= 14 && notDone);
    card.classList.toggle("card--doing", newStatus === "Doing");

    const header = card.querySelector(".card-header");
    const titleRow = card.querySelector(".card-title-row");
    const existingCue = header?.querySelector(".card-flow-cue--doing");
    if (newStatus === "Doing" && header && titleRow && !existingCue) {
        const div = document.createElement("div");
        div.className = "card-flow-cue card-flow-cue--doing";
        div.setAttribute("aria-label", "In Doing column, in progress");
        div.title = "In Doing — in progress";
        div.innerHTML =
            '<i data-lucide="hammer" class="icon-sm" aria-hidden="true"></i><span>In progress</span>';
        header.insertBefore(div, titleRow);
        if (typeof lucide !== "undefined") lucide.createIcons({ node: div });
    } else if (newStatus !== "Doing" && existingCue) {
        existingCue.remove();
    }

    const colIdx = COLUMN_ORDER.indexOf(newStatus);
    const prevBtn = card.querySelector('.move-btn[data-direction="prev"]');
    const nextBtn = card.querySelector('.move-btn[data-direction="next"]');
    if (prevBtn) prevBtn.disabled = colIdx <= 0;
    if (nextBtn) nextBtn.disabled = colIdx < 0 || colIdx >= COLUMN_ORDER.length - 1;

    const subtasksEl = card.querySelector(".card-content .subtasks");
    if (subtasksEl) subtasksEl.hidden = newStatus === "Done";

    card.querySelectorAll(".card-meta-strip .due-date").forEach((el) => {
        el.hidden = newStatus === "Done";
    });

    const tic = card.querySelector(".time-in-column");
    if (tic) {
        if (newStatus === "Done") {
            tic.hidden = true;
        } else {
            tic.hidden = false;
            tic.innerHTML = `<i data-lucide="clock" class="icon-sm"></i> ${dayCount}d in ${newStatus}`;
            if (typeof lucide !== "undefined") lucide.createIcons({ node: tic });
        }
    }

    const existingFocusBtn = card.querySelector(".focus-timer-btn");
    if (newStatus === "Doing" && !existingFocusBtn) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "focus-timer-btn";
        btn.title = "Focus timer";
        btn.setAttribute("aria-label", "Open focus timer for this card");
        btn.innerHTML = '<i data-lucide="timer" class="icon-sm" aria-hidden="true"></i>';
        const minimizeBtn = card.querySelector(".minimize-btn");
        if (minimizeBtn) card.insertBefore(btn, minimizeBtn);
        else card.prepend(btn);
        if (typeof lucide !== "undefined") lucide.createIcons({ node: btn });
    } else if (newStatus !== "Doing" && existingFocusBtn) {
        existingFocusBtn.remove();
    }
}
