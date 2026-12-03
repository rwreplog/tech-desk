import { finalizeCardMove } from "./board-card-sync.js";
import { formatDisplayDate } from "./utils.js";
import { syncCardMinimizedForStatus } from "./cards.js";
import { updateCardCounts } from "./stats.js";
import { ensureBoardPrimaryView } from "./desk-files.js";
import { isDoingStatus } from "./utils.js";
import { animateCardMove } from "./card-dom.js";

export const EMPTY_CONFIG = {
    "To Do": {
        icon: "sparkles",
        text: "Your board is clear — add something to get started.",
        hint: "Capture ideas, tasks, or links as cards.",
        addBtn: true
    },
    Doing: {
        icon: "rocket",
        text: "Nothing in progress yet.",
        hint: "Drag a card here when you start working.",
        scrollTodo: true
    },
    Done: {
        icon: "party-popper",
        text: "No wins yet — finish a card to see it here.",
        hint: "Small tasks count. Try a quick win.",
        quickWin: true
    }
};

/** @param {string} status */
export function emptyStateHtml(status) {
    // Any in-progress column (Settings → Board → Columns) uses Doing's empty state.
    const cfg = EMPTY_CONFIG[status] ||
        (isDoingStatus(status) ? EMPTY_CONFIG.Doing : null) || { icon: "clipboard", text: "No items", hint: "" };
    let cta = "";
    if (cfg.addBtn) {
        cta = `<button type="button" class="empty-cta-btn" data-empty-add-task><i data-lucide="plus" class="icon-sm"></i> Add task</button>`;
    } else if (cfg.scrollTodo) {
        cta = `<button type="button" class="empty-cta-btn empty-cta-btn--subtle" data-empty-scroll-todo><i data-lucide="clipboard-list" class="icon-sm"></i> Pick from To Do</button>`;
    } else if (cfg.quickWin) {
        cta = `<button type="button" class="empty-cta-btn empty-cta-btn--subtle" data-empty-quick-win><i data-lucide="trophy" class="icon-sm"></i> Find a quick win</button>`;
    }
    const hint = cfg.hint ? `<span class="empty-hint">${cfg.hint}</span>` : "";
    return `<span class="empty-icon"><i data-lucide="${cfg.icon}" class="icon-xl"></i></span><span class="empty-text">${cfg.text}</span>${hint}${cta}`;
}

function wireEmptyStateActions(emptyState) {
    emptyState.querySelector("[data-empty-add-task]")?.addEventListener("click", () => {
        document.getElementById("inlineAddBtn")?.click();
    });
    emptyState.querySelector("[data-empty-scroll-todo]")?.addEventListener("click", () => {
        document.querySelector('.column[data-column="To Do"]')?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    emptyState.querySelector("[data-empty-quick-win]")?.addEventListener("click", () => {
        document.getElementById("quickWinBtn")?.click();
    });
}

/** @param {HTMLElement} container `.cards` element */
export function ensureColumnEmptyState(container, status) {
    if (!container || container.querySelectorAll(".card").length > 0) return;
    if (container.querySelector(".empty-state")) return;
    const emptyState = document.createElement("div");
    emptyState.className = "empty-state";
    emptyState.innerHTML = emptyStateHtml(status);
    container.appendChild(emptyState);
    wireEmptyStateActions(emptyState);
    if (typeof lucide !== "undefined") lucide.createIcons({ node: emptyState });
}

/**
 * Move an existing card element to another column without reload.
 * @param {HTMLElement} card
 * @param {string} newStatus
 * @param {{ completedAt?: string|null }} [options]
 */
export function relocateCardToColumn(card, newStatus, options = {}) {
    if (!(card instanceof HTMLElement) || !newStatus) return false;

    const oldContainer = card.closest(".cards");
    const oldStatus = oldContainer?.dataset.status;
    const targetColumn = document.querySelector(`.cards[data-status="${newStatus}"]`);
    if (!targetColumn) return false;

    targetColumn.querySelector(".empty-state")?.remove();
    animateCardMove(card, () => targetColumn.appendChild(card));
    const completedAt = options.completedAt;
    finalizeCardMove(card, newStatus, {
        completedAt,
        statusEnteredAt: options.statusEnteredAt,
        clearedStatuses: options.clearedStatuses
    });
    syncCardMinimizedForStatus(card, newStatus);

    let completedEl = card.querySelector(".completed-date");
    if (completedAt) {
        card.dataset.completedAt = completedAt;
        if (!completedEl) {
            completedEl = document.createElement("div");
            completedEl.className = "card-date completed-date";
            const content = card.querySelector(".card-content");
            let strip = card.querySelector(".card-meta-strip");
            if (!strip && content) {
                strip = document.createElement("div");
                strip.className = "card-meta-strip";
                content.appendChild(strip);
            }
            strip?.appendChild(completedEl);
        }
        completedEl.innerHTML = `<i data-lucide="check-circle" class="icon-sm"></i> ${formatDisplayDate(completedAt)}`;
        if (typeof lucide !== "undefined") lucide.createIcons({ node: completedEl });
    } else {
        delete card.dataset.completedAt;
        completedEl?.remove();
    }

    if (oldContainer && oldStatus) ensureColumnEmptyState(oldContainer, oldStatus);
    updateCardCounts();
    return true;
}

/** Scroll to Doing and briefly highlight aging/stale cards. */
export async function scrollToDoingAndHighlight() {
    await ensureBoardPrimaryView();
    const column = document.querySelector('.column[data-kind="doing"]');
    column?.scrollIntoView({ behavior: "smooth", block: "nearest" });

    const targets = column?.querySelectorAll(".card.aging, .card.stale") || [];
    targets.forEach((card) => {
        card.classList.add("card--banner-highlight");
    });
    if (targets.length > 0) {
        targets[0].scrollIntoView({ behavior: "smooth", block: "center" });
    }
    window.setTimeout(() => {
        document.querySelectorAll(".card--banner-highlight").forEach((el) => {
            el.classList.remove("card--banner-highlight");
        });
    }, 2400);
}
