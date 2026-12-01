/** Filesystem locations shared by the server. Data/export paths can be overridden via env. */
const path = require("path");

const ROOT = path.join(__dirname, "..");

module.exports = {
    ROOT,
    PUBLIC_DIR: path.join(ROOT, "public"),
    VIEWS_DIR: path.join(ROOT, "views"),
    DATA_FILE: process.env.KANBAN_DATA_FILE ? path.resolve(process.env.KANBAN_DATA_FILE) : path.join(ROOT, "kanban.xlsx")
};
