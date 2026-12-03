/** @param {number} completed @param {number} total */
export function buildSubtaskRingHtml(completed, total) {
    if (!total || total <= 0) return "";
    const pct = Math.min(1, Math.max(0, completed / total));
    const r = 8;
    const c = 2 * Math.PI * r;
    const offset = c * (1 - pct);
    const done = pct >= 1;
    return `<span class="subtask-progress-ring${done ? " subtask-progress-ring--complete" : ""}" aria-label="${completed} of ${total} subtasks complete" title="${completed}/${total} subtasks">
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <circle class="subtask-progress-ring-track" cx="10" cy="10" r="${r}"/>
            <circle class="subtask-progress-ring-fill" cx="10" cy="10" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/>
        </svg>
        <span class="subtask-progress-ring-label">${completed}/${total}</span>
    </span>`;
}

/** @param {string} raw pipe-delimited subtasks from data attribute */
export function parseSubtaskCounts(raw) {
    if (!raw || !String(raw).trim()) return { completed: 0, total: 0 };
    const items = String(raw)
        .split("|")
        .map((s) => {
            const [done, ...textParts] = s.split(":");
            return { done: done === "1", text: textParts.join(":").trim() };
        })
        .filter((s) => s.text);
    return { completed: items.filter((s) => s.done).length, total: items.length };
}

/** Prefer live checkbox state when subtasks are rendered on the card face. */
export function countSubtasksOnCard(card) {
    const items = card.querySelectorAll(".subtask:not(.subtask-progress)");
    if (items.length > 0) {
        let completed = 0;
        items.forEach((el) => {
            if (el.querySelector('input[type="checkbox"]')?.checked) completed += 1;
        });
        return { completed, total: items.length };
    }
    return parseSubtaskCounts(card.dataset.subtasks || "");
}

/** Keep dataset in sync after toggling a subtask checkbox. */
export function setSubtaskDoneInDataset(card, index, completed) {
    const raw = card.dataset.subtasks || "";
    if (!raw.trim()) return;
    const parts = raw.split("|");
    if (index < 0 || index >= parts.length) return;
    const colonIdx = parts[index].indexOf(":");
    const text = colonIdx >= 0 ? parts[index].slice(colonIdx + 1) : parts[index];
    parts[index] = `${completed ? "1" : "0"}:${text}`;
    card.dataset.subtasks = parts.join("|");
}

/** @param {HTMLElement} card */
export function syncSubtaskRingOnCard(card) {
    if (!(card instanceof HTMLElement)) return;
    const column = card.closest(".column")?.dataset.column;
    const { completed, total } = countSubtasksOnCard(card);
    const titleRow = card.querySelector(".card-title-row");
    if (!titleRow) return;

    titleRow.querySelector(".subtask-progress-ring")?.remove();
    if (total <= 0 || column === "Done") return;

    const ring = document.createElement("span");
    ring.innerHTML = buildSubtaskRingHtml(completed, total);
    const ringEl = ring.firstElementChild;
    if (ringEl) titleRow.insertBefore(ringEl, titleRow.querySelector(".card-title-badges"));
}

/** Checklists start collapsed to their n/m ring; the ring toggles them. Open cards are remembered by id. */
const LS_OPEN_CHECKLISTS = "kanban-open-checklists";

function readOpenChecklists() {
    try {
        return new Set(JSON.parse(localStorage.getItem(LS_OPEN_CHECKLISTS) || "[]").map(String));
    } catch {
        return new Set();
    }
}

function writeOpenChecklists(set) {
    try {
        localStorage.setItem(LS_OPEN_CHECKLISTS, JSON.stringify([...set].slice(-200)));
    } catch {
        /* ignore */
    }
}

function syncRingA11y(card) {
    const ring = card.querySelector(".subtask-progress-ring");
    if (!ring) return;
    const open = card.classList.contains("card--checklist-open");
    ring.setAttribute("role", "button");
    ring.setAttribute("tabindex", "0");
    ring.setAttribute("aria-expanded", open ? "true" : "false");
    ring.title = `${ring.querySelector(".subtask-progress-ring-label")?.textContent || ""} subtasks — ${open ? "hide" : "show"} checklist`;
}

function applyOpenChecklists(root = document) {
    const open = readOpenChecklists();
    root.querySelectorAll(".board .card").forEach((card) => {
        card.classList.toggle("card--checklist-open", open.has(String(card.dataset.id)));
        syncRingA11y(card);
    });
}

function toggleChecklist(card) {
    const open = readOpenChecklists();
    const id = String(card.dataset.id || "");
    const nowOpen = !card.classList.contains("card--checklist-open");
    card.classList.toggle("card--checklist-open", nowOpen);
    if (id) {
        if (nowOpen) open.add(id);
        else open.delete(id);
        writeOpenChecklists(open);
    }
    syncRingA11y(card);
}

export function initCardUi() {
    document.querySelectorAll(".board .card").forEach(syncSubtaskRingOnCard);
    applyOpenChecklists();

    // Capture phase so the card's own click (open editor / select) doesn't also fire.
    const onRing = (e) => {
        const ring = e.target.closest?.(".board .card .subtask-progress-ring");
        if (!ring) return;
        if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        toggleChecklist(ring.closest(".card"));
    };
    document.addEventListener("click", onRing, true);
    document.addEventListener("keydown", onRing, true);

    // Rings are rebuilt when subtasks change or cards are added; keep their button semantics.
    new MutationObserver(() => {
        document
            .querySelectorAll(".board .card .subtask-progress-ring:not([role])")
            .forEach((r) => syncRingA11y(r.closest(".card")));
    }).observe(document.querySelector(".board") || document.body, { childList: true, subtree: true });
}
