import { setPrimaryView } from "./desk-files.js";
import { escapeHtml, escapeAttr } from "./labels.js";
import { showToast, showSaving, showSaved, dismissSaveIndicator, flashSuccess } from "./ui.js";

const LS_DURATION = "kanban-focus-timer-minutes";
const LS_SESSIONS = "kanban-focus-timer-sessions";

/** @type {number} */
let durationSec = 25 * 60;
/** @type {number} */
let remainingSec = durationSec;
/** @type {boolean} */
let running = false;
/** @type {number|null} */
let tickId = null;
/** @type {string} */
let pinnedCardTitle = "";
/** Title captured when the session completed (for the wrap-up modal). */
let completedSessionCard = "";

function prefersReducedMotion() {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
}

function loadDurationPref() {
    try {
        const n = Number(localStorage.getItem(LS_DURATION));
        if (n === 15 || n === 25 || n === 45 || n === 60) return n * 60;
    } catch {
        /* ignore */
    }
    return 25 * 60;
}

function saveDurationPref(minutes) {
    try {
        localStorage.setItem(LS_DURATION, String(minutes));
    } catch {
        /* ignore */
    }
}

function readSessions() {
    try {
        const raw = JSON.parse(localStorage.getItem(LS_SESSIONS) || "[]");
        return Array.isArray(raw) ? raw.slice(0, 8) : [];
    } catch {
        return [];
    }
}

function pushSession(entry) {
    const list = readSessions();
    list.unshift(entry);
    try {
        localStorage.setItem(LS_SESSIONS, JSON.stringify(list.slice(0, 8)));
    } catch {
        /* ignore */
    }
}

function formatClock(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

/** Doing cards available to pin on the Focus Timer. */
function focusableCards() {
    return [...document.querySelectorAll('.board .cards[data-kind="doing"] .card')].map((card) => ({
        title: card.dataset.title || card.querySelector(".card-title-text")?.textContent?.trim() || "Untitled",
        el: card
    }));
}

function findBoardCardByTitle(title) {
    if (!title) return null;
    return [...document.querySelectorAll(".board .card")].find((c) => c.dataset.title === title) || null;
}

function syncCardSelect() {
    const sel = document.getElementById("focusTimerCardSelect");
    if (!(sel instanceof HTMLSelectElement)) return;
    const cards = focusableCards();
    const titles = [...new Set(cards.map((c) => c.title).filter(Boolean))];
    const prev = pinnedCardTitle || sel.value;
    if (prev && !titles.includes(prev)) titles.unshift(prev);
    sel.innerHTML =
        '<option value="">No card pinned</option>' +
        titles.map((t) => `<option value="${escapeAttr(t)}">${escapeHtml(t)}</option>`).join("");
    if (prev && titles.includes(prev)) {
        sel.value = prev;
        pinnedCardTitle = prev;
    } else {
        pinnedCardTitle = sel.value || "";
    }
}

/** The pinned card's checklist, read from the card on the board. */
function renderChecklist() {
    const panel = document.getElementById("focusTimerChecklistPanel");
    const list = document.getElementById("focusTimerChecklist");
    if (!panel || !list) return;
    const boxes = [
        ...(findBoardCardByTitle(pinnedCardTitle)?.querySelectorAll('.subtask input[type="checkbox"][data-subtask-idx]') || [])
    ];
    panel.hidden = !boxes.length;
    list.innerHTML = boxes
        .map((box) => {
            const text = box.closest(".subtask").querySelector("span")?.textContent || "";
            return `<li><label><input type="checkbox" data-focus-subtask="${escapeAttr(box.dataset.subtaskIdx)}"${box.checked ? " checked" : ""} /><span>${escapeHtml(text)}</span></label></li>`;
        })
        .join("");
}

function syncPresetButtons() {
    const mins = Math.round(durationSec / 60);
    document.querySelectorAll("[data-focus-mins]").forEach((btn) => {
        btn.classList.toggle("active", Number(btn.getAttribute("data-focus-mins")) === mins);
    });
}

function syncDisplay() {
    const clock = document.getElementById("focusTimerClock");
    const ring = document.getElementById("focusTimerRingProgress");
    const status = document.getElementById("focusTimerStatus");
    const startBtn = document.getElementById("focusTimerStartBtn");
    const pauseBtn = document.getElementById("focusTimerPauseBtn");
    if (clock) clock.textContent = formatClock(remainingSec);
    if (ring instanceof SVGCircleElement) {
        const c = 2 * Math.PI * 54;
        // The arc fills as the session goes; before you start it's just the faint track
        const elapsed = durationSec > 0 ? 1 - remainingSec / durationSec : 0;
        ring.style.strokeDasharray = String(c);
        ring.style.strokeDashoffset = String(c * (1 - elapsed));
    }
    if (status) {
        if (running) status.textContent = pinnedCardTitle ? `Focusing: ${pinnedCardTitle}` : "Timer running";
        else if (remainingSec <= 0) status.textContent = "Session complete";
        else if (remainingSec < durationSec) status.textContent = "Paused";
        else status.textContent = "Ready when you are";
    }
    if (startBtn) startBtn.hidden = running;
    if (pauseBtn) pauseBtn.hidden = !running;
    syncPresetButtons();
}

/** "50 min today · 2 sessions" above the list, from the sessions finished today */
function renderTodayTotal(list) {
    const el = document.getElementById("focusTimerToday");
    if (!el) return;
    const today = new Date().toDateString();
    const done = list.filter((s) => s.at && new Date(s.at).toDateString() === today);
    const mins = Math.round(done.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0));
    const h = Math.floor(mins / 60);
    el.querySelector(".focus-timer-today-value").textContent = h ? `${h}h ${mins % 60}m` : `${mins} min`;
    el.querySelector(".focus-timer-today-meta").textContent = done.length
        ? `${done.length} session${done.length === 1 ? "" : "s"} today`
        : "No sessions yet today";
}

function renderSessions() {
    const el = document.getElementById("focusTimerSessions");
    if (!el) return;
    const list = readSessions();
    renderTodayTotal(list);
    if (!list.length) {
        el.innerHTML = '<p class="focus-timer-sessions-empty">Completed sessions show up here.</p>';
        return;
    }
    el.innerHTML = list
        .map((s) => {
            const when = s.at
                ? new Date(s.at).toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit"
                  })
                : "";
            const card = s.card ? escapeHtml(s.card) : "No card";
            const mins = Math.round((Number(s.minutes) || 0) * 10) / 10;
            return `<div class="focus-timer-session-row"><span>${escapeHtml(String(mins))}m</span><strong>${card}</strong><span class="focus-timer-session-when">${escapeHtml(when)}</span></div>`;
        })
        .join("");
}

function stopTick() {
    if (tickId != null) {
        clearInterval(tickId);
        tickId = null;
    }
}

function closeFocusCompleteModal() {
    document.getElementById("focusCompleteModal")?.classList.remove("open");
}

function openFocusCompleteModal() {
    const modal = document.getElementById("focusCompleteModal");
    if (!modal) return;

    const hasCard = Boolean(completedSessionCard);
    const line = document.getElementById("focusCompleteCardLine");
    const titleEl = document.getElementById("focusCompleteCardTitle");
    const actions = document.getElementById("focusCompleteActions");
    const hint = document.getElementById("focusCompleteHint");
    const moveBtn = document.getElementById("focusCompleteMoveDoneBtn");

    if (titleEl) titleEl.textContent = completedSessionCard;
    if (line) line.hidden = !hasCard;
    if (actions) actions.hidden = !hasCard;
    if (hint) {
        hint.textContent = hasCard
            ? "Move the card along, log a win, or close when you’re ready."
            : "No card was pinned — start another session whenever you like.";
    }
    if (moveBtn) {
        const onBoard = Boolean(findBoardCardByTitle(completedSessionCard));
        moveBtn.disabled = !onBoard;
        moveBtn.title = onBoard ? "Move this card to Done" : "Card not found on the board";
    }

    modal.classList.add("open");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: modal });
    requestAnimationFrame(() => document.getElementById("focusCompleteDismissBtn")?.focus());
}

async function moveCompletedCardToDone() {
    const title = completedSessionCard;
    const card = findBoardCardByTitle(title);
    if (!title || !card) {
        showToast("Card not found on the board", "error");
        return;
    }

    showSaving();
    try {
        const res = await fetch("/move", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: card.dataset.id, title, newStatus: "Done" })
        });
        if (!res.ok) throw new Error("move failed");
        const data = await res.json();
        const { relocateCardToColumn } = await import("./board-move-dom.js");
        relocateCardToColumn(card, "Done", data);
        flashSuccess(card);
        const { loadStats } = await import("./stats.js");
        loadStats();
        showSaved();
        showToast(`Moved “${title}” to Done`, "success");
        const moveBtn = document.getElementById("focusCompleteMoveDoneBtn");
        if (moveBtn) {
            moveBtn.disabled = true;
            moveBtn.title = "Already moved to Done";
        }
        syncCardSelect();
    } catch {
        dismissSaveIndicator();
        showToast("Could not move card to Done", "error");
    }
}

async function logCompletedCardQuickWin() {
    const title = completedSessionCard;
    if (!title) return;
    const text = `Focused: ${title}`;
    showSaving();
    try {
        const res = await fetch("/quick-wins", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text })
        });
        if (!res.ok) throw new Error("quick win failed");
        showSaved();
        showToast("Quick win logged", "success");
        const btn = document.getElementById("focusCompleteQuickWinBtn");
        if (btn) {
            btn.disabled = true;
            btn.title = "Already logged";
        }
    } catch {
        dismissSaveIndicator();
        showToast("Could not log quick win", "error");
    }
}

function completeSession() {
    running = false;
    stopTick();
    remainingSec = 0;
    const mins = durationSec / 60;
    completedSessionCard = pinnedCardTitle || "";
    pushSession({ at: new Date().toISOString(), minutes: mins, card: completedSessionCard });
    renderSessions();
    syncDisplay();
    if (!prefersReducedMotion()) {
        document.getElementById("focusTimerRoom")?.classList.add("focus-timer-room--done");
        setTimeout(() => document.getElementById("focusTimerRoom")?.classList.remove("focus-timer-room--done"), 900);
    }

    const moveBtn = document.getElementById("focusCompleteMoveDoneBtn");
    const winBtn = document.getElementById("focusCompleteQuickWinBtn");
    if (moveBtn) {
        moveBtn.disabled = false;
        moveBtn.title = "Move this card to Done";
    }
    if (winBtn) {
        winBtn.disabled = false;
        winBtn.title = "Log a quick win";
    }
    openFocusCompleteModal();
}

function tick() {
    if (!running) return;
    remainingSec -= 1;
    if (remainingSec <= 0) {
        remainingSec = 0;
        completeSession();
        return;
    }
    syncDisplay();
}

function startTimer() {
    if (remainingSec <= 0) remainingSec = durationSec;
    running = true;
    stopTick();
    tickId = window.setInterval(tick, 1000);
    syncDisplay();
}

function pauseTimer() {
    running = false;
    stopTick();
    syncDisplay();
}

function resetTimer() {
    running = false;
    stopTick();
    remainingSec = durationSec;
    syncDisplay();
}

function setDurationMinutes(mins) {
    if (running) {
        showToast("Pause or reset before changing duration", "info");
        return;
    }
    durationSec = mins * 60;
    remainingSec = durationSec;
    saveDurationPref(mins);
    syncDisplay();
}

export function openFocusTimerWorkspace() {
    setPrimaryView("focus-timer");
    syncCardSelect();
    renderChecklist();
    syncDisplay();
    renderSessions();
    const ws = document.getElementById("focusTimerWorkspace");
    if (typeof lucide !== "undefined" && ws) lucide.createIcons({ node: ws });
}

/**
 * Open Focus Timer with a board card pinned, timer ready to start (does not auto-start).
 * @param {string | HTMLElement} cardOrTitle
 */
export function openFocusTimerForCard(cardOrTitle) {
    const card = cardOrTitle instanceof HTMLElement ? cardOrTitle : null;
    const title = card
        ? card.dataset.title || card.querySelector(".card-title-text")?.textContent?.trim() || ""
        : String(cardOrTitle || "").trim();

    if (card) {
        document.querySelectorAll(".board .card.kb-selected").forEach((el) => el.classList.remove("kb-selected"));
        card.classList.add("kb-selected");
    }

    pinnedCardTitle = title;
    if (!running) remainingSec = durationSec;
    openFocusTimerWorkspace();
    requestAnimationFrame(() => {
        document.getElementById("focusTimerStartBtn")?.focus();
    });
}

export function initFocusTimerWorkspace() {
    durationSec = loadDurationPref();
    remainingSec = durationSec;

    document.getElementById("focusTimerWorkspaceBtn")?.addEventListener("click", () => openFocusTimerWorkspace());
    document.getElementById("focusTimerStartBtn")?.addEventListener("click", startTimer);
    document.getElementById("focusTimerPauseBtn")?.addEventListener("click", pauseTimer);
    document.getElementById("focusTimerResetBtn")?.addEventListener("click", resetTimer);
    document.getElementById("focusTimerOpenMusicBtn")?.addEventListener("click", () => {
        void import("./music-player.js").then((m) => m.openMusicPlayer());
    });
    document.getElementById("focusTimerCardSelect")?.addEventListener("change", (e) => {
        pinnedCardTitle = e.target instanceof HTMLSelectElement ? e.target.value : "";
        renderChecklist();
        syncDisplay();
    });
    // Ticking here ticks the card's own checkbox, which saves it
    document.getElementById("focusTimerChecklist")?.addEventListener("change", (e) => {
        const idx = e.target.dataset.focusSubtask;
        const box = findBoardCardByTitle(pinnedCardTitle)?.querySelector(`.subtask input[data-subtask-idx="${idx}"]`);
        if (box && box.checked !== e.target.checked) box.click();
    });
    document.querySelectorAll("[data-focus-mins]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const n = Number(btn.getAttribute("data-focus-mins"));
            if (!Number.isFinite(n)) return;
            setDurationMinutes(n);
        });
    });

    const completeModal = document.getElementById("focusCompleteModal");
    document.getElementById("focusCompleteCloseX")?.addEventListener("click", closeFocusCompleteModal);
    document.getElementById("focusCompleteDismissBtn")?.addEventListener("click", closeFocusCompleteModal);
    completeModal?.addEventListener("click", (e) => {
        if (e.target === completeModal) closeFocusCompleteModal();
    });
    document.getElementById("focusCompleteMoveDoneBtn")?.addEventListener("click", () => {
        void moveCompletedCardToDone();
    });
    document.getElementById("focusCompleteQuickWinBtn")?.addEventListener("click", () => {
        void logCompletedCardQuickWin();
    });

    window.addEventListener("kanban:primary-view-changed", (e) => {
        if (e.detail?.view === "focus-timer") {
            syncCardSelect();
            renderChecklist();
            syncDisplay();
            renderSessions();
        }
    });

    syncDisplay();
    renderSessions();
}
