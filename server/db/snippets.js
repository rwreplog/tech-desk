/** Snippets sheet. */
const {
    loadWorkbook,
    saveWorkbook,
    getSheet,
    setSheet,
    nextId
} = require('./workbook');

const snippetOps = {
    getAll() {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Snippets");
        return [...rows].sort((a, b) => {
            const ap = a.Pinned === 1 || a.Pinned === "1" ? 1 : 0;
            const bp = b.Pinned === 1 || b.Pinned === "1" ? 1 : 0;
            if (ap !== bp) return bp - ap;
            const sa = Number(a.SortOrder);
            const sb = Number(b.SortOrder);
            if (Number.isFinite(sa) && Number.isFinite(sb) && sa !== sb) return sa - sb;
            return String(b.UpdatedAt || b.CreatedAt || "").localeCompare(String(a.UpdatedAt || a.CreatedAt || ""));
        });
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        const wb = loadWorkbook();
        return getSheet(wb, "Snippets").find((r) => Number(r.ID) === n) || null;
    },
    create({ title, body, tags }) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Snippets");
        const id = nextId(rows);
        const now = new Date().toISOString();
        const maxSo = rows.reduce((m, r) => Math.max(m, Number(r.SortOrder) || 0), -1);
        rows.push({
            ID: id,
            Title: String(title || "").trim() || "Untitled snippet",
            Body: body != null ? String(body).slice(0, 20000) : "",
            Tags: tags != null ? String(tags).trim().slice(0, 500) : "",
            Pinned: 0,
            SortOrder: maxSo + 1,
            CreatedAt: now,
            UpdatedAt: now
        });
        setSheet(wb, "Snippets", rows);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    update({ id, title, body, tags, pinned }) {
        const nid = parseInt(String(id), 10);
        if (!Number.isFinite(nid)) return null;
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Snippets");
        const idx = rows.findIndex((r) => Number(r.ID) === nid);
        if (idx === -1) return null;
        const now = new Date().toISOString();
        if (title !== undefined) rows[idx].Title = String(title || "").trim() || "Untitled snippet";
        if (body !== undefined) rows[idx].Body = body != null ? String(body).slice(0, 20000) : "";
        if (tags !== undefined) rows[idx].Tags = tags != null ? String(tags).trim().slice(0, 500) : "";
        if (pinned !== undefined) rows[idx].Pinned = pinned ? 1 : 0;
        rows[idx].UpdatedAt = now;
        setSheet(wb, "Snippets", rows);
        saveWorkbook(wb);
        return rows[idx];
    },
    delete(id) {
        const nid = parseInt(String(id), 10);
        if (!Number.isFinite(nid)) return { changes: 0 };
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Snippets");
        const next = rows.filter((r) => Number(r.ID) !== nid);
        if (next.length === rows.length) return { changes: 0 };
        setSheet(wb, "Snippets", next);
        saveWorkbook(wb);
        return { changes: 1 };
    }
};

module.exports = {
    snippetOps
};
