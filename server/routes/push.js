/** Web Push subscription endpoints for due-date reminders (server/lib/push.js). */
const express = require("express");
const push = require("../lib/push");

const router = express.Router();

router.get("/push/key", (req, res) => {
    res.json({ publicKey: push.publicKey() });
});

router.post("/push/subscribe", (req, res) => {
    try {
        res.json({ success: true, subscriptions: push.addSubscription(req.body?.subscription) });
        // A new device may have missed today's reminders.
        void push.runDueReminders().catch(() => {});
    } catch (e) {
        res.status(400).json({ error: e.message });
    }
});

router.post("/push/unsubscribe", (req, res) => {
    push.removeSubscription(String(req.body?.endpoint || ""));
    res.json({ success: true });
});

router.post("/push/status", (req, res) => {
    res.json({ subscribed: push.hasSubscription(String(req.body?.endpoint || "")) });
});

router.post("/push/test", async (req, res) => {
    const delivered = await push.sendToAll({
        title: "Desk reminders are on",
        body: "You'll get due-date reminders here, even with the desk closed.",
        tag: "desk-test"
    });
    res.json({ delivered });
});

module.exports = router;
