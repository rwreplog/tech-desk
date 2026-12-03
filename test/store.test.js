// The SQLite store, run in child processes so each case gets its own data folder.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");

/** Runs `fn` in a fresh node with KANBAN_DATA_FILE in a temp folder; returns what it returns (as JSON). */
function inDesk(t, fn, { file = "desk.db", setup } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-store-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    setup?.(dir);
    const r = spawnSync(
        process.execPath,
        [
            "-e",
            `const r = (${fn})(require, process.env.DESK_DIR); require("fs").writeFileSync(process.env.DESK_DIR + "/out.json", JSON.stringify(r));`
        ],
        { cwd: ROOT, env: { ...process.env, DESK_DIR: dir, KANBAN_DATA_FILE: path.join(dir, file) }, encoding: "utf8" }
    );
    assert.equal(r.status, 0, r.stderr);
    return { dir, result: JSON.parse(fs.readFileSync(path.join(dir, "out.json"), "utf8")) };
}

test("store: values keep their types, empty fields are left out, order is kept", (t) => {
    const { result } = inDesk(t, (require) => {
        const { loadStore, saveStore, setRows, getRows } = require("./server/db/store");
        const s = loadStore();
        setRows(s, "T", [
            {
                ID: 2,
                text: "007",
                num: 7,
                half: 1.5,
                empty: "",
                gone: null,
                yes: true,
                body: "x".repeat(50000),
                'odd "name"': "ok"
            },
            { ID: 1, later: "new column" }
        ]);
        saveStore(s);
        const [a, b] = getRows(loadStore(), "T");
        return { a: { ...a, body: a.body.length }, b };
    });
    assert.deepEqual(result.a, { ID: 2, text: "007", num: 7, half: 1.5, empty: "", yes: 1, body: 50000, 'odd "name"': "ok" });
    assert.deepEqual(result.b, { ID: 1, later: "new column" });
});

test("store: removing a row in the middle keeps the rest; a failed save changes nothing", (t) => {
    const { result } = inDesk(t, (require) => {
        const { loadStore, saveStore, setRows, getRows } = require("./server/db/store");
        let s = loadStore();
        setRows(s, "T", [{ ID: 1 }, { ID: 2 }, { ID: 3 }]);
        saveStore(s);
        s = loadStore();
        setRows(
            s,
            "T",
            getRows(s, "T").filter((r) => r.ID !== 2)
        );
        saveStore(s);
        s = loadStore();
        setRows(s, "T", [{ ID: 9 }]);
        setRows(s, "Bad", [
            { "": 1 },
            {
                get x() {
                    return 1n << 80n;
                }
            }
        ]);
        let failed = false;
        try {
            saveStore(s);
        } catch {
            failed = true;
        }
        return { failed, ids: getRows(loadStore(), "T").map((r) => r.ID) };
    });
    assert.deepEqual(result, { failed: true, ids: [1, 3] });
});

test("first start imports the old workbook completely and leaves it untouched; it isn't imported twice", (t) => {
    const { writeWorkbook } = require("../server/lib/excel");
    const workbook = writeWorkbook({
        Cards: [
            { ID: 4, Title: "Ship it", Description: "", Status: "Doing", Pinned: 1, Notes: "line 1\nline 2 😀", Tags: "007" },
            { ID: 2, Title: "=not a formula", Status: "Done", ParkedMsAccum: 1234567890123 }
        ],
        DeskFiles: [{ ID: 1, Title: "Note", Body: "**hi** <b>&amp;</b>", Pinned: 0 }],
        Profile: [{ Name: "Sam", Theme: "dawn", UIFontScalePct: 110 }],
        Habits: [{ ID: 1, Name: "Old data from removed features is kept" }],
        Templates: []
    });
    const { dir, result } = inDesk(
        t,
        (require) => {
            const { loadStore, saveStore, getRows, setRows, closeStore } = require("./server/db/store");
            const { readWorkbook } = require("./server/lib/excel");
            const before = readWorkbook(require("fs").readFileSync(process.env.DESK_DIR + "/kanban.xlsx"));
            const s = loadStore();
            const after = Object.fromEntries(Object.keys(before).map((n) => [n, getRows(s, n)]));
            setRows(s, "Cards", []);
            saveStore(s);
            closeStore();
            return { before, after, cardsAfterReopen: getRows(loadStore(), "Cards").length };
        },
        { file: "kanban.xlsx", setup: (d) => fs.writeFileSync(path.join(d, "kanban.xlsx"), workbook) }
    );
    assert.equal(result.before.Cards.length, 2);
    for (const [name, rows] of Object.entries(result.before)) {
        assert.deepEqual(result.after[name], rows, name);
    }
    assert.equal(result.cardsAfterReopen, 0);
    assert.deepEqual(fs.readFileSync(path.join(dir, "kanban.xlsx")), workbook);
    assert.ok(fs.existsSync(path.join(dir, "kanban.db")));
});
