/** GET /export.json (everything), POST /import (Trello JSON or CSV; ?dryRun=1 previews). */
const express = require("express");
const { exportAll, parseImport, summarize, importCards } = require("../lib/import-export");
const { zonedDateString } = require("../lib/time-zone");

const router = express.Router();

router.get("/export.json", (req, res) => {
    res.setHeader("Content-Disposition", `attachment; filename="desk-export-${zonedDateString()}.json"`);
    res.json(exportAll());
});

router.post("/import", (req, res) => {
    try {
        const parsed = parseImport(req.body?.filename, req.body?.text);
        const summary = summarize(parsed);
        if (req.query.dryRun === "1") return res.json({ preview: true, ...summary });
        const imported = importCards(parsed);
        res.json({ imported, ...summary });
    } catch (e) {
        res.status(400).json({ error: e.message });
    }
});

module.exports = router;
