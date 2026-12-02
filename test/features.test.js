// Unit tests for recurring-card schedules and .ics feed expansion (no server needed).
const path = require("node:path");
const os = require("node:os");
// These modules pull in the data layer; point it at a throwaway path so nothing touches kanban.xlsx.
process.env.KANBAN_DATA_FILE = path.join(os.tmpdir(), `desk-unit-${process.pid}.xlsx`);

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { isDueOn, normalizeRuleInput, describeSchedule } = require("../server/lib/recurring");
const { expandIcs, normalizeFeeds } = require("../server/lib/calendar-feeds");

const rule = (fields) => ({ StartDate: "2026-01-01", ...fields });

test("recurring schedules fire on the right days", () => {
    // 2026-12-07 is a Monday, 2026-12-12 a Saturday.
    assert.equal(isDueOn(rule({ Schedule: "daily" }), "2026-12-12"), true);
    assert.equal(isDueOn(rule({ Schedule: "weekdays" }), "2026-12-07"), true);
    assert.equal(isDueOn(rule({ Schedule: "weekdays" }), "2026-12-12"), false);
    assert.equal(isDueOn(rule({ Schedule: "weekly", Weekday: 1 }), "2026-12-07"), true);
    assert.equal(isDueOn(rule({ Schedule: "weekly", Weekday: 1 }), "2026-12-08"), false);
    assert.equal(isDueOn(rule({ Schedule: "monthly", MonthDay: 15 }), "2026-12-15"), true);
    // Day 31 falls back to the last day of shorter months.
    assert.equal(isDueOn(rule({ Schedule: "monthly", MonthDay: 31 }), "2027-02-28"), true);
    assert.equal(isDueOn(rule({ Schedule: "monthly", MonthDay: 31 }), "2026-12-30"), false);
    // Nothing before the start date.
    assert.equal(isDueOn(rule({ Schedule: "daily", StartDate: "2026-12-10" }), "2026-12-09"), false);
});

test("recurring rule input is validated and defaulted", () => {
    assert.ok(normalizeRuleInput({ schedule: "daily" }, "2026-12-01").error);
    assert.ok(normalizeRuleInput({ title: "x", schedule: "hourly" }, "2026-12-01").error);
    const { rule: weekly } = normalizeRuleInput({ title: " Report ", schedule: "weekly" }, "2026-12-01");
    assert.equal(weekly.title, "Report");
    assert.equal(weekly.weekday, 2); // 2026-12-01 is a Tuesday
    assert.equal(describeSchedule({ Schedule: "monthly", MonthDay: 22 }), "Monthly on the 22nd");
});

test("ics feeds expand recurrences, exceptions, all-day and cancelled events", () => {
    const text = fs.readFileSync(path.join(__dirname, "fixtures", "sample.ics"), "utf8");
    const events = expandIcs(text, new Date("2026-12-06T00:00:00Z"), new Date("2026-12-13T00:00:00Z"), {
        feedName: "Work",
        timeZone: "America/New_York"
    });
    // ICU may put a narrow no-break space before AM/PM; compare with plain spaces.
    const summary = events.map((e) => `${e.date} ${e.time || "all-day"} ${e.title}`.replace(/\s/g, " "));
    assert.deepEqual(summary, [
        "2026-12-07 11:00 AM–11:15 AM Team standup (moved)", // moved occurrence; Wed 12-09 is excluded
        "2026-12-10 all-day Offsite"
    ]);
    assert.equal(events[1].endDate, "2026-12-11"); // DTEND is exclusive
});

test("feed settings keep valid http(s)/webcal URLs only", () => {
    const feeds = normalizeFeeds([
        { name: "Work", url: "webcal://example.com/a.ics" },
        { name: "Bad", url: "ftp://example.com/b.ics" },
        { name: "Dup", url: "https://example.com/a.ics" },
        { url: "https://example.org/c.ics" }
    ]);
    assert.deepEqual(feeds, [
        { name: "Work", url: "https://example.com/a.ics" },
        { name: "example.org", url: "https://example.org/c.ics" }
    ]);
});

test("a card planned on an earlier day is no longer 'today'", () => {
    const { cardToFrontend, deskToday } = require("../server/lib/cards");
    assert.equal(cardToFrontend({ ID: 1, Title: "x", Status: "To Do", TodayDate: deskToday() }).Today, "1");
    assert.equal(cardToFrontend({ ID: 1, Title: "x", Status: "To Do", TodayDate: "2000-01-01" }).Today, "");
    assert.equal(cardToFrontend({ ID: 1, Title: "x", Status: "To Do" }).Today, "");
});
