/** First-run setup, example content, and the "What's new" list. */
const express = require("express");
const { profileOps } = require("../db");
const { isFreshDesk, addSampleData } = require("../lib/sample-data");
const { readChangelog } = require("../lib/changelog");

const router = express.Router();

router.get("/setup/status", (req, res) => {
    res.json({ needed: isFreshDesk() && !profileOps.get().Name });
});

router.post("/setup/sample", (req, res) => {
    if (!isFreshDesk()) return res.status(409).json({ error: "Examples can only be added to an empty desk." });
    res.json({ added: addSampleData() });
});

router.get("/whats-new", (req, res) => {
    res.json({ releases: readChangelog().slice(0, 5) });
});

module.exports = router;
