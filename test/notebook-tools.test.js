// Spreadsheet formulas and CSV (spreadsheet notes) and the command palette's IT tools: pure functions, no server.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const load = (file) => import(path.join(__dirname, "..", "public", "js", file));

test("sheet formulas: arithmetic, ranges (arriving expanded), functions and Excel-style errors, without eval", async () => {
    const { evaluateFormula: f } = await load("sheet-formula.js");
    const cells = { A1: 1, A2: 2, A3: null, B1: '"apple"', B2: '"#DIV/0!"', C1: '"5"' };
    const cases = [
        ["SUM(A1,A2,A3)", 3],
        ["A1+A2*3", 7],
        ["(A1+A2)*3", 9],
        ["2^3^2", 64],
        ["-2^2", 4],
        ["50%", 0.5],
        ["0.1+0.2", 0.3],
        ["A1/0", "#DIV/0!"],
        ["B2+1", "#DIV/0!"],
        ["AVERAGE(A1,A2,B1)", 1.5],
        ['IF(A1>0,"yes","no")', "yes"],
        ['B1&" pie"', "apple pie"],
        ['IFERROR(A1/0,"n/a")', "n/a"],
        ["NOPE(1)", "#NAME?"],
        ["ROUND(2.345,2)", 2.35],
        ["ROUNDUP(1.21,1)", 1.3],
        ['COUNTIF(A1,A2,A3,">1")', 1],
        ["C1*2", 10],
        ["B1*2", "#VALUE!"],
        ["A1=1", "TRUE"],
        ["UPPER(B1)", "APPLE"],
        ["MOD(-3,5)", 2],
        ["COUNTA(A1,A3,B1)", 2],
        ["SUM(", "#ERROR"],
        ["alert(1)", "#NAME?"],
        ["constructor.constructor", "#NAME?"]
    ];
    for (const [expr, want] of cases) assert.equal(f(expr, cells), want, expr);
    const src = fs.readFileSync(path.join(__dirname, "..", "public", "js", "sheet-formula.js"), "utf8");
    assert.doesNotMatch(src, /\beval\(|\bFunction\(/);
});

test("sheet CSV: quotes, commas and line breaks survive a round trip; empty edges are trimmed", async () => {
    const { parseCsv, toCsv } = await load("sheet-csv.js");
    const rows = [
        ["Name", "Note", "=SUM(C2:C3)"],
        ['Say "hi"', "a, b", "1"],
        ["two\nlines", " padded ", ""]
    ];
    const csv = toCsv([...rows, ["", "", ""], ["", "", ""]]);
    assert.deepEqual(parseCsv(csv), rows);
    assert.deepEqual(parseCsv("﻿a,b\r\n1,2\r\n"), [
        ["a", "b"],
        ["1", "2"]
    ]);
    assert.equal(
        toCsv([
            ["", ""],
            ["", ""]
        ]),
        ""
    );
});

test("the spreadsheet bundle has no eval, new Function or inline handlers (the CSP would block them)", () => {
    const js = fs.readFileSync(path.join(__dirname, "..", "public", "js", "desk-sheet.bundle.js"), "utf8");
    assert.doesNotMatch(js, /\beval\(|\bFunction\(/, "rebuild with npm run build:desk-sheet");
    assert.doesNotMatch(js, /setAttribute\("on[a-z]+"/);
    // Its stylesheet only styles the grid and its menu, not the rest of the page
    const css = fs.readFileSync(path.join(__dirname, "..", "public", "js", "desk-sheet.bundle.css"), "utf8");
    const selectors = [
        ...css.replace(/@(keyframes|font-face)[^{]*\{([^{}]*\{[^{}]*\})*[^{}]*\}/g, "").matchAll(/([^{}]+)\{[^{}]*\}/g)
    ]
        .flatMap((m) => m[1].replace(/^@[^{]*\{/, "").split(","))
        .map((sel) => sel.trim());
    assert.ok(selectors.length > 50);
    assert.deepEqual(
        selectors.filter((sel) => !/\.jss|\.jcontextmenu|^:root$/.test(sel)),
        []
    );
});

test("palette tools: UUIDs, timestamps both ways, Base64 both ways, JSON formatting; ordinary searches get nothing", async () => {
    const { toolResults: t } = await load("desk-tools.js");
    assert.match(t("uuid")[0].value, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(t("guid 3")[0].value.split("\n").length, 3);

    const secs = t("1764806400");
    assert.equal(secs[0].label, "Read as Unix seconds");
    assert.equal(secs[0].value, "2025-12-04T00:00:00.000Z");
    assert.equal(t("1764806400000")[0].label, "Read as Unix milliseconds");
    const back = t("ts 2025-12-04T00:00:00Z");
    assert.equal(back.find((r) => r.label === "Unix seconds").value, "1764806400");
    assert.equal(back.find((r) => r.label === "Unix milliseconds").value, "1764806400000");
    assert.ok(t("now").some((r) => r.label === "ISO 8601 (UTC)"));
    assert.ok(t("ts not a date")[0].error);

    assert.equal(t("b64 hello wörld")[0].value, "aGVsbG8gd8O2cmxk");
    assert.equal(t("b64 aGVsbG8gd8O2cmxk")[0].value, "hello wörld");
    assert.equal(t("aGVsbG8gd29ybGQgZnJvbSB0aGUgZGVzaw==")[0].value, "hello world from the desk");

    const json = t('json {"a":1,"b":[1,2]}');
    assert.equal(json[0].value, '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}');
    assert.equal(json[1].value, '{"a":1,"b":[1,2]}');
    assert.ok(t('{"a":')[0].error);

    for (const q of ["board", "time off", "password", "passwordpassword1", "12345", "printer runbook"])
        assert.deepEqual(t(q), [], q);
});

test("note templates: meeting, runbook and incident start with a title and headings", async () => {
    const { NOTE_TEMPLATES, buildNoteTemplate } = await load("note-templates.js");
    const now = new Date(2026, 11, 4, 9, 30);
    assert.deepEqual(Object.keys(NOTE_TEMPLATES), ["meeting", "runbook", "incident"]);
    const meeting = buildNoteTemplate("meeting", now);
    assert.match(meeting.title, /^Meeting — Dec 4$/);
    assert.match(meeting.body, /^## Action items\n\n- \[ \] $/m);
    assert.match(buildNoteTemplate("runbook", now).body, /^## Roll back$/m);
    assert.match(buildNoteTemplate("incident", now).body, /^## Timeline$/m);
    assert.equal(buildNoteTemplate("nope"), null);
});
