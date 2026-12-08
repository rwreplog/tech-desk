/** Weekly focus (Review → This week): read both weeks' plans and save one. */
const express = require("express");
const { cardOps, weekPlanOps } = require("../db");
const { normalizeCardStatus, isActiveKanbanRow } = require("../lib/cards");
const { MAX_FOCUS, weekStarts, savePlan } = require("../lib/week-plan");

const router = express.Router();

function planCards(ids, rowsById) {
    return ids
        .map((id) => rowsById.get(id))
        .filter(Boolean)
        .map((r) => ({
            id: r.ID,
            title: r.Title,
            status: normalizeCardStatus(r.Status),
            priority: r.Priority || "Medium",
            done: r.Status === "Done" || r.Status === "Archive"
        }));
}

router.get("/week-plan", (req, res) => {
    const rows = cardOps.getAll();
    const byId = new Map(rows.map((r) => [r.ID, r]));
    const { thisWeek, nextWeek } = weekStarts();
    const candidates = rows
        .filter((r) => isActiveKanbanRow(r) && r.Status !== "Done")
        .map((r) => ({
            id: r.ID,
            title: r.Title,
            status: normalizeCardStatus(r.Status),
            priority: r.Priority || "Medium",
            labels: String(r.Labels || "")
                .split(",")
                .map((l) => l.trim())
                .filter(Boolean),
            dueDate: r.DueDate || ""
        }));
    res.json({
        max: MAX_FOCUS,
        thisWeek: { weekStart: thisWeek, cards: planCards(weekPlanOps.get(thisWeek), byId) },
        nextWeek: { weekStart: nextWeek, cards: planCards(weekPlanOps.get(nextWeek), byId) },
        candidates
    });
});

router.post("/week-plan", (req, res) => {
    const { week, cardIds } = req.body || {};
    const { thisWeek, nextWeek } = weekStarts();
    const weekStart = week === "this" ? thisWeek : week === "next" ? nextWeek : null;
    if (!weekStart) return res.status(400).json({ error: "week must be 'this' or 'next'" });
    if (!Array.isArray(cardIds)) return res.status(400).json({ error: "cardIds must be a list" });
    const known = new Set(cardOps.getAll().map((r) => r.ID));
    const saved = savePlan(
        weekStart,
        cardIds.filter((id) => known.has(Number(id)))
    );
    res.json({ success: true, weekStart, cardIds: saved });
});

module.exports = router;
