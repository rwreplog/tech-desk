/** Clamp/parse helpers for profile settings. */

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
    const days = [...new Set(arr.map((d) => parseInt(String(d), 10)).filter((d) => d >= 0 && d <= 6))].sort((a, b) => a - b);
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
/** Interface size: 0 = Auto (grows a little on big monitors), otherwise a fixed 85–160%. */
function clampUIFontScalePct(v) {
    if (v === undefined || v === null || v === "") return 0;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n) || n === 0) return 0;
    return Math.min(160, Math.max(85, n));
}

/** Server's own zone; used when Settings has no (or an invalid) time zone. */
const SYSTEM_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** IANA zone name (e.g. "Europe/London"); falls back to the server's zone. */
function normalizeTimeZone(raw) {
    const tz = String(raw ?? "").trim();
    if (!tz) return SYSTEM_TIME_ZONE;
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: tz });
        return tz;
    } catch {
        return SYSTEM_TIME_ZONE;
    }
}

/** Status keys stay fixed in data; only their display names are configurable. */
const DEFAULT_COLUMN_LABELS = { "To Do": "To Do", Doing: "Doing", Done: "Done" };

/** Accepts an object or JSON string; returns { "To Do", Doing, Done } display names (max 24 chars each). */
function parseColumnLabels(raw) {
    let obj = raw;
    if (typeof raw === "string") {
        try {
            obj = JSON.parse(raw);
        } catch {
            obj = null;
        }
    }
    const out = { ...DEFAULT_COLUMN_LABELS };
    if (obj && typeof obj === "object") {
        for (const key of Object.keys(DEFAULT_COLUMN_LABELS)) {
            const v = String(obj[key] ?? "")
                .trim()
                .slice(0, 24);
            if (v) out[key] = v;
        }
    }
    return out;
}

module.exports = {
    SYSTEM_TIME_ZONE,
    normalizeTimeZone,
    DEFAULT_COLUMN_LABELS,
    parseColumnLabels,
    clampAutoArchiveDays,
    clampWipLimitProfile,
    clampEndOfDayHour,
    clampWeeklyCsvExportHour,
    clampWeeklyCsvExportMinute,
    clampRecurringChecklistHour,
    clampRecurringChecklistMinute,
    parseRecurringChecklistDays,
    parseRecurringChecklistItems,
    clampUIFontScalePct
};
