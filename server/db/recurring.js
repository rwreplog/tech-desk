/** RecurringCards sheet: rules that create a fresh card on a schedule. */
const { loadWorkbook, saveWorkbook, getSheet, setSheet, nextId } = require("./workbook");

const SHEET = "RecurringCards";

const recurringOps = {
    getAll() {
        return getSheet(loadWorkbook(), SHEET);
    },
    getById(id) {
        const n = Number(id);
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    create(rule) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, SHEET);
        const id = nextId(rows);
        rows.push({
            ID: id,
            Title: rule.title,
            Description: rule.description || "",
            Priority: rule.priority || "Medium",
            Labels: rule.labels || "",
            Schedule: rule.schedule,
            Weekday: rule.weekday ?? "",
            MonthDay: rule.monthDay ?? "",
            StartDate: rule.startDate,
            LastCreatedDate: rule.lastCreatedDate || "",
            LastCardId: rule.lastCardId ?? "",
            Paused: rule.paused ? 1 : 0,
            CreatedAt: new Date().toISOString()
        });
        setSheet(wb, SHEET, rows);
        saveWorkbook(wb);
        return id;
    },
    /** Shallow-merges `fields` (sheet column names) into the rule. */
    patch(id, fields) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, SHEET);
        const idx = rows.findIndex((r) => Number(r.ID) === Number(id));
        if (idx === -1) return null;
        rows[idx] = { ...rows[idx], ...fields };
        setSheet(wb, SHEET, rows);
        saveWorkbook(wb);
        return rows[idx];
    },
    delete(id) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, SHEET);
        const next = rows.filter((r) => Number(r.ID) !== Number(id));
        if (next.length === rows.length) return false;
        setSheet(wb, SHEET, next);
        saveWorkbook(wb);
        return true;
    }
};

module.exports = { recurringOps };
