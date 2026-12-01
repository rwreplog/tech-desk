import { showToast } from "./ui.js";
import { syncSubtaskRingOnCard } from "./card-ui.js";

const SUBTASK_ADD_ROW_INNER = `<input type="text" class="subtask-add-input" placeholder="Add subtask…" aria-label="Add subtask" maxlength="500" />
    <button type="button" class="subtask-add-btn" title="Add subtask" aria-label="Add subtask"><i data-lucide="plus" class="icon-sm"></i></button>`;

export const SUBTASK_TRIGGER_HTML = `<button type="button" class="subtask-add-trigger" title="Add a subtask" aria-label="Add subtask" aria-expanded="false"><i data-lucide="plus" class="icon-sm" aria-hidden="true"></i><span>Add subtask</span></button>`;

export const SUBTASK_ADD_ROW_HTML = `<div class="subtask-add-row">${SUBTASK_ADD_ROW_INNER}</div>`;

function emptySubtasksShellHtml() {
    return `${SUBTASK_TRIGGER_HTML}<div class="subtask-add-row" hidden>${SUBTASK_ADD_ROW_INNER}</div>`;
}

export function buildSubtasksBlockHtml(subtaskList, { includeAddRow = true } = {}) {
    const items = subtaskList || [];
    const completedCount = items.filter((s) => s.done).length;
    const rows = items
        .map(
            (s) =>
                `<div class="subtask ${s.done ? "completed" : ""}"><input type="checkbox" ${s.done ? "checked" : ""} data-subtask-idx="${s.idx}" /><span>${s.text}</span></div>`
        )
        .join("");
    const progress =
        items.length > 0
            ? `<div class="subtask-progress">✓ ${completedCount}/${items.length} complete</div>`
            : "";
    const isEmpty = items.length === 0;
    const emptyClass = isEmpty ? " subtasks--empty" : "";
    let addUi = "";
    if (includeAddRow) {
        addUi = isEmpty ? emptySubtasksShellHtml() : SUBTASK_ADD_ROW_HTML;
    }
    return `<div class="subtasks${emptyClass}" role="group" aria-label="Subtasks">${rows}${progress}${addUi}</div>`;
}

export function parseSubtaskListFromStored(raw) {
    if (!raw || !String(raw).trim()) return [];
    return String(raw)
        .split("|")
        .map((s) => {
            const [done, ...textParts] = s.split(":");
            const text = textParts.join(":").trim();
            if (!text) return null;
            return { done: done === "1", text };
        })
        .filter(Boolean)
        .map((s, idx) => ({ ...s, idx }));
}

function promoteSubtaskAddUi(container) {
    if (!(container instanceof HTMLElement)) return;
    container.classList.remove("subtasks--empty", "subtasks--add-open");
    container.querySelector(".subtask-add-trigger")?.remove();
    container.querySelector(".subtask-add-row")?.removeAttribute("hidden");
}

export function openSubtaskAddOnContainer(container) {
    if (!(container instanceof HTMLElement)) return;
    if (!container.classList.contains("subtasks--empty")) return;

    container.classList.add("subtasks--add-open");
    const trigger = container.querySelector(".subtask-add-trigger");
    const addRow = container.querySelector(".subtask-add-row");
    if (trigger) {
        trigger.hidden = true;
        trigger.setAttribute("aria-expanded", "true");
    }
    addRow?.removeAttribute("hidden");
    window.requestAnimationFrame(() => {
        addRow?.querySelector(".subtask-add-input")?.focus();
    });
    if (typeof lucide !== "undefined") lucide.createIcons({ node: container });
}

export function closeSubtaskAddOnContainer(container) {
    if (!(container instanceof HTMLElement)) return;
    if (!container.classList.contains("subtasks--empty")) return;

    container.classList.remove("subtasks--add-open");
    const trigger = container.querySelector(".subtask-add-trigger");
    const addRow = container.querySelector(".subtask-add-row");
    const input = addRow?.querySelector(".subtask-add-input");
    if (input) input.value = "";
    addRow?.setAttribute("hidden", "");
    if (trigger) {
        trigger.hidden = false;
        trigger.setAttribute("aria-expanded", "false");
    }
}

function ensureSubtasksContainer(card) {
    let el = card.querySelector(".subtasks");
    if (el) return el;
    const content = card.querySelector(".card-content");
    if (!content) return null;
    el = document.createElement("div");
    el.className = "subtasks subtasks--empty";
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", "Subtasks");
    el.innerHTML = emptySubtasksShellHtml();
    const meta = content.querySelector(".card-meta-strip");
    if (meta) content.insertBefore(el, meta);
    else content.appendChild(el);
    if (typeof lucide !== "undefined") lucide.createIcons({ node: el });
    return el;
}

function updateSubtaskProgressLine(container) {
    const items = container.querySelectorAll(".subtask:not(.subtask-progress)");
    let progressEl = container.querySelector(".subtask-progress");
    if (items.length === 0) {
        progressEl?.remove();
        container.classList.add("subtasks--empty");
        return;
    }
    promoteSubtaskAddUi(container);
    const completedCount = container.querySelectorAll(".subtask.completed").length;
    if (!progressEl) {
        progressEl = document.createElement("div");
        progressEl.className = "subtask-progress";
        const addRow = container.querySelector(".subtask-add-row");
        if (addRow) container.insertBefore(progressEl, addRow);
        else container.appendChild(progressEl);
    }
    progressEl.textContent = `✓ ${completedCount}/${items.length} complete`;
}

function appendSubtaskRow(container, { text, idx, done = false }) {
    const addRow = container.querySelector(".subtask-add-row");
    const row = document.createElement("div");
    row.className = `subtask${done ? " completed" : ""}`;
    row.innerHTML = `<input type="checkbox" ${done ? "checked" : ""} data-subtask-idx="${idx}" /><span></span>`;
    row.querySelector("span").textContent = text;
    if (addRow) container.insertBefore(row, addRow);
    else container.appendChild(row);
    updateSubtaskProgressLine(container);
}

async function submitInlineSubtask(card, text) {
    const title = card.dataset.title;
    const res = await fetch("/subtask-add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, text })
    });
    if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || "Could not add subtask", "error");
        return null;
    }
    return res.json();
}

export async function addInlineSubtask(card, text) {
    const trimmed = String(text || "").trim();
    if (!trimmed || !(card instanceof HTMLElement)) return false;

    const container = ensureSubtasksContainer(card);
    if (!container) return false;

    const data = await submitInlineSubtask(card, trimmed);
    if (!data?.subtasks) return false;

    card.dataset.subtasks = data.subtasks;
    const list = parseSubtaskListFromStored(data.subtasks);
    const newItem = list[list.length - 1];
    if (newItem) appendSubtaskRow(container, newItem);
    syncSubtaskRingOnCard(card);
    return true;
}

export function initSubtasksInline() {
    document.addEventListener("click", async (e) => {
        const trigger = e.target.closest(".subtask-add-trigger");
        if (trigger) {
            e.preventDefault();
            e.stopPropagation();
            const container = trigger.closest(".subtasks");
            if (container) openSubtaskAddOnContainer(container);
            return;
        }

        const btn = e.target.closest(".subtask-add-btn");
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        const card = btn.closest(".card");
        const input = card?.querySelector(".subtask-add-input");
        if (!card || !input) return;
        const text = input.value;
        if (!(await addInlineSubtask(card, text))) return;
        input.value = "";
        input.focus();
    });

    document.addEventListener("keydown", async (e) => {
        const input = e.target.closest(".subtask-add-input");
        if (!input) return;

        if (e.key === "Escape") {
            const container = input.closest(".subtasks");
            if (container?.classList.contains("subtasks--empty")) {
                e.preventDefault();
                e.stopPropagation();
                closeSubtaskAddOnContainer(container);
            }
            return;
        }

        if (e.key !== "Enter") return;
        e.preventDefault();
        e.stopPropagation();
        const card = input.closest(".card");
        if (!card) return;
        const text = input.value;
        if (!(await addInlineSubtask(card, text))) return;
        input.value = "";
    });

    document.addEventListener("focusin", (e) => {
        if (!e.target.classList?.contains("subtask-add-input")) return;
        e.stopPropagation();
    });
}
