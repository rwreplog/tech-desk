// Header filters that fit, compact cards, following the computer's light/dark setting, menus and review sections.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./support/start-server");
const { launchBrowser, openDesk, waitFor, sleep, api } = require("./support/browser");

let srv, browser, http;
test.before(async () => {
    srv = await startServer();
    browser = await launchBrowser();
    http = api(srv.base);
    await http.post("/create", { title: "Look card", status: "To Do", priority: "High", description: "Long text. ".repeat(60) });
});
test.after(async () => {
    await browser?.close();
    srv?.stop();
});
const theme = (page) => page.evaluate(() => document.documentElement.dataset.theme);

test("board filters that don't fit are in More; using one brings it back to the line", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, { width: 1000 });
    const state = () =>
        page.evaluate(() => {
            const s = document.querySelector(".board-lens-scroll");
            return {
                fits: s.scrollWidth <= s.clientWidth + 1,
                all: document.querySelectorAll("#boardLens [data-filter], #boardLens [data-board-mode]").length,
                more: [...document.querySelectorAll("#boardFiltersMorePanel [data-filter]")].map((b) => b.dataset.filter)
            };
        });
    const before = await state();
    assert.ok(before.fits);
    assert.equal(before.all, 8);
    assert.ok(before.more.includes("doing-aging"));
    assert.ok(!before.more.includes("high"), "filters with cards stay longest");
    await page.click("#boardFiltersMoreBtn");
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.id), "boardFiltersMoreBtn");
    await page.click("#boardFiltersMoreBtn");
    await page.click('#boardFiltersMorePanel [data-filter="doing-aging"]');
    await sleep(200);
    const after = await state();
    assert.ok(after.fits && !after.more.includes("doing-aging"));
    await page.click('.board-lens-scroll [data-filter="doing-aging"]');
    await page.setViewport({ width: 1920, height: 900 });
    await sleep(300);
    assert.deepEqual((await state()).more, []);
    assert.equal(await page.evaluate(() => document.getElementById("boardFiltersMore").hidden), true);
    assert.deepEqual(errors, []);
    await page.close();
});

test("compact cards are shorter and kept on this device", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page } = await openDesk(browser, srv.base);
    const height = () =>
        page.evaluate(() => [...document.querySelectorAll(".card")].find((c) => c.dataset.title === "Look card").offsetHeight);
    const roomy = await height();
    await page.evaluate(() => {
        const s = document.getElementById("cardSizeSelect");
        s.value = "compact";
        s.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.ok((await height()) < roomy - 20);
    await page.reload({ waitUntil: "networkidle0" });
    assert.ok((await height()) < roomy - 20);
    await page.evaluate(() => localStorage.removeItem("kanban-card-size"));
    await page.close();
});

test("Match my computer follows light and dark; choosing a theme turns it off", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base);
    const system = async (value) => {
        await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value }]);
        await sleep(150);
    };
    await system("dark");
    await page.evaluate(() => document.querySelector('#themeSelectGrid [data-theme="ember"]').click());
    await page.evaluate(() => document.getElementById("themeAutoToggle").click());
    assert.equal(await theme(page), "ember", "keeps the dark theme in use");
    await system("light");
    assert.equal(await theme(page), "dawn");
    await page.reload({ waitUntil: "networkidle0" });
    assert.equal(await theme(page), "dawn");
    await system("dark");
    assert.equal(await theme(page), "ember");
    await page.evaluate(() => document.querySelector('#themeSelectGrid [data-theme="slate"]').click());
    assert.equal(await page.evaluate(() => document.getElementById("themeAutoToggle").checked), false);
    await system("light");
    assert.equal(await theme(page), "slate");
    assert.deepEqual(errors, []);
    await page.evaluate(() => localStorage.removeItem("kanban-theme"));
    await page.close();
});

test("notebook: one toolbar row on a laptop, and Insert adds a symbol to the note", async (t) => {
    if (!browser) return t.skip("no browser");
    const note = await http.post("/desk-files/create", { title: "Insert here", body: "<p>Text</p>", folder: "" });
    const { page, errors } = await openDesk(browser, srv.base, { hash: "notebook", width: 1280, height: 760 });
    await waitFor(page, (id) => document.querySelector(`.desk-files-list-item[data-id="${id}"]`), note.id);
    await page.evaluate((id) => document.querySelector(`.desk-files-list-item[data-id="${id}"]`).click(), note.id);
    await waitFor(page, () => document.querySelector(".ProseMirror")?.textContent.includes("Text"));
    assert.ok((await page.$eval(".desk-files-body-toolbars", (e) => e.offsetHeight)) < 50);
    await page.click("#deskFilesInsertMenuBtn");
    await page.click('#deskFilesInsertMenu [data-desk-insert="📌"]');
    assert.ok(await waitFor(page, () => document.querySelector(".ProseMirror").textContent.includes("📌")));
    assert.equal(await page.$eval("#deskFilesInsertMenu", (e) => e.classList.contains("is-open")), false);
    assert.deepEqual(errors, []);
    await page.close();
});

test("review: an empty section is one line", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page } = await openDesk(browser, srv.base, { hash: "review/week" });
    assert.ok(await waitFor(page, () => document.querySelector(".review-section--aging .productivity-empty")));
    assert.ok((await page.$eval(".review-section--aging", (e) => e.offsetHeight)) < 45);
    await page.close();
});
