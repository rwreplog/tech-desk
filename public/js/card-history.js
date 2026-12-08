/**
 * Card history timeline in the editor (Edit card → History). Events come from GET /card-history:
 * stored per-card events plus older activity-log entries and the card's created / completed dates.
 */
import { escapeHtml } from "./labels.js";
import { formatDisplayDate, getBoardColumns } from "./utils.js";

function columnLabel(key) {
    return getBoardColumns().find((c) => c.key === key)?.label || key || "";
}

function dateOnly(ymd) {
    const [y, m, d] = String(ymd || "")
        .split("-")
        .map(Number);
    return y ? formatDisplayDate(new Date(y, m - 1, d)) : "";
}

/** [icon, text] for one event. */
export function describeEvent({ type, detail }) {
    switch (type) {
        case "created":
            return ["plus-circle", detail ? `Created in ${columnLabel(detail)}` : "Created"];
        case "moved":
            return ["arrow-right", `Moved to ${columnLabel(detail)}`];
        case "completed":
            return ["check-circle-2", "Completed"];
        case "archived":
            return ["archive", detail === "auto" ? "Archived automatically" : "Archived"];
        case "restored":
            return ["rotate-ccw", `Restored to ${columnLabel(detail)}`];
        case "renamed":
            return ["pencil", `Renamed: ${detail}`];
        case "priority":
            return ["flag", `Priority ${detail}`];
        case "due":
            return ["calendar", detail ? `Due date set to ${dateOnly(detail)}` : "Due date removed"];
        case "blocker":
            return ["construction", "Marked as blocker"];
        case "unblocked":
            return ["check", "Blocker cleared"];
        case "parked":
            return ["pause-circle", "Parked"];
        case "unparked":
            return ["play-circle", "Unparked"];
        case "snoozed":
            return ["moon", `Snoozed until ${dateOnly(detail)}`];
        case "unsnoozed":
            return ["sun-dim", "Snooze cleared"];
        case "planned":
            return ["sun", "Planned for today"];
        default:
            return ["history", detail || type];
    }
}

function when(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    return `${formatDisplayDate(d)}, ${time}`;
}

/** Loads and renders the history for a card id into `listEl`. */
export async function renderCardHistory(cardId, listEl) {
    if (!listEl || !cardId) return;
    listEl.innerHTML = [72, 56, 64]
        .map(
            (w) =>
                `<li class="card-history-skeleton" aria-hidden="true"><span class="loading-skeleton loading-skeleton--row" style="width:${w}%"></span></li>`
        )
        .join("");
    try {
        const res = await fetch(`/card-history?id=${encodeURIComponent(cardId)}`, { cache: "no-store" });
        if (!res.ok) throw new Error();
        const { events = [] } = await res.json();
        listEl.innerHTML = events.length
            ? events
                  .map((e) => {
                      const [icon, text] = describeEvent(e);
                      return `<li class="card-history-item">
                <span class="card-history-icon" aria-hidden="true"><i data-lucide="${icon}" class="icon-sm"></i></span>
                <span class="card-history-text">${escapeHtml(text)}</span>
                <time class="card-history-when" datetime="${escapeHtml(e.at)}">${escapeHtml(when(e.at))}</time>
            </li>`;
                  })
                  .join("")
            : `<li class="card-history-empty">No history yet.</li>`;
        if (typeof lucide !== "undefined") lucide.createIcons({ node: listEl });
    } catch {
        listEl.innerHTML = `<li class="card-history-empty">Couldn't load the history.</li>`;
    }
}
