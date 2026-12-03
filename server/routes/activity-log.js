/** Activity log (board actions shown in History). */
const express = require("express");
const { activityOps } = require("../db");

const router = express.Router();

router.get("/activity-log", (req, res) => {
    const logs = activityOps.getRecent();
    res.json(
        logs.map((l) => ({
            ID: l.ID,
            Action: l.Action,
            CardTitle: l.CardTitle,
            Details: l.Details,
            Timestamp: l.Timestamp
        }))
    );
});

router.post("/activity-log", (req, res) => {
    const { action, cardTitle, details } = req.body;

    activityOps.create({
        action,
        card_title: cardTitle || "",
        details: details || "",
        timestamp: new Date().toISOString()
    });

    res.json({ success: true });
});

module.exports = router;
