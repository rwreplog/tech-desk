// Quick capture shorthand parser (public/js/quick-parse.js), with a fixed "now": Wed Dec 2, 2026.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = () => import(pathToFileURL(path.join(__dirname, "..", "public", "js", "quick-parse.js")).href);
const now = new Date(2026, 11, 2, 15, 30); // Wednesday
const opts = {
    now,
    labels: ["Backend", "Frontend", "Docs"],
    columns: [
        { key: "To Do", label: "To Do" },
        { key: "Doing", label: "Doing" },
        { key: "In Review", label: "Review" },
        { key: "Done", label: "Done" }
    ]
};

test("pulls priority, labels, column and due date out of the title", async () => {
    const { parseQuickCapture } = await load();
    const r = parseQuickCapture("Fix login bug tomorrow !high #backend @doing", opts);
    assert.equal(r.title, "Fix login bug");
    assert.equal(r.dueDate, "2026-12-03");
    assert.equal(r.priority, "High");
    assert.deepEqual(r.labels, ["Backend"]);
    assert.equal(r.status, "Doing");
});

test("date phrases", async () => {
    const { parseQuickCapture } = await load();
    const due = (s) => parseQuickCapture(`Task ${s}`, opts).dueDate;
    assert.equal(due("today"), "2026-12-02");
    assert.equal(due("tmrw"), "2026-12-03");
    assert.equal(due("fri"), "2026-12-04");
    assert.equal(due("wednesday"), "2026-12-02", "a weekday that is today means today");
    assert.equal(due("mon"), "2026-12-07");
    assert.equal(due("next week"), "2026-12-07");
    assert.equal(due("next fri"), "2026-12-11");
    assert.equal(due("in 3 days"), "2026-12-05");
    assert.equal(due("2w"), "2026-12-16");
    assert.equal(due("eow"), "2026-12-04");
    assert.equal(due("dec 24"), "2026-12-24");
    assert.equal(due("jan 5"), "2027-01-05", "a passed month/day rolls to next year");
    assert.equal(due("5 jan"), "2027-01-05");
    assert.equal(due("12/31"), "2026-12-31");
    assert.equal(due("3/4/2027"), "2027-03-04");
    assert.equal(due("2027-02-10"), "2027-02-10");
    assert.equal(due("feb 30"), null, "impossible dates are ignored");
});

test("dates are only taken at the end or after due/by/on", async () => {
    const { parseQuickCapture } = await load();
    const a = parseQuickCapture("Plan monday standup", opts);
    assert.equal(a.dueDate, null);
    assert.equal(a.title, "Plan monday standup");
    const b = parseQuickCapture("Send invoice by fri to finance", opts);
    assert.equal(b.dueDate, "2026-12-04");
    assert.equal(b.title, "Send invoice to finance");
    const c = parseQuickCapture("Fix today's build", opts);
    assert.equal(c.dueDate, null);
    assert.equal(c.title, "Fix today's build");
});

test("labels match existing names, new ones are kept; columns match key or label", async () => {
    const { parseQuickCapture } = await load();
    const r = parseQuickCapture("Write guide #DOCS #onboarding @review", opts);
    assert.deepEqual(r.labels, ["Docs", "onboarding"]);
    assert.equal(r.status, "In Review");
    const unknown = parseQuickCapture("Ping @alex about it", opts);
    assert.equal(unknown.status, null);
    assert.equal(unknown.title, "Ping @alex about it", "an unknown @word stays in the title");
});

test("priority spellings", async () => {
    const { parseQuickCapture } = await load();
    assert.equal(parseQuickCapture("A !!", opts).priority, "High");
    assert.equal(parseQuickCapture("A !l", opts).priority, "Low");
    assert.equal(parseQuickCapture("A !med", opts).priority, "Medium");
    assert.equal(parseQuickCapture("Wow! great", opts).priority, null);
});
