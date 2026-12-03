/** DeskFiles table (notebook). */
const { loadStore, saveStore, getRows, setRows, nextId } = require("./store");

// --- Notebook / desk files (saved text documents, same pattern as Cards) ---
const deskFileOps = {
    getAll() {
        const store = loadStore();
        return getRows(store, "DeskFiles");
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    /** `meeting` ({ key, uid, start }) ties the note to a calendar feed occurrence. */
    create({ title, body, folder, meeting }) {
        const store = loadStore();
        const rows = getRows(store, "DeskFiles");
        const id = nextId(rows);
        const now = new Date().toISOString();
        rows.push({
            ID: id,
            Title: String(title || "").trim() || "Untitled",
            Body: body != null ? String(body) : "",
            CreatedAt: now,
            UpdatedAt: now,
            Pinned: 0,
            Folder: folder != null ? String(folder).trim() : "",
            MeetingKey: meeting?.key || "",
            MeetingUid: meeting?.uid || "",
            MeetingStart: meeting?.start || ""
        });
        setRows(store, "DeskFiles", rows);
        saveStore(store);
        return { lastInsertRowid: id };
    },
    update({ id, title, body, pinned, folder }) {
        const store = loadStore();
        const rows = getRows(store, "DeskFiles");
        const idx = rows.findIndex((r) => Number(r.ID) === id);
        if (idx === -1) return null;
        if (title !== undefined) {
            rows[idx].Title = String(title || "").trim() || "Untitled";
        }
        if (body !== undefined) {
            rows[idx].Body = body != null ? String(body) : "";
        }
        if (pinned !== undefined) {
            rows[idx].Pinned = pinned ? 1 : 0;
        }
        if (folder !== undefined) {
            rows[idx].Folder = folder != null ? String(folder).trim() : "";
        }
        rows[idx].UpdatedAt = new Date().toISOString();
        setRows(store, "DeskFiles", rows);
        saveStore(store);
        return rows[idx];
    },
    delete(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return { changes: 0 };
        const store = loadStore();
        const rows = getRows(store, "DeskFiles");
        const next = rows.filter((r) => Number(r.ID) !== n);
        if (next.length === rows.length) return { changes: 0 };
        setRows(store, "DeskFiles", next);
        saveStore(store);
        return { changes: 1 };
    }
};

module.exports = {
    deskFileOps
};
