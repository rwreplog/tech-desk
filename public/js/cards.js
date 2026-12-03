import { showToast, showSaving, showSaved, dismissSaveIndicator, flashSuccess } from "./ui.js";
import { logActivity } from "./activity-log.js";
import { rerenderCardInPlace, animateCardMove } from "./card-dom.js";
import { renderCardHistory } from "./card-history.js";
import { loadStats, updateCardCounts } from "./stats.js";
import { recordCardDeleteUndo } from "./destructive-undo.js";
import { setModalPriorityValue, positionFloatingMenu, formatDisplayDate } from "./utils.js";
import { cardLinksForForm, collectCardLinkUrls, syncCardStatusBadges } from "./labels.js";
import { openSnoozeModal, syncCardSnoozeClass, refreshSnoozedBanner, updateColumnHeaderCounts } from "./snooze.js";
import { ensureBoardPrimaryView } from "./desk-files.js";
import { syncCardDomAfterStatusChange, finalizeCardMove } from "./board-card-sync.js";
import { syncSubtaskRingOnCard, setSubtaskDoneInDataset } from "./card-ui.js";
import { isDoingStatus } from "./utils.js";

function applyCardUpdate(card, updateData, result) {
    const column = card.closest(".column")?.dataset.column || "";
    if (!result?.card) return;
    const wasMinimized = card.classList.contains("minimized");
    rerenderCardInPlace(card, result.card, column);
    applyCardMinimizedUI(card, wasMinimized);
    syncCardSnoozeClass(card);
    refreshSnoozedBanner();
    updateColumnHeaderCounts();
    if (typeof lucide !== "undefined") lucide.createIcons({ node: card });
    if (column) syncCardDomAfterStatusChange(card, column);
    loadStats();
}

// --- Context Menu ---
const contextMenu = document.getElementById("contextMenu");
let contextMenuCard = null;

// --- Move Card (used by context menu) ---
async function moveCardTo(card, newStatus) {
    const title = card.dataset.title;
    const sourceContainer = card.closest(".cards");
    const oldStatus = sourceContainer?.dataset.status || "";
    const sourceColumn = card.closest(".column")?.dataset.column;
    const statusChanged = oldStatus !== newStatus;
    showSaving();

    try {
        const res = await fetch("/move", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: card.dataset.id, title, newStatus })
        });

        if (!res.ok) {
            showToast("Failed to move card", "error");
            dismissSaveIndicator();
            return;
        }
        const data = await res.json();

        // Archive is not a visible board column; server persists it but there is no .cards[data-status="Archive"].
        if (newStatus === "Archive") {
            if (cardToEdit === card) {
                editModal?.classList.remove("open");
                cardToEdit = null;
            }
            card.remove();
            if (sourceContainer && sourceContainer.querySelectorAll(".card").length === 0) {
                const icons = { "To Do": "sparkles", Doing: "rocket", Done: "party-popper" };
                const msgs = {
                    "To Do": "Add your first task!",
                    Doing: "Drag a task here to start",
                    Done: "Finished cards land here"
                };
                const emptyState = document.createElement("div");
                emptyState.className = "empty-state";
                const cta =
                    sourceColumn === "To Do"
                        ? `<button class="empty-cta-btn" onclick="document.getElementById('inlineAddBtn')?.click()"><i data-lucide="plus" class="icon-sm"></i> Add task</button>`
                        : "";
                emptyState.innerHTML = `<span class="empty-icon"><i data-lucide="${icons[isDoingStatus(sourceColumn) ? "Doing" : sourceColumn] || "clipboard"}" class="icon-xl"></i></span><span class="empty-text">${msgs[isDoingStatus(sourceColumn) ? "Doing" : sourceColumn] || "No items"}</span>${cta}`;
                sourceContainer.appendChild(emptyState);
            }
            if (typeof lucide !== "undefined") lucide.createIcons();
            if (statusChanged) logActivity("Moved card", title, `to ${newStatus}`);
            showToast(`Moved "${title}" to ${newStatus}`, "success");
            updateCardCounts();
            loadStats();
            import("./history-workspace.js").then((m) => m.loadArchive()).catch(() => {});
            showSaved();
            return;
        }

        const targetContainer = document.querySelector(`.cards[data-status="${newStatus}"]`);
        if (!targetContainer) {
            showToast("Failed to move card", "error");
            dismissSaveIndicator();
            return;
        }

        const destEmpty = targetContainer.querySelector(".empty-state");
        if (destEmpty) destEmpty.remove();

        animateCardMove(card, () => targetContainer.appendChild(card));
        finalizeCardMove(card, newStatus, data);
        syncCardMinimizedForStatus(card, newStatus);

        if (sourceContainer.querySelectorAll(".card").length === 0) {
            const icons = { "To Do": "sparkles", Doing: "rocket", Done: "party-popper" };
            const msgs = {
                "To Do": "Add your first task!",
                Doing: "Drag a task here to start",
                Done: "Finished cards land here"
            };
            const emptyState = document.createElement("div");
            emptyState.className = "empty-state";
            const cta =
                sourceColumn === "To Do"
                    ? `<button class="empty-cta-btn" onclick="document.getElementById('inlineAddBtn')?.click()"><i data-lucide="plus" class="icon-sm"></i> Add task</button>`
                    : "";
            emptyState.innerHTML = `<span class="empty-icon"><i data-lucide="${icons[isDoingStatus(sourceColumn) ? "Doing" : sourceColumn] || "clipboard"}" class="icon-xl"></i></span><span class="empty-text">${msgs[isDoingStatus(sourceColumn) ? "Doing" : sourceColumn] || "No items"}</span>${cta}`;
            sourceContainer.appendChild(emptyState);
        }

        let completedEl = card.querySelector(".completed-date");
        if (data.completedAt) {
            if (!completedEl) {
                completedEl = document.createElement("div");
                completedEl.className = "card-date completed-date";
            }
            completedEl.innerHTML = `<i data-lucide="check-circle" class="icon-sm"></i> ${formatDisplayDate(data.completedAt)}`;
            const content = card.querySelector(".card-content");
            let strip = card.querySelector(".card-meta-strip");
            if (!strip && content) {
                strip = document.createElement("div");
                strip.className = "card-meta-strip";
                content.appendChild(strip);
            }
            if (strip && !strip.contains(completedEl)) strip.appendChild(completedEl);
            if (oldStatus !== "Done" && newStatus === "Done") {
                flashSuccess(card);
                logActivity("Completed task", title);
            }
        } else if (completedEl) {
            completedEl.remove();
        }

        if (typeof lucide !== "undefined") lucide.createIcons();
        if (statusChanged) {
            logActivity("Moved card", title, `to ${newStatus}`);
            showToast(`Moved "${title}" to ${newStatus}`, "success");
        }
        updateCardCounts();
        loadStats();
        showSaved();
    } catch (error) {
        showToast("Failed to move card", "error");
        dismissSaveIndicator();
    }
}

// --- Pin ---
/** Pinned cards first, then cards planned for today; otherwise keep the current order. */
function sortColumnCards(container) {
    if (!container) return;
    const rank = (c) => (c.dataset.pinned === "1" ? 2 : 0) + (c.dataset.today === "1" ? 1 : 0);
    const cards = Array.from(container.querySelectorAll(":scope > .card"));
    cards
        .map((c, i) => ({ c, i, r: rank(c) }))
        .sort((a, b) => b.r - a.r || a.i - b.i)
        .forEach(({ c }) => container.appendChild(c));
}

/** Plan a card for today (or remove it): it moves up its column and shows on Review → Today. */
export async function toggleToday(card) {
    if (!card) return;
    const next = card.dataset.today !== "1";
    showSaving();
    try {
        const res = await fetch("/today", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: card.dataset.id, title: card.dataset.title, today: next })
        });
        if (!res.ok) throw new Error("today failed");
        const result = await res.json();
        const container = card.closest(".cards");
        animateCardMove(card, () => {
            applyCardUpdate(card, {}, result);
            sortColumnCards(container);
        });
        void import("./stats.js").then((m) => {
            m.updateFilterCounts?.();
            m.applyFilters?.();
        });
        showSaved();
        showToast(next ? "Planned for today" : "Removed from today", "success");
    } catch (error) {
        console.error("Failed to update today:", error);
        dismissSaveIndicator();
        showToast("Could not update the card", "error");
    }
}

async function togglePin(card) {
    const title = card.dataset.title;
    const isPinned = card.dataset.pinned === "1";
    const newPinned = !isPinned;

    showSaving();
    try {
        const res = await fetch("/pin", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: card.dataset.id, title, pinned: newPinned })
        });
        if (!res.ok) throw new Error("pin failed");

        card.dataset.pinned = newPinned ? "1" : "";
        card.classList.toggle("pinned", newPinned);

        const pinBtn = card.querySelector(".pin-btn");
        if (pinBtn) {
            pinBtn.title = newPinned ? "Unpin" : "Pin to top";
        }

        const cardsContainer = card.closest(".cards");
        const cards = Array.from(cardsContainer.querySelectorAll(".card"));
        cards.sort((a, b) => {
            const aPinned = a.dataset.pinned === "1";
            const bPinned = b.dataset.pinned === "1";
            if (aPinned && !bPinned) return -1;
            if (!aPinned && bPinned) return 1;
            return 0;
        });
        cards.forEach((c) => cardsContainer.appendChild(c));

        syncCardStatusBadges(card);
        if (typeof lucide !== "undefined") lucide.createIcons();
        showSaved();
        showToast(newPinned ? "Card pinned" : "Card unpinned", "success");
    } catch (error) {
        console.error("Failed to pin card:", error);
        dismissSaveIndicator();
        showToast("Failed to pin card", "error");
    }
}

// --- Minimize / collapse all ---
const BOARD_COLLAPSE_ALL_KEY = "boardCollapseAll";

function isDoneColumnCard(card) {
    return Boolean(card.closest('.cards[data-status="Done"]'));
}

function shouldCardBeMinimized(card) {
    if (localStorage.getItem(BOARD_COLLAPSE_ALL_KEY) === "true") return true;
    const title = card.dataset.title;
    if (!title) return isDoneColumnCard(card);
    const stored = localStorage.getItem(`card_minimized_${title}`);
    if (stored === "true") return true;
    if (stored === "false") return false;
    return isDoneColumnCard(card);
}

function applyCardMinimizedUI(card, minimized) {
    const minimizeBtn = card.querySelector(".minimize-btn");
    if (minimized) {
        card.classList.add("minimized");
        if (minimizeBtn) {
            minimizeBtn.textContent = "+";
            minimizeBtn.title = "Maximize";
        }
    } else {
        card.classList.remove("minimized");
        if (minimizeBtn) {
            minimizeBtn.textContent = "−";
            minimizeBtn.title = "Minimize";
        }
    }
    syncCardStatusBadges(card);
}

export function syncCollapseAllButton() {
    const btn = document.getElementById("viewCompact");
    if (!btn) return;
    const active = localStorage.getItem(BOARD_COLLAPSE_ALL_KEY) === "true";
    btn.classList.toggle("active", active);
    btn.title = active ? "Expand all cards" : "Collapse all cards";
}

function clearAllPerCardMinimizedKeys() {
    Object.keys(localStorage)
        .filter((k) => k.startsWith("card_minimized_"))
        .forEach((k) => localStorage.removeItem(k));
}

/** Collapse or expand every card; clears per-card minimized keys so state stays consistent. */
export function setBoardCollapseAll(collapsed) {
    document.querySelectorAll(".card").forEach((card) => applyCardMinimizedUI(card, collapsed));
    clearAllPerCardMinimizedKeys();
    if (collapsed) {
        localStorage.setItem(BOARD_COLLAPSE_ALL_KEY, "true");
    } else {
        localStorage.removeItem(BOARD_COLLAPSE_ALL_KEY);
    }
    syncCollapseAllButton();
}

function toggleMinimize(card) {
    localStorage.removeItem(BOARD_COLLAPSE_ALL_KEY);
    const title = card.dataset.title;
    const isMinimized = card.classList.contains("minimized");

    if (isMinimized) {
        applyCardMinimizedUI(card, false);
        localStorage.setItem(`card_minimized_${title}`, "false");
    } else {
        applyCardMinimizedUI(card, true);
        localStorage.setItem(`card_minimized_${title}`, "true");
    }
    syncCollapseAllButton();
}

export function restoreMinimizedState(card) {
    applyCardMinimizedUI(card, shouldCardBeMinimized(card));
}

function initBoardCollapseMode() {
    if (localStorage.getItem(BOARD_COLLAPSE_ALL_KEY) === "true") {
        document.querySelectorAll(".card").forEach((card) => applyCardMinimizedUI(card, true));
        syncCollapseAllButton();
    } else {
        document.querySelectorAll(".card").forEach((card) => restoreMinimizedState(card));
    }
}

/** After inserting a new card DOM node */
export function applyInitialMinimizedForCard(card) {
    applyCardMinimizedUI(card, shouldCardBeMinimized(card));
}

/** Collapse Done cards when moved; expand when moved out (unless collapse-all). */
export function syncCardMinimizedForStatus(card, newStatus) {
    const title = card.dataset.title;
    if (newStatus === "Done") {
        if (title) localStorage.removeItem(`card_minimized_${title}`);
        applyCardMinimizedUI(card, true);
        return;
    }
    if (title) localStorage.removeItem(`card_minimized_${title}`);
    applyCardMinimizedUI(card, localStorage.getItem(BOARD_COLLAPSE_ALL_KEY) === "true");
}

// --- Blocker ---
async function toggleBlocker(card) {
    const title = card.dataset.title;
    const isBlocker = card.dataset.blocker === "1";
    const newBlocker = !isBlocker;

    showSaving();
    try {
        const res = await fetch("/blocker", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: card.dataset.id, title, isBlocker: newBlocker })
        });
        if (!res.ok) throw new Error("blocker failed");

        card.dataset.blocker = newBlocker ? "1" : "";
        card.classList.toggle("blocker", newBlocker);

        const blockerBtn = card.querySelector(".blocker-btn");
        if (blockerBtn) {
            blockerBtn.title = newBlocker ? "Remove blocker" : "Mark as blocker";
        }

        syncCardStatusBadges(card);
        logActivity(newBlocker ? "Marked as blocker" : "Removed blocker", title);
        showSaved();
        showToast(newBlocker ? "Marked as blocker" : "Blocker removed", "success");
    } catch (error) {
        console.error("Failed to toggle blocker:", error);
        dismissSaveIndicator();
        showToast("Failed to toggle blocker", "error");
    }
}

// --- Parked (pauses "days in column" aging) ---
async function toggleParked(card) {
    const title = card.dataset.title;
    const isParked = card.dataset.parked === "1";
    const newParked = !isParked;

    showSaving();
    try {
        const res = await fetch("/parked", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: card.dataset.id, title, isParked: newParked })
        });
        if (!res.ok) throw new Error("parked failed");
        const data = await res.json();

        card.dataset.parked = data.isParked ? "1" : "";
        card.dataset.parkedAt = data.parkedAt || "";
        card.dataset.parkedMsAccum = String(data.parkedMsAccum ?? 0);
        card.classList.toggle("parked", Boolean(data.isParked));

        const col = card.closest(".column")?.dataset.column || "";
        if (col) syncCardDomAfterStatusChange(card, col);

        syncCardStatusBadges(card);
        logActivity(newParked ? "Marked as parked" : "Removed parked", title);
        showSaved();
        showToast(newParked ? "Marked as parked — days in column paused" : "Parked removed — aging resumes", "success");
    } catch (error) {
        console.error("Failed to toggle parked:", error);
        dismissSaveIndicator();
        showToast("Failed to toggle parked", "error");
    }
}

// --- Edit Modal ---
const editModal = document.getElementById("editModal");
const editForm = document.getElementById("editForm");
const editCancel = document.getElementById("editCancel");
let cardToEdit = null;

/** Expand edit sections that already have data so users see what is set. */
function syncEditModalAccordionState(card) {
    const detailsList = editForm?.querySelectorAll("details.edit-form-section");
    if (!detailsList || detailsList.length < 4) return;
    const dTask = detailsList[0];
    const dChecklist = detailsList[1];
    const dLinks = detailsList[2];
    const dNotes = detailsList[3];

    dTask.setAttribute("open", "");

    const subtasksHasLines = (card.dataset.subtasks || "").split("|").some((s) => {
        const parts = s.split(":");
        const text = parts.length > 1 ? parts.slice(1).join(":") : "";
        return text.trim().length > 0;
    });
    const hasLabels = (card.dataset.labels || "").trim().length > 0;
    if (subtasksHasLines || hasLabels) dChecklist.setAttribute("open", "");
    else dChecklist.removeAttribute("open");

    const hasLinks = collectCardLinkUrls(card.dataset.links).length > 0;
    if (hasLinks) dLinks.setAttribute("open", "");
    else dLinks.removeAttribute("open");

    const hasNotes = (card.dataset.notes || "").trim().length > 0;
    if (hasNotes) dNotes.setAttribute("open", "");
    else dNotes.removeAttribute("open");
}

/** The recurring rule whose latest card is `cardId`, if any (Repeat in the edit dialog). */
async function findRepeatRule(cardId) {
    if (!cardId) return null;
    try {
        const { rules } = await (await fetch("/recurring-cards", { cache: "no-store" })).json();
        return rules.find((r) => String(r.lastCardId) === String(cardId)) || null;
    } catch {
        return null;
    }
}

async function loadEditRepeat(cardId) {
    const sel = document.getElementById("editCardRepeat");
    if (!sel) return;
    sel.value = "";
    delete sel.dataset.ruleId;
    sel.dataset.loadedFor = String(cardId || "");
    const rule = await findRepeatRule(cardId);
    if (sel.dataset.loadedFor !== String(cardId || "")) return; // another card was opened meanwhile
    if (rule) {
        sel.value = rule.schedule;
        sel.dataset.ruleId = String(rule.id);
    }
}

/** Creates, changes or removes the card's recurring rule to match the Repeat select. */
async function saveEditRepeat(cardId, fields) {
    const sel = document.getElementById("editCardRepeat");
    if (!sel || !cardId) return;
    const schedule = sel.value;
    const ruleId = sel.dataset.ruleId;
    const anchor = fields.dueDate ? new Date(`${fields.dueDate}T00:00:00`) : new Date();
    const body = {
        title: fields.title,
        description: fields.description,
        priority: fields.priority,
        labels: fields.labels,
        schedule,
        weekday: anchor.getDay(),
        monthDay: anchor.getDate()
    };
    const post = (url, data) =>
        fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: data ? JSON.stringify(data) : undefined
        });
    if (!schedule && ruleId) await post(`/recurring-cards/${ruleId}/delete`);
    else if (schedule && ruleId) await post(`/recurring-cards/${ruleId}/update`, body);
    else if (schedule) await post("/recurring-cards", { ...body, fromCardId: Number(cardId) });
}

/** Notes that link to this card (typed with [[ in the Notebook); hidden when there are none. */
async function renderLinkedNotes(cardId) {
    const wrap = document.getElementById("editLinkedNotes");
    const list = document.getElementById("editLinkedNotesList");
    if (!wrap || !list) return;
    wrap.hidden = true;
    list.innerHTML = "";
    try {
        const { notes = [] } = await (
            await fetch(`/card-mentions?id=${encodeURIComponent(cardId)}`, { cache: "no-store" })
        ).json();
        if (!notes.length || cardToEdit?.dataset.id !== String(cardId)) return;
        list.innerHTML = notes
            .map(
                (n) =>
                    `<button type="button" class="edit-linked-note" data-note-id="${n.id}">${escapeLinkedNoteHtml(n.title)}</button>`
            )
            .join("");
        wrap.hidden = false;
    } catch {
        /* optional */
    }
}

function escapeLinkedNoteHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function openEditModal(card) {
    cardToEdit = card;
    if (editModal) editModal._returnFocusTo = card; // focus goes back to the card on close
    void loadEditRepeat(card?.dataset?.id);

    editForm.querySelector('[name="cardId"]').value = cardToEdit.dataset.id || "";
    editForm.querySelector('[name="originalTitle"]').value = cardToEdit.dataset.title;
    editForm.querySelector('[name="title"]').value = cardToEdit.dataset.title;
    editForm.querySelector('[name="description"]').value = cardToEdit.dataset.description;
    setModalPriorityValue(document.getElementById("editCardPriority"), cardToEdit.dataset.priority || "Medium");
    editForm.querySelector('[name="dueDate"]').value = cardToEdit.dataset.dueDate || "";
    editForm.querySelector('[name="notes"]').value = cardToEdit.dataset.notes || "";
    editForm.querySelector('[name="links"]').value = cardLinksForForm(cardToEdit.dataset.links);

    const currentLabels = (cardToEdit.dataset.labels || "").split(",").filter((l) => l.trim());
    const editPicker = document.getElementById("editLabelPicker");
    editPicker?.querySelectorAll(".label-chip").forEach((chip) => {
        chip.classList.toggle("selected", currentLabels.includes(chip.dataset.label));
    });
    const editLabelsInput = document.getElementById("editLabelsInput");
    if (editLabelsInput) editLabelsInput.value = currentLabels.join(",");

    const subtasksStored = cardToEdit.dataset.subtasks || "";
    const subtasksText = subtasksStored
        .split("|")
        .map((s) => {
            const parts = s.split(":");
            return parts.length > 1 ? parts.slice(1).join(":") : "";
        })
        .filter((s) => s)
        .join("\n");
    editForm.querySelector('[name="subtasks"]').value = subtasksText;

    const snoozeEl = document.getElementById("editSnoozeUntil");
    if (snoozeEl) snoozeEl.value = cardToEdit.dataset.snoozeUntil || "";

    syncEditModalAccordionState(cardToEdit);

    void renderLinkedNotes(cardToEdit.dataset.id);

    // History loads when its section is open (now, or when the user expands it)
    const historySection = document.getElementById("editSectionHistory");
    const historyList = document.getElementById("editCardHistory");
    if (historyList) historyList.innerHTML = "";
    if (historySection?.open) void renderCardHistory(cardToEdit.dataset.id, historyList);
    if (historySection && !historySection.dataset.wired) {
        historySection.dataset.wired = "1";
        historySection.addEventListener("toggle", () => {
            if (historySection.open && cardToEdit) void renderCardHistory(cardToEdit.dataset.id, historyList);
        });
    }

    editModal.classList.add("open");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: editModal });
    requestAnimationFrame(() => {
        document.getElementById("editCardTitle")?.focus();
    });
}

// --- Delete Modal ---
const deleteModal = document.getElementById("deleteModal");
const deleteCardTitle = document.getElementById("deleteCardTitle");
const deleteCancel = document.getElementById("deleteCancel");
const deleteConfirm = document.getElementById("deleteConfirm");
let cardToDelete = null;

export function openDeleteModal(card) {
    cardToDelete = card;
    deleteCardTitle.textContent = cardToDelete.dataset.title;
    deleteModal.classList.add("open");
}

function initLabelPickers() {
    document.querySelectorAll(".label-picker").forEach((picker) => {
        picker.addEventListener("click", (e) => {
            const chip = e.target.closest(".label-chip");
            if (!chip) return;
            chip.classList.toggle("selected");
            const input = picker.parentElement.querySelector('input[name="labels"]');
            if (input) {
                const selected = Array.from(picker.querySelectorAll(".label-chip.selected")).map((c) => c.dataset.label);
                input.value = selected.join(",");
            }
        });
    });
}

export function initCards() {
    initLabelPickers();

    // Track drag state so clicks after drag don't open the edit modal
    let justDragged = false;
    document.addEventListener("mousedown", () => {
        justDragged = false;
    });
    document.addEventListener("mousemove", (e) => {
        if (e.buttons === 1) justDragged = true;
    });

    // Card click → edit modal (no read-only preview step)
    document.addEventListener("click", (e) => {
        if (justDragged) return;
        const card = e.target.closest(".card");
        if (!card) return;
        if (
            e.target.closest("button") ||
            e.target.closest("input") ||
            e.target.closest("a") ||
            e.target.closest(".inline-title-input") ||
            e.target.closest(".move-btn") ||
            e.target.closest(".subtasks")
        )
            return;
        openEditModal(card);
    });

    // Context menu
    document.addEventListener("contextmenu", (e) => {
        const card = e.target.closest(".card");
        if (!card) {
            contextMenu?.classList.remove("visible");
            return;
        }

        e.preventDefault();
        contextMenuCard = card;

        if (contextMenu) {
            const isPinned = card.dataset.pinned === "1";
            const pinItem = contextMenu.querySelector('[data-action="pin"]');
            if (pinItem)
                pinItem.innerHTML = isPinned
                    ? '<i data-lucide="pin-off" class="icon-sm"></i> Unpin'
                    : '<i data-lucide="pin" class="icon-sm"></i> Pin to Top';

            const todayItem = contextMenu.querySelector('[data-action="today"]');
            if (todayItem) {
                const planned = card.dataset.today === "1";
                todayItem.hidden = !!card.closest('.cards[data-kind="done"]');
                todayItem.innerHTML = planned
                    ? '<i data-lucide="sun-dim" class="icon-sm"></i> Remove from today'
                    : '<i data-lucide="sun" class="icon-sm"></i> Plan for today';
            }

            const isBlocker = card.dataset.blocker === "1";
            const blockerItem = contextMenu.querySelector('[data-action="blocker"]');
            if (blockerItem)
                blockerItem.innerHTML = isBlocker
                    ? '<i data-lucide="check" class="icon-sm"></i> Remove Blocker'
                    : '<i data-lucide="construction" class="icon-sm"></i> Mark as Blocker';

            const isParked = card.dataset.parked === "1";
            const parkedItem = contextMenu.querySelector('[data-action="parked"]');
            if (parkedItem)
                parkedItem.innerHTML = isParked
                    ? '<i data-lucide="check" class="icon-sm"></i> Remove Parked'
                    : '<i data-lucide="pause-circle" class="icon-sm"></i> Mark as Parked';

            const isMinimized = card.classList.contains("minimized");
            const minimizeItem = contextMenu.querySelector('[data-action="minimize"]');
            if (minimizeItem)
                minimizeItem.innerHTML = isMinimized
                    ? '<i data-lucide="maximize-2" class="icon-sm"></i> Maximize'
                    : '<i data-lucide="minus" class="icon-sm"></i> Minimize';

            const focusItem = contextMenu.querySelector('[data-action="focus-timer"]');
            if (focusItem) {
                const inDoing = card.closest('.cards[data-kind="doing"]');
                focusItem.hidden = !inDoing;
            }

            contextMenu.classList.add("visible");
            if (typeof lucide !== "undefined") lucide.createIcons({ node: contextMenu });
            positionFloatingMenu(contextMenu, e.clientX, e.clientY);
        }
    });

    document.addEventListener("click", (e) => {
        if (!contextMenu?.contains(e.target)) {
            contextMenu?.classList.remove("visible");
        }
    });

    contextMenu?.addEventListener("click", async (e) => {
        const item = e.target.closest("[data-action]");
        const action = item?.dataset?.action;
        if (!action || !contextMenuCard) return;

        const card = contextMenuCard;
        contextMenu.classList.remove("visible");
        contextMenuCard = null;

        switch (action) {
            case "edit":
                openEditModal(card);
                break;
            case "focus-timer":
                if (card.closest('.cards[data-kind="doing"]')) {
                    void import("./focus-timer-workspace.js").then((m) => m.openFocusTimerForCard(card));
                }
                break;
            case "minimize":
                toggleMinimize(card);
                break;
            case "pin":
                togglePin(card);
                break;
            case "today":
                void toggleToday(card);
                break;
            case "blocker":
                toggleBlocker(card);
                break;
            case "parked":
                toggleParked(card);
                break;
            case "snooze":
                openSnoozeModal(card);
                break;
            case "delete":
                openDeleteModal(card);
                break;
            case "move": {
                const target = e.target.closest("[data-move-to]")?.dataset.moveTo;
                if (target && target !== card.closest(".cards")?.dataset.status) await moveCardTo(card, target);
                break;
            }
            case "archive":
                await moveCardTo(card, "Archive");
                break;
        }
    });

    // Double-click to inline-edit title; Alt+double-click opens full edit modal
    document.addEventListener("dblclick", (e) => {
        const card = e.target.closest(".card");
        if (
            !card ||
            e.target.closest("button") ||
            e.target.closest("input") ||
            e.target.closest("a") ||
            e.target.closest(".inline-title-input") ||
            e.target.closest(".subtasks")
        )
            return;

        if (e.altKey) {
            openEditModal(card);
            return;
        }

        const titleEl = card.querySelector(".card-title-text") || card.querySelector(".card-header strong");
        if (!titleEl || titleEl.querySelector(".inline-title-input")) return;

        const original = card.dataset.title;
        const input = document.createElement("input");
        input.type = "text";
        input.className = "inline-title-input";
        input.value = original;

        titleEl.textContent = "";
        titleEl.appendChild(input);
        input.focus();
        input.select();

        const commit = async () => {
            const newTitle = input.value.trim();
            if (!newTitle || newTitle === original) {
                titleEl.textContent = original;
                return;
            }
            showSaving();
            try {
                const res = await fetch("/update", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id: card.dataset.id, originalTitle: original, title: newTitle })
                });
                if (res.ok) {
                    card.dataset.title = newTitle;
                    titleEl.textContent = newTitle;
                    showSaved();
                    showToast(`Renamed to "${newTitle}"`, "success");
                    logActivity("Renamed card", original, `→ ${newTitle}`);
                } else {
                    titleEl.textContent = original;
                    dismissSaveIndicator();
                    showToast("Failed to rename", "error");
                }
            } catch {
                titleEl.textContent = original;
                dismissSaveIndicator();
                showToast("Failed to rename", "error");
            }
        };

        input.addEventListener("blur", commit, { once: true });
        input.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter") {
                ev.preventDefault();
                input.blur();
            }
            if (ev.key === "Escape") {
                input.value = original;
                input.blur();
            }
        });
    });

    // Edit card → Linked notes: open the note
    document.getElementById("editLinkedNotesList")?.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-note-id]");
        if (!btn) return;
        editModal?.classList.remove("open");
        cardToEdit = null;
        void import("./desk-files.js").then((m) => m.openDeskFileById(Number(btn.dataset.noteId)));
    });

    // Sun button: plan for today
    document.addEventListener("click", (e) => {
        const btn = e.target.closest?.(".board .card .today-btn");
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        void toggleToday(btn.closest(".card"));
    });

    // Pin button clicks
    document.addEventListener("click", async (e) => {
        if (!e.target.classList.contains("pin-btn")) return;
        togglePin(e.target.closest(".card"));
    });

    // Blocker button clicks
    document.addEventListener("click", async (e) => {
        if (!e.target.classList.contains("blocker-btn")) return;
        toggleBlocker(e.target.closest(".card"));
    });

    // Minimize button clicks
    document.addEventListener("click", (e) => {
        if (!e.target.classList.contains("minimize-btn")) return;
        toggleMinimize(e.target.closest(".card"));
    });

    // Focus timer button — pin card and open Focus Timer ready to start (Doing only)
    document.addEventListener("click", (e) => {
        const btn = e.target.closest(".focus-timer-btn");
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        const card = btn.closest(".card");
        if (!card?.closest('.cards[data-kind="doing"]')) return;
        void import("./focus-timer-workspace.js").then((m) => m.openFocusTimerForCard(card));
    });

    document.getElementById("viewCompact")?.addEventListener("click", () => {
        void (async () => {
            await ensureBoardPrimaryView();
            const collapsed = localStorage.getItem(BOARD_COLLAPSE_ALL_KEY) === "true";
            setBoardCollapseAll(!collapsed);
        })();
    });

    document.addEventListener("kanban:expand-all-cards", () => {
        setBoardCollapseAll(false);
    });

    initBoardCollapseMode();

    // Edit button clicks
    document.addEventListener("click", (e) => {
        if (!e.target.classList.contains("edit-btn")) return;
        openEditModal(e.target.closest(".card"));
    });

    // Delete button clicks
    document.addEventListener("click", (e) => {
        if (!e.target.classList.contains("delete-btn")) return;
        openDeleteModal(e.target.closest(".card"));
    });

    // Edit modal
    editCancel.addEventListener("click", () => {
        editModal.classList.remove("open");
        cardToEdit = null;
    });

    editForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!cardToEdit) return;

        const formData = new FormData(editForm);
        const linksRaw = formData.get("links") ? formData.get("links").trim() : "";
        const linksNorm = linksRaw
            ? linksRaw
                  .split("\n")
                  .map((l) => l.trim())
                  .filter(Boolean)
                  .join("|")
            : "";
        const updateData = {
            id: formData.get("cardId") || undefined,
            originalTitle: formData.get("originalTitle"),
            title: formData.get("title").trim(),
            description: formData.get("description").trim(),
            priority: formData.get("priority"),
            dueDate: formData.get("dueDate"),
            ahaLink: "",
            notes: formData.get("notes").trim(),
            subtasks: formData.get("subtasks") ? formData.get("subtasks").trim() : "",
            labels: formData.get("labels") || "",
            links: linksNorm,
            snoozeUntil: formData.get("snoozeUntil") || ""
        };

        showSaving();
        try {
            const res = await fetch("/update", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(updateData)
            });

            if (res.ok) {
                const result = await res.json();
                try {
                    await saveEditRepeat(updateData.id, updateData);
                } catch {
                    showToast("Saved, but the Repeat setting could not be updated", "warning");
                }
                applyCardUpdate(cardToEdit, updateData, result);
                showSaved();
                showToast("Card updated", "success");
                editModal.classList.remove("open");
                cardToEdit = null;
            } else {
                dismissSaveIndicator();
                showToast("Failed to save", "error");
            }
        } catch {
            dismissSaveIndicator();
            showToast("Failed to save", "error");
        }
    });

    // Delete modal
    deleteCancel.addEventListener("click", () => {
        deleteModal.classList.remove("open");
        cardToDelete = null;
    });

    deleteModal.addEventListener("click", (e) => {
        if (e.target === deleteModal) {
            deleteModal.classList.remove("open");
            cardToDelete = null;
        }
    });

    deleteConfirm.addEventListener("click", async () => {
        if (!cardToDelete) return;

        const title = cardToDelete.dataset.title;
        const cardId = cardToDelete.dataset.id;
        const cardsContainer = cardToDelete.closest(".cards");
        const columnStatus = cardsContainer.dataset.status;

        showSaving();
        let res;
        try {
            res = await fetch("/delete", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: cardId, title })
            });
        } catch {
            dismissSaveIndicator();
            showToast("Failed to delete card", "error");
            return;
        }

        if (res.ok) {
            logActivity("Deleted card", title);
            recordCardDeleteUndo({ title, status: columnStatus, dataset: cardToDelete.dataset });

            cardToDelete.remove();

            const remainingCards = cardsContainer.querySelectorAll(".card");
            if (remainingCards.length === 0) {
                const icons = { "To Do": "sparkles", Doing: "rocket", Done: "party-popper" };
                const messages = {
                    "To Do": "Add your first task!",
                    Doing: "Drag a task here to start",
                    Done: "Finished cards land here"
                };
                const emptyState = document.createElement("div");
                emptyState.className = "empty-state";
                const cta =
                    columnStatus === "To Do"
                        ? `<button class="empty-cta-btn" onclick="document.getElementById('inlineAddBtn')?.click()"><i data-lucide="plus" class="icon-sm"></i> Add task</button>`
                        : "";
                emptyState.innerHTML = `
                    <span class="empty-icon"><i data-lucide="${icons[isDoingStatus(columnStatus) ? "Doing" : columnStatus] || "clipboard"}" class="icon-xl"></i></span>
                    <span class="empty-text">${messages[columnStatus] || "No items"}</span>
                    ${cta}
                `;
                cardsContainer.appendChild(emptyState);
                if (typeof lucide !== "undefined") lucide.createIcons();
            }

            updateCardCounts();
            loadStats();
            showSaved();
        } else {
            dismissSaveIndicator();
            showToast("Failed to delete card", "error");
        }

        deleteModal.classList.remove("open");
        cardToDelete = null;
    });

    // Subtask checkboxes
    document.addEventListener("change", async (e) => {
        if (!e.target.matches('.subtask input[type="checkbox"]')) return;

        const card = e.target.closest(".card");
        const title = card.dataset.title;
        const subtaskIndex = parseInt(e.target.dataset.subtaskIdx);
        const completed = e.target.checked;

        await fetch("/subtask", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: card.dataset.id, title, subtaskIndex, completed })
        });

        const subtaskDiv = e.target.closest(".subtask");
        subtaskDiv.classList.toggle("completed", completed);
        setSubtaskDoneInDataset(card, subtaskIndex, completed);

        const subtasks = card.querySelectorAll(".subtask:not(.subtask-progress)");
        const completedCount = card.querySelectorAll(".subtask.completed").length;
        const progressEl = card.querySelector(".subtask-progress");
        if (progressEl) {
            progressEl.textContent = `✓ ${completedCount}/${subtasks.length} complete`;
        }
        syncSubtaskRingOnCard(card);
    });

    document.querySelectorAll(".board .card").forEach((card) => syncCardStatusBadges(card));
}
