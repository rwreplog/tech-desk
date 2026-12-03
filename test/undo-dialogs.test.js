// Undo for deletes, the desk's own question dialogs, printing and the offline page.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");
const { startServer } = require("./support/start-server");
const { launchBrowser, openDesk, waitFor, sleep, api } = require("./support/browser");

let srv, browser, http;
test.before(async () => {
    srv = await startServer();
    browser = await launchBrowser();
    http = api(srv.base);
});
test.after(async () => {
    await browser?.close();
    srv?.stop();
});

test("a deleted link, event, person, track or card comes back exactly as it was", async () => {
    const link = await http.post("/saved-links/create", { url: "https://undo.example", title: "Undo link" });
    await http.post("/saved-links/create", { url: "https://after.example", title: "After" });
    await http.post("/saved-links/update", { id: link.id, pinned: true });
    const event = await http.post("/calendar-events/create", { title: "Undo event", startDate: "2030-01-02" });
    const people = [];
    for (const name of ["Undo A", "Undo B", "Undo C"]) people.push(await http.post("/calendar-team/create", { name }));
    const tracks = [];
    for (const id of ["aaaaaaaaaa1", "aaaaaaaaaa2", "aaaaaaaaaa3"])
        tracks.push(await http.post("/music/create", { url: `https://youtu.be/${id}`, title: id }));

    const cases = [
        ["/saved-links", "/saved-links/delete", { id: link.id }],
        ["/calendar-events", "/calendar-events/delete", { id: event.id }],
        ["/calendar-team", "/calendar-team/delete", { id: people[1].id }],
        ["/music", "/music/delete-bulk", { ids: [tracks[0].id, tracks[1].id] }]
    ];
    for (const [list, del, body] of cases) {
        const before = await http.get(list);
        const { undo } = await http.post(del, body);
        assert.ok(undo, del);
        assert.notDeepEqual(await http.get(list), before, del);
        assert.ok((await http.post("/undo-delete", { token: undo })).restored, del);
        assert.deepEqual(await http.get(list), before, del);
        assert.match((await http.post("/undo-delete", { token: undo })).error, /Too late/, "a token works once");
    }

    await http.post("/create", { title: "Undo card", status: "Archive", notes: "kept" });
    const archived = async () => (await http.get("/archive-cards")).filter((c) => c.Title === "Undo card");
    const [card] = await archived();
    const gone = await http.post("/delete", { id: card.ID });
    assert.deepEqual(await archived(), []);
    await http.post("/undo-delete", { token: gone.undo });
    assert.deepEqual(await archived(), [card]);

    const { undo } = await http.post("/calendar-team/delete", { id: people[0].id });
    await http.post("/calendar-team/create", { name: "undo a" });
    assert.match((await http.post("/undo-delete", { token: undo })).error, /added again/);
});

test("nothing uses the browser's own confirm, prompt or alert", () => {
    const out = execSync(
        "git grep --untracked -nE '(^|[^.a-zA-Z])(window\\.)?(confirm|prompt|alert)\\(' -- public/js ':!*.bundle.js' || true",
        {
            cwd: path.join(__dirname, "..")
        }
    ).toString();
    assert.equal(out, "");
});

test("deleting a link needs no question and can be undone", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base, { hash: "links" });
    const has = () => page.evaluate(() => document.getElementById("linkLibraryTableBody").textContent.includes("Undo link"));
    assert.ok(await has());
    await page.evaluate(() =>
        [...document.querySelectorAll("tr[data-link-id]")]
            .find((r) => r.textContent.includes("Undo link"))
            .querySelector("[data-action='delete']")
            .click()
    );
    assert.ok(await waitFor(page, () => document.querySelector(".toast-action-btn")));
    await waitFor(page, () => !document.getElementById("linkLibraryTableBody").textContent.includes("Undo link"));
    assert.equal(await has(), false);
    await page.click(".toast-action-btn");
    assert.ok(await waitFor(page, () => document.getElementById("linkLibraryTableBody").textContent.includes("Undo link")));
    assert.deepEqual(errors, []);
    await page.close();
});

test("question dialog: Escape cancels only it, Enter on the button confirms, focus returns", async (t) => {
    if (!browser) return t.skip("no browser");
    const { page, errors } = await openDesk(browser, srv.base);
    await page.click("#profileBtn");
    await sleep(300);
    const ask = (opts) =>
        page.evaluate(async (o) => {
            const m = await import("/js/ask-dialog.js");
            window.answer = undefined;
            void (o.text ? m.askText(o) : m.askConfirm(o)).then((a) => (window.answer = a));
        }, opts);
    const isOpen = (sel) => page.evaluate((s) => document.querySelector(s).classList.contains("open"), sel);
    const settings = await page.evaluate(() => "#" + document.querySelector(".modal-overlay.open").id);

    await ask({ title: "Really?", message: "One\nTwo", danger: true });
    await sleep(100);
    assert.equal(await page.evaluate(() => document.activeElement.id), "askDialogCancel", "the safe choice has focus");
    await page.keyboard.press("Escape");
    await sleep(100);
    assert.equal(await page.evaluate(() => window.answer), false);
    assert.equal(await isOpen("#askDialog"), false);
    assert.ok(await isOpen(settings), "Settings stays open behind it");
    assert.ok(await page.evaluate((s) => document.querySelector(s).contains(document.activeElement), settings));

    await ask({ title: "Really?", confirmLabel: "Yes" });
    await sleep(100);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await sleep(100);
    assert.equal(await page.evaluate(() => window.answer), true);

    await ask({ text: true, title: "Add link", label: "Address", value: "https://" });
    await sleep(150);
    await page.keyboard.type("https://typed.example");
    await page.keyboard.press("Enter");
    await sleep(100);
    assert.equal(await page.evaluate(() => window.answer), "https://typed.example");
    assert.deepEqual(errors, []);
    await page.close();
});

test("printing a note shows its text in light colors without the app, then goes back", async (t) => {
    if (!browser) return t.skip("no browser");
    const note = await http.post("/desk-files/create", {
        title: "Print me",
        body: "<p>First</p>" + "<p>Line</p>".repeat(120),
        folder: ""
    });
    const { page, errors } = await openDesk(browser, srv.base, { hash: "notebook" });
    await waitFor(page, (id) => document.querySelector(`.desk-files-list-item[data-id="${id}"]`), note.id);
    await page.evaluate((id) => document.querySelector(`.desk-files-list-item[data-id="${id}"]`).click(), note.id);
    await waitFor(page, () => document.querySelector(".ProseMirror")?.textContent.includes("First"));
    await page.evaluate(() => {
        document.documentElement.dataset.theme = "ember";
        window.dispatchEvent(new Event("beforeprint"));
    });
    await page.emulateMediaType("print");
    const r = await page.evaluate(() => {
        const shown = (s) => document.querySelector(s)?.getClientRects().length > 0;
        const text = document.querySelector(".ProseMirror");
        return {
            theme: document.documentElement.dataset.theme,
            title: document.title,
            heading: getComputedStyle(document.querySelector(".desk-files-title-row"), "::before").content,
            chrome: [".navbar", ".side-nav", "#deskFilesRichToolbar", "#deskFilesList"].filter(shown),
            whole: document.documentElement.scrollHeight >= text.scrollHeight && text.scrollHeight > 1500
        };
    });
    assert.deepEqual(r, { theme: "dawn", title: "Print me", heading: '"Print me"', chrome: [], whole: true });
    await page.emulateMediaType("screen");
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "ember");
    assert.deepEqual(errors, []);
    await page.close();
});

test("the offline page uses the real theme colors, and base.css is kept for it", async (t) => {
    const sw = fs.readFileSync(path.join(__dirname, "../public/sw.js"), "utf8");
    assert.match(sw, /urlsToCache = \[[^\]]*"\/styles\/base\.css"/);
    if (!browser) return t.skip("no browser");
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => localStorage.setItem("kanban-theme", "ember"));
    await page.goto(srv.base + "/offline.html", { waitUntil: "networkidle0" });
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgb(24, 18, 14)");
    assert.equal(await page.evaluate(() => document.getElementById("metaThemeColor").content), "rgb(24, 18, 14)");
    await page.close();
});
