// One header on every page, drawings on empty pages, neutral colors for what can wait, and the tilt while dragging.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./support/start-server");
const { launchBrowser, openDesk, waitFor, sleep, api } = require("./support/browser");

let srv, browser, http;
test.before(async () => {
    srv = await startServer();
    browser = await launchBrowser();
    http = api(srv.base);
    await http.post("/profile", { ...(await http.get("/profile")), enableMusic: true });
});
test.after(async () => {
    await browser?.close();
    srv?.stop();
});

test("every page has the same header: title first, actions last", async (t) => {
    if (!browser) return t.skip("no browser");
    for (const hash of ["review/week", "calendar", "desk-files", "link-library", "people", "music", "focus-timer"]) {
        const { page, errors } = await openDesk(browser, srv.base, { hash, width: 1440 });
        const head = await page.evaluate(() => {
            const el = [...document.querySelectorAll(".page-head")].find((h) => h.offsetParent);
            const actions = el?.lastElementChild;
            return {
                title: el?.querySelector("h2, .calendar-range-label")?.textContent.trim(),
                last: !!actions?.classList.contains("page-head-actions"),
                gap: actions ? innerWidth - actions.getBoundingClientRect().right : -1,
                height: el?.getBoundingClientRect().height
            };
        });
        assert.ok(head.title && head.last, `${hash}: ${JSON.stringify(head)}`);
        assert.ok(head.gap >= 0 && head.gap <= 40, `${hash}: actions on the right (${head.gap})`);
        assert.ok(head.height <= 70, `${hash}: one line (${head.height})`);
        assert.deepEqual(errors, []);
        await page.close();
    }
});

test("empty pages show a drawing that exists; empty board columns are a quiet line instead", async (t) => {
    if (!browser) return t.skip("no browser");
    {
        const { page, errors } = await openDesk(browser, srv.base);
        const art = await page.$$eval(
            ".board .empty-state .empty-art",
            (els) => els.filter((el) => el.getBoundingClientRect().width > 0).length
        );
        assert.equal(art, 0, "board columns have no drawing");
        assert.deepEqual(errors, []);
        await page.close();
    }
    for (const hash of ["desk-files", "link-library", "people", "music"]) {
        const { page, errors } = await openDesk(browser, srv.base, { hash });
        const drawn = await waitFor(page, () => {
            const all = [...document.querySelectorAll(".empty-art")].filter((el) => el.getBoundingClientRect().width > 0);
            return all.length && all.every((el) => document.querySelector(el.querySelector("use").getAttribute("href")));
        });
        assert.ok(drawn, hash);
        assert.deepEqual(errors, []);
        await page.close();
    }
});

test("dragging a card tilts it, moves it and settles; Low and tomorrow stay neutral", async (t) => {
    if (!browser) return t.skip("no browser");
    const day = new Date(Date.now() + 864e5);
    const dueDate = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    await http.post("/create", { title: "Drag me", status: "To Do", priority: "Low", dueDate });
    const { page, errors } = await openDesk(browser, srv.base);
    const colors = await page.evaluate(() => {
        const c = (s) => getComputedStyle(document.querySelector(s));
        return {
            low: c(".board .priority-low").color,
            plain: c(".board .due-tomorrow").color,
            due: c(".board .due-tomorrow").backgroundColor
        };
    });
    assert.equal(colors.low, colors.plain);
    assert.equal(colors.due, "rgba(0, 0, 0, 0)");
    const box = (sel) => page.$eval(sel, (el) => el.getBoundingClientRect().toJSON());
    const from = await box(".board .card .card-drag-handle");
    const to = await box('.cards[data-status="Doing"]');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 20, { steps: 5 });
    await sleep(250);
    const held = await page.evaluate(() => {
        const el = document.querySelector("body > .card.sortable-drag");
        return el && getComputedStyle(el).rotate;
    });
    assert.equal(held, "2.5deg");
    await page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 12 });
    await sleep(300);
    await page.mouse.up();
    assert.ok(await waitFor(page, () => document.querySelector('.cards[data-status="Doing"] .card.card--drop-landed')));
    assert.ok(await waitFor(page, () => !document.querySelector(".sortable-drag, body.kanban-dragging")));
    assert.equal(await page.evaluate(() => document.querySelectorAll(".card[data-title='Drag me']").length), 1);
    assert.deepEqual(errors, []);
});
