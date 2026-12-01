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
    clampUIFontScalePct
} = require("../lib/settings.js");
const { parseLabelPalette } = require("../lib/labels.js");
const { scheduleWeeklyExport } = require("../lib/weekly-export.js");

const router = express.Router();

// Profile
router.get("/profile", (req, res) => {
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

router.post("/profile", (req, res) => {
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

module.exports = router;
