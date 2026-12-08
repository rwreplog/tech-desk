import { activeDaysFromCardDataset } from "./utils.js";
import { syncCardStatusBadges } from "./labels.js";
import { columnKeys, isDoingStatus } from "./utils.js";

/** Column order for board quick-move buttons (must match board.js). */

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
    if (newStatus === "Done") markLandedInDone(card);
}

/** A quiet "done" moment: the card glows once in the Done colour and the column's tick pops. No sound, no confetti. */
function markLandedInDone(card) {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const once = (el, cls) => {
        if (!el) return;
        el.classList.remove(cls);
        void el.offsetWidth;
        el.classList.add(cls);
        el.addEventListener("animationend", () => el.classList.remove(cls), { once: true });
        setTimeout(() => el.classList.remove(cls), 1500); // in case the animation never runs
    };
    once(card, "card--landed-done");
    once(document.querySelector('.column[data-kind="done"] .column-header h2 > .lucide'), "column-icon--pop");
}

/**
 * Refresh column-specific card DOM after status changes without a full reload.
 * (Class names and optional blocks follow the new column; the rest of the card is unchanged.)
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
    card.classList.toggle("card--doing", isDoingStatus(newStatus));

    const order = columnKeys();
    const colIdx = order.indexOf(newStatus);
    const prevBtn = card.querySelector('.move-btn[data-direction="prev"]');
    const nextBtn = card.querySelector('.move-btn[data-direction="next"]');
    if (prevBtn) prevBtn.disabled = colIdx <= 0;
    if (nextBtn) nextBtn.disabled = colIdx < 0 || colIdx >= order.length - 1;

    const subtasksEl = card.querySelector(".card-content .subtasks");
    if (subtasksEl) subtasksEl.hidden = newStatus === "Done";

    card.querySelectorAll(".card-meta-strip .due-date, .card-meta-strip .card-date:not(.completed-date)").forEach((el) => {
        el.hidden = newStatus === "Done";
    });

    const tic = card.querySelector(".time-in-column");
    if (tic) {
        if (newStatus === "Done" || dayCount < 7) {
            tic.hidden = true;
        } else {
            tic.hidden = false;
            tic.innerHTML = `<i data-lucide="clock" class="icon-sm"></i> ${dayCount}d in ${newStatus}`;
            if (typeof lucide !== "undefined") lucide.createIcons({ node: tic });
        }
    }

    const existingFocusBtn = card.querySelector(".focus-timer-btn");
    if (isDoingStatus(newStatus) && !existingFocusBtn) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "focus-timer-btn";
        btn.title = "Focus timer";
        btn.setAttribute("aria-label", "Open focus timer for this card");
        btn.innerHTML = '<i data-lucide="timer" class="icon-sm" aria-hidden="true"></i>';
        card.prepend(btn);
        if (typeof lucide !== "undefined") lucide.createIcons({ node: btn });
    } else if (!isDoingStatus(newStatus) && existingFocusBtn) {
        existingFocusBtn.remove();
    }
}
