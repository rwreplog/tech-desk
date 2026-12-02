/** Notebook (desk files). */
const express = require("express");
const { deskFileOps } = require("../db");

const router = express.Router();

function deskFileToJson(row) {
    if (!row || row.ID == null) return null;
    return {
        id: row.ID,
        title: row.Title || "",
        body: row.Body != null ? String(row.Body) : "",
        createdAt: row.CreatedAt || "",
        updatedAt: row.UpdatedAt || "",
        pinned: row.Pinned === 1 || row.Pinned === "1",
        folder: String(row.Folder != null ? row.Folder : "").trim()
    };
}

/** Notes that link to a card ([text](card:ID)), newest first — shown in Edit card → Linked notes. */
router.get("/card-mentions", (req, res) => {
    const id = Number(req.query.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Missing card id" });
    const re = new RegExp(`\\]\\(card:(?://)?${id}\\)`);
    const notes = deskFileOps
        .getAll()
        .filter((r) => re.test(String(r.Body || "")))
        .sort((a, b) => String(b.UpdatedAt || "").localeCompare(String(a.UpdatedAt || "")))
        .map((r) => ({ id: r.ID, title: r.Title || "Untitled", folder: String(r.Folder || "").trim(), updatedAt: r.UpdatedAt || "" }));
    res.json({ notes });
});

router.get("/desk-files", (req, res) => {
    const rows = deskFileOps.getAll();
    const list = [...rows]
        .map((row) => deskFileToJson(row))
        .filter(Boolean)
        .sort((a, b) => {
            const pa = a.pinned ? 1 : 0;
            const pb = b.pinned ? 1 : 0;
            if (pa !== pb) return pb - pa;
            return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
        });
    res.json(list);
});

router.get("/desk-files/:id", (req, res) => {
    const row = deskFileOps.getById(req.params.id);
    if (!row) {
        return res.status(404).json({ error: "Not found" });
    }
    const json = deskFileToJson(row);
    if (!json) return res.status(404).json({ error: "Not found" });
    res.json(json);
});

router.post("/desk-files/create", (req, res) => {
    const { title, body, folder } = req.body;
    const result = deskFileOps.create({
        title: title != null ? String(title) : "Untitled",
        body: body != null ? String(body) : "",
        folder: folder != null ? String(folder) : ""
    });
    const row = deskFileOps.getById(result.lastInsertRowid);
    res.json(deskFileToJson(row));
});

router.post("/desk-files/update", (req, res) => {
    const { id, title, body, pinned, folder } = req.body;
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const numId = parseInt(String(id), 10);
    if (!Number.isFinite(numId)) {
        return res.status(400).json({ error: "Invalid id" });
    }
    const payload = { id: numId };
    if (title !== undefined) payload.title = title;
    if (body !== undefined) payload.body = body;
    if (pinned !== undefined) payload.pinned = Boolean(pinned);
    if (folder !== undefined) payload.folder = folder;
    if (Object.keys(payload).length === 1) {
        return res.status(400).json({ error: "No fields to update" });
    }
    const updated = deskFileOps.update(payload);
    if (!updated) {
        return res.status(404).json({ error: "Not found" });
    }
    res.json(deskFileToJson(updated));
});

router.post("/desk-files/delete", (req, res) => {
    const { id } = req.body;
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const r = deskFileOps.delete(id);
    if (!r.changes) {
        return res.status(404).json({ error: "Not found" });
    }
    res.json({ success: true });
});

module.exports = router;
