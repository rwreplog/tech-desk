// Small behaviours: the table view follows the board search, events that run into a new week stay labelled,
// the command palette puts title matches first, and labels outside the palette get a readable color.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./support/start-server");
const { launchBrowser, openDesk, waitFor, sleep, api } = require("./support/browser");

let srv, browser, http;
test.before(async () => {
    srv = await startServer();
    browser = await launchBrowser();
    http = api(srv.base);
    await http.post("/create", { title: "Replace the printer toner", status: "To Do" });
    await http.post("/create", { title: "Check the VPN logs", status: "To Do" });
    await http.post("/create", { title: "Printer drivers for the new laptops", status: "Doing" });
});
test.after(async () => {
    await browser?.close();
    srv?.stop();
});

test("table view shows only the cards the search matches, and says so when none do", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base);
    await page.click("#viewTable");
    const rows = () =>
        page.evaluate(() => [...document.querySelectorAll("#tableViewBody tr.table-row-card")].map((r) => r.textContent.trim()));
    await waitFor(page, () => document.querySelectorAll("#tableViewBody tr.table-row-card").length > 0);
    const all = (await rows()).length;
    await page.click("#searchInput");
    await page.keyboard.type("printer");
    await sleep(300);
    const hits = await rows();
    assert.ok(all >= 3 && hits.length === 2, `2 of ${all} rows match`);
    assert.ok(hits.every((r) => /printer/i.test(r)));
    await page.keyboard.type("zzz");
    await sleep(300);
    assert.match(await page.$eval("#tableViewBody", (b) => b.textContent), /No cards match/);
    await page.click("#viewNormal");
    assert.deepEqual(errors, []);
    await page.close();
});

test("calendar: an event that runs into the next week is labelled there too", async (t) => {
    if (!browser) return t.skip("no browser");
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    // The 10th to the 20th always crosses at least one week boundary
    const ev = await http.post("/calendar-events/create", {
        title: "Change freeze",
        eventType: "other",
        startDate: `${ym}-10`,
        endDate: `${ym}-20`
    });
    const { page, errors } = await openDesk(browser, srv.base, { hash: "calendar" });
    await waitFor(page, (id) => document.querySelectorAll(`.calendar-span-bar[data-edit-id="${id}"]`).length > 1, ev.id);
    const bars = await page.$$eval(`.calendar-span-bar[data-edit-id="${ev.id}"]`, (els) =>
        els.map((b) => ({ text: b.textContent.trim(), continues: b.classList.contains("calendar-span-bar--continue") }))
    );
    assert.ok(bars.length > 1);
    assert.ok(
        bars.every((b) => b.text === "Change freeze"),
        JSON.stringify(bars)
    );
    assert.deepEqual(
        bars.map((b) => b.continues),
        bars.map((_, i) => i > 0)
    );
    assert.deepEqual(errors, []);
    await page.close();
});

test("command palette: a title that starts with the search comes before a looser match", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base);
    await page.keyboard.down("Control");
    await page.keyboard.press("k");
    await page.keyboard.up("Control");
    await page.keyboard.type("pr");
    await sleep(300);
    const first = await page.evaluate(
        () => document.querySelector("#commandPaletteList .command-palette-item .command-palette-item__label")?.textContent
    );
    assert.match(first, /^Pr/i, `first result: ${first}`);
    await page.keyboard.press("Escape");
    assert.deepEqual(errors, []);
    await page.close();
});

test("labels outside the palette get a bright color from a fixed set", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page } = await openDesk(browser, srv.base);
    const colors = await page.evaluate(async () => {
        const { fallbackHexFromString } = await import("/js/labels.js");
        return ["Hardware", "Network", "Onboarding", "Printers", "Finance", "Q4"].map((n) => fallbackHexFromString(n));
    });
    for (const hex of colors) {
        const n = parseInt(hex.slice(1), 16);
        const max = Math.max((n >> 16) & 255, (n >> 8) & 255, n & 255);
        const min = Math.min((n >> 16) & 255, (n >> 8) & 255, n & 255);
        assert.ok(max >= 0x80 && max - min >= 0x40, `${hex} is bright and colorful`);
    }
    await page.close();
});
