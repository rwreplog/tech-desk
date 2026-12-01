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

    const activeStatuses = new Set(["To Do", "Doing", "Done"]);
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
}

module.exports = {
    initializeDatabase
};
