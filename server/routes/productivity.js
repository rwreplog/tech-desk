/** Quick wins and card templates. */
const express = require("express");
const { quickWinOps, templateOps } = require("../db");

const router = express.Router();

// Quick wins
router.get("/quick-wins", (req, res) => {
    const wins = quickWinOps.getThisWeek();
    res.json(wins.map((w) => ({ ID: w.ID, Text: w.Text, CreatedAt: w.CreatedAt })));
});

router.post("/quick-wins", (req, res) => {
    const { text } = req.body;

    if (!text || !text.trim()) {
        return res.status(400).json({ error: "Missing text" });
    }

    const createdAt = new Date().toISOString();
    const result = quickWinOps.create(text.trim(), createdAt);

    res.json({ id: result.lastInsertRowid, text: text.trim(), createdAt });
});

router.delete("/quick-wins/:id", (req, res) => {
    const id = parseInt(req.params.id);
    const result = quickWinOps.delete(id);

    if (result.changes === 0) {
        return res.status(404).json({ error: "Quick win not found" });
    }

    res.sendStatus(200);
});

// Templates
router.get("/templates", (req, res) => {
    const templates = templateOps.getAll();
    res.json(
        templates.map((t) => ({
            ID: t.ID,
            Name: t.Name,
            Description: t.Description || "",
            Priority: t.Priority || "Medium",
            Tags: t.Tags || "",
            Labels: t.Labels || "",
            Subtasks: t.Subtasks || ""
        }))
    );
});

router.post("/templates", (req, res) => {
    const { name, description, priority, tags, labels, subtasks } = req.body;

    if (!name || !name.trim()) {
        return res.status(400).json({ error: "Template name is required" });
    }

    const result = templateOps.create({
        name: name.trim(),
        description: description || "",
        priority: priority || "Medium",
        tags: tags || "",
        labels: labels || "",
        subtasks: subtasks || ""
    });

    res.json({ id: result.lastInsertRowid, name: name.trim() });
});

router.delete("/templates/:id", (req, res) => {
    const id = parseInt(req.params.id);
    const result = templateOps.delete(id);

    if (result.changes === 0) {
        return res.status(404).json({ error: "Template not found" });
    }

    res.sendStatus(200);
});

module.exports = router;
