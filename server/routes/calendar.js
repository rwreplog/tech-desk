/** Calendar events, holidays and team presence. */
const express = require("express");
const { calendarEventOps, calendarTeamOps, profileOps } = require("../db");
const { normalizeHolidayRegion } = require("../lib/holidays");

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
        console.error("[calendar-events]", e);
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
        console.error("[calendar-events/create]", e);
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
        console.error("[calendar-events/update]", e);
        res.status(500).json({ error: "Failed to update event" });
    }
});

router.post("/calendar-events/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const result = calendarEventOps.delete(id);
        if (!result.changes) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json({ ok: true });
    } catch (e) {
        console.error("[calendar-events/delete]", e);
        res.status(500).json({ error: "Failed to delete event" });
    }
});

router.get("/calendar-summary", (req, res) => {
    try {
        res.json(calendarEventOps.getSummary());
    } catch (e) {
        console.error("[calendar-summary]", e);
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
        console.error("[calendar-events/seed-holidays]", e);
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
        console.error("[calendar-team]", e);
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
        console.error("[calendar-team/create]", e);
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
        console.error("[calendar-team/update]", e);
        res.status(500).json({ error: "Failed to update team member" });
    }
});

router.post("/calendar-team/delete", (req, res) => {
    const { id } = req.body || {};
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    try {
        const result = calendarTeamOps.delete(id);
        if (!result.changes) {
            return res.status(404).json({ error: "Not found" });
        }
        res.json({ ok: true });
    } catch (e) {
        console.error("[calendar-team/delete]", e);
        res.status(500).json({ error: "Failed to remove team member" });
    }
});

module.exports = router;
