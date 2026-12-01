/** Habits workspace. */
const express = require("express");
const { habitOps } = require("../db");

const router = express.Router();

router.get("/habits", (req, res) => {
    try {
        const days = parseInt(String(req.query.days || "14"), 10);
        res.json(habitOps.getDashboard(days));
    } catch (e) {
        console.error("[habits]", e);
        res.status(500).json({ error: "Failed to load habits" });
    }
});

router.post("/habits/create", (req, res) => {
    const { title } = req.body || {};
    try {
        const result = habitOps.create({ title });
        res.json({ id: result.lastInsertRowid, ...habitOps.getDashboard(14) });
    } catch (e) {
        console.error("[habits/create]", e);
        res.status(500).json({ error: "Failed to create habit" });
    }
});

router.post("/habits/update", (req, res) => {
    const { id, title, active } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const updated = habitOps.update({ id, title, active });
        if (!updated) return res.status(404).json({ error: "Not found" });
        res.json(habitOps.getDashboard(14));
    } catch (e) {
        console.error("[habits/update]", e);
        res.status(500).json({ error: "Failed to update habit" });
    }
});

router.post("/habits/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const result = habitOps.delete(id);
        if (!result.changes) return res.status(404).json({ error: "Not found" });
        res.json(habitOps.getDashboard(14));
    } catch (e) {
        console.error("[habits/delete]", e);
        res.status(500).json({ error: "Failed to delete habit" });
    }
});

router.post("/habits/toggle", (req, res) => {
    const { habitId, date } = req.body || {};
    try {
        const result = habitOps.toggle(habitId, date);
        if (!result) return res.status(400).json({ error: "Invalid habit or date" });
        if (result.error) return res.status(400).json({ error: result.error });
        res.json({ ...result, ...habitOps.getDashboard(14) });
    } catch (e) {
        console.error("[habits/toggle]", e);
        res.status(500).json({ error: "Failed to toggle habit" });
    }
});

module.exports = router;
