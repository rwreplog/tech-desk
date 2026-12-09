// Shared Puppeteer helpers for the browser tests. Tests skip (not fail) when no headless Chrome is installed.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launchBrowser() {
    let puppeteer;
    try {
        puppeteer = require("puppeteer");
    } catch {
        return null;
    }
    try {
        return await puppeteer.launch({ headless: "shell", args: ["--no-sandbox"] });
    } catch (e) {
        if (process.env.REQUIRE_BROWSER === "1") throw e;
        return null;
    }
}

/**
 * Opens a desk page (default: the board at 1440×900) with the morning briefing already dismissed.
 * Returns { page, errors } — errors collects uncaught page exceptions so tests can assert none happened.
 */
async function openDesk(browser, base, { hash = "", width = 1440, height = 900, view = "board" } = {}) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewport({ width, height });
    // SLOW_CPU=4 runs pages four times slower, like a busy CI machine, to shake out timing-sensitive tests
    const slow = Number(process.env.SLOW_CPU);
    if (slow > 1) await page.emulateCPUThrottling(slow);
    await page.evaluateOnNewDocument(
        (v, version) => {
            localStorage.setItem("kanbanMorningBriefingDate", new Date().toDateString());
            localStorage.setItem("desk-setup-done", "1");
            localStorage.setItem("desk-seen-version", version);
            localStorage.removeItem("kanban-board-filter");
            localStorage.removeItem("viewMode"); // pages share storage; start each one unfiltered
            if (v) localStorage.setItem("kanban-primary-view", v);
        },
        hash ? "" : view,
        require("../../package.json").version
    );
    await page.goto(base + "/" + (hash ? "#" + hash : ""), { waitUntil: "networkidle0" });
    await page.addStyleTag({
        content: "*,*::before,*::after{transition:none!important;animation:none!important} html{scroll-behavior:auto!important}"
    });
    await sleep(400);
    return { page, errors };
}

/** Polls `fn` in the page until it returns truthy (or times out); returns the last value. */
async function waitFor(page, fn, arg, { timeout = 4000, interval = 100 } = {}) {
    const end = Date.now() + timeout;
    let v;
    while (Date.now() < end) {
        v = await page.evaluate(fn, arg);
        if (v) return v;
        await sleep(interval);
    }
    return v;
}

function api(base) {
    return {
        async post(url, body) {
            const res = await fetch(base + url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body)
            });
            const text = await res.text();
            try {
                return JSON.parse(text);
            } catch {
                return text;
            }
        },
        async get(url) {
            return (await fetch(base + url)).json();
        }
    };
}

module.exports = { sleep, launchBrowser, openDesk, waitFor, api };
