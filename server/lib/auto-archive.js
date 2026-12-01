/** Moves cards that have sat in Done too long to Archive. */
const { cardOps, activityOps, profileOps } = require("../db");
const { clampAutoArchiveDays } = require("./settings.js");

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

module.exports = {
    getAutoArchiveDoneDays,
    runAutoArchiveStaleDone
};
