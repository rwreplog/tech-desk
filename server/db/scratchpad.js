/** Scratchpad (single auto-expiring note). */
const {
    loadWorkbook,
    saveWorkbook,
    getSheet,
    setSheet
} = require('./workbook');

const SCRATCH_MAX = 100000;

const SCRATCH_STALE_MS = 7 * 24 * 60 * 60 * 1000;

const scratchOps = {
    _row(wb) {
        const rows = getSheet(wb, "Scratchpad");
        if (!rows.length) {
            const row = { ID: 1, Body: "", UpdatedAt: "" };
            setSheet(wb, "Scratchpad", [row]);
            return row;
        }
        return rows[0];
    },
    get({ autoClear = true } = {}) {
        const wb = loadWorkbook();
        let row = this._row(wb);
        let autoCleared = false;
        if (autoClear && row.UpdatedAt && row.Body) {
            const t = new Date(row.UpdatedAt).getTime();
            if (Number.isFinite(t) && Date.now() - t > SCRATCH_STALE_MS) {
                row = { ID: 1, Body: "", UpdatedAt: new Date().toISOString() };
                setSheet(wb, "Scratchpad", [row]);
                saveWorkbook(wb);
                autoCleared = true;
            }
        }
        return {
            body: row.Body != null ? String(row.Body) : "",
            updatedAt: row.UpdatedAt || "",
            autoCleared
        };
    },
    save(body) {
        const wb = loadWorkbook();
        const text = body != null ? String(body).slice(0, SCRATCH_MAX) : "";
        const row = { ID: 1, Body: text, UpdatedAt: new Date().toISOString() };
        setSheet(wb, "Scratchpad", [row]);
        saveWorkbook(wb);
        return { body: row.Body, updatedAt: row.UpdatedAt };
    },
    clear() {
        return this.save("");
    }
};

module.exports = {
    scratchOps
};
