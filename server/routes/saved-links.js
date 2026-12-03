/** Link library: saved links and lists. */
const log = require("../lib/log");
const express = require("express");
const { savedLinkOps, savedLinkListOps, withUndo } = require("../db");

const router = express.Router();

function savedLinkToJson(row) {
    if (!row || row.ID == null) return null;
    const lid = Number(row.ListId);
    return {
        id: row.ID,
        listId: Number.isFinite(lid) && lid > 0 ? lid : 1,
        title: row.Title || "",
        url: row.Url || "",
        notes: row.Notes != null ? String(row.Notes) : "",
        tags: row.Tags != null ? String(row.Tags).trim() : "",
        createdAt: row.CreatedAt || "",
        pinned: row.Pinned === 1 || row.Pinned === "1",
        sortOrder: Number(row.SortOrder) || 0
    };
}

function savedLinkListToJson(row) {
    if (!row || row.ID == null) return null;
    return {
        id: row.ID,
        name: String(row.Name || "").trim() || "Untitled",
        sortOrder: Number(row.SortOrder) || 0
    };
}

function normalizeSavedLinkUrl(raw) {
    const s = String(raw ?? "").trim();
    if (!s) return "";
    if (/^https?:\/\//i.test(s)) return s;
    if (/^\/\//.test(s)) return `https:${s}`;
    return `https://${s}`;
}

router.get("/saved-links", (req, res) => {
    try {
        let rows = savedLinkOps.getAll();
        const rawListId = req.query.listId;
        if (rawListId !== undefined && rawListId !== null && String(rawListId).trim() !== "") {
            const lid = parseInt(String(rawListId), 10);
            if (Number.isFinite(lid) && lid > 0) {
                rows = rows.filter((r) => (Number(r.ListId) || 1) === lid);
            }
        }
        const list = [...rows]
            .map((row) => savedLinkToJson(row))
            .filter(Boolean)
            .sort((a, b) => {
                const pa = a.pinned ? 1 : 0;
                const pb = b.pinned ? 1 : 0;
                if (pa !== pb) return pb - pa;
                const sa = Number(a.sortOrder) || 0;
                const sb = Number(b.sortOrder) || 0;
                if (sa !== sb) return sa - sb;
                return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
            });
        res.json(list);
    } catch (e) {
        log.error("[saved-links]", e);
        res.status(500).json({ error: "Failed to load links" });
    }
});

router.get("/saved-link-lists", (req, res) => {
    try {
        const rows = savedLinkListOps.getAll();
        const list = rows.map((row) => savedLinkListToJson(row)).filter(Boolean);
        res.json(list);
    } catch (e) {
        log.error("[saved-link-lists]", e);
        res.status(500).json({ error: "Failed to load link lists" });
    }
});

router.post("/saved-link-lists/create", (req, res) => {
    const { name } = req.body || {};
    try {
        const result = savedLinkListOps.create({ name });
        if (!result) {
            return res.status(400).json({ error: "Name is required" });
        }
        const row = savedLinkListOps.getById(result.lastInsertRowid);
        res.json(savedLinkListToJson(row));
    } catch (e) {
        log.error("[saved-link-lists/create]", e);
        res.status(500).json({ error: "Failed to create list" });
    }
});

router.post("/saved-link-lists/update", (req, res) => {
    const { id, name } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const numId = parseInt(String(id), 10);
    if (!Number.isFinite(numId)) {
        return res.status(400).json({ error: "Invalid id" });
    }
    try {
        const updated = savedLinkListOps.update({ id: numId, name });
        if (!updated) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json(savedLinkListToJson(updated));
    } catch (e) {
        log.error("[saved-link-lists/update]", e);
        res.status(500).json({ error: "Failed to update list" });
    }
});

router.post("/saved-link-lists/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const r = savedLinkListOps.delete(id);
        if (r.error === "cannot_delete_default") {
            return res.status(400).json({ error: "Cannot delete the default list" });
        }
        if (!r.changes) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json({ success: true });
    } catch (e) {
        log.error("[saved-link-lists/delete]", e);
        res.status(500).json({ error: "Failed to delete list" });
    }
});

router.post("/saved-links/create", (req, res) => {
    const { title, url, notes, tags, listId } = req.body || {};
    const normalized = normalizeSavedLinkUrl(url);
    if (!normalized) {
        return res.status(400).json({ error: "URL is required" });
    }
    try {
        const result = savedLinkOps.create({
            title: title != null ? String(title) : "",
            url: normalized,
            notes: notes != null ? String(notes) : "",
            tags: tags != null ? String(tags) : "",
            listId
        });
        const row = savedLinkOps.getById(result.lastInsertRowid);
        res.json(savedLinkToJson(row));
    } catch (e) {
        log.error("[saved-links/create]", e);
        res.status(500).json({ error: "Failed to save link" });
    }
});

router.post("/saved-links/update", (req, res) => {
    const { id, title, url, notes, tags, pinned, listId } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const numId = parseInt(String(id), 10);
    if (!Number.isFinite(numId)) {
        return res.status(400).json({ error: "Invalid id" });
    }
    const payload = { id: numId };
    if (title !== undefined) payload.title = title;
    if (url !== undefined) {
        const normalized = normalizeSavedLinkUrl(url);
        if (!normalized) {
            return res.status(400).json({ error: "URL is required" });
        }
        payload.url = normalized;
    }
    if (notes !== undefined) payload.notes = notes;
    if (tags !== undefined) payload.tags = tags;
    if (pinned !== undefined) payload.pinned = Boolean(pinned);
    if (listId !== undefined) payload.listId = listId;
    if (Object.keys(payload).length === 1) {
        return res.status(400).json({ error: "No fields to update" });
    }
    try {
        const updated = savedLinkOps.update(payload);
        if (!updated) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json(savedLinkToJson(updated));
    } catch (e) {
        log.error("[saved-links/update]", e);
        res.status(500).json({ error: "Failed to update link" });
    }
});

router.post("/saved-links/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const { result, undo } = withUndo("SavedLinks", () => savedLinkOps.delete(id));
        if (!result.changes) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json({ success: true, undo });
    } catch (e) {
        log.error("[saved-links/delete]", e);
        res.status(500).json({ error: "Failed to delete link" });
    }
});

router.post("/saved-links/reorder", (req, res) => {
    const { listId, orderedIds } = req.body || {};
    const lid = parseInt(String(listId), 10);
    if (!Number.isFinite(lid) || lid < 1) {
        return res.status(400).json({ error: "Invalid list" });
    }
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
        return res.status(400).json({ error: "orderedIds required" });
    }
    try {
        const r = savedLinkOps.reorderList({ listId: lid, orderedIds });
        if (r.error === "length_mismatch" || r.error === "invalid_ids" || r.error === "invalid_list") {
            return res.status(400).json({ error: "Invalid order" });
        }
        res.json({ success: true });
    } catch (e) {
        log.error("[saved-links/reorder]", e);
        res.status(500).json({ error: "Failed to reorder links" });
    }
});

module.exports = router;
