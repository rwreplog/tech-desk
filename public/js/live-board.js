/**
 * Live board: keeps the board in step with the server without a reload — cards created elsewhere
 * (recurring cards, another tab, your phone) appear, edits and moves show up, deletions disappear.
 * Polls /board-sync?full=1 every POLL_MS while the tab is visible, and right away when you come back.
 * A round is skipped while you're dragging, typing in a card or have a dialog open.
 */
import { cardSignature } from "./card-render.js";
import { createCardElement, rerenderCardInPlace, animateCardMove } from "./card-dom.js";
import { applyInitialMinimizedForCard } from "./cards.js";
import { syncSubtaskRingOnCard } from "./card-ui.js";
import { syncCardSnoozeClass, refreshSnoozedBanner } from "./snooze.js";
import { updateCardCounts, loadStats, applyFilters } from "./stats.js";
import { appendEmptyState } from "./board.js";

const POLL_MS = 20000;
let timer = null;
let running = false;

function busy() {
    if (document.hidden) return true;
    if (document.body.classList.contains("kanban-dragging")) return true;
    if (document.querySelector(".modal-overlay.open")) return true;
    const active = document.activeElement;
    if (active && active.closest?.(".board .card") && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return true;
    return false;
}

function insertCard(container, card) {
    container.querySelector(".empty-state")?.remove();
    if (card.dataset.pinned === "1") {
        const firstUnpinned = [...container.querySelectorAll(".card")].find((c) => c.dataset.pinned !== "1");
        if (firstUnpinned) container.insertBefore(card, firstUnpinned);
        else container.appendChild(card);
    } else {
        container.appendChild(card);
    }
}

/** One sync round. Returns how many cards changed. */
export async function syncBoardNow({ force = false } = {}) {
    if (running || (!force && busy())) return 0;
    running = true;
    try {
        const res = await fetch("/board-sync?full=1", { cache: "no-store" });
        if (!res.ok) return 0;
        const { cards = [] } = await res.json();
        const seen = new Set();
        const touched = [];
        let changes = 0;

        for (const { id, status, row } of cards) {
            if (!row) continue;
            const container = document.querySelector(`.board .cards[data-status="${CSS.escape(status)}"]`);
            if (!container) continue;
            seen.add(String(id));
            let card = document.querySelector(`.board .card[data-id="${CSS.escape(String(id))}"]`);
            if (!card) {
                card = createCardElement(row, status);
                insertCard(container, card);
                applyInitialMinimizedForCard(card);
                touched.push(card);
                changes++;
                continue;
            }
            const moved = card.closest(".cards") !== container;
            if (moved) animateCardMove(card, () => insertCard(container, card));
            if (moved || card.dataset.sig !== cardSignature(row, status)) {
                rerenderCardInPlace(card, row, status);
                touched.push(card);
                changes++;
            }
        }

        document.querySelectorAll(".board .cards .card[data-id]").forEach((card) => {
            if (!seen.has(String(card.dataset.id))) {
                card.remove();
                changes++;
            }
        });

        if (changes) {
            document.querySelectorAll(".board .cards").forEach((col) => {
                if (!col.querySelector(".card") && !col.querySelector(".empty-state")) appendEmptyState(col, col.dataset.status);
            });
            touched.forEach((card) => {
                syncSubtaskRingOnCard(card);
                syncCardSnoozeClass(card);
            });
            if (typeof lucide !== "undefined") lucide.createIcons();
            refreshSnoozedBanner();
            applyFilters();
            updateCardCounts();
            loadStats();
        }
        return changes;
    } catch {
        return 0; // offline: keep what's on screen
    } finally {
        running = false;
    }
}

export function initLiveBoard() {
    const tick = () => void syncBoardNow();
    timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) tick();
    });
    window.addEventListener("focus", tick);
    window.addEventListener("kanban:primary-view-changed", (e) => {
        if (e.detail?.view === "board") tick();
    });
}
