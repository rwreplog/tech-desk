// Boots the real server on a free port against a temp copy of the sample workbook, which it imports into SQLite.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");

const ROOT = path.join(__dirname, "..", "..");

function freePort() {
    return new Promise((resolve, reject) => {
        const s = net.createServer().listen(0, "127.0.0.1", () => {
            const { port } = s.address();
            s.close(() => resolve(port));
        });
        s.on("error", reject);
    });
}

/** Resolves to { base, stop(), dataDir, child }. */
async function startServer(extraEnv = {}) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-test-"));
    const dataFile = path.join(tmpDir, "kanban.xlsx");
    fs.copyFileSync(path.join(ROOT, "kanban.sample.xlsx"), dataFile);
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const server = spawn(process.execPath, ["app.js"], {
        cwd: ROOT,
        env: {
            ...process.env,
            PORT: String(port),
            HOST: "127.0.0.1",
            KANBAN_DATA_FILE: dataFile,
            DISABLE_WEEKLY_EXPORT: "1",
            ...extraEnv
        },
        stdio: ["ignore", "pipe", "pipe"]
    });
    const stop = () => {
        server.kill();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    };
    let log = "";
    server.stdout.on("data", (d) => (log += d));
    server.stderr.on("data", (d) => (log += d));
    for (let i = 0; i < 80; i++) {
        try {
            if ((await fetch(base + "/health")).ok) return { base, stop, dataDir: tmpDir, child: server };
        } catch {
            /* not up yet */
        }
        await new Promise((r) => setTimeout(r, 100));
    }
    stop();
    throw new Error("server did not start:\n" + log);
}

module.exports = { startServer };
