// Accessibility checks: an axe-core audit (WCAG 2 A/AA + best practices) of the main views and dialogs
// in a dark and the light theme, and keyboard behaviour of dialogs (focus moves in, Tab stays in,
// Escape closes, focus returns). Skipped when no headless Chrome is installed.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./support/start-server");
const { sleep, launchBrowser, openDesk, api } = require("./support/browser");

const AXE_SOURCE = require("axe-core").source;
let base;
let stopServer;
let browser;
let skipReason = null;

before(async () => {
    browser = await launchBrowser();
    if (!browser) {
        skipReason = "no headless Chrome available for Puppeteer";
        return;
    }
    ({ base, stop: stopServer } = await startServer());
    const http = api(base);
    await http.post("/create", {
        title: "Accessible card",
        status: "To Do",
        priority: "High",
        labels: "Backend",
        dueDate: "2026-01-01"
    });
    await http.post("/create", { title: "In flight", status: "Doing", priority: "Low" });
    await http.post("/create", { title: "Shipped", status: "Done" });
    await http.post("/desk-files/create", { title: "Notes", body: "# Heading\n\n- item", folder: "Work" });
    await http.post("/saved-links/create", { title: "Wiki", url: "https://wiki.example.com", listId: 1 });
    await http.post("/calendar-team/create", { name: "Alex Kim", role: "Backend" });
    await http.post("/music/create", { url: "https://www.youtube.com/watch?v=abcdefghi01", title: "Track" });
    await http.post("/profile", { ...(await http.get("/profile")), enableMusic: true });
});

after(async () => {
    await browser?.close();
    stopServer?.();
});

const VIEWS = [
    ["board", "", null],
    ["notebook", "desk-files", null],
    ["open note", "desk-files", async (p) => p.evaluate(() => document.querySelector("#deskFilesRecent button").click())],
    ["calendar", "calendar", null],
    ["review today", "review/today", null],
    ["review week", "review/week", null],
    ["review history", "review/history", null],
    ["links", "link-library", null],
    ["people", "people", null],
    ["music", "music", null],
    ["settings", "", async (p) => p.click("#profileBtn")],
    ["edit card", "", async (p) => p.evaluate(() => document.querySelector(".board .card .card-title-text").click())],
    ["help", "", async (p) => p.keyboard.press("?")],
    [
        "question",
        "",
        async (p) =>
            p.evaluate(async () => {
                const { askConfirm } = await import("/js/ask-dialog.js");
                void askConfirm({ title: "Delete list?", message: "The links move.", confirmLabel: "Delete", danger: true });
            })
    ]
];

for (const theme of ["midnight", "slate", "dawn", "evergreen", "ember", "carbon", "harbor", "arcade"]) {
    test(`axe: no WCAG A/AA violations (${theme})`, async (t) => {
        if (skipReason) return t.skip(skipReason);
        const problems = [];
        for (const [name, hash, act] of VIEWS) {
            const { page } = await openDesk(browser, base, { hash });
            await page.evaluate((th) => {
                document.documentElement.setAttribute("data-theme", th);
                // axe skips contrast on gradients; without the glow it checks the text on the plain page color
                document.documentElement.style.setProperty("--page-glow", "none");
                localStorage.setItem("kanban-theme", th);
            }, theme);
            if (act) {
                await act(page);
                await sleep(400);
            }
            await page.evaluate(AXE_SOURCE); // evaluate, not a <script> tag: the page only runs its own scripts
            const violations = await page.evaluate(async () => {
                const r = await axe.run(document, {
                    runOnly: ["wcag2a", "wcag2aa", "best-practice"],
                    resultTypes: ["violations"]
                });
                return r.violations.map(
                    (v) =>
                        `${v.id} (${v.impact}): ${v.nodes
                            .slice(0, 3)
                            .map((n) => n.target.join(" "))
                            .join(" | ")}`
                );
            });
            violations.forEach((v) => problems.push(`${name}: ${v}`));
            await page.close();
        }
        assert.deepEqual(problems, []);
    });
}

const DIALOGS = [
    [
        "settings",
        "#profileModal",
        async (p) => {
            await p.focus("#profileBtn");
            await p.keyboard.press("Enter");
        },
        "profileBtn"
    ],
    ["help", "#kbdModalOverlay", async (p) => p.keyboard.press("?"), null],
    [
        "quick capture",
        "#quickCaptureDrawer",
        async (p) => {
            await p.keyboard.down("Control");
            await p.keyboard.down("Shift");
            await p.keyboard.press("K");
            await p.keyboard.up("Shift");
            await p.keyboard.up("Control");
        },
        null
    ],
    [
        "command palette",
        "#commandPaletteOverlay",
        async (p) => {
            await p.keyboard.down("Control");
            await p.keyboard.press("k");
            await p.keyboard.up("Control");
        },
        null
    ]
];

test("dialogs: focus moves in, Tab stays inside, Escape closes, focus returns", async (t) => {
    if (skipReason) return t.skip(skipReason);
    await api(base).post("/profile", { ...(await api(base).get("/profile")), enableQuickCapture: true });
    for (const [name, sel, open, triggerId] of DIALOGS) {
        const { page, errors } = await openDesk(browser, base);
        await open(page);
        await sleep(400);
        const inside = () => page.evaluate((s) => document.querySelector(s).contains(document.activeElement), sel);
        assert.ok(await inside(), `${name}: focus moves into the dialog`);
        for (let i = 0; i < 25; i++) {
            await page.keyboard.press("Tab");
            assert.ok(await inside(), `${name}: Tab #${i + 1} stays inside`);
        }
        await page.keyboard.press("Escape");
        await sleep(300);
        assert.equal(
            await page.evaluate((s) => document.querySelector(s).classList.contains("open"), sel),
            false,
            `${name}: Escape closes`
        );
        if (triggerId)
            assert.equal(
                await page.evaluate(() => document.activeElement?.id),
                triggerId,
                `${name}: focus returns to its trigger`
            );
        assert.deepEqual(errors, []);
        await page.close();
    }
});

test("dialogs: closing the card editor returns focus to the card", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base);
    await page.evaluate(() => document.querySelector('.card[data-title="Accessible card"] .card-title-text').click());
    await sleep(400);
    await page.keyboard.press("Escape");
    await sleep(300);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.title), "Accessible card");
    assert.deepEqual(errors, []);
    await page.close();
});
