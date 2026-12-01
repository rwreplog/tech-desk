/** Weekly CSV export: file writer, CSV parsing for preview, and the cron schedule. */
const path = require("path");
const fs = require("fs");
const cron = require("node-cron");
const { ROOT } = require("../paths");
const {
    cardOps,
    startOfWorkWeekLocal,
    quickWinOps,
    profileOps
} = require("../db");
const { clampWeeklyCsvExportHour, clampWeeklyCsvExportMinute } = require("./settings.js");

const EXPORTS_DIR = path.join(ROOT, "exports");

const WEEKLY_EXPORT_COLUMNS = [
    "ID",
    "Title",
    "Status",
    "Priority",
    "DueDate",
    "Labels",
    "Tags",
    "Description",
    "Notes",
    "Links",
    "AhaLink",
    "CreatedAt",
    "CompletedAt",
    "TimeTracked",
    "Pinned",
    "IsBlocker",
    "IsParked",
    "ParkedAt",
    "ParkedMsAccum",
    "Subtasks",
    "SnoozeUntil",
    "RowKind"
];

function csvEscapeField(val) {
    const s = String(val ?? "");
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
}

function newYorkDateString(d = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/New_York",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    })
        .formatToParts(d)
        .reduce((acc, p) => {
            if (p.type !== "literal") acc[p.type] = p.value;
            return acc;
        }, {});
    return `${parts.year}-${parts.month}-${parts.day}`;
}

function weeklyExportQuickWinRow(w) {
    const o = Object.fromEntries(WEEKLY_EXPORT_COLUMNS.map((c) => [c, ""]));
    o.RowKind = "QuickWin";
    o.ID = w.ID;
    o.Title = w.Text ?? "";
    o.Status = "Quick win";
    o.CreatedAt = w.CreatedAt ?? "";
    return o;
}

/** Current work week (Mon 00:00 local → now). Replaces rolling 7-day lookback. */
function weeklyWorkWeekRangeMs(anchor = new Date()) {
    const start = startOfWorkWeekLocal(anchor).getTime();
    const end = anchor.getTime();
    return { start, end };
}

/** @deprecated name kept for callers; now uses Mon–now work week. */
function weeklyExportRangeMs(anchor = new Date()) {
    return weeklyWorkWeekRangeMs(anchor);
}

function cardInWeeklyExportWindow(row, startMs, endMs) {
    const created = row.CreatedAt ? new Date(row.CreatedAt).getTime() : NaN;
    const completed = row.CompletedAt ? new Date(row.CompletedAt).getTime() : NaN;
    const inCreated = Number.isFinite(created) && created >= startMs && created <= endMs;
    const inCompleted = Number.isFinite(completed) && completed >= startMs && completed <= endMs;
    return inCreated || inCompleted;
}

function quickWinInWeeklyExportWindow(w, startMs, endMs) {
    if (!w.CreatedAt) return false;
    const t = new Date(w.CreatedAt).getTime();
    return Number.isFinite(t) && t >= startMs && t <= endMs;
}

function writeWeeklyCardsExport() {
    try {
        if (!fs.existsSync(EXPORTS_DIR)) fs.mkdirSync(EXPORTS_DIR, { recursive: true });
        const anchor = new Date();
        const { start, end } = weeklyExportRangeMs(anchor);
        const allCards = cardOps.getAll();
        const rows = allCards.filter((r) => cardInWeeklyExportWindow(r, start, end));
        const winsThisWeek = quickWinOps.getAll().filter((w) => quickWinInWeeklyExportWindow(w, start, end));
        const lines = [WEEKLY_EXPORT_COLUMNS.join(",")];
        for (const r of rows) {
            lines.push(
                WEEKLY_EXPORT_COLUMNS.map((col) =>
                    col === "RowKind" ? csvEscapeField("Card") : csvEscapeField(r[col])
                ).join(",")
            );
        }
        for (const w of winsThisWeek) {
            const o = weeklyExportQuickWinRow(w);
            lines.push(WEEKLY_EXPORT_COLUMNS.map((col) => csvEscapeField(o[col])).join(","));
        }
        const fname = `kanban-weekly-${newYorkDateString(anchor)}.csv`;
        const fpath = path.join(EXPORTS_DIR, fname);
        fs.writeFileSync(fpath, lines.join("\n"), "utf8");
        console.log(
            `[weekly-export] Wrote ${rows.length} card row(s), ${winsThisWeek.length} quick win(s) (Mon–now work week) → ${fpath}`
        );
    } catch (err) {
        console.error("[weekly-export] Failed:", err.message);
    }
}

const WEEKLY_EXPORT_FILENAME_RE = /^kanban-weekly-\d{4}-\d{2}-\d{2}\.csv$/;

/** Subset of columns for in-app preview (full file still downloadable). */
const WEEKLY_PREVIEW_COLUMN_ORDER = [
    "Title",
    "Status",
    "Priority",
    "DueDate",
    "Labels",
    "CompletedAt",
    "CreatedAt",
    "RowKind"
];

function isSafeWeeklyExportBasename(name) {
    return typeof name === "string" && WEEKLY_EXPORT_FILENAME_RE.test(name);
}

/** Parse full CSV; newlines inside quoted fields do not end rows. */
function parseCsvDocument(text) {
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;
    let i = 0;
    const len = text.length;
    while (i < len) {
        const c = text[i];
        if (inQuotes) {
            if (c === '"') {
                if (i + 1 < len && text[i + 1] === '"') {
                    field += '"';
                    i += 2;
                    continue;
                }
                inQuotes = false;
                i += 1;
                continue;
            }
            field += c;
            i += 1;
            continue;
        }
        if (c === '"') {
            inQuotes = true;
            i += 1;
            continue;
        }
        if (c === ",") {
            row.push(field);
            field = "";
            i += 1;
            continue;
        }
        if (c === "\n") {
            row.push(field);
            rows.push(row);
            row = [];
            field = "";
            i += 1;
            continue;
        }
        if (c === "\r") {
            i += 1;
            continue;
        }
        field += c;
        i += 1;
    }
    row.push(field);
    if (row.length > 1 || (row.length === 1 && row[0] !== "")) {
        rows.push(row);
    }
    return rows;
}

function csvRowHasContent(row) {
    return row.some((cell) => String(cell ?? "").trim() !== "");
}

let weeklyExportCronTask = null;

function scheduleWeeklyExport() {
    if (weeklyExportCronTask) {
        try {
            weeklyExportCronTask.stop();
        } catch {
            /* ignore */
        }
        weeklyExportCronTask = null;
    }
    if (process.env.DISABLE_WEEKLY_EXPORT === "1" || process.env.DISABLE_WEEKLY_EXPORT === "true") {
        console.log("Weekly CSV export: disabled (DISABLE_WEEKLY_EXPORT env overrides Settings)");
        return;
    }
    const profile = profileOps.get();
    const enabled =
        profile.EnableWeeklyCsvExport === undefined || profile.EnableWeeklyCsvExport === null || profile.EnableWeeklyCsvExport === ""
            ? true
            : Number(profile.EnableWeeklyCsvExport) === 1;
    if (!enabled) {
        console.log("Weekly CSV export: off (Settings → Weekly CSV export)");
        return;
    }
    const hour = clampWeeklyCsvExportHour(profile.WeeklyCsvExportHour);
    const minute = clampWeeklyCsvExportMinute(profile.WeeklyCsvExportMinute);
    const cronExpr = `${minute} ${hour} * * 5`;
    weeklyExportCronTask = cron.schedule(
        cronExpr,
        () => {
            writeWeeklyCardsExport();
        },
        { timezone: "America/New_York" }
    );
    const hh = String(hour).padStart(2, "0");
    const mm = String(minute).padStart(2, "0");
    console.log(
        `Weekly CSV export: Fridays ${hh}:${mm} America/New_York → ./exports/kanban-weekly-YYYY-MM-DD.csv`
    );
}

module.exports = {
    EXPORTS_DIR,
    newYorkDateString,
    WEEKLY_EXPORT_FILENAME_RE,
    WEEKLY_PREVIEW_COLUMN_ORDER,
    isSafeWeeklyExportBasename,
    parseCsvDocument,
    csvRowHasContent,
    scheduleWeeklyExport
};
