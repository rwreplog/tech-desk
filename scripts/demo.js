// `npm run demo`: a desk full of example content, in a temporary folder that is deleted when you stop it.
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tech-desk-demo-"));
process.env.KANBAN_DATA_FILE = path.join(dir, "demo.db");
delete process.env.KANBAN_BACKUP_DIR;
delete process.env.DESK_PASSWORD;
process.env.DISABLE_WEEKLY_EXPORT = "1";
process.env.DESK_LOG_FILE = "0";
process.env.HOST = "127.0.0.1";
process.env.PORT ||= "3100";
process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));

require("../server/db").initializeDatabase();
require("../server/lib/sample-data").addSampleData();
require("../app");
