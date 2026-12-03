/**
 * Backups: one automatic copy of the database per day (newest KEEP_DAILY kept), plus download / restore.
 * Workbook (.xlsx) backups from before the move to SQLite can still be downloaded and restored; they are never pruned.
 * Note images are copied alongside, once each: their names are content hashes, so they never change.
 */
const log = require("./log");
const fs = require("fs");
const path = require("path");
const { DATA_FILE, BACKUP_DIR, NOTE_IMAGES_DIR } = require("../paths");
const { closeStore, snapshotTo, buildDatabase, tableNames, openFile } = require("../db/store");
const { readWorkbook } = require("./excel");
const { zonedDateString } = require("./time-zone");

const KEEP_DAILY = 14;
const DAILY_RE = /^desk-(\d{4}-\d{2}-\d{2})\.db$/;
const BACKUP_NAME_RE = /^(?:desk-[\w.-]+\.db|kanban-[\w.-]+\.xlsx)$/;
const IMAGES_BACKUP_DIR = path.join(BACKUP_DIR, "note-images");
const SQLITE_MAGIC = "SQLite format 3\0";

function ensureDir() {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

function listBackups() {
    if (!fs.existsSync(BACKUP_DIR)) return [];
    return fs
        .readdirSync(BACKUP_DIR)
        .filter((f) => BACKUP_NAME_RE.test(f))
        .map((name) => {
            const st = fs.statSync(path.join(BACKUP_DIR, name));
            return { name, size: st.size, modifiedAt: st.mtime.toISOString() };
        })
        .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

function pruneDaily() {
    const daily = fs
        .readdirSync(BACKUP_DIR)
        .filter((f) => DAILY_RE.test(f))
        .sort()
        .reverse();
    for (const old of daily.slice(KEEP_DAILY)) fs.rmSync(path.join(BACKUP_DIR, old), { force: true });
}

/** Copies images that `to` lacks (or has only part of). Nothing is ever deleted. */
function copyMissingImages(from, to) {
    try {
        if (!fs.existsSync(from)) return;
        fs.mkdirSync(to, { recursive: true });
        for (const name of fs.readdirSync(from)) {
            const src = path.join(from, name);
            const dest = path.join(to, name);
            const st = fs.statSync(src);
            if (!st.isFile()) continue;
            if (!fs.existsSync(dest) || fs.statSync(dest).size < st.size) fs.copyFileSync(src, dest);
        }
    } catch (e) {
        log.error("Copying note images failed:", e.message);
    }
}

/** Copies the database to backups/desk-YYYY-MM-DD.db unless today's copy already exists, and any new note images. */
function runDailyBackup() {
    try {
        ensureDir();
        const name = `desk-${zonedDateString()}.db`;
        const dest = path.join(BACKUP_DIR, name);
        if (!fs.existsSync(dest)) {
            // Finish the copy before it gets a backup's name.
            const tmp = `${dest}.${process.pid}.tmp`;
            fs.rmSync(tmp, { force: true });
            snapshotTo(tmp);
            fs.renameSync(tmp, dest);
        }
        pruneDaily();
        copyMissingImages(NOTE_IMAGES_DIR, IMAGES_BACKUP_DIR);
        return name;
    } catch (e) {
        log.error("Daily backup failed:", e.message);
        return null;
    }
}

let timer = null;
function scheduleDailyBackups() {
    runDailyBackup();
    if (timer) clearInterval(timer);
    timer = setInterval(runDailyBackup, 60 * 60 * 1000);
    timer.unref?.();
}

/** Writes the uploaded backup to `file` as a checked database. Throws with a user-facing message if it isn't one. */
function prepareRestore(buf, file) {
    if (buf.subarray(0, 16).toString("latin1") === SQLITE_MAGIC) {
        fs.writeFileSync(file, buf);
        let db;
        try {
            db = openFile(file);
            const ok = Object.values(db.prepare("PRAGMA integrity_check").get())[0] === "ok";
            if (!ok) throw new Error("damaged");
        } catch {
            db?.close();
            throw new Error("That database file is damaged.");
        }
        const isDesk = tableNames(db).includes("Cards");
        db.close();
        if (!isDesk) throw new Error("That database has no Cards table, so it isn't a desk backup.");
        return;
    }
    let tables;
    try {
        // SheetJS reads almost anything as text; a real .xlsx is a zip file.
        if (buf.subarray(0, 2).toString("latin1") !== "PK") throw new Error("not a zip");
        tables = readWorkbook(buf);
    } catch {
        throw new Error("That file isn't a desk backup (.db or .xlsx).");
    }
    if (!tables.Cards) throw new Error("That workbook has no Cards sheet, so it isn't a desk backup.");
    buildDatabase(file, tables);
}

/** Replaces the database with `buf` and puts back missing note images, keeping the current one as backups/desk-before-restore-<time>.db. */
function restoreFromBuffer(buf) {
    ensureDir();
    const tmp = `${DATA_FILE}.${process.pid}.tmp`;
    const savedAs = `desk-before-restore-${new Date().toISOString().replace(/[:.]/g, "-")}.db`;
    try {
        prepareRestore(buf, tmp);
        snapshotTo(path.join(BACKUP_DIR, savedAs));
        closeStore();
        fs.renameSync(tmp, DATA_FILE);
    } finally {
        fs.rmSync(tmp, { force: true });
    }
    for (const [from, to] of [
        [NOTE_IMAGES_DIR, IMAGES_BACKUP_DIR],
        [IMAGES_BACKUP_DIR, NOTE_IMAGES_DIR]
    ])
        copyMissingImages(from, to);
    return { savedAs };
}

function backupPath(name) {
    if (!BACKUP_NAME_RE.test(String(name || "")) || path.basename(name) !== name) return null;
    const p = path.join(BACKUP_DIR, name);
    return fs.existsSync(p) ? p : null;
}

module.exports = { listBackups, runDailyBackup, scheduleDailyBackups, restoreFromBuffer, backupPath };
