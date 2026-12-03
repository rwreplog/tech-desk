/** Backup download, list and restore. */
const express = require("express");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { snapshotTo } = require("../db/store");
const { initializeDatabase } = require("../db");
const { listBackups, restoreFromBuffer, backupPath, runDailyBackup } = require("../lib/backups");
const { zonedDateString } = require("../lib/time-zone");

const router = express.Router();

router.get("/backup", (req, res) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-backup-"));
    const file = path.join(dir, "desk.db");
    const cleanUp = () => fs.rmSync(dir, { recursive: true, force: true });
    try {
        snapshotTo(file);
    } catch (e) {
        cleanUp();
        throw e;
    }
    res.download(file, `desk-backup-${zonedDateString()}.db`, cleanUp);
});

router.get("/backups", (req, res) => {
    res.json({ backups: listBackups() });
});

router.get("/backups/:name", (req, res) => {
    const p = backupPath(req.params.name);
    if (!p) return res.status(404).json({ error: "No such backup" });
    res.download(p, req.params.name);
});

router.post("/backups/run", (req, res) => {
    const name = runDailyBackup();
    res.json({ success: Boolean(name), name, backups: listBackups() });
});

// Raw .db or .xlsx upload (Content-Type: application/octet-stream).
router.post("/backups/restore", express.raw({ type: () => true, limit: "50mb" }), (req, res) => {
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    if (!buf || buf.length === 0) return res.status(400).json({ error: "Choose a .db or .xlsx backup file to restore." });
    try {
        const { savedAs } = restoreFromBuffer(buf);
        initializeDatabase();
        res.json({ success: true, savedAs });
    } catch (e) {
        res.status(400).json({ error: e.message });
    }
});

module.exports = router;
