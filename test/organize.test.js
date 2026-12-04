// Saved board views, the Calendar | People switch and the side menu groups.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./support/start-server");
const { launchBrowser, openDesk, waitFor, sleep, api } = require("./support/browser");

let srv, browser, http;
test.before(async () => {
    srv = await startServer();
    browser = await launchBrowser();
    http = api(srv.base);
    await http.post("/create", { title: "Hot one", status: "To Do", priority: "High" });
    await http.post("/create", { title: "Late one", status: "To Do", dueDate: "2026-01-02", labels: "Infra" });
    await http.post("/create", { title: "Quiet one", status: "To Do", labels: "Infra" });
});
test.after(async () => {
    await browser?.close();
    srv?.stop();
});
const shown = (page) => page.$$eval(".board .card:not(.filtered-out)", (cards) => cards.map((c) => c.dataset.title).sort());

test("saved views: a starter view, a new one with a label, kept after a reload, dropped by a filter button", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base);
    await page.evaluate(() => localStorage.removeItem("kanban-board-views"));
    await page.reload({ waitUntil: "networkidle0" });
    await page.click("#boardViewsBtn");
    await page.click('#boardViewsPanel [data-view="attention"]');
    assert.deepEqual(await shown(page), ["Hot one", "Late one"]);
    assert.equal(await page.$eval("#boardViewsName", (el) => el.textContent), "Needs attention");

    await page.click("#boardViewsBtn");
    await page.click("#boardViewsPanel [data-view-new]");
    assert.ok(await waitFor(page, () => document.getElementById("boardViewModal").classList.contains("open")));
    await page.type('#boardViewForm [name="name"]', "Infra work");
    await page.type('#boardViewForm [name="label"]', "infra");
    await page.click('#boardViewForm button[type="submit"]');
    assert.deepEqual(await shown(page), ["Late one", "Quiet one"]);

    await page.reload({ waitUntil: "networkidle0" });
    await sleep(300);
    assert.equal(await page.$eval("#boardViewsName", (el) => el.textContent), "Infra work");
    assert.deepEqual(await shown(page), ["Late one", "Quiet one"]);

    await page.click("#boardFiltersMoreBtn");
    await page.click('#boardFiltersMorePanel [data-filter="high"]');
    assert.equal(await page.$eval("#boardViewsName", (el) => el.textContent), "All cards");
    assert.deepEqual(await shown(page), ["Hot one"]);
    assert.deepEqual(errors, []);
    await page.close();
});

test("Calendar and People switch from the header; the side menu has its groups", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, { hash: "calendar" });
    assert.deepEqual(await page.$$eval(".side-nav-group", (els) => els.map((e) => e.textContent)), ["Work", "Notes", "Focus"]);
    await page.click('#calendarWorkspace [data-page-switch="people"]');
    assert.ok(await waitFor(page, () => document.body.dataset.primaryView === "people"));
    await page.click('#peopleWorkspace [data-page-switch="calendar"]');
    assert.ok(await waitFor(page, () => document.body.dataset.primaryView === "calendar"));
    assert.deepEqual(errors, []);
    await page.close();
});
