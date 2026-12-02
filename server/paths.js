/** Filesystem locations shared by the server. Data/export paths can be overridden via env. */
const path = require("path");

const ROOT = path.join(__dirname, "..");

module.exports = {
    ROOT,
    PUBLIC_DIR: path.join(ROOT, "public"),
    VIEWS_DIR: path.join(ROOT, "views"),
    DATA_FILE: process.env.KANBAN_DATA_FILE ? path.resolve(process.env.KANBAN_DATA_FILE) : path.join(ROOT, "kanban.xlsx")
};
// Images in notes, stored next to the workbook.
module.exports.NOTE_IMAGES_DIR = path.join(path.dirname(module.exports.DATA_FILE), "note-images");
// Backups sit next to the workbook unless KANBAN_BACKUP_DIR says otherwise.
module.exports.BACKUP_DIR = process.env.KANBAN_BACKUP_DIR
    ? path.resolve(process.env.KANBAN_BACKUP_DIR)
    : path.join(path.dirname(module.exports.DATA_FILE), "backups");
