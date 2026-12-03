/** RecurringCards table: rules that create a fresh card on a schedule. */
const { loadStore, saveStore, getRows, setRows, nextId } = require("./store");

const TABLE = "RecurringCards";

const recurringOps = {
    getAll() {
        return getRows(loadStore(), TABLE);
    },
    getById(id) {
        const n = Number(id);
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    create(rule) {
        const store = loadStore();
        const rows = getRows(store, TABLE);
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
        setRows(store, TABLE, rows);
        saveStore(store);
        return id;
    },
    /** Shallow-merges `fields` (column names) into the rule. */
    patch(id, fields) {
        const store = loadStore();
        const rows = getRows(store, TABLE);
        const idx = rows.findIndex((r) => Number(r.ID) === Number(id));
        if (idx === -1) return null;
        rows[idx] = { ...rows[idx], ...fields };
        setRows(store, TABLE, rows);
        saveStore(store);
        return rows[idx];
    },
    delete(id) {
        const store = loadStore();
        const rows = getRows(store, TABLE);
        const next = rows.filter((r) => Number(r.ID) !== Number(id));
        if (next.length === rows.length) return false;
        setRows(store, TABLE, next);
        saveStore(store);
        return true;
    }
};

module.exports = { recurringOps };
