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
    // A moved occurrence keeps the key of its original slot, so its note stays attached
    assert.equal(events[0].noteKey, "standup-1|2026-12-07T09:30:00");
    assert.equal(events[1].noteKey, "offsite-1");
});

const MEETING_ICS = (day, prevDay) =>
    [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Test//EN",
        "BEGIN:VEVENT",
        "UID:sync-1",
        "SUMMARY:Platform [sync]",
        `DTSTART:${prevDay}T150000Z`,
        `DTEND:${prevDay}T153000Z`,
        "RRULE:FREQ=WEEKLY",
        "LOCATION:https://meet.example.com/a_b_c",
        "ORGANIZER;CN=Sam Lee:mailto:sam@example.com",
        "ATTENDEE;CN=Sam Lee:mailto:sam@example.com",
        "ATTENDEE:mailto:jo_r@example.com",
        "ATTENDEE;PARTSTAT=DECLINED;CN=Pat:mailto:pat@example.com",
        "ATTENDEE;CUTYPE=ROOM;CN=Room 4:mailto:room4@example.com",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:review-1",
        "SUMMARY:Review",
        `DTSTART:${day}T160000Z`,
        `DTEND:${day}T170000Z`,
        "END:VEVENT",
        "END:VCALENDAR",
        ""
    ].join("\r\n");

test("feed events list attendees without rooms or people who declined", () => {
    const [ev] = expandIcs(
        MEETING_ICS("20261209", "20261202"),
        new Date("2026-12-02T00:00:00Z"),
        new Date("2026-12-03T00:00:00Z"),
        { timeZone: "UTC" }
    );
    assert.deepEqual(ev.attendees, ["Sam Lee", "jo_r@example.com"]);
});

test("meeting notes: one per occurrence, filled in, linked to the previous one; the day plan lists meetings", async () => {
    const { startServer } = require("./support/start-server");
    const { api } = require("./support/browser");
    const ymd = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    const feed = require("node:http").createServer((req, res) =>
        res.end(MEETING_ICS(ymd(0).replace(/-/g, ""), ymd(-7).replace(/-/g, "")))
    );
    await new Promise((r) => feed.listen(0, "127.0.0.1", r));
    const { base, stop } = await startServer();
    try {
        const http = api(base);
        const url = `http://127.0.0.1:${feed.address().port}/a.ics`;
        await http.post("/profile", { ...(await http.get("/profile")), timeZone: "UTC", calendarFeeds: [{ name: "Work", url }] });
        const on = async (d) =>
            (await http.get(`/calendar-feed-events?start=${d}&end=${d}`)).events.find((e) => e.uid === "sync-1");
        const [last, now] = [await on(ymd(-7)), await on(ymd(0))];
        assert.equal(now.noteId, null);

        const first = await http.post("/meeting-notes", { noteKey: last.noteKey, date: last.date });
        const second = await http.post("/meeting-notes", { noteKey: now.noteKey, date: now.date });
        assert.ok(first.created && second.created && first.id !== second.id);
        assert.deepEqual(await http.post("/meeting-notes", { noteKey: now.noteKey, date: now.date }), {
            id: second.id,
            created: false
        });
        assert.equal((await on(ymd(0))).noteId, second.id);

        const note = await http.get(`/desk-files/${second.id}`);
        assert.equal(note.folder, "Meetings");
        assert.match(note.body, /Attendees:\*\* Sam Lee, jo\\_r@example\.com/);
        assert.match(note.body, /https:\/\/meet\.example\.com\/a_b_c/);
        assert.ok(note.body.includes(`(note:${first.id})`));
        assert.match((await http.post("/meeting-notes", { noteKey: "nope", date: ymd(0) })).error, /no longer/);

        const plan = await http.get("/day-plan");
        assert.deepEqual(
            plan.meetings.map((m) => [m.start, m.end, m.noteId]),
            [
                [900, 930, second.id],
                [960, 1020, null]
            ]
        );
    } finally {
        stop();
        feed.close();
    }
});

test("day plan slots: gaps, fitting a dropped card, side-by-side overlaps", async () => {
    const m = await import("../public/js/day-plan-slots.js");
    const busy = [
        { start: 600, end: 660 },
        { start: 630, end: 690 },
        { start: 720, end: 780 }
    ];
    assert.deepEqual(m.freeGaps(busy, 540, 840), [
        { start: 540, end: 600 },
        { start: 690, end: 720 },
        { start: 780, end: 840 }
    ]);
    assert.deepEqual(m.fitSlot(560, 30, busy), { start: 560, minutes: 30 });
    assert.deepEqual(m.fitSlot(615, 60, busy), { start: 690, minutes: 30 }); // past the meetings, cut to the gap
    assert.equal(m.fitSlot(1430, 30, []), null);
    const lanes = m.layoutLanes([
        { start: 600, end: 660 },
        { start: 630, end: 690 },
        { start: 700, end: 720 }
    ]);
    assert.deepEqual(
        lanes.map((l) => [l.lane, l.lanes]),
        [
            [0, 2],
            [1, 2],
            [0, 1]
        ]
    );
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

test("card history keeps the order things happened when the clock steps back or events share a millisecond", () => {
    const { cardOps } = require("../server/db");
    const { cardHistory } = require("../server/lib/card-history");
    const id = cardOps.create({ title: "Clock card", status: "To Do", created_at: "2026-12-01T10:00:00.000Z" }).lastInsertRowid;
    const at = ["10:00:00.000", "10:00:01.000", "10:00:01.000", "09:59:58.000"].map((t) => `2026-12-01T${t}Z`);
    ["created", "renamed", "priority", "completed"].forEach((type, i) =>
        cardOps.appendHistory(id, { at: at[i], type, detail: "" })
    );
    assert.deepEqual(
        cardHistory(id).map((e) => e.type),
        ["completed", "priority", "renamed", "created"]
    );
});
