/** Recurring card rules. */
const express = require("express");
const { recurringOps } = require("../db");
const { zonedDateString } = require("../lib/time-zone");
const { normalizeRuleInput, ruleToJson, runRecurringCards } = require("../lib/recurring");

const router = express.Router();

router.get("/recurring-cards", (req, res) => {
    res.json({ rules: recurringOps.getAll().map(ruleToJson) });
});

router.post("/recurring-cards", (req, res) => {
    const today = zonedDateString();
    const { rule, error } = normalizeRuleInput(req.body, today);
    if (error) return res.status(400).json({ error });
    // "Repeat" set on an existing card: that card is this period's occurrence.
    const fromCardId = Number(req.body.fromCardId);
    if (Number.isInteger(fromCardId) && fromCardId > 0) {
        rule.lastCreatedDate = today;
        rule.lastCardId = fromCardId;
    }
    const id = recurringOps.create(rule);
    const created = runRecurringCards();
    res.json({ rule: ruleToJson(recurringOps.getById(id)), cardsCreated: created });
});

router.post("/recurring-cards/:id/update", (req, res) => {
    const row = recurringOps.getById(req.params.id);
    if (!row) return res.status(404).json({ error: "Not found" });
    const fields = {};
    if (req.body.paused !== undefined) fields.Paused = req.body.paused ? 1 : 0;
    if (req.body.schedule !== undefined || req.body.title !== undefined) {
        const merged = { ...ruleToJson(row), ...req.body };
        const { rule, error } = normalizeRuleInput(merged, zonedDateString());
        if (error) return res.status(400).json({ error });
        Object.assign(fields, {
            Title: rule.title,
            Description: rule.description,
            Priority: rule.priority,
            Labels: rule.labels,
            Schedule: rule.schedule,
            Weekday: rule.weekday,
            MonthDay: rule.monthDay
        });
    }
    res.json({ rule: ruleToJson(recurringOps.patch(row.ID, fields)) });
});

router.post("/recurring-cards/:id/delete", (req, res) => {
    if (!recurringOps.delete(req.params.id)) return res.status(404).json({ error: "Not found" });
    res.json({ success: true });
});

module.exports = router;
