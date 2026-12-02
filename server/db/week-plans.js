/** WeekPlans sheet: the few cards chosen as a week's focus. One row per week (its Monday). */
const { loadWorkbook, saveWorkbook, getSheet, setSheet } = require("./workbook");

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
        const row = getSheet(loadWorkbook(), "WeekPlans").find((r) => String(r.WeekStart) === weekStart);
        return row ? parseIds(row.CardIDs) : [];
    },
    set(weekStart, ids) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "WeekPlans").filter((r) => String(r.WeekStart) !== weekStart);
        if (ids.length) rows.push({ WeekStart: weekStart, CardIDs: JSON.stringify(ids), UpdatedAt: new Date().toISOString() });
        // Keep a year of plans
        rows.sort((a, b) => String(a.WeekStart).localeCompare(String(b.WeekStart)));
        setSheet(wb, "WeekPlans", rows.slice(-53));
        saveWorkbook(wb);
    }
};

module.exports = { weekPlanOps };
