/**
 * Board columns (Settings → Board → Columns).
 *
 * The ends are fixed so data and features stay meaningful: the first column is always "To Do"
 * (new cards land there) and the last is always "Done" (completed). In between are any number of
 * in-progress columns ("Doing" by default, plus e.g. "Review" or "Blocked"); they all behave like
 * Doing — aging, WIP hint, standup "Today". Cards store the column *key*; labels can change freely.
 *
 * Stored in Profile.Columns as JSON [{ key, label }]. Older desks only have Profile.ColumnLabels.
 */
const fs = require("fs");
const { DATA_FILE } = require("../paths");

const FIRST = "To Do";
const LAST = "Done";
const RESERVED = new Set([FIRST, LAST, "Archive"]);
const MAX_MIDDLE = 6;
const MAX_LABEL = 24;

function cleanLabel(v, fallback) {
    return (
        String(v ?? "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, MAX_LABEL) || fallback
    );
}

function parseJson(raw) {
    if (raw && typeof raw === "object") return raw;
    try {
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

/** Normalized column list: [{ key, label, kind: "todo"|"doing"|"done" }], always To Do … Done. */
function parseColumns(rawColumns, rawLegacyLabels) {
    const legacy = parseJson(rawLegacyLabels) || {};
    let list = parseJson(rawColumns);
    if (!Array.isArray(list) || !list.length) {
        list = [
            { key: FIRST, label: legacy[FIRST] },
            { key: "Doing", label: legacy.Doing },
            { key: LAST, label: legacy[LAST] }
        ];
    }
    const byKey = new Map();
    for (const c of list) {
        const key = cleanLabel(c?.key, "");
        if (key && !byKey.has(key)) byKey.set(key, cleanLabel(c?.label, key));
    }
    const middle = [...byKey.entries()]
        .filter(([key]) => !RESERVED.has(key))
        .slice(0, MAX_MIDDLE)
        .map(([key, label]) => ({ key, label, kind: "doing" }));
    return [
        { key: FIRST, label: byKey.get(FIRST) || cleanLabel(legacy[FIRST], FIRST), kind: "todo" },
        ...middle,
        { key: LAST, label: byKey.get(LAST) || cleanLabel(legacy[LAST], LAST), kind: "done" }
    ];
}

let cache = { mtime: -1, columns: null };

/** Current columns (cached until the workbook changes on disk). */
function getColumns() {
    let mtime = 0;
    try {
        mtime = fs.statSync(DATA_FILE).mtimeMs;
    } catch {
        /* new desk */
    }
    if (cache.columns && cache.mtime === mtime) return cache.columns;
    const { profileOps } = require("../db");
    const p = profileOps.get();
    cache = { mtime, columns: parseColumns(p.Columns, p.ColumnLabels) };
    return cache.columns;
}

function columnKeys() {
    return getColumns().map((c) => c.key);
}

function columnLabels(cols = getColumns()) {
    return Object.fromEntries(cols.map((c) => [c.key, c.label]));
}

function doingKeys() {
    return getColumns()
        .filter((c) => c.kind === "doing")
        .map((c) => c.key);
}

/** In an in-progress column (any column between To Do and Done). */
function isDoingStatus(status) {
    return doingKeys().includes(String(status ?? "").trim());
}

/** Open work: To Do or any in-progress column. */
function isOpenStatus(status) {
    const s = String(status ?? "").trim();
    return s === FIRST || isDoingStatus(s);
}

/**
 * Applies Settings input [{ key?, label }] (in board order). New middle columns get a key from their
 * label (made unique). Returns the normalized list and the keys that disappeared.
 */
function normalizeColumnsInput(input, current = getColumns()) {
    if (!Array.isArray(input)) return { columns: current, removed: [] };
    const used = new Set([FIRST, LAST, "Archive"]);
    const out = [];
    for (const c of input) {
        let key = cleanLabel(c?.key, "");
        const label = cleanLabel(c?.label, key || "Column");
        if (key === FIRST || key === LAST) {
            out.push({ key, label });
            continue;
        }
        if (!key || used.has(key)) {
            key = label;
            for (let n = 2; used.has(key); n++) key = `${label.slice(0, MAX_LABEL - 3)} ${n}`;
        }
        used.add(key);
        out.push({ key, label });
    }
    const columns = parseColumns(out, null);
    const kept = new Set(columns.map((c) => c.key));
    const removed = current.map((c) => c.key).filter((k) => !kept.has(k));
    return { columns, removed };
}

/** Where cards from a removed column go: the nearest surviving column before it (else To Do). */
function fallbackFor(removedKey, before, after) {
    const keptKeys = new Set(after.map((c) => c.key));
    const idx = before.findIndex((c) => c.key === removedKey);
    for (let i = idx - 1; i >= 0; i--) if (keptKeys.has(before[i].key)) return before[i].key;
    return FIRST;
}

module.exports = {
    FIRST,
    LAST,
    MAX_MIDDLE,
    parseColumns,
    getColumns,
    columnKeys,
    columnLabels,
    doingKeys,
    isDoingStatus,
    isOpenStatus,
    normalizeColumnsInput,
    fallbackFor
};
