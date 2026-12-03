/** Card templates table. */
const { loadStore, saveStore, getRows, setRows, nextId } = require("./store");

// --- Template Operations ---
const templateOps = {
    getAll() {
        const store = loadStore();
        return getRows(store, "Templates");
    },
    create(t) {
        const store = loadStore();
        const templates = getRows(store, "Templates");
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
        setRows(store, "Templates", templates);
        saveStore(store);
        return { lastInsertRowid: id };
    },
    delete(id) {
        const store = loadStore();
        const templates = getRows(store, "Templates");
        const filtered = templates.filter((t) => t.ID !== id);
        const changed = templates.length !== filtered.length;
        setRows(store, "Templates", filtered);
        saveStore(store);
        return { changes: changed ? 1 : 0 };
    }
};

module.exports = {
    templateOps
};
