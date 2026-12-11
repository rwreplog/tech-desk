/**
 * The one card template. Used by the server (views/board.ejs, via dynamic import like card-links.js)
 * and by the browser (new cards, edits, live updates), so cards look the same however they got there.
 * Pure string building — no DOM — and every value is escaped.
 *
 * `card` is the row shape from server/lib/cards.js cardToFrontend(): ID, Title, Description, Priority,
 * DueDate, Notes, Subtasks, Labels, Links, Tags, CreatedAt, StatusEnteredAt, CompletedAt, Pinned,
 * IsBlocker, IsParked, ParkedAt, ParkedMsAccum, SnoozeUntil.
 */
import { buildCardLinksHtml, collectCardLinkUrls } from "./card-links.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export function esc(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

const truthy = (v) => v === 1 || v === "1" || v === true;

function localDay(ymd) {
    const p = String(ymd || "").split("-");
    if (p.length === 3) return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    const d = new Date(ymd);
    return Number.isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** "Dec 2" this year, "Dec 2, 2025" otherwise. */
export function shortDate(raw, now = new Date()) {
    const d = raw instanceof Date ? raw : new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw || "");
    const opts = { month: "short", day: "numeric" };
    if (d.getFullYear() !== now.getFullYear()) opts.year = "numeric";
    return d.toLocaleDateString(undefined, opts);
}

/** Full date for tooltips: "Wednesday, December 2, 2026". */
function longDate(raw) {
    const d = raw instanceof Date ? raw : new Date(raw);
    return Number.isNaN(d.getTime())
        ? ""
        : d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

export function labelChipStyle(color) {
    const m = /^#?([0-9a-fA-F]{6})$/.exec(String(color || "").trim());
    const hex = m ? `#${m[1].toLowerCase()}` : "#6b7280";
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `--label-color:${hex};background:rgba(${r},${g},${b},0.14);color:${hex}`;
}

function paletteColor(palette, name) {
    const n = String(name || "")
        .trim()
        .toLowerCase();
    const hit = (palette || []).find(
        (x) =>
            String(x.name || "")
                .trim()
                .toLowerCase() === n
    );
    return hit?.color || "#6b7280";
}

export function parseSubtasks(stored) {
    return String(stored || "")
        .split("|")
        .map((s) => {
            const i = s.indexOf(":");
            const done = s.slice(0, i) === "1";
            return { done, text: i === -1 ? "" : s.slice(i + 1) };
        })
        .filter((s) => s.text);
}

export function subtaskRingHtml(completed, total) {
    const r = 8;
    const c = 2 * Math.PI * r;
    const offset = c * (1 - completed / total);
    const done = completed >= total;
    return `<span class="subtask-progress-ring${done ? " subtask-progress-ring--complete" : ""}" aria-label="${completed} of ${total} subtasks complete" title="${completed}/${total} subtasks">
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <circle class="subtask-progress-ring-track" cx="10" cy="10" r="${r}"/>
            <circle class="subtask-progress-ring-fill" cx="10" cy="10" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/>
        </svg>
        <span class="subtask-progress-ring-label">${completed}/${total}</span>
    </span>`;
}

/** Fields whose change means the card must be re-rendered (live updates compare this). */
export function cardSignature(card, column) {
    return [
        column,
        card.Title,
        card.Description,
        card.Priority,
        card.DueDate,
        card.Notes,
        card.NoteMentions,
        card.Subtasks,
        card.Labels,
        card.Links,
        card.Pinned,
        card.Today,
        card.Focus,
        card.IsBlocker,
        card.IsParked,
        card.SnoozeUntil,
        card.StatusEnteredAt,
        card.CompletedAt
    ]
        .map((v) => String(v ?? ""))
        .join("␟");
}

/**
 * @param {object} card row (see top of file)
 * @param {{ column: string, columnLabels?: Record<string,string>, palette?: {name:string,color:string}[], now?: Date }} ctx
 */
export function renderCardHtml(card, { column, columnLabels = {}, palette = [], now = new Date() }) {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const done = column === "Done";
    // Every column between To Do and Done is an in-progress column (Settings → Board → Columns).
    const doing = column !== "To Do" && !done;

    const enteredRaw = card.StatusEnteredAt || card.CreatedAt || "";
    const enteredMs = enteredRaw ? new Date(enteredRaw).getTime() : NaN;
    let parkedMs = Number(card.ParkedMsAccum) || 0;
    const isParked = truthy(card.IsParked);
    if (isParked) {
        const pa = card.ParkedAt ? new Date(card.ParkedAt).getTime() : NaN;
        if (Number.isFinite(pa)) parkedMs += now.getTime() - pa;
    }
    const ageMs = Math.max(0, (Number.isFinite(enteredMs) ? Math.max(0, now.getTime() - enteredMs) : 0) - parkedMs);
    const daysInColumn = Math.floor(ageMs / DAY_MS);
    const isPinned = truthy(card.Pinned);
    const isToday = truthy(card.Today);
    const isFocus = truthy(card.Focus);
    const isBlocker = truthy(card.IsBlocker);
    const isAging = daysInColumn >= 7 && !done && !isParked;
    const isStale = daysInColumn >= 14 && !done && !isParked;
    const hasNotes = Boolean(card.Notes && String(card.Notes).trim());
    const noteMentions = Math.max(0, Number(card.NoteMentions) || 0);

    const due = card.DueDate ? localDay(card.DueDate) : null;
    const tomorrow = new Date(today.getTime() + DAY_MS);
    const isDueToday = due && !done && due.getTime() === today.getTime();
    const isDueTomorrow = due && !done && due.getTime() === tomorrow.getTime();
    const isOverdue = due && !done && due < today;
    const isDueSoon = due && !done && !isOverdue && !isDueToday && !isDueTomorrow && due - today < 3 * DAY_MS;

    const snoozeDay = card.SnoozeUntil ? localDay(card.SnoozeUntil) : null;
    const snoozeActive = Boolean(snoozeDay && today < snoozeDay);

    const subtasks = parseSubtasks(card.Subtasks);
    const completed = subtasks.filter((s) => s.done).length;
    const priority = ["High", "Medium", "Low"].includes(card.Priority) ? card.Priority : "Medium";
    const labels = String(card.Labels || "")
        .split(",")
        .map((l) => l.trim())
        .filter(Boolean);
    const hasLinks = collectCardLinkUrls(card.Links).length > 0;
    const columnName = columnLabels[column] || column;

    const classes = [
        "card",
        isAging && "aging",
        isStale && "stale",
        isPinned && "pinned",
        isToday && "card--today",
        isFocus && "card--focus",
        isBlocker && "blocker",
        isParked && "parked",
        hasNotes && "card--has-notes",
        snoozeActive && "card--snoozed",
        doing && "card--doing",
        done && "minimized"
    ].filter(Boolean);

    const data = {
        id: card.ID,
        title: card.Title,
        description: card.Description || "",
        priority: card.Priority || "Medium",
        "due-date": card.DueDate || "",
        notes: card.Notes || "",
        "note-mentions": noteMentions || "",
        subtasks: card.Subtasks || "",
        labels: card.Labels || "",
        links: card.Links || "",
        tags: card.Tags || "",
        created: card.CreatedAt || "",
        "status-entered": enteredRaw,
        "completed-at": card.CompletedAt || "",
        pinned: isPinned ? "1" : "",
        today: isToday ? "1" : "",
        focus: isFocus ? "1" : "",
        blocker: isBlocker ? "1" : "",
        parked: isParked ? "1" : "",
        "parked-at": card.ParkedAt || "",
        "parked-ms-accum": card.ParkedMsAccum != null ? String(card.ParkedMsAccum) : "0",
        "snooze-until": card.SnoozeUntil || "",
        sig: cardSignature(card, column)
    };
    const dataAttrs = Object.entries(data)
        .map(([k, v]) => `data-${k}="${esc(v)}"`)
        .join(" ");

    const signals = [
        isBlocker &&
            `<span class="card-signal card-signal--blocker" title="Blocker" aria-label="Blocker"><i data-lucide="construction" class="icon-sm" aria-hidden="true"></i></span>`,
        isParked &&
            `<span class="card-signal card-signal--parked" title="Parked — aging paused" aria-label="Parked"><i data-lucide="pause-circle" class="icon-sm" aria-hidden="true"></i></span>`,
        isPinned &&
            `<span class="card-signal card-signal--pinned" title="Pinned to top of column" aria-label="Pinned"><i data-lucide="pin" class="icon-sm" aria-hidden="true"></i></span>`,
        snoozeActive &&
            `<span class="card-signal card-signal--snooze" title="Snoozed until wake date" aria-label="Snoozed"><i data-lucide="moon" class="icon-sm" aria-hidden="true"></i></span>`,
        hasNotes &&
            `<span class="card-signal card-signal--notes" title="Has private notes — open card to read" aria-label="Has notes"><i data-lucide="sticky-note" class="icon-sm" aria-hidden="true"></i></span>`,
        noteMentions > 0 &&
            `<span class="card-signal card-signal--mentions" title="${noteMentions === 1 ? "A note links here" : `${noteMentions} notes link here`} — open the card to see them" aria-label="${noteMentions === 1 ? "Linked from a note" : `Linked from ${noteMentions} notes`}"><i data-lucide="file-text" class="icon-sm" aria-hidden="true"></i></span>`
    ].filter(Boolean);

    const meta = [];
    if (signals.length) meta.push(`<div class="card-signals" aria-label="Card status">${signals.join("")}</div>`);
    if (due && !done) {
        const cls = isOverdue
            ? "overdue"
            : isDueToday
              ? "due-today"
              : isDueTomorrow
                ? "due-tomorrow"
                : isDueSoon
                  ? "due-soon"
                  : "on-track";
        const text = isDueToday ? "Due today" : isDueTomorrow ? "Due tomorrow" : `Due ${shortDate(due, now)}`;
        meta.push(
            `<div class="due-date ${cls}" title="Due ${esc(longDate(due))}"><i data-lucide="calendar" class="icon-sm" aria-hidden="true"></i>${esc(text)}</div>`
        );
    }
    // Time in a column only matters once it's long: a week turns it amber, two weeks red
    if (isAging) {
        meta.push(
            `<div class="time-in-column${isStale ? " time-in-column--stale" : " time-in-column--aging"}"><i data-lucide="clock" class="icon-sm"></i> ${daysInColumn}d in ${esc(columnName)}</div>`
        );
    }
    if (card.CompletedAt) {
        meta.push(
            `<div class="card-date completed-date" title="Completed ${esc(longDate(card.CompletedAt))}"><i data-lucide="check-circle" class="icon-sm"></i> ${esc(shortDate(card.CompletedAt, now))}</div>`
        );
    }

    // Three labels fit the footer line; four or more show two and a "+N" that names the rest on hover (as labels.js CARD_LABEL_LIMIT).
    const shownLabels = labels.length > 3 ? labels.slice(0, 2) : labels;
    const moreLabels = labels.slice(shownLabels.length);
    const labelsHtml = labels.length
        ? `<div class="card-labels">${shownLabels
              .map(
                  (l) =>
                      `<span class="card-label" data-label="${esc(l)}" style="${labelChipStyle(paletteColor(palette, l))}">${esc(l)}</span>`
              )
              .join(
                  ""
              )}${moreLabels.length ? `<span class="card-label-more" title="${esc(moreLabels.join(", "))}">+${moreLabels.length}</span>` : ""}</div>`
        : "";
    const attachments =
        labels.length || hasLinks
            ? `<div class="card-attachments">${labelsHtml}${hasLinks ? buildCardLinksHtml(card.Links) : ""}</div>`
            : "";

    const subtasksHtml = done
        ? ""
        : `<div class="subtasks${subtasks.length === 0 ? " subtasks--empty" : ""}" role="group" aria-label="Subtasks">
            ${subtasks
                .map(
                    (s, i) => `<div class="subtask ${s.done ? "completed" : ""}">
                <input type="checkbox" ${s.done ? "checked" : ""} data-subtask-idx="${i}" />
                <span>${esc(s.text)}</span>
            </div>`
                )
                .join("")}
            ${subtasks.length ? `<div class="subtask-progress">✓ ${completed}/${subtasks.length} complete</div>` : ""}
            ${subtasks.length ? "" : `<button type="button" class="subtask-add-trigger" title="Add a subtask" aria-label="Add subtask" aria-expanded="false"><i data-lucide="plus" class="icon-sm" aria-hidden="true"></i><span>Add subtask</span></button>`}
            <div class="subtask-add-row"${subtasks.length ? "" : " hidden"}>
                <input type="text" class="subtask-add-input" placeholder="Add subtask…" aria-label="Add subtask" maxlength="500" />
                <button type="button" class="subtask-add-btn" title="Add subtask" aria-label="Add subtask"><i data-lucide="plus" class="icon-sm"></i></button>
            </div>
        </div>`;

    return `<div class="${classes.join(" ")}" ${dataAttrs}>
        <span class="card-drag-handle" data-drag-handle aria-hidden="true" title="Drag to move"><i data-lucide="grip-vertical" class="icon-sm" aria-hidden="true"></i></span>
        ${doing ? `<button type="button" class="focus-timer-btn" title="Focus timer" aria-label="Open focus timer for this card"><i data-lucide="timer" class="icon-sm" aria-hidden="true"></i></button>` : ""}
        ${done ? "" : `<button type="button" class="today-btn" aria-pressed="${isToday ? "true" : "false"}" title="${isToday ? "Remove from today" : "Plan for today"}" aria-label="${isToday ? "Remove from today" : "Plan for today"}"><i data-lucide="sun" class="icon-sm" aria-hidden="true"></i></button>`}
        <div class="card-actions">
            <button class="hidden card-action-btn blocker-btn" title="${isBlocker ? "Remove blocker" : "Mark as blocker"}">B</button>
            <button class="hidden card-action-btn pin-btn" title="${isPinned ? "Unpin" : "Pin to top"}">P</button>
            <button class="hidden card-action-btn snooze-btn" type="button" title="Snooze (hide until date)">Z</button>
            <button class="hidden card-action-btn edit-btn" title="Edit">E</button>
            <button class="hidden card-action-btn delete-btn" title="Delete">×</button>
        </div>
        <div class="card-header">
            <div class="card-title-row">
                ${isFocus ? `<span class="card-focus-mark" role="img" title="In this week's focus" aria-label="In this week's focus"><i data-lucide="target" class="icon-sm" aria-hidden="true"></i></span>` : ""}${isToday ? `<span class="card-today-mark" role="img" title="Planned for today" aria-label="Planned for today"><i data-lucide="sun" class="icon-sm" aria-hidden="true"></i></span>` : ""}<strong class="card-title-text" title="${esc(card.Title)}${card.CreatedAt ? ` · Added ${esc(longDate(card.CreatedAt))}` : ""}">${esc(card.Title)}</strong>
                ${subtasks.length && !done ? subtaskRingHtml(completed, subtasks.length) : ""}
                <div class="card-title-badges"><span class="priority-badge priority-${priority.toLowerCase()}" title="${priority} priority"><i data-lucide="${priority === "Low" ? "arrow-down" : "flame"}" aria-hidden="true"></i><span class="priority-badge__text">${priority}<span class="visually-hidden"> priority</span></span></span></div>
            </div>
        </div>
        <div class="card-content">
            ${attachments}
            ${card.Description ? `<p class="card-description">${esc(card.Description)}</p>` : ""}
            ${subtasksHtml}
            ${meta.length ? `<div class="card-meta-strip">${meta.join("")}</div>` : ""}
        </div>
        <div class="card-move-btns">
            <button type="button" class="move-btn" data-direction="prev" title="Move to the previous column" aria-label="Move to the previous column" ${column === "To Do" ? "disabled" : ""}><i data-lucide="chevron-left" class="icon-sm" aria-hidden="true"></i><span class="move-btn__label">Previous</span></button>
            <button type="button" class="move-btn" data-direction="next" title="Move to the next column" aria-label="Move to the next column" ${done ? "disabled" : ""}><span class="move-btn__label">Next</span><i data-lucide="chevron-right" class="icon-sm" aria-hidden="true"></i></button>
        </div>
    </div>`;
}
