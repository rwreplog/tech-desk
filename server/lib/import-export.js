/** Whole-desk JSON export, and card import from a Trello board export (.json) or a CSV. */
const { cardOps, activityOps } = require("../db");
const { loadStore, getRows } = require("../db/store");
const { getColumns, doingKeys } = require("./columns");

const MAX_IMPORT = 2000;

function allTables() {
    const store = loadStore();
    return Object.fromEntries(store.tableNames.map((name) => [name, getRows(store, name)]));
}

function exportAll() {
    return { app: "desk", version: 1, exportedAt: new Date().toISOString(), sheets: allTables() };
}

/** List/column names → board status. Anything unrecognised lands in the first column. */
function statusFromName(raw) {
    const n = String(raw || "")
        .trim()
        .toLowerCase();
    const exact = getColumns().find((c) => c.key.toLowerCase() === n || c.label.toLowerCase() === n);
    if (exact) return exact.key;
    if (/\b(done|complete[d]?|finished|shipped|closed)\b/.test(n)) return "Done";
    if (/\b(doing|in[ -]?progress|wip|active|review|testing|started)\b/.test(n)) return doingKeys()[0] || "To Do";
    if (/\barchiv/.test(n)) return "Archive";
    return "To Do";
}

function priorityFrom(raw) {
    const p = String(raw || "")
        .trim()
        .toLowerCase();
    if (/^(high|urgent|p0|p1|critical)$/.test(p)) return "High";
    if (/^(low|p3|p4|minor)$/.test(p)) return "Low";
    return "Medium";
}

function ymd(raw) {
    if (!raw) return "";
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

function cleanLabels(list) {
    return [
        ...new Set(
            list
                .map((l) =>
                    String(l || "")
                        .trim()
                        .replace(/,/g, " ")
                )
                .filter(Boolean)
        )
    ].join(",");
}

/** Trello "Export as JSON" → card drafts. Closed cards/lists are skipped. */
function fromTrello(board) {
    const lists = new Map((board.lists || []).map((l) => [l.id, l]));
    const checklists = new Map((board.checklists || []).map((c) => [c.id, c]));
    const drafts = [];
    let skipped = 0;
    for (const c of board.cards || []) {
        const list = lists.get(c.idList);
        if (c.closed || list?.closed) {
            skipped++;
            continue;
        }
        const items = (c.idChecklists || [])
            .map((id) => checklists.get(id))
            .filter(Boolean)
            .flatMap((cl) => cl.checkItems || [])
            .sort((a, b) => (a.pos || 0) - (b.pos || 0))
            .map(
                (it) =>
                    `${it.state === "complete" ? 1 : 0}:${String(it.name || "")
                        .replace(/[|\n]/g, " ")
                        .trim()}`
            );
        const status = c.dueComplete ? "Done" : statusFromName(list?.name);
        drafts.push({
            title: String(c.name || "").trim() || "Untitled",
            description: String(c.desc || ""),
            status,
            priority: "Medium",
            due_date: ymd(c.due),
            labels: cleanLabels((c.labels || []).map((l) => l.name || l.color)),
            links: c.shortUrl || c.url || "",
            subtasks: items.join("|"),
            created_at: c.dateLastActivity || new Date().toISOString(),
            completed_at: status === "Done" ? c.dateLastActivity || new Date().toISOString() : ""
        });
    }
    return { drafts, skipped, source: "Trello" };
}

/** RFC 4180-ish CSV (quoted fields, "" escapes, CRLF or LF). */
function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    const s = String(text).replace(/^\uFEFF/, "");
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (quoted) {
            if (ch === '"' && s[i + 1] === '"') {
                field += '"';
                i++;
            } else if (ch === '"') quoted = false;
            else field += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ",") {
            row.push(field);
            field = "";
        } else if (ch === "\n" || ch === "\r") {
            if (ch === "\r" && s[i + 1] === "\n") i++;
            row.push(field);
            rows.push(row);
            row = [];
            field = "";
        } else field += ch;
    }
    if (field !== "" || row.length) {
        row.push(field);
        rows.push(row);
    }
    return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
}

const CSV_COLUMNS = {
    title: ["title", "name", "task", "summary", "card name"],
    description: ["description", "desc", "details", "notes", "card description"],
    status: ["status", "list", "column", "state", "list name"],
    priority: ["priority"],
    due: ["due", "due date", "duedate", "deadline"],
    labels: ["labels", "label", "tags"],
    links: ["link", "links", "url", "card url"]
};

/** CSV with a header row; needs a title/name column. Other columns are optional (see CSV_COLUMNS). */
function fromCsv(text) {
    const rows = parseCsv(text);
    if (rows.length < 2) throw new Error("The CSV needs a header row and at least one card.");
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const col = (key) => header.findIndex((h) => CSV_COLUMNS[key].includes(h));
    const idx = Object.fromEntries(Object.keys(CSV_COLUMNS).map((k) => [k, col(k)]));
    if (idx.title === -1) throw new Error('The CSV needs a "title" (or "name") column.');
    const get = (r, k) => (idx[k] === -1 ? "" : String(r[idx[k]] ?? "").trim());
    const drafts = [];
    let skipped = 0;
    for (const r of rows.slice(1)) {
        const title = get(r, "title");
        if (!title) {
            skipped++;
            continue;
        }
        const status = statusFromName(get(r, "status"));
        drafts.push({
            title,
            description: get(r, "description"),
            status,
            priority: priorityFrom(get(r, "priority")),
            due_date: ymd(get(r, "due")),
            labels: cleanLabels(get(r, "labels").split(/[,;]/)),
            links: get(r, "links")
                .split(/\s+/)
                .filter((u) => /^https?:\/\//i.test(u))
                .join("|"),
            subtasks: "",
            created_at: new Date().toISOString(),
            completed_at: status === "Done" ? new Date().toISOString() : ""
        });
    }
    return { drafts, skipped, source: "CSV" };
}

/** Detects the format from the file name / content. */
function parseImport(filename, text) {
    const name = String(filename || "").toLowerCase();
    const trimmed = String(text || "").trim();
    if (!trimmed) throw new Error("The file is empty.");
    if (name.endsWith(".json") || trimmed.startsWith("{")) {
        let data;
        try {
            data = JSON.parse(trimmed);
        } catch {
            throw new Error("That JSON file couldn't be read.");
        }
        if (!Array.isArray(data.cards) || !Array.isArray(data.lists)) {
            throw new Error("That JSON isn't a Trello board export (Trello: Menu → Print, export and share → Export as JSON).");
        }
        return fromTrello(data);
    }
    return fromCsv(trimmed);
}

function summarize({ drafts, skipped, source }) {
    const byStatus = {};
    for (const d of drafts) byStatus[d.status] = (byStatus[d.status] || 0) + 1;
    return { source, count: drafts.length, skipped, byStatus, sample: drafts.slice(0, 5).map((d) => d.title) };
}

function importCards(parsed) {
    if (parsed.drafts.length > MAX_IMPORT)
        throw new Error(`That's ${parsed.drafts.length} cards; the limit per import is ${MAX_IMPORT}.`);
    const now = new Date().toISOString();
    const ids = cardOps.createMany(parsed.drafts.map((d) => ({ ...d, notes: "", tags: "", status_entered_at: now })));
    activityOps.create({
        action: "Imported cards",
        card_title: `${ids.length} card(s)`,
        details: `From ${parsed.source}`,
        timestamp: now
    });
    return ids.length;
}

module.exports = { allTables, exportAll, parseImport, summarize, importCards, parseCsv, statusFromName };
