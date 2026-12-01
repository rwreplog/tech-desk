/** Snippets workspace. */
const express = require("express");
const { snippetOps } = require("../db");

const router = express.Router();

function snippetToJson(row) {
    if (!row) return null;
    return {
        id: Number(row.ID),
        title: row.Title != null ? String(row.Title) : "",
        body: row.Body != null ? String(row.Body) : "",
        tags: row.Tags != null ? String(row.Tags) : "",
        pinned: row.Pinned === 1 || row.Pinned === "1",
        sortOrder: Number(row.SortOrder) || 0,
        createdAt: row.CreatedAt != null ? String(row.CreatedAt) : "",
        updatedAt: row.UpdatedAt != null ? String(row.UpdatedAt) : ""
    };
}

router.get("/snippets", (req, res) => {
    try {
        res.json(snippetOps.getAll().map(snippetToJson));
    } catch (e) {
        console.error("[snippets]", e);
        res.status(500).json({ error: "Failed to load snippets" });
    }
});

router.post("/snippets/create", (req, res) => {
    const { title, body, tags } = req.body || {};
    try {
        const result = snippetOps.create({ title, body, tags });
        const row = snippetOps.getById(result.lastInsertRowid);
        res.json(snippetToJson(row));
    } catch (e) {
        console.error("[snippets/create]", e);
        res.status(500).json({ error: "Failed to create snippet" });
    }
});

router.post("/snippets/update", (req, res) => {
    const { id, title, body, tags, pinned } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const updated = snippetOps.update({ id, title, body, tags, pinned });
        if (!updated) return res.status(404).json({ error: "Not found" });
        res.json(snippetToJson(updated));
    } catch (e) {
        console.error("[snippets/update]", e);
        res.status(500).json({ error: "Failed to update snippet" });
    }
});

router.post("/snippets/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const result = snippetOps.delete(id);
        if (!result.changes) return res.status(404).json({ error: "Not found" });
        res.json({ ok: true });
    } catch (e) {
        console.error("[snippets/delete]", e);
        res.status(500).json({ error: "Failed to delete snippet" });
    }
});

module.exports = router;
