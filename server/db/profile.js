/** Profile / settings row. */
const {
    clampAutoArchiveDays,
    clampWipLimitProfile,
    clampEndOfDayHour,
    clampWeeklyCsvExportHour,
    clampWeeklyCsvExportMinute,
    clampUIFontScalePct,
    clampRecurringChecklistHour,
    clampRecurringChecklistMinute
} = require("../lib/settings");
const { DEFAULT_LABEL_PALETTE_JSON, loadWorkbook, saveWorkbook, getSheet, setSheet } = require("./workbook");

const DEFAULT_RECURRING_CHECKLIST_ITEMS_JSON = "[]";

const DEFAULT_RECURRING_CHECKLIST_DAYS_JSON = "[1,2,3,4,5]";

function normalizeRecurringChecklistSchedule(v) {
    return String(v || "").toLowerCase() === "weekly" ? "weekly" : "daily";
}

function normalizeRecurringChecklistDaysJson(raw) {
    let arr = raw;
    if (typeof raw === "string") {
        try {
            arr = JSON.parse(raw);
        } catch {
            arr = [];
        }
    }
    if (!Array.isArray(arr)) return DEFAULT_RECURRING_CHECKLIST_DAYS_JSON;
    const days = [...new Set(arr.map((d) => parseInt(String(d), 10)).filter((d) => d >= 0 && d <= 6))].sort((a, b) => a - b);
    return JSON.stringify(days.length ? days : [1, 2, 3, 4, 5]);
}

function normalizeRecurringChecklistItemsJson(raw) {
    let arr = raw;
    if (typeof raw === "string") {
        try {
            arr = JSON.parse(raw);
        } catch {
            arr = [];
        }
    }
    if (!Array.isArray(arr)) return DEFAULT_RECURRING_CHECKLIST_ITEMS_JSON;
    const items = arr
        .map((entry) => {
            if (typeof entry === "string") return entry.trim();
            if (entry && typeof entry.text === "string") return entry.text.trim();
            return "";
        })
        .filter(Boolean)
        .slice(0, 40);
    return JSON.stringify(items);
}

// --- Profile Operations ---
const profileOps = {
    get() {
        const wb = loadWorkbook();
        const profiles = getSheet(wb, "Profile");
        if (profiles.length === 0) {
            return {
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
                UIFontScalePct: 0,
                EnableRecurringChecklist: 0,
                RecurringChecklistTitle: "Routine check-in",
                RecurringChecklistSchedule: "daily",
                RecurringChecklistDays: DEFAULT_RECURRING_CHECKLIST_DAYS_JSON,
                RecurringChecklistHour: 9,
                RecurringChecklistMinute: 0,
                RecurringChecklistItems: DEFAULT_RECURRING_CHECKLIST_ITEMS_JSON,
                TimeZone: "",
                HolidayRegion: "US",
                ColumnLabels: "",
                Columns: "",
                LinkRules: "",
                EnableMusic: 1,
                EnableDueReminders: 0,
                CalendarFeeds: "",
                AppliedMigrations: ""
            };
        }
        return profiles[0];
    },
    update(p) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Profile");
        const prev = rows[0] || {};
        const archiveDays =
            p.auto_archive_done_days !== undefined && p.auto_archive_done_days !== null && p.auto_archive_done_days !== ""
                ? clampAutoArchiveDays(p.auto_archive_done_days)
                : clampAutoArchiveDays(prev.AutoArchiveDoneDays);

        const labelPaletteJson =
            p.label_palette !== undefined && p.label_palette !== null
                ? typeof p.label_palette === "string"
                    ? p.label_palette
                    : JSON.stringify(p.label_palette)
                : prev.LabelPalette || DEFAULT_LABEL_PALETTE_JSON;

        const enableQuickCapture =
            p.enable_quick_capture !== undefined && p.enable_quick_capture !== null
                ? p.enable_quick_capture
                    ? 1
                    : 0
                : (prev.EnableQuickCapture ?? 1);
        const wipLimitDoing =
            p.wip_limit_doing !== undefined && p.wip_limit_doing !== null
                ? clampWipLimitProfile(p.wip_limit_doing)
                : clampWipLimitProfile(prev.WipLimitDoing ?? 0);
        const enableEndOfDayPrompt =
            p.enable_end_of_day_prompt !== undefined && p.enable_end_of_day_prompt !== null
                ? p.enable_end_of_day_prompt
                    ? 1
                    : 0
                : (prev.EnableEndOfDayPrompt ?? 0);
        const endOfDayPromptHour =
            p.end_of_day_prompt_hour !== undefined && p.end_of_day_prompt_hour !== null
                ? clampEndOfDayHour(p.end_of_day_prompt_hour)
                : clampEndOfDayHour(prev.EndOfDayPromptHour ?? 17);

        const enableWeeklyCsvExport =
            p.enable_weekly_csv_export !== undefined && p.enable_weekly_csv_export !== null
                ? p.enable_weekly_csv_export
                    ? 1
                    : 0
                : prev.EnableWeeklyCsvExport !== undefined && prev.EnableWeeklyCsvExport !== null
                  ? prev.EnableWeeklyCsvExport
                  : 1;
        const weeklyCsvExportHour =
            p.weekly_csv_export_hour !== undefined && p.weekly_csv_export_hour !== null
                ? clampWeeklyCsvExportHour(p.weekly_csv_export_hour)
                : clampWeeklyCsvExportHour(prev.WeeklyCsvExportHour ?? 17);
        const weeklyCsvExportMinute =
            p.weekly_csv_export_minute !== undefined && p.weekly_csv_export_minute !== null
                ? clampWeeklyCsvExportMinute(p.weekly_csv_export_minute)
                : clampWeeklyCsvExportMinute(prev.WeeklyCsvExportMinute ?? 0);

        const uiFontScalePct =
            p.ui_font_scale_pct !== undefined && p.ui_font_scale_pct !== null && p.ui_font_scale_pct !== ""
                ? clampUIFontScalePct(p.ui_font_scale_pct)
                : clampUIFontScalePct(prev.UIFontScalePct);

        const enableRecurringChecklist =
            p.enable_recurring_checklist !== undefined && p.enable_recurring_checklist !== null
                ? p.enable_recurring_checklist
                    ? 1
                    : 0
                : (prev.EnableRecurringChecklist ?? 0);
        const recurringChecklistTitle =
            p.recurring_checklist_title !== undefined && p.recurring_checklist_title !== null
                ? String(p.recurring_checklist_title).trim().slice(0, 80) || "Routine check-in"
                : prev.RecurringChecklistTitle || "Routine check-in";
        const recurringChecklistSchedule =
            p.recurring_checklist_schedule !== undefined && p.recurring_checklist_schedule !== null
                ? normalizeRecurringChecklistSchedule(p.recurring_checklist_schedule)
                : normalizeRecurringChecklistSchedule(prev.RecurringChecklistSchedule ?? "daily");
        const recurringChecklistDays =
            p.recurring_checklist_days !== undefined && p.recurring_checklist_days !== null
                ? normalizeRecurringChecklistDaysJson(p.recurring_checklist_days)
                : normalizeRecurringChecklistDaysJson(prev.RecurringChecklistDays ?? DEFAULT_RECURRING_CHECKLIST_DAYS_JSON);
        const recurringChecklistHour =
            p.recurring_checklist_hour !== undefined && p.recurring_checklist_hour !== null
                ? clampRecurringChecklistHour(p.recurring_checklist_hour)
                : clampRecurringChecklistHour(prev.RecurringChecklistHour ?? 9);
        const recurringChecklistMinute =
            p.recurring_checklist_minute !== undefined && p.recurring_checklist_minute !== null
                ? clampRecurringChecklistMinute(p.recurring_checklist_minute)
                : clampRecurringChecklistMinute(prev.RecurringChecklistMinute ?? 0);
        const recurringChecklistItems =
            p.recurring_checklist_items !== undefined && p.recurring_checklist_items !== null
                ? normalizeRecurringChecklistItemsJson(p.recurring_checklist_items)
                : normalizeRecurringChecklistItemsJson(prev.RecurringChecklistItems ?? DEFAULT_RECURRING_CHECKLIST_ITEMS_JSON);

        // Newer settings: keep the stored value unless the caller sends one (already normalized by the route).
        const keep = (incoming, stored, fallback) =>
            incoming !== undefined && incoming !== null ? incoming : (stored ?? fallback);

        setSheet(wb, "Profile", [
            {
                Name: p.name,
                EnableStandup: p.enable_standup,
                EnableQuickWin: p.enable_quick_win,
                EnableFocus: p.enable_focus,
                EnableReview: p.enable_review,
                EnableTheme: p.enable_theme,
                EnableBreakReminder: p.enable_break_reminder,
                Theme: p.theme,
                AutoArchiveDoneDays: archiveDays,
                LabelPalette: labelPaletteJson,
                EnableQuickCapture: enableQuickCapture,
                WipLimitDoing: wipLimitDoing,
                EnableEndOfDayPrompt: enableEndOfDayPrompt,
                EndOfDayPromptHour: endOfDayPromptHour,
                EnableWeeklyCsvExport: enableWeeklyCsvExport,
                WeeklyCsvExportHour: weeklyCsvExportHour,
                WeeklyCsvExportMinute: weeklyCsvExportMinute,
                UIFontScalePct: uiFontScalePct,
                EnableRecurringChecklist: enableRecurringChecklist,
                RecurringChecklistTitle: recurringChecklistTitle,
                RecurringChecklistSchedule: recurringChecklistSchedule,
                RecurringChecklistDays: recurringChecklistDays,
                RecurringChecklistHour: recurringChecklistHour,
                RecurringChecklistMinute: recurringChecklistMinute,
                RecurringChecklistItems: recurringChecklistItems,
                TimeZone: keep(p.time_zone, prev.TimeZone, ""),
                HolidayRegion: keep(p.holiday_region, prev.HolidayRegion, "US"),
                ColumnLabels: keep(p.column_labels, prev.ColumnLabels, ""),
                LinkRules: keep(p.link_rules, prev.LinkRules, ""),
                Columns: keep(p.columns, prev.Columns, ""),
                EnableMusic: keep(p.enable_music, prev.EnableMusic, 1),
                EnableDueReminders: keep(p.enable_due_reminders, prev.EnableDueReminders, 0),
                CalendarFeeds: keep(p.calendar_feeds, prev.CalendarFeeds, ""),
                AppliedMigrations: prev.AppliedMigrations ?? ""
            }
        ]);
        saveWorkbook(wb);
    }
};

module.exports = {
    profileOps
};
