// Things you see at a glance: sidebar counts, the Today rail on big monitors, a line of each note in the
// Notebook list, "3 due" on a busy calendar day, People cards with time off and cards, the week planner's
// labels, the short "done" moment when a card lands in Done, board cards that are all one size, the date and
// next meeting in the top bar, and Review's lists ending level with the day plan.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./support/start-server");
const { launchBrowser, openDesk, waitFor, sleep, api } = require("./support/browser");

const ymd = (days = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

let srv, browser, http;
const ids = {};
test.before(async () => {
    srv = await startServer();
    browser = await launchBrowser();
    http = api(srv.base);
    const add = async (key, body) => (ids[key] = (await http.post("/create", body)).id);
    await add("late", { title: "Glance overdue card", status: "To Do", dueDate: ymd(-3) });
    await add("busy1", { title: "Glance due A", status: "To Do", dueDate: ymd(2) });
    await add("busy2", { title: "Glance due B", status: "To Do", dueDate: ymd(2) });
    await add("busy3", { title: "Glance due C", status: "To Do", dueDate: ymd(2) });
    await add("blocked", {
        title: "Glance blocked card",
        status: "Doing",
        priority: "High",
        labels: "network,vendor",
        description: "Waiting on Quinn Harper"
    });
    await http.post("/blocker", { id: ids.blocked, isBlocker: true });
    await http.post("/today", { id: ids.blocked, today: true });
    await http.post("/calendar-team/create", { name: "Quinn Harper", role: "Network" });
    await http.post("/calendar-events/create", {
        personName: "Quinn Harper",
        eventType: "pto",
        startDate: ymd(5),
        endDate: ymd(6)
    });
    await http.post("/desk-files/create", {
        title: "Glance note",
        body: "## Steps\n- Check the [switch](https://example.com) uplink first"
    });
    await http.post("/desk-files/create", {
        title: "Editor note",
        body: "<h2>Plan</h2><p>Swap Q&amp;A links</p>"
    });
});
test.after(async () => {
    await browser?.close();
    srv?.stop();
});

test("sidebar: Board counts overdue cards and Review counts blockers", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base);
    const expected = await page.evaluate(() => {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const open = [...document.querySelectorAll(".board .card")].filter(
            (c) => c.closest(".column")?.dataset.column !== "Done"
        );
        const late = open.filter((c) => c.dataset.dueDate && new Date(c.dataset.dueDate.slice(0, 10) + "T00:00:00") < today);
        return { late: late.length, blockers: open.filter((c) => c.dataset.blocker === "1").length };
    });
    assert.ok(expected.late >= 1 && expected.blockers >= 1);
    const badge = (id) => page.$eval(id, (b) => (b.hidden ? "" : b.textContent.trim()));
    await waitFor(page, () => !document.getElementById("boardNavBadge").hidden);
    assert.equal(await badge("#boardNavBadge"), expected.late > 9 ? "9+" : String(expected.late));
    assert.equal(await badge("#reviewNavBadge"), String(expected.blockers));
    assert.match(await page.$eval("#reviewWorkspaceBtn", (b) => b.title), /blocker/);
    assert.deepEqual(errors, []);
    await page.close();
});

test("board: a Today rail beside the columns on a big monitor, and none on a laptop", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, { width: 2400, height: 1300 });
    await waitFor(
        page,
        () =>
            !document.getElementById("boardTodayRail").hidden &&
            /Planned/.test(document.getElementById("boardTodayRail").textContent)
    );
    const rail = await page.$eval("#boardTodayRail", (r) => r.textContent.replace(/\s+/g, " "));
    assert.match(rail, /Glance blocked card/, "planned card listed");
    assert.match(rail, /Glance overdue card.*Overdue/, "overdue card listed as overdue");
    assert.match(rail, /Out/);
    // Rail rows open the card
    await page.click(`#boardTodayRail [data-rail-card="${ids.blocked}"]`);
    await waitFor(page, () => document.getElementById("editModal")?.classList.contains("open"));
    assert.equal(await page.$eval("#editModal", (m) => m.classList.contains("open")), true);
    await page.keyboard.press("Escape");
    // The PTO strip steps aside while the rail shows who's out
    assert.equal(await page.$eval("#workspaceOutTodayBar", (b) => getComputedStyle(b).display), "none");
    await page.setViewport({ width: 1440, height: 900 });
    await waitFor(page, () => document.getElementById("boardTodayRail").hidden);
    assert.equal(await page.$eval("#boardTodayRail", (r) => r.hidden), true);
    assert.deepEqual(errors, []);
    await page.close();
});

test("notebook: each note shows a plain line of its text under the title", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, { hash: "notebook" });
    await waitFor(page, () => document.querySelector(".desk-files-list-preview"));
    const preview = await page.evaluate(() => {
        const item = [...document.querySelectorAll(".desk-files-list-item")].find((b) => /Glance note/.test(b.textContent));
        return item?.querySelector(".desk-files-list-preview")?.textContent;
    });
    assert.equal(preview, "Steps", "the heading's text, without the ## marker");
    const htmlPreview = await page.evaluate(() => {
        const item = [...document.querySelectorAll(".desk-files-list-item")].find((b) => /Editor note/.test(b.textContent));
        return item?.querySelector(".desk-files-list-preview")?.textContent;
    });
    assert.equal(htmlPreview, "Plan", "an editor (HTML) note stops at the end of its first block");
    assert.deepEqual(errors, []);
    await page.close();
});

test("calendar: three cards due on one day fold into one '3 due' chip that opens the day", async (t) => {
    if (!browser) return t.skip("no browser");
    const day = ymd(2);
    const { page, errors } = await openDesk(browser, srv.base, { hash: "calendar" });
    // Two days ahead may be next month: step forward until that day is on the grid
    for (let i = 0; i < 2 && !(await page.$(`.calendar-day[data-date="${day}"]`)); i++) {
        await page.click("#calendarNextBtn").catch(() => {});
        await sleep(300);
    }
    const chip = await waitFor(page, (d) => document.querySelector(`[data-due-day="${d}"]`)?.textContent.trim(), day);
    assert.equal(chip, "3 due");
    assert.equal(await page.$$eval("[data-due-card]", (els) => els.filter((e) => /Glance due/.test(e.title)).length), 0);
    await page.click(`[data-due-day="${day}"]`);
    await waitFor(page, () => document.querySelector("#calendarDayDetailModal.open"));
    const detail = await page.$eval("#calendarDayDetailModal", (m) => m.textContent);
    assert.match(detail, /Glance due A/);
    assert.match(detail, /Glance due C/);
    assert.deepEqual(errors, []);
    await page.close();
});

test("people: a card shows next time off and how many open cards mention them", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, { hash: "people" });
    await waitFor(page, () => /Quinn Harper/.test(document.getElementById("peopleGrid")?.textContent || ""));
    const facts = await page.evaluate(() => {
        const card = [...document.querySelectorAll(".people-card")].find((c) => /Quinn Harper/.test(c.textContent));
        return card?.querySelector(".people-card-facts")?.textContent.replace(/\s+/g, " ").trim();
    });
    assert.match(facts, /Off \w{3} \d+/);
    assert.match(facts, /1 card/);
    await page.click(".people-card [data-people-cards]");
    await waitFor(page, () => document.getElementById("searchInput")?.value === "Quinn Harper");
    assert.equal(await page.$eval("#searchInput", (i) => i.value), "Quinn Harper");
    assert.deepEqual(errors, []);
    await page.close();
});

test("week planner: rows show High priority and the card's labels", async (t) => {
    const plan = await http.get("/week-plan");
    const row = plan.candidates.find((c) => c.id === ids.blocked);
    assert.deepEqual(row.labels, ["network", "vendor"]);
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, { hash: "review" });
    await page.click('[data-review-view="week"]');
    await page.click("#reviewPlanThisBtn");
    await waitFor(page, () => document.querySelector("#weekPlanList .week-plan-row"));
    const tags = await page.evaluate(() => {
        const r = [...document.querySelectorAll("#weekPlanList .week-plan-row")].find((x) =>
            /Glance blocked card/.test(x.textContent)
        );
        return {
            high: Boolean(r?.querySelector(".week-plan-row-priority--high")),
            labels: [...(r?.querySelectorAll(".card-label") || [])].map((l) => l.textContent)
        };
    });
    assert.deepEqual(tags, { high: true, labels: ["network", "vendor"] });
    assert.deepEqual(errors, []);
    await page.close();
});

test("a card moved to Done gets a brief 'landed' highlight", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base);
    const sel = `.board .card[data-id="${ids.blocked}"]`;
    await page.hover(sel);
    await page.$eval(`${sel} .move-btn[data-direction="next"]`, (b) => b.click());
    const landed = await waitFor(
        page,
        (s) =>
            document.querySelector(s)?.closest(".column")?.dataset.column === "Done" &&
            document.querySelector(s).classList.contains("card--landed-done"),
        sel,
        { timeout: 3000, interval: 50 }
    );
    assert.ok(landed, "highlighted on landing in Done");
    await waitFor(page, (s) => !document.querySelector(s).classList.contains("card--landed-done"), sel, { timeout: 3000 });
    assert.equal(await page.$eval(sel, (c) => c.classList.contains("card--landed-done")), false, "and it goes away");
    assert.deepEqual(errors, []);
    await page.close();
});

test("board: open cards are one size however much they hold; extra labels fold into '+N'", async (t) => {
    if (!browser) return t.skip("no browser");
    await http.post("/create", { title: "Even plain", status: "To Do" });
    await http.post("/create", {
        title: "Even card with a long title that would need a second line on a laptop column",
        status: "To Do",
        description: "Two lines of text. ".repeat(12),
        dueDate: ymd(9),
        labels: "alpha,beta,gamma,delta,epsilon",
        links: "https://example.com/one\nhttps://example.com/two",
        subtasks: "0:One|1:Two"
    });
    const { page, errors } = await openDesk(browser, srv.base);
    await waitFor(page, () => document.querySelectorAll(".board .card[data-title^='Even']").length === 2);
    const seen = await page.evaluate(() => {
        const cards = [...document.querySelectorAll(".board .card:not(.minimized)")];
        const full = document.querySelector(".board .card[data-title^='Even card']");
        return {
            heights: [...new Set(cards.map((c) => Math.round(c.getBoundingClientRect().height)))],
            labels: [...full.querySelectorAll(".card-label")].map((l) => l.textContent),
            more: full.querySelector(".card-label-more")?.textContent,
            moreTitle: full.querySelector(".card-label-more")?.title,
            titleTip: full.querySelector(".card-title-text")?.title
        };
    });
    assert.equal(seen.heights.length, 1, `every open card has one height, got ${seen.heights.join(", ")}`);
    assert.deepEqual(seen.labels, ["alpha", "beta"]);
    assert.equal(seen.more, "+3");
    assert.equal(seen.moreTitle, "gamma, delta, epsilon");
    assert.match(seen.titleTip, /^Even card with a long title/, "a cut-off title is in full on hover");
    assert.deepEqual(errors, []);
    await page.close();
});

test("top bar: today's date beside the greeting, and the meeting in progress on the right opens the day plan", async (t) => {
    if (!browser) return t.skip("no browser");
    // A meeting that started a minute ago, so it's "Now" whatever time the test runs
    const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    const ics = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "BEGIN:VEVENT",
        "UID:glance-meeting",
        `DTSTART:${stamp(Date.now() - 60_000)}`,
        `DTEND:${stamp(Date.now() + 30 * 60_000)}`,
        "SUMMARY:Glance sync",
        "END:VEVENT",
        "END:VCALENDAR"
    ].join("\r\n");
    const feed = require("node:http").createServer((req, res) => res.end(ics));
    await new Promise((r) => feed.listen(0, "127.0.0.1", r));
    try {
        const url = `http://127.0.0.1:${feed.address().port}/glance.ics`;
        await http.post("/profile", { ...(await http.get("/profile")), calendarFeeds: [{ name: "Work", url }] });
        const { page, errors } = await openDesk(browser, srv.base);
        assert.ok(
            await waitFor(page, () => document.getElementById("navbarNextMeeting")?.hidden === false),
            "the meeting chip shows"
        );
        const bar = await page.evaluate(() => ({
            date: document.getElementById("navbarDate").textContent,
            when: document.querySelector(".navbar-next-meeting__when").textContent,
            title: document.querySelector(".navbar-next-meeting__title").textContent
        }));
        const today = new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
        assert.equal(bar.date, today);
        assert.deepEqual([bar.when, bar.title], ["Now", "Glance sync"]);
        await page.click("#navbarNextMeeting");
        assert.ok(
            await waitFor(page, () => document.getElementById("reviewViewToday")?.hidden === false),
            "opens Review → Today"
        );
        assert.deepEqual(errors, []);
        await page.close();
    } finally {
        await http.post("/profile", { ...(await http.get("/profile")), calendarFeeds: [] });
        feed.close();
    }
});

test("review: on a laptop the lists' panel ends level with the day plan beside it", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, { hash: "review/today", width: 1440, height: 900 });
    await waitFor(page, () => document.querySelector(".day-plan-hour"));
    const [lists, plan] = await page.evaluate(() =>
        [".standup-lists", "#dayPlanSection"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().bottom))
    );
    assert.ok(Math.abs(lists - plan) <= 1, `lists end at ${lists}, the day plan at ${plan}`);
    assert.deepEqual(errors, []);
    await page.close();
});
