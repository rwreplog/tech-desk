// Desktop browser checks for features that unit/API tests can't see: the board toolbar and card moves,
// the card editor, the Notebook (save state, zoom, Scratchpad), the Calendar add form, Settings,
// live board sync and wide-screen layouts. Skipped when no headless Chrome is installed.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./support/start-server");
const { sleep, launchBrowser, openDesk, waitFor, api } = require("./support/browser");

let base;
let stopServer;
let dataDir;
let browser;
let http;
let skipReason = null;

before(async () => {
    browser = await launchBrowser();
    if (!browser) {
        skipReason = "no headless Chrome available for Puppeteer";
        return;
    }
    ({ base, stop: stopServer, dataDir } = await startServer());
    http = api(base);
    const today = new Date();
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const past = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 3);
    for (const card of [
        { title: "Overdue report", status: "To Do", priority: "High", dueDate: ymd(past), labels: "Backend" },
        { title: "Pairing session", status: "To Do", priority: "Low" },
        { title: "Customer interviews", status: "Doing", priority: "Medium" },
        { title: "Release notes", status: "Done", priority: "Medium" }
    ]) {
        await http.post("/create", card);
    }
    await http.post("/desk-files/create", { title: "Meeting notes", body: "# Notes\n\n- one\n- two", folder: "Work" });
    await http.post("/profile", { ...(await http.get("/profile")), enableQuickCapture: true });
});

after(async () => {
    await browser?.close();
    stopServer?.();
});

const cardSel = (title) => `.card[data-title="${title}"]`;

test("board: one toolbar above the columns, no second navbar row", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base);
    const r = await page.evaluate(() => ({
        toolbarAboveBoard: !!document.querySelector("#boardToolbar ~ #mainContent.board"),
        filtersInToolbar: !!document.querySelector('#boardToolbar .filter-btn[data-filter="overdue"]'),
        secondaryHidden: getComputedStyle(document.querySelector(".navbar-secondary")).display === "none",
        shellFills: Math.round(document.querySelector(".app-shell").getBoundingClientRect().bottom) === innerHeight
    }));
    assert.deepEqual(r, { toolbarAboveBoard: true, filtersInToolbar: true, secondaryHidden: true, shellFills: true });
    await page.click("#boardFiltersMoreBtn");
    await page.click('#boardToolbar .filter-btn[data-filter="overdue"]');
    const visible = await page.$$eval(".board .card:not(.filtered-out)", (cs) => cs.map((c) => c.dataset.title));
    assert.deepEqual(visible, ["Overdue report"]);
    await page.click('#boardToolbar .filter-btn[data-filter="overdue"]');
    assert.deepEqual(errors, []);
    await page.close();
});

test("cards: priority dot, short dates, hover move buttons move the card", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base);
    const info = await page.$eval(cardSel("Overdue report"), (c) => ({
        dotTitle: c.querySelector(".priority-badge")?.getAttribute("title"),
        due: c.querySelector(".due-date")?.textContent.trim(),
        noLongDate: !/\d{1,2}\/\d{1,2}\/\d{4}/.test(c.textContent)
    }));
    assert.equal(info.dotTitle, "High priority");
    assert.match(info.due, /^Due [A-Z][a-z]{2} \d{1,2}$/);
    assert.ok(info.noLongDate, "cards use short dates");
    await page.hover(cardSel("Pairing session"));
    await page.click(`${cardSel("Pairing session")} .move-btn[data-direction="next"]`);
    const kind = await waitFor(
        page,
        (s) => document.querySelector(s)?.closest(".cards")?.dataset.kind === "doing" && "doing",
        cardSel("Pairing session")
    );
    assert.equal(kind, "doing");
    const { cards } = await http.get("/board-sync");
    assert.equal(cards.find((c) => c.title === "Pairing session").status, "Doing");
    assert.deepEqual(errors, []);
    await page.close();
});

test("edit card opens as a centered dialog with details beside the content, and saves", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base);
    await page.click(`${cardSel("Customer interviews")} .card-title-text`);
    await waitFor(page, () => document.getElementById("editModal").classList.contains("open"));
    const box = await page.evaluate(() => {
        const r = document.querySelector("#editModal .modal").getBoundingClientRect();
        const rect = (s) => document.querySelector(`#editForm ${s}`).getBoundingClientRect();
        return {
            centered: Math.abs(r.left - (innerWidth - r.right)) <= 1,
            fits: r.top > 0 && r.bottom < innerHeight,
            beside: rect(".card-props").left >= rect(".card-form-content").right
        };
    });
    assert.deepEqual(box, { centered: true, fits: true, beside: true });
    await page.$eval("#editCardTitle", (i) => (i.value = "Customer interviews (round 2)"));
    await page.click("#editForm .save-btn");
    const title = await waitFor(page, () =>
        [...document.querySelectorAll(".card-title-text")].map((e) => e.textContent).find((x) => x.includes("round 2"))
    );
    assert.equal(title, "Customer interviews (round 2)");
    assert.deepEqual(errors, []);
    await page.close();
});

test("live board: a card created elsewhere appears without a reload", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base);
    await http.post("/create", { title: "Made on my phone", status: "To Do", priority: "Medium" });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const found = await waitFor(page, (s) => !!document.querySelector(s), cardSel("Made on my phone"));
    assert.ok(found);
    assert.deepEqual(errors, []);
    await page.close();
});

test("notebook: opening a note isn't an edit; typing saves; zoom defaults to 100%", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base, { hash: "desk-files" });
    for (let i = 0; i < 4; i++) {
        await page.evaluate(() => document.querySelector('.desk-files-folder-toggle[aria-expanded="false"]')?.click());
        await sleep(100);
    }
    await page.evaluate(() =>
        [...document.querySelectorAll(".desk-files-list-item")].find((e) => e.textContent.includes("Meeting notes"))?.click()
    );
    await waitFor(page, () => document.querySelector(".desk-files-tiptap"));
    await sleep(600);
    assert.equal(await page.$eval("#deskFilesSaveState", (e) => e.textContent), "Saved");
    assert.equal(await page.$eval("#deskFilesZoomValue", (e) => e.textContent), "100%");
    await page.click(".desk-files-tiptap");
    await page.keyboard.press("End");
    await page.keyboard.type(" three");
    assert.equal(await page.$eval("#deskFilesSaveState", (e) => e.textContent), "Unsaved");
    assert.equal(
        await waitFor(page, () => document.getElementById("deskFilesSaveState").textContent === "Saved" && "Saved", undefined, {
            timeout: 6000
        }),
        "Saved"
    );
    assert.deepEqual(errors, []);
    await page.close();
});

test("notebook: Scratchpad is a sticky above the folders; a placeholder creates one", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base, { hash: "desk-files" });
    const first = await page.$eval("#deskFilesList", (l) => l.firstElementChild?.className || "");
    assert.match(first, /desk-files-scratchpad/);
    const inFolders = await page.$$eval(".desk-files-folder-notes .desk-files-list-title", (ts) =>
        ts.some((x) => x.textContent.trim() === "Scratchpad")
    );
    assert.equal(inFolders, false);
    // Rename it away: the placeholder appears and creates a fresh one
    const id = await page.$eval(".desk-files-scratchpad", (e) => e.dataset.id);
    if (id) await http.post("/desk-files/update", { id: Number(id), title: "Old scratchpad", body: "" });
    await page.reload({ waitUntil: "networkidle0" });
    await page.click("[data-scratch-create]");
    const created = await waitFor(page, () =>
        document.querySelector(".desk-files-scratchpad[data-id]")?.textContent.includes("Scratchpad")
    );
    assert.ok(created);
    assert.deepEqual(errors, []);
    await page.close();
});

test("calendar: add form opens from Add event and from a day", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base, { hash: "calendar" });
    await waitFor(page, () => document.querySelector(".calendar-day[data-date]"));
    assert.equal(await page.$eval("#calendarEventForm", (f) => f.hidden), true);
    await page.click("#calendarAddEventBtn");
    assert.equal(await page.$eval("#calendarEventForm", (f) => f.hidden), false);
    await page.click("#calendarAddEventClose");
    const day = await page.$eval(".calendar-day[data-date]:not(.calendar-day--pad)", (d) => d.dataset.date);
    await page.click(`.calendar-day[data-date="${day}"]`);
    await waitFor(page, () => document.getElementById("calendarDayDetailAddBtn")?.offsetParent);
    await page.click("#calendarDayDetailAddBtn");
    const r = await page.evaluate(() => ({
        open: !document.getElementById("calendarEventForm").hidden,
        start: document.getElementById("calendarStartInput").value
    }));
    assert.deepEqual(r, { open: true, start: day });
    assert.deepEqual(errors, []);
    await page.close();
});

test("settings: interface size Auto grows text on wide screens; a fixed size sticks", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base, { width: 2560, height: 1440 });
    const fontPx = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    assert.equal(await page.$eval("#uiFontScaleSelect", (s) => s.value), "0");
    assert.ok((await fontPx()) > 16, "Auto is larger than 16px at 2560 wide");
    await page.click("#profileBtn");
    await page.select("#uiFontScaleSelect", "125");
    await sleep(1500);
    assert.equal(await fontPx(), 20);
    assert.equal((await http.get("/profile")).uiFontScalePct, 125);
    await page.select("#uiFontScaleSelect", "0");
    await sleep(1500);
    assert.equal((await http.get("/profile")).uiFontScalePct, 0);
    assert.deepEqual(errors, []);
    await page.close();
});

test("wide screens: Review Today lists sit side by side; the calendar month fills the panel", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base, { hash: "review/today", width: 2560, height: 1440 });
    const cols = await page.$eval(".standup-lists", (v) => getComputedStyle(v).gridTemplateColumns.split(" ").length);
    assert.equal(cols, 2, "lists two by two beside the day plan");
    await page.goto(base + "/#calendar", { waitUntil: "networkidle0" });
    await waitFor(page, () => document.querySelector(".calendar-weeks"));
    const fill = await page.evaluate(() => {
        const weeks = document.querySelector(".calendar-weeks").getBoundingClientRect();
        const panel = document.querySelector(".calendar-grid-scroll").getBoundingClientRect();
        return weeks.height / panel.height;
    });
    assert.ok(fill > 0.8, `month should fill the panel (filled ${Math.round(fill * 100)}%)`);
    assert.deepEqual(errors, []);
    await page.close();
});

test("quick capture: shorthand fills in due date, priority, labels and column", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base);
    await page.keyboard.down("Control");
    await page.keyboard.down("Shift");
    await page.keyboard.press("K");
    await page.keyboard.up("Shift");
    await page.keyboard.up("Control");
    await waitFor(
        page,
        () =>
            document.getElementById("quickCaptureDrawer")?.classList.contains("open") ||
            document.activeElement?.id === "quickCaptureInput"
    );
    await page.type("#quickCaptureInput", "Ship changelog tomorrow !high #backend @doing");
    const preview = await page.$$eval("#quickCapturePreview > span", (ps) => ps.map((p) => p.textContent.trim()));
    assert.equal(preview[0], "Ship changelog");
    assert.match(preview[1], /^Due [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}$/);
    assert.deepEqual(preview.slice(2), ["High priority", "#Backend", "→ Doing"]);
    assert.equal(await page.$eval("#quickCaptureSubmitLabel", (e) => e.textContent), "Add to Doing");
    await page.click("#quickCaptureSubmit");
    const placed = await waitFor(
        page,
        () => document.querySelector('.card[data-title="Ship changelog"]')?.closest(".cards")?.dataset.kind
    );
    assert.equal(placed, "doing");
    const { cards } = await http.get("/board-sync?full=1");
    const row = cards.find((c) => c.title === "Ship changelog").row;
    const tomorrow = new Date(Date.now() + 86400000);
    const ymd = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
    assert.equal(row.DueDate, ymd);
    assert.equal(row.Priority, "High");
    assert.equal(row.Labels, "Backend");
    assert.deepEqual(errors, []);
    await page.close();
});

test("today: the sun plans a card, it moves up, the Today filter and Review list show it", async (t) => {
    if (skipReason) return t.skip(skipReason);
    await http.post("/create", { title: "Plan me", status: "To Do", priority: "Medium" });
    const { page, errors } = await openDesk(browser, base);
    await page.hover(cardSel("Plan me"));
    await page.click(`${cardSel("Plan me")} .today-btn`);
    const planned = await waitFor(page, (s) => document.querySelector(s)?.dataset.today === "1", cardSel("Plan me"));
    assert.ok(planned);
    const firstUnpinned = await page.$eval(
        '.cards[data-kind="todo"]',
        (c) => [...c.querySelectorAll(".card")].find((x) => x.dataset.pinned !== "1")?.dataset.title
    );
    assert.equal(firstUnpinned, "Plan me", "planned cards sort to the top (after pinned)");
    assert.ok(await page.$(`${cardSel("Plan me")} .card-today-mark`));
    await page.click("#boardFiltersMoreBtn");
    await page.click('#boardToolbar .filter-btn[data-filter="planned"]');
    const visible = await page.$$eval(".board .card:not(.filtered-out)", (cs) => cs.map((c) => c.dataset.title));
    assert.deepEqual(visible, ["Plan me"]);
    await page.click('#boardToolbar .filter-btn[data-filter="planned"]');
    const standup = await http.get("/standup");
    assert.deepEqual(
        standup.planned.map((p) => p.title),
        ["Plan me"]
    );
    await page.goto(base + "/#review/today", { waitUntil: "networkidle0" });
    const listed = await waitFor(page, () =>
        document.querySelector("#standupPlanned .productivity-item__text")?.textContent.trim()
    );
    assert.equal(listed, "Plan me");
    assert.deepEqual(errors, []);
    await page.close();
});

test("notebook: Insert adds a table, a code block and a diagram; a spreadsheet note works out formulas; the palette converts Base64", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const note = await http.post("/desk-files/create", { title: "Blocks note", body: "Intro" });
    const { page, errors } = await openDesk(browser, base, { hash: "desk-files" });
    const consoleErrors = [];
    page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
    await page.evaluate((id) => import("/js/desk-files.js").then((m) => m.openDeskFileById(id)), note.id);
    await waitFor(page, () => !!document.querySelector(".desk-files-tiptap"));
    const insert = async (kind) => {
        await page.click("#deskFilesInsertMenuBtn");
        await page.click(`[data-desk-block="${kind}"]`);
    };
    await page.click(".desk-files-tiptap p");
    await page.keyboard.press("End");
    await insert("table");
    assert.ok(await waitFor(page, () => !!document.querySelector(".desk-files-tiptap table th")), "a table with a header row");
    assert.equal(await page.$eval("#deskFilesTableTools", (e) => e.hidden), false, "table tools show inside a table");
    await page.keyboard.type("Site");
    await insert("code"); // from inside the table: goes after it, not into the cell
    await page.keyboard.type("echo hi");
    await insert("diagram");
    assert.ok(
        await waitFor(page, () => !!document.querySelector(".desk-mermaid-preview svg"), null, { timeout: 15000 }),
        "the diagram is drawn"
    );
    const saved = await waitFor(
        page,
        async (id) => {
            const n = await (await fetch(`/desk-files/${id}`)).json();
            return n.body.includes("```mermaid") && n.body;
        },
        note.id,
        { timeout: 8000 }
    );
    assert.match(saved, /\| Site\s*\|/);
    assert.match(saved, /```\necho hi\n```/);
    assert.match(saved, /```mermaid\nflowchart LR/);
    // Each block deletes from its own button
    await page.hover(".desk-files-tiptap .desk-table");
    await page.click(".desk-table-delete");
    await page.click(".desk-code-block--diagram .desk-block-delete");
    const trimmed = await waitFor(
        page,
        async (id) => {
            const n = await (await fetch(`/desk-files/${id}`)).json();
            return !n.body.includes("```mermaid") && !n.body.includes("| Site") && n.body;
        },
        note.id,
        { timeout: 8000 }
    );
    assert.match(trimmed, /```\necho hi\n```/, "the code block stays");
    assert.equal(await page.$$eval(".desk-files-tiptap .desk-table, .desk-code-block--diagram", (els) => els.length), 0);

    await page.click("#deskFilesNewMenuBtn");
    await page.click("#deskFilesNewSheetBtn");
    await waitFor(page, () => !!document.querySelector(".desk-files-sheet-root .jss_worksheet"), null, { timeout: 10000 });
    const cell = (ref) => `.desk-files-sheet-root td[data-x="${ref[0]}"][data-y="${ref[1]}"]`;
    await page.click(cell([0, 0]));
    await page.keyboard.type("2");
    await page.keyboard.press("Enter");
    await page.click(cell([0, 1]));
    await page.keyboard.type("=A1*21");
    await page.keyboard.press("Enter");
    assert.equal(await waitFor(page, (sel) => document.querySelector(sel)?.textContent === "42" && "42", cell([0, 1])), "42");
    const sheetId = await page.evaluate(() =>
        Number(document.querySelector(".desk-files-list-item-wrap.is-active .desk-files-list-item")?.dataset.id)
    );
    const csv = await waitFor(
        page,
        async (id) => {
            const n = await (await fetch(`/desk-files/${id}`)).json();
            return n.kind === "sheet" && n.body.includes("=A1*21") && n.body;
        },
        sheetId,
        { timeout: 8000 }
    );
    assert.equal(csv, "2\n=A1*21");
    // Keys typed into the grid are cell text, not the desk's shortcuts (N = new card, Escape = back to the board)
    await page.click(cell([0, 2]));
    await page.keyboard.type("note");
    await page.keyboard.press("Enter");
    await page.click(cell([1, 2]));
    await page.keyboard.press("Escape");
    assert.equal(await page.$eval(cell([0, 2]), (e) => e.textContent), "note");
    assert.equal(await page.evaluate(() => document.body.dataset.primaryView), "desk-files", "still in the Notebook");
    // With a cell selected, typing elsewhere still goes where you're typing
    await page.click("#deskFilesTitleInput");
    await page.$eval("#deskFilesTitleInput", (e) => e.select());
    await page.keyboard.type("Budget");
    assert.equal(await page.$eval("#deskFilesTitleInput", (e) => e.value), "Budget");
    assert.equal(await page.$eval(cell([0, 0]), (e) => e.textContent), "2", "the sheet didn't take the keys");

    await page.keyboard.down("Control");
    await page.keyboard.press("k");
    await page.keyboard.up("Control");
    await page.type("#commandPaletteInput", "b64 hello");
    const first = await waitFor(
        page,
        () => document.querySelector(".command-palette-item .command-palette-item__label")?.textContent
    );
    assert.equal(first, "aGVsbG8=");
    assert.deepEqual(errors, []);
    assert.deepEqual(consoleErrors, [], "nothing blocked by the CSP");
    await page.close();
});

test("review clean-up: old To Do cards can be archived or moved from Review; the note menu holds copy, compare and print", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const ids = {};
    for (const title of ["Stale archive me", "Stale start me"])
        ids[title] = (await http.post("/create", { title, status: "To Do" })).card.ID;
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(require("node:path").join(dataDir, "kanban.db"));
    const old = new Date(Date.now() - 30 * 864e5).toISOString();
    db.prepare("UPDATE Cards SET StatusEnteredAt = ?, CreatedAt = ? WHERE Title LIKE 'Stale %'").run(old, old);
    db.close();
    await http.post("/desk-files/create", { title: "Menu note", body: "hello" });

    const { page, errors } = await openDesk(browser, base, { hash: "review/week" });
    const btn = (title, action) => `#reviewCleanupList [data-cleanup="${action}"][data-card-id="${ids[title]}"]`;
    await waitFor(page, (sel) => document.querySelector(sel), btn("Stale archive me", "archive"));
    await page.$eval(btn("Stale archive me", "archive"), (b) => b.click());
    await waitFor(page, (sel) => !document.querySelector(sel), btn("Stale archive me", "archive"));
    await page.$eval(btn("Stale start me", "start"), (b) => b.click());
    await waitFor(page, (sel) => !document.querySelector(sel), btn("Stale start me", "start"));
    const { cards } = await http.get("/board-sync");
    const status = (id) => cards.find((c) => c.id === id)?.status;
    assert.equal(status(ids["Stale archive me"]), undefined, "archived cards leave the board");
    assert.equal(status(ids["Stale start me"]), "Doing");

    await page.evaluate(() =>
        [...document.querySelectorAll("[data-review-note]")].find((e) => e.textContent.includes("Menu note"))?.click()
    );
    await waitFor(
        page,
        () =>
            !document.getElementById("deskFilesNoteMenuBtn")?.disabled &&
            document.getElementById("deskFilesNoteMenuBtn")?.offsetParent &&
            // the notebook fades in; a click while it moves can miss the button
            document.getAnimations().every((a) => a.playState !== "running")
    );
    assert.equal(await page.$eval("#deskFilesPrintBtn", (e) => e.offsetParent === null), true, "print sits in the closed menu");
    assert.ok(
        await page.$eval("#deskFilesDeleteBtn", (e) => e.offsetParent !== null && !e.closest(".drop-menu")),
        "delete is its own button"
    );
    // A click on the element itself, not at screen coordinates: under load the page can still be settling
    await page.$eval("#deskFilesNoteMenuBtn", (b) => b.click());
    assert.ok(await waitFor(page, () => document.getElementById("deskFilesPrintBtn").offsetParent), "the menu opens");
    assert.deepEqual(errors, []);
    await page.close();
});

test("card history: the editor's History section shows what happened", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { json } = { json: await http.post("/create", { title: "Timeline card", status: "To Do" }) };
    await http.post("/move", { id: json.card.ID, newStatus: "Doing" });
    const { page, errors } = await openDesk(browser, base);
    await page.click(`${cardSel("Timeline card")} .card-title-text`);
    await waitFor(page, () => document.getElementById("editModal").classList.contains("open"));
    await page.click("#editSectionHistory > summary");
    const items = await waitFor(page, () => {
        const xs = [...document.querySelectorAll("#editCardHistory .card-history-text")].map((e) => e.textContent);
        return xs.length >= 2 && xs;
    });
    assert.deepEqual(items, ["Moved to Doing", "Created in To Do"]);
    assert.deepEqual(errors, []);
    await page.close();
});

test("week plan: choose this week's focus in Review; cards get a target on the board", async (t) => {
    if (skipReason) return t.skip(skipReason);
    await http.post("/create", { title: "Focus pick", status: "To Do" });
    const { page, errors } = await openDesk(browser, base, { hash: "review/week" });
    await waitFor(page, () => document.getElementById("reviewPlanThisBtn")?.offsetParent);
    await page.click("#reviewPlanThisBtn");
    await waitFor(page, () => document.getElementById("weekPlanModal").classList.contains("open"));
    await page.type("#weekPlanSearch", "Focus pick");
    await page.click("#weekPlanList input[type=checkbox]");
    assert.equal(await page.$eval("#weekPlanCount", (e) => e.textContent), "1 of 5 chosen");
    await page.click("#weekPlanSave");
    const listed = await waitFor(page, () => document.querySelector("#reviewFocusList .productivity-item__text")?.textContent);
    assert.equal(listed, "Focus pick");
    assert.equal(await page.$eval("#reviewFocusProgress", (e) => e.textContent), "0 of 1 done");
    await page.goto(base + "/", { waitUntil: "networkidle0" });
    await page.evaluate(() => localStorage.setItem("kanban-primary-view", "board"));
    await page.goto(base + "/#board", { waitUntil: "networkidle0" });
    assert.ok(await waitFor(page, () => !!document.querySelector('.card[data-title="Focus pick"] .card-focus-mark')));
    await http.post("/week-plan", { week: "this", cardIds: [] });
    assert.deepEqual(errors, []);
    await page.close();
});

test("note links: [[ picks a card, the card lists the note, and the link opens the card", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const card = await http.post("/create", { title: "Quarterly roadmap", status: "To Do" });
    const note = await http.post("/desk-files/create", { title: "Planning notes", body: "Start here", folder: "" });
    const { page, errors } = await openDesk(browser, base, { hash: "desk-files" });
    await page.evaluate(async (id) => (await import("/js/desk-files.js")).openDeskFileById(id), note.id);
    await waitFor(page, () => document.querySelector(".desk-files-tiptap"));
    await sleep(400);
    await page.click(".desk-files-tiptap");
    await page.keyboard.press("End");
    await page.keyboard.type(" see [[quarterly");
    const option = await waitFor(
        page,
        () =>
            !document.querySelector(".note-link-picker").hidden &&
            document.querySelector(".note-link-option.is-active .note-link-option-title")?.textContent
    );
    assert.equal(option, "Quarterly roadmap");
    await page.keyboard.press("Enter");
    const href = await page.$eval(".desk-files-tiptap a[href^='card:']", (a) => a.getAttribute("href"));
    assert.equal(href, `card:${card.card.ID}`);
    await waitFor(page, () => document.getElementById("deskFilesSaveState").textContent === "Saved", undefined, {
        timeout: 6000
    });
    const mentions = await http.get(`/card-mentions?id=${card.card.ID}`);
    assert.deepEqual(
        mentions.notes.map((n) => n.title),
        ["Planning notes"]
    );
    // Clicking the link opens the card's editor on the board, which lists the note
    await page.click(".desk-files-tiptap a[href^='card:']");
    await waitFor(page, () => document.getElementById("editModal").classList.contains("open"));
    assert.equal(await page.$eval("#editCardTitle", (i) => i.value), "Quarterly roadmap");
    const linked = await waitFor(
        page,
        () => !document.getElementById("editLinkedNotes").hidden && document.querySelector(".edit-linked-note")?.textContent
    );
    assert.equal(linked, "Planning notes");
    assert.deepEqual(errors, []);
    await page.close();
});

test("note images: the image button uploads into the note and the Markdown keeps it", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const note = await http.post("/desk-files/create", { title: "Screenshot note", body: "Before", folder: "" });
    const { page, errors } = await openDesk(browser, base, { hash: "desk-files" });
    await page.evaluate(async (id) => (await import("/js/desk-files.js")).openDeskFileById(id), note.id);
    await waitFor(page, () => document.querySelector(".desk-files-tiptap"));
    await sleep(400);
    const input = await page.$("#deskFilesImageInput");
    await input.uploadFile(require("node:path").join(__dirname, "fixtures", "pixel.png"));
    const src = await waitFor(page, () => document.querySelector(".desk-files-tiptap img")?.getAttribute("src"));
    assert.match(src, /^\/note-images\/[a-f0-9]{64}\.png$/);
    await waitFor(page, () => document.getElementById("deskFilesSaveState").textContent === "Saved", undefined, {
        timeout: 6000
    });
    const saved = (await http.get("/desk-files")).find?.((n) => n.id === note.id) || (await http.get(`/desk-files/${note.id}`));
    assert.match(saved.body, /!\[[^\]]*\]\(\/note-images\/[a-f0-9]{64}\.png\)/);
    assert.deepEqual(errors, []);
    await page.close();
});

test("calendar drag: across days opens the form; event edges and middle change its dates", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const ev = await http.post("/calendar-events/create", {
        title: "Launch",
        eventType: "release",
        startDate: `${ym}-09`,
        endDate: `${ym}-10`
    });
    const { page, errors } = await openDesk(browser, base, { hash: "calendar" });
    await waitFor(page, () => document.querySelector(`.calendar-span-bar[data-edit-id]`));
    const center = (sel) =>
        page.$eval(sel, (el) => {
            const r = el.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, right: r.right };
        });
    const drag = async (from, to) => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
        await page.mouse.move(to.x, to.y, { steps: 4 });
        await page.mouse.up();
        await sleep(400);
    };
    // 1) Drag across the 14th–16th: the add form opens with that range
    await drag(await center(`.calendar-day[data-date="${ym}-14"]`), await center(`.calendar-day[data-date="${ym}-16"]`));
    const form = await page.evaluate(() => ({
        open: !document.getElementById("calendarEventForm").hidden,
        start: document.getElementById("calendarStartInput").value,
        end: document.getElementById("calendarEndInput").value
    }));
    assert.deepEqual(form, { open: true, start: `${ym}-14`, end: `${ym}-16` });
    assert.equal(
        await page.evaluate(() => document.getElementById("calendarDayDetailModal")?.classList.contains("open") || false),
        false,
        "a drag isn't a click"
    );
    // 2) Drag the event's end edge from the 10th to the 11th
    const bar = await center(`.calendar-span-bar[data-edit-id="${ev.id}"]`);
    const day11 = await center(`.calendar-day[data-date="${ym}-11"]`);
    await drag({ x: bar.right - 3, y: bar.y }, { x: day11.x, y: bar.y });
    let saved = (await http.get("/calendar-events")).find((e) => e.id === ev.id);
    assert.deepEqual([saved.startDate, saved.endDate], [`${ym}-09`, `${ym}-11`]);
    // 3) Drag its middle two days later (same length)
    await waitFor(page, () => document.querySelector(".calendar-span-bar[data-edit-id]"));
    const bar2 = await center(`.calendar-span-bar[data-edit-id="${ev.id}"]`);
    const anchor = await page.$eval(
        `.calendar-day[data-date="${ym}-10"]`,
        (el) => el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2
    );
    const target = await page.$eval(
        `.calendar-day[data-date="${ym}-12"]`,
        (el) => el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2
    );
    await drag({ x: anchor, y: bar2.y }, { x: target, y: bar2.y });
    saved = (await http.get("/calendar-events")).find((e) => e.id === ev.id);
    assert.deepEqual([saved.startDate, saved.endDate], [`${ym}-11`, `${ym}-13`]);
    assert.deepEqual(errors, []);
    await page.close();
});

test("notebook zoom: − and + step by 10 within 80–200%, the value resets, and it's remembered", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const note = await http.post("/desk-files/create", { title: "Zoom note", body: "Text", folder: "" });
    const { page, errors } = await openDesk(browser, base, { hash: "desk-files" });
    const open = () => page.evaluate(async (id) => (await import("/js/desk-files.js")).openDeskFileById(id), note.id);
    const value = () => page.$eval("#deskFilesZoomValue", (e) => e.textContent);
    await open();
    await waitFor(page, () => document.querySelector(".desk-files-tiptap"));
    await page.click("#deskFilesZoomIn");
    await page.click("#deskFilesZoomIn");
    assert.equal(await value(), "120%");
    await page.reload({ waitUntil: "networkidle0" });
    assert.equal(await value(), "120%");
    await open();
    await waitFor(page, () => document.querySelector(".desk-files-tiptap"));
    await page.click("#deskFilesZoomValue");
    assert.equal(await value(), "100%");
    for (let i = 0; i < 4; i++) await page.click("#deskFilesZoomOut");
    assert.equal(await value(), "80%");
    assert.equal(await page.$eval("#deskFilesZoomOut", (b) => b.getAttribute("aria-disabled")), "true");
    // A value saved by the old slider snaps to the next step
    await page.evaluate(() => localStorage.setItem("kanban-desk-editor-zoom-pct", "85"));
    await page.reload({ waitUntil: "networkidle0" });
    await open();
    await waitFor(page, () => document.querySelector(".desk-files-tiptap"));
    await page.click("#deskFilesZoomIn");
    assert.equal(await value(), "90%");
    await page.click("#deskFilesZoomValue");
    assert.deepEqual(errors, []);
    await page.close();
});

test("dashboard: no labels section or expand toggle; the stats line stays", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base);
    const r = await page.evaluate(() => ({
        labels: !!document.querySelector("#labelMixChart, .label-mix-container, #statsDashboardDetails, #statsHeader"),
        active: document.getElementById("statTotal").textContent
    }));
    assert.equal(r.labels, false);
    assert.match(r.active, /^\d+$/);
    assert.deepEqual(errors, []);
    await page.close();
});

test("no gamification: XP, achievements and confetti are gone; finishing a card is still logged", async (t) => {
    if (skipReason) return t.skip(skipReason);
    assert.equal((await fetch(base + "/user-stats")).status, 404);
    await http.post("/create", { title: "Finish me", status: "Doing" });
    const { page, errors } = await openDesk(browser, base);
    const left = await page.$$eval(
        "#achievementsBtn, #achievementsModal, #levelUpPopup, #confettiCanvas, #gamificationBarMobile, #toggleXP, #toggleBadges",
        (e) => e.length
    );
    assert.equal(left, 0);
    await page.hover(cardSel("Finish me"));
    await page.click(`${cardSel("Finish me")} .move-btn[data-direction="next"]`);
    await waitFor(page, (s) => document.querySelector(s)?.closest(".cards")?.dataset.kind === "done", cardSel("Finish me"));
    await sleep(500);
    const log = await http.get("/activity-log");
    assert.ok(log.some((l) => l.Action === "Completed task" && l.CardTitle === "Finish me"));
    assert.deepEqual(errors, []);
    await page.close();
});

test("Review rows open their card; the calendar ⋯ menu opens, closes on Escape and leads to People", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const made = await http.post("/create", { title: "Late row", status: "To Do", priority: "Low", dueDate: "2020-01-02" });
    const { page, errors } = await openDesk(browser, base, { hash: "review/today" });
    const id = made.card.ID;
    const meta = await waitFor(
        page,
        (i) =>
            document
                .querySelector(`#standupBlockers [data-review-card="${i}"]`)
                ?.parentElement.querySelector(".productivity-item__meta")?.textContent,
        id
    );
    assert.equal(meta, "Due Jan 2", "a plain date is shown as that local day");
    await page.evaluate((i) => document.querySelector(`#standupBlockers [data-review-card="${i}"]`).click(), id);
    assert.ok(await waitFor(page, () => document.getElementById("editModal").classList.contains("open")));
    assert.equal(await page.$eval("#editCardTitle", (e) => e.value), "Late row");
    await page.close();

    const cal = await openDesk(browser, base, { hash: "calendar" });
    await cal.page.click("#calendarMoreMenu > summary");
    assert.equal(await cal.page.$eval("#calendarMoreMenu", (m) => m.open), true);
    await cal.page.keyboard.press("Escape");
    assert.equal(await cal.page.$eval("#calendarMoreMenu", (m) => m.open), false);
    await cal.page.click("#calendarMoreMenu > summary");
    await cal.page.click("#calendarTeamBtn");
    assert.ok(await waitFor(cal.page, () => document.getElementById("peopleWorkspace").offsetParent));
    assert.deepEqual([...errors, ...cal.errors], []);
    await cal.page.close();
});

test("notebook: folders start open and closed ones are remembered; no note open lists recent notes", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base, { hash: "desk-files" });
    const toggle = '.desk-files-folder-toggle[data-folder-key="Work"]';
    const expanded = () => page.$eval(toggle, (b) => b.getAttribute("aria-expanded"));
    await waitFor(page, (s) => !!document.querySelector(s), toggle);
    assert.equal(await expanded(), "true");
    await page.click(toggle);
    assert.equal(await expanded(), "false");
    await page.reload({ waitUntil: "networkidle0" });
    await waitFor(page, (s) => !!document.querySelector(s), toggle);
    assert.equal(await expanded(), "false");
    await page.click(toggle);
    const recent = await page.$$eval("#deskFilesRecent .desk-files-recent-item", (b) => b.length);
    assert.ok(recent >= 1 && recent <= 5);
    await page.click("#deskFilesRecent .desk-files-recent-item");
    assert.ok(
        await waitFor(
            page,
            () => !document.getElementById("deskFilesTitleInput").disabled && document.getElementById("deskFilesTitleInput").value
        )
    );
    assert.deepEqual(errors, []);
    await page.close();
});

test("music: one Play/Pause button, and Up next lists the following tracks", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const before = await http.get("/profile");
    await http.post("/profile", { ...before, enableMusic: true });
    for (const n of [1, 2])
        await http.post("/music/create", { url: `https://www.youtube.com/watch?v=abcdefghi0${n}`, title: `Track ${n}` });
    const { page, errors } = await openDesk(browser, base, { hash: "music" });
    await waitFor(page, () => document.querySelector("#musicQueueNext button"));
    assert.equal(await page.$$eval("#musicPlayerHero .music-hero-btn--primary", (b) => b.length), 1);
    assert.equal(await page.$eval("#musicHeroPlayBtn", (b) => b.getAttribute("aria-label")), "Play");
    assert.ok((await page.$$eval("#musicQueueNext button", (b) => b.length)) >= 1);
    assert.deepEqual(errors, []);
    await page.close();
    await http.post("/profile", before);
});

test("card right-click menu: the other columns only, Focus timer only in Doing, Escape closes it", async (t) => {
    if (skipReason) return t.skip(skipReason);
    await http.post("/create", { title: "Menu in To Do", status: "To Do" });
    await http.post("/create", { title: "Menu in Doing", status: "Doing" });
    const { page, errors } = await openDesk(browser, base);
    const shown = () =>
        page.$$eval("#contextMenu .context-item", (items) =>
            items.filter((i) => i.getClientRects().length).map((i) => i.textContent.trim())
        );
    await page.click(`${cardSel("Menu in To Do")} .card-title-text`, { button: "right" });
    const todo = await shown();
    assert.ok(!todo.includes("Move to To Do") && todo.includes("Move to Doing") && todo.includes("Move to Done"), todo.join("|"));
    assert.ok(!todo.includes("Focus timer"));
    await page.keyboard.press("Escape");
    assert.equal(await page.$eval("#contextMenu", (m) => m.classList.contains("visible")), false);
    await page.click(`${cardSel("Menu in Doing")} .card-title-text`, { button: "right" });
    assert.ok((await shown()).includes("Focus timer"));
    await page.keyboard.press("Escape");
    assert.deepEqual(errors, []);
    await page.close();
});

test("card hover buttons stay inside the card and don't overlap, even on a title-only card", async (t) => {
    if (skipReason) return t.skip(skipReason);
    await http.post("/create", { title: "Title only", status: "Doing", priority: "Medium" });
    const { page, errors } = await openDesk(browser, base);
    await page.hover(cardSel("Title only"));
    const r = await page.$eval(cardSel("Title only"), (c) => {
        const box = (e) => e.getBoundingClientRect();
        const card = box(c);
        const top = [...c.querySelectorAll(".today-btn, .focus-timer-btn")].map(box);
        const move = box(c.querySelector(".card-move-btns"));
        return {
            inside: [...top, move].every(
                (b) => b.top >= card.top && b.bottom <= card.bottom && b.left >= card.left && b.right <= card.right
            ),
            apart: top.length === 2 && top.every((b) => b.bottom <= move.top)
        };
    });
    assert.deepEqual(r, { inside: true, apart: true });
    // Cards aren't minimized one at a time any more: Done cards are titles only, and Collapse all does the rest
    assert.equal(await page.$(".board .minimize-btn, #contextMenu [data-action='minimize']"), null);
    assert.equal(await page.$eval(".cards[data-status='Done'] .card", (c) => c.classList.contains("minimized")), true);
    assert.deepEqual(errors, []);
    await page.close();
});

test("day plan: drag a planned card onto the timeline, move it with the keyboard, take it off", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const http = api(base);
    const { card } = await http.post("/create", { title: "Timeline card", status: "To Do" });
    await http.post("/today", { id: card.ID, today: true });
    const slot = async () => (await http.get("/day-plan")).cards.find((c) => c.id === card.ID)?.slot;
    const { page, errors } = await openDesk(browser, base, { hash: "review/today" });
    await waitFor(
        page,
        (id) => document.querySelector(`[data-plan-schedule="${id}"]`) && document.getElementById("dayPlanTrack"),
        card.ID
    );
    const at = await page.evaluate((id) => {
        const row = document.querySelector(`[data-plan-schedule="${id}"]`).closest("li").getBoundingClientRect();
        const track = document.getElementById("dayPlanTrack").getBoundingClientRect();
        const hour = document.querySelector(".day-plan-hour").getBoundingClientRect().height;
        // The timeline is beside the lists; aim 2 hours below its start
        return {
            x: row.left + 60,
            y: row.top + row.height / 2,
            tx: track.left + 80,
            ty: track.top + hour * 2 + 2,
            beside: track.left > row.right
        };
    }, card.ID);
    assert.ok(at.beside, "the timeline should sit beside the lists");
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.tx, at.ty, { steps: 6 });
    await page.mouse.up();
    await waitFor(page, (id) => document.querySelector(`[data-plan-card="${id}"]`), card.ID);
    const placed = await slot();
    assert.deepEqual(placed, { start: 600, minutes: 30 });
    assert.equal(await page.evaluate(() => document.body.dataset.primaryView), "review"); // the drop didn't open the card

    await page.focus(`[data-plan-card="${card.ID}"]`);
    await page.keyboard.press("ArrowDown");
    await waitFor(
        page,
        (id) => document.activeElement?.dataset.planCard === String(id) && /10:15/.test(document.activeElement.textContent),
        card.ID
    );
    assert.equal((await slot()).start, 615);
    await page.keyboard.press("Delete");
    await waitFor(page, (id) => !document.querySelector(`[data-plan-card="${id}"]`), card.ID);
    assert.equal(await slot(), null);
    assert.deepEqual(errors, []);
    await page.close();
});

test("notes: Make cards turns lines into linked cards; links to finished cards are struck through without editing the note", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const http = api(base);
    const note = await http.post("/desk-files/create", {
        title: "Make cards note",
        body: "## Actions\n\n- Send the deck\n- Check https://ci.example.com today\n- [x] Already done"
    });
    const { page, errors } = await openDesk(browser, base, { hash: "desk-files" });
    const open = (p) => p.evaluate(async (id) => (await import("/js/desk-files.js")).openDeskFileById(id), note.id);
    await open(page);
    await waitFor(page, () => document.querySelector(".desk-files-tiptap li"));
    await page.focus(".desk-files-tiptap");
    // Make cards shows only while there is a selection
    assert.equal(await page.$eval('[data-rich-cmd="makeCards"]', (b) => b.hidden), true);
    const selectAll = async () => {
        await page.focus(".desk-files-tiptap");
        await page.keyboard.down("Control");
        await page.keyboard.press("a");
        await page.keyboard.up("Control");
    };
    await selectAll();
    await page.click('[data-rich-cmd="makeCards"]');
    assert.equal(await waitFor(page, () => document.querySelectorAll('.desk-files-tiptap a[href^="card:"]').length), 2);
    // Pressing it again makes no duplicates: those lines already link to cards
    await selectAll();
    await page.click('[data-rich-cmd="makeCards"]');
    await sleep(300);
    const { cards } = await http.get("/board-sync");
    const mine = cards.filter((c) => /^(Send the deck|Check https:\/\/ci\.example\.com today)$/.test(c.title));
    assert.equal(mine.length, 2);
    await waitFor(page, () => document.getElementById("deskFilesSaveState").textContent === "Saved", null, { timeout: 15000 });
    const { body, updatedAt } = await http.get(`/desk-files/${note.id}`);
    const deck = mine.find((c) => c.title === "Send the deck").id;
    assert.ok(body.includes(`[Send the deck](card:${deck})`), body);
    assert.ok(body.includes("https://ci.example.com"), body);

    await http.post("/move", { id: deck, title: "Send the deck", newStatus: "Done" });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const struck = await waitFor(
        page,
        (id) =>
            getComputedStyle(document.querySelector(`.desk-files-tiptap a[href="card:${id}"]`)).textDecorationLine ===
            "line-through",
        deck
    );
    assert.ok(struck);
    assert.equal(await page.$eval("#deskFilesSaveState", (e) => e.textContent), "Saved");
    assert.equal((await http.get(`/desk-files/${note.id}`)).updatedAt, updatedAt);
    assert.deepEqual(errors, []);
    await page.close();
});

test("the page's security policy blocks nothing the app needs", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base);
    const blocked = [];
    page.on("console", (m) => /Content Security Policy/i.test(m.text()) && blocked.push(m.text()));
    await page.reload({ waitUntil: "networkidle0" });
    for (const hash of ["desk-files", "calendar", "review", "music", "link-library", "people", "focus-timer", "board"]) {
        await page.evaluate((h) => (window.location.hash = h), hash);
        await sleep(250);
    }
    assert.deepEqual(blocked, []);
    assert.deepEqual(errors, []);
    await page.close();
});

test("settings: set a password, sign out, sign back in", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const own = await startServer();
    t.after(own.stop);
    const { page, errors } = await openDesk(browser, own.base);
    await page.click("#profileBtn");
    await page.click("#settingsTab-data");
    assert.equal(await page.$eval("#deskSignOut", (el) => el.offsetParent), null, "no Sign out without a password");
    await page.type("#deskPasswordNext", "correct horse");
    await page.click("#deskPasswordSave");
    await waitFor(page, () => !document.getElementById("deskSignOut").hidden);
    await Promise.all([page.waitForNavigation(), page.click("#deskSignOut")]);
    assert.equal(new URL(page.url()).pathname, "/login");
    await page.type("#password", "correct horse");
    await Promise.all([page.waitForNavigation(), page.click(".login-card button")]);
    assert.equal(new URL(page.url()).pathname, "/");
    assert.ok(await page.$("#boardWorkspace"));
    assert.deepEqual(errors, []);
    await page.close();
});

test("first run: setup saves the name and adds examples once; What's new lists this version", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const own = await startServer();
    t.after(own.stop);
    const context = await browser.createBrowserContext();
    t.after(() => context.close());
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(own.base, { waitUntil: "networkidle0" });
    assert.ok(await waitFor(page, () => document.getElementById("setupModal").classList.contains("open")));
    await page.type("#setupName", "Sam");
    await page.click("#setupSample");
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click("#setupForm .save-btn")]);
    assert.equal(await page.$eval("#deskTitle", (el) => el.textContent), "Sam's Desk");
    assert.equal(await page.$$eval(".board .card", (c) => c.length), 8);
    assert.equal(await page.$eval("#setupModal", (m) => m.classList.contains("open")), false);
    assert.equal((await fetch(own.base + "/setup/sample", { method: "POST" })).status, 409, "never added to a desk in use");
    await page.evaluate(() => document.getElementById("whatsNewBtn").click());
    const { version } = require("../package.json");
    assert.ok(await waitFor(page, (v) => document.querySelector("#whatsNewBody h4")?.textContent.startsWith(v), version));
    assert.deepEqual(errors, []);
});

test("music: the tags dialog saves tags on a track and adds them to the saved list", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base, { hash: "music" });
    const id = await page.evaluate(async () => {
        const data = await (await fetch("/music")).json();
        const tracks = data.tracks || data;
        const { openMusicTagsModal } = await import("/js/music-tags.js");
        await openMusicTagsModal(tracks[0].id);
        return tracks[0].id;
    });
    await page.$eval("#musicTagsModalInput", (el) => (el.value = ""));
    await page.type("#musicTagsModalInput", "focus, Focus, calm");
    await page.click("#musicTagsModalSave");
    assert.ok(await waitFor(page, () => !document.getElementById("musicTagsModal").classList.contains("open")));
    const saved = await page.evaluate(async (i) => {
        const data = await (await fetch("/music")).json();
        const tracks = data.tracks || data;
        return [tracks.find((x) => x.id === i).tags, (await (await fetch("/music/tag-catalog")).json()).tags];
    }, id);
    assert.equal(saved[0], "focus, calm");
    assert.deepEqual([...saved[1]].sort(), ["calm", "focus"]);
    assert.deepEqual(errors, []);
    await page.close();
});

test("review: activity is a day-grouped list that filters", async (t) => {
    if (skipReason) return t.skip(skipReason);
    await http.post("/activity-log", { action: "Moved card", cardTitle: "Feed card", details: "to Doing" });
    await http.post("/activity-log", { action: "Deleted card", cardTitle: "Other feed card" });
    const { page, errors } = await openDesk(browser, base, { hash: "history/activity", width: 2560, height: 1440 });
    assert.ok(await waitFor(page, () => document.querySelector(".activity-feed-row")));
    assert.match(await page.$eval(".activity-feed-date", (el) => el.textContent), /^Today/);
    await page.click('[data-activity-filter="moved"]');
    const rows = await page.$$eval(".activity-feed-row", (r) =>
        r.map((x) => [x.dataset.category, x.innerText.replace(/\s+/g, " ")])
    );
    assert.ok(rows.every(([c]) => c === "moved"));
    assert.ok(rows.some(([, text]) => /Feed card Moved to Doing/.test(text)));
    const gap = await page.$eval("#historyActivityFeed", (el) => window.innerHeight - el.getBoundingClientRect().bottom);
    assert.ok(gap >= 0 && gap < 40, `the list reaches the bottom of the window (gap ${gap})`);
    assert.deepEqual(errors, []);
    await page.close();
});

test("layout: titles line up on every page and tall windows are filled", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base, { hash: "board", width: 2560, height: 1440 });
    const bottomGap = (sel) => page.$eval(sel, (el) => innerHeight - el.getBoundingClientRect().bottom);
    // A column reaches the bottom of a tall window; one with more cards than fit runs past it (the board scrolls).
    const gap = await bottomGap('.column[data-kind="todo"]');
    assert.ok(gap <= 24, `columns reach the bottom (gap ${gap})`);
    const spots = [];
    for (const hash of ["board", "review/today", "calendar", "desk-files", "link-library", "people", "focus-timer"]) {
        await page.goto(`${base}/#${hash}`);
        await page.reload({ waitUntil: "networkidle0" });
        if (hash === "review/today") {
            await waitFor(page, () => document.querySelector(".day-plan-hour"));
            const planGap = await bottomGap("#dayPlanSection");
            assert.ok(planGap >= 0 && planGap <= 24, `the day plan reaches the bottom (gap ${planGap})`);
        }
        spots.push(
            await page.evaluate(() => {
                const titles = [...document.querySelectorAll(".page-head h2, .calendar-range-label")];
                const r = titles.find((el) => el.offsetParent).getBoundingClientRect();
                return { x: r.left, y: r.top + r.height / 2 };
            })
        );
    }
    assert.equal(new Set(spots.map((s) => s.x)).size, 1, JSON.stringify(spots));
    assert.ok(Math.max(...spots.map((s) => s.y)) - Math.min(...spots.map((s) => s.y)) <= 3, JSON.stringify(spots));
    assert.deepEqual(errors, []);
    await page.close();
});

test("links: a grid of cards on wide screens, a list when you choose it, no sideways overflow on phones", async (t) => {
    if (skipReason) return t.skip(skipReason);
    for (const title of ["Grid one", "Grid two"]) {
        await http.post("/saved-links/create", { title, url: "http://127.0.0.1:9/" });
    }
    const { page, errors } = await openDesk(browser, base, { hash: "link-library", width: 2560, height: 1440 });
    const tops = () =>
        page.$$eval(".link-library-link-row", (rows) => rows.slice(0, 2).map((r) => r.getBoundingClientRect().top));
    assert.ok(await waitFor(page, () => document.querySelectorAll(".link-library-link-row").length >= 2));
    let [a, b] = await tops();
    assert.equal(a, b, "cards sit side by side");
    const ids = () => page.$$eval(".link-library-link-row", (rows) => rows.map((r) => Number(r.dataset.linkId)));
    const before = await ids();
    const spot = (i, sel, fx) =>
        page.evaluate(
            (n, s, f) => {
                const row = document.querySelectorAll(".link-library-link-row")[n];
                const r = (s ? row.querySelector(s) : row).getBoundingClientRect();
                return { x: r.left + r.width * f, y: r.top + r.height / 2 };
            },
            i,
            sel,
            fx
        );
    const from = await spot(1, "[data-drag-handle]", 0.5);
    const to = await spot(0, null, 0.2);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    assert.ok(
        await waitFor(page, (id) => Number(document.querySelector(".link-library-link-row").dataset.linkId) === id, before[1])
    );
    assert.deepEqual((await ids()).slice(0, 2), [before[1], before[0]]);
    await page.click('[data-link-view="list"]');
    [a, b] = await tops();
    assert.ok(b > a, "rows stack in the list");
    await page.evaluate(() => localStorage.removeItem("kanban-link-library-view"));
    await page.setViewport({ width: 390, height: 844 });
    await page.reload({ waitUntil: "networkidle0" });
    assert.ok(await waitFor(page, () => document.querySelector(".link-library--cards .link-library-link-row")));
    assert.ok(await page.$eval(".link-library-main", (el) => el.scrollWidth <= el.clientWidth));
    assert.deepEqual(
        errors.filter((e) => !/ERR_|Failed to load/.test(String(e))),
        []
    );
    await page.close();
});

test("calendar: a card shows on its due date and opens from there", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const d = new Date();
    const due = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    await http.post("/create", { title: "Due on the calendar", status: "To Do", dueDate: due });
    const { page, errors } = await openDesk(browser, base, { hash: "calendar" });
    await page.click('[data-cal-filter="due"]');
    const sel = '.calendar-due-card[title="Due: Due on the calendar"]';
    assert.ok(await waitFor(page, (s) => document.querySelector(s), sel));
    await page.click(sel);
    assert.ok(await waitFor(page, () => document.getElementById("editModal").classList.contains("open")));
    assert.equal(await page.$eval("#editCardTitle", (i) => i.value), "Due on the calendar");
    assert.deepEqual(errors, []);
    await page.close();
});

test("notebook: an open note is a bordered page that uses a wide screen", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const note = await http.post("/desk-files/create", { title: "Wide page", body: "Some text", folder: "" });
    const { page, errors } = await openDesk(browser, base, { hash: "desk-files", width: 2560, height: 1440 });
    await page.evaluate(async (id) => (await import("/js/desk-files.js")).openDeskFileById(id), note.id);
    await waitFor(page, () => document.querySelector(".desk-files-tiptap"));
    const r = await page.evaluate(() => {
        const sheet = document.getElementById("deskFilesEditorColumn");
        return {
            border: getComputedStyle(sheet).borderLeftWidth,
            sheet: sheet.getBoundingClientRect().width,
            text: document.querySelector(".desk-files-tiptap").getBoundingClientRect().width
        };
    });
    assert.equal(r.border, "1px");
    assert.ok(r.sheet >= 1200, `page is ${r.sheet}px wide`);
    assert.ok(r.text > r.sheet - 60, `text area (${r.text}px) fills the page`);
    assert.deepEqual(errors, []);
    await page.close();
});

test("edit card: options, checklist and column save together", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { card } = await http.post("/create", {
        title: "Panel card",
        status: "To Do",
        labels: "Mystery",
        subtasksAsStored: "1:Call at 3:00|0:Second"
    });
    const stored = async () => (await http.get("/board-sync")).cards.find((c) => String(c.id) === String(card.ID));
    const { page, errors } = await openDesk(browser, base);
    const open = async () => {
        // A card whose column changed glides to its new place; click it once it has landed
        await waitFor(
            page,
            () => !document.getAnimations().some((a) => a.playState === "running" && a.effect?.target?.closest?.(".card"))
        );
        await page.click(`${cardSel("Panel card")} .card-title-text`);
        await waitFor(page, () => document.getElementById("editModal").classList.contains("open"));
    };
    const pick = async (prop, text) => {
        await page.click(`#editForm [data-prop="${prop}"] .card-prop-btn`);
        await page.evaluate(
            (p, x) =>
                [...document.querySelectorAll(`#editForm [data-prop="${p}"] .card-prop-option, #editForm .label-chip`)]
                    .find((b) => b.textContent.startsWith(x) && b.getClientRects().length)
                    .click(),
            prop,
            text
        );
    };
    await open();

    // Escape closes the picker, not the dialog
    await page.click('#editForm [data-prop="dueDate"] .card-prop-btn');
    await page.keyboard.press("Escape");
    assert.deepEqual(
        await page.evaluate(() => [
            document.getElementById("editModal").classList.contains("open"),
            document.getElementById("editProp-dueDate").hidden
        ]),
        [true, true]
    );

    await pick("priority", "High");
    await pick("dueDate", "Tomorrow");
    await pick("labels", "Backend");
    await pick("status", "Doing");
    // Reword the ticked item, add one after it, move that one down
    await page.click("#editForm .card-checklist-item:first-child .card-checklist-text");
    await page.keyboard.press("End");
    await page.keyboard.type("pm");
    await page.keyboard.press("Enter");
    await page.keyboard.type("New one");
    await page.keyboard.down("Alt");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.up("Alt");
    await page.click("#editForm .save-btn");
    assert.equal(
        await waitFor(
            page,
            (s) => document.querySelector(s)?.closest(".cards").dataset.status === "Doing",
            cardSel("Panel card")
        ),
        true
    );
    const d = new Date();
    d.setDate(d.getDate() + 1);
    const tomorrow = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const ds = await page.$eval(cardSel("Panel card"), (c) => ({ ...c.dataset }));
    assert.equal(ds.priority, "High");
    assert.equal(ds.dueDate, tomorrow);
    assert.equal(ds.labels, "Mystery,Backend", "labels outside the palette are kept");
    assert.equal(ds.subtasks, "1:Call at 3:00pm|0:Second|0:New one");
    assert.equal((await stored()).status, "Doing");

    // An untouched checklist isn't written back over a tick made elsewhere
    await open();
    await http.post("/subtask", { id: card.ID, subtaskIndex: 0, completed: false });
    await http.post("/subtask", { id: card.ID, subtaskIndex: 1, completed: true });
    await page.click("#editForm .save-btn");
    assert.equal(
        await waitFor(
            page,
            (s) => document.querySelector(s).dataset.subtasks === "0:Call at 3:00pm|1:Second|0:New one",
            cardSel("Panel card")
        ),
        true
    );
    assert.deepEqual(errors, []);
    await page.close();
});

test("new card: column, checklist paste, and a clean form next time", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base, { width: 2560, height: 1440 });
    await page.keyboard.press("n");
    await waitFor(page, () => document.activeElement?.id === "addCardTitle");
    await page.keyboard.type("Made in the panel");
    await page.click('#addForm [data-prop="status"] .card-prop-btn');
    await page.click('#addForm [data-option="Doing"]');
    await page.click("#addForm .card-checklist-add");
    await page.evaluate(() => {
        const data = new DataTransfer();
        data.setData("text", "one\ntwo\nthree");
        document.activeElement.dispatchEvent(
            new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
        );
    });
    const layout = await page.evaluate(() => ({
        width: document.querySelector("#addModal .modal").getBoundingClientRect().width,
        beside:
            document.querySelector("#addForm .card-props").getBoundingClientRect().left >=
            document.querySelector("#addForm .card-form-content").getBoundingClientRect().right
    }));
    assert.deepEqual(layout, { width: 1080, beside: true });
    await page.click("#addForm .save-btn");
    const made = await waitFor(
        page,
        (s) => {
            const c = document.querySelector(s);
            return c && [c.closest(".cards").dataset.status, c.dataset.subtasks];
        },
        cardSel("Made in the panel")
    );
    assert.deepEqual(made, ["Doing", "0:one|0:two|0:three"]);
    assert.deepEqual(
        await page.evaluate(() => {
            const f = document.getElementById("addForm").elements;
            return [f.title.value, f.status.value, f.priority.value, f.subtasks.value];
        }),
        ["", "To Do", "Medium", ""]
    );
    assert.deepEqual(errors, []);
    await page.close();
});

test("snooze: choosing a day snoozes the card at once; Don't snooze clears it", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { card } = await http.post("/create", { title: "Sleepy card", status: "To Do" });
    const stored = async () =>
        (await http.get("/board-sync?full=1")).cards.find((c) => String(c.id) === String(card.ID)).row.SnoozeUntil;
    const { page, errors } = await openDesk(browser, base);
    const choose = async (text) => {
        await page.evaluate(async (title) => {
            const { openSnoozeModal } = await import("/js/snooze.js");
            openSnoozeModal(document.querySelector(`.card[data-title="${title}"]`));
        }, "Sleepy card");
        await page.evaluate((x) => {
            [...document.querySelectorAll("#snoozeOptions [data-option]")].find((b) => b.textContent.startsWith(x)).click();
        }, text);
        assert.ok(await waitFor(page, () => !document.getElementById("snoozeModal").classList.contains("open")));
    };
    await choose("Tomorrow");
    assert.match(await stored(), /^\d{4}-\d{2}-\d{2}$/);
    const covered = await page.evaluate(() => {
        const bottom = document.getElementById("snoozedBanner").getBoundingClientRect().bottom;
        return !bottom || bottom > document.getElementById("boardToolbar").getBoundingClientRect().top;
    });
    assert.equal(covered, false, "the snoozed notice sits above the board's header");
    await page.click('[data-dismiss-banner="snoozed"]');
    assert.equal(await page.$eval("#snoozedBanner", (b) => b.getClientRects().length), 0);
    await choose("Don't snooze");
    assert.equal(await stored(), "");
    assert.deepEqual(errors, []);
    await page.close();
});

test("add link: the title comes from the address until you type your own", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base, { hash: "link-library" });
    await page.click("#linkLibraryAddBtn");
    const title = () => page.$eval("#linkLibraryEditTitle", (i) => i.value);
    await page.type("#linkLibraryEditUrl", "docs.example.com/guides/release-plan");
    assert.equal(await title(), "Release plan");
    await page.$eval("#linkLibraryEditTitle", (i) => i.select());
    await page.type("#linkLibraryEditTitle", "My plan");
    await page.type("#linkLibraryEditUrl", "-two");
    assert.equal(await title(), "My plan");
    assert.deepEqual(errors, []);
    await page.close();
});

test("help tabs show one panel and follow the arrow keys", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base);
    const shown = () => page.$$eval('[id^="helpPanel-"]', (els) => els.filter((e) => e.getClientRects().length).map((e) => e.id));
    await page.keyboard.press("?");
    assert.deepEqual(await shown(), ["helpPanel-keys"]);
    await page.click("#helpTab-howto");
    assert.deepEqual(await shown(), ["helpPanel-howto"]);
    await page.keyboard.press("ArrowRight");
    assert.deepEqual(await shown(), ["helpPanel-cards"]);
    assert.deepEqual(errors, []);
    await page.close();
});

test("add event: Team member shows only for PTO", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base, { hash: "calendar" });
    await page.click("#calendarAddEventBtn");
    const visible = () => page.$eval("#calendarPersonField", (f) => f.getClientRects().length > 0);
    assert.equal(await visible(), false);
    await page.click("#calendarEventTypeTrigger");
    await page.click('#calendarEventTypeMenu [data-value="pto"]');
    assert.equal(await visible(), true);
    assert.deepEqual(errors, []);
    await page.close();
});

test("focus timer: ticking the pinned card's checklist saves it", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { card } = await http.post("/create", {
        title: "Deep work",
        status: "Doing",
        subtasksAsStored: "0:First step|0:Second step"
    });
    const { page, errors } = await openDesk(browser, base);
    await page.evaluate(async () => (await import("/js/focus-timer-workspace.js")).openFocusTimerForCard("Deep work"));
    await waitFor(page, () => document.querySelectorAll("#focusTimerChecklist input").length === 2);
    await page.click("#focusTimerChecklist li:nth-child(2) input");
    let subtasks = "";
    for (let i = 0; i < 20 && !subtasks.includes("1:"); i++) {
        await sleep(100);
        subtasks = (await http.get("/board-sync?full=1")).cards.find((c) => String(c.id) === String(card.ID)).row.Subtasks;
    }
    assert.equal(subtasks, "0:First step|1:Second step");
    assert.deepEqual(errors, []);
    await page.close();
});

test("review: the header button matches the tab; phones list the archive without overflow", async (t) => {
    if (skipReason) return t.skip(skipReason);
    await http.post("/create", { title: "Old card with a fairly long title to wrap", status: "To Do", labels: "Backend" });
    await http.post("/move", { title: "Old card with a fairly long title to wrap", newStatus: "Archive" });
    const buttons = (page) =>
        page.$$eval("[data-review-action]", (els) => els.filter((e) => e.getClientRects().length).map((e) => e.id));
    for (const [hash, expected] of [
        ["review/today", ["standupCopy"]],
        ["review/week", ["reviewPrint", "reviewExport"]],
        ["history/archive", []]
    ]) {
        const { page, errors } = await openDesk(browser, base, { hash, width: 390, height: 844 });
        assert.deepEqual(await buttons(page), expected, hash);
        if (hash === "history/archive") {
            assert.ok(await waitFor(page, () => document.querySelectorAll(".history-archive-row").length));
            const fits = await page.$eval(".history-table-wrap", (w) => w.scrollWidth <= w.clientWidth);
            assert.ok(fits, "no sideways scrolling");
        }
        assert.deepEqual(errors, []);
        await page.close();
    }
});

test("settings: search looks through every tab; moved settings are where they belong", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { page, errors } = await openDesk(browser, base);
    await page.click("#profileBtn");
    await page.click("#settingsTab-general");
    assert.deepEqual(
        await page.evaluate(() =>
            ["wipLimitDoing", "autoArchiveDoneDays", "toggleThemeMoments", "toggleWeeklyCsvExport"].map(
                (id) => document.getElementById(id).closest("[data-settings-panel]").dataset.settingsPanel
            )
        ),
        ["board", "board", "general", "data"]
    );
    const shown = () =>
        page.$$eval("#profileModal .profile-settings-section", (els) =>
            els.filter((e) => e.getClientRects().length).map((e) => e.querySelector("summary").textContent.trim())
        );
    const general = await shown();
    await page.type("#settingsSearch", "auto-archive");
    assert.deepEqual(await shown(), ["Columns"]);
    const inView = await page.evaluate(() => {
        const hit = document.querySelector('label[for="autoArchiveDoneDays"]').getBoundingClientRect();
        const body = document.querySelector(".profile-settings-body").getBoundingClientRect();
        return hit.top >= body.top && hit.bottom <= body.bottom;
    });
    assert.ok(inView, "the matching setting is scrolled into view");
    await page.keyboard.press("Escape");
    assert.deepEqual(await shown(), general, "Esc clears the search first");
    assert.ok(await page.$eval("#profileModal", (m) => m.classList.contains("open")));
    await page.type("#settingsSearch", "zzzz");
    assert.deepEqual(await shown(), []);
    assert.equal(await page.$eval("#settingsSearchNone", (n) => n.hidden), false);
    await page.click("#settingsTab-general");
    assert.deepEqual(await shown(), general);
    assert.deepEqual(errors, []);
    await page.close();
});

test("settings: link shortcuts and feeds save from rows; unfinished rows say why and wipe nothing", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const own = await startServer();
    t.after(own.stop);
    const ownHttp = api(own.base);
    await ownHttp.post("/profile", {
        ...(await ownHttp.get("/profile")),
        calendarFeeds: [{ name: "Work", url: "http://127.0.0.1:9/work.ics" }]
    });
    const before = await ownHttp.get("/profile");
    const { page, errors } = await openDesk(browser, own.base);
    const saved = async (check) => {
        let p;
        for (let i = 0; i < 40; i++) {
            p = await ownHttp.get("/profile");
            if (check(p)) return p;
            await sleep(100);
        }
        return p;
    };
    const fill = async (list, field, text) => {
        await page.$eval(`#${list} li:last-child [data-field="${field}"]`, (i) => i.select());
        await page.type(`#${list} li:last-child [data-field="${field}"]`, text);
    };
    await page.click("#profileBtn");
    await page.click("#settingsTab-calendar");
    await page.click("#addLinkRuleBtn");
    await fill("linkRulesEditor", "name", "Tracker");
    await fill("linkRulesEditor", "host", "https://tracker.example/");
    await fill("linkRulesEditor", "pattern", "/t/(");
    await page.focus("#addLinkRuleBtn");
    assert.match(await page.$eval("#linkRulesEditor li:last-child .settings-row-problem", (p) => p.textContent), /pattern/);
    await fill("linkRulesEditor", "pattern", "/(a | b)/(\\d+)");
    let p = await saved((x) => x.linkRules.length === 4);
    assert.deepEqual(p.linkRules.slice(0, 3), before.linkRules, "the other shortcuts are unchanged");
    assert.deepEqual(p.linkRules[3], {
        name: "Tracker",
        host: "tracker.example",
        pattern: "/(a | b)/(\\d+)",
        label: "{1}",
        upper: false
    });
    await page.click("#addCalendarFeedBtn");
    await fill("calendarFeedsEditor", "name", "Half typed");
    await page.focus("#addCalendarFeedBtn");
    await sleep(1200);
    assert.deepEqual((await ownHttp.get("/profile")).calendarFeeds, before.calendarFeeds);
    for (let i = 0; i < 4; i++) await page.click("#linkRulesEditor .settings-row-remove");
    p = await saved((x) => !x.linkRules.length);
    assert.deepEqual(p.linkRules, [], "removing every shortcut leaves none");
    await page.click("#restoreLinkRulesBtn");
    p = await saved((x) => x.linkRules.length === 3);
    assert.deepEqual(p.linkRules, before.linkRules);
    assert.deepEqual(errors, []);
    await page.close();
});

test("notebook folders: one-line notes; Delete replaces the date on hover and the open note is marked", async (t) => {
    if (skipReason) return t.skip(skipReason);
    await http.post("/desk-files/create", {
        title: "A note title long enough to be cut off in the list of notes",
        body: "x",
        folder: "Tree"
    });
    const { page, errors } = await openDesk(browser, base, { hash: "desk-files" });
    await waitFor(page, () => Boolean(document.querySelector('[data-folder-key="Tree"]')));
    const row = '.desk-files-folder-block:has([data-folder-key="Tree"]) .desk-files-list-item-wrap';
    const look = () =>
        page.$eval(row, (w) => ({
            height: w.getBoundingClientRect().height,
            titleHeight: w.querySelector(".desk-files-list-title").getBoundingClientRect().height,
            del: getComputedStyle(w.querySelector(".desk-files-list-delete")).opacity,
            date: getComputedStyle(w.querySelector(".desk-files-list-date")).visibility
        }));
    await page.mouse.move(800, 10);
    const idle = await look();
    // The title is cut off on one line; a line of the note's text sits under it
    assert.ok(idle.titleHeight < 24, `title on one line (${idle.titleHeight}px)`);
    assert.ok(idle.height < 52, `title and preview only (${idle.height}px)`);
    assert.deepEqual([idle.del, idle.date], ["0", "visible"]);
    await page.hover(row);
    const hover = await look();
    assert.deepEqual([hover.del, hover.date], ["1", "hidden"]);
    await page.click(`${row} .desk-files-list-item`);
    assert.ok(await waitFor(page, () => Boolean(document.querySelector('.desk-files-list-item[aria-current="true"]'))));
    assert.deepEqual(errors, []);
    await page.close();
});

test("notebook folders: drag a note to a folder and to Unfiled, undo, and rename in place", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const own = await startServer();
    t.after(own.stop);
    const ownHttp = api(own.base);
    for (const n of await ownHttp.get("/desk-files")) await ownHttp.post("/desk-files/update", { id: n.id, folder: "Alpha" });
    const note = await ownHttp.post("/desk-files/create", { title: "Mover", body: "text", folder: "Alpha" });
    await ownHttp.post("/desk-files/create", { title: "Stayer", body: "x", folder: "Beta" });
    const folder = async () => (await ownHttp.get(`/desk-files/${note.id}`)).folder;
    const eventually = async (want) => {
        for (let i = 0; i < 30 && (await folder()) !== want; i++) await sleep(100);
        assert.equal(await folder(), want);
    };
    const { page, errors } = await openDesk(browser, own.base, { hash: "desk-files" });
    const item = `.desk-files-list-item[data-id="${note.id}"]`;
    await waitFor(page, (s) => Boolean(document.querySelector(s)), item);
    await page.click(item);
    await waitFor(page, () => document.getElementById("deskFilesTitleInput").value === "Mover");
    const centre = (sel) =>
        page.$eval(sel, (el) => {
            const r = el.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });
    const drag = async (key) => {
        const from = await centre(item);
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + 8, from.y + 8, { steps: 3 });
        await sleep(100);
        const to = await centre(`[data-folder-key="${key}"]`);
        await page.mouse.move(to.x, to.y, { steps: 5 });
        await sleep(100);
        await page.mouse.move(to.x + 3, to.y + 2, { steps: 2 }); // real browsers repeat dragover while you hover
        await sleep(100);
        await page.mouse.up();
    };
    await drag("Beta");
    await eventually("Beta");
    assert.equal(await page.$eval("#deskFilesFolderInput", (i) => i.value), "Beta", "the open note follows");
    await page.click(".toast-action-btn");
    await eventually("Alpha");
    await waitFor(page, (s) => document.querySelector(s).closest("section").textContent.includes("Alpha"), item);
    await drag("__unfiled__");
    await eventually("");
    await waitFor(page, (s) => document.querySelector(s).closest("section").textContent.includes("Unfiled"), item);
    await drag("Beta");
    await eventually("Beta");

    const beta = '[data-folder-key="Beta"]';
    await page.hover(beta);
    await page.click(`.desk-files-folder-head:has(${beta}) .desk-files-folder-rename-btn`);
    await page.keyboard.type("Nope");
    await page.keyboard.press("Escape");
    assert.ok(await page.$(beta), "Esc keeps the old name");
    await page.focus(beta);
    await page.keyboard.press("F2");
    await page.keyboard.type("Gamma");
    await page.keyboard.press("Enter");
    assert.ok(await waitFor(page, () => Boolean(document.querySelector('[data-folder-key="Gamma"]'))));
    await eventually("Gamma");
    // The open note keeps the new name when it next saves
    await page.focus("#deskFilesTitleInput");
    await page.keyboard.type("!");
    for (let i = 0; i < 50 && !(await ownHttp.get(`/desk-files/${note.id}`)).title.includes("!"); i++) await sleep(100);
    const saved = await ownHttp.get(`/desk-files/${note.id}`);
    assert.ok(saved.title.includes("!"));
    assert.equal(saved.folder, "Gamma");
    assert.deepEqual(errors, []);
    await page.close();
});

test("palette before typing: recent notes, actions with their keys and workspaces; cards only once you type", async (t) => {
    if (skipReason) return t.skip(skipReason);
    await http.post("/desk-files/create", { title: "Freshly edited", body: "x", folder: "Work" });
    const { page, errors } = await openDesk(browser, base);
    const groups = () =>
        page.$$eval("#commandPaletteList .command-palette-group", (gs) => [...new Set(gs.map((g) => g.textContent))]);
    await page.keyboard.down("Control");
    await page.keyboard.press("k");
    await page.keyboard.up("Control");
    await waitFor(page, () => document.querySelector("#commandPaletteList .command-palette-group")?.textContent === "Recent");
    const empty = await groups();
    assert.deepEqual(empty.slice(0, 3), ["Recent", "Actions", "Workspaces"]);
    assert.ok(!empty.includes("Cards") && !empty.includes("People"), empty.join());
    assert.equal(
        await page.$eval("#commandPaletteList .command-palette-item__label", (el) => el.textContent),
        "Freshly edited",
        "the note changed last comes first"
    );
    const keys = await page.$$eval("#commandPaletteList .command-palette-item__kbd", (ks) => ks.map((k) => k.textContent));
    assert.deepEqual(keys, ["N", "?"]);
    await page.type("#commandPaletteInput", "pairing");
    await waitFor(page, () =>
        [...document.querySelectorAll("#commandPaletteList .command-palette-group")].some((g) => g.textContent === "Cards")
    );
    await page.keyboard.press("Escape");

    // Review → This week: empty sections fold into one "Nothing in …" line per column
    await page.evaluate(async () => (await import("/js/review-workspace.js")).openReviewWorkspace("week"));
    await waitFor(page, () => !!document.querySelector("#reviewViewWeek .review-all-clear"));
    const shownEmpty = await page.$$eval(
        "#reviewViewWeek .review-section:not(.review-section--folded)",
        (ss) =>
            ss
                .filter((s) => !s.matches(".review-section--completed, .review-section--next"))
                .filter((s) => {
                    const lists = [...s.querySelectorAll("ul.productivity-item-list:not([hidden])")];
                    return (
                        lists.length &&
                        lists.every((ul) => [...ul.children].every((li) => li.classList.contains("productivity-empty")))
                    );
                }).length
    );
    assert.equal(shownEmpty, 0);
    assert.match(await page.$eval("#reviewViewWeek .review-all-clear", (el) => el.textContent), /^\s*Nothing in \S/);
    assert.deepEqual(errors, []);
    await page.close();
});

test("board: cards a note links to show a mark; templates start new notes; cards move with small arrows", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const { card } = await http.post("/create", { title: "Linked from a note", status: "To Do" });
    await http.post("/desk-files/create", { title: "Mentions it", body: `See [the card](card:${card.ID})`, folder: "Work" });
    const { page, errors } = await openDesk(browser, base);
    const linked = cardSel("Linked from a note");
    assert.ok(await page.$(`${linked} .card-signal--mentions`), "the card shows that a note links to it");
    assert.equal(await page.$(`${cardSel("Pairing session")} .card-signal--mentions`), null);

    // Move arrows: icons on desktop; the worded labels are for phones
    await page.hover(linked);
    const arrows = await page.$eval(`${linked} .card-move-btns`, (el) => ({
        labels: [...el.querySelectorAll(".move-btn__label")].map((l) => getComputedStyle(l).display),
        width: Math.round(el.getBoundingClientRect().width)
    }));
    assert.deepEqual(arrows.labels, ["none", "none"]);
    assert.ok(arrows.width < 60, `arrows are small (${arrows.width}px)`);
    await page.click(`${linked} .move-btn[data-direction="next"]`);
    await waitFor(page, (sel) => document.querySelector(sel)?.closest(".column")?.dataset.column === "Doing", `${linked}`);
    assert.ok(await page.$(`${linked} .card-signal--mentions`), "the mark survives the move");

    // Templates from the arrow beside New note
    await page.goto(`${base}/#desk-files`, { waitUntil: "networkidle0" });
    await page.click("#deskFilesNewMenuBtn");
    await page.click('[data-note-template="meeting"]');
    await waitFor(page, () => /^Meeting — /.test(document.getElementById("deskFilesTitleInput")?.value || ""));
    await waitFor(page, () =>
        [...document.querySelectorAll(".desk-files-tiptap h2")].some((h) => h.textContent === "Action items")
    );
    assert.ok(await page.$(".desk-files-tiptap ul[data-type='taskList']"), "action items are a checklist");

    // A template's title left as it was ("Runbook — ") is saved without the dash
    await page.click("#deskFilesNewMenuBtn");
    await page.click('[data-note-template="runbook"]');
    await waitFor(page, () => document.getElementById("deskFilesTitleInput")?.value === "Runbook — ");
    const notes = await http.get("/desk-files");
    assert.ok(
        notes.some((n) => n.title === "Runbook"),
        "saved as Runbook"
    );
    assert.ok(!notes.some((n) => /—\s*$/.test(n.title)));

    // Review: next week's focus list doesn't draw a line until cards are chosen
    await page.goto(`${base}/#review/week`, { waitUntil: "networkidle0" });
    await waitFor(page, () => !!document.querySelector("#reviewNextFocus"));
    assert.equal(await page.$eval("#reviewNextFocus", (el) => el.hidden && getComputedStyle(el).display), "none");
    assert.deepEqual(errors, []);
    await page.close();
});
