/**
 * SQLite storage (Node's built-in node:sqlite). One table per kind of record, e.g. Cards, DeskFiles.
 *
 * The *Ops modules work on whole tables: loadStore() → getRows() → change → setRows() → saveStore().
 * saveStore() compares with what is on disk and writes only the rows that changed, in one transaction.
 * Columns are added the first time a row uses them, so a new field needs no migration.
 */
const log = require("../lib/log");
const fs = require("fs");
const { DatabaseSync } = require("node:sqlite");
const { DATA_FILE, LEGACY_XLSX } = require("../paths");

const DEFAULT_LABEL_PALETTE_JSON = JSON.stringify([
    { name: "Frontend", color: "#5b8def" },
    { name: "Backend", color: "#34c77e" },
    { name: "Design", color: "#a855f7" },
    { name: "Infra", color: "#e8a33e" },
    { name: "Testing", color: "#ec4899" },
    { name: "Docs", color: "#14b8a6" },
    { name: "Spike", color: "#f97316" },
    { name: "Debt", color: "#e05050" }
]);

const BASE_TABLES = [
    "Cards",
    "QuickWins",
    "Templates",
    "ActivityLog",
    "DeskFiles",
    "MusicTracks",
    "MusicTagCatalog",
    "SavedLinks",
    "CalendarEvents",
    "CalendarTeam",
    "Profile"
];

const NEW_DESK_PROFILE = {
    Name: "",
    EnableStandup: 1,
    EnableQuickWin: 1,
    EnableFocus: 1,
    EnableReview: 1,
    EnableTheme: 1,
    EnableBreakReminder: 0,
    Theme: "default",
    AutoArchiveDoneDays: 14,
    LabelPalette: DEFAULT_LABEL_PALETTE_JSON,
    EnableQuickCapture: 1,
    WipLimitDoing: 0,
    EnableEndOfDayPrompt: 0,
    EndOfDayPromptHour: 17,
    EnableWeeklyCsvExport: 1,
    WeeklyCsvExportHour: 17,
    WeeklyCsvExportMinute: 0,
    UIFontScalePct: 100
};

const quote = (name) => `"${String(name).replace(/"/g, '""')}"`;

/** JS → SQLite. Whole numbers are bound as BigInt so they are stored as INTEGER, not 5.0. */
function toSql(v) {
    if (v === undefined || v === null || (typeof v === "number" && !Number.isFinite(v))) return null;
    if (typeof v === "boolean") return v ? 1n : 0n;
    if (Number.isSafeInteger(v)) return BigInt(v);
    if (typeof v === "number" || typeof v === "string") return v;
    if (v instanceof Date) return v.toISOString();
    return JSON.stringify(v);
}

function tableNames(db) {
    return db
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
        .all()
        .map((r) => r.name);
}

function tableColumns(db, table) {
    return db
        .prepare(`PRAGMA table_info(${quote(table)})`)
        .all()
        .map((c) => c.name)
        .filter((c) => c !== "_pos");
}

/** Rows in their saved order, without the empty (NULL) fields. */
function readTable(db, table) {
    return db
        .prepare(`SELECT * FROM ${quote(table)} ORDER BY _pos`)
        .all()
        .map((r) => Object.fromEntries(Object.entries(r).filter(([k, v]) => k !== "_pos" && v !== null)));
}

function createTable(db, table) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${quote(table)} (_pos INTEGER PRIMARY KEY)`);
}

function writeTable(db, table, rows) {
    createTable(db, table);
    const columns = tableColumns(db, table);
    const known = new Set(columns.map((c) => c.toLowerCase()));
    for (const row of rows) {
        for (const key of Object.keys(row)) {
            if (known.has(key.toLowerCase())) continue;
            // No declared type: "007" stays text and 7 stays a number.
            db.exec(`ALTER TABLE ${quote(table)} ADD COLUMN ${quote(key)}`);
            known.add(key.toLowerCase());
            columns.push(key);
        }
    }
    const before = db.prepare(`SELECT * FROM ${quote(table)} ORDER BY _pos`).all();
    const put = db.prepare(
        `INSERT OR REPLACE INTO ${quote(table)} (${["_pos", ...columns].map(quote).join(", ")}) VALUES (${["_pos", ...columns].map(() => "?").join(", ")})`
    );
    rows.forEach((row, pos) => {
        const values = columns.map((c) => toSql(row[c]));
        const old = before[pos];
        const same =
            old &&
            old._pos === pos &&
            columns.every((c, i) => old[c] === (typeof values[i] === "bigint" ? Number(values[i]) : values[i]));
        if (!same) put.run(pos, ...values);
    });
    db.prepare(`DELETE FROM ${quote(table)} WHERE _pos >= ?`).run(rows.length);
}

function inTransaction(db, fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
        fn();
        db.exec("COMMIT");
    } catch (e) {
        db.exec("ROLLBACK");
        throw e;
    }
}

function openFile(file) {
    const db = new DatabaseSync(file);
    db.exec("PRAGMA busy_timeout = 4000");
    return db;
}

/** Builds a database at `file` from { tableName: rows }, then reads it back and compares every value. */
function buildDatabase(file, tables) {
    fs.rmSync(file, { force: true });
    const db = openFile(file);
    try {
        inTransaction(db, () => {
            for (const [name, rows] of Object.entries(tables)) writeTable(db, name, rows);
        });
        const plain = (v) => (typeof v === "boolean" ? Number(v) : v);
        for (const [name, rows] of Object.entries(tables)) {
            const saved = readTable(db, name);
            const matches =
                saved.length === rows.length &&
                rows.every((row, i) => {
                    const filled = Object.entries(row).filter(([, v]) => toSql(v) !== null);
                    return filled.length === Object.keys(saved[i]).length && filled.every(([k, v]) => saved[i][k] === plain(v));
                });
            if (!matches) throw new Error(`The copy of "${name}" doesn't match the original, so nothing was changed.`);
        }
    } catch (e) {
        db.close();
        fs.rmSync(file, { force: true });
        throw e;
    }
    db.close();
}

/** First start after the move to SQLite: copy the workbook in. The .xlsx is only read, never changed. */
function importLegacyWorkbook() {
    const { readWorkbook } = require("../lib/excel");
    const tmp = `${DATA_FILE}.${process.pid}.tmp`;
    const tables = readWorkbook(fs.readFileSync(LEGACY_XLSX));
    buildDatabase(tmp, tables);
    fs.renameSync(tmp, DATA_FILE);
    const rows = Object.values(tables).reduce((n, t) => n + t.length, 0);
    log.info(`Imported ${rows} rows from ${LEGACY_XLSX} into ${DATA_FILE}. The workbook was not changed and is no longer used.`);
}

let connection = null;
let version = 0;

function getDb() {
    if (connection) return connection;
    // An empty file is what a crash during the very first open leaves behind; it holds no desk.
    const isNew = !fs.existsSync(DATA_FILE) || fs.statSync(DATA_FILE).size === 0;
    const hasLegacy = isNew && LEGACY_XLSX && fs.existsSync(LEGACY_XLSX);
    if (hasLegacy) importLegacyWorkbook();
    connection = openFile(DATA_FILE);
    if (isNew && !hasLegacy) writeTable(connection, "Profile", [NEW_DESK_PROFILE]);
    for (const t of BASE_TABLES) createTable(connection, t);
    ensureSavedLinkListInfrastructure(loadStore());
    return connection;
}

/** Closes the file (shutdown, or before a restore replaces it). The next loadStore() reopens it. */
function closeStore() {
    connection?.close();
    connection = null;
    version++;
}

/** Changes whenever this process saves; lets callers cache derived values. */
function storeVersion() {
    return version;
}

function loadStore() {
    const db = getDb();
    return {
        pending: new Map(),
        get tableNames() {
            return [...new Set([...tableNames(db), ...this.pending.keys()])];
        }
    };
}

function ensureSavedLinkListInfrastructure(store) {
    let disk = false;
    let lists = getRows(store, "SavedLinkLists");
    if (lists.length === 0) {
        setRows(store, "SavedLinkLists", [{ ID: 1, Name: "General", SortOrder: 0 }]);
        disk = true;
        lists = getRows(store, "SavedLinkLists");
    }
    const links = getRows(store, "SavedLinks");
    let linkDirty = false;
    const nextLinks = links.map((r) => {
        const o = { ...r };
        const lid = Number(o.ListId);
        if (!Number.isFinite(lid) || lid < 1) {
            o.ListId = 1;
            linkDirty = true;
        }
        return o;
    });
    if (linkDirty) {
        setRows(store, "SavedLinks", nextLinks);
        disk = true;
    }
    const linksForSort = getRows(store, "SavedLinks");
    const needsSortMigrate =
        linksForSort.length > 0 &&
        linksForSort.some((r) => {
            const s = Number(r.SortOrder);
            return !Number.isFinite(s);
        });
    if (needsSortMigrate) {
        const byList = new Map();
        for (const r of linksForSort) {
            const lid = Number(r.ListId) || 1;
            if (!byList.has(lid)) byList.set(lid, []);
            byList.get(lid).push({ ...r });
        }
        const idToSort = new Map();
        for (const [, arr] of byList) {
            arr.sort((a, b) => {
                const pa = a.Pinned === 1 || a.Pinned === "1" ? 1 : 0;
                const pb = b.Pinned === 1 || b.Pinned === "1" ? 1 : 0;
                if (pa !== pb) return pb - pa;
                return new Date(b.CreatedAt || 0) - new Date(a.CreatedAt || 0);
            });
            arr.forEach((row, idx) => {
                idToSort.set(Number(row.ID), idx);
            });
        }
        const migrated = linksForSort.map((r) => {
            const so = idToSort.get(Number(r.ID));
            return { ...r, SortOrder: so !== undefined ? so : 0 };
        });
        setRows(store, "SavedLinks", migrated);
        disk = true;
    }
    if (disk) saveStore(store);
}

function saveStore(store) {
    const db = getDb();
    inTransaction(db, () => {
        for (const [name, rows] of store.pending) writeTable(db, name, rows);
    });
    store.pending.clear();
    version++;
}

function getRows(store, name) {
    if (store.pending.has(name)) return store.pending.get(name).map((r) => ({ ...r }));
    const db = getDb();
    return tableNames(db).includes(name) ? readTable(db, name) : [];
}

function setRows(store, name, rows) {
    store.pending.set(
        name,
        rows.map((r) => ({ ...r }))
    );
}

/** Writes a consistent copy of the live database to `file` (must not exist yet). */
function snapshotTo(file) {
    getDb().prepare("VACUUM INTO ?").run(file);
}

function nextId(rows) {
    if (rows.length === 0) return 1;
    return Math.max(...rows.map((r) => r.ID || 0)) + 1;
}

module.exports = {
    DEFAULT_LABEL_PALETTE_JSON,
    loadStore,
    saveStore,
    getRows,
    setRows,
    nextId,
    closeStore,
    storeVersion,
    snapshotTo,
    buildDatabase,
    tableNames,
    openFile
};
