// Notebook folders: paths make subfolders ("Projects/Wi-Fi"), empty folders are kept, and a folder menu
// makes, renames, moves and deletes them. Runs on its own temporary desk.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./support/start-server");
const { launchBrowser, openDesk, waitFor, sleep, api } = require("./support/browser");
const { normFolderPath, reparent, withAncestors } = require("../server/lib/note-folders");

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

/** POST that returns { status, body } instead of throwing on 4xx. */
async function post(path, body) {
    const res = await fetch(srv.base + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: srv.base },
        body: JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
}
const folders = async () => (await http.get("/desk-files/folders")).folders;
const folderOf = async (id) => (await http.get(`/desk-files/${id}`)).folder;

test("paths: tidied, moved with their folder, and listed with the folders they sit in", () => {
    assert.equal(normFolderPath(" Projects / Wi-Fi/ "), "Projects/Wi-Fi");
    assert.equal(normFolderPath("a/b/c/d/e/f"), "a/b/c/d/e", "five levels at most");
    assert.equal(reparent("Projects/Wi-Fi/Survey", "Projects", "Work"), "Work/Wi-Fi/Survey");
    assert.equal(reparent("Projects2", "Projects", "Work"), "Projects2", "a name that only starts the same is left alone");
    assert.deepEqual(withAncestors(["b/c", "a"]), ["a", "b", "b/c"]);
});

test("api: empty folders are kept; renaming or moving a folder takes its notes and subfolders; deleting moves them up", async () => {
    const note = await http.post("/desk-files/create", { title: "Survey", body: "x", folder: "Projects / Wi-Fi" });
    assert.equal(await folderOf(note.id), "Projects/Wi-Fi");
    assert.equal((await post("/desk-files/folders/create", { path: "Projects/Archive" })).status, 200);
    assert.deepEqual(await folders(), ["Projects", "Projects/Archive", "Projects/Wi-Fi"]);

    assert.equal(
        (await post("/desk-files/folders/create", { path: "projects/archive" })).status,
        409,
        "names are taken whatever the case"
    );
    assert.equal((await post("/desk-files/folders/create", { path: "Unfiled" })).status, 400);
    assert.equal(
        (await post("/desk-files/rename-folder", { from: "Projects", to: "Projects/Wi-Fi/Inner" })).status,
        400,
        "not inside itself"
    );

    assert.equal((await post("/desk-files/rename-folder", { from: "Projects", to: "Work" })).status, 200);
    assert.equal(await folderOf(note.id), "Work/Wi-Fi");
    assert.deepEqual(await folders(), ["Work", "Work/Archive", "Work/Wi-Fi"]);

    assert.equal((await post("/desk-files/rename-folder", { from: "Work/Wi-Fi", to: "Work/Archive/Wi-Fi" })).status, 200);
    assert.equal(await folderOf(note.id), "Work/Archive/Wi-Fi");

    const gone = await post("/desk-files/folders/delete", { path: "Work/Archive" });
    assert.deepEqual([gone.status, gone.body.parent], [200, "Work"]);
    assert.equal(await folderOf(note.id), "Work/Wi-Fi", "its subfolder moved up a level, notes and all");
    assert.deepEqual(await folders(), ["Work", "Work/Wi-Fi"]);

    // A folder stays when its last note moves out; it goes only when deleted
    await http.post("/desk-files/update", { id: note.id, folder: "" });
    assert.deepEqual(await folders(), ["Work", "Work/Wi-Fi"]);
    await post("/desk-files/folders/delete", { path: "Work" });
    assert.deepEqual(await folders(), ["Wi-Fi"], "a deleted top-level folder's subfolders become top-level");
    await post("/desk-files/folders/delete", { path: "Wi-Fi" });
    assert.deepEqual(await folders(), []);
});

test("notebook: New folder, a subfolder from the folder menu, a note made there, then Move to… and Delete", async (t) => {
    if (!browser) return t.skip("no browser");
    await http.post("/desk-files/create", { title: "Loose note", body: "x", folder: "" });
    const { page, errors } = await openDesk(browser, srv.base, { hash: "desk-files" });
    const toggle = (key) => `.desk-files-folder-toggle[data-folder-key="${key}"]`;
    const answer = async (text) => {
        await waitFor(page, () => document.getElementById("askDialogInput")?.offsetParent);
        await page.type("#askDialogInput", text);
        await page.click("#askDialogConfirm");
    };
    const menu = async (key, action) => {
        await page.click(`.desk-files-folder-head:has(${toggle(key)}) .desk-files-folder-menu-btn`);
        await page.click(`.desk-files-folder-menu.visible [data-folder-action="${action}"]`);
    };

    await page.click("#deskFilesNewFolderBtn");
    await answer("Clients");
    assert.ok(await waitFor(page, (s) => Boolean(document.querySelector(s)), toggle("Clients")), "an empty folder shows");
    assert.match(await page.$eval(`.desk-files-folder-block:has(${toggle("Clients")})`, (b) => b.textContent), /Empty/);

    await menu("Clients", "new-folder");
    await answer("Acme");
    assert.ok(await waitFor(page, (s) => Boolean(document.querySelector(s)), toggle("Clients/Acme")));
    assert.equal(
        await page.$eval(
            toggle("Clients/Acme"),
            (el) =>
                el
                    .closest(".desk-files-subfolder")
                    ?.parentElement.closest(".desk-files-folder-block")
                    .querySelector("[data-folder-key]").dataset.folderKey
        ),
        "Clients",
        "the subfolder sits inside its parent"
    );

    await menu("Clients/Acme", "new-note");
    await waitFor(page, () => /Clients › Acme/.test(document.getElementById("deskFilesNoteFolderDdValue")?.textContent || ""));
    const made = (await http.get("/desk-files")).find((n) => n.folder === "Clients/Acme");
    assert.ok(made, "the new note is filed in Acme");
    assert.equal(
        await page.$eval(toggle("Clients"), (el) => el.querySelector(".desk-files-folder-toggle-count").textContent),
        "1",
        "a folder counts the notes in its subfolders"
    );

    await menu("Clients/Acme", "move");
    await page.click('.desk-files-folder-menu.visible [data-folder-action="move-to"][data-target=""]');
    assert.ok(await waitFor(page, (s) => Boolean(document.querySelector(s)), toggle("Acme")), "moved to the top level");
    assert.equal(await folderOf(made.id), "Acme");

    await menu("Acme", "delete");
    await waitFor(page, () => document.getElementById("askDialogConfirm")?.offsetParent);
    assert.match(await page.$eval("#askDialogMessage", (m) => m.textContent), /1 note move to Unfiled/);
    await page.click("#askDialogConfirm");
    for (let i = 0; i < 30 && (await folderOf(made.id)) !== ""; i++) await sleep(100);
    assert.equal(await folderOf(made.id), "", "deleting a folder keeps its notes");
    assert.ok(await waitFor(page, (s) => !document.querySelector(s), toggle("Acme")));
    assert.deepEqual(errors, []);
    await page.close();
});

test("notebook: right-click a folder for its menu; rename in place keeps it in its parent", async (t) => {
    if (!browser) return t.skip("no browser");
    await post("/desk-files/folders/create", { path: "Outer/Inner" });
    const { page, errors } = await openDesk(browser, srv.base, { hash: "desk-files" });
    const inner = '.desk-files-folder-toggle[data-folder-key="Outer/Inner"]';
    await waitFor(page, (s) => Boolean(document.querySelector(s)), inner);
    await page.click(inner, { button: "right" });
    assert.ok(await waitFor(page, () => document.querySelector(".desk-files-folder-menu.visible")), "the menu opens");
    await page.click('.desk-files-folder-menu.visible [data-folder-action="rename"]');
    await waitFor(page, () => document.querySelector(".desk-files-folder-rename"));
    assert.equal(await page.$eval(".desk-files-folder-rename", (i) => i.value), "Inner", "only the name is edited");
    await page.keyboard.down("Control");
    await page.keyboard.press("a");
    await page.keyboard.up("Control");
    await page.keyboard.type("Middle");
    await page.keyboard.press("Enter");
    for (let i = 0; i < 30 && !(await folders()).includes("Outer/Middle"); i++) await sleep(100);
    assert.ok((await folders()).includes("Outer/Middle"));
    assert.deepEqual(errors, []);
    await page.close();
});
