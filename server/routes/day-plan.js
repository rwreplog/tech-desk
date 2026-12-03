/** Today's timeline: meetings and the time slots of cards planned for today. */
const log = require("../lib/log");
const express = require("express");
const { cardOps } = require("../db");
const { deskToday, normalizeCardStatus } = require("../lib/cards");
const { recordCardEvent } = require("../lib/card-history");
const { getAppTimeZone, zonedMinutes } = require("../lib/time-zone");
const { getFeedEvents } = require("../lib/calendar-feeds");
const { withNoteIds } = require("../lib/meeting-notes");
const { parseSlot, validSlot, meetingSpan } = require("../lib/day-plan");

const router = express.Router();

router.get("/day-plan", async (req, res) => {
    try {
        const date = deskToday();
        const timeZone = getAppTimeZone();
        const { events } = await getFeedEvents(new Date(Date.now() - 36 * 3600000), new Date(Date.now() + 36 * 3600000));
        const meetings = withNoteIds(events.filter((e) => !e.allDay))
            .map((e) => ({ span: meetingSpan(e, date, timeZone), e }))
            .filter((m) => m.span)
            .map(({ span, e }) => ({
                ...span,
                title: e.title,
                location: e.location,
                date: e.date,
                noteKey: e.noteKey,
                noteId: e.noteId
            }));
        const cards = cardOps
            .getAll()
            .filter((r) => r.TodayDate === date && r.Status !== "Archive")
            .map((r) => ({
                id: r.ID,
                title: r.Title,
                status: normalizeCardStatus(r.Status),
                done: r.Status === "Done",
                slot: parseSlot(r.TodaySlot)
            }));
        res.json({ date, now: zonedMinutes(new Date(), timeZone), meetings, cards });
    } catch (e) {
        log.error("[day-plan]", e);
        res.status(500).json({ error: "Could not load the day plan" });
    }
});

/** { id, start, minutes } puts a card on today's timeline; start: null takes it off (it stays on the Today list). */
router.post("/day-plan", (req, res) => {
    const row = cardOps.getById(Number(req.body?.id));
    if (!row) return res.status(404).json({ error: "Card not found" });
    const { start, minutes } = req.body;
    const slot = start == null ? null : validSlot(start, minutes);
    if (start != null && !slot) return res.status(400).json({ error: "start and minutes must fit within the day" });
    const today = deskToday();
    if (row.TodayDate !== today) {
        if (!slot) return res.json({ success: true, slot: null });
        recordCardEvent(row.ID, "planned", today);
    }
    cardOps.updateTodaySlot(row.ID, today, slot ? `${slot.start}+${slot.minutes}` : "");
    res.json({ success: true, slot });
});

module.exports = router;
