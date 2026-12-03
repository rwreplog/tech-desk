/** Calendar events, holidays and team presence. */
const log = require("../lib/log");
const express = require("express");
const { calendarEventOps, calendarTeamOps, profileOps, withUndo } = require("../db");
const { normalizeHolidayRegion } = require("../lib/holidays");
const { getFeedEvents } = require("../lib/calendar-feeds");
const { zonedDateString } = require("../lib/time-zone");
const { withNoteIds } = require("../lib/meeting-notes");

const router = express.Router();

function calendarEventToJson(row) {
    if (!row) return null;
    return {
        id: Number(row.ID),
        title: row.Title != null ? String(row.Title) : "",
        personName: row.PersonName != null ? String(row.PersonName) : "",
        eventType: row.EventType != null ? String(row.EventType) : "event",
        startDate: row.StartDate != null ? String(row.StartDate) : "",
        endDate: row.EndDate != null ? String(row.EndDate) : "",
        notes: row.Notes != null ? String(row.Notes) : "",
        createdAt: row.CreatedAt != null ? String(row.CreatedAt) : "",
        updatedAt: row.UpdatedAt != null ? String(row.UpdatedAt) : ""
    };
}

router.get("/calendar-events", (req, res) => {
    try {
        res.json(calendarEventOps.getAll().map(calendarEventToJson));
    } catch (e) {
        log.error("[calendar-events]", e);
        res.status(500).json({ error: "Failed to load calendar events" });
    }
});

router.post("/calendar-events/create", (req, res) => {
    const { title, personName, eventType, startDate, endDate, notes } = req.body || {};
    try {
        const result = calendarEventOps.create({ title, personName, eventType, startDate, endDate, notes });
        if (result?.error === "invalid_start") {
            return res.status(400).json({ error: "Invalid start date" });
        }
        if (result?.error === "invalid_range") {
            return res.status(400).json({ error: "End date must be on or after start date" });
        }
        if (result?.error === "person_required") {
            return res.status(400).json({ error: "Team member name is required for PTO" });
        }
        const row = calendarEventOps.getById(result.lastInsertRowid);
        res.json(calendarEventToJson(row));
    } catch (e) {
        log.error("[calendar-events/create]", e);
        res.status(500).json({ error: "Failed to create event" });
    }
});

router.post("/calendar-events/update", (req, res) => {
    const { id, title, personName, eventType, startDate, endDate, notes } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const updated = calendarEventOps.update({ id, title, personName, eventType, startDate, endDate, notes });
        if (updated?.error === "invalid_start") {
            return res.status(400).json({ error: "Invalid start date" });
        }
        if (updated?.error === "invalid_end") {
            return res.status(400).json({ error: "Invalid end date" });
        }
        if (updated?.error === "invalid_range") {
            return res.status(400).json({ error: "End date must be on or after start date" });
        }
        if (updated?.error === "person_required") {
            return res.status(400).json({ error: "Team member name is required for PTO" });
        }
        if (!updated) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json(calendarEventToJson(updated));
    } catch (e) {
        log.error("[calendar-events/update]", e);
        res.status(500).json({ error: "Failed to update event" });
    }
});

router.post("/calendar-events/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const { result, undo } = withUndo("CalendarEvents", () => calendarEventOps.delete(id));
        if (!result.changes) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json({ ok: true, undo });
    } catch (e) {
        log.error("[calendar-events/delete]", e);
        res.status(500).json({ error: "Failed to delete event" });
    }
});

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Subscribed (.ics) events between ?start and ?end (YYYY-MM-DD, end inclusive). ?refresh=1 skips the cache. */
router.get("/calendar-feed-events", async (req, res) => {
    const start = YMD_RE.test(String(req.query.start || "")) ? String(req.query.start) : null;
    const end = YMD_RE.test(String(req.query.end || "")) ? String(req.query.end) : null;
    if (!start || !end || end < start) return res.status(400).json({ error: "start and end (YYYY-MM-DD) are required" });
    // Pad by a day each side so zone offsets can't drop edge events; the client filters by `date`.
    const from = new Date(`${start}T00:00:00Z`);
    from.setUTCDate(from.getUTCDate() - 1);
    const to = new Date(`${end}T00:00:00Z`);
    to.setUTCDate(to.getUTCDate() + 2);
    if (to - from > 400 * 86400000) return res.status(400).json({ error: "range too large" });
    const result = await getFeedEvents(from, to, { force: req.query.refresh === "1" });
    res.json({
        ...result,
        events: withNoteIds(result.events.filter((e) => (e.endDate || e.date) >= start && e.date <= end))
    });
});

router.get("/calendar-summary", async (req, res) => {
    try {
        const summary = calendarEventOps.getSummary();
        const today = zonedDateString();
        const from = new Date(Date.now() - 36 * 3600000);
        const to = new Date(Date.now() + 36 * 3600000);
        const feeds = await getFeedEvents(from, to);
        summary.meetingsToday = withNoteIds(feeds.events.filter((e) => e.date <= today && (e.endDate || e.date) >= today));
        summary.feedErrors = feeds.errors;
        res.json(summary);
    } catch (e) {
        log.error("[calendar-summary]", e);
        res.status(500).json({ error: "Failed to load calendar summary" });
    }
});

router.post("/calendar-events/seed-holidays", (req, res) => {
    const year = req.body?.year != null ? Number(req.body.year) : new Date().getFullYear();
    try {
        const region = normalizeHolidayRegion(req.body?.region ?? profileOps.get().HolidayRegion);
        if (region === "none") return res.status(400).json({ error: "Holidays are turned off in Settings" });
        const result = calendarEventOps.seedHolidays(year, region);
        if (result?.error === "invalid_year") {
            return res.status(400).json({ error: "Invalid year" });
        }
        res.json(result);
    } catch (e) {
        log.error("[calendar-events/seed-holidays]", e);
        res.status(500).json({ error: "Failed to seed holidays" });
    }
});

function calendarTeamToJson(row) {
    if (!row) return null;
    return {
        id: Number(row.ID),
        name: row.Name != null ? String(row.Name) : "",
        role: row.Role != null ? String(row.Role) : "",
        notes: row.Notes != null ? String(row.Notes) : "",
        birthday: row.Birthday != null ? String(row.Birthday) : "",
        sortOrder: Number(row.SortOrder) || 0
    };
}

router.get("/calendar-team", (req, res) => {
    try {
        res.json(calendarTeamOps.getAll().map(calendarTeamToJson));
    } catch (e) {
        log.error("[calendar-team]", e);
        res.status(500).json({ error: "Failed to load team roster" });
    }
});

router.post("/calendar-team/create", (req, res) => {
    const { name, role, notes, birthday } = req.body || {};
    try {
        const result = calendarTeamOps.create({ name, role, notes, birthday });
        if (result?.error === "name_required") {
            return res.status(400).json({ error: "Name is required" });
        }
        if (result?.error === "duplicate") {
            return res.status(400).json({ error: "That name is already on the roster" });
        }
        const row = calendarTeamOps.getById(result.lastInsertRowid);
        res.json(calendarTeamToJson(row));
    } catch (e) {
        log.error("[calendar-team/create]", e);
        res.status(500).json({ error: "Failed to add team member" });
    }
});

router.post("/calendar-team/update", (req, res) => {
    const { id, name, role, notes, birthday } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const updated = calendarTeamOps.update({ id, name, role, notes, birthday });
        if (updated?.error === "name_required") {
            return res.status(400).json({ error: "Name is required" });
        }
        if (updated?.error === "duplicate") {
            return res.status(400).json({ error: "That name is already on the roster" });
        }
        if (!updated) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json(calendarTeamToJson(updated));
    } catch (e) {
        log.error("[calendar-team/update]", e);
        res.status(500).json({ error: "Failed to update team member" });
    }
});

router.post("/calendar-team/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const { result, undo } = withUndo("CalendarTeam", () => calendarTeamOps.delete(id));
        if (!result.changes) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json({ ok: true, undo });
    } catch (e) {
        log.error("[calendar-team/delete]", e);
        res.status(500).json({ error: "Failed to remove team member" });
    }
});

module.exports = router;
