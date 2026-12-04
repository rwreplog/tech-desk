// Phone-sized browser checks for the board, driven by Puppeteer's headless Chrome.
// Skipped when no browser is installed (`npx puppeteer browsers install chrome-headless-shell`),
// or when PUPPETEER_EXECUTABLE_PATH points nowhere.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./support/start-server");

const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let base;
let stopServer;
let browser;
let skipReason = null;

async function launchBrowser() {
    let puppeteer;
    try {
        puppeteer = require("puppeteer");
    } catch {
        return null;
    }
    try {
        return await puppeteer.launch({ headless: "shell", args: ["--no-sandbox"] });
    } catch {
        return null;
    }
}

async function post(url, body) {
    const res = await fetch(base + url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
    return res.json();
}

async function cardStatus(title) {
    const { cards } = await (await fetch(base + "/board-sync")).json();
    return cards.find((c) => c.title === title)?.status;
}

/** Opens the board on a phone viewport with smooth scrolling off and the morning briefing dismissed. */
async function openPhonePage(viewport = PHONE) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.emulate({ viewport, userAgent: "Mozilla/5.0 (iPhone) Mobile" });
    await page.goto(base + "/", { waitUntil: "networkidle0" });
    await page.addStyleTag({ content: "html { scroll-behavior: auto !important; }" });
    await sleep(500);
    await page.evaluate(() => document.getElementById("morningBriefingCloseX")?.click());
    await sleep(300);
    return { page, errors };
}

/** Swipes left across a card with real touch events, starting from a spot that isn't a button or link. */
async function swipe(page, title, dx = -180) {
    const sel = `.card[data-title="${title}"]`;
    await page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: "center" }), sel);
    await sleep(300);
    const pt = await page.evaluate((s) => {
        const c = document.querySelector(s);
        if (!c) return null;
        const r = c.getBoundingClientRect();
        for (let y = r.top + 8; y < r.bottom - 8; y += 6) {
            for (const fx of [0.75, 0.6, 0.5]) {
                const x = r.left + r.width * fx;
                const hit = document.elementFromPoint(x, y);
                if (hit && c.contains(hit) && !hit.closest("button, input, textarea, a, .subtasks")) return { x, y };
            }
        }
        return null;
    }, sel);
    assert.ok(pt, `no swipeable point on "${title}"`);
    const cdp = await page.createCDPSession();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: pt.x, y: pt.y }] });
    for (let i = 1; i <= 12; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: pt.x + (dx * i) / 12, y: pt.y }] });
        await sleep(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
    await sleep(1200);
}

before(async () => {
    browser = await launchBrowser();
    if (!browser) {
        skipReason = "no headless Chrome available for Puppeteer";
        return;
    }
    ({ base, stop: stopServer } = await startServer());
    for (const [title, status] of [
        ["Fix login bug", "To Do"],
        ["Pairing session", "To Do"],
        ["Customer interviews", "Doing"],
        ["Release notes", "Done"],
        ["Upgrade Node", "Done"]
    ]) {
        await post("/create", { title, status, priority: "Medium" });
    }
});

after(async () => {
    await browser?.close();
    stopServer?.();
});

test("Done cards stay on the board and tab counts match the columns", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openPhonePage();
    const counts = await page.evaluate(() =>
        [...document.querySelectorAll(".mobile-column-tab")].map((tab) => ({
            tab: tab.textContent.replace(/\s+/g, ""),
            cards: document.querySelectorAll(`.column[data-column="${tab.dataset.column}"] .card:not(.filtered-out)`).length
        }))
    );
    const done = counts.find((c) => c.tab.startsWith("Done"));
    assert.ok(done && done.cards >= 2, `Done column lost its cards: ${JSON.stringify(counts)}`);
    for (const c of counts) assert.ok(c.tab.endsWith(String(c.cards)), `tab "${c.tab}" vs ${c.cards} cards`);
    assert.deepEqual(errors, []);
    await page.close();
});

test("New button and bottom tab bar", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page } = await openPhonePage();
    const shown = (sel) =>
        page.evaluate((s) => {
            const el = document.querySelector(s);
            return !!el && !el.hidden && getComputedStyle(el).display !== "none";
        }, sel);

    // One New button on every workspace, never over an open dialog or sheet.
    assert.equal(await shown("#newFab"), true);
    await page.evaluate(() => document.getElementById("profileBtn").click());
    await sleep(400);
    assert.equal(await shown("#newFab"), false, "New button shows over the Settings modal");
    await page.evaluate(() => document.getElementById("profileCancel").click());
    await sleep(600);
    assert.equal(await shown("#newFab"), true, "New button didn't come back");

    // Bottom tab bar switches workspaces and marks the current one.
    await page.evaluate(() => document.querySelector('#mobileTabBar [data-tab-view="calendar"]').click());
    await sleep(800);
    assert.equal(await page.evaluate(() => document.body.dataset.primaryView), "calendar");
    assert.equal(await page.evaluate(() => document.querySelector("#mobileTabBar .is-active")?.dataset.tabView), "calendar");
    assert.equal(await shown("#newFab"), true, "New button should be available off the board too");

    // New → Card opens the add-card dialog on the board.
    await page.evaluate(() => document.getElementById("newFab").click());
    await sleep(300);
    await page.evaluate(() => document.querySelector('[data-new="card"]').click());
    await sleep(800);
    assert.equal(await page.evaluate(() => document.body.dataset.primaryView), "board");
    assert.equal(await page.evaluate(() => document.getElementById("addModal").classList.contains("open")), true);
    assert.equal(await shown("#mobileTabBar"), false, "the tab bar must not cover the dialog's buttons");
    await page.close();
});

test("no sideways page scroll at phone and tablet widths", async (t) => {
    if (skipReason) return t.skip(skipReason);
    for (const width of [360, 390, 768]) {
        const { page } = await openPhonePage({ ...PHONE, width });
        const overflow = await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth);
        assert.ok(overflow <= 1, `${width}px wide page scrolls sideways by ${overflow}px`);
        await page.close();
    }
});

test("swiping moves a card one column, even after a resize", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page } = await openPhonePage();
    // A desktop/phone round trip used to bind the swipe handlers twice.
    await page.setViewport({ ...PHONE, width: 1100, isMobile: false });
    await sleep(400);
    await page.setViewport(PHONE);
    await sleep(1500);
    await swipe(page, "Fix login bug");
    assert.equal(await cardStatus("Fix login bug"), "Doing");
    await page.close();
});

test("a failed swipe-move leaves the card visible in place", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page } = await openPhonePage();
    await page.setRequestInterception(true);
    page.on("request", (r) => (r.url().endsWith("/move") ? r.respond({ status: 500, body: "{}" }) : r.continue()));
    await swipe(page, "Pairing session");
    const state = await page.evaluate(() => {
        const c = document.querySelector('.card[data-title="Pairing session"]');
        return {
            column: c.closest(".column").dataset.column,
            opacity: getComputedStyle(c).opacity,
            transform: c.style.transform
        };
    });
    assert.deepEqual(state, { column: "To Do", opacity: "1", transform: "" });
    assert.equal(await cardStatus("Pairing session"), "To Do");
    await page.close();
});

test("phones: filters are in the Filter menu, which opens in full; one line of stats", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openPhonePage();
    const row = await page.evaluate(() => ({
        inline: document.querySelectorAll(".board-lens-scroll [data-filter]").length,
        extraStats: [...document.querySelectorAll(".board-stats-extra")].filter((el) => el.getClientRects().length).length
    }));
    assert.deepEqual(row, { inline: 0, extraStats: 0 });
    await page.tap("#boardFiltersMoreBtn");
    await sleep(300);
    const shown = await page.evaluate(() => {
        const panel = document.getElementById("boardFiltersMorePanel");
        const last = [...panel.querySelectorAll("button")].filter((b) => b.getClientRects().length).pop();
        const r = last.getBoundingClientRect();
        // the last item is what's drawn at its centre, not clipped away
        return (
            panel.classList.contains("is-open") && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === last
        );
    });
    assert.equal(shown, true);
    assert.deepEqual(errors, []);
    await page.close();
});
