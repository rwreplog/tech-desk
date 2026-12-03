/** Card status, snooze and subtask helpers shared by board, stats and digest routes. */
const path = require("path");
const { pathToFileURL } = require("url");
const { PUBLIC_DIR } = require("../paths");

const CARD_LINKS_MODULE_URL = pathToFileURL(path.join(PUBLIC_DIR, "js/card-links.js")).href;

let cardLinksModulePromise = null;

let cardRenderModulePromise = null;
/** public/js/card-render.js — the shared card template (server + browser). */
function getCardRenderModule() {
    if (!cardRenderModulePromise) {
        cardRenderModulePromise = import(CARD_LINKS_MODULE_URL.replace(/card-links\.js$/, "card-render.js"));
    }
    return cardRenderModulePromise;
}

function getCardLinksModule() {
    if (!cardLinksModulePromise) {
        cardLinksModulePromise = import(CARD_LINKS_MODULE_URL);
    }
    return cardLinksModulePromise;
}

/** Board column keys in order (Settings → Board → Columns; see lib/columns.js). */
function kanbanColumns() {
    return require("./columns").columnKeys();
}

/** Any board column, or Archive. */
function isValidStatus(status) {
    const s = normalizeCardStatus(status);
    return s === "Archive" || kanbanColumns().includes(s);
}

/** Trim status from Excel/imports so board columns and stats stay in sync. */
function normalizeCardStatus(status) {
    if (status == null) return "";
    return String(status).trim();
}

/** On a board column (not Archive). */
function isBoardKanbanRow(row) {
    return kanbanColumns().includes(normalizeCardStatus(row.Status));
}

/** Open work only: To Do or an in-progress column (dashboard “Active”, snooze/overdue context). */
function isActiveKanbanRow(row) {
    return require("./columns").isOpenStatus(row.Status);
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

let todayCache = { at: 0, value: "" };
/** Today's date (YYYY-MM-DD) in the desk's time zone; cached briefly since it reads Settings. */
function deskToday() {
    const { storeVersion } = require("../db/store"); // a save may have changed the time zone
    if (Date.now() - todayCache.at > 30000 || todayCache.version !== storeVersion()) {
        todayCache = { at: Date.now(), version: storeVersion(), value: require("./time-zone").zonedDateString() };
    }
    return todayCache.value;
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
        // Planned for today: the flag only counts on the day it was set, so the list starts fresh each morning
        Today: row.TodayDate && row.TodayDate === deskToday() ? "1" : "",
        // In this week's focus (Review → This week → Plan)
        Focus: require("./week-plan").focusIdsThisWeek().has(row.ID) ? "1" : "",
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

function archiveRowRecencyMs(row) {
    for (const key of ["CompletedAt", "CreatedAt"]) {
        const v = row[key];
        if (v == null || String(v).trim() === "") continue;
        const t = new Date(v).getTime();
        if (Number.isFinite(t)) return t;
    }
    return 0;
}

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

module.exports = {
    deskToday,
    getCardRenderModule,
    getCardLinksModule,
    kanbanColumns,
    isValidStatus,
    normalizeCardStatus,
    isBoardKanbanRow,
    isActiveKanbanRow,
    normalizeSnoozeUntilValue,
    mergeSubtasksFromEditText,
    isSnoozeActiveOnCard,
    cardToFrontend,
    archiveRowRecencyMs,
    activeDaysInColumnFromRow
};
