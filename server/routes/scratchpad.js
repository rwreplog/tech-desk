/** Scratchpad workspace. */
const express = require("express");
const { scratchOps } = require("../db");

const router = express.Router();

router.get("/scratchpad", (req, res) => {
    try {
        res.json(scratchOps.get({ autoClear: true }));
    } catch (e) {
        console.error("[scratchpad]", e);
        res.status(500).json({ error: "Failed to load scratchpad" });
    }
});

router.post("/scratchpad", (req, res) => {
    const { body } = req.body || {};
    try {
        res.json(scratchOps.save(body));
    } catch (e) {
        console.error("[scratchpad save]", e);
        res.status(500).json({ error: "Failed to save scratchpad" });
    }
});

router.post("/scratchpad/clear", (req, res) => {
    try {
        res.json(scratchOps.clear());
    } catch (e) {
        console.error("[scratchpad clear]", e);
        res.status(500).json({ error: "Failed to clear scratchpad" });
    }
});

module.exports = router;
