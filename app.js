const express = require("express");
const bodyParser = require("body-parser");
const { PUBLIC_DIR, VIEWS_DIR } = require("./server/paths");
const { initializeDatabase } = require("./server/db");
const { getAutoArchiveDoneDays, runAutoArchiveStaleDone } = require("./server/lib/auto-archive");
const { scheduleWeeklyExport } = require("./server/lib/weekly-export");
const { scheduleDailyBackups } = require("./server/lib/backups");
const { scheduleRecurringCards } = require("./server/lib/recurring");
const { scheduleDueReminders } = require("./server/lib/push");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
// Loopback only by default: there is no login, so LAN exposure must be opted into (HOST=0.0.0.0).
const HOST = process.env.HOST || "127.0.0.1";

app.set("view engine", "ejs");
app.set("views", VIEWS_DIR);

// 20mb: Trello board exports (POST /import) can be large; everything else is small.
app.use(bodyParser.json({ limit: "20mb" }));
app.use(express.static(PUBLIC_DIR));

initializeDatabase();

app.use(require("./server/routes/board"));
app.use(require("./server/routes/desk-files"));
app.use(require("./server/routes/saved-links"));
app.use(require("./server/routes/calendar"));
app.use(require("./server/routes/music"));
app.use(require("./server/routes/insights"));
app.use(require("./server/routes/weekly-exports"));
app.use(require("./server/routes/productivity"));
app.use(require("./server/routes/activity-log"));
app.use(require("./server/routes/profile"));
app.use(require("./server/routes/backups"));
app.use(require("./server/routes/recurring"));
app.use(require("./server/routes/search"));
app.use(require("./server/routes/favicons"));
app.use(require("./server/routes/import-export"));
app.use(require("./server/routes/push"));
app.use(require("./server/routes/week-plan"));
app.use(require("./server/routes/day-plan"));
app.use(require("./server/routes/meeting-notes"));
app.use(require("./server/routes/note-images"));

app.listen(PORT, HOST, () => {
    scheduleWeeklyExport();
    runAutoArchiveStaleDone();
    scheduleDailyBackups();
    scheduleRecurringCards();
    scheduleDueReminders();
    const ad = getAutoArchiveDoneDays();
    const envOverride =
        process.env.AUTO_ARCHIVE_DONE_DAYS !== undefined && process.env.AUTO_ARCHIVE_DONE_DAYS !== "";
    console.log(`Kanban running at http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
    if (envOverride) {
        console.log(
            ad > 0
                ? `Auto-archive: ${ad} day(s) in Done (AUTO_ARCHIVE_DONE_DAYS env overrides Settings)`
                : "Auto-archive: disabled (AUTO_ARCHIVE_DONE_DAYS=0)"
        );
    } else {
        console.log(
            ad > 0
                ? `Auto-archive: ${ad} day(s) in Done (Settings → change in app; 0 = off)`
                : "Auto-archive: off (Settings: 0 days, or set AUTO_ARCHIVE_DONE_DAYS)"
        );
    }
});
