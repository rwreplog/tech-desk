/**
 * Workbook backups: one automatic copy per day (newest KEEP_DAILY kept), plus download / restore.
 * Note images are copied alongside, once each: their names are content hashes, so they never change.
 */
const fs = require("fs");
const path = require("path");
const xlsx = require("xlsx");
const { DATA_FILE, BACKUP_DIR, NOTE_IMAGES_DIR } = require("../paths");
const { zonedDateString } = require("./time-zone");

const KEEP_DAILY = 14;
const DAILY_RE = /^kanban-(\d{4}-\d{2}-\d{2})\.xlsx$/;
const BACKUP_NAME_RE = /^kanban-[\w.-]+\.xlsx$/;
const IMAGES_BACKUP_DIR = path.join(BACKUP_DIR, "note-images");
/** Sheets a workbook must have before we accept it as a restore. */
const REQUIRED_SHEETS = ["Cards"];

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
        console.error("[kanban] Copying note images failed:", e.message);
    }
}

/** Copies the workbook to backups/kanban-YYYY-MM-DD.xlsx unless today's copy already exists, and any new note images. */
function runDailyBackup() {
    try {
        if (!fs.existsSync(DATA_FILE)) return null;
        ensureDir();
        const name = `kanban-${zonedDateString()}.xlsx`;
        const dest = path.join(BACKUP_DIR, name);
        if (!fs.existsSync(dest)) fs.copyFileSync(DATA_FILE, dest);
        pruneDaily();
        copyMissingImages(NOTE_IMAGES_DIR, IMAGES_BACKUP_DIR);
        return name;
    } catch (e) {
        console.error("[kanban] Daily backup failed:", e.message);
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

/** Throws with a user-facing message if `buf` isn't a desk workbook. */
function validateWorkbookBuffer(buf) {
    let wb;
    try {
        wb = xlsx.read(buf, { type: "buffer" });
    } catch {
        throw new Error("That file isn't a readable .xlsx workbook.");
    }
    const missing = REQUIRED_SHEETS.filter((s) => !wb.SheetNames.includes(s));
    if (missing.length) throw new Error(`That workbook has no ${missing.join(", ")} sheet, so it isn't a desk backup.`);
    return wb;
}

/** Replaces the workbook with `buf` and puts back missing note images, keeping the current file as backups/kanban-before-restore-<time>.xlsx. */
function restoreFromBuffer(buf) {
    validateWorkbookBuffer(buf);
    ensureDir();
    let savedAs = null;
    if (fs.existsSync(DATA_FILE)) {
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        savedAs = `kanban-before-restore-${stamp}.xlsx`;
        fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, savedAs));
    }
    const tmp = `${DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, DATA_FILE);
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

module.exports = { listBackups, runDailyBackup, scheduleDailyBackups, restoreFromBuffer, backupPath, validateWorkbookBuffer };
