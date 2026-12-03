/** Filesystem locations shared by the server. Data/export paths can be overridden via env. */
const path = require("path");

const ROOT = path.join(__dirname, "..");
const configured = process.env.KANBAN_DATA_FILE ? path.resolve(process.env.KANBAN_DATA_FILE) : null;

// The desk is one SQLite file. A .xlsx path (from before SQLite) means "the .db next to that workbook".
const DATA_FILE = configured ? configured.replace(/\.xlsx$/i, ".db") : path.join(ROOT, "tech-desk.db");
// Imported once, when DATA_FILE doesn't exist yet. Never written to.
const LEGACY_XLSX = configured ? configured.replace(/\.(db|sqlite3?)$/i, ".xlsx") : path.join(ROOT, "kanban.xlsx");
const DATA_DIR = path.dirname(DATA_FILE);

module.exports = {
    ROOT,
    PUBLIC_DIR: path.join(ROOT, "public"),
    VIEWS_DIR: path.join(ROOT, "views"),
    DATA_FILE,
    LEGACY_XLSX: LEGACY_XLSX === DATA_FILE ? null : LEGACY_XLSX,
    DATA_DIR,
    // Weekly CSV exports.
    EXPORTS_DIR: process.env.KANBAN_EXPORTS_DIR ? path.resolve(process.env.KANBAN_EXPORTS_DIR) : path.join(ROOT, "exports"),
    // Images in notes, stored next to the database.
    NOTE_IMAGES_DIR: path.join(DATA_DIR, "note-images"),
    // Backups sit next to the database unless KANBAN_BACKUP_DIR says otherwise.
    BACKUP_DIR: process.env.KANBAN_BACKUP_DIR ? path.resolve(process.env.KANBAN_BACKUP_DIR) : path.join(DATA_DIR, "backups")
};
