/** One-click notes for meetings from calendar feeds. */
const log = require("../lib/log");
const express = require("express");
const { openMeetingNote } = require("../lib/meeting-notes");

const router = express.Router();

/** Finds or creates the note for one meeting occurrence (noteKey and date from the feed event). */
router.post("/meeting-notes", async (req, res) => {
    const noteKey = String(req.body?.noteKey || "");
    const date = String(req.body?.date || "");
    if (!noteKey || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
        return res.status(400).json({ error: "noteKey and date (YYYY-MM-DD) are required" });
    }
    try {
        const note = await openMeetingNote(noteKey, date);
        if (!note) return res.status(404).json({ error: "That meeting is no longer in your calendar feeds" });
        res.json(note);
    } catch (e) {
        log.error("[meeting-notes]", e);
        res.status(500).json({ error: "Could not create the note" });
    }
});

module.exports = router;
