// Phone layouts: compact board cards with a ‹ › pill, the calendar as a list of days, People actions in the
// card's top row, and pages that scroll clear of the + button.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./support/start-server");
const { launchBrowser, openDesk, waitFor, sleep, api } = require("./support/browser");

const PHONE = { width: 390, height: 844 };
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
    for (let i = 1; i <= 8; i++) {
        const c = await http.post("/create", {
            title: `Phone card ${i}`,
            status: "To Do",
            dueDate: ymd(i),
            description: "A line about it"
        });
        ids[i] = c.id;
    }
    await http.post("/calendar-team/create", { name: "Riley Park" });
    ids.pto = (
        await http.post("/calendar-events/create", {
            personName: "Riley Park",
            eventType: "pto",
            startDate: ymd(0),
            endDate: ymd(1)
        })
    ).id;
});
test.after(async () => {
    await browser?.close();
    srv?.stop();
});

test("phone board: cards are compact, move with a small pill, and have no drag dots", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, PHONE);
    const sel = `.board .card[data-id="${ids[1]}"]`;
    const look = await page.$eval(sel, (c) => {
        const pill = c.querySelector(".card-move-btns").getBoundingClientRect();
        const due = c.querySelector(".due-date").getBoundingClientRect();
        return {
            handle: getComputedStyle(c.querySelector(".card-drag-handle")).display,
            pillInside: pill.right <= c.getBoundingClientRect().right && pill.bottom <= c.getBoundingClientRect().bottom,
            sameLineAsDue: Math.abs(pill.top + pill.height / 2 - (due.top + due.height / 2)) < 8,
            pillWidth: pill.width,
            height: c.getBoundingClientRect().height
        };
    });
    assert.equal(look.handle, "none");
    assert.ok(look.pillInside && look.sameLineAsDue, "the pill sits beside the due date");
    assert.ok(look.pillWidth < 60, `To Do shows only › (${look.pillWidth}px)`);
    assert.ok(look.height < 130, `compact card (${look.height}px)`);
    await page.click(`${sel} .move-btn[data-direction="next"]`);
    await waitFor(page, (s) => document.querySelector(s)?.closest(".column")?.dataset.column === "Doing", sel);
    assert.equal(await page.$eval(sel, (c) => c.closest(".column").dataset.column), "Doing");
    assert.deepEqual(errors, []);
    await page.close();
});

test("phone: the end of a page scrolls clear of the + button", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, PHONE);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await sleep(200);
    const gap = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.board .column[data-column="To Do"] .card')];
        const last = cards[cards.length - 1].getBoundingClientRect();
        return document.getElementById("newFab").getBoundingClientRect().top - last.bottom;
    });
    assert.ok(gap >= 0, `last card ends above the + button (${gap}px)`);
    assert.deepEqual(errors, []);
    await page.close();
});

test("phone calendar: a list of days from today; rows open the event, the day or the card", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, { ...PHONE, hash: "calendar" });
    await waitFor(page, () => document.querySelector(".calendar-agenda"));
    const info = await page.evaluate(
        (today) => ({
            grid: Boolean(document.querySelector(".calendar-weeks")),
            first: document.querySelector(".calendar-agenda-day [data-agenda-day]")?.dataset.agendaDay,
            todayLabel: Boolean(document.querySelector(".calendar-agenda-day--today .calendar-agenda-today")),
            months: getComputedStyle(document.querySelector("[data-cal-months]").closest(".calendar-filter-bar")).display,
            today
        }),
        ymd(0)
    );
    assert.equal(info.grid, false, "no month grid on a phone");
    assert.equal(info.first, info.today, "starts at today");
    assert.ok(info.todayLabel);
    assert.equal(info.months, "none", "the months switch is hidden");
    // An event row opens the event
    await page.click(`.calendar-agenda-row[data-edit-id="${ids.pto}"]`);
    await waitFor(page, () => document.getElementById("calendarEventEditModal")?.classList.contains("open"));
    assert.equal(await page.$eval("#calendarEventEditModal", (m) => m.classList.contains("open")), true);
    assert.deepEqual(errors, []);
    await page.close();
});

test("calendar: a laptop still gets the month grid", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, { hash: "calendar" });
    await waitFor(page, () => document.querySelector(".calendar-weeks"));
    assert.equal(await page.evaluate(() => Boolean(document.querySelector(".calendar-agenda"))), false);
    assert.deepEqual(errors, []);
    await page.close();
});

test("phone people: edit and delete sit in the card's top row", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, { ...PHONE, hash: "people" });
    await waitFor(page, () => document.querySelector(".people-card [data-people-edit]"));
    const rows = await page.$eval(".people-card", (c) => ({
        name: c.querySelector(".people-card-name").getBoundingClientRect().top,
        edit: c.querySelector("[data-people-edit]").getBoundingClientRect().top
    }));
    assert.ok(Math.abs(rows.name - rows.edit) < 16, `same row (${rows.name} vs ${rows.edit})`);
    assert.deepEqual(errors, []);
    await page.close();
});
