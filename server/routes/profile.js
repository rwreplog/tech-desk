/** Profile / settings. */
const express = require("express");
const { profileOps } = require("../db");
const {
    clampAutoArchiveDays,
    clampWipLimitProfile,
    clampEndOfDayHour,
    clampWeeklyCsvExportHour,
    clampWeeklyCsvExportMinute,
    clampRecurringChecklistHour,
    clampRecurringChecklistMinute,
    parseRecurringChecklistDays,
    parseRecurringChecklistItems,
    clampUIFontScalePct,
    normalizeTimeZone
} = require("../lib/settings");
const { getColumns, columnLabels: labelsOf, normalizeColumnsInput, fallbackFor } = require("../lib/columns");
const { cardOps, activityOps } = require("../db");
const { parseLabelPalette } = require("../lib/labels");
const { normalizeHolidayRegion } = require("../lib/holidays");
const { getCardLinksModule } = require("../lib/cards");
const { scheduleWeeklyExport } = require("../lib/weekly-export");
const { normalizeFeeds } = require("../lib/calendar-feeds");

const router = express.Router();

// Profile
router.get("/profile", async (req, res) => {
    const profile = profileOps.get();
    const { normalizeLinkRules } = await getCardLinksModule();
    res.json({
        timeZone: String(profile.TimeZone || "").trim() ? normalizeTimeZone(profile.TimeZone) : "",
        effectiveTimeZone: normalizeTimeZone(profile.TimeZone),
        holidayRegion: normalizeHolidayRegion(profile.HolidayRegion),
        columns: getColumns().map(({ key, label, kind }) => ({ key, label, kind })),
        columnLabels: labelsOf(),
        linkRules: normalizeLinkRules(profile.LinkRules),
        enableMusic: (profile.EnableMusic ?? 1) == 1,
        enableDueReminders: profile.EnableDueReminders == 1,
        calendarFeeds: normalizeFeeds(profile.CalendarFeeds),
        name: profile.Name || "",
        enableStandup: profile.EnableStandup == 1,
        enableQuickWin: profile.EnableQuickWin == 1,
        enableFocus: profile.EnableFocus == 1,
        enableReview: profile.EnableReview == 1,
        enableTheme: profile.EnableTheme == 1,
        enableBreakReminder: profile.EnableBreakReminder == 1,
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

router.post("/profile", async (req, res) => {
    const {
        name,
        enableStandup,
        enableQuickWin,
        enableFocus,
        enableReview,
        enableTheme,
        enableBreakReminder,
        theme,
        autoArchiveDoneDays,
        labelPalette,
        enableQuickCapture,
        wipLimitDoing,
        enableEndOfDayPrompt,
        endOfDayPromptHour,
        enableWeeklyCsvExport,
        weeklyCsvExportHour,
        weeklyCsvExportMinute,
        uiFontScalePct,
        enableRecurringChecklist,
        recurringChecklistTitle,
        recurringChecklistSchedule,
        recurringChecklistDays,
        recurringChecklistHour,
        recurringChecklistMinute,
        recurringChecklistItems,
        timeZone,
        holidayRegion,
        columnLabels,
        columns,
        linkRules,
        enableMusic,
        enableDueReminders,
        calendarFeeds
    } = req.body;
    const { normalizeLinkRules } = await getCardLinksModule();

    // Columns: [{ key?, label }] in board order (first To Do, last Done). Cards in removed columns
    // move to the nearest column before them. Older clients send only columnLabels (renames).
    let columnsJson;
    let labelsJson;
    if (Array.isArray(columns)) {
        const before = getColumns();
        // columnLabels alongside columns (older clients echo GET /profile back): its renames win.
        const withRenames =
            columnLabels && typeof columnLabels === "object"
                ? columns.map((c) => (c && c.key && columnLabels[c.key] ? { ...c, label: columnLabels[c.key] } : c))
                : columns;
        const { columns: next, removed } = normalizeColumnsInput(withRenames, before);
        for (const key of removed) {
            const target = fallbackFor(key, before, next);
            const moved = cardOps.getAll().filter((r) => String(r.Status || "").trim() === key);
            for (const r of moved) cardOps.updateStatus(r.ID, target, r.CompletedAt || "", {});
            if (moved.length) {
                activityOps.create({
                    action: "Column removed",
                    card_title: key,
                    details: `${moved.length} card(s) moved to ${target}`,
                    timestamp: new Date().toISOString()
                });
            }
        }
        columnsJson = JSON.stringify(next.map(({ key, label }) => ({ key, label })));
        labelsJson = JSON.stringify(labelsOf(next));
    } else if (columnLabels && typeof columnLabels === "object") {
        const renamed = getColumns().map((c) => ({ key: c.key, label: columnLabels[c.key] ?? c.label }));
        const { columns: next } = normalizeColumnsInput(renamed);
        columnsJson = JSON.stringify(next.map(({ key, label }) => ({ key, label })));
        labelsJson = JSON.stringify(labelsOf(next));
    }

    profileOps.update({
        name: name !== undefined ? name : "",
        enable_standup: enableStandup ? 1 : 0,
        enable_quick_win: enableQuickWin ? 1 : 0,
        enable_focus: enableFocus ? 1 : 0,
        enable_review: enableReview ? 1 : 0,
        enable_theme: enableTheme ? 1 : 0,
        enable_break_reminder: enableBreakReminder ? 1 : 0,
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
        recurring_checklist_items: recurringChecklistItems,
        // Blank stays blank so the desk keeps following the server's zone if the machine moves.
        time_zone: timeZone === undefined ? undefined : String(timeZone).trim() ? normalizeTimeZone(timeZone) : "",
        holiday_region: holidayRegion !== undefined ? normalizeHolidayRegion(holidayRegion) : undefined,
        column_labels: labelsJson,
        columns: columnsJson,
        link_rules: linkRules !== undefined ? JSON.stringify(normalizeLinkRules(linkRules)) : undefined,
        enable_music: enableMusic !== undefined ? (enableMusic ? 1 : 0) : undefined,
        enable_due_reminders: enableDueReminders !== undefined ? (enableDueReminders ? 1 : 0) : undefined,
        calendar_feeds: calendarFeeds !== undefined ? JSON.stringify(normalizeFeeds(calendarFeeds)) : undefined
    });

    scheduleWeeklyExport();

    res.json({ success: true });
});

module.exports = router;
