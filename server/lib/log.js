/** Timestamped log lines, to the console and to logs/desk.log next to the database (rotated by size). */
const fs = require("fs");
const path = require("path");
const util = require("util");
const { DATA_DIR } = require("../paths");

const FILE = path.join(DATA_DIR, "logs", "desk.log");
const MAX_BYTES = 1024 * 1024;
const KEEP = 3;
const toFile = !process.env.NODE_TEST_CONTEXT && process.env.DESK_LOG_FILE !== "0";

function rotate() {
    if (!fs.existsSync(FILE) || fs.statSync(FILE).size < MAX_BYTES) return;
    for (let i = KEEP - 1; i >= 1; i--) {
        if (fs.existsSync(`${FILE}.${i}`)) fs.renameSync(`${FILE}.${i}`, `${FILE}.${i + 1}`);
    }
    fs.renameSync(FILE, `${FILE}.1`);
}

function write(level, args) {
    const line = `${new Date().toISOString()} ${level.padEnd(5)} ${util.format(...args)}`;
    (level === "ERROR" ? process.stderr : process.stdout).write(line + "\n");
    if (!toFile) return;
    try {
        fs.mkdirSync(path.dirname(FILE), { recursive: true });
        rotate();
        fs.appendFileSync(FILE, line + "\n");
    } catch {
        /* a full or read-only disk must not take the desk down */
    }
}

module.exports = {
    info: (...args) => write("INFO", args),
    warn: (...args) => write("WARN", args),
    error: (...args) => write("ERROR", args)
};
