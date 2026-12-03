/** WeekPlans table: the few cards chosen as a week's focus. One row per week (its Monday). */
const { loadStore, saveStore, getRows, setRows } = require("./store");

function parseIds(raw) {
    try {
        const ids = JSON.parse(raw || "[]");
        return Array.isArray(ids) ? ids.map(Number).filter(Number.isFinite) : [];
    } catch {
        return [];
    }
}

const weekPlanOps = {
    /** Card ids planned for the week starting `weekStart` (YYYY-MM-DD Monday). */
    get(weekStart) {
        const row = getRows(loadStore(), "WeekPlans").find((r) => String(r.WeekStart) === weekStart);
        return row ? parseIds(row.CardIDs) : [];
    },
    set(weekStart, ids) {
        const store = loadStore();
        const rows = getRows(store, "WeekPlans").filter((r) => String(r.WeekStart) !== weekStart);
        if (ids.length) rows.push({ WeekStart: weekStart, CardIDs: JSON.stringify(ids), UpdatedAt: new Date().toISOString() });
        // Keep a year of plans
        rows.sort((a, b) => String(a.WeekStart).localeCompare(String(b.WeekStart)));
        setRows(store, "WeekPlans", rows.slice(-53));
        saveStore(store);
    }
};

module.exports = { weekPlanOps };
