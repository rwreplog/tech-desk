/** One-time data migrations/repairs run at startup. */
const {
    loadWorkbook,
    saveWorkbook,
    getSheet,
    setSheet
} = require('./workbook');
const { mergeCardLinkFields } = require('./cards');

/** One-time style migration: move legacy AhaLink into Links and clear AhaLink. Idempotent. */
function migrateAhaLinkIntoLinks(wb) {
    const cards = getSheet(wb, "Cards");
    if (cards.length === 0) return 0;
    let migratedCount = 0;
    let dirty = false;
    const next = cards.map((row) => {
        const aha = String(row.AhaLink ?? "").trim();
        if (!aha) return row;
        migratedCount += 1;
        dirty = true;
        return {
            ...row,
            Links: mergeCardLinkFields(row.Links, aha),
            AhaLink: ""
        };
    });
    if (dirty) {
        setSheet(wb, "Cards", next);
        saveWorkbook(wb);
    }
    return migratedCount;
}

/** Backfill StatusEnteredAt from CreatedAt for cards saved before column-aging tracking. Idempotent. */
function migrateStatusEnteredAt(wb) {
    const cards = getSheet(wb, "Cards");
    if (cards.length === 0) return 0;
    let count = 0;
    let dirty = false;
    const next = cards.map((row) => {
        if (row.StatusEnteredAt) return row;
        count += 1;
        dirty = true;
        return {
            ...row,
            StatusEnteredAt: row.CreatedAt || new Date().toISOString()
        };
    });
    if (dirty) {
        setSheet(wb, "Cards", next);
        saveWorkbook(wb);
    }
    return count;
}

/** Correct StatusEnteredAt from activity log when moves predated column-timer tracking. Idempotent. */
function repairStatusEnteredAtFromActivityLog(wb) {
    const cards = getSheet(wb, "Cards");
    const logs = getSheet(wb, "ActivityLog");
    if (cards.length === 0 || logs.length === 0) return 0;

    const activeStatuses = new Set(require("../lib/columns").columnKeys());
    let repaired = 0;
    let dirty = false;

    const next = cards.map((row) => {
        const status = String(row.Status || "").trim();
        if (!activeStatuses.has(status)) return row;
        const title = String(row.Title || "").trim();
        if (!title) return row;

        let latestMoveMs = NaN;
        for (const log of logs) {
            if (String(log.Action || "") !== "Moved card") continue;
            if (String(log.CardTitle || "").trim() !== title) continue;
            if (String(log.Details || "").trim() !== `to ${status}`) continue;
            const t = new Date(log.Timestamp || 0).getTime();
            if (Number.isFinite(t) && (!Number.isFinite(latestMoveMs) || t > latestMoveMs)) {
                latestMoveMs = t;
            }
        }

        if (!Number.isFinite(latestMoveMs)) return row;

        const currentMs = new Date(row.StatusEnteredAt || 0).getTime();
        if (Number.isFinite(currentMs) && latestMoveMs <= currentMs + 1000) return row;

        repaired += 1;
        dirty = true;
        return { ...row, StatusEnteredAt: new Date(latestMoveMs).toISOString() };
    });

    if (dirty) {
        setSheet(wb, "Cards", next);
        saveWorkbook(wb);
    }
    return repaired;
}


/** Profile.AppliedMigrations is a comma list of one-time migrations already run (so later user choices stick). */
function appliedMigrations(wb) {
    const profile = getSheet(wb, "Profile")[0] || {};
    return new Set(String(profile.AppliedMigrations || "").split(",").map((s) => s.trim()).filter(Boolean));
}

function markMigration(wb, name) {
    const rows = getSheet(wb, "Profile");
    // A fresh workbook has no Profile row yet; start from the defaults so get() still sees every field.
    const row = rows[0] || { ...require("./profile").profileOps.get() };
    const done = appliedMigrations(wb);
    done.add(name);
    row.AppliedMigrations = [...done].join(",");
    setSheet(wb, "Profile", rows.length ? rows : [row]);
}

/**
 * Snippets and Scratchpad became Notebook notes: snippets land in a "Snippets" folder,
 * the scratchpad becomes a pinned "Scratchpad" note. Old sheets are emptied, not deleted.
 */
function migrateSnippetsAndScratchpadIntoNotes(wb) {
    if (appliedMigrations(wb).has("notes-merge")) return 0;
    const notes = getSheet(wb, "DeskFiles");
    let nextId = notes.reduce((m, r) => Math.max(m, Number(r.ID) || 0), 0) + 1;
    const now = new Date().toISOString();
    let moved = 0;
    for (const s of getSheet(wb, "Snippets")) {
        const tags = String(s.Tags || "").trim();
        const body = String(s.Body ?? "") + (tags ? `\n\nTags: ${tags}` : "");
        notes.push({
            ID: nextId++,
            Title: String(s.Title || "").trim() || "Untitled snippet",
            Body: body,
            CreatedAt: s.CreatedAt || now,
            UpdatedAt: s.UpdatedAt || now,
            Pinned: s.Pinned == 1 ? 1 : 0,
            Folder: "Snippets"
        });
        moved++;
    }
    const scratch = getSheet(wb, "Scratchpad")[0];
    const scratchBody = scratch && scratch.Body != null ? String(scratch.Body) : "";
    if (!notes.some((n) => String(n.Title).trim().toLowerCase() === "scratchpad")) {
        notes.push({
            ID: nextId++,
            Title: "Scratchpad",
            Body: scratchBody,
            CreatedAt: now,
            UpdatedAt: scratch?.UpdatedAt || now,
            Pinned: 1,
            Folder: ""
        });
        moved++;
    }
    setSheet(wb, "DeskFiles", notes);
    if (wb.SheetNames.includes("Snippets")) setSheet(wb, "Snippets", []);
    if (wb.SheetNames.includes("Scratchpad")) setSheet(wb, "Scratchpad", []);
    markMigration(wb, "notes-merge");
    saveWorkbook(wb);
    return moved;
}

/** XP, badges, celebrations and break reminders became opt-in; switch them off once for existing desks. */
function migrateQuietDefaults(wb) {
    if (appliedMigrations(wb).has("quiet-defaults")) return false;
    const rows = getSheet(wb, "Profile");
    if (rows[0]) {
        Object.assign(rows[0], { EnableXP: 0, EnableBadges: 0, EnableBreakReminder: 0 });
        setSheet(wb, "Profile", rows);
    }
    markMigration(wb, "quiet-defaults");
    saveWorkbook(wb);
    return true;
}

/** Interface size gained "Auto"; 100% was simply the old default, so it becomes Auto once (same size on laptops). */
function migrateUiScaleAuto(wb) {
    if (appliedMigrations(wb).has("ui-scale-auto")) return false;
    const rows = getSheet(wb, "Profile");
    const cur = rows[0]?.UIFontScalePct;
    if (rows[0] && (cur === undefined || cur === null || cur === "" || Number(cur) === 100)) {
        rows[0].UIFontScalePct = 0;
        setSheet(wb, "Profile", rows);
    }
    markMigration(wb, "ui-scale-auto");
    saveWorkbook(wb);
    return true;
}

function initializeDatabase() {
    const wb = loadWorkbook();
    const migrated = migrateAhaLinkIntoLinks(wb);
    if (migrated > 0) {
        console.log(`[kanban] Migrated legacy ClickUp link (AhaLink) into Links for ${migrated} card(s).`);
    }
    const entered = migrateStatusEnteredAt(loadWorkbook());
    if (entered > 0) {
        console.log(`[kanban] Backfilled StatusEnteredAt for ${entered} card(s).`);
    }
    const repaired = repairStatusEnteredAtFromActivityLog(loadWorkbook());
    if (repaired > 0) {
        console.log(`[kanban] Repaired StatusEnteredAt from activity log for ${repaired} card(s).`);
    }
    const notesMoved = migrateSnippetsAndScratchpadIntoNotes(loadWorkbook());
    if (notesMoved > 0) {
        console.log(`[kanban] Moved snippets and scratchpad into ${notesMoved} Notebook note(s).`);
    }
    if (migrateQuietDefaults(loadWorkbook())) {
        console.log("[kanban] XP, badges and break reminders are now opt-in (turned off once; re-enable in Settings).");
    }
    migrateUiScaleAuto(loadWorkbook());
}

module.exports = {
    initializeDatabase
};
