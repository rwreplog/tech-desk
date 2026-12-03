/** Puts back what a delete removed. Delete routes answer with the `undo` token this takes. */
const express = require("express");
const { undoDelete } = require("../db");

const router = express.Router();

router.post("/undo-delete", (req, res) => {
    const result = undoDelete(String(req.body?.token || ""));
    if (result.error === "duplicate")
        return res.status(409).json({ error: "It has been added again since, so nothing was restored" });
    if (result.error) return res.status(404).json({ error: "Too late to undo that" });
    res.json(result);
});

module.exports = router;
