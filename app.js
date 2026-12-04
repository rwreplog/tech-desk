const express = require("express");
const { PUBLIC_DIR, VIEWS_DIR } = require("./server/paths");
const { version } = require("./package.json");
const log = require("./server/lib/log");
const { initializeDatabase } = require("./server/db");
const { closeStore } = require("./server/db/store");
const { applyEnvPassword, hasPassword } = require("./server/lib/auth");
const { checkHost, checkOrigin, headers } = require("./server/middleware/security");
const { requireAuth } = require("./server/middleware/auth");
const { notFound, errorHandler } = require("./server/middleware/errors");
const { getAutoArchiveDoneDays, runAutoArchiveStaleDone } = require("./server/lib/auto-archive");
const { scheduleWeeklyExport } = require("./server/lib/weekly-export");
const { scheduleDailyBackups } = require("./server/lib/backups");
const { scheduleRecurringCards } = require("./server/lib/recurring");
const { scheduleDueReminders } = require("./server/lib/push");

const PORT = Number(process.env.PORT) || 3000;
// This computer only by default. HOST=0.0.0.0 opens it to the network, where a password is required.
const HOST = process.env.HOST || "127.0.0.1";

const app = express();
app.disable("x-powered-by");
app.set("view engine", "ejs");
app.set("views", VIEWS_DIR);

app.use(checkHost, checkOrigin);
app.use(express.static(PUBLIC_DIR)); // styles, scripts and icons hold no desk data, and the sign-in page needs them
// Mermaid (diagrams in notes) loads its prebuilt files on demand, only when a note has a diagram
app.use("/vendor/mermaid", express.static(require("node:path").join(__dirname, "node_modules/mermaid/dist"), { index: false }));
app.use(headers, requireAuth);
app.get("/health", (req, res) => res.json({ status: "ok" }));
// 20mb: Trello board exports (POST /import) can be large; everything else is small.
app.use(express.json({ limit: "20mb" }));

for (const name of [
    "auth",
    "board",
    "desk-files",
    "saved-links",
    "calendar",
    "music",
    "insights",
    "weekly-exports",
    "productivity",
    "activity-log",
    "profile",
    "backups",
    "recurring",
    "search",
    "favicons",
    "import-export",
    "push",
    "week-plan",
    "day-plan",
    "meeting-notes",
    "note-images",
    "setup",
    "undo-delete"
]) {
    app.use(require(`./server/routes/${name}`));
}
app.use(notFound, errorHandler);

function describeAutoArchive() {
    const days = getAutoArchiveDoneDays();
    const source = process.env.AUTO_ARCHIVE_DONE_DAYS ? "AUTO_ARCHIVE_DONE_DAYS" : "Settings";
    return days > 0 ? `Auto-archive: after ${days} day(s) in Done (${source})` : `Auto-archive: off (${source})`;
}

function stopOnSignals(server) {
    let stopping = false;
    const stop = (signal) => {
        if (stopping) return;
        stopping = true;
        log.info(`${signal}: stopping`);
        const finish = () => {
            closeStore();
            process.exit(0);
        };
        server.close(finish);
        server.closeIdleConnections();
        setTimeout(finish, 3000).unref(); // don't wait for a slow request forever
    };
    process.on("SIGINT", () => stop("SIGINT"));
    process.on("SIGTERM", () => stop("SIGTERM"));
}

function fatal(err) {
    log.error("Stopping after an unexpected error:", err);
    process.exit(1);
}

async function start() {
    process.on("uncaughtException", fatal);
    process.on("unhandledRejection", fatal);
    initializeDatabase();
    await applyEnvPassword();

    const server = app.listen(PORT, HOST, (err) => {
        if (err?.code === "EADDRINUSE") {
            log.error(`Port ${PORT} is already in use. The desk may already be running; otherwise set PORT to another number.`);
            process.exit(1);
        }
        if (err) fatal(err);
        scheduleWeeklyExport();
        runAutoArchiveStaleDone();
        scheduleDailyBackups();
        scheduleRecurringCards();
        scheduleDueReminders();
        log.info(`Tech Desk ${version} running at http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
        log.info(describeAutoArchive());
        if (!["127.0.0.1", "localhost", "::1"].includes(HOST) && !hasPassword()) {
            log.warn(
                process.env.DESK_ALLOW_NO_PASSWORD === "1"
                    ? "No password is set and DESK_ALLOW_NO_PASSWORD=1: anyone on the network can use this desk."
                    : "No password is set, so other devices are refused. Set one in Settings → Data → Password."
            );
        }
    });
    stopOnSignals(server);
}

start();
