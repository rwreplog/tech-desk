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
/** The theme once it has had time to become `want` (a busy machine can take a moment to follow the system). */
const themeSettles = async (page, want) => {
    await waitFor(page, (w) => document.documentElement.dataset.theme === w, want);
    return theme(page);
};

test("board filters live in one Filter menu; the one in use shows on the line and clears from there", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, { width: 1000 });
    const state = () =>
        page.evaluate(() => ({
            all: document.querySelectorAll("#boardLens [data-filter], #boardLens [data-board-mode]").length,
            inline: [...document.querySelectorAll(".board-lens-scroll [data-filter]")].map((b) => b.dataset.filter),
            menu: [...document.querySelectorAll("#boardFiltersMorePanel [data-filter]")].map((b) => b.dataset.filter),
            menuShown: !document.getElementById("boardFiltersMore").hidden
        }));
    for (const width of [1000, 1920]) {
        await page.setViewport({ width, height: 900 });
        await sleep(300);
        const s = await state();
        assert.equal(s.all, 8);
        assert.deepEqual(s.inline, [], `${width}px: no chips on the line until one is used`);
        assert.ok(s.menuShown && s.menu.includes("high") && s.menu.includes("doing-aging"));
    }
    await page.click("#boardFiltersMoreBtn");
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.id), "boardFiltersMoreBtn");
    await page.click("#boardFiltersMoreBtn");
    await page.click('#boardFiltersMorePanel [data-filter="doing-aging"]');
    await sleep(200);
    const after = await state();
    assert.deepEqual(after.inline, ["doing-aging"]);
    assert.ok(!after.menu.includes("doing-aging"));
    await page.click('.board-lens-scroll [data-filter="doing-aging"]');
    await sleep(200);
    assert.deepEqual((await state()).inline, []);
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
    assert.equal(await themeSettles(page, "ember"), "ember", "keeps the dark theme in use");
    await system("light");
    assert.equal(await themeSettles(page, "dawn"), "dawn");
    await page.reload({ waitUntil: "networkidle0" });
    assert.equal(await themeSettles(page, "dawn"), "dawn");
    await system("dark");
    assert.equal(await themeSettles(page, "ember"), "ember");
    await page.evaluate(() => document.querySelector('#themeSelectGrid [data-theme="slate"]').click());
    assert.equal(await page.evaluate(() => document.getElementById("themeAutoToggle").checked), false);
    await system("light");
    assert.equal(await themeSettles(page, "slate"), "slate");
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
