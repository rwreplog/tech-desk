/**
 * Per-card history: what happened to a card and when (created, moved, completed, renamed, blocked…).
 * New events are stored on the card itself (Cards.History) by the routes that change it. Cards from
 * before that also get matching entries from the activity log (by title, following renames) plus their
 * created / completed dates, so older cards still show something useful.
 */
const log = require("./log");
const { cardOps, activityOps } = require("../db");

/** Records one event on a card. `type` is a short key the client turns into words; `detail` is free text. */
function recordCardEvent(id, type, detail = "") {
    if (id == null) return;
    try {
        cardOps.appendHistory(Number(id), { at: new Date().toISOString(), type, detail: String(detail ?? "") });
    } catch (err) {
        log.error("[card-history] could not record", type, err.message);
    }
}

function parseStored(row) {
    try {
        const list = JSON.parse(row.History || "[]");
        return Array.isArray(list) ? list.filter((e) => e && e.at && e.type) : [];
    } catch {
        return [];
    }
}

/** Every title this card has had, newest first, by walking "Renamed card" entries backwards. */
function titleChain(currentTitle, logs) {
    const titles = new Set([String(currentTitle || "")]);
    let grew = true;
    while (grew) {
        grew = false;
        for (const l of logs) {
            if (l.Action !== "Renamed card") continue;
            const to = String(l.Details || "").replace(/^→\s*/, "");
            if (titles.has(to) && !titles.has(String(l.CardTitle))) {
                titles.add(String(l.CardTitle));
                grew = true;
            }
        }
    }
    return titles;
}

/** History for one card, newest first: [{ at, type, detail }]. */
function cardHistory(id) {
    const row = cardOps.getById(Number(id));
    if (!row) return null;
    const stored = parseStored(row);
    const firstStored = stored.length ? Math.min(...stored.map((e) => new Date(e.at).getTime())) : Infinity;

    // Older events from the global activity log (kept short), only for the time before stored history began
    const logs = activityOps.getAll ? activityOps.getAll() : [];
    const titles = titleChain(row.Title, logs);
    const legacy = logs
        .filter((l) => titles.has(String(l.CardTitle)) && new Date(l.Timestamp).getTime() < firstStored)
        .map((l) => ({ at: l.Timestamp, type: "log", detail: [l.Action, l.Details].filter(Boolean).join(" ") }));

    // Stored events are already in the order they happened. Never let a clock correction, or two events
    // in the same millisecond, reorder them: each sorts no earlier than the one before it.
    let floor = -Infinity;
    const order = new Map();
    for (const e of stored) {
        const t = new Date(e.at).getTime();
        if (Number.isNaN(t)) continue;
        floor = Math.max(floor, t);
        order.set(e, floor);
    }
    const when = (e) => order.get(e) ?? new Date(e.at).getTime();

    const events = [...legacy, ...stored];
    const has = (type) =>
        events.some((e) => e.type === type || (e.type === "log" && /^Created card/.test(e.detail) && type === "created"));
    if (row.CreatedAt && !has("created")) events.push({ at: row.CreatedAt, type: "created", detail: "" });
    if (row.CompletedAt && !events.some((e) => e.type === "completed" || (e.type === "log" && /^Completed/.test(e.detail)))) {
        events.push({ at: row.CompletedAt, type: "completed", detail: "" });
    }
    return events
        .filter((e) => !Number.isNaN(new Date(e.at).getTime()))
        .reverse() // ties: later entry first (the sort is stable)
        .sort((a, b) => when(b) - when(a));
}

module.exports = { recordCardEvent, cardHistory };
