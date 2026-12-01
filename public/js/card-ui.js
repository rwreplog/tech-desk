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

export function initCardUi() {
    document.querySelectorAll(".board .card").forEach(syncSubtaskRingOnCard);
}
