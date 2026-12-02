/** User stats (XP/streaks) and the activity log. */
const {
    loadWorkbook,
    saveWorkbook,
    getSheet,
    setSheet,
    nextId
} = require('./workbook');

// --- User Stats Operations ---
const userStatsOps = {
    get() {
        const wb = loadWorkbook();
        const stats = getSheet(wb, 'UserStats');
        if (stats.length === 0) {
            return { Streak: 0, XP: 0, Level: 1, LastCompletionDate: '', Achievements: '', TotalCompleted: 0 };
        }
        return stats[0];
    },
    update(s) {
        const wb = loadWorkbook();
        setSheet(wb, 'UserStats', [{
            Streak: s.streak, XP: s.xp, Level: s.level,
            LastCompletionDate: s.last_completion_date,
            Achievements: s.achievements, TotalCompleted: s.total_completed
        }]);
        saveWorkbook(wb);
    }
};

// --- Activity Log Operations ---
const ACTIVITY_DEDUPE_WINDOW_MS = 120000;

function activityFingerprint(row) {
    return [row.Action, row.CardTitle, row.Details]
        .map((x) => String(x ?? '').trim())
        .join('\x01');
}

/** Newest-first: drop older rows that match a newer row within the time window (same action, card, details). */
function dedupeActivityLogsNewestFirst(sortedDesc) {
    const kept = [];
    const out = [];
    for (const log of sortedDesc) {
        const t = new Date(log.Timestamp || 0).getTime();
        const fp = activityFingerprint(log);
        if (Number.isNaN(t)) {
            out.push(log);
            continue;
        }
        const isDup = kept.some((e) => e.fp === fp && e.t - t < ACTIVITY_DEDUPE_WINDOW_MS && e.t >= t);
        if (isDup) continue;
        kept.push({ fp, t });
        out.push(log);
    }
    return out;
}

const activityOps = {
    getAll() {
        return getSheet(loadWorkbook(), 'ActivityLog');
    },
    getRecent() {
        const wb = loadWorkbook();
        const logs = getSheet(wb, 'ActivityLog');
        const sorted = [...logs].sort((a, b) => {
            const ta = new Date(a.Timestamp || 0).getTime();
            const tb = new Date(b.Timestamp || 0).getTime();
            return tb - ta;
        });
        return dedupeActivityLogsNewestFirst(sorted).slice(0, 50);
    },
    create(log) {
        const wb = loadWorkbook();
        const logs = getSheet(wb, 'ActivityLog');
        const newTs = new Date(log.timestamp || 0).getTime();
        const newFp = activityFingerprint({
            Action: log.action,
            CardTitle: log.card_title,
            Details: log.details
        });
        let latestT = -Infinity;
        let latestFp = '';
        for (const row of logs) {
            const t = new Date(row.Timestamp || 0).getTime();
            if (!Number.isNaN(t) && t >= latestT) {
                latestT = t;
                latestFp = activityFingerprint(row);
            }
        }
        if (
            latestFp === newFp &&
            !Number.isNaN(newTs) &&
            newTs >= latestT &&
            newTs - latestT < 8000
        ) {
            return;
        }
        const id = nextId(logs);
        logs.push({
            ID: id, Action: log.action, CardTitle: log.card_title,
            Details: log.details, Timestamp: log.timestamp
        });
        const trimmed = logs.slice(-200);
        setSheet(wb, 'ActivityLog', trimmed);
        saveWorkbook(wb);
    }
};

module.exports = {
    userStatsOps,
    activityOps
};
