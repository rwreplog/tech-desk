/** DeskFiles sheet (notebook). */
const {
    loadWorkbook,
    saveWorkbook,
    getSheet,
    setSheet,
    nextId
} = require('./workbook');

// --- Notebook / desk files (saved text documents in workbook, same pattern as Cards) ---
const deskFileOps = {
    getAll() {
        const wb = loadWorkbook();
        return getSheet(wb, "DeskFiles");
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    /** `meeting` ({ key, uid, start }) ties the note to a calendar feed occurrence. */
    create({ title, body, folder, meeting }) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "DeskFiles");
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
        setSheet(wb, "DeskFiles", rows);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    update({ id, title, body, pinned, folder }) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "DeskFiles");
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
        setSheet(wb, "DeskFiles", rows);
        saveWorkbook(wb);
        return rows[idx];
    },
    delete(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return { changes: 0 };
        const wb = loadWorkbook();
        const rows = getSheet(wb, "DeskFiles");
        const next = rows.filter((r) => Number(r.ID) !== n);
        if (next.length === rows.length) return { changes: 0 };
        setSheet(wb, "DeskFiles", next);
        saveWorkbook(wb);
        return { changes: 1 };
    }
};

module.exports = {
    deskFileOps
};
