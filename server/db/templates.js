/** Card templates sheet. */
const { loadWorkbook, saveWorkbook, getSheet, setSheet, nextId } = require("./workbook");

// --- Template Operations ---
const templateOps = {
    getAll() {
        const wb = loadWorkbook();
        return getSheet(wb, "Templates");
    },
    create(t) {
        const wb = loadWorkbook();
        const templates = getSheet(wb, "Templates");
        const id = nextId(templates);
        templates.push({
            ID: id,
            Name: t.name,
            Description: t.description,
            Priority: t.priority,
            Tags: t.tags || "",
            Labels: t.labels || "",
            Subtasks: t.subtasks
        });
        setSheet(wb, "Templates", templates);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    delete(id) {
        const wb = loadWorkbook();
        const templates = getSheet(wb, "Templates");
        const filtered = templates.filter((t) => t.ID !== id);
        const changed = templates.length !== filtered.length;
        setSheet(wb, "Templates", filtered);
        saveWorkbook(wb);
        return { changes: changed ? 1 : 0 };
    }
};

module.exports = {
    templateOps
};
