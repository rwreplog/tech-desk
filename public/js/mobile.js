import { showToast, flashSuccess } from './ui.js';
import { logActivity, addXP } from './gamification.js';
import { celebrateTaskComplete } from './completion-celebrations.js';
import { loadStats, updateCardCounts, onCardCountsUpdated } from './stats.js';
import { openForm } from './board.js';
import { finalizeCardMove } from './board-card-sync.js';
import { syncCardMinimizedForStatus } from './cards.js';
import { columnLabel } from './utils.js';

const isMobile = () => window.innerWidth <= 768;
const columnOrder = ["To Do", "Doing", "Done"];

function updateMobileTabCounts() {
    const tabs = document.querySelectorAll(".mobile-column-tab");
    tabs.forEach(tab => {
        const columnName = tab.dataset.column;
        const column = document.querySelector(`.column[data-column="${columnName}"]`);
        const count = column?.querySelectorAll(".card:not(.filtered-out)").length || 0;
        const countEl = tab.querySelector(".tab-count");
        if (countEl) countEl.textContent = count;
    });
}

function setActiveColumn(columnName) {
    const columns = document.querySelectorAll(".column");
    const tabs = document.querySelectorAll(".mobile-column-tab");

    columns.forEach(col => {
        col.classList.toggle("active", col.dataset.column === columnName);
    });

    tabs.forEach(tab => {
        tab.classList.toggle("active", tab.dataset.column === columnName);
    });

    window.scrollTo({ top: 0, behavior: "smooth" });
}

function initMobileNavigation() {
    if (!isMobile()) return;

    const board = document.querySelector(".board");
    const columns = document.querySelectorAll(".column");

    let tabsContainer = document.querySelector(".mobile-column-tabs");
    if (!tabsContainer) {
        tabsContainer = document.createElement("div");
        tabsContainer.className = "mobile-column-tabs";

        const statsPanel = document.querySelector(".stats-panel");
        if (statsPanel && statsPanel.nextSibling) {
            statsPanel.parentNode.insertBefore(tabsContainer, statsPanel.nextSibling);
        } else {
            board.parentNode.insertBefore(tabsContainer, board);
        }

        columns.forEach((col, idx) => {
            const columnName = col.dataset.column;
            const cardCount = col.querySelectorAll(".card:not(.filtered-out)").length;

            const tab = document.createElement("button");
            tab.className = "mobile-column-tab" + (idx === 0 ? " active" : "");
            tab.dataset.column = columnName;

            tab.textContent = columnLabel(columnName);
            const countEl = document.createElement("span");
            countEl.className = "tab-count";
            countEl.textContent = String(cardCount);
            tab.appendChild(countEl);

            tab.addEventListener("click", () => {
                setActiveColumn(columnName);
            });

            tabsContainer.appendChild(tab);
        });
    }

    board.classList.add("mobile-view");

    if (!document.querySelector(".column.active")) {
        columns[0]?.classList.add("active");
    }

    let fab = document.querySelector(".fab-add");
    if (!fab) {
        fab = document.createElement("button");
        fab.className = "fab-add";
        fab.innerHTML = "+";
        fab.setAttribute("aria-label", "Add new card");
        fab.addEventListener("click", openForm);
        document.body.appendChild(fab);
    }
}

/** Card swipe left/right moves it one column. Delegated on the board so cards added later work and resizes never stack listeners. */
let swipeGesturesBound = false;

function resetSwipedCard(card) {
    card.style.transition = "transform 0.2s ease-out, opacity 0.2s ease-out";
    card.style.transform = "";
    card.style.opacity = "";
    card.classList.remove("swiping-left", "swiping-right");
}

async function moveSwipedCard(card, diffX) {
    const currentColumn = card.closest(".column")?.dataset.column;
    const currentIndex = columnOrder.indexOf(currentColumn);
    let newIndex;
    if (diffX > 0 && currentIndex > 0) newIndex = currentIndex - 1;
    else if (diffX < 0 && currentIndex < columnOrder.length - 1) newIndex = currentIndex + 1;
    if (newIndex === undefined) return;

    const newStatus = columnOrder[newIndex];
    const title = card.dataset.title;

    card.style.transition = "transform 0.3s ease-out, opacity 0.3s ease-out";
    card.style.transform = `translateX(${diffX > 0 ? "100%" : "-100%"})`;
    card.style.opacity = "0";

    let data;
    try {
        const res = await fetch("/move", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: card.dataset.id, title, newStatus })
        });
        if (!res.ok) throw new Error(`move ${res.status}`);
        data = await res.json();
    } catch (error) {
        console.error("Failed to move card:", error);
        resetSwipedCard(card);
        showToast("Failed to move card", "error");
        return;
    }

    setTimeout(() => {
        const targetColumn = document.querySelector(`.cards[data-status="${newStatus}"]`);
        card.style.transform = "";
        card.style.opacity = "";
        card.style.transition = "";
        if (!targetColumn) return;
        targetColumn.appendChild(card);
        finalizeCardMove(card, newStatus, data);
        syncCardMinimizedForStatus(card, newStatus);

        const prevBtn = card.querySelector('.move-btn[data-direction="prev"]');
        const nextBtn = card.querySelector('.move-btn[data-direction="next"]');
        if (prevBtn) prevBtn.disabled = newIndex === 0;
        if (nextBtn) nextBtn.disabled = newIndex === columnOrder.length - 1;

        if (currentColumn !== "Done" && newStatus === "Done" && data.completedAt) {
            flashSuccess(card);
            celebrateTaskComplete(card, title);
            addXP(25, "task_complete");
            logActivity("Completed task", title);
        }

        updateCardCounts();
        updateMobileTabCounts();
        loadStats();

        showToast(`Moved to ${columnLabel(newStatus)}`, "success");
    }, 300);
}

function initSwipeGestures() {
    if (swipeGesturesBound) return;
    const board = document.querySelector(".board");
    if (!board) return;
    swipeGesturesBound = true;

    let card = null;
    let startX = 0;
    let startY = 0;
    let currentX = 0;
    let isHorizontalSwipe = false;

    board.addEventListener("touchstart", (e) => {
        card = null;
        if (!isMobile() || e.touches.length !== 1) return;
        const target = e.target.closest(".card");
        if (!target || e.target.closest("button, input, textarea, a, .subtasks")) return;
        card = target;
        startX = currentX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        isHorizontalSwipe = false;
        card.style.transition = "none";
    }, { passive: true });

    board.addEventListener("touchmove", (e) => {
        if (!card) return;
        currentX = e.touches[0].clientX;
        const diffX = currentX - startX;
        const diffY = e.touches[0].clientY - startY;

        if (!isHorizontalSwipe && Math.abs(diffX) > 10) {
            isHorizontalSwipe = Math.abs(diffX) > Math.abs(diffY) * 1.5;
        }
        if (!isHorizontalSwipe) return;

        e.preventDefault();
        const clampedDiff = Math.max(-80, Math.min(80, diffX));
        card.style.transform = `translateX(${clampedDiff}px)`;
        card.classList.toggle("swiping-right", clampedDiff > 30);
        card.classList.toggle("swiping-left", clampedDiff < -30);
    }, { passive: false });

    board.addEventListener("touchend", () => {
        if (!card) return;
        const swiped = card;
        card = null;
        const diffX = currentX - startX;
        resetSwipedCard(swiped);
        if (isHorizontalSwipe && Math.abs(diffX) > 60) void moveSwipedCard(swiped, diffX);
    });

    board.addEventListener("touchcancel", () => {
        if (card) resetSwipedCard(card);
        card = null;
    });
}

let columnSwipeBound = false;

function initColumnSwipe() {
    if (columnSwipeBound) return;
    const board = document.querySelector(".board");
    if (!board) return;
    columnSwipeBound = true;
    let startX = 0;
    let isColumnSwipe = false;

    board.addEventListener("touchstart", (e) => {
        if (!isMobile() || e.target.closest(".card")) return;
        startX = e.touches[0].clientX;
        isColumnSwipe = true;
    }, { passive: true });

    board.addEventListener("touchend", (e) => {
        if (!isColumnSwipe) return;
        isColumnSwipe = false;

        const endX = e.changedTouches[0].clientX;
        const diffX = endX - startX;

        if (Math.abs(diffX) < 80) return;

        const activeColumn = document.querySelector(".column.active");
        if (!activeColumn) return;

        const currentIndex = columnOrder.indexOf(activeColumn.dataset.column);
        let newIndex;

        if (diffX > 0 && currentIndex > 0) {
            newIndex = currentIndex - 1;
        } else if (diffX < 0 && currentIndex < columnOrder.length - 1) {
            newIndex = currentIndex + 1;
        }

        if (newIndex !== undefined) {
            setActiveColumn(columnOrder[newIndex]);
        }
    });
}

function handleResize() {
    const wasMobile = document.querySelector(".board.mobile-view");
    const nowMobile = isMobile();

    if (nowMobile && !wasMobile) {
        initMobileNavigation();
        initSwipeGestures();
        initColumnSwipe();
    } else if (!nowMobile && wasMobile) {
        document.querySelector(".mobile-column-tabs")?.remove();
        document.querySelector(".fab-add")?.remove();
        document.querySelector(".board")?.classList.remove("mobile-view");
        document.querySelectorAll(".column").forEach(col => col.classList.remove("active"));
    }
}

export function initMobile() {
    onCardCountsUpdated(updateMobileTabCounts);

    if (isMobile()) {
        initMobileNavigation();
        initSwipeGestures();
        initColumnSwipe();
    }

    window.addEventListener("resize", handleResize);
}
