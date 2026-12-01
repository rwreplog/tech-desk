// End-to-end tests: boots the real server on a free port against a temp copy of the sample workbook.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");

const ROOT = path.join(__dirname, "..");
let server;
let base;
let tmpDir;

function freePort() {
    return new Promise((resolve, reject) => {
        const s = net.createServer().listen(0, "127.0.0.1", () => {
            const { port } = s.address();
            s.close(() => resolve(port));
        });
        s.on("error", reject);
    });
}

async function api(method, url, body) {
    const res = await fetch(base + url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let json = null;
    try {
        json = JSON.parse(text);
    } catch {
        /* not JSON */
    }
    return { status: res.status, text, json };
}

before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-test-"));
    const dataFile = path.join(tmpDir, "kanban.xlsx");
    fs.copyFileSync(path.join(ROOT, "kanban.sample.xlsx"), dataFile);
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, ["app.js"], {
        cwd: ROOT,
        env: { ...process.env, PORT: String(port), KANBAN_DATA_FILE: dataFile, DISABLE_WEEKLY_EXPORT: "1" },
        stdio: ["ignore", "pipe", "pipe"]
    });
    let log = "";
    server.stdout.on("data", (d) => (log += d));
    server.stderr.on("data", (d) => (log += d));
    for (let i = 0; i < 80; i++) {
        try {
            if ((await fetch(base + "/board-sync")).ok) return;
        } catch {
            /* not up yet */
        }
        await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("server did not start:\n" + log);
});

after(() => {
    server?.kill();
    fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("every GET data route responds without a server error", async () => {
    const routes = [
        "/", "/activity-heatmap", "/board-sync", "/archive-cards", "/desk-files", "/saved-links",
        "/saved-link-lists", "/calendar-events", "/calendar-summary", "/calendar-team", "/snippets",
        "/habits", "/scratchpad", "/music", "/music/tag-catalog", "/stats", "/burndown", "/quick-wins",
        "/weekly-review", "/api/weekly-exports", "/weekly-digest", "/templates", "/standup",
        "/user-stats", "/activity-log", "/profile"
    ];
    for (const r of routes) {
        const { status } = await api("GET", r);
        assert.equal(status, 200, `GET ${r}`);
    }
});

test("cards with duplicate titles are moved independently by id", async () => {
    const a = await api("POST", "/create", { title: "Dup", status: "To Do" });
    const b = await api("POST", "/create", { title: "Dup", status: "To Do" });
    assert.equal(a.status, 200);
    assert.notEqual(a.json.id, b.json.id);

    const moved = await api("POST", "/move", { id: b.json.id, title: "Dup", newStatus: "Done" });
    assert.equal(moved.status, 200);
    assert.match(moved.json.completedAt, /^\d{4}-\d{2}-\d{2}T/, "completedAt is ISO");

    const archive = await api("POST", "/move", { id: b.json.id, newStatus: "Archive" });
    assert.equal(archive.status, 200);
    const sync = await api("GET", "/board-sync");
    const dups = sync.json.cards.filter((c) => c.title === "Dup");
    assert.deepEqual(dups.map((c) => c.id), [a.json.id], "only the first Dup stays on the board");
});

test("board HTML carries card ids", async () => {
    const created = await api("POST", "/create", { title: "Has id", status: "To Do" });
    const page = await api("GET", "/");
    assert.ok(page.text.includes(`data-id="${created.json.id}"`));
});

test("title-only requests still work for older clients", async () => {
    await api("POST", "/create", { title: "Legacy", status: "To Do" });
    const r = await api("POST", "/pin", { title: "Legacy", pinned: true });
    assert.equal(r.status, 200);
});

test("save-review rejects path traversal", async () => {
    for (const filename of ["../../evil.txt", "/etc/passwd", "x.js"]) {
        const r = await api("POST", "/save-review", { content: "x", filename });
        assert.equal(r.status, 400, filename);
    }
});
