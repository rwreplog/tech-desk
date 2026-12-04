// End-to-end tests: boots the real server on a free port against a temp copy of the sample workbook.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./support/start-server");

let base;
let stopServer;
let dataDir;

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
    ({ base, stop: stopServer, dataDir } = await startServer());
});

after(() => stopServer?.());

test("every GET data route responds without a server error", async () => {
    const routes = [
        "/",
        "/board-sync",
        "/archive-cards",
        "/desk-files",
        "/saved-links",
        "/saved-link-lists",
        "/calendar-events",
        "/calendar-summary",
        "/calendar-team",
        "/music",
        "/music/tag-catalog",
        "/stats",
        "/quick-wins",
        "/weekly-review",
        "/api/weekly-exports",
        "/templates",
        "/standup",
        "/activity-log",
        "/profile"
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
    assert.deepEqual(
        dups.map((c) => c.id),
        [a.json.id],
        "only the first Dup stays on the board"
    );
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

test("board & region settings round-trip and render", async () => {
    const before = await api("GET", "/profile");
    const saved = await api("POST", "/profile", {
        ...before.json,
        name: "Sam",
        columnLabels: { "To Do": "Backlog", Doing: "In progress", Done: "Shipped" },
        timeZone: "Europe/London",
        holidayRegion: "GB",
        linkRules: [{ name: "Tracker", host: "tracker.example", pattern: "/t/(\\d+)", label: "T-{1}" }]
    });
    assert.equal(saved.status, 200);

    const p = (await api("GET", "/profile")).json;
    assert.equal(p.timeZone, "Europe/London");
    assert.equal(p.holidayRegion, "GB");
    assert.equal(p.columnLabels.Doing, "In progress");
    assert.equal(p.linkRules[0].label, "T-{1}");

    await api("POST", "/create", { title: "Linked", status: "To Do", links: "https://tracker.example/t/42" });
    const page = (await api("GET", "/")).text;
    assert.ok(page.includes("<title>Sam&#39;s Desk</title>"), "desk title from profile name");
    assert.ok(page.includes(">In progress</span>"), "column label rendered");
    assert.ok(page.includes(">T-42</span>"), "link rule applied to pill");

    const bad = await api("POST", "/profile", { ...p, timeZone: "Not/AZone", linkRules: "" });
    assert.equal(bad.status, 200);
    const p2 = (await api("GET", "/profile")).json;
    assert.notEqual(p2.timeZone, "Not/AZone", "invalid zone rejected");
    assert.equal(p2.linkRules[0].name, "ClickUp", "blank rules restore defaults");
});

test("holiday seeding follows the region setting", async () => {
    const p = (await api("GET", "/profile")).json;
    await api("POST", "/profile", { ...p, holidayRegion: "CA" });
    const r = await api("POST", "/calendar-events/seed-holidays", { year: 2026 });
    assert.equal(r.status, 200);
    assert.equal(r.json.added, 10);
    const events = (await api("GET", "/calendar-events")).json;
    const list = Array.isArray(events) ? events : events.events || [];
    assert.ok(list.some((e) => e.title === "Victoria Day" && e.startDate === "2026-05-18"));

    await api("POST", "/profile", { ...p, holidayRegion: "none" });
    const off = await api("POST", "/calendar-events/seed-holidays", { year: 2026 });
    assert.equal(off.status, 400);
});

test("board-sync lists Done cards so the client does not drop them", async () => {
    const c = await api("POST", "/create", { title: "Finished thing", status: "Done" });
    const sync = await api("GET", "/board-sync");
    assert.ok(sync.json.cards.some((x) => x.id === c.json.id && x.status === "Done"));
});

test("startup gives the Notebook a pinned Scratchpad note (snippets/scratchpad merge)", async () => {
    const { json } = await api("GET", "/desk-files");
    const notes = Array.isArray(json) ? json : json.files || [];
    const scratch = notes.find((n) => n.title === "Scratchpad");
    assert.ok(scratch, "Scratchpad note missing");
    assert.ok(scratch.pinned === true || scratch.pinned === 1);
    assert.equal((await api("GET", "/snippets")).status, 404);
});

test("search covers cards (including archived), notes and links", async () => {
    const created = await api("POST", "/create", { title: "Quarterly zebra audit", status: "To Do" });
    await api("POST", "/move", { id: created.json.id, newStatus: "Archive" });
    await api("POST", "/desk-files/create", { title: "Zebra notes", body: "stripes" });
    const { json } = await api("GET", "/search?q=zebra");
    assert.deepEqual(
        json.cards.map((c) => [c.title, c.status]),
        [["Quarterly zebra audit", "Archive"]]
    );
    assert.deepEqual(
        json.notes.map((n) => n.title),
        ["Zebra notes"]
    );
    assert.deepEqual((await api("GET", "/search?q=z")).json, { cards: [], notes: [], links: [], events: [], people: [] });
    assert.deepEqual(
        (await api("GET", "/search?q=zebar")).json.notes.map((n) => n.title),
        ["Zebra notes"],
        "one-typo match"
    );
});

test("recurring cards: repeat on create, scheduled creation, no duplicates while open", async () => {
    const first = await api("POST", "/create", {
        title: "Weekly report",
        status: "To Do",
        repeat: { schedule: "weekly", weekday: 1 }
    });
    assert.equal(first.json.recurringRule.summary, "Every Mon");

    const daily = await api("POST", "/recurring-cards", { title: "Inbox zero", schedule: "daily" });
    assert.equal(daily.status, 200);
    assert.equal(daily.json.cardsCreated, 1);
    await api("GET", "/"); // page loads run the scheduler again
    const cards = (await api("GET", "/board-sync")).json.cards.filter((c) => c.title === "Inbox zero");
    assert.equal(cards.length, 1, "a second card was created while the first is still open");
    assert.ok(cards[0].dueDate, "recurring card should be due on its day");

    const bad = await api("POST", "/recurring-cards", { title: "x", schedule: "hourly" });
    assert.equal(bad.status, 400);
    const del = await api("POST", `/recurring-cards/${daily.json.rule.id}/delete`);
    assert.equal(del.status, 200);
});

test("backup download and restore", async () => {
    const dl = await fetch(base + "/backup");
    assert.equal(dl.status, 200);
    const snapshot = Buffer.from(await dl.arrayBuffer());

    const rejected = await fetch(base + "/backups/restore", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: "nope"
    });
    assert.equal(rejected.status, 400);

    await api("POST", "/create", { title: "Made after the backup", status: "To Do" });
    const restored = await fetch(base + "/backups/restore", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: snapshot
    });
    assert.equal(restored.status, 200);
    assert.match((await restored.json()).savedAs, /^desk-before-restore-/);
    const titles = (await api("GET", "/board-sync")).json.cards.map((c) => c.title);
    assert.ok(!titles.includes("Made after the backup"));
    const { json } = await api("GET", "/backups");
    assert.ok(json.backups.some((b) => b.name.startsWith("desk-before-restore-")));
});

test("Excel export restores as a backup; damaged and foreign files are refused without touching the desk", async () => {
    const xlsx = Buffer.from(await (await fetch(base + "/export.xlsx")).arrayBuffer());
    const send = (body) =>
        fetch(base + "/backups/restore", { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body });
    const titles = async () => (await api("GET", "/board-sync")).json.cards.map((c) => c.title).sort();
    const before = await titles();
    await api("POST", "/create", { title: "Made after the export", status: "To Do" });
    for (const bad of [Buffer.from("PK nonsense"), Buffer.from("SQLite format 3\0 nonsense"), xlsx.subarray(0, 400)]) {
        assert.equal((await send(bad)).status, 400);
    }
    assert.ok((await titles()).includes("Made after the export"));
    assert.equal((await send(xlsx)).status, 200);
    assert.deepEqual(await titles(), before);
});

test("calendar feed events: empty without feeds, validates the range", async () => {
    const ok = await api("GET", "/calendar-feed-events?start=2026-12-01&end=2026-12-31");
    assert.deepEqual(ok.json, { events: [], errors: [], feedCount: 0 });
    assert.equal((await api("GET", "/calendar-feed-events?start=2026-12-31&end=2026-12-01")).status, 400);
    const summary = await api("GET", "/calendar-summary");
    assert.deepEqual(summary.json.meetingsToday, []);
});

test("export everything as JSON; import cards from CSV and Trello", async () => {
    const exp = await api("GET", "/export.json");
    assert.equal(exp.status, 200);
    assert.ok(Array.isArray(exp.json.sheets.Cards));

    const csv =
        'title,status,priority,due,labels\n"Write, with comma",In progress,high,2027-01-05,"Docs, Infra"\nShip it,done,,,\n,To Do,,,\n';
    const dry = await api("POST", "/import?dryRun=1", { filename: "cards.csv", text: csv });
    assert.deepEqual([dry.json.count, dry.json.skipped, dry.json.byStatus], [2, 1, { Doing: 1, Done: 1 }]);
    const before = (await api("GET", "/board-sync")).json.cards.length;
    const done = await api("POST", "/import", { filename: "cards.csv", text: csv });
    assert.equal(done.json.imported, 2);
    const cards = (await api("GET", "/board-sync")).json.cards;
    assert.equal(cards.length, before + 2);
    const csvCard = cards.find((c) => c.title === "Write, with comma");
    assert.deepEqual([csvCard.status, csvCard.dueDate], ["Doing", "2027-01-05"]);

    const trello = {
        lists: [
            { id: "l1", name: "Backlog" },
            { id: "l2", name: "Done", closed: false },
            { id: "l3", name: "Old", closed: true }
        ],
        checklists: [
            {
                id: "c1",
                checkItems: [
                    { name: "first", state: "complete", pos: 1 },
                    { name: "second", state: "incomplete", pos: 2 }
                ]
            }
        ],
        cards: [
            { name: "Trello task", idList: "l1", desc: "from trello", idChecklists: ["c1"], labels: [{ name: "Design" }] },
            { name: "Finished", idList: "l2" },
            { name: "In closed list", idList: "l3" },
            { name: "Archived card", idList: "l1", closed: true }
        ]
    };
    const t = await api("POST", "/import", { filename: "board.json", text: JSON.stringify(trello) });
    assert.deepEqual([t.json.imported, t.json.skipped, t.json.byStatus], [2, 2, { "To Do": 1, Done: 1 }]);

    const bad = await api("POST", "/import", { filename: "x.json", text: '{"hello":1}' });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /Trello/);
});

test("board HTML escapes card text and board-sync?full=1 returns whole rows", async () => {
    const created = await api("POST", "/create", { title: '<script>alert("x")</script>', status: "To Do" });
    assert.ok(created.json.card && created.json.card.ID === created.json.id, "create returns the stored row");
    const page = await api("GET", "/");
    assert.ok(!page.text.includes('<script>alert("x")</script>'));
    assert.ok(page.text.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"));
    const sync = await api("GET", "/board-sync?full=1");
    const row = sync.json.cards.find((c) => c.id === created.json.id)?.row;
    assert.equal(row?.Title, '<script>alert("x")</script>');
});

test("web push: key, subscription validation, unreachable endpoints don't break sending", async () => {
    const key = await api("GET", "/push/key");
    assert.match(key.json.publicKey, /^[A-Za-z0-9_-]{80,}$/);
    assert.equal((await api("POST", "/push/subscribe", { subscription: { endpoint: "http://insecure" } })).status, 400);
    const sub = {
        endpoint: "https://push.example.invalid/abc",
        keys: {
            p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
            auth: "tBHItJI5svbpez7KI4CCXg"
        }
    };
    const ok = await api("POST", "/push/subscribe", { subscription: sub });
    assert.equal(ok.status, 200);
    assert.equal((await api("POST", "/push/status", { endpoint: sub.endpoint })).json.subscribed, true);
    assert.equal((await api("POST", "/push/test")).json.delivered, 0);
    await api("POST", "/push/unsubscribe", { endpoint: sub.endpoint });
    assert.equal((await api("POST", "/push/status", { endpoint: sub.endpoint })).json.subscribed, false);
});

test("columns: add an in-progress column, use it, rename it, remove it (cards move back)", async () => {
    const base = (await api("GET", "/profile")).json;
    const cols = base.columns.map(({ key, label }) => ({ key, label }));
    const withReview = [...cols.slice(0, -1), { label: "Review" }, cols[cols.length - 1]];
    await api("POST", "/profile", { ...base, columns: withReview });
    const after = (await api("GET", "/profile")).json.columns;
    assert.deepEqual(
        after.map((c) => [c.key, c.kind]),
        [
            ["To Do", "todo"],
            ["Doing", "doing"],
            ["Review", "doing"],
            ["Done", "done"]
        ]
    );

    const card = await api("POST", "/create", { title: "Needs review", status: "To Do" });
    assert.equal((await api("POST", "/move", { id: card.json.id, newStatus: "Review" })).status, 200);
    assert.equal((await api("POST", "/move", { id: card.json.id, newStatus: "Nope" })).status, 400);
    const page = (await api("GET", "/")).text;
    assert.match(page, /data-column="Review" data-kind="doing"/);
    const stats = (await api("GET", "/stats")).json;
    assert.ok(stats.doing >= 1, "in-progress count includes the new column");

    // rename keeps the key (cards stay put)
    const renamed = after.map((c) => ({ key: c.key, label: c.key === "Review" ? "Code review" : c.label }));
    await api("POST", "/profile", { ...base, columns: renamed });
    const r2 = (await api("GET", "/profile")).json;
    assert.equal(r2.columnLabels.Review, "Code review");
    assert.equal((await api("GET", "/board-sync")).json.cards.find((c) => c.id === card.json.id).status, "Review");

    // remove → its cards move to the column before it
    await api("POST", "/profile", { ...base, columns: renamed.filter((c) => c.key !== "Review") });
    assert.deepEqual(
        (await api("GET", "/profile")).json.columns.map((c) => c.key),
        ["To Do", "Doing", "Done"]
    );
    assert.equal((await api("GET", "/board-sync")).json.cards.find((c) => c.id === card.json.id).status, "Doing");
});

test("plan for today: POST /today sets and clears the flag; planned cards are listed in /standup", async () => {
    const created = await api("POST", "/create", { title: "Today test card", status: "To Do" });
    const id = created.json.card.ID;
    const on = await api("POST", "/today", { id, today: true });
    assert.equal(on.status, 200);
    assert.equal(on.json.card.Today, "1");
    const standup = await api("GET", "/standup");
    assert.ok(standup.json.planned.some((p) => p.id === id && p.title === "Today test card"));
    const off = await api("POST", "/today", { id, today: false });
    assert.equal(off.json.card.Today, "");
    assert.equal((await api("POST", "/today", { id: 999999, today: true })).status, 404);
});

test("card history records changes and is returned newest first", async () => {
    const { json } = await api("POST", "/create", { title: "History card", status: "To Do" });
    const id = json.card.ID;
    await api("POST", "/move", { id, newStatus: "Doing" });
    await api("POST", "/update", { id, originalTitle: "History card", title: "History card v2", priority: "High" });
    await api("POST", "/blocker", { id, isBlocker: true });
    await api("POST", "/move", { id, newStatus: "Done" });
    const { status, json: h } = await api("GET", `/card-history?id=${id}`);
    assert.equal(status, 200);
    assert.deepEqual(
        h.events.map((e) => e.type),
        ["completed", "blocker", "priority", "renamed", "moved", "created"]
    );
    assert.equal(h.events.find((e) => e.type === "renamed").detail, "History card → History card v2");
    assert.equal((await api("GET", "/card-history?id=999999")).status, 404);
});

test("week plan: save this/next week's focus (max 5); this week's cards carry the Focus flag", async () => {
    const ids = [];
    for (let i = 1; i <= 6; i++) ids.push((await api("POST", "/create", { title: `Focus ${i}`, status: "To Do" })).json.card.ID);
    const saved = await api("POST", "/week-plan", { week: "this", cardIds: ids });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.cardIds.length, 5, "capped at 5");
    await api("POST", "/week-plan", { week: "next", cardIds: [ids[5]] });
    const { json: plan } = await api("GET", "/week-plan");
    assert.deepEqual(
        plan.thisWeek.cards.map((c) => c.title),
        ["Focus 1", "Focus 2", "Focus 3", "Focus 4", "Focus 5"]
    );
    assert.deepEqual(
        plan.nextWeek.cards.map((c) => c.title),
        ["Focus 6"]
    );
    assert.ok(plan.candidates.some((c) => c.title === "Focus 6"));
    const { json: sync } = await api("GET", "/board-sync?full=1");
    const flag = (title) => sync.cards.find((c) => c.title === title).row.Focus;
    assert.equal(flag("Focus 1"), "1");
    assert.equal(flag("Focus 6"), "", "next week's plan isn't this week's focus");
    assert.equal((await api("POST", "/week-plan", { week: "someday", cardIds: [] })).status, 400);
    await api("POST", "/week-plan", { week: "this", cardIds: [] });
});

test("card mentions: notes that link to a card are listed", async () => {
    const { json } = await api("POST", "/create", { title: "Linked card", status: "To Do" });
    const id = json.card.ID;
    await api("POST", "/desk-files/create", { title: "Mentions it", body: `See [Linked card](card:${id}) soon`, folder: "" });
    await api("POST", "/desk-files/create", { title: "Different card", body: `[Other](card:${id}0)`, folder: "" });
    const { json: m } = await api("GET", `/card-mentions?id=${id}`);
    assert.deepEqual(
        m.notes.map((n) => n.title),
        ["Mentions it"]
    );
    assert.equal((await api("GET", "/card-mentions")).status, 400);
});

test("note images: PNG uploads are stored by hash and served safely; SVG and junk are refused", async () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const png = fs.readFileSync(path.join(__dirname, "fixtures", "pixel.png"));
    const up = await fetch(base + "/note-images", { method: "POST", headers: { "Content-Type": "image/png" }, body: png });
    assert.equal(up.status, 200);
    const { url } = await up.json();
    assert.match(url, /^\/note-images\/[a-f0-9]{64}\.png$/);
    const again = await (
        await fetch(base + "/note-images", { method: "POST", headers: { "Content-Type": "image/png" }, body: png })
    ).json();
    assert.equal(again.url, url, "same bytes, same file");
    const got = await fetch(base + url);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get("content-type"), "image/png");
    assert.equal(got.headers.get("x-content-type-options"), "nosniff");
    const svg = await fetch(base + "/note-images", {
        method: "POST",
        headers: { "Content-Type": "image/svg+xml" },
        body: "<svg onload=alert(1)></svg>"
    });
    assert.equal(svg.status, 415);
    const fake = await fetch(base + "/note-images", {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: "not really a png file"
    });
    assert.equal(fake.status, 415);
    assert.equal((await fetch(base + "/note-images/../kanban.xlsx")).status, 404);
    assert.equal((await fetch(base + "/note-images/abc.png")).status, 404);
});

test("note images are backed up, and a restore puts back missing or cut-off ones", async () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const png = fs.readFileSync(path.join(__dirname, "fixtures", "pixel.png"));
    const { url } = await (
        await fetch(base + "/note-images", { method: "POST", headers: { "Content-Type": "image/png" }, body: png })
    ).json();
    const live = path.join(dataDir, url);
    const copy = path.join(dataDir, "backups", url);
    await api("POST", "/backups/run", {});
    assert.deepEqual(fs.readFileSync(copy), png);
    const backup = Buffer.from(await (await fetch(base + "/backup")).arrayBuffer());
    const restore = () =>
        fetch(base + "/backups/restore", {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream" },
            body: backup
        });
    fs.rmSync(live);
    assert.equal((await restore()).status, 200);
    assert.deepEqual(fs.readFileSync(live), png);
    fs.writeFileSync(live, png.subarray(0, 10));
    assert.equal((await restore()).status, 200);
    assert.deepEqual(fs.readFileSync(live), png);
    assert.deepEqual(fs.readFileSync(copy), png, "the good copy is never replaced by a shorter one");
});

test("day plan: placing a card plans it for today; bad times are refused; leaving Today clears the slot", async () => {
    const { json } = await api("POST", "/create", { title: "Day plan card", status: "To Do" });
    const id = json.card.ID;
    const slotOf = async () => (await api("GET", "/day-plan")).json.cards.find((c) => c.id === id)?.slot;
    assert.equal((await api("POST", "/day-plan", { id, start: 600, minutes: 45 })).status, 200);
    assert.deepEqual(await slotOf(), { start: 600, minutes: 45 });
    for (const bad of [
        { start: -15, minutes: 30 },
        { start: 1430, minutes: 30 },
        { start: 600, minutes: 5 },
        { start: "600", minutes: 30 }
    ]) {
        assert.equal((await api("POST", "/day-plan", { id, ...bad })).status, 400);
    }
    await api("POST", "/day-plan", { id, start: null });
    assert.equal(await slotOf(), null); // off the timeline, still on the Today list
    await api("POST", "/day-plan", { id, start: 600, minutes: 45 });
    await api("POST", "/today", { id, today: false });
    await api("POST", "/today", { id, today: true });
    assert.equal(await slotOf(), null);
});

test("card-done lists finished cards, archived ones included", async () => {
    const make = async (status) => (await api("POST", "/create", { title: `Done check ${status}`, status })).json.card.ID;
    const open = await make("To Do");
    const done = await make("Done");
    assert.deepEqual((await api("GET", `/card-done?ids=${open},${done},junk`)).json.done, [done]);
});

test("a card due today isn't overdue; one due earlier is", async () => {
    const { zonedDateString } = require("../server/lib/time-zone");
    const count = async () => (await api("GET", "/stats")).json.overdue;
    const day = (n) => zonedDateString(new Date(Date.now() + n * 86400000), "America/New_York");
    const zone = (await api("GET", "/profile")).json;
    await api("POST", "/profile", { ...zone, timeZone: "America/New_York" });
    const before = await count();
    await api("POST", "/create", { title: "Due now", status: "To Do", dueDate: day(0) });
    assert.equal(await count(), before);
    await api("POST", "/create", { title: "Due before", status: "To Do", dueDate: day(-1) });
    assert.equal(await count(), before + 1);
});

test("the activity log returns more than the latest 50 changes", async () => {
    for (let i = 0; i < 60; i++) {
        await api("POST", "/activity-log", { action: "Created card", cardTitle: `Logged ${i}` });
    }
    const log = (await api("GET", "/activity-log")).json;
    assert.equal(log.filter((row) => /^Logged \d+$/.test(row.CardTitle)).length, 60);
});

test("note folders: rename moves every note and keeps dates; taken, reserved and blank names are refused", async () => {
    const make = async (title, folder) => (await api("POST", "/desk-files/create", { title, body: "x", folder })).json;
    const a = await make("Folder a", "Old name");
    const b = await make("Folder b", "Old name");
    const c = await make("Folder c", "Taken");
    const rename = (from, to) => api("POST", "/desk-files/rename-folder", { from, to });
    assert.equal((await rename("Old name", "taken")).status, 409);
    assert.equal((await rename("Old name", "Unfiled")).status, 400);
    assert.equal((await rename("Old name", " ")).status, 400);
    assert.equal((await rename("No such folder", "X")).status, 404);
    assert.equal((await rename("Old name", "OLD NAME")).json.renamed, 2, "changing only the case works");
    const get = async (n) => (await api("GET", `/desk-files/${n.id}`)).json;
    assert.deepEqual([(await get(a)).folder, (await get(b)).folder, (await get(c)).folder], ["OLD NAME", "OLD NAME", "Taken"]);
    assert.equal((await get(a)).updatedAt, a.updatedAt);
    await api("POST", "/desk-files/update", { id: a.id, folder: "Taken" });
    assert.deepEqual([(await get(a)).folder, (await get(a)).updatedAt], ["Taken", a.updatedAt]);
});

test("weekly review looks ahead: next week's due cards and calendar, cards to clean up, this week's notes", async () => {
    const { weekStarts } = require("../server/lib/week-plan");
    const nextMonday = weekStarts().nextWeek;
    const [y, m, d] = nextMonday.split("-").map(Number);
    const tuesday = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    await api("POST", "/create", { title: "Due next Tuesday", status: "To Do", dueDate: tuesday, labels: "Infra" });
    await api("POST", "/calendar-events/create", {
        title: "",
        personName: "Sam",
        eventType: "pto",
        startDate: tuesday,
        endDate: tuesday
    });
    await api("POST", "/desk-files/create", { title: "Retro notes", body: "x", folder: "Meetings" });
    const done = (await api("POST", "/create", { title: "Shipped with a label", status: "To Do", labels: "Docs, Infra" })).json;
    await api("POST", "/move", { id: done.id, newStatus: "Done" });

    const r = (await api("GET", "/weekly-review")).json;
    assert.equal(r.nextWeek.start, nextMonday);
    assert.ok(r.nextWeek.due.some((c) => c.title === "Due next Tuesday" && c.dueDate === tuesday));
    assert.ok(r.nextWeek.events.some((e) => e.person === "Sam" && e.type === "pto"));
    assert.ok(r.notesThisWeek.some((n) => n.title === "Retro notes" && n.folder === "Meetings"));
    assert.ok(!r.notesThisWeek.some((n) => n.title.toLowerCase() === "scratchpad"));
    assert.deepEqual(r.completedThisWeek.find((c) => c.title === "Shipped with a label").labels, ["Docs", "Infra"]);
    assert.equal(typeof r.completedLastWeek, "number");
    assert.ok(r.cleanup.every((c) => c.days >= 14 && (c.reason === "parked" || c.status === "To Do")));
});

test("spreadsheet notes: kind is kept through create, update and the list; text notes stay notes", async () => {
    const csv = 'Item,Qty\nDock,"3"\nTotal,=SUM(B2:B2)';
    const sheet = (await api("POST", "/desk-files/create", { title: "Budget", body: csv, kind: "sheet" })).json;
    assert.equal(sheet.kind, "sheet");
    assert.equal(sheet.body, csv);
    const text = (await api("POST", "/desk-files/create", { title: "Plain", body: "x", kind: "bogus" })).json;
    assert.equal(text.kind, "note");
    await api("POST", "/desk-files/update", { id: sheet.id, body: csv + "\nMore,1" });
    const again = (await api("GET", `/desk-files/${sheet.id}`)).json;
    assert.equal(again.kind, "sheet");
    assert.ok(again.body.endsWith("More,1"));
    const list = (await api("GET", "/desk-files")).json;
    assert.equal(list.find((n) => n.id === sheet.id).kind, "sheet");
    assert.equal(list.find((n) => n.id === text.id).kind, "note");
});
