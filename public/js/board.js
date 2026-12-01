import { showToast, showSaving, showSaved, dismissSaveIndicator, flashSuccess } from './ui.js';
import { logActivity, addXP } from './gamification.js';
import { celebrateTaskComplete } from './completion-celebrations.js';
import { templates, updateTemplateSelect, renderTemplateList } from './templates.js';
import { loadStats, updateCardCounts } from './stats.js';
import { recordMoveUndo } from './destructive-undo.js';
import { applyInitialMinimizedForCard, syncCardMinimizedForStatus } from './cards.js';
import { syncCardDomAfterStatusChange, CARD_DRAG_HANDLE_HTML, finalizeCardMove } from './board-card-sync.js';
import { parseMarkdown, priorityBadgeHtml, setModalPriorityValue, formatDisplayDate } from './utils.js';
import { buildCardLabelsHtml, buildCardSignalsBlockHtml, buildCardLinksHtml, collectCardLinkUrls, cardHasNotes } from './labels.js';
import { emptyStateHtml } from './board-move-dom.js';
import { syncSubtaskRingOnCard } from './card-ui.js';
import { buildSubtasksBlockHtml, parseSubtaskListFromStored } from './subtasks-inline.js';

const addModal = document.getElementById("addModal");
const addForm = document.getElementById("addForm");
const addCancel = document.getElementById("addCancel");
const addTemplateSelect = document.getElementById("addTemplateSelect");
const columnOrder = ["To Do", "Doing", "Done"];
const TODAYS_TODO_TITLE = "Today's TODO";

function clearDragDropUi() {
    document.body.classList.remove("kanban-dragging");
    document.querySelectorAll(".column").forEach((col) => {
        col.classList.remove("column--drop-ready", "column--drop-target");
    });
    document.querySelectorAll(".cards").forEach((list) => {
        list.classList.remove("cards--drop-active");
    });
    document.dispatchEvent(new CustomEvent("kanban-drag-end"));
}

function wireEmptyStateNode(emptyState) {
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

function appendEmptyState(container, status) {
    const emptyState = document.createElement("div");
    emptyState.className = "empty-state";
    emptyState.innerHTML = emptyStateHtml(status);
    container.appendChild(emptyState);
    wireEmptyStateNode(emptyState);
    if (typeof lucide !== "undefined") lucide.createIcons({ node: emptyState });
}

export function openForm() {
    addModal.classList.add("open");
    document.body.style.overflow = "hidden";
    updateTemplateSelect();
    if (typeof lucide !== "undefined") lucide.createIcons({ node: addModal });
    setModalPriorityValue(document.getElementById("addCardPriority"), addForm.querySelector('input[name="priority"]')?.value || "Medium");
    setTimeout(() => addForm.querySelector('input[name="title"]')?.focus(), 100);
}

export function closeForm() {
    addModal.classList.remove("open");
    document.body.style.overflow = "";
    addForm.reset();
    setModalPriorityValue(document.getElementById("addCardPriority"), "Medium");
    document.querySelectorAll('#addLabelPicker .label-chip').forEach(c => c.classList.remove('selected'));
}

function normalizeLinksField(links) {
    return collectCardLinkUrls(links).join("|");
}

/**
 * Mount a card element in the board DOM from API response data.
 * @returns {HTMLElement|null}
 */
function mountCardOnBoard(fields, apiData, options = {}) {
    const {
        title,
        description = "",
        priority = "Medium",
        dueDate = "",
        notes = "",
        subtasks = "",
        labels = "",
        links = "",
        status = "To Do",
        pinned = false
    } = fields;
    const { scrollToCard = true, quiet = false } = options;

    const trimmedTitle = (title || "").trim();
    if (!trimmedTitle) return null;

    const linksNorm = normalizeLinksField(links);
    const priorityBadge = priorityBadgeHtml(priority);
    const dueDateHtml = dueDate
        ? `<div class="due-date on-track">Due ${new Date(dueDate + "T00:00:00").toLocaleDateString()}</div>`
        : "";
    const labelsHtml = buildCardLabelsHtml(labels);
    const cardLinksHtml = buildCardLinksHtml(linksNorm);

    let subtasksHtml = "";
    if (status !== "Done") {
        const subtaskList = parseSubtaskListFromStored(apiData.subtasks || subtasks || "");
        subtasksHtml = buildSubtasksBlockHtml(subtaskList);
    }

    const hasAttachments = Boolean((labelsHtml && labelsHtml.length) || cardLinksHtml);
    const descTrim = description.trim();
    const signalsBlock = buildCardSignalsBlockHtml({ hasNotes: cardHasNotes(notes), isPinned: pinned });
    const metaParts = [];
    if (signalsBlock) metaParts.push(signalsBlock);
    if (dueDateHtml) metaParts.push(dueDateHtml);
    metaParts.push(
        `<div class="card-date"><i data-lucide="calendar-plus" class="icon-sm"></i> ${new Date(apiData.createdAt).toLocaleDateString()}</div>`
    );
    const metaStripHtml = `<div class="card-meta-strip">${metaParts.join("")}</div>`;

    const card = document.createElement("div");
    card.className =
        "card" +
        (pinned ? " pinned" : "") +
        (cardHasNotes(notes) ? " card--has-notes" : "");
    card.dataset.id = apiData.id;
    card.dataset.title = trimmedTitle;
    card.dataset.description = description;
    card.dataset.priority = priority;
    card.dataset.dueDate = dueDate || "";
    card.dataset.notes = notes || "";
    card.dataset.subtasks = apiData.subtasks || subtasks || "";
    card.dataset.labels = labels;
    card.dataset.links = linksNorm;
    card.dataset.created = apiData.createdAt;
    card.dataset.statusEntered = apiData.statusEnteredAt || apiData.createdAt || "";
    card.dataset.snoozeUntil = "";
    card.dataset.pinned = pinned ? "1" : "";
    card.dataset.parked = "";
    card.dataset.parkedAt = "";
    card.dataset.parkedMsAccum = "0";

    card.innerHTML = `
            ${CARD_DRAG_HANDLE_HTML}
            <button class="minimize-btn" title="Minimize">−</button>
            <div class="card-actions">
                <button class="hidden card-action-btn blocker-btn" title="Mark as blocker">B</button>
                <button class="hidden card-action-btn pin-btn" title="Pin to top">P</button>
                <button class="hidden card-action-btn snooze-btn" type="button" title="Snooze (hide until date)">Z</button>
                <button class="hidden card-action-btn edit-btn" title="Edit">E</button>
                <button class="hidden card-action-btn delete-btn" title="Delete">×</button>
            </div>
            <div class="card-header">
                <div class="card-title-row">
                    <strong class="card-title-text">${trimmedTitle}</strong>
                    <div class="card-title-badges">${priorityBadge}</div>
                </div>
            </div>
            <div class="card-content">
                ${hasAttachments ? `<div class="card-attachments">${labelsHtml}${cardLinksHtml}</div>` : ""}
                ${descTrim ? `<p class="card-description">${parseMarkdown(description)}</p>` : ""}
                ${subtasksHtml}
                ${metaStripHtml}
            </div>
            <div class="card-move-btns">
                <button class="move-btn" data-direction="prev" disabled>← Previous</button>
                <button class="move-btn" data-direction="next">Next →</button>
            </div>
        `;

    const cardsContainer = document.querySelector(`.cards[data-status="${status}"]`);
    if (!cardsContainer) return null;

    cardsContainer.querySelector(".empty-state")?.remove();

    const firstCard = cardsContainer.querySelector(".card");
    if (pinned && firstCard) cardsContainer.insertBefore(card, firstCard);
    else cardsContainer.appendChild(card);

    if (typeof lucide !== "undefined") lucide.createIcons();
    if (scrollToCard) card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    if (!quiet) {
        flashSuccess(card);
        showSaved();
        showToast(`Created "${trimmedTitle}"`, "success");
    }

    applyInitialMinimizedForCard(card);
    syncSubtaskRingOnCard(card);
    updateCardCounts();
    loadStats();

    return card;
}

function applyRenamedTodoCards(renamed = []) {
    for (const r of renamed) {
        const card =
            document.querySelector(`.card[data-id="${r.id}"]`) ||
            document.querySelector(`.card[data-title="${r.oldTitle}"]`);
        if (!card) continue;
        card.dataset.title = r.newTitle;
        card.querySelector(".card-title-text")?.replaceChildren(document.createTextNode(r.newTitle));
    }
}

function scrollToTodaysTodoCard() {
    const card = document.querySelector(`.board .card[data-title="${TODAYS_TODO_TITLE}"]`);
    if (!card) return false;
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.classList.add("card--banner-highlight");
    window.setTimeout(() => card.classList.remove("card--banner-highlight"), 2200);
    return true;
}

async function createTodaysTodoCard() {
    const btn = document.getElementById("inlineTodoBtn");
    if (btn?.disabled) return;

    if (btn) btn.disabled = true;
    showSaving();
    try {
        const res = await fetch("/daily-todo/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            dismissSaveIndicator();
            showToast(data.error || "Could not create Today's TODO", "error");
            return;
        }

        applyRenamedTodoCards(data.renamed);

        if (!data.created) {
            dismissSaveIndicator();
            if (!scrollToTodaysTodoCard()) {
                showToast("Today's TODO already exists — reload to view it", "info");
            } else {
                showToast("Today's TODO is already on the board", "info");
            }
            return;
        }

        const card = mountCardOnBoard(
            {
                title: TODAYS_TODO_TITLE,
                status: "To Do",
                priority: data.priority || "Medium",
                pinned: true
            },
            data,
            { quiet: true, scrollToCard: true }
        );

        dismissSaveIndicator();
        if (card) {
            flashSuccess(card);
            showSaved();
            showToast("Today's TODO created", "success");
            logActivity("Daily TODO created", TODAYS_TODO_TITLE);
            addXP(5, "task_create");
        }
    } catch {
        dismissSaveIndicator();
        showToast("Could not create Today's TODO", "error");
    } finally {
        if (btn) btn.disabled = false;
    }
}

/**
 * Create a card via POST /create and mount it in the board DOM (no full page reload).
 * @param {object} fields - title, description, priority, dueDate, notes, subtasks, labels, links, status
 * @param {{ closeAddModal?: boolean, scrollToCard?: boolean, quiet?: boolean }} [options]
 */
export async function createCardOnBoard(fields, options = {}) {
    const {
        title,
        description = "",
        priority = "Medium",
        dueDate = "",
        notes = "",
        subtasks = "",
        labels = "",
        links = "",
        status = "To Do",
        repeat = null
    } = fields;
    const { closeAddModal = false, scrollToCard = true, quiet = false } = options;

    const trimmedTitle = (title || "").trim();
    if (!trimmedTitle) {
        return { ok: false, error: "Title required" };
    }

    const linksNorm = normalizeLinksField(links);

    if (!quiet) showSaving();
    let res;
    try {
        res = await fetch("/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                title: trimmedTitle,
                description,
                priority,
                dueDate,
                ahaLink: "",
                notes,
                subtasks,
                labels,
                links: linksNorm,
                status,
                ...(repeat ? { repeat } : {})
            })
        });
    } catch {
        if (!quiet) dismissSaveIndicator();
        showToast("Failed to add card", "error");
        return { ok: false, error: "Network error" };
    }

    if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (!quiet) dismissSaveIndicator();
        showToast(data.error || "Failed to add card", "error");
        return { ok: false, error: data.error || "Failed to add card" };
    }

    let data;
    try {
        data = await res.json();
    } catch {
        if (!quiet) dismissSaveIndicator();
        showToast("Failed to add card", "error");
        return { ok: false, error: "Invalid response" };
    }

    try {
        const card = mountCardOnBoard(
            {
                title: trimmedTitle,
                description,
                priority,
                dueDate,
                notes,
                labels,
                links: linksNorm,
                status
            },
            data,
            { scrollToCard, quiet }
        );
        if (!card) {
            if (!quiet) dismissSaveIndicator();
            showToast("Could not find column", "error");
            return { ok: false, error: "No column" };
        }

        logActivity("Created card", trimmedTitle);
        addXP(5, "task_create");
        if (data.recurringRule) showToast(`Repeats: ${data.recurringRule.summary.toLowerCase()}`, "success");
        if (closeAddModal) closeForm();
        return { ok: true };
    } catch (err) {
        console.error("createCardOnBoard:", err);
        if (!quiet) dismissSaveIndicator();
        showToast("Failed to add card", "error");
        return { ok: false, error: err?.message || "Failed to add card" };
    }
}

export function initBoard() {
    const inlineAddBtn = document.getElementById("inlineAddBtn");
    inlineAddBtn?.addEventListener("click", openForm);
    document.getElementById("inlineTodoBtn")?.addEventListener("click", () => void createTodaysTodoCard());

    // Empty column CTAs (SSR + dynamic)
    document.querySelectorAll(".cards").forEach((container) => {
        container.querySelectorAll(".empty-state").forEach(wireEmptyStateNode);
    });
    document.addEventListener("click", (e) => {
        const addBtn = e.target.closest("[data-empty-add-task]");
        if (addBtn) {
            e.preventDefault();
            openForm();
        }
    });

    addCancel.addEventListener("click", closeForm);
    document.getElementById("addCloseX")?.addEventListener("click", closeForm);
    addModal.addEventListener("click", e => {
        if (e.target === addModal) closeForm();
    });

    // Template selection in add modal
    addTemplateSelect.addEventListener("change", () => {
        const templateId = parseInt(addTemplateSelect.value);
        if (!templateId) return;

        const template = templates.find(t => t.ID === templateId);
        if (template) {
            addForm.querySelector('[name="description"]').value = template.Description || "";
            setModalPriorityValue(document.getElementById("addCardPriority"), template.Priority || "Medium");
            addForm.querySelector('[name="subtasks"]').value = template.Subtasks
                ? template.Subtasks.split('|').map(s => s.split(':')[1]).join('\n')
                : "";
            const tmplLabels = (template.Labels || "").split(",").map((l) => l.trim()).filter(Boolean);
            const addPicker = document.getElementById("addLabelPicker");
            const addLabelsInput = document.getElementById("addLabelsInput");
            if (addLabelsInput) addLabelsInput.value = tmplLabels.join(",");
            addPicker?.querySelectorAll(".label-chip").forEach((chip) => {
                chip.classList.toggle("selected", tmplLabels.includes(chip.dataset.label));
            });
        }

        addTemplateSelect.value = "";
    });

    // Save/manage template buttons in add modal
    document.getElementById("addSaveTemplateBtn")?.addEventListener("click", () => {
        document.getElementById("saveTemplateModal")?.classList.add("open");
    });

    document.getElementById("addManageTemplatesBtn")?.addEventListener("click", () => {
        renderTemplateList();
        document.getElementById("templateModal")?.classList.add("open");
    });

    // Add form submission
    addForm.addEventListener("submit", async (e) => {
        e.preventDefault();

        const formData = new FormData(addForm);
        const title = formData.get("title").trim();
        if (!title) return;

        const description = formData.get("description").trim();
        const priority = formData.get("priority");
        const dueDate = formData.get("dueDate");
        const notes = formData.get("notes").trim();
        const subtasks = formData.get("subtasks") ? formData.get("subtasks").trim() : "";
        const labels = formData.get("labels") || "";
        const linksRaw = formData.get("links") ? formData.get("links").trim() : "";
        const links = linksRaw ? linksRaw.split("\n").map((l) => l.trim()).filter(Boolean).join("|") : "";
        // Repeat anchors on the due date if set (weekday / day of month), otherwise today.
        const schedule = String(formData.get("repeat") || "");
        let repeat = null;
        if (schedule) {
            const anchor = dueDate ? new Date(`${dueDate}T00:00:00`) : new Date();
            repeat = { schedule, weekday: anchor.getDay(), monthDay: anchor.getDate() };
        }

        await createCardOnBoard(
            {
                title,
                description,
                priority,
                dueDate,
                notes,
                subtasks,
                labels,
                links,
                status: "To Do",
                repeat
            },
            { closeAddModal: true, scrollToCard: true }
        );
    });

    // Sortable columns (drag-and-drop)
    document.querySelectorAll(".cards").forEach(column => {
        new Sortable(column, {
            group: "kanban",
            animation: 180,
            direction: "vertical",
            ghostClass: "sortable-ghost",
            dragClass: "sortable-drag",
            chosenClass: "sortable-chosen",
            draggable: ".card",
            emptyInsertThreshold: 120,
            swapThreshold: 0.68,
            handle: ".card-drag-handle",
            onStart() {
                document.body.classList.add("kanban-dragging");
                document.dispatchEvent(new CustomEvent("kanban-drag-start"));
                document.querySelectorAll(".column").forEach((col) => col.classList.add("column--drop-ready"));
            },
            onMove(evt) {
                document.querySelectorAll(".column").forEach((col) => col.classList.remove("column--drop-target"));
                document.querySelectorAll(".cards").forEach((list) => list.classList.remove("cards--drop-active"));
                const targetCol = evt.to.closest(".column");
                const targetList = evt.to.classList?.contains("cards") ? evt.to : evt.to.closest(".cards");
                if (targetCol) targetCol.classList.add("column--drop-target");
                if (targetList) targetList.classList.add("cards--drop-active");
            },
            onEnd: async evt => {
                try {
                    const card = evt.item;
                    const title = card.dataset.title;
                    const oldStatus = evt.from.dataset.status;
                    const newStatus = evt.to.dataset.status;
                    const statusChanged = oldStatus !== newStatus;

                    showSaving();

                    const destEmptyState = evt.to.querySelector(".empty-state");
                    if (destEmptyState) destEmptyState.remove();

                    const sourceCards = evt.from.querySelectorAll(".card");
                    if (sourceCards.length === 0) {
                        appendEmptyState(evt.from, evt.from.dataset.status);
                    }

                    const res = await fetch("/move", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ id: card.dataset.id, title, newStatus })
                    });

                    if (!res.ok) {
                        dismissSaveIndicator();
                        showToast("Failed to save column change", "error");
                        document.body.classList.remove("kanban-dragging");
                        clearDragDropUi();
                        return;
                    }

                    const data = await res.json();

                    finalizeCardMove(card, newStatus, data);
                    syncCardMinimizedForStatus(card, newStatus);

                    const targetColumn = evt.to.closest(".column");
                    targetColumn?.classList.add("column--drop-landed");
                    card.classList.add("card--drop-landed");
                    window.setTimeout(() => {
                        targetColumn?.classList.remove("column--drop-landed");
                        card.classList.remove("card--drop-landed");
                    }, 650);

                    let completedEl = card.querySelector(".completed-date");
                    if (data.completedAt) {
                        if (!completedEl) {
                            completedEl = document.createElement("div");
                            completedEl.className = "card-date completed-date";
                            card.appendChild(completedEl);
                        }
                        completedEl.textContent = `Completed: ${formatDisplayDate(data.completedAt)}`;
                        if (oldStatus !== "Done" && newStatus === "Done") {
                            flashSuccess(card);
                            celebrateTaskComplete(card, title);
                            addXP(25, "task_complete");
                            logActivity("Completed task", title);
                        }
                    } else if (completedEl) {
                        completedEl.remove();
                    }

                    if (statusChanged) {
                        logActivity("Moved card", title, `to ${newStatus}`);
                        recordMoveUndo({ title, fromStatus: oldStatus, toStatus: newStatus });
                    }

                    updateCardCounts();
                    loadStats();
                    showSaved();
                } catch (err) {
                    dismissSaveIndicator();
                    showToast("Failed to save column change", "error");
                } finally {
                    clearDragDropUi();
                }
            }
        });
    });

    // Quick move buttons
    document.addEventListener("click", async e => {
        if (!e.target.classList.contains("move-btn")) return;

        const card = e.target.closest(".card");
        const sourceCardsContainer = card.closest(".cards");
        const currentColumn = card.closest(".column").dataset.column;
        const direction = e.target.dataset.direction;
        const currentIndex = columnOrder.indexOf(currentColumn);

        let newIndex;
        if (direction === "next" && currentIndex < columnOrder.length - 1) {
            newIndex = currentIndex + 1;
        } else if (direction === "prev" && currentIndex > 0) {
            newIndex = currentIndex - 1;
        } else {
            return;
        }

        const newStatus = columnOrder[newIndex];
        const title = card.dataset.title;

        showSaving();
        let data;
        try {
            const res = await fetch("/move", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: card.dataset.id, title, newStatus })
            });
            if (!res.ok) {
                dismissSaveIndicator();
                showToast("Failed to move card", "error");
                return;
            }
            data = await res.json();
        } catch {
            dismissSaveIndicator();
            showToast("Failed to move card", "error");
            return;
        }

        const targetColumn = document.querySelector(`.cards[data-status="${newStatus}"]`);

        const destEmptyState = targetColumn.querySelector(".empty-state");
        if (destEmptyState) destEmptyState.remove();

        targetColumn.appendChild(card);
        finalizeCardMove(card, newStatus, data);
        syncCardMinimizedForStatus(card, newStatus);

        const remainingCards = sourceCardsContainer.querySelectorAll(".card");
        if (remainingCards.length === 0) {
            appendEmptyState(sourceCardsContainer, currentColumn);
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
            if (currentColumn !== "Done" && newStatus === "Done") {
                flashSuccess(card);
                celebrateTaskComplete(card, title);
                addXP(25, "task_complete");
                logActivity("Completed task", title);
            }
        } else if (completedEl) {
            completedEl.remove();
        }

        if (currentColumn !== newStatus) {
            logActivity("Moved card", title, `to ${newStatus}`);
            recordMoveUndo({ title, fromStatus: currentColumn, toStatus: newStatus });
        }

        updateCardCounts();
        loadStats();
        showSaved();
    });


    document.querySelectorAll(".board .card").forEach((card) => {
        const col = card.closest(".column")?.dataset.column;
        if (col) syncCardDomAfterStatusChange(card, col);
    });

    document.querySelectorAll("[data-empty-add-task]").forEach((btn) => {
        btn.addEventListener("click", () => document.getElementById("inlineAddBtn")?.click());
    });
    document.querySelectorAll("[data-empty-scroll-todo]").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelector('.column[data-column="To Do"]')?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
    });
}

/** Drop board cards that are not on the server (stale service-worker HTML). */
export async function reconcileBoardWithServer() {
    try {
        const res = await fetch("/board-sync", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        const cards = Array.isArray(data?.cards) ? data.cards : [];
        const validIds = new Set(cards.map((c) => String(c.id)));
        let removed = 0;

        document.querySelectorAll(".board .cards .card").forEach((card) => {
            const id = card.dataset.id;
            if (id && !validIds.has(String(id))) {
                card.remove();
                removed += 1;
            }
        });

        if (removed === 0) return;

        document.querySelectorAll(".board .cards").forEach((col) => {
            if (col.querySelectorAll(".card").length > 0) return;
            if (col.querySelector(".empty-state")) return;
            appendEmptyState(col, col.dataset.status);
        });

        if (typeof lucide !== "undefined") lucide.createIcons();
        updateCardCounts();
        loadStats();
    } catch {
        /* offline — keep SSR/cached DOM */
    }
}
