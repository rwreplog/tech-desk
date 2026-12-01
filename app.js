const express = require("express");
const bodyParser = require("body-parser");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");
const cron = require("node-cron");
const {
    initializeDatabase,
    mergeCardLinkFields,
    cardOps,
    deskFileOps,
    savedLinkOps,
    savedLinkListOps,
    musicOps,
    musicTagCatalogOps,
    calendarEventOps,
    calendarTeamOps,
    snippetOps,
    habitOps,
    scratchOps,
    extractYoutubeVideoId,
    startOfWorkWeekLocal,
    quickWinOps,
    templateOps,
    userStatsOps,
    activityOps,
    profileOps
} = require("./db");

const app = express();
const PORT = 3000;

const CARD_LINKS_MODULE_URL = pathToFileURL(path.join(__dirname, "public/js/card-links.js")).href;
let cardLinksModulePromise = null;
function getCardLinksModule() {
    if (!cardLinksModulePromise) {
        cardLinksModulePromise = import(CARD_LINKS_MODULE_URL);
    }
    return cardLinksModulePromise;
}

const KANBAN_COLUMNS = ["To Do", "Doing", "Done"];
const ALL_VALID_STATUSES = ["To Do", "Doing", "Done", "Archive"];

/** Trim status from Excel/imports so board columns and stats stay in sync. */
function normalizeCardStatus(status) {
    if (status == null) return "";
    return String(status).trim();
}

/** On visible columns: To Do, Doing, or Done (not Archive). */
function isBoardKanbanRow(row) {
    return KANBAN_COLUMNS.includes(normalizeCardStatus(row.Status));
}

/** Open work only: To Do or Doing (dashboard “Active”, snooze/overdue context). */
function isActiveKanbanRow(row) {
    const st = normalizeCardStatus(row.Status);
    return st === "To Do" || st === "Doing";
}

/** Local calendar midnight for YYYY-MM-DD (no UTC shift). */
function parseLocalDateMidnightFromYMD(dateStr) {
    if (!dateStr) return null;
    const p = String(dateStr).trim().split("-");
    if (p.length !== 3) return null;
    const y = parseInt(p[0], 10);
    const m = parseInt(p[1], 10) - 1;
    const d = parseInt(p[2], 10);
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
    const dt = new Date(y, m, d);
    return Number.isNaN(dt.getTime()) ? null : dt;
}

function normalizeSnoozeUntilValue(v) {
    if (v == null || v === "") return "";
    const s = String(v).trim();
    if (!s) return "";
    const until = parseLocalDateMidnightFromYMD(s);
    if (!until) return "";
    const y = until.getFullYear();
    const mo = String(until.getMonth() + 1).padStart(2, "0");
    const da = String(until.getDate()).padStart(2, "0");
    return `${y}-${mo}-${da}`;
}

/** Preserve done/undone state when subtasks are edited as plain newline text. */
function mergeSubtasksFromEditText(editText, existingStored) {
    const existing = String(existingStored || "")
        .split("|")
        .map((s) => {
            const colon = s.indexOf(":");
            if (colon < 0) return { done: false, text: s.trim() };
            const done = s.slice(0, colon) === "1";
            const text = s.slice(colon + 1).trim();
            return { done, text };
        })
        .filter((s) => s.text);

    const lines = String(editText || "")
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);

    const used = new Set();
    return lines
        .map((text) => {
            const idx = existing.findIndex((e, i) => !used.has(i) && e.text === text);
            if (idx >= 0) {
                used.add(idx);
                return `${existing[idx].done ? "1" : "0"}:${text}`;
            }
            return `0:${text}`;
        })
        .join("|");
}

/** Card or row with SnoozeUntil — hidden on board until this date (inclusive of wake day). */
function isSnoozeActiveOnCard(card) {
    const raw = card && (card.SnoozeUntil ?? card.snoozeUntil);
    if (!raw) return false;
    const until = parseLocalDateMidnightFromYMD(raw);
    if (!until) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return today.getTime() < until.getTime();
}

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, "public")));

initializeDatabase();

const DEFAULT_LABEL_PALETTE = [
    { name: "Frontend", color: "#5b8def" },
    { name: "Backend", color: "#34c77e" },
    { name: "Design", color: "#a855f7" },
    { name: "Infra", color: "#e8a33e" },
    { name: "Testing", color: "#ec4899" },
    { name: "Docs", color: "#14b8a6" },
    { name: "Spike", color: "#f97316" },
    { name: "Debt", color: "#e05050" }
];

/** Accept #RGB, #RRGGBB, or RRGGBB; returns #rrggbb or null. */
function normalizeLabelHex(raw) {
    if (raw == null) return null;
    let s = String(raw).trim().replace(/^#/, "");
    if (!s) return null;
    if (/^[0-9a-fA-F]{3}$/.test(s)) {
        s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    }
    if (/^[0-9a-fA-F]{6}$/.test(s)) return `#${s.toLowerCase()}`;
    return null;
}

function fallbackHexFromString(str) {
    let h = 2166136261;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    const n = (h >>> 0) & 0xffffff;
    return `#${n.toString(16).padStart(6, "0")}`;
}

function parseLabelPalette(raw) {
    if (raw == null || (typeof raw === "string" && String(raw).trim() === "")) {
        return DEFAULT_LABEL_PALETTE.map((x) => ({ ...x }));
    }

    let p;
    if (Array.isArray(raw)) {
        p = raw;
    } else if (typeof raw === "string") {
        try {
            p = JSON.parse(raw);
        } catch {
            return DEFAULT_LABEL_PALETTE.map((x) => ({ ...x }));
        }
    } else {
        return DEFAULT_LABEL_PALETTE.map((x) => ({ ...x }));
    }

    if (!Array.isArray(p) || p.length === 0) {
        return DEFAULT_LABEL_PALETTE.map((x) => ({ ...x }));
    }

    const parsed = p
        .map((x) => {
            const name = String(x.name || "").trim();
            const hex = normalizeLabelHex(x.color);
            const def = DEFAULT_LABEL_PALETTE.find((d) => d.name.toLowerCase() === name.toLowerCase());
            const color = hex || (def ? def.color : fallbackHexFromString(name));
            return { name, color };
        })
        .filter((x) => x.name);
    const seen = new Set(parsed.map((x) => x.name.toLowerCase()));
    for (const d of DEFAULT_LABEL_PALETTE) {
        if (!seen.has(d.name.toLowerCase())) {
            parsed.push({ name: d.name, color: d.color });
            seen.add(d.name.toLowerCase());
        }
    }
    return parsed;
}

/** Inline style for a label chip on the board (SSR). */
function labelChipStyle(color) {
    const m = /^#?([0-9a-fA-F]{6})$/.exec(String(color || "").trim());
    const hex = m ? `#${m[1].toLowerCase()}` : "#6b7280";
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `background:rgba(${r},${g},${b},0.16);color:${hex};border:1px solid rgba(${r},${g},${b},0.38)`;
}

function findPaletteColorForLabelName(palette, name) {
    if (name === "Unlabeled") return "#5c6075";
    const n = String(name || "").trim().toLowerCase();
    const def = palette.find((x) => String(x.name || "").trim().toLowerCase() === n);
    if (def && def.color) {
        const oh = normalizeLabelHex(def.color);
        if (oh) return oh;
    }
    return fallbackHexFromString(name);
}

/** Label counts on cards on the visible board only (To Do / Doing / Done). */
function computeLabelMix(rows) {
    const palette = parseLabelPalette(profileOps.get().LabelPalette);
    const boardRows = rows.filter(isBoardKanbanRow);
    const counts = new Map();
    for (const row of boardRows) {
        const labels = String(row.Labels || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        if (labels.length === 0) {
            counts.set("Unlabeled", (counts.get("Unlabeled") || 0) + 1);
        } else {
            for (const lab of labels) {
                counts.set(lab, (counts.get(lab) || 0) + 1);
            }
        }
    }
    const totalAssignments = [...counts.values()].reduce((a, b) => a + b, 0);
    const items = [...counts.entries()]
        .map(([name, count]) => ({
            name,
            count,
            color: findPaletteColorForLabelName(palette, name)
        }))
        .sort((a, b) => b.count - a.count);
    return { items, totalCards: boardRows.length, totalAssignments };
}

const EXPORTS_DIR = path.join(__dirname, "exports");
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

const DAILY_TODO_TITLE = "Today's TODO";
const DAILY_TODO_TIMEZONE = "America/New_York";

let weeklyExportCronTask = null;

function formatDailyTodoArchiveTitle(createdAt) {
    const d = createdAt ? new Date(createdAt) : new Date();
    if (Number.isNaN(d.getTime())) return "TODO";
    return `TODO — ${d.toLocaleDateString("en-US", { timeZone: DAILY_TODO_TIMEZONE })}`;
}

/**
 * Create a fresh "Today's TODO" card once per calendar day (US Eastern).
 * Renames any older card still titled "Today's TODO" so titles stay unique.
 */
function createDailyTodoCard() {
    const now = new Date();
    const todayYMD = newYorkDateString(now);
    const existing = cardOps.getAll().filter((c) => c.Title === DAILY_TODO_TITLE);
    const createdTodayRow = existing.find((c) => {
        if (!c.CreatedAt) return false;
        return newYorkDateString(new Date(c.CreatedAt)) === todayYMD;
    });
    if (createdTodayRow) {
        return { created: false, reason: "already_exists", renamed: [], card: cardToFrontend(createdTodayRow) };
    }

    /** @type {{ id: number, oldTitle: string, newTitle: string }[]} */
    const renamed = [];
    for (const card of existing) {
        const newTitle = formatDailyTodoArchiveTitle(card.CreatedAt);
        cardOps.updateTitle(card.ID, newTitle);
        renamed.push({ id: Number(card.ID), oldTitle: DAILY_TODO_TITLE, newTitle });
    }

    const createdAt = now.toISOString();
    const result = cardOps.create({
        title: DAILY_TODO_TITLE,
        description: "",
        status: "To Do",
        priority: "Medium",
        due_date: "",
        notes: "",
        tags: "",
        subtasks: "",
        labels: "",
        links: "",
        created_at: createdAt,
        pinned: true
    });

    const row = cardOps.getById(result.lastInsertRowid);
    activityOps.create({
        action: "Daily TODO created",
        card_title: DAILY_TODO_TITLE,
        details: "Created from board",
        timestamp: createdAt
    });

    console.log(`Daily TODO: created "${DAILY_TODO_TITLE}" (${todayYMD})`);
    return { created: true, renamed, card: cardToFrontend(row) };
}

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

/** 0–365 calendar days in Done before auto-archive; 0 = off. Default 14. */
function clampAutoArchiveDays(v) {
    if (v === undefined || v === null || v === "") return 14;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 14;
    return Math.min(365, Math.max(0, n));
}

function clampWipLimitProfile(v) {
    if (v === undefined || v === null || v === "") return 0;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 0;
    return Math.min(50, Math.max(0, n));
}

function clampEndOfDayHour(v) {
    if (v === undefined || v === null || v === "") return 17;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 17;
    return Math.min(23, Math.max(0, n));
}

function clampWeeklyCsvExportHour(v) {
    if (v === undefined || v === null || v === "") return 17;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 17;
    return Math.min(23, Math.max(0, n));
}

function clampWeeklyCsvExportMinute(v) {
    if (v === undefined || v === null || v === "") return 0;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 0;
    return Math.min(59, Math.max(0, n));
}

function clampRecurringChecklistHour(v) {
    if (v === undefined || v === null || v === "") return 9;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 9;
    return Math.min(23, Math.max(0, n));
}

function clampRecurringChecklistMinute(v) {
    if (v === undefined || v === null || v === "") return 0;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 0;
    return Math.min(59, Math.max(0, n));
}

function parseRecurringChecklistDays(raw) {
    let arr = raw;
    if (typeof raw === "string") {
        try {
            arr = JSON.parse(raw);
        } catch {
            arr = [1, 2, 3, 4, 5];
        }
    }
    if (!Array.isArray(arr)) return [1, 2, 3, 4, 5];
    const days = [...new Set(arr.map((d) => parseInt(String(d), 10)).filter((d) => d >= 0 && d <= 6))].sort(
        (a, b) => a - b
    );
    return days.length ? days : [1, 2, 3, 4, 5];
}

function parseRecurringChecklistItems(raw) {
    let arr = raw;
    if (typeof raw === "string") {
        try {
            arr = JSON.parse(raw);
        } catch {
            arr = [];
        }
    }
    if (!Array.isArray(arr)) return [];
    return arr
        .map((entry) => {
            if (typeof entry === "string") return entry.trim();
            if (entry && typeof entry.text === "string") return entry.text.trim();
            return "";
        })
        .filter(Boolean)
        .slice(0, 40);
}

/** Settings UI font scale as percentage of browser default (85–160). */
function clampUIFontScalePct(v) {
    if (v === undefined || v === null || v === "") return 100;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 100;
    return Math.min(160, Math.max(85, n));
}

/**
 * Uses Settings (Profile) unless AUTO_ARCHIVE_DONE_DAYS env is set (overrides for ops/deploy).
 */
function getAutoArchiveDoneDays() {
    const envRaw = process.env.AUTO_ARCHIVE_DONE_DAYS;
    if (envRaw !== undefined && envRaw !== "") {
        return clampAutoArchiveDays(envRaw);
    }
    const profile = profileOps.get();
    return clampAutoArchiveDays(profile.AutoArchiveDoneDays);
}

function runAutoArchiveStaleDone() {
    const days = getAutoArchiveDoneDays();
    if (days <= 0) return { archivedTitles: [] };

    const { archivedTitles } = cardOps.autoArchiveStaleDone(days);
    if (archivedTitles.length > 0) {
        const preview = archivedTitles.slice(0, 5).join(", ");
        const more = archivedTitles.length > 5 ? "…" : "";
        activityOps.create({
            action: "Auto-archived from Done",
            card_title: "",
            details: `${archivedTitles.length} task(s) (${days}+ days in Done): ${preview}${more}`,
            timestamp: new Date().toISOString()
        });
    }
    return { archivedTitles };
}

function cardToFrontend(row) {
    return {
        ID: row.ID,
        Title: row.Title,
        Description: row.Description || "",
        Status: normalizeCardStatus(row.Status),
        Priority: row.Priority || "Medium",
        DueDate: row.DueDate || "",
        AhaLink: row.AhaLink || "",
        Notes: row.Notes || "",
        Tags: row.Tags || "",
        Subtasks: row.Subtasks || "",
        Labels: row.Labels || "",
        Links: row.Links || "",
        Pinned: row.Pinned == 1 ? "1" : "",
        IsBlocker: row.IsBlocker == 1 ? "1" : "",
        IsParked: row.IsParked == 1 ? "1" : "",
        ParkedAt: row.ParkedAt || "",
        ParkedMsAccum: String(Math.max(0, Math.floor(parseInt(row.ParkedMsAccum, 10) || 0))),
        SnoozeUntil: row.SnoozeUntil || "",
        AutoArchived: row.AutoArchived == 1 ? "1" : "",
        TimeTracked: parseInt(row.TimeTracked) || 0,
        CreatedAt: row.CreatedAt || "",
        CompletedAt: row.CompletedAt || "",
        StatusEnteredAt: row.StatusEnteredAt || row.CreatedAt || ""
    };
}

app.get("/", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    runAutoArchiveStaleDone();

    const board = {};
    KANBAN_COLUMNS.forEach(col => (board[col] = []));

    const rows = cardOps.getAll();
    rows.forEach(row => {
        const card = cardToFrontend(row);
        if (board[card.Status]) {
            board[card.Status].push(card);
        }
    });

    KANBAN_COLUMNS.forEach(col => {
        board[col].sort((a, b) => {
            if (a.Pinned && !b.Pinned) return -1;
            if (!a.Pinned && b.Pinned) return 1;
            return 0;
        });
    });

    const boardVisibleCounts = {};
    let snoozedCount = 0;
    KANBAN_COLUMNS.forEach((col) => {
        boardVisibleCounts[col] = board[col].filter((c) => !isSnoozeActiveOnCard(c)).length;
        snoozedCount += board[col].filter((c) => isSnoozeActiveOnCard(c)).length;
    });

    const labelPalette = parseLabelPalette(profileOps.get().LabelPalette);
    const cardLinks = await getCardLinksModule();
    res.render("board", {
        board,
        boardVisibleCounts,
        snoozedCount,
        labelPalette,
        labelChipStyle,
        resolveLabelColor: (labelName) => findPaletteColorForLabelName(labelPalette, labelName),
        buildCardLinksHtml: cardLinks.buildCardLinksHtml,
        collectCardLinkUrls: cardLinks.collectCardLinkUrls
    });
});

app.post("/move", (req, res) => {
    const { title, newStatus } = req.body;

    const row = cardOps.getByTitle(title);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }

    let completedAt = "";
    if (newStatus === "Done") {
        completedAt = new Date().toLocaleDateString();
    } else if (newStatus === "Archive") {
        completedAt = row.CompletedAt || "";
    }
    cardOps.updateStatus(row.ID, newStatus, completedAt, {
        autoArchived: newStatus === "Archive" ? false : undefined
    });
    const updated = cardOps.getById(row.ID);

    res.json({
        completedAt: completedAt || null,
        statusEnteredAt: updated?.StatusEnteredAt || updated?.CreatedAt || null,
        clearedStatuses: newStatus === "Done"
    });
});

app.post("/create", (req, res) => {
    const {
        title,
        description,
        status,
        ahaLink,
        priority,
        dueDate,
        notes,
        tags,
        subtasks,
        labels,
        links,
        subtasksAsStored,
        createdAt: clientCreatedAt,
        completedAt,
        snoozeUntil,
        pinned,
        isBlocker,
        isParked,
        parkedAt,
        parkedMsAccum
    } = req.body;

    if (!title || !status) {
        return res.status(400).json({ error: "Missing required fields" });
    }

    const createdAt =
        clientCreatedAt != null && String(clientCreatedAt).trim() !== ""
            ? String(clientCreatedAt).trim()
            : new Date().toISOString();

    let subtasksFormatted = "";
    if (typeof subtasksAsStored === "string") {
        subtasksFormatted = subtasksAsStored;
    } else if (subtasks) {
        subtasksFormatted = subtasks
            .split("\n")
            .filter((s) => s.trim())
            .map((s) => `0:${s.trim()}`)
            .join("|");
    }

    const completedAtStr = completedAt != null ? String(completedAt) : "";
    const snoozeNorm =
        snoozeUntil !== undefined && snoozeUntil !== null
            ? normalizeSnoozeUntilValue(snoozeUntil)
            : "";

    const linksNorm = mergeCardLinkFields(links || "", ahaLink || "");

    const result = cardOps.create({
        title,
        description: description || "",
        status,
        priority: priority || "Medium",
        due_date: dueDate || "",
        aha_link: "",
        notes: notes || "",
        tags: tags || "",
        subtasks: subtasksFormatted,
        labels: labels || "",
        links: linksNorm,
        created_at: createdAt,
        completed_at: completedAtStr,
        snooze_until: snoozeNorm,
        pinned: Boolean(pinned),
        is_blocker: Boolean(isBlocker),
        is_parked: Boolean(isParked),
        parked_at: parkedAt != null ? String(parkedAt) : "",
        parked_ms_accum:
            parkedMsAccum !== undefined && parkedMsAccum !== null
                ? Math.max(0, Math.floor(Number(parkedMsAccum) || 0))
                : 0
    });

    res.json({
        id: result.lastInsertRowid,
        createdAt,
        statusEnteredAt: createdAt,
        ahaLink: "",
        priority: priority || "Medium",
        dueDate: dueDate || "",
        tags: tags || "",
        subtasks: subtasksFormatted,
        labels: labels || "",
        links: linksNorm
    });
});

app.post("/daily-todo/create", (req, res) => {
    try {
        const result = createDailyTodoCard();
        const card = result.card;
        res.json({
            created: result.created,
            reason: result.reason || null,
            renamed: result.renamed || [],
            id: card?.ID,
            title: card?.Title || DAILY_TODO_TITLE,
            createdAt: card?.CreatedAt || "",
            statusEnteredAt: card?.StatusEnteredAt || card?.CreatedAt || "",
            priority: card?.Priority || "Medium",
            dueDate: card?.DueDate || "",
            subtasks: card?.Subtasks || "",
            labels: card?.Labels || "",
            links: card?.Links || "",
            pinned: card?.Pinned === "1"
        });
    } catch (e) {
        console.error("[daily-todo/create]", e);
        res.status(500).json({ error: "Failed to create Today's TODO" });
    }
});

app.post("/update", (req, res) => {
    const { originalTitle, title, description, ahaLink, priority, dueDate, notes, tags, subtasks, labels, links, snoozeUntil } = req.body;

    if (!originalTitle) {
        return res.status(400).json({ error: "Missing original title" });
    }

    const row = cardOps.getByTitle(originalTitle);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }

    const subtasksFormatted = subtasks !== undefined
        ? mergeSubtasksFromEditText(subtasks, row.Subtasks)
        : row.Subtasks || "";

    const snoozeNorm = snoozeUntil !== undefined ? normalizeSnoozeUntilValue(snoozeUntil) : undefined;

    cardOps.update({
        id: row.ID,
        title: title || row.Title,
        description: description !== undefined ? description : (row.Description || ""),
        priority: priority || row.Priority,
        due_date: dueDate !== undefined ? dueDate : (row.DueDate || ""),
        aha_link: ahaLink !== undefined ? ahaLink : (row.AhaLink || ""),
        notes: notes !== undefined ? notes : (row.Notes || ""),
        tags: tags !== undefined ? tags : (row.Tags || ""),
        subtasks: subtasksFormatted,
        labels: labels !== undefined ? labels : (row.Labels || ""),
        links: links !== undefined ? links : (row.Links || ""),
        ...(snoozeNorm !== undefined ? { snooze_until: snoozeNorm } : {})
    });

    const updated = cardOps.getById(row.ID);
    res.json({ success: true, card: cardToFrontend(updated) });
});

app.post("/subtask", (req, res) => {
    const { title, subtaskIndex, completed } = req.body;

    const row = cardOps.getByTitle(title);
    if (!row || !row.Subtasks) {
        return res.status(404).json({ error: "Card or subtask not found" });
    }

    const subtasks = row.Subtasks.split('|');
    if (subtaskIndex >= subtasks.length) {
        return res.status(400).json({ error: "Invalid subtask index" });
    }

    const [, taskText] = subtasks[subtaskIndex].split(':');
    subtasks[subtaskIndex] = `${completed ? '1' : '0'}:${taskText}`;

    cardOps.updateSubtasks(row.ID, subtasks.join('|'));

    res.json({ success: true });
});

app.post("/subtask-add", (req, res) => {
    const { title, text } = req.body;
    const trimmed = String(text || "").trim();
    if (!title || !trimmed) {
        return res.status(400).json({ error: "Title and subtask text required" });
    }

    const row = cardOps.getByTitle(title);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }

    const parts = row.Subtasks ? row.Subtasks.split("|").filter(Boolean) : [];
    parts.push(`0:${trimmed}`);
    const joined = parts.join("|");
    cardOps.updateSubtasks(row.ID, joined);

    res.json({ success: true, subtasks: joined });
});

app.get("/activity-heatmap", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const weeks = 26;
    const rows = cardOps.getAll();
    const wins = quickWinOps.getAll();
    const counts = {};
    const details = {};

    function dayKey(isoOrDate) {
        const d = new Date(isoOrDate);
        if (Number.isNaN(d.getTime())) return null;
        const y = d.getFullYear();
        const mo = String(d.getMonth() + 1).padStart(2, "0");
        const da = String(d.getDate()).padStart(2, "0");
        return `${y}-${mo}-${da}`;
    }

    function bump(isoOrDate, bucket, title) {
        const key = dayKey(isoOrDate);
        if (!key) return;
        counts[key] = (counts[key] || 0) + 1;
        if (!details[key]) details[key] = { completions: [], wins: [] };
        const label = String(title || "").trim() || (bucket === "wins" ? "Quick win" : "Completed card");
        details[key][bucket].push(label);
    }

    rows.forEach((r) => {
        if (r.CompletedAt) bump(r.CompletedAt, "completions", r.Title);
    });
    wins.forEach((w) => {
        if (w.CreatedAt) bump(w.CreatedAt, "wins", w.Text);
    });

    res.json({ weeks, counts, details });
});

app.post("/delete", (req, res) => {
    const { title, id } = req.body;

    if (id != null && String(id).trim() !== "") {
        const numId = Number(id);
        const row = cardOps.getById(numId);
        if (!row) {
            return res.status(404).json({ error: "Card not found" });
        }
        cardOps.delete(numId);
        return res.sendStatus(200);
    }

    if (!title) {
        return res.status(400).json({ error: "Missing title or id" });
    }

    const removed = cardOps.deleteByTitle(title);
    if (!removed) {
        return res.status(404).json({ error: "Card not found" });
    }

    res.sendStatus(200);
});

// Lightweight board snapshot for removing stale cached cards from the DOM after load.
app.get("/board-sync", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const cards = cardOps
        .getAll()
        .filter(isActiveKanbanRow)
        .map((row) => ({
            id: row.ID,
            title: row.Title,
            status: normalizeCardStatus(row.Status)
        }));
    res.json({ cards });
});

function archiveRowRecencyMs(row) {
    for (const key of ["CompletedAt", "CreatedAt"]) {
        const v = row[key];
        if (v == null || String(v).trim() === "") continue;
        const t = new Date(v).getTime();
        if (Number.isFinite(t)) return t;
    }
    return 0;
}

// Archive: list archived cards (newest activity first)
app.get("/archive-cards", (req, res) => {
    const rows = cardOps.getAll();
    const archived = rows
        .filter((r) => r.Status === "Archive")
        .sort((a, b) => {
            const tb = archiveRowRecencyMs(b);
            const ta = archiveRowRecencyMs(a);
            if (tb !== ta) return tb - ta;
            const idb = Number(b.ID) || 0;
            const ida = Number(a.ID) || 0;
            return idb - ida;
        })
        .map((r) => cardToFrontend(r));
    res.json(archived);
});

// Restore from archive
app.post("/restore", (req, res) => {
    const { title, targetStatus } = req.body;
    const row = cardOps.getByTitle(title);
    if (!row) return res.status(404).json({ error: "Card not found" });

    const status = targetStatus || "To Do";
    cardOps.updateStatus(row.ID, status, "");
    res.json({ success: true, newStatus: status });
});

function deskFileToJson(row) {
    if (!row || row.ID == null) return null;
    return {
        id: row.ID,
        title: row.Title || "",
        body: row.Body != null ? String(row.Body) : "",
        createdAt: row.CreatedAt || "",
        updatedAt: row.UpdatedAt || "",
        pinned: row.Pinned === 1 || row.Pinned === "1",
        folder: String(row.Folder != null ? row.Folder : "").trim()
    };
}

app.get("/desk-files", (req, res) => {
    const rows = deskFileOps.getAll();
    const list = [...rows]
        .map((row) => deskFileToJson(row))
        .filter(Boolean)
        .sort((a, b) => {
            const pa = a.pinned ? 1 : 0;
            const pb = b.pinned ? 1 : 0;
            if (pa !== pb) return pb - pa;
            return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
        });
    res.json(list);
});

app.get("/desk-files/:id", (req, res) => {
    const row = deskFileOps.getById(req.params.id);
    if (!row) {
        return res.status(404).json({ error: "Not found" });
    }
    const json = deskFileToJson(row);
    if (!json) return res.status(404).json({ error: "Not found" });
    res.json(json);
});

app.post("/desk-files/create", (req, res) => {
    const { title, body, folder } = req.body;
    const result = deskFileOps.create({
        title: title != null ? String(title) : "Untitled",
        body: body != null ? String(body) : "",
        folder: folder != null ? String(folder) : ""
    });
    const row = deskFileOps.getById(result.lastInsertRowid);
    res.json(deskFileToJson(row));
});

app.post("/desk-files/update", (req, res) => {
    const { id, title, body, pinned, folder } = req.body;
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const numId = parseInt(String(id), 10);
    if (!Number.isFinite(numId)) {
        return res.status(400).json({ error: "Invalid id" });
    }
    const payload = { id: numId };
    if (title !== undefined) payload.title = title;
    if (body !== undefined) payload.body = body;
    if (pinned !== undefined) payload.pinned = Boolean(pinned);
    if (folder !== undefined) payload.folder = folder;
    if (Object.keys(payload).length === 1) {
        return res.status(400).json({ error: "No fields to update" });
    }
    const updated = deskFileOps.update(payload);
    if (!updated) {
        return res.status(404).json({ error: "Not found" });
    }
    res.json(deskFileToJson(updated));
});

app.post("/desk-files/delete", (req, res) => {
    const { id } = req.body;
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const r = deskFileOps.delete(id);
    if (!r.changes) {
        return res.status(404).json({ error: "Not found" });
    }
    res.json({ success: true });
});

function savedLinkToJson(row) {
    if (!row || row.ID == null) return null;
    const lid = Number(row.ListId);
    return {
        id: row.ID,
        listId: Number.isFinite(lid) && lid > 0 ? lid : 1,
        title: row.Title || "",
        url: row.Url || "",
        notes: row.Notes != null ? String(row.Notes) : "",
        tags: row.Tags != null ? String(row.Tags).trim() : "",
        createdAt: row.CreatedAt || "",
        pinned: row.Pinned === 1 || row.Pinned === "1",
        sortOrder: Number(row.SortOrder) || 0
    };
}

function savedLinkListToJson(row) {
    if (!row || row.ID == null) return null;
    return {
        id: row.ID,
        name: String(row.Name || "").trim() || "Untitled",
        sortOrder: Number(row.SortOrder) || 0
    };
}

function normalizeSavedLinkUrl(raw) {
    const s = String(raw ?? "").trim();
    if (!s) return "";
    if (/^https?:\/\//i.test(s)) return s;
    if (/^\/\//.test(s)) return `https:${s}`;
    return `https://${s}`;
}

app.get("/saved-links", (req, res) => {
    try {
        let rows = savedLinkOps.getAll();
        const rawListId = req.query.listId;
        if (rawListId !== undefined && rawListId !== null && String(rawListId).trim() !== "") {
            const lid = parseInt(String(rawListId), 10);
            if (Number.isFinite(lid) && lid > 0) {
                rows = rows.filter((r) => (Number(r.ListId) || 1) === lid);
            }
        }
        const list = [...rows]
            .map((row) => savedLinkToJson(row))
            .filter(Boolean)
            .sort((a, b) => {
                const pa = a.pinned ? 1 : 0;
                const pb = b.pinned ? 1 : 0;
                if (pa !== pb) return pb - pa;
                const sa = Number(a.sortOrder) || 0;
                const sb = Number(b.sortOrder) || 0;
                if (sa !== sb) return sa - sb;
                return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
            });
        res.json(list);
    } catch (e) {
        console.error("[saved-links]", e);
        res.status(500).json({ error: "Failed to load links" });
    }
});

app.get("/saved-link-lists", (req, res) => {
    try {
        const rows = savedLinkListOps.getAll();
        const list = rows.map((row) => savedLinkListToJson(row)).filter(Boolean);
        res.json(list);
    } catch (e) {
        console.error("[saved-link-lists]", e);
        res.status(500).json({ error: "Failed to load link lists" });
    }
});

app.post("/saved-link-lists/create", (req, res) => {
    const { name } = req.body || {};
    try {
        const result = savedLinkListOps.create({ name });
        if (!result) {
            return res.status(400).json({ error: "Name is required" });
        }
        const row = savedLinkListOps.getById(result.lastInsertRowid);
        res.json(savedLinkListToJson(row));
    } catch (e) {
        console.error("[saved-link-lists/create]", e);
        res.status(500).json({ error: "Failed to create list" });
    }
});

app.post("/saved-link-lists/update", (req, res) => {
    const { id, name } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const numId = parseInt(String(id), 10);
    if (!Number.isFinite(numId)) {
        return res.status(400).json({ error: "Invalid id" });
    }
    try {
        const updated = savedLinkListOps.update({ id: numId, name });
        if (!updated) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json(savedLinkListToJson(updated));
    } catch (e) {
        console.error("[saved-link-lists/update]", e);
        res.status(500).json({ error: "Failed to update list" });
    }
});

app.post("/saved-link-lists/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const r = savedLinkListOps.delete(id);
        if (r.error === "cannot_delete_default") {
            return res.status(400).json({ error: "Cannot delete the default list" });
        }
        if (!r.changes) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json({ success: true });
    } catch (e) {
        console.error("[saved-link-lists/delete]", e);
        res.status(500).json({ error: "Failed to delete list" });
    }
});

app.post("/saved-links/create", (req, res) => {
    const { title, url, notes, tags, listId } = req.body || {};
    const normalized = normalizeSavedLinkUrl(url);
    if (!normalized) {
        return res.status(400).json({ error: "URL is required" });
    }
    try {
        const result = savedLinkOps.create({
            title: title != null ? String(title) : "",
            url: normalized,
            notes: notes != null ? String(notes) : "",
            tags: tags != null ? String(tags) : "",
            listId
        });
        const row = savedLinkOps.getById(result.lastInsertRowid);
        res.json(savedLinkToJson(row));
    } catch (e) {
        console.error("[saved-links/create]", e);
        res.status(500).json({ error: "Failed to save link" });
    }
});

app.post("/saved-links/update", (req, res) => {
    const { id, title, url, notes, tags, pinned, listId } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const numId = parseInt(String(id), 10);
    if (!Number.isFinite(numId)) {
        return res.status(400).json({ error: "Invalid id" });
    }
    const payload = { id: numId };
    if (title !== undefined) payload.title = title;
    if (url !== undefined) {
        const normalized = normalizeSavedLinkUrl(url);
        if (!normalized) {
            return res.status(400).json({ error: "URL is required" });
        }
        payload.url = normalized;
    }
    if (notes !== undefined) payload.notes = notes;
    if (tags !== undefined) payload.tags = tags;
    if (pinned !== undefined) payload.pinned = Boolean(pinned);
    if (listId !== undefined) payload.listId = listId;
    if (Object.keys(payload).length === 1) {
        return res.status(400).json({ error: "No fields to update" });
    }
    try {
        const updated = savedLinkOps.update(payload);
        if (!updated) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json(savedLinkToJson(updated));
    } catch (e) {
        console.error("[saved-links/update]", e);
        res.status(500).json({ error: "Failed to update link" });
    }
});

app.post("/saved-links/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const r = savedLinkOps.delete(id);
        if (!r.changes) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json({ success: true });
    } catch (e) {
        console.error("[saved-links/delete]", e);
        res.status(500).json({ error: "Failed to delete link" });
    }
});

app.post("/saved-links/reorder", (req, res) => {
    const { listId, orderedIds } = req.body || {};
    const lid = parseInt(String(listId), 10);
    if (!Number.isFinite(lid) || lid < 1) {
        return res.status(400).json({ error: "Invalid list" });
    }
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
        return res.status(400).json({ error: "orderedIds required" });
    }
    try {
        const r = savedLinkOps.reorderList({ listId: lid, orderedIds });
        if (r.error === "length_mismatch" || r.error === "invalid_ids" || r.error === "invalid_list") {
            return res.status(400).json({ error: "Invalid order" });
        }
        res.json({ success: true });
    } catch (e) {
        console.error("[saved-links/reorder]", e);
        res.status(500).json({ error: "Failed to reorder links" });
    }
});

function calendarEventToJson(row) {
    if (!row) return null;
    return {
        id: Number(row.ID),
        title: row.Title != null ? String(row.Title) : "",
        personName: row.PersonName != null ? String(row.PersonName) : "",
        eventType: row.EventType != null ? String(row.EventType) : "event",
        startDate: row.StartDate != null ? String(row.StartDate) : "",
        endDate: row.EndDate != null ? String(row.EndDate) : "",
        notes: row.Notes != null ? String(row.Notes) : "",
        createdAt: row.CreatedAt != null ? String(row.CreatedAt) : "",
        updatedAt: row.UpdatedAt != null ? String(row.UpdatedAt) : ""
    };
}

app.get("/calendar-events", (req, res) => {
    try {
        res.json(calendarEventOps.getAll().map(calendarEventToJson));
    } catch (e) {
        console.error("[calendar-events]", e);
        res.status(500).json({ error: "Failed to load calendar events" });
    }
});

app.post("/calendar-events/create", (req, res) => {
    const { title, personName, eventType, startDate, endDate, notes } = req.body || {};
    try {
        const result = calendarEventOps.create({ title, personName, eventType, startDate, endDate, notes });
        if (result?.error === "invalid_start") {
            return res.status(400).json({ error: "Invalid start date" });
        }
        if (result?.error === "invalid_range") {
            return res.status(400).json({ error: "End date must be on or after start date" });
        }
        if (result?.error === "person_required") {
            return res.status(400).json({ error: "Team member name is required for PTO" });
        }
        const row = calendarEventOps.getById(result.lastInsertRowid);
        res.json(calendarEventToJson(row));
    } catch (e) {
        console.error("[calendar-events/create]", e);
        res.status(500).json({ error: "Failed to create event" });
    }
});

app.post("/calendar-events/update", (req, res) => {
    const { id, title, personName, eventType, startDate, endDate, notes } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const updated = calendarEventOps.update({ id, title, personName, eventType, startDate, endDate, notes });
        if (updated?.error === "invalid_start") {
            return res.status(400).json({ error: "Invalid start date" });
        }
        if (updated?.error === "invalid_end") {
            return res.status(400).json({ error: "Invalid end date" });
        }
        if (updated?.error === "invalid_range") {
            return res.status(400).json({ error: "End date must be on or after start date" });
        }
        if (updated?.error === "person_required") {
            return res.status(400).json({ error: "Team member name is required for PTO" });
        }
        if (!updated) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json(calendarEventToJson(updated));
    } catch (e) {
        console.error("[calendar-events/update]", e);
        res.status(500).json({ error: "Failed to update event" });
    }
});

app.post("/calendar-events/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const result = calendarEventOps.delete(id);
        if (!result.changes) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json({ ok: true });
    } catch (e) {
        console.error("[calendar-events/delete]", e);
        res.status(500).json({ error: "Failed to delete event" });
    }
});

app.get("/calendar-summary", (req, res) => {
    try {
        res.json(calendarEventOps.getSummary());
    } catch (e) {
        console.error("[calendar-summary]", e);
        res.status(500).json({ error: "Failed to load calendar summary" });
    }
});

app.post("/calendar-events/seed-holidays", (req, res) => {
    const year = req.body?.year != null ? Number(req.body.year) : new Date().getFullYear();
    try {
        const result = calendarEventOps.seedUsFederalHolidays(year);
        if (result?.error === "invalid_year") {
            return res.status(400).json({ error: "Invalid year" });
        }
        res.json(result);
    } catch (e) {
        console.error("[calendar-events/seed-holidays]", e);
        res.status(500).json({ error: "Failed to seed holidays" });
    }
});

function calendarTeamToJson(row) {
    if (!row) return null;
    return {
        id: Number(row.ID),
        name: row.Name != null ? String(row.Name) : "",
        role: row.Role != null ? String(row.Role) : "",
        notes: row.Notes != null ? String(row.Notes) : "",
        birthday: row.Birthday != null ? String(row.Birthday) : "",
        sortOrder: Number(row.SortOrder) || 0
    };
}

app.get("/calendar-team", (req, res) => {
    try {
        res.json(calendarTeamOps.getAll().map(calendarTeamToJson));
    } catch (e) {
        console.error("[calendar-team]", e);
        res.status(500).json({ error: "Failed to load team roster" });
    }
});

app.post("/calendar-team/create", (req, res) => {
    const { name, role, notes, birthday } = req.body || {};
    try {
        const result = calendarTeamOps.create({ name, role, notes, birthday });
        if (result?.error === "name_required") {
            return res.status(400).json({ error: "Name is required" });
        }
        if (result?.error === "duplicate") {
            return res.status(400).json({ error: "That name is already on the roster" });
        }
        const row = calendarTeamOps.getById(result.lastInsertRowid);
        res.json(calendarTeamToJson(row));
    } catch (e) {
        console.error("[calendar-team/create]", e);
        res.status(500).json({ error: "Failed to add team member" });
    }
});

app.post("/calendar-team/update", (req, res) => {
    const { id, name, role, notes, birthday } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const updated = calendarTeamOps.update({ id, name, role, notes, birthday });
        if (updated?.error === "name_required") {
            return res.status(400).json({ error: "Name is required" });
        }
        if (updated?.error === "duplicate") {
            return res.status(400).json({ error: "That name is already on the roster" });
        }
        if (!updated) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json(calendarTeamToJson(updated));
    } catch (e) {
        console.error("[calendar-team/update]", e);
        res.status(500).json({ error: "Failed to update team member" });
    }
});

app.post("/calendar-team/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const result = calendarTeamOps.delete(id);
        if (!result.changes) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json({ ok: true });
    } catch (e) {
        console.error("[calendar-team/delete]", e);
        res.status(500).json({ error: "Failed to remove team member" });
    }
});

function snippetToJson(row) {
    if (!row) return null;
    return {
        id: Number(row.ID),
        title: row.Title != null ? String(row.Title) : "",
        body: row.Body != null ? String(row.Body) : "",
        tags: row.Tags != null ? String(row.Tags) : "",
        pinned: row.Pinned === 1 || row.Pinned === "1",
        sortOrder: Number(row.SortOrder) || 0,
        createdAt: row.CreatedAt != null ? String(row.CreatedAt) : "",
        updatedAt: row.UpdatedAt != null ? String(row.UpdatedAt) : ""
    };
}

app.get("/snippets", (req, res) => {
    try {
        res.json(snippetOps.getAll().map(snippetToJson));
    } catch (e) {
        console.error("[snippets]", e);
        res.status(500).json({ error: "Failed to load snippets" });
    }
});

app.post("/snippets/create", (req, res) => {
    const { title, body, tags } = req.body || {};
    try {
        const result = snippetOps.create({ title, body, tags });
        const row = snippetOps.getById(result.lastInsertRowid);
        res.json(snippetToJson(row));
    } catch (e) {
        console.error("[snippets/create]", e);
        res.status(500).json({ error: "Failed to create snippet" });
    }
});

app.post("/snippets/update", (req, res) => {
    const { id, title, body, tags, pinned } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const updated = snippetOps.update({ id, title, body, tags, pinned });
        if (!updated) return res.status(404).json({ error: "Not found" });
        res.json(snippetToJson(updated));
    } catch (e) {
        console.error("[snippets/update]", e);
        res.status(500).json({ error: "Failed to update snippet" });
    }
});

app.post("/snippets/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const result = snippetOps.delete(id);
        if (!result.changes) return res.status(404).json({ error: "Not found" });
        res.json({ ok: true });
    } catch (e) {
        console.error("[snippets/delete]", e);
        res.status(500).json({ error: "Failed to delete snippet" });
    }
});

app.get("/habits", (req, res) => {
    try {
        const days = parseInt(String(req.query.days || "14"), 10);
        res.json(habitOps.getDashboard(days));
    } catch (e) {
        console.error("[habits]", e);
        res.status(500).json({ error: "Failed to load habits" });
    }
});

app.post("/habits/create", (req, res) => {
    const { title } = req.body || {};
    try {
        const result = habitOps.create({ title });
        res.json({ id: result.lastInsertRowid, ...habitOps.getDashboard(14) });
    } catch (e) {
        console.error("[habits/create]", e);
        res.status(500).json({ error: "Failed to create habit" });
    }
});

app.post("/habits/update", (req, res) => {
    const { id, title, active } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const updated = habitOps.update({ id, title, active });
        if (!updated) return res.status(404).json({ error: "Not found" });
        res.json(habitOps.getDashboard(14));
    } catch (e) {
        console.error("[habits/update]", e);
        res.status(500).json({ error: "Failed to update habit" });
    }
});

app.post("/habits/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const result = habitOps.delete(id);
        if (!result.changes) return res.status(404).json({ error: "Not found" });
        res.json(habitOps.getDashboard(14));
    } catch (e) {
        console.error("[habits/delete]", e);
        res.status(500).json({ error: "Failed to delete habit" });
    }
});

app.post("/habits/toggle", (req, res) => {
    const { habitId, date } = req.body || {};
    try {
        const result = habitOps.toggle(habitId, date);
        if (!result) return res.status(400).json({ error: "Invalid habit or date" });
        if (result.error) return res.status(400).json({ error: result.error });
        res.json({ ...result, ...habitOps.getDashboard(14) });
    } catch (e) {
        console.error("[habits/toggle]", e);
        res.status(500).json({ error: "Failed to toggle habit" });
    }
});

app.get("/scratchpad", (req, res) => {
    try {
        res.json(scratchOps.get({ autoClear: true }));
    } catch (e) {
        console.error("[scratchpad]", e);
        res.status(500).json({ error: "Failed to load scratchpad" });
    }
});

app.post("/scratchpad", (req, res) => {
    const { body } = req.body || {};
    try {
        res.json(scratchOps.save(body));
    } catch (e) {
        console.error("[scratchpad save]", e);
        res.status(500).json({ error: "Failed to save scratchpad" });
    }
});

app.post("/scratchpad/clear", (req, res) => {
    try {
        res.json(scratchOps.clear());
    } catch (e) {
        console.error("[scratchpad clear]", e);
        res.status(500).json({ error: "Failed to clear scratchpad" });
    }
});

function musicRowTitle(row) {
    const t = row.Title ?? row.title ?? row.TITLE;
    if (t != null && String(t).trim()) return String(t).trim();
    return "";
}

function musicRowUrl(row) {
    const u = row.Url ?? row.url ?? row.URL;
    return u != null ? String(u).trim() : "";
}

function musicRowVideoId(row) {
    const v = row.VideoId ?? row.videoId ?? row.VIDEOID;
    return v != null ? String(v).trim() : "";
}

function musicRowTags(row) {
    const t = row.Tags ?? row.tags ?? row.TAGS;
    return t != null ? String(t).trim() : "";
}

function musicRowSortOrder(row) {
    const s = row.SortOrder ?? row.sortOrder;
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
}

function musicTrackToJson(row) {
    const rowId = row.ID ?? row.id;
    if (!row || rowId == null) return null;
    const videoId = musicRowVideoId(row);
    let title = musicRowTitle(row);
    if (!title) title = "YouTube video";
    return {
        id: rowId,
        url: musicRowUrl(row),
        videoId,
        title,
        createdAt: row.CreatedAt || row.createdAt || "",
        tags: musicRowTags(row),
        sortOrder: musicRowSortOrder(row)
    };
}

function sortMusicJsonList(list, mode) {
    const out = [...list];
    const m = String(mode || "manual").toLowerCase();
    if (m === "added-desc") {
        out.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    } else if (m === "added-asc") {
        out.sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
    } else if (m === "title-asc") {
        out.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), undefined, { sensitivity: "base" }));
    } else {
        out.sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0));
    }
    return out;
}

const YOUTUBE_OEMBED_HEADERS = {
    "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "application/json",
    "Accept-Language": "en-US,en;q=0.9",
    Referer: "https://www.youtube.com/"
};

function oEmbedFetchOpts() {
    const signal =
        typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
            ? AbortSignal.timeout(12000)
            : undefined;
    return { headers: YOUTUBE_OEMBED_HEADERS, signal };
}

function pickTitleFromJson(j) {
    if (!j || typeof j !== "object") return null;
    const t = j.title;
    if (typeof t !== "string") return null;
    const s = t.trim();
    if (!s || /^unknown$/i.test(s)) return null;
    return s;
}

/** YouTube oEmbed (and noembed fallback) — no API key; used when saving a new Library track. */
async function fetchYoutubeOEmbedTitle(videoId, originalUrl) {
    const tryUrls = [];
    const push = (u) => {
        if (u && !tryUrls.includes(u)) tryUrls.push(u);
    };
    const trimmed = originalUrl != null ? String(originalUrl).trim() : "";
    if (trimmed) push(trimmed);
    push(`https://www.youtube.com/watch?v=${videoId}`);
    push(`https://youtu.be/${videoId}`);
    push(`https://www.youtube.com/shorts/${videoId}`);
    push(`https://www.youtube.com/embed/${videoId}`);
    push(`https://m.youtube.com/watch?v=${videoId}`);
    push(`https://music.youtube.com/watch?v=${videoId}`);

    const opts = oEmbedFetchOpts();
    for (const pageUrl of tryUrls) {
        try {
            const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(pageUrl)}&format=json`;
            const r = await fetch(oembed, opts);
            if (!r.ok) continue;
            const j = await r.json();
            const title = pickTitleFromJson(j);
            if (title) return title;
        } catch {
            /* try next URL */
        }
    }

    /* Public proxy — helps when direct YouTube oEmbed is blocked or flaky from the server. */
    for (const pageUrl of tryUrls) {
        try {
            const u = `https://noembed.com/embed?url=${encodeURIComponent(pageUrl)}`;
            const r = await fetch(u, opts);
            if (!r.ok) continue;
            const j = await r.json();
            if (j.error) continue;
            const title = pickTitleFromJson(j);
            if (title) return title;
        } catch {
            /* try next URL */
        }
    }
    return null;
}

app.get("/music", (req, res) => {
    const rows = musicOps.getAll();
    const list = [...rows].map((row) => musicTrackToJson(row)).filter(Boolean);
    const sort = req.query?.sort != null ? String(req.query.sort) : "manual";
    res.json(sortMusicJsonList(list, sort));
});

function sanitizeMusicTrackTitleFromClient(raw) {
    if (raw == null) return "";
    const s = String(raw)
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
        .replace(/\s+/g, " ")
        .trim();
    return s.slice(0, 240);
}

app.post("/music/create", async (req, res) => {
    const urlRaw = req.body?.url;
    const url = urlRaw != null ? String(urlRaw).trim() : "";
    if (!url) {
        return res.status(400).json({ error: "Missing url" });
    }
    const videoId = extractYoutubeVideoId(url);
    if (!videoId) {
        return res.status(400).json({ error: "Not a valid YouTube URL" });
    }
    const fromClient = sanitizeMusicTrackTitleFromClient(req.body?.title);
    let title = fromClient || null;
    if (!title) {
        const resolved = await fetchYoutubeOEmbedTitle(videoId, url);
        title = resolved || "YouTube video";
    }
    const tagsRaw = req.body?.tags;
    const result = musicOps.create({ url, videoId, title, tags: tagsRaw });
    if (result.error === "duplicate") {
        return res.status(409).json({ error: "That video is already in your list" });
    }
    if (result.error === "invalid_video_id") {
        return res.status(400).json({ error: "Invalid video id" });
    }
    const row = musicOps.getById(result.lastInsertRowid);
    res.json(musicTrackToJson(row));
});

app.post("/music/delete", (req, res) => {
    const { id } = req.body;
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const r = musicOps.delete(id);
    if (!r.changes) {
        return res.status(404).json({ error: "Not found" });
    }
    res.json({ success: true });
});

app.post("/music/update-title", (req, res) => {
    const id = req.body?.id;
    const titleRaw = req.body?.title;
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const title = titleRaw != null ? String(titleRaw).trim() : "";
    if (!title) {
        return res.status(400).json({ error: "Title cannot be empty" });
    }
    const row = musicOps.getById(id);
    if (!row) {
        return res.status(404).json({ error: "Not found" });
    }
    const updated = musicOps.updateTitle(id, title);
    if (!updated) {
        return res.status(404).json({ error: "Not found" });
    }
    res.json(musicTrackToJson(updated));
});

app.post("/music/update-tags", (req, res) => {
    const id = req.body?.id;
    const tagsRaw = req.body?.tags;
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const row = musicOps.getById(id);
    if (!row) {
        return res.status(404).json({ error: "Not found" });
    }
    const updated = musicOps.updateTags(id, tagsRaw != null ? String(tagsRaw) : "");
    if (!updated) {
        return res.status(404).json({ error: "Not found" });
    }
    res.json(musicTrackToJson(updated));
});

app.get("/music/tag-catalog", (req, res) => {
    res.json({ tags: musicTagCatalogOps.getAll() });
});

app.post("/music/tag-catalog", (req, res) => {
    const tagRaw = req.body?.tag != null ? req.body.tag : req.body?.name;
    const result = musicTagCatalogOps.add(tagRaw != null ? String(tagRaw) : "");
    if (result.error === "empty") {
        return res.status(400).json({ error: "Tag cannot be empty" });
    }
    if (result.error === "duplicate") {
        return res.status(409).json({ error: "That tag is already in your list" });
    }
    if (result.error === "limit") {
        return res.status(400).json({ error: "Tag list is full" });
    }
    res.json({ tags: musicTagCatalogOps.getAll() });
});

app.post("/music/tag-catalog/remove", (req, res) => {
    const tagRaw = req.body?.tag != null ? req.body.tag : req.body?.name;
    const result = musicTagCatalogOps.remove(tagRaw != null ? String(tagRaw) : "");
    if (result.error === "empty") {
        return res.status(400).json({ error: "Missing tag" });
    }
    if (result.error === "not_found") {
        return res.status(404).json({ error: "Not found" });
    }
    res.json({ tags: musicTagCatalogOps.getAll() });
});

app.post("/music/reorder", (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: "Missing ids" });
    }
    const result = musicOps.setOrder(ids);
    if (result.error) {
        return res.status(400).json({ error: "Invalid order" });
    }
    res.json({ success: true });
});

app.post("/music/delete-bulk", (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: "Missing ids" });
    }
    const r = musicOps.deleteMany(ids);
    if (!r.changes) {
        return res.status(404).json({ error: "Nothing deleted" });
    }
    res.json({ success: true, deleted: r.changes });
});

app.get("/stats", (req, res) => {
    const rows = cardOps.getAll();
    const now = new Date();
    const weekAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);

    const stats = {
        total: rows.filter(isActiveKanbanRow).length,
        toDo: rows.filter(r => normalizeCardStatus(r.Status) === "To Do").length,
        doing: rows.filter(r => normalizeCardStatus(r.Status) === "Doing").length,
        done: rows.filter(r => normalizeCardStatus(r.Status) === "Done").length,
        archived: rows.filter(r => normalizeCardStatus(r.Status) === "Archive").length,
        completedThisWeek: rows.filter(r => {
            if (!r.CompletedAt) return false;
            return new Date(r.CompletedAt) >= weekAgo;
        }).length,
        overdue: rows.filter(r => {
            const st = normalizeCardStatus(r.Status);
            if (!r.DueDate || st === "Done" || st === "Archive") return false;
            return new Date(r.DueDate) < now;
        }).length
    };

    const completedItems = rows.filter(r => r.CompletedAt && r.CreatedAt);
    if (completedItems.length > 0) {
        const totalDays = completedItems.reduce((sum, r) => {
            const created = new Date(r.CreatedAt);
            const completed = new Date(r.CompletedAt);
            return sum + (completed - created) / (1000 * 60 * 60 * 24);
        }, 0);
        stats.avgCompletionDays = Math.round(totalDays / completedItems.length * 10) / 10;
    } else {
        stats.avgCompletionDays = 0;
    }

    stats.labelMix = computeLabelMix(rows);

    res.json(stats);
});

/** Active days in the card's current column (since StatusEnteredAt, minus parked time). */
function activeDaysInColumnFromRow(row) {
    const entered = row?.StatusEnteredAt || row?.CreatedAt;
    if (!entered) return 0;
    const nowMs = Date.now();
    const enteredMs = new Date(entered).getTime();
    if (!Number.isFinite(enteredMs)) return 0;
    let parkedExcludedMs = Math.max(0, Math.floor(parseInt(row.ParkedMsAccum, 10) || 0));
    if (row.IsParked == 1 || row.IsParked === "1") {
        const pa = row.ParkedAt ? new Date(row.ParkedAt).getTime() : NaN;
        if (Number.isFinite(pa)) parkedExcludedMs += nowMs - pa;
    }
    const activeMs = Math.max(0, nowMs - enteredMs - parkedExcludedMs);
    return Math.floor(activeMs / (1000 * 60 * 60 * 24));
}

app.get("/burndown", (req, res) => {
    const rows = cardOps.getAll();
    const days = 14;
    const out = [];
    const now = new Date();

    for (let i = days - 1; i >= 0; i--) {
        const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        end.setDate(end.getDate() - i);
        const endMs = end.getTime();
        let remaining = 0;
        let completed = 0;

        rows.forEach((r) => {
            const createdMs = r.CreatedAt ? new Date(r.CreatedAt).getTime() : NaN;
            if (!Number.isFinite(createdMs) || createdMs > endMs) return;

            const completedMs = r.CompletedAt ? new Date(r.CompletedAt).getTime() : NaN;
            if (Number.isFinite(completedMs) && completedMs <= endMs) {
                completed += 1;
            } else if (normalizeCardStatus(r.Status) !== "Archive") {
                remaining += 1;
            }
        });

        out.push({
            date: end.toISOString().slice(0, 10),
            remaining,
            completed,
            openCards: [],
            completedOnDay: []
        });
        const dayEntry = out[out.length - 1];
        const dayStart = new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime();
        const dayEnd = endMs;

        rows.forEach((r) => {
            const createdMs = r.CreatedAt ? new Date(r.CreatedAt).getTime() : NaN;
            if (!Number.isFinite(createdMs) || createdMs > endMs) return;

            const completedMs = r.CompletedAt ? new Date(r.CompletedAt).getTime() : NaN;
            const title = String(r.Title || "").trim();
            if (!title) return;

            if (Number.isFinite(completedMs) && completedMs <= endMs) {
                if (completedMs >= dayStart && completedMs <= dayEnd) {
                    dayEntry.completedOnDay.push(title);
                }
            } else if (normalizeCardStatus(r.Status) !== "Archive") {
                dayEntry.openCards.push(title);
            }
        });
    }

    res.json(out.map(({ date, remaining, completed, openCards, completedOnDay }) => ({
        date,
        remaining,
        completed,
        openCards,
        completedOnDay
    })));
});

// Quick wins
app.get("/quick-wins", (req, res) => {
    const wins = quickWinOps.getThisWeek();
    res.json(wins.map(w => ({ ID: w.ID, Text: w.Text, CreatedAt: w.CreatedAt })));
});

app.post("/quick-wins", (req, res) => {
    const { text } = req.body;

    if (!text || !text.trim()) {
        return res.status(400).json({ error: "Missing text" });
    }

    const createdAt = new Date().toISOString();
    const result = quickWinOps.create(text.trim(), createdAt);

    res.json({ id: result.lastInsertRowid, text: text.trim(), createdAt });
});

app.delete("/quick-wins/:id", (req, res) => {
    const id = parseInt(req.params.id);
    const result = quickWinOps.delete(id);

    if (result.changes === 0) {
        return res.status(404).json({ error: "Quick win not found" });
    }

    res.sendStatus(200);
});

// Weekly review
app.get("/weekly-review", (req, res) => {
    const rows = cardOps.getAll();
    const wins = quickWinOps.getThisWeek();
    const now = new Date();
    const weekStart = startOfWorkWeekLocal(now);

    const completedThisWeek = rows.filter(r => {
        if (!r.CompletedAt) return false;
        return new Date(r.CompletedAt) >= weekStart;
    }).map(r => ({ title: r.Title, completedAt: r.CompletedAt, priority: r.Priority }));

    const quickWinsThisWeek = wins.map(w => ({ id: w.ID, text: w.Text, createdAt: w.CreatedAt }));

    const createdThisWeek = rows.filter(r => {
        if (!r.CreatedAt) return false;
        return new Date(r.CreatedAt) >= weekStart;
    });

    const inProgress = rows.filter(r => r.Status === "Doing")
        .map(r => ({ title: r.Title, dueDate: r.DueDate, priority: r.Priority }));

    const agingInDoing = rows
        .filter((r) => normalizeCardStatus(r.Status) === "Doing")
        .map((r) => {
            const days = activeDaysInColumnFromRow(r);
            return {
                title: r.Title,
                days,
                priority: r.Priority || "Medium",
                dueDate: r.DueDate || "",
                stale: days >= 14,
                aging: days >= 7
            };
        })
        .filter((x) => x.aging)
        .sort((a, b) => b.days - a.days);

    const overdue = rows.filter(r => {
        if (!r.DueDate || r.Status === "Done" || r.Status === "Archive") return false;
        return new Date(r.DueDate) < now;
    }).map(r => ({ title: r.Title, dueDate: r.DueDate, status: r.Status }));

    let avgDays = 0;
    const completedWithDates = rows.filter(r => r.CompletedAt && r.CreatedAt && new Date(r.CompletedAt) >= weekStart);
    if (completedWithDates.length > 0) {
        const totalDays = completedWithDates.reduce((sum, r) => {
            return sum + (new Date(r.CompletedAt) - new Date(r.CreatedAt)) / (1000 * 60 * 60 * 24);
        }, 0);
        avgDays = Math.round(totalDays / completedWithDates.length * 10) / 10;
    }

    res.json({
        weekStart: weekStart.toISOString(),
        weekEnd: now.toISOString(),
        completedThisWeek,
        quickWinsThisWeek,
        createdCount: createdThisWeek.length,
        inProgress,
        agingInDoing,
        overdue,
        avgDays
    });
});

// Paginated list of server-side weekly CSV snapshots (./exports/kanban-weekly-*.csv)
app.get("/api/weekly-exports", (req, res) => {
    try {
        const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
        const pageSize = Math.min(50, Math.max(1, parseInt(String(req.query.pageSize || "8"), 10) || 8));
        if (!fs.existsSync(EXPORTS_DIR)) {
            return res.json({ items: [], total: 0, page, pageSize });
        }
        const names = fs.readdirSync(EXPORTS_DIR).filter((n) => WEEKLY_EXPORT_FILENAME_RE.test(n));
        const withStat = names.map((filename) => {
            const fp = path.join(EXPORTS_DIR, filename);
            const st = fs.statSync(fp);
            const m = /^kanban-weekly-(\d{4}-\d{2}-\d{2})\.csv$/.exec(filename);
            return {
                filename,
                date: m ? m[1] : filename,
                size: st.size,
                mtime: st.mtimeMs
            };
        });
        withStat.sort((a, b) => b.mtime - a.mtime);
        const total = withStat.length;
        const start = (page - 1) * pageSize;
        const items = withStat.slice(start, start + pageSize);
        res.json({ items, total, page, pageSize });
    } catch (e) {
        console.error("[api/weekly-exports]", e);
        res.status(500).json({ error: "Failed to list exports" });
    }
});

// Paginated row preview for one weekly CSV (subset of columns)
app.get("/api/weekly-exports/preview", (req, res) => {
    try {
        const file = req.query.file;
        if (!isSafeWeeklyExportBasename(file)) {
            return res.status(400).json({ error: "Invalid filename" });
        }
        const fpath = path.join(EXPORTS_DIR, file);
        if (!fs.existsSync(fpath)) {
            return res.status(404).json({ error: "File not found" });
        }
        const st = fs.statSync(fpath);
        const maxBytes = 4 * 1024 * 1024;
        if (st.size > maxBytes) {
            return res.status(413).json({ error: "File too large to preview; use download." });
        }
        const content = fs.readFileSync(fpath, "utf8");
        const parsed = parseCsvDocument(content);
        if (parsed.length === 0) {
            return res.json({
                filename: file,
                columns: [],
                rows: [],
                totalDataRows: 0,
                page: 1,
                pageSize: 25
            });
        }
        const header = parsed[0];
        const colIndexMap = new Map(header.map((h, idx) => [h, idx]));
        const displayCols = [];
        const indices = [];
        for (const c of WEEKLY_PREVIEW_COLUMN_ORDER) {
            const idx = colIndexMap.get(c);
            if (idx !== undefined) {
                displayCols.push(c);
                indices.push(idx);
            }
        }
        const dataRows = parsed.slice(1).filter(csvRowHasContent);
        const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
        const pageSize = Math.min(100, Math.max(5, parseInt(String(req.query.pageSize || "25"), 10) || 25));
        const totalDataRows = dataRows.length;
        const rowStart = (page - 1) * pageSize;
        const slice = dataRows.slice(rowStart, rowStart + pageSize);
        const rows = slice.map((row) =>
            indices.map((ci) => (row[ci] != null ? String(row[ci]) : ""))
        );
        res.json({
            filename: file,
            columns: displayCols,
            rows,
            totalDataRows,
            page,
            pageSize
        });
    } catch (e) {
        console.error("[api/weekly-exports/preview]", e);
        res.status(500).json({ error: "Failed to read export" });
    }
});

app.get("/api/weekly-exports/download", (req, res) => {
    const file = req.query.file;
    if (!isSafeWeeklyExportBasename(file)) {
        return res.status(400).send("Invalid filename");
    }
    const fpath = path.join(EXPORTS_DIR, file);
    if (!fs.existsSync(fpath)) {
        return res.status(404).send("Not found");
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${file}"`);
    fs.createReadStream(fpath).pipe(res);
});

app.post("/snooze", (req, res) => {
    const { title, snoozeUntil } = req.body;
    if (!title) {
        return res.status(400).json({ error: "Missing title" });
    }
    const row = cardOps.getByTitle(title);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }
    const norm = snoozeUntil === "" || snoozeUntil == null ? "" : normalizeSnoozeUntilValue(snoozeUntil);
    cardOps.updateSnooze(row.ID, norm);
    const updated = cardOps.getById(row.ID);
    res.json({ success: true, snoozeUntil: norm, card: cardToFrontend(updated) });
});

app.get("/weekly-digest", (req, res) => {
    const rows = cardOps.getAll();
    const now = new Date();
    const weekStart = startOfWorkWeekLocal(now);
    const prevWeekStart = startOfWorkWeekLocal(new Date(weekStart.getTime() - 1));

    const createdThisWeek = rows.filter((r) => r.CreatedAt && new Date(r.CreatedAt) >= weekStart).length;
    const createdPrevWeek = rows.filter((r) => {
        if (!r.CreatedAt) return false;
        const t = new Date(r.CreatedAt);
        return t >= prevWeekStart && t < weekStart;
    }).length;

    const completedThisWeekRows = rows.filter((r) => r.CompletedAt && new Date(r.CompletedAt) >= weekStart);
    const completedPrevWeekRows = rows.filter((r) => {
        if (!r.CompletedAt) return false;
        const t = new Date(r.CompletedAt);
        return t >= prevWeekStart && t < weekStart;
    });

    const labelCounts = new Map();
    for (const r of completedThisWeekRows) {
        const labels = String(r.Labels || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        if (labels.length === 0) {
            labelCounts.set("Unlabeled", (labelCounts.get("Unlabeled") || 0) + 1);
        } else {
            for (const l of labels) {
                labelCounts.set(l, (labelCounts.get(l) || 0) + 1);
            }
        }
    }
    const topLabelsCompleted = [...labelCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([name, count]) => ({ name, count }));

    const wins = quickWinOps.getThisWeek();
    const us = userStatsOps.get();

    const doing = rows
        .filter((r) => normalizeCardStatus(r.Status) === "Doing")
        .map((r) => ({
            title: r.Title,
            priority: r.Priority || "Medium",
            dueDate: r.DueDate || "",
            daysSinceCreated: r.CreatedAt ? Math.floor((now - new Date(r.CreatedAt)) / 86400000) : null
        }));

    const snoozedActive = rows.filter(
        (r) => isActiveKanbanRow(r) && isSnoozeActiveOnCard({ SnoozeUntil: r.SnoozeUntil })
    ).length;

    const overdueActive = rows.filter((r) => {
        if (!r.DueDate || !isActiveKanbanRow(r)) return false;
        const st = normalizeCardStatus(r.Status);
        if (st === "Done") return false;
        return new Date(r.DueDate) < now;
    }).length;

    res.json({
        periodLabel: `Rolling 7 days · ${now.toLocaleDateString()}`,
        createdThisWeek,
        createdPrevWeek,
        completedCount: completedThisWeekRows.length,
        completedPrevCount: completedPrevWeekRows.length,
        quickWinsCount: wins.length,
        topLabelsCompleted,
        streak: parseInt(us.Streak, 10) || 0,
        xp: parseInt(us.XP, 10) || 0,
        level: parseInt(us.Level, 10) || 1,
        totalCompleted: parseInt(us.TotalCompleted, 10) || 0,
        doing,
        doingCount: doing.length,
        overdueActive,
        snoozedActive
    });
});

// Templates
app.get("/templates", (req, res) => {
    const templates = templateOps.getAll();
    res.json(templates.map(t => ({
        ID: t.ID,
        Name: t.Name,
        Description: t.Description || "",
        Priority: t.Priority || "Medium",
        Tags: t.Tags || "",
        Labels: t.Labels || "",
        Subtasks: t.Subtasks || ""
    })));
});

app.post("/templates", (req, res) => {
    const { name, description, priority, tags, labels, subtasks } = req.body;

    if (!name || !name.trim()) {
        return res.status(400).json({ error: "Template name is required" });
    }

    const result = templateOps.create({
        name: name.trim(),
        description: description || "",
        priority: priority || "Medium",
        tags: tags || "",
        labels: labels || "",
        subtasks: subtasks || ""
    });

    res.json({ id: result.lastInsertRowid, name: name.trim() });
});

app.delete("/templates/:id", (req, res) => {
    const id = parseInt(req.params.id);
    const result = templateOps.delete(id);

    if (result.changes === 0) {
        return res.status(404).json({ error: "Template not found" });
    }

    res.sendStatus(200);
});

// Pin toggle
app.post("/pin", (req, res) => {
    const { title, pinned } = req.body;

    const row = cardOps.getByTitle(title);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }

    cardOps.updatePin(row.ID, pinned ? 1 : 0);
    res.json({ success: true, pinned });
});

// Daily standup
app.get("/standup", (req, res) => {
    const rows = cardOps.getAll();
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    const completedYesterday = rows.filter(r => {
        if (!r.CompletedAt) return false;
        const completed = new Date(r.CompletedAt);
        const completedDate = new Date(completed.getFullYear(), completed.getMonth(), completed.getDate());
        return completedDate.getTime() === yesterday.getTime();
    }).map(r => ({ title: r.Title, priority: r.Priority }));

    const inProgress = rows.filter(r => r.Status === "Doing")
        .map(r => ({ title: r.Title, priority: r.Priority, dueDate: r.DueDate }));

    const blockers = rows.filter(r => {
        if (r.Status === "Done" || r.Status === "Archive") return false;
        if (r.IsBlocker == 1) return true;
        if (!r.DueDate) return false;
        const parts = String(r.DueDate).split('-');
        if (parts.length !== 3) return false;
        const dueDate = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
        return dueDate < today;
    }).map(r => ({ title: r.Title, dueDate: r.DueDate, status: r.Status, isExplicitBlocker: r.IsBlocker == 1 }));

    res.json({ yesterday: completedYesterday, today: inProgress, blockers });
});

// Save weekly review
app.post("/save-review", (req, res) => {
    const { content, filename } = req.body;

    if (!content || !filename) {
        return res.status(400).json({ error: "Missing content or filename" });
    }

    const reviewDir = path.join(__dirname, "weekly_review");
    if (!fs.existsSync(reviewDir)) {
        fs.mkdirSync(reviewDir, { recursive: true });
    }

    const filePath = path.join(reviewDir, filename);

    try {
        fs.writeFileSync(filePath, content, "utf8");
        res.json({ success: true, path: filePath });
    } catch (error) {
        res.status(500).json({ error: "Error saving file: " + error.message });
    }
});

// User stats
const ACHIEVEMENTS = [
    { id: "first_task", name: "First Steps", desc: "Complete your first task", icon: "crosshair", check: (s) => s.TotalCompleted >= 1 },
    { id: "ten_tasks", name: "Getting Things Done", desc: "Complete 10 tasks", icon: "check-circle-2", check: (s) => s.TotalCompleted >= 10 },
    { id: "fifty_tasks", name: "Productivity Pro", desc: "Complete 50 tasks", icon: "rocket", check: (s) => s.TotalCompleted >= 50 },
    { id: "hundred_tasks", name: "Centurion", desc: "Complete 100 tasks", icon: "infinity", check: (s) => s.TotalCompleted >= 100 },
    { id: "streak_3", name: "On a Roll", desc: "3-day streak", icon: "flame", check: (s) => s.Streak >= 3 },
    { id: "streak_7", name: "Week Warrior", desc: "7-day streak", icon: "zap", check: (s) => s.Streak >= 7 },
    { id: "streak_30", name: "Unstoppable", desc: "30-day streak", icon: "crown", check: (s) => s.Streak >= 30 },
    { id: "level_5", name: "Rising Star", desc: "Reach level 5", icon: "star", check: (s) => calculateLevel(s.XP || 0).level >= 5 },
    { id: "level_10", name: "Veteran", desc: "Reach level 10", icon: "trophy", check: (s) => calculateLevel(s.XP || 0).level >= 10 }
];

function calculateLevel(xp) {
    let level = 1;
    let xpNeeded = 100;
    let totalXpNeeded = 0;
    while (xp >= totalXpNeeded + xpNeeded) {
        totalXpNeeded += xpNeeded;
        level++;
        xpNeeded = 100 + (level - 1) * 50;
    }
    return { level, currentXp: xp - totalXpNeeded, xpToNextLevel: xpNeeded };
}

app.get("/user-stats", (req, res) => {
    const stats = userStatsOps.get();
    const levelInfo = calculateLevel(stats.XP || 0);
    const unlockedAchievements = stats.Achievements ? String(stats.Achievements).split(",") : [];

    res.json({
        streak: stats.Streak || 0,
        xp: stats.XP || 0,
        level: levelInfo.level,
        currentXp: levelInfo.currentXp,
        xpToNextLevel: levelInfo.xpToNextLevel,
        totalCompleted: stats.TotalCompleted || 0,
        achievements: ACHIEVEMENTS.map(a => ({
            id: a.id, name: a.name, desc: a.desc, icon: a.icon,
            unlocked: unlockedAchievements.includes(a.id)
        }))
    });
});

app.post("/add-xp", (req, res) => {
    const { amount, reason } = req.body;
    const stats = userStatsOps.get();

    const today = new Date().toDateString();
    const lastCompletion = stats.LastCompletionDate || "";

    let newStreak = stats.Streak || 0;
    if (lastCompletion) {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        if (lastCompletion === yesterday.toDateString()) {
            newStreak = (stats.Streak || 0) + 1;
        } else if (lastCompletion !== today) {
            newStreak = 1;
        }
    } else {
        newStreak = 1;
    }

    const newXp = (stats.XP || 0) + amount;
    const newTotalCompleted = reason === "task_complete" ? (stats.TotalCompleted || 0) + 1 : stats.TotalCompleted || 0;

    const updatedStats = {
        Streak: newStreak,
        XP: newXp,
        Level: calculateLevel(newXp).level,
        LastCompletionDate: today,
        TotalCompleted: newTotalCompleted,
        Achievements: stats.Achievements || ""
    };

    // Check achievements
    const unlockedAchievements = updatedStats.Achievements ? String(updatedStats.Achievements).split(",").filter(a => a) : [];
    const newAchievements = [];

    ACHIEVEMENTS.forEach(a => {
        if (!unlockedAchievements.includes(a.id) && a.check(updatedStats)) {
            unlockedAchievements.push(a.id);
            newAchievements.push({ id: a.id, name: a.name, desc: a.desc, icon: a.icon });
        }
    });

    updatedStats.Achievements = unlockedAchievements.join(",");

    userStatsOps.update({
        streak: updatedStats.Streak,
        xp: updatedStats.XP,
        level: updatedStats.Level,
        last_completion_date: updatedStats.LastCompletionDate,
        total_completed: updatedStats.TotalCompleted,
        achievements: updatedStats.Achievements
    });

    const levelInfo = calculateLevel(newXp);

    res.json({
        streak: newStreak,
        xp: newXp,
        level: levelInfo.level,
        currentXp: levelInfo.currentXp,
        xpToNextLevel: levelInfo.xpToNextLevel,
        newAchievements
    });
});

// Activity log
app.get("/activity-log", (req, res) => {
    const logs = activityOps.getRecent();
    res.json(logs.map(l => ({
        ID: l.ID,
        Action: l.Action,
        CardTitle: l.CardTitle,
        Details: l.Details,
        Timestamp: l.Timestamp
    })));
});

app.post("/activity-log", (req, res) => {
    const { action, cardTitle, details } = req.body;

    activityOps.create({
        action,
        card_title: cardTitle || "",
        details: details || "",
        timestamp: new Date().toISOString()
    });

    res.json({ success: true });
});

// Blocker toggle
app.post("/blocker", (req, res) => {
    const { title, isBlocker } = req.body;

    const row = cardOps.getByTitle(title);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }

    cardOps.updateBlocker(row.ID, isBlocker ? 1 : 0);
    res.json({ success: true, isBlocker });
});

// Parked toggle — pauses "days in column" aging while parked (accumulates excluded ms in ParkedMsAccum).
app.post("/parked", (req, res) => {
    const { title, isParked: wantParkedRaw } = req.body;

    const row = cardOps.getByTitle(title);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }

    const wantParked = Boolean(wantParkedRaw);
    const wasParked = row.IsParked == 1;
    let accum = Math.max(0, Math.floor(parseInt(row.ParkedMsAccum, 10) || 0));
    let parkedAt = String(row.ParkedAt || "");

    if (wantParked === wasParked) {
        const updated = cardOps.getById(row.ID);
        return res.json({
            success: true,
            isParked: wasParked,
            parkedAt: updated.ParkedAt || "",
            parkedMsAccum: Math.max(0, Math.floor(parseInt(updated.ParkedMsAccum, 10) || 0)),
            card: cardToFrontend(updated)
        });
    }

    const now = Date.now();
    if (wantParked) {
        parkedAt = new Date(now).toISOString();
        cardOps.updateParked(row.ID, { isParked: 1, parkedAt, parkedMsAccum: accum });
    } else {
        const p0 = row.ParkedAt ? new Date(row.ParkedAt).getTime() : NaN;
        if (Number.isFinite(p0)) accum += Math.max(0, now - p0);
        parkedAt = "";
        cardOps.updateParked(row.ID, { isParked: 0, parkedAt: "", parkedMsAccum: accum });
    }

    const updated = cardOps.getById(row.ID);
    res.json({
        success: true,
        isParked: updated.IsParked == 1,
        parkedAt: updated.ParkedAt || "",
        parkedMsAccum: Math.max(0, Math.floor(parseInt(updated.ParkedMsAccum, 10) || 0)),
        card: cardToFrontend(updated)
    });
});

// Profile
app.get("/profile", (req, res) => {
    const profile = profileOps.get();
    res.json({
        name: profile.Name || "",
        enableStandup: profile.EnableStandup == 1,
        enableQuickWin: profile.EnableQuickWin == 1,
        enableFocus: profile.EnableFocus == 1,
        enableReview: profile.EnableReview == 1,
        enableXP: profile.EnableXP == 1,
        enableTheme: profile.EnableTheme == 1,
        enableBreakReminder: profile.EnableBreakReminder == 1,
        enableBadges: profile.EnableBadges == 1,
        theme: profile.Theme || "default",
        autoArchiveDoneDays: clampAutoArchiveDays(profile.AutoArchiveDoneDays),
        labelPalette: parseLabelPalette(profile.LabelPalette),
        enableWeeklyCsvExport:
            profile.EnableWeeklyCsvExport === undefined ||
            profile.EnableWeeklyCsvExport === null ||
            profile.EnableWeeklyCsvExport === ""
                ? true
                : profile.EnableWeeklyCsvExport == 1,
        weeklyCsvExportHour: clampWeeklyCsvExportHour(profile.WeeklyCsvExportHour),
        weeklyCsvExportMinute: clampWeeklyCsvExportMinute(profile.WeeklyCsvExportMinute),
        enableQuickCapture: (profile.EnableQuickCapture ?? 1) == 1,
        wipLimitDoing: clampWipLimitProfile(profile.WipLimitDoing),
        enableEndOfDayPrompt: profile.EnableEndOfDayPrompt == 1,
        endOfDayPromptHour: clampEndOfDayHour(profile.EndOfDayPromptHour),
        uiFontScalePct: clampUIFontScalePct(profile.UIFontScalePct),
        enableRecurringChecklist: profile.EnableRecurringChecklist == 1,
        recurringChecklistTitle: String(profile.RecurringChecklistTitle || "Routine check-in").trim() || "Routine check-in",
        recurringChecklistSchedule:
            String(profile.RecurringChecklistSchedule || "daily").toLowerCase() === "weekly" ? "weekly" : "daily",
        recurringChecklistDays: parseRecurringChecklistDays(profile.RecurringChecklistDays),
        recurringChecklistHour: clampRecurringChecklistHour(profile.RecurringChecklistHour),
        recurringChecklistMinute: clampRecurringChecklistMinute(profile.RecurringChecklistMinute),
        recurringChecklistItems: parseRecurringChecklistItems(profile.RecurringChecklistItems)
    });
});

app.post("/profile", (req, res) => {
    const { name, enableStandup, enableQuickWin, enableFocus, enableReview,
        enableXP, enableTheme, enableBreakReminder, enableBadges, theme, autoArchiveDoneDays, labelPalette,
        enableQuickCapture, wipLimitDoing, enableEndOfDayPrompt, endOfDayPromptHour,
        enableWeeklyCsvExport, weeklyCsvExportHour, weeklyCsvExportMinute, uiFontScalePct,
        enableRecurringChecklist, recurringChecklistTitle, recurringChecklistSchedule,
        recurringChecklistDays, recurringChecklistHour, recurringChecklistMinute, recurringChecklistItems } = req.body;

    profileOps.update({
        name: name !== undefined ? name : "",
        enable_standup: enableStandup ? 1 : 0,
        enable_quick_win: enableQuickWin ? 1 : 0,
        enable_focus: enableFocus ? 1 : 0,
        enable_review: enableReview ? 1 : 0,
        enable_xp: enableXP ? 1 : 0,
        enable_theme: enableTheme ? 1 : 0,
        enable_break_reminder: enableBreakReminder ? 1 : 0,
        enable_badges: enableBadges ? 1 : 0,
        theme: theme || "default",
        auto_archive_done_days: autoArchiveDoneDays,
        label_palette: labelPalette !== undefined ? labelPalette : undefined,
        enable_quick_capture: enableQuickCapture ? 1 : 0,
        wip_limit_doing: clampWipLimitProfile(wipLimitDoing),
        enable_end_of_day_prompt: enableEndOfDayPrompt ? 1 : 0,
        end_of_day_prompt_hour: clampEndOfDayHour(endOfDayPromptHour),
        enable_weekly_csv_export: enableWeeklyCsvExport ? 1 : 0,
        weekly_csv_export_hour: clampWeeklyCsvExportHour(weeklyCsvExportHour),
        weekly_csv_export_minute: clampWeeklyCsvExportMinute(weeklyCsvExportMinute),
        ui_font_scale_pct: clampUIFontScalePct(uiFontScalePct),
        enable_recurring_checklist: enableRecurringChecklist ? 1 : 0,
        recurring_checklist_title: recurringChecklistTitle,
        recurring_checklist_schedule: recurringChecklistSchedule,
        recurring_checklist_days: recurringChecklistDays,
        recurring_checklist_hour: clampRecurringChecklistHour(recurringChecklistHour),
        recurring_checklist_minute: clampRecurringChecklistMinute(recurringChecklistMinute),
        recurring_checklist_items: recurringChecklistItems
    });

    scheduleWeeklyExport();

    res.json({ success: true });
});

app.listen(PORT, () => {
    scheduleWeeklyExport();
    runAutoArchiveStaleDone();
    const ad = getAutoArchiveDoneDays();
    const envOverride =
        process.env.AUTO_ARCHIVE_DONE_DAYS !== undefined && process.env.AUTO_ARCHIVE_DONE_DAYS !== "";
    console.log(`Kanban running at http://localhost:${PORT}`);
    if (envOverride) {
        console.log(
            ad > 0
                ? `Auto-archive: ${ad} day(s) in Done (AUTO_ARCHIVE_DONE_DAYS env overrides Settings)`
                : "Auto-archive: disabled (AUTO_ARCHIVE_DONE_DAYS=0)"
        );
    } else {
        console.log(
            ad > 0
                ? `Auto-archive: ${ad} day(s) in Done (Settings → change in app; 0 = off)`
                : "Auto-archive: off (Settings: 0 days, or set AUTO_ARCHIVE_DONE_DAYS)"
        );
    }
});
