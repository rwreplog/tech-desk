/**
 * Undo for deletes: keeps the rows a delete removed in memory for a while and puts them back unchanged
 * (same ID, pins, dates and place in the list).
 */
const crypto = require("node:crypto");
const { loadStore, getRows, setRows, saveStore, nextId } = require("./store");

const KEEP_MS = 10 * 60 * 1000;
const KEEP_MAX = 50;

/** Per table: `unique` may not appear twice, `renumbered` tables close the gap in SortOrder after a delete. */
const TABLES = {
    Cards: {},
    SavedLinks: {},
    CalendarEvents: {},
    CalendarTeam: { unique: "Name", renumbered: true },
    MusicTracks: { unique: "VideoId", renumbered: true }
};

const removed = new Map(); // token → { table, rows: [{ row, index }], at }

/** Runs `fn` (a delete on `table`) and returns { result, undo }; `undo` is a token, or null if nothing was deleted. */
function withUndo(table, fn) {
    const before = getRows(loadStore(), table);
    const result = fn();
    const left = new Set(getRows(loadStore(), table).map((r) => Number(r.ID)));
    const rows = before.map((row, index) => ({ row, index })).filter(({ row }) => !left.has(Number(row.ID)));
    if (!rows.length) return { result, undo: null };
    const undo = crypto.randomUUID();
    removed.set(undo, { table, rows, at: Date.now() });
    while (removed.size > KEEP_MAX) removed.delete(removed.keys().next().value);
    return { result, undo };
}

/** Returns { restored } or { error: "expired" | "duplicate" }. A token works once. */
function undoDelete(token) {
    const entry = removed.get(token);
    if (!entry || Date.now() - entry.at > KEEP_MS) {
        removed.delete(token);
        return { error: "expired" };
    }
    const { unique, renumbered } = TABLES[entry.table];
    const store = loadStore();
    const rows = getRows(store, entry.table);
    const key = (r) => String(r[unique] ?? "").toLowerCase();
    if (unique && entry.rows.some(({ row }) => rows.some((r) => key(r) === key(row)))) return { error: "duplicate" };

    const bySortOrder = [...entry.rows].sort((a, b) => (Number(a.row.SortOrder) || 0) - (Number(b.row.SortOrder) || 0));
    if (renumbered) {
        for (const { row } of bySortOrder) {
            const at = Number(row.SortOrder) || 0;
            for (const r of rows) if ((Number(r.SortOrder) || 0) >= at) r.SortOrder = (Number(r.SortOrder) || 0) + 1;
            rows.push({ ...row }); // counts towards the next one's place; taken out again below
        }
        rows.splice(rows.length - bySortOrder.length);
    }
    const lists = entry.table === "SavedLinks" ? new Set(getRows(store, "SavedLinkLists").map((l) => Number(l.ID))) : null;
    for (const { row, index } of entry.rows) {
        const back = { ...row };
        if (rows.some((r) => Number(r.ID) === Number(back.ID))) back.ID = nextId(rows);
        if (lists && !lists.has(Number(back.ListId))) back.ListId = 1; // its list was deleted meanwhile
        rows.splice(Math.min(index, rows.length), 0, back);
    }
    setRows(store, entry.table, rows);
    saveStore(store);
    removed.delete(token);
    return { restored: entry.rows.length };
}

module.exports = { withUndo, undoDelete };
