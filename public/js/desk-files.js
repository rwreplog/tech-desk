import { escapeAttr, escapeHtml } from "./labels.js";
import { showToast, showToastWithAction, workspaceEmptyStateHtml, listLoadingSkeletonHtml } from "./ui.js";
import { askConfirm, askText } from "./ask-dialog.js";
import { initDropMenu } from "./drop-menu.js";
import { initNoteFolders, isFolderListBusy } from "./note-folders.js";
import { attachNoteLinkPicker, parseInternalHref } from "./note-links.js";
import { attachCardDoneMarks, makeCardsFromSelection } from "./note-cards.js";
import { attachImagePaste, insertImages } from "./note-images.js";
import { recordDeskFileDeleteUndo } from "./destructive-undo.js";
import { NOTE_TEMPLATES, buildNoteTemplate } from "./note-templates.js";

export const PRIMARY_VIEW_KEY = "kanban-primary-view";

function currentHash() {
    return (typeof location !== "undefined" && location.hash ? location.hash : "").replace(/^#/, "").trim().toLowerCase();
}

/**
 * Primary view named by the URL hash. Old links (#snippets, #scratchpad, #history, #standup…) land on the
 * workspace that absorbed them.
 * @returns {"board"|"desk-files"|"note-compare"|"music"|"link-library"|"calendar"|"review"|"people"|"focus-timer"|null}
 */
function primaryViewFromHash() {
    const h = currentHash();
    if (h === "desk-files" || h === "desk" || h === "notebook") return "desk-files";
    if (h === "snippets" || h === "snippet" || h === "scratch" || h === "scratchpad") return "desk-files";
    if (h === "music") return "music";
    if (h === "note-compare" || h === "compare") return "note-compare";
    if (h === "links" || h === "link-library" || h === "bookmarks") return "link-library";
    if (h === "calendar" || h === "pto") return "calendar";
    if (reviewTabFromHash()) return "review";
    if (h === "people" || h === "roster" || h === "team") return "people";
    if (h === "focus-timer" || h === "timer" || h === "pomodoro") return "focus-timer";
    if (h === "board") return "board";
    return null;
}

/** @returns {"today"|"week"|"history"|"exports"|null} */
export function reviewTabFromHash() {
    const h = currentHash();
    if (h === "review" || h === "review/today" || h === "standup" || h === "today") return "today";
    if (h === "review/week" || h === "weekly-review" || h === "week") return "week";
    if (h === "review/exports" || h === "exports") return "exports";
    if (h === "history" || h === "archive" || h === "activity" || h.startsWith("history/") || h === "review/history")
        return "history";
    return null;
}

/** @returns {"archive"|"activity"|null} */
export function historyTabFromHash() {
    const h = currentHash();
    if (h === "activity" || h === "history/activity") return "activity";
    if (h === "archive" || h === "history/archive") return "archive";
    return null;
}

function musicEnabledPref() {
    try {
        return localStorage.getItem("kanbanEnableMusic") !== "false";
    } catch {
        return true;
    }
}

/** Opens a primary view by name, loading its content. Unknown or disabled views fall back to the board. */
export function openPrimaryView(view) {
    switch (view) {
        case "desk-files":
            return void openDeskFiles();
        case "note-compare":
            return void import("./note-compare.js").then((m) => m.openNoteCompare());
        case "music":
            if (!musicEnabledPref()) return setPrimaryView("board");
            return void import("./music-player.js").then((m) => m.openMusicPlayer());
        case "link-library":
            return void import("./link-library.js").then((m) => m.openLinkLibrary());
        case "calendar":
            return void import("./calendar-workspace.js").then((m) => m.openCalendarWorkspace());
        case "review":
            return void import("./review-workspace.js").then((m) =>
                m.openReviewWorkspace(reviewTabFromHash() || undefined, { historyTab: historyTabFromHash() || undefined })
            );
        case "people":
            return void import("./people-workspace.js").then((m) => m.openPeopleWorkspace());
        case "focus-timer":
            return void import("./focus-timer-workspace.js").then((m) => m.openFocusTimerWorkspace());
        default:
            return setPrimaryView("board");
    }
}

function syncUrlHashForPrimaryView(view) {
    try {
        const base = `${location.pathname}${location.search}`;
        if (view === "board") {
            if (location.hash) history.replaceState(null, "", base);
        } else {
            const map = {
                "desk-files": "#desk-files",
                music: "#music",
                "note-compare": "#note-compare",
                "link-library": "#links",
                calendar: "#calendar",
                people: "#people",
                "focus-timer": "#focus-timer"
            };
            const next = map[view];
            // The review workspace keeps its own #review/<tab> hash in sync.
            if (next && location.hash !== next) history.replaceState(null, "", `${base}${next}`);
        }
    } catch {
        /* ignore */
    }
}
const AUTOSAVE_MS = 1600;
const RICH_FONT_SCALE_LS_KEY = "kanban-desk-rich-font-scale";
const RICH_FONT_SCALE_ALLOWED = new Set(["0.85", "1", "1.15", "1.3"]);
const EDITOR_ZOOM_LS_KEY = "kanban-desk-editor-zoom-pct";
const EDITOR_ZOOM_MIN = 80;
const EDITOR_ZOOM_MAX = 200;
const EDITOR_ZOOM_STEP = 10;

let boardWorkspace;
let deskWorkspace;
let listEl;
let searchEl;
const COLLAPSED_FOLDERS_LS_KEY = "kanban-desk-collapsed-folders";
/** Folder section keys (`__unfiled__` or folder name) the user closed; everything else is open. Remembered. */
let collapsedFolderKeys = new Set();
try {
    const saved = JSON.parse(localStorage.getItem(COLLAPSED_FOLDERS_LS_KEY) || "[]");
    if (Array.isArray(saved)) collapsedFolderKeys = new Set(saved);
} catch {
    /* ignore */
}
let folderInput;
let titleInput;
let bodyInput;
let deleteBtn;
let saveStateEl;
/** "Last saved … ago" next to the save chip */
let deskLastSavedEl;
/** @type {number | null} */
let deskLastSavedAt = null;
/** @type {ReturnType<typeof setInterval> | null} */
let deskLastSavedIntervalId = null;
let statsEl;
let pinBtn;
let closeNoteBtn;
let richRootEl;
/** @type {HTMLSelectElement | null} */
/** @type {null | { destroy: () => void; setMarkdown: (md: string) => void; insertMarkdown: (md: string) => void; insertText: (t: string) => void; focus: () => void; getEditor: () => import("@tiptap/core").Editor }} */
let richEditorHandle = null;
/** Unsubscribes rich toolbar listeners (must run before editor.destroy). */
let richToolbarCleanup = null;
let editorFrame;
let noteFolderDdRoot;
let noteFolderDdTrigger;
let noteFolderDdMenu;
let noteFolderDdValueEl;

let fileSummaries = [];
let currentId = null;
/** "sheet" while a spreadsheet note is open, else "note". */
let currentKind = "note";
let sheetHandle = null;
let dirty = false;
let pendingDeskDeleteId = null;
let autoSaveTimer = null;

function clearAutoSaveTimer() {
    if (autoSaveTimer) {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
    }
}

function normalizeSummary(s) {
    return {
        id: s.id,
        title: s.title || "",
        body: s.body != null ? String(s.body) : "",
        pinned: Boolean(s.pinned),
        folder: String(s.folder || "").trim(),
        kind: s.kind === "sheet" ? "sheet" : "note",
        createdAt: s.createdAt || "",
        updatedAt: s.updatedAt || ""
    };
}

function mergeSummaryFromData(data) {
    return normalizeSummary({
        id: data.id,
        title: data.title,
        body: data.body,
        pinned: data.pinned,
        folder: data.folder,
        kind: data.kind,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt
    });
}

function sortSummariesInPlace() {
    fileSummaries.sort((a, b) => {
        const pa = a.pinned ? 1 : 0;
        const pb = b.pinned ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
    });
}

function getDeskFileDeleteModal() {
    return document.getElementById("deskFileDeleteModal");
}

function closeDeskFileDeleteModal() {
    pendingDeskDeleteId = null;
    getDeskFileDeleteModal()?.classList.remove("open");
}

function openDeskFileDeleteModal(numId) {
    const summary = fileSummaries.find((x) => Number(x.id) === numId);
    const fromList = summary?.title?.trim() || "Untitled";
    const displayName = Number(numId) === Number(currentId) ? titleInput?.value?.trim() || fromList : fromList;

    const titleEl = document.getElementById("deskFileDeleteTitle");
    if (titleEl) titleEl.textContent = displayName;

    pendingDeskDeleteId = numId;
    const modal = getDeskFileDeleteModal();
    modal?.classList.add("open");
    if (typeof lucide !== "undefined" && modal) lucide.createIcons({ node: modal });
}

async function fetchDeskNoteSnapshotForUndo(numId) {
    const res = await fetch(`/desk-files/${numId}`, { cache: "no-store" });
    if (!res.ok) throw new Error();
    const j = await res.json();
    return {
        title: j.title != null ? String(j.title) : "Untitled",
        body: j.body != null ? String(j.body) : "",
        folder: j.folder != null ? String(j.folder).trim() : "",
        pinned: Boolean(j.pinned),
        meeting: j.meeting || null,
        kind: j.kind === "sheet" ? "sheet" : undefined
    };
}

/**
 * @param {number} numId
 * @param {{ silentSuccess?: boolean }} [opts]
 * @returns {Promise<boolean>} whether the server delete succeeded
 */
async function executeDeskFileDelete(numId, opts = {}) {
    const { silentSuccess = false } = opts;
    try {
        const res = await fetch("/desk-files/delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: numId })
        });
        if (!res.ok) throw new Error();

        const wasCurrent = Number(numId) === Number(currentId);
        fileSummaries = fileSummaries.filter((x) => Number(x.id) !== Number(numId));

        if (wasCurrent) {
            await clearDeskEditorSelection();
        }

        refreshDeskFolderMenus();
        renderList();
        syncEditorEnabled();
        if (!silentSuccess) showToast("File deleted", "success");
        return true;
    } catch {
        showToast("Could not delete", "error");
        return false;
    }
}

function normalizeRichFontScale(raw) {
    const s = raw != null ? String(raw).trim() : "";
    return RICH_FONT_SCALE_ALLOWED.has(s) ? s : "1";
}

function clampDeskEditorZoomPct(raw) {
    // Nothing saved yet (null / "") means the default, not Number("") === 0 clamped to the minimum
    if (raw == null || String(raw).trim() === "") return 100;
    const v = Math.round(Number(raw));
    if (!Number.isFinite(v)) return 100;
    return Math.min(EDITOR_ZOOM_MAX, Math.max(EDITOR_ZOOM_MIN, v));
}

let editorZoomPct = 100;

/** Next step up (1) or down (-1); in-between values saved by the old slider snap to a step. */
function stepDeskEditorZoom(dir) {
    const n = editorZoomPct / EDITOR_ZOOM_STEP;
    applyDeskEditorZoom((dir > 0 ? Math.floor(n) + 1 : Math.ceil(n) - 1) * EDITOR_ZOOM_STEP);
}

/** Zooms the note text only, so the toolbar and these buttons stay put. */
function applyDeskEditorZoom(pct) {
    const p = clampDeskEditorZoomPct(pct);
    editorFrame?.style.setProperty("--desk-editor-zoom", String(p / 100));
    const value = document.getElementById("deskFilesZoomValue");
    if (value) {
        value.textContent = `${p}%`;
        value.setAttribute("aria-label", `Zoom ${p}%, reset to 100%`);
    }
    // aria-disabled (not disabled) so keyboard focus isn't lost on reaching a limit
    document.getElementById("deskFilesZoomOut")?.setAttribute("aria-disabled", String(p <= EDITOR_ZOOM_MIN));
    document.getElementById("deskFilesZoomIn")?.setAttribute("aria-disabled", String(p >= EDITOR_ZOOM_MAX));
    editorZoomPct = p;
    try {
        localStorage.setItem(EDITOR_ZOOM_LS_KEY, String(p));
    } catch {
        /* ignore */
    }
}

function applyPinUI(pinned) {
    if (!pinBtn) return;
    pinBtn.classList.toggle("is-pinned", Boolean(pinned));
    pinBtn.setAttribute("aria-pressed", pinned ? "true" : "false");
    pinBtn.title = pinned ? "Unpin" : "Pin to top";
    pinBtn.setAttribute("aria-label", pinned ? "Unpin note" : "Pin note to top");
}

function updateDeskRichToolbarState(editor, toolbar) {
    if (!toolbar || !editor || !editor.view) return;
    const pairs = [
        ["bold", () => editor.isActive("bold")],
        ["italic", () => editor.isActive("italic")],
        ["strike", () => editor.isActive("strike")],
        ["code", () => editor.isActive("code")],
        ["h2", () => editor.isActive("heading", { level: 2 })],
        ["h3", () => editor.isActive("heading", { level: 3 })],
        ["bulletList", () => editor.isActive("bulletList")],
        ["orderedList", () => editor.isActive("orderedList")],
        ["taskList", () => editor.isActive("taskList")],
        ["link", () => editor.isActive("link")]
    ];
    for (const [cmd, active] of pairs) {
        const b = toolbar.querySelector(`[data-rich-cmd="${cmd}"]`);
        if (b) b.classList.toggle("is-active", active());
    }
    const tableTools = document.getElementById("deskFilesTableTools");
    if (tableTools) tableTools.hidden = !editor.isActive("table");
    // Make cards turns selected lines into cards, so it shows only while there is a selection
    const makeCards = toolbar.querySelector('[data-rich-cmd="makeCards"]');
    if (makeCards) makeCards.hidden = editor.state.selection.empty;
}

async function editNoteLink(editor) {
    const prev = editor.getAttributes("link").href;
    const url = await askText({
        title: prev ? "Edit link" : "Add link",
        message: prev ? "Leave it empty to remove the link." : "",
        label: "Address",
        value: prev || "https://",
        confirmLabel: "Save"
    });
    if (url === null || editor.isDestroyed) return;
    const href = url.trim();
    const chain = editor.chain().focus().extendMarkRange("link");
    if (href) chain.setLink({ href }).run();
    else chain.unsetLink().run();
}

function runDeskRichCmd(editor, cmd) {
    if (!editor || !editor.view) return;
    const chain = editor.chain().focus();
    switch (cmd) {
        case "bold":
            chain.toggleBold().run();
            break;
        case "italic":
            chain.toggleItalic().run();
            break;
        case "strike":
            chain.toggleStrike().run();
            break;
        case "code":
            chain.toggleCode().run();
            break;
        case "h2":
            chain.toggleHeading({ level: 2 }).run();
            break;
        case "h3":
            chain.toggleHeading({ level: 3 }).run();
            break;
        case "bulletList":
            chain.toggleBulletList().run();
            break;
        case "orderedList":
            chain.toggleOrderedList().run();
            break;
        case "taskList":
            chain.toggleTaskList().run();
            break;
        case "link":
            void editNoteLink(editor);
            break;
        case "makeCards":
            void makeCardsFromSelection(editor);
            break;
        case "addRowAfter":
            chain.addRowAfter().run();
            break;
        case "addColumnAfter":
            chain.addColumnAfter().run();
            break;
        case "deleteRow":
            chain.deleteRow().run();
            break;
        case "deleteColumn":
            chain.deleteColumn().run();
            break;
        case "deleteTable":
            chain.deleteTable().run();
            break;
        default:
            break;
    }
}

function bindDeskRichToolbar(editor) {
    const toolbar = document.getElementById("deskFilesRichToolbar");
    if (!toolbar || !editor) return;

    if (typeof richToolbarCleanup === "function") {
        richToolbarCleanup();
        richToolbarCleanup = null;
    }

    const onChange = () => updateDeskRichToolbarState(editor, toolbar);
    editor.on("selectionUpdate", onChange);
    editor.on("transaction", onChange);

    const ac = new AbortController();
    toolbar.querySelectorAll("[data-rich-cmd]").forEach((btn) => {
        btn.addEventListener(
            "click",
            (e) => {
                e.preventDefault();
                const cmd = btn.getAttribute("data-rich-cmd");
                if (cmd) runDeskRichCmd(editor, cmd);
                updateDeskRichToolbarState(editor, toolbar);
            },
            { signal: ac.signal }
        );
    });

    richToolbarCleanup = () => {
        ac.abort();
        editor.off("selectionUpdate", onChange);
        editor.off("transaction", onChange);
    };

    updateDeskRichToolbarState(editor, toolbar);
    if (typeof lucide !== "undefined") lucide.createIcons({ node: toolbar });
}

let noteLinkCleanup = null;
let imagePasteCleanup = null;
let cardDoneCleanup = null;

function destroyRichEditor() {
    if (typeof noteLinkCleanup === "function") {
        noteLinkCleanup();
        noteLinkCleanup = null;
    }
    if (typeof cardDoneCleanup === "function") {
        cardDoneCleanup();
        cardDoneCleanup = null;
    }
    if (typeof imagePasteCleanup === "function") {
        imagePasteCleanup();
        imagePasteCleanup = null;
    }
    if (typeof richToolbarCleanup === "function") {
        richToolbarCleanup();
        richToolbarCleanup = null;
    }
    if (richEditorHandle) {
        richEditorHandle.destroy();
        richEditorHandle = null;
    }
    if (richRootEl) richRootEl.innerHTML = "";
}

/** Lazy-load TipTap bundle (~800kb) on first rich edit. */
function loadDeskRichEditorModule() {
    return import("./desk-wysiwyg-editor.bundle.js");
}

async function mountOrRefreshRichEditor() {
    if (!richRootEl || !bodyInput || !currentId || bodyInput.disabled) return;
    destroyRichEditor();
    let mountDeskRichEditor;
    try {
        ({ mountDeskRichEditor } = await loadDeskRichEditorModule());
    } catch (err) {
        console.error("[desk-files] Rich editor bundle failed to load", err);
        showToast("Rich editor could not load. Try refreshing the page.", "error");
        return;
    }
    // The editor re-serializes the note while it loads and adds an empty trailing paragraph on focus;
    // neither is an edit. Only a body that differs from what was loaded marks the note unsaved.
    let baseline = null;
    richEditorHandle = mountDeskRichEditor({
        root: richRootEl,
        textarea: bodyInput,
        initialMarkdown: bodyInput.value,
        placeholder: "Write something worth keeping — meeting notes, specs, scratch ideas… (Ctrl+S to save)",
        onMarkdownChange: () => {
            if (!currentId || baseline === null) return;
            if (!dirty && bodyInput.value.trimEnd() === baseline) return;
            dirty = true;
            setSaveState("dirty");
            updateFooterStats();
            scheduleAutoSave();
        }
    });
    baseline = bodyInput.value.trimEnd();
    if (richEditorHandle?.getEditor) {
        bindDeskRichToolbar(richEditorHandle.getEditor());
        imagePasteCleanup = attachImagePaste(richEditorHandle.getEditor());
        cardDoneCleanup = attachCardDoneMarks(richEditorHandle.getEditor());
        noteLinkCleanup = attachNoteLinkPicker(richEditorHandle.getEditor(), {
            getNotes: () => fileSummaries,
            currentNoteId: () => currentId
        });
    }
}

/** Rich editor only (Markdown source UI removed; `bodyInput` stays in sync for save). */
async function setDeskRichMode(on) {
    if (!editorFrame || !richRootEl) return;
    editorFrame.classList.toggle("desk-files--rich-on", on);
    if (on) {
        richRootEl.removeAttribute("hidden");
        await mountOrRefreshRichEditor();
    } else {
        destroyRichEditor();
        richRootEl.setAttribute("hidden", "");
    }
}

const DIAGRAM_STARTER = `flowchart LR
    A[Request] --> B{Approved?}
    B -->|Yes| C[Do the work]
    B -->|No| D[Close it]`;

/** Position just after the outermost table or code block holding `$pos`, or null when it's in neither. */
function blockEndAround($pos) {
    let end = null;
    for (let d = $pos.depth; d > 0; d--) {
        const name = $pos.node(d).type.name;
        if (name === "table" || name === "codeBlock") end = $pos.after(d);
    }
    return end;
}

/** Insert menu → Table, Code block or Diagram (a code block in Mermaid). */
async function insertDeskBlock(kind) {
    if (!currentId || currentKind === "sheet") return;
    if (!richEditorHandle) await mountOrRefreshRichEditor();
    const editor = richEditorHandle?.getEditor?.();
    if (!editor) return;
    const chain = editor.chain().focus();
    // Markdown can't keep a table or code block inside a table cell or a code block (it would flatten to
    // text on save), so from inside one, the new block goes on a fresh line after it
    const after = blockEndAround(editor.state.selection.$from);
    if (after != null) chain.insertContentAt(after, { type: "paragraph" }).setTextSelection(after + 1);
    if (kind === "table") {
        chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
        return;
    }
    // A new block opens with its code showing (a saved diagram opens as just the drawing)
    if (editor.storage.codeBlock) editor.storage.codeBlock.openNext = true;
    const diagram = kind === "diagram";
    chain
        .insertContent({
            type: "codeBlock",
            attrs: { language: diagram ? "mermaid" : null },
            content: diagram ? [{ type: "text", text: DIAGRAM_STARTER }] : undefined
        })
        .run();
}

/** Spreadsheet notes: Jspreadsheet + SheetJS, loaded the first time one opens. */
function loadDeskSheetModule() {
    if (!document.getElementById("deskSheetCss")) {
        const link = document.createElement("link");
        link.id = "deskSheetCss";
        link.rel = "stylesheet";
        link.href = "/js/desk-sheet.bundle.css";
        document.head.appendChild(link);
    }
    return import("./desk-sheet.bundle.js");
}

function setSheetChrome(on) {
    editorFrame?.classList.toggle("desk-files--sheet-on", on);
    const toolbar = document.getElementById("deskFilesSheetToolbar");
    if (toolbar) toolbar.hidden = !on;
    const root = document.getElementById("deskFilesSheetRoot");
    if (root) root.hidden = !on;
}

function unmountSheet() {
    if (sheetHandle) {
        sheetHandle.destroy();
        sheetHandle = null;
    }
    setSheetChrome(false);
}

async function mountSheet() {
    unmountSheet();
    await setDeskRichMode(false);
    setSheetChrome(true);
    const root = document.getElementById("deskFilesSheetRoot");
    let mountDeskSheet;
    try {
        ({ mountDeskSheet } = await loadDeskSheetModule());
    } catch (err) {
        console.error("[desk-files] Spreadsheet bundle failed to load", err);
        showToast("The spreadsheet could not load. Try refreshing the page.", "error");
        return;
    }
    if (!root || currentKind !== "sheet") return;
    sheetHandle = mountDeskSheet({
        root,
        csv: bodyInput?.value || "",
        onChange: (csv) => {
            if (!currentId || !bodyInput || csv === bodyInput.value) return;
            bodyInput.value = csv;
            dirty = true;
            setSaveState("dirty");
            updateFooterStats();
            scheduleAutoSave();
        }
    });
    if (typeof lucide !== "undefined") lucide.createIcons({ node: document.getElementById("deskFilesSheetToolbar") });
}

/** True while a spreadsheet note's grid takes the keyboard: the desk's one-key shortcuts stand aside. */
export function sheetHasKeyboard() {
    return Boolean(sheetHandle?.hasKeyboard());
}

/** Opens the note in the editor that suits it: the grid for spreadsheets, the rich editor otherwise. */
async function showNoteEditor(kind) {
    currentKind = kind === "sheet" ? "sheet" : "note";
    updateFooterStats();
    if (currentKind === "sheet") {
        await mountSheet();
    } else {
        unmountSheet();
        await setDeskRichMode(true);
    }
}

async function runSheetCmd(cmd) {
    if (!sheetHandle) return;
    if (cmd === "addRow") sheetHandle.addRow();
    else if (cmd === "addColumn") sheetHandle.addColumn();
    else if (cmd === "replace") {
        const input = document.getElementById("deskFilesSheetFileInput");
        if (!input) return;
        input.dataset.mode = "replace";
        input.click();
    } else sheetHandle.download(cmd, titleInput?.value);
}

/** True when `text` is a task-list markdown starter (use markdown insert so it parses as a task). */
function deskInsertPrefersMarkdown(text) {
    return /^\s*-\s*\[/.test(String(text));
}

/** Inserts into the open note (TipTap / markdown storage). */
async function insertIntoDeskNoteBody(text) {
    if (!bodyInput || text == null || text === "") return;
    if (!currentId) return;
    if (currentKind === "sheet") {
        showToast("That goes in a text note, not a spreadsheet.", "info");
        return;
    }
    if (!richEditorHandle) await mountOrRefreshRichEditor();
    if (richEditorHandle) {
        const s = String(text);
        if (deskInsertPrefersMarkdown(s)) richEditorHandle.insertMarkdown(s);
        else richEditorHandle.insertText(s);
        return;
    }
    showToast("Editor is still loading — try again in a moment.", "warning");
}

function updateFooterStats() {
    if (!statsEl) return;
    if (!currentId) {
        statsEl.textContent = "";
        return;
    }
    const text = bodyInput?.value ?? "";
    if (currentKind === "sheet") {
        const rows = text === "" ? 0 : text.split(/\n/).length;
        statsEl.textContent = `${rows} row${rows === 1 ? "" : "s"} filled`;
        statsEl.title = "";
        return;
    }
    const lines = text === "" ? 0 : text.split(/\n/).length;
    const chars = text.length;
    const words = text.trim() === "" ? 0 : text.trim().split(/\s+/).filter(Boolean).length;
    statsEl.textContent = `${words} word${words === 1 ? "" : "s"}`;
    statsEl.title = `${chars} characters · ${lines} lines`;
}

function refreshDeskFolderMenus() {
    if (isNoteFolderDdOpen()) buildNoteFolderDdMenu();
}

function isFolderGroupExpanded(key) {
    return !collapsedFolderKeys.has(key);
}

function toggleFolderGroup(key) {
    if (collapsedFolderKeys.has(key)) collapsedFolderKeys.delete(key);
    else collapsedFolderKeys.add(key);
    saveCollapsedFolders();
    renderList();
}

function saveCollapsedFolders() {
    try {
        localStorage.setItem(COLLAPSED_FOLDERS_LS_KEY, JSON.stringify([...collapsedFolderKeys]));
    } catch {
        /* ignore */
    }
}

/** The open note's text and folder are saved together, so unsaved typing goes first. */
async function saveBeforeFiling() {
    return !dirty || currentId == null || (await saveCurrent());
}

/** Opens `path` and the folders it sits in, so a note moved there can be seen. */
function revealFolder(path) {
    let changed = false;
    for (let cur = path || "__unfiled__"; cur; cur = cur === "__unfiled__" ? "" : folderParent(cur)) {
        changed = collapsedFolderKeys.delete(cur) || changed;
    }
    if (changed) saveCollapsedFolders();
}

async function moveNoteToFolder(id, folder, { undo = true } = {}) {
    const note = fileSummaries.find((f) => Number(f.id) === id);
    if (!note || note.folder === folder || !(await saveBeforeFiling())) return;
    const from = note.folder;
    try {
        const res = await fetch("/desk-files/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, folder })
        });
        if (!res.ok) throw new Error();
        applyFolder((f) => Number(f.id) === id, folder);
        revealFolder(folder); // show where it went
        renderList();
        if (!undo) return;
        showToastWithAction(`Moved to ${folderLabel(folder)}`, "success", {
            onAction: () => moveNoteToFolder(id, from, { undo: false })
        });
    } catch {
        showToast("Could not move the note", "error");
    }
}

/** Sends a folder change, then reloads the list so notes, subfolders and the open note all agree. */
async function folderRequest(url, body, failMessage) {
    if (!(await saveBeforeFiling())) return null;
    try {
        const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error);
        await fetchList();
        const open = fileSummaries.find((f) => Number(f.id) === Number(currentId));
        if (open && folderInput) folderInput.value = open.folder;
        syncNoteFolderTriggerLabel();
        refreshDeskFolderMenus();
        renderRecentNotes();
        return data;
    } catch (e) {
        showToast(e instanceof TypeError || !e.message ? failMessage : e.message, "error");
        return null;
    } finally {
        renderList();
    }
}

/** Collapsed folders keep their state when they (or a folder they're in) move from `from` to `to`. */
function moveCollapsedKeys(from, to) {
    let changed = false;
    for (const key of [...collapsedFolderKeys]) {
        if (!isWithinFolder(key, from)) continue;
        collapsedFolderKeys.delete(key);
        collapsedFolderKeys.add(to + key.slice(from.length));
        changed = true;
    }
    if (changed) saveCollapsedFolders();
}

/** `to` is the whole new path: a new name in the same parent, or the same name in another folder. */
async function renameFolder(from, to) {
    const data = await folderRequest("/desk-files/rename-folder", { from, to }, "Could not rename the folder");
    if (!data) return null;
    moveCollapsedKeys(from, data.folder);
    // A move (a new parent) says where it went; a rename shows in place
    if (folderParent(from) !== folderParent(data.folder)) {
        revealFolder(data.folder);
        showToast(
            `Moved ${folderName(from)} to ${folderLabel(folderParent(data.folder)) === "Unfiled" ? "the top level" : folderLabel(folderParent(data.folder))}`,
            "success"
        );
    }
    renderList();
    return data;
}

async function createFolder(parent = "") {
    const name = await askText({
        title: parent ? `New folder in ${folderName(parent)}` : "New folder",
        label: "Name",
        confirmLabel: "Create"
    });
    if (!name?.trim()) return;
    const path = parent ? `${parent}/${name.trim().replace(/\//g, "-")}` : name.trim();
    const data = await folderRequest("/desk-files/folders/create", { path }, "Could not create the folder");
    if (!data) return;
    revealFolder(data.folder);
    renderList();
    focusFolder(data.folder);
}

async function deleteFolder(path) {
    const count = fileSummaries.filter((f) => isWithinFolder(f.folder, path)).length;
    const subfolders = folderPaths.filter((p) => p !== path && isWithinFolder(p, path)).length;
    const parent = folderParent(path);
    const goes = [
        count ? `${count} note${count === 1 ? "" : "s"}` : "",
        subfolders ? `${subfolders} subfolder${subfolders === 1 ? "" : "s"}` : ""
    ]
        .filter(Boolean)
        .join(" and ");
    const ok = await askConfirm({
        title: `Delete the folder ${folderName(path)}?`,
        message: goes ? `Its ${goes} move to ${folderLabel(parent)}. No notes are deleted.` : "It's empty.",
        confirmLabel: "Delete folder",
        danger: true
    });
    if (!ok) return;
    const data = await folderRequest("/desk-files/folders/delete", { path }, "Could not delete the folder");
    if (!data) return;
    moveCollapsedKeys(path, parent || "__unfiled__");
    showToast(`Deleted ${folderName(path)}`, "success");
}

/** Notes go into a new note's folder when it's made from a folder's menu. */
let newNoteFolder = "";

function focusFolder(path) {
    const toggle = [...(listEl?.querySelectorAll(".desk-files-folder-toggle") || [])].find((t) => t.dataset.folderKey === path);
    toggle?.focus();
    toggle?.scrollIntoView({ block: "nearest" });
}

/** Updates the list's copy of the matching notes, and the open note's folder field if it's one of them. */
function applyFolder(matches, folder) {
    for (const f of fileSummaries.filter(matches)) {
        f.folder = folder;
        if (Number(f.id) === Number(currentId) && folderInput) folderInput.value = folder;
    }
    syncNoteFolderTriggerLabel();
    refreshDeskFolderMenus();
}

function newFileFolderFromFilter() {
    const folder = newNoteFolder;
    newNoteFolder = "";
    return folder;
}

/** Folder paths: "Projects/Wi-Fi" is Wi-Fi inside Projects (as on the server, server/lib/note-folders.js). */
function folderParent(path) {
    const i = path.lastIndexOf("/");
    return i === -1 ? "" : path.slice(0, i);
}
function folderName(path) {
    return path.slice(path.lastIndexOf("/") + 1);
}
function isWithinFolder(path, base) {
    return Boolean(base) && (path === base || String(path).startsWith(base + "/"));
}
/** "Projects/Wi-Fi" → "Projects › Wi-Fi", for labels. */
function folderLabel(path) {
    return path ? path.split("/").join(" › ") : "Unfiled";
}

function syncNoteFolderTriggerLabel() {
    if (!noteFolderDdValueEl) return;
    const v = folderInput?.value != null ? String(folderInput.value).trim() : "";
    noteFolderDdValueEl.textContent = folderLabel(v);
}

function buildNoteFolderDdMenu() {
    if (!noteFolderDdMenu) return;
    const cur = folderInput?.value != null ? String(folderInput.value).trim() : "";
    const rows = [
        `<li class="desk-files-folder-dd-option" role="option" data-value="" aria-selected="${cur === "" ? "true" : "false"}">Unfiled</li>`,
        ...folderPaths.map(
            (n) =>
                `<li class="desk-files-folder-dd-option" role="option" data-value="${escapeAttr(n)}" aria-selected="${n === cur ? "true" : "false"}" style="--depth:${n.split("/").length - 1}" title="${escapeAttr(folderLabel(n))}">${escapeHtml(folderName(n))}</li>`
        ),
        `<li class="desk-files-note-folder-dd-new-wrap" role="presentation">
            <input type="text" class="desk-files-note-folder-dd-new" placeholder="New folder name…" maxlength="120" autocomplete="off" aria-label="Type a new folder name, then press Enter" />
        </li>`
    ];
    noteFolderDdMenu.innerHTML = rows.join("");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: noteFolderDdMenu });
}

function setNoteFolderDdOpen(open) {
    if (!noteFolderDdTrigger || !noteFolderDdMenu) return;
    if (open) {
        buildNoteFolderDdMenu();
    }
    noteFolderDdTrigger.setAttribute("aria-expanded", open ? "true" : "false");
    noteFolderDdMenu.hidden = !open;
    noteFolderDdRoot?.classList.toggle("desk-files-note-folder-dd--open", open);
}

function isNoteFolderDdOpen() {
    return noteFolderDdTrigger?.getAttribute("aria-expanded") === "true";
}

function applyNoteFolderChoice(raw) {
    if (!currentId || !folderInput) return;
    // A typed path ("Projects / Wi-Fi") is tidied the way the server keeps it
    const v = String(raw ?? "")
        .split("/")
        .map((x) => x.trim())
        .filter(Boolean)
        .join("/");
    const prev = String(folderInput.value);
    folderInput.value = v;
    if (v && !folderPaths.includes(v)) setFolderPaths([...folderPaths, v]);
    syncNoteFolderTriggerLabel();
    setNoteFolderDdOpen(false);
    noteFolderDdTrigger?.focus();
    if (prev !== v) {
        dirty = true;
        setSaveState("dirty");
        updateFooterStats();
        scheduleAutoSave();
    }
}

/** "No note open" shows the five notes changed last. */
function renderRecentNotes() {
    const list = document.getElementById("deskFilesRecent");
    const wrap = document.getElementById("deskFilesRecentWrap");
    if (!list || !wrap) return;
    const recent = fileSummaries
        .filter((f) => !isScratchpadNote(f))
        .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
        .slice(0, 5);
    wrap.hidden = recent.length === 0;
    list.innerHTML = recent
        .map(
            (f) => `<li><button type="button" class="desk-files-recent-item" data-id="${f.id}">
            <span class="desk-files-recent-title">${escapeHtml(f.title || "Untitled")}</span>
            <span class="desk-files-recent-meta">${escapeHtml([f.folder ? folderLabel(f.folder) : "", formatRelative(f.updatedAt)].filter(Boolean).join(" · "))}</span>
        </button></li>`
        )
        .join("");
}

function syncDeskEditorEmptyOverlay() {
    const emptyEl = document.getElementById("deskFilesEditorEmpty");
    const on = currentId != null;
    if (emptyEl) emptyEl.hidden = on;
    if (!on) renderRecentNotes();
    editorFrame?.classList.toggle("desk-files-editor-frame--no-note", !on);
    document.getElementById("deskFilesEditorColumn")?.classList.toggle("desk-files-editor-column--no-note", !on);
}

function syncEditorEnabled() {
    const on = currentId != null;
    // Phones show either the note list or the open note (see desk-files.css, max-width 768px).
    document.getElementById("deskFilesWorkspace")?.classList.toggle("desk-files--note-open", on);
    if (!on) {
        destroyRichEditor();
        unmountSheet();
        currentKind = "note";
        if (richRootEl) richRootEl.setAttribute("hidden", "");
        editorFrame?.classList.remove("desk-files--rich-on");
    }
    if (titleInput) titleInput.disabled = !on;
    if (bodyInput) {
        bodyInput.disabled = !on;
        bodyInput.placeholder = on
            ? "Note body (synced with editor — Ctrl+S to save)"
            : "Select a note to edit, or choose New note…";
    }
    if (folderInput) folderInput.disabled = !on;
    if (noteFolderDdTrigger) noteFolderDdTrigger.disabled = !on;
    if (!on) setNoteFolderDdOpen(false);
    if (pinBtn) pinBtn.disabled = !on;
    if (closeNoteBtn) closeNoteBtn.disabled = !on;
    for (const id of ["deskFilesCopyBtn", "deskFilesCompareBtn", "deskFilesPrintBtn", "deskFilesNoteMenuBtn"]) {
        const b = document.getElementById(id);
        if (b) b.disabled = !on;
    }
    if (deleteBtn) deleteBtn.disabled = !on;
    document.querySelectorAll(".desk-files-insert-btn, #deskFilesInsertMenuBtn").forEach((b) => {
        b.disabled = !on;
    });
    document
        .querySelectorAll("#deskFilesRichToolbar .desk-files-rich-tool, #deskFilesSheetToolbar .desk-files-rich-tool")
        .forEach((b) => {
            b.disabled = !on;
        });
    syncDeskEditorEmptyOverlay();
}

/**
 * The navbar search filters the board. Elsewhere it becomes a "search everything" entry point:
 * read-only, and focusing it opens the command palette (cards incl. archived, notes, links).
 */
function syncBoardSearchForPrimaryView() {
    const input = document.getElementById("searchInput");
    const wrap = document.querySelector(".navbar-search");
    if (!input || !wrap) return;
    const onBoard = (document.body?.dataset?.primaryView || "board") === "board";
    input.placeholder = onBoard
        ? input.getAttribute("data-placeholder-board") || input.placeholder
        : input.getAttribute("data-placeholder-other") || "Search everything";
    input.readOnly = !onBoard;
    input.disabled = false;
    input.removeAttribute("aria-disabled");
    wrap.classList.toggle("navbar-search--palette", !onBoard);
    if (!input.dataset.paletteWired) {
        input.dataset.paletteWired = "1";
        const openPalette = () => {
            if ((document.body?.dataset?.primaryView || "board") === "board") return;
            input.blur();
            void import("./command-palette.js").then((m) => m.openCommandPalette());
        };
        input.addEventListener("focus", openPalette);
        input.addEventListener("click", openPalette);
    }
}

async function closeNoteFromView() {
    clearAutoSaveTimer();
    if (dirty && currentId != null) {
        const ok = await saveCurrent();
        if (!ok) return;
    }
    await clearDeskEditorSelection();
    renderList();
}

async function clearDeskEditorSelection() {
    clearAutoSaveTimer();
    dirty = false;
    currentId = null;
    if (titleInput) titleInput.value = "";
    if (bodyInput) bodyInput.value = "";
    if (folderInput) folderInput.value = "";
    syncNoteFolderTriggerLabel();
    setSaveState("ready");
    if (statsEl) statsEl.textContent = "";
    applyPinUI(false);
    unmountSheet();
    currentKind = "note";
    await setDeskRichMode(false);
    syncEditorEnabled();
    setDeskEditorBusy(false);
}

export function setPrimaryView(view) {
    const prevView = document.body?.dataset?.primaryView || "";
    const isBoard = view === "board";
    const isDesk = view === "desk-files";
    const isCompare = view === "note-compare";
    const isMusic = view === "music";
    const isLinkLib = view === "link-library";
    const isCalendar = view === "calendar";
    const isReview = view === "review";
    const isPeople = view === "people";
    const isFocusTimer = view === "focus-timer";
    document.body.dataset.primaryView = view;
    try {
        localStorage.setItem(PRIMARY_VIEW_KEY, view);
    } catch {
        /* ignore */
    }
    if (boardWorkspace) boardWorkspace.hidden = !isBoard;
    if (deskWorkspace) deskWorkspace.hidden = !isDesk;
    const noteCompareEl = document.getElementById("noteCompareWorkspace");
    if (noteCompareEl) noteCompareEl.hidden = !isCompare;
    const musicEl = document.getElementById("musicPlayerWorkspace");
    if (musicEl) musicEl.hidden = !isMusic;
    const linkLibEl = document.getElementById("linkLibraryWorkspace");
    if (linkLibEl) linkLibEl.hidden = !isLinkLib;
    const calendarEl = document.getElementById("calendarWorkspace");
    if (calendarEl) calendarEl.hidden = !isCalendar;
    const reviewEl = document.getElementById("reviewWorkspace");
    if (reviewEl) reviewEl.hidden = !isReview;
    const peopleEl = document.getElementById("peopleWorkspace");
    if (peopleEl) peopleEl.hidden = !isPeople;
    const focusTimerEl = document.getElementById("focusTimerWorkspace");
    if (focusTimerEl) focusTimerEl.hidden = !isFocusTimer;
    // A short fade when you move to another workspace (not on reloads or re-renders of the same one)
    if (prevView && prevView !== view) {
        const shown = {
            board: boardWorkspace,
            "desk-files": deskWorkspace,
            "note-compare": noteCompareEl,
            music: musicEl,
            "link-library": linkLibEl,
            calendar: calendarEl,
            review: reviewEl,
            people: peopleEl,
            "focus-timer": focusTimerEl
        }[view];
        if (shown) {
            shown.classList.remove("workspace-enter");
            void shown.offsetWidth;
            shown.classList.add("workspace-enter");
            shown.addEventListener("animationend", () => shown.classList.remove("workspace-enter"), { once: true });
        }
    }
    try {
        /* After hidden flags so music embed layout sees the correct workspace visibility. */
        window.dispatchEvent(new CustomEvent("kanban:music-view-visibility", { detail: { visible: isMusic } }));
    } catch {
        /* ignore */
    }
    // Compare lives under Notebook and People under Calendar, so their parents stay highlighted.
    document.getElementById("deskFilesBtn")?.classList.toggle("active", isDesk || isCompare);
    document.getElementById("musicPlayerBtn")?.classList.toggle("active", isMusic);
    document.getElementById("linkLibraryBtn")?.classList.toggle("active", isLinkLib);
    document.getElementById("calendarWorkspaceBtn")?.classList.toggle("active", isCalendar || isPeople);
    document.getElementById("reviewWorkspaceBtn")?.classList.toggle("active", isReview);
    document.getElementById("focusTimerWorkspaceBtn")?.classList.toggle("active", isFocusTimer);
    document.getElementById("boardWorkspaceBtn")?.classList.toggle("active", isBoard);
    try {
        window.dispatchEvent(new CustomEvent("kanban:primary-view-changed", { detail: { view, prev: prevView } }));
    } catch {
        /* ignore */
    }
    syncUrlHashForPrimaryView(view);
    syncBoardSearchForPrimaryView();
}

export function isDeskFilesOpen() {
    return document.body.dataset.primaryView === "desk-files";
}

export async function closeDeskFiles() {
    if (!isDeskFilesOpen()) return;
    clearAutoSaveTimer();
    if (dirty && currentId) {
        await saveCurrent();
    }
    setPrimaryView("board");
}

/** If the user is on Notebook, Music, or Note Compare, return to the board (saving the open note when needed). */
export async function ensureBoardPrimaryView() {
    const v = document.body.dataset.primaryView || "board";
    if (v === "board") return;
    if (v === "desk-files") {
        await closeDeskFiles();
        return;
    }
    if (v === "link-library" || v === "review" || v === "calendar" || v === "people" || v === "focus-timer") {
        setPrimaryView("board");
        return;
    }
    setPrimaryView("board");
}

async function loadDeskFilesContent() {
    showDeskListLoading();
    try {
        await fetchList();
        refreshDeskFolderMenus();
        renderList();
        if (fileSummaries.length > 0) {
            await clearDeskEditorSelection();
        } else {
            clearAutoSaveTimer();
            currentId = null;
            if (titleInput) titleInput.value = "";
            if (bodyInput) bodyInput.value = "";
            if (folderInput) folderInput.value = "";
            syncNoteFolderTriggerLabel();
            setSaveState("ready");
            if (statsEl) statsEl.textContent = "";
            applyPinUI(false);
            await setDeskRichMode(false);
            syncEditorEnabled();
        }
    } catch {
        showToast("Could not load notes", "error");
        renderList();
    }
    if (typeof lucide !== "undefined" && deskWorkspace) lucide.createIcons({ node: deskWorkspace });
}

export async function openDeskFiles() {
    if (isDeskFilesOpen()) return;
    setPrimaryView("desk-files");
    await loadDeskFilesContent();
}

function formatDeskSavedAgo(ts) {
    const sec = Math.floor((Date.now() - ts) / 1000);
    if (sec < 12) return "just now";
    if (sec < 60) return `${sec}s ago`;
    const m = Math.floor(sec / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 48) return `${h}h ago`;
    const d = Math.floor(h / 24);
    return `${d}d ago`;
}

function updateDeskLastSavedLabel() {
    if (!deskLastSavedEl) return;
    if (!deskLastSavedAt || !currentId) {
        deskLastSavedEl.hidden = true;
        deskLastSavedEl.textContent = "";
        return;
    }
    deskLastSavedEl.hidden = false;
    deskLastSavedEl.textContent = `· ${formatDeskSavedAgo(deskLastSavedAt)}`;
}

function startDeskLastSavedTicker() {
    if (deskLastSavedIntervalId != null) return;
    deskLastSavedIntervalId = window.setInterval(() => {
        if (deskLastSavedAt && currentId) updateDeskLastSavedLabel();
    }, 15000);
}

/**
 * @param {"dirty" | "saving" | "saved" | "ready"} mode
 * @param {{ serverUpdatedAt?: string }} [opts]
 */
function setSaveState(mode, opts = {}) {
    if (!saveStateEl) return;
    saveStateEl.classList.remove("is-dirty", "is-saving", "is-saved");
    if (mode === "dirty") {
        saveStateEl.textContent = "Unsaved";
        saveStateEl.classList.add("is-dirty");
    } else if (mode === "saving") {
        saveStateEl.textContent = "Saving…";
        saveStateEl.classList.add("is-saving");
    } else if (mode === "saved") {
        saveStateEl.textContent = "Saved";
        saveStateEl.classList.add("is-saved");
        const iso = opts.serverUpdatedAt;
        if (iso) {
            const t = new Date(iso).getTime();
            deskLastSavedAt = Number.isFinite(t) ? t : Date.now();
        } else {
            deskLastSavedAt = Date.now();
        }
        updateDeskLastSavedLabel();
    } else {
        saveStateEl.textContent = "Ready";
        deskLastSavedAt = null;
        updateDeskLastSavedLabel();
    }
}

/** When a note changed, as people say it: Just now, 5m ago, 3h ago, Yesterday, Dec 1, Dec 1, 2025. */
function formatRelative(iso, now = new Date()) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const mins = Math.floor((now.getTime() - d.getTime()) / 60000);
    if (d.toDateString() === now.toDateString()) {
        if (mins < 1) return "Just now";
        if (mins < 60) return `${mins}m ago`;
        return `${Math.floor(mins / 60)}h ago`;
    }
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
    return d.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" })
    });
}

function showDeskListLoading() {
    if (!listEl) return;
    const c = document.getElementById("deskFilesSidebarCount");
    if (c) c.textContent = "";
    listEl.innerHTML = listLoadingSkeletonHtml(6);
    if (typeof lucide !== "undefined") lucide.createIcons({ node: listEl });
}

function setDeskEditorBusy(on) {
    const el = document.getElementById("deskFilesEditorBusy");
    const panel = document.getElementById("deskFilesEditorPanel");
    panel?.setAttribute("aria-busy", on ? "true" : "false");
    if (!el) return;
    el.hidden = !on;
}

/** Every folder path ("Projects", "Projects/Wi-Fi"), empty ones included. */
let folderPaths = [];

async function fetchList() {
    const [res, foldersRes] = await Promise.all([
        fetch("/desk-files", { cache: "no-store" }),
        fetch("/desk-files/folders", { cache: "no-store" })
    ]);
    if (!res.ok) throw new Error("List failed");
    const raw = await res.json();
    fileSummaries = Array.isArray(raw) ? raw.map(normalizeSummary) : [];
    const { folders } = foldersRes.ok ? await foldersRes.json() : { folders: [] };
    setFolderPaths(folders);
}

/** The server's folder list, plus any folder a note is in that it hasn't caught up with. */
function setFolderPaths(list) {
    const all = new Set();
    for (const p of [...(Array.isArray(list) ? list : []), ...fileSummaries.map((f) => f.folder)]) {
        for (let cur = String(p || ""); cur; cur = folderParent(cur)) all.add(cur);
    }
    folderPaths = [...all].sort((x, y) => x.localeCompare(y, undefined, { sensitivity: "base" }));
}

function deskNoteRowHtml(f) {
    const title = f.title || "Untitled";
    const safeTitle = escapeHtml(title);
    const active = Number(f.id) === Number(currentId);
    const pinIcon = f.pinned
        ? '<span class="desk-files-list-pinned" title="Pinned"><i data-lucide="star" class="icon-sm" aria-hidden="true"></i></span>'
        : "";
    const dateStr = formatRelative(f.updatedAt);
    // A line of the note under its title, so similar titles are easy to tell apart (sheets have no prose to show)
    const preview = f.kind === "sheet" ? "" : notePreviewLine(f.body);
    return `
        <li class="desk-files-list-row" draggable="true">
            <div class="desk-files-list-item-wrap${active ? " is-active" : ""}">
                <button type="button" class="desk-files-list-item" data-id="${f.id}" title="${escapeAttr(title)}"${active ? ' aria-current="true"' : ""}>
                    ${pinIcon ? `<span class="desk-files-list-pin-slot">${pinIcon}</span>` : ""}
                    ${f.kind === "sheet" ? '<span class="desk-files-list-kind" title="Spreadsheet"><i data-lucide="sheet" class="icon-sm" aria-hidden="true"></i></span>' : ""}
                    <span class="desk-files-list-text">
                        <span class="desk-files-list-title">${safeTitle}</span>
                        ${preview ? `<span class="desk-files-list-preview">${escapeHtml(preview)}</span>` : ""}
                    </span>
                    <span class="desk-files-list-date">${dateStr}</span>
                </button>
                <button type="button" class="desk-files-list-delete" data-id="${f.id}" title="Delete note" aria-label="Delete ${escapeAttr(title)}"><i data-lucide="trash-2" class="icon-sm" aria-hidden="true"></i></button>
            </div>
        </li>`;
}

/** The note titled "Scratchpad" (made from the old scratchpad) is pinned above the folders as a sticky. */
function isScratchpadNote(f) {
    return (
        String(f?.title || "")
            .trim()
            .toLowerCase() === "scratchpad"
    );
}

/** First line of a note's text, without Markdown markers, for the sticky's preview. */
function notePreviewLine(body) {
    const line = String(body || "")
        // Editor notes are HTML on one line: break at block ends so "<h2>Plan</h2><p>…" isn't read as "Plan…".
        .replace(/<\/(p|h[1-6]|li|div|blockquote|pre|td|th|tr)>|<br\s*\/?>/gi, "\n")
        .split("\n")
        .map((l) =>
            l
                .replace(/^\s*(#{1,6}\s+|[-*+]\s+(\[[ xX]\]\s+)?|\d+\.\s+|>\s*)/, "")
                .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
                .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
                .replace(/<[^>]+>/g, "")
                .replace(/&nbsp;/g, " ")
                .replace(/&lt;/g, "<")
                .replace(/&gt;/g, ">")
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'")
                .replace(/&amp;/g, "&")
                .replace(/[*_`~]/g, "")
                .trim()
        )
        .find(Boolean);
    return line ? (line.length > 90 ? `${line.slice(0, 90)}…` : line) : "";
}

function scratchpadStickyHtml(f) {
    if (!f) {
        return `<button type="button" class="desk-files-scratchpad desk-files-scratchpad--new" data-scratch-create>
            <span class="desk-files-scratchpad-icon" aria-hidden="true"><i data-lucide="sticky-note" class="icon-sm"></i></span>
            <span class="desk-files-scratchpad-body">
                <span class="desk-files-scratchpad-title">New scratchpad</span>
                <span class="desk-files-scratchpad-preview">A quick place for loose thoughts</span>
            </span>
        </button>`;
    }
    const active = Number(f.id) === Number(currentId);
    const preview = notePreviewLine(f.body);
    return `<button type="button" class="desk-files-list-item desk-files-scratchpad${active ? " is-active" : ""}" data-id="${f.id}" aria-label="Scratchpad${preview ? `: ${escapeAttr(preview)}` : ""}">
        <span class="desk-files-scratchpad-icon" aria-hidden="true"><i data-lucide="sticky-note" class="icon-sm"></i></span>
        <span class="desk-files-scratchpad-body">
            <span class="desk-files-scratchpad-title">${escapeHtml(f.title || "Scratchpad")}<span class="desk-files-scratchpad-date">${escapeHtml(formatRelative(f.updatedAt) || "")}</span></span>
            <span class="desk-files-scratchpad-preview">${preview ? escapeHtml(preview) : "Empty — jot something down"}</span>
        </span>
    </button>`;
}

async function createScratchpad() {
    try {
        const res = await fetch("/desk-files/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: "Scratchpad", body: "", folder: "" })
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        fileSummaries.push(mergeSummaryFromData(data));
        sortSummariesInPlace();
        renderList();
        await selectFile(data.id);
    } catch {
        showToast("Could not create the scratchpad", "error");
    }
}

function renderList() {
    if (!listEl || isFolderListBusy()) return; // drawn again when the drag or rename ends
    const q = (searchEl?.value || "").toLowerCase().trim();

    const filtered = fileSummaries.filter((f) => {
        if (!q) return true;
        const t = String(f.title || "").toLowerCase();
        const b = String(f.body || "").toLowerCase();
        return t.includes(q) || b.includes(q);
    });

    const countEl = document.getElementById("deskFilesSidebarCount");
    function syncSidebarCount() {
        if (!countEl) return;
        if (fileSummaries.length === 0) countEl.textContent = "";
        else if (filtered.length === 0) countEl.textContent = q ? "No matches" : "";
        else if (q) countEl.textContent = filtered.length === 1 ? "1 match" : `${filtered.length} matches`;
        else countEl.textContent = filtered.length === 1 ? "1 note" : `${filtered.length} notes`;
    }

    if (fileSummaries.length === 0) {
        listEl.innerHTML = workspaceEmptyStateHtml({
            art: "notebook",
            messageHtml: "No notes yet.",
            hintHtml: "Use New note to capture ideas, meeting notes, or drafts.",
            ctaHtml:
                '<button type="button" class="workspace-empty-cta" data-desk-empty-new><i data-lucide="plus" class="icon-sm"></i> New note</button>'
        });
        listEl.querySelector("[data-desk-empty-new]")?.addEventListener("click", () => {
            document.getElementById("deskFilesNewBtn")?.click();
        });
        if (typeof lucide !== "undefined") lucide.createIcons({ node: listEl });
        syncSidebarCount();
        return;
    }

    if (filtered.length === 0) {
        listEl.innerHTML = workspaceEmptyStateHtml({
            icon: q ? "search-x" : "file-text",
            messageHtml: q ? "No notes match your search." : "No notes to show.",
            hintHtml: q ? "Try different keywords or clear the search." : "Create a note or adjust filters."
        });
        if (typeof lucide !== "undefined") lucide.createIcons({ node: listEl });
        if (typeof lucide !== "undefined") lucide.createIcons({ node: listEl });
        syncSidebarCount();
        return;
    }

    // The scratchpad sits above the folders (shown while searching only if it matches)
    const scratch = fileSummaries.find(isScratchpadNote);
    const blocks = [];
    if (!q || (scratch && filtered.includes(scratch))) blocks.push(scratchpadStickyHtml(scratch));
    const notes = filtered.filter((f) => f !== scratch);
    const unfiled = notes.filter((f) => !f.folder);
    const inside = (path) => notes.filter((f) => isWithinFolder(f.folder, path)).length;
    let panelIdx = 0;

    /** One folder row; its subfolders and then its notes hang off the line under it. */
    function groupHtml(key, label, depth) {
        const isUnfiled = key === "__unfiled__";
        const files = isUnfiled ? unfiled : notes.filter((f) => f.folder === key);
        const children = isUnfiled ? [] : folderPaths.filter((p) => folderParent(p) === key);
        const total = isUnfiled ? files.length : inside(key);
        // While searching, only folders with a match show; an empty Unfiled appears only while dragging, as a place to drop
        if (q && total === 0) return "";
        const empty = total === 0;
        const expanded = Boolean(q) || isFolderGroupExpanded(key); // a search shows every match
        const panelId = `deskFilesFolderPanel-${panelIdx++}`;
        const chevronIcon = expanded ? "chevron-down" : "chevron-right";
        const folderIcon = isUnfiled ? "inbox" : expanded ? "folder-open" : "folder";
        const inner = [
            ...children.map((c) => `<li class="desk-files-subfolder">${groupHtml(c, folderName(c), depth + 1)}</li>`),
            ...files.map((f) => deskNoteRowHtml(f)),
            ...(!isUnfiled && !files.length && !children.length
                ? ['<li class="desk-files-folder-empty">Empty — drag a note here</li>']
                : [])
        ];
        return `
      <section class="desk-files-folder-block${isUnfiled && empty ? " desk-files-folder-block--empty" : ""}${expanded ? "" : " is-collapsed"}" data-depth="${depth}">
        <div class="desk-files-folder-head">
        <button type="button" class="desk-files-folder-toggle" aria-expanded="${expanded ? "true" : "false"}" aria-controls="${panelId}" data-folder-key="${escapeAttr(key)}"${isUnfiled ? "" : ` title="${escapeAttr(key.split("/").join(" › "))}"`}>
          <span class="desk-files-folder-toggle-chevron" aria-hidden="true"><i data-lucide="${chevronIcon}" class="icon-sm"></i></span>
          <i data-lucide="${folderIcon}" class="icon-sm desk-files-folder-toggle-icon" aria-hidden="true"></i>
          <span class="desk-files-folder-toggle-label">${escapeHtml(label)}</span>
          <span class="desk-files-folder-toggle-count">${total}</span>
        </button>
        ${
            isUnfiled
                ? ""
                : `<button type="button" class="desk-files-folder-rename-btn" title="Rename folder (F2)" aria-label="Rename folder ${escapeAttr(label)}"><i data-lucide="pencil" class="icon-sm" aria-hidden="true"></i></button><button type="button" class="desk-files-folder-menu-btn" title="Folder actions" aria-label="Actions for folder ${escapeAttr(label)}" aria-haspopup="menu"><i data-lucide="more-horizontal" class="icon-sm" aria-hidden="true"></i></button>`
        }
        </div>
        <ul id="${panelId}" class="desk-files-folder-notes" role="list" ${expanded ? "" : "hidden"}>
          ${inner.join("")}
        </ul>
      </section>`;
    }

    if (unfiled.length) blocks.push(groupHtml("__unfiled__", "Unfiled", 0));
    for (const path of folderPaths.filter((p) => !folderParent(p))) blocks.push(groupHtml(path, path, 0));
    if (!unfiled.length) blocks.push(groupHtml("__unfiled__", "Unfiled", 0)); // last, so the list doesn't shift under the pointer

    listEl.innerHTML = blocks.join("");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: listEl });
    syncSidebarCount();
}

/** Autosave retries on its own after a failure; only the first failure shows a toast. */
let saveFailing = false;

/** The saved title: a template's "Runbook — " left as it was is saved as "Runbook". */
function cleanNoteTitle(raw) {
    return (
        String(raw || "")
            .trim()
            .replace(/\s+—$/, "")
            .trim() || "Untitled"
    );
}

async function saveCurrent() {
    if (!currentId) return false;
    clearAutoSaveTimer();
    const title = cleanNoteTitle(titleInput?.value);
    if (sheetHandle && bodyInput) bodyInput.value = sheetHandle.getCsv(); // a cell edit may still be on its way
    const body = bodyInput?.value ?? "";
    const folder = folderInput?.value != null ? String(folderInput.value).trim() : "";
    setSaveState("saving");
    try {
        const res = await fetch("/desk-files/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: currentId, title, body, folder })
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        const merged = mergeSummaryFromData(data);
        const idx = fileSummaries.findIndex((x) => Number(x.id) === Number(currentId));
        if (idx >= 0) fileSummaries[idx] = merged;
        else fileSummaries.push(merged);
        sortSummariesInPlace();
        dirty = false;
        saveFailing = false;
        setSaveState("saved", { serverUpdatedAt: data.updatedAt });
        updateFooterStats();
        refreshDeskFolderMenus();
        renderList();
        applyPinUI(Boolean(data.pinned));
        return true;
    } catch {
        setSaveState("dirty");
        if (!saveFailing) showToast("Could not save this note. Trying again every 10 seconds.", "error");
        saveFailing = true;
        scheduleAutoSave(10000);
        return false;
    }
}

function scheduleAutoSave(delay = AUTOSAVE_MS) {
    if (!currentId) return;
    clearAutoSaveTimer();
    autoSaveTimer = setTimeout(() => {
        autoSaveTimer = null;
        if (dirty && currentId) void saveCurrent();
    }, delay);
}

async function togglePinDesk() {
    if (!currentId) return;
    const idx = fileSummaries.findIndex((x) => Number(x.id) === Number(currentId));
    const cur = idx >= 0 ? fileSummaries[idx] : null;
    const next = !(cur && cur.pinned);
    try {
        const res = await fetch("/desk-files/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: currentId, pinned: next })
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (idx >= 0) {
            fileSummaries[idx] = mergeSummaryFromData(data);
        }
        sortSummariesInPlace();
        applyPinUI(Boolean(data.pinned));
        renderList();
        showToast(next ? "Pinned" : "Unpinned", "success");
    } catch {
        showToast("Could not update pin", "error");
    }
}

/** Opens Notebook with note `id` selected (command palette search results). */
/** Opens a card's editor from anywhere (switching to the board first). */
export async function openCardById(id) {
    await ensureBoardPrimaryView();
    const card = document.querySelector(`.board .card[data-id="${CSS.escape(String(id))}"]`);
    if (!card) {
        showToast("That card isn't on the board (it may be archived or deleted)", "info");
        return;
    }
    const { openEditModal } = await import("./cards.js");
    card.scrollIntoView({ block: "center" });
    openEditModal(card);
}

export async function openDeskFileById(id) {
    await openDeskFiles();
    await selectFile(Number(id));
}

async function selectFile(id) {
    const numId = Number(id);
    if (!Number.isFinite(numId)) return;

    clearAutoSaveTimer();
    if (dirty && currentId != null) {
        const ok = await saveCurrent();
        if (!ok) return;
    }

    setDeskEditorBusy(true);
    currentId = numId;
    try {
        const res = await fetch(`/desk-files/${numId}`, { cache: "no-store" });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (titleInput) titleInput.value = data.title || "";
        if (bodyInput) bodyInput.value = data.body || "";
        if (folderInput) folderInput.value = data.folder || "";
        syncNoteFolderTriggerLabel();
        dirty = false;
        setSaveState("saved", { serverUpdatedAt: data.updatedAt });
        updateFooterStats();
        applyPinUI(Boolean(data.pinned));

        const idx = fileSummaries.findIndex((x) => Number(x.id) === numId);
        if (idx >= 0) {
            fileSummaries[idx] = mergeSummaryFromData(data);
            sortSummariesInPlace();
        }

        renderList();
        syncEditorEnabled();
        const focusBefore = document.activeElement;
        await showNoteEditor(data.kind);
        // Put the cursor in the note, unless you've already moved on while it loaded (opened its menu, say):
        // taking focus then would close that menu under your click
        const moved = document.activeElement !== focusBefore && document.activeElement !== document.body;
        if (!moved) richEditorHandle?.focus();
    } catch {
        showToast("Could not load file", "error");
        await clearDeskEditorSelection();
        renderList();
    } finally {
        setDeskEditorBusy(false);
    }
}

/**
 * @param {{ kind?: "note" | "sheet"; file?: File }} [opts] a spreadsheet note, optionally filled from an .xlsx / .ods / .csv file
 */
async function createNew({ kind = "note", file, template } = {}) {
    clearAutoSaveTimer();
    if (dirty && currentId != null) {
        const ok = await saveCurrent();
        if (!ok) return;
    }
    const folder = newFileFolderFromFilter();
    const start = template ? buildNoteTemplate(template) : null;
    try {
        const res = await fetch("/desk-files/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                title: start ? cleanNoteTitle(start.title) : file ? file.name.replace(/\.[^.]+$/, "") || "Untitled" : "Untitled",
                body: start ? start.body : "",
                folder,
                kind: kind === "sheet" ? "sheet" : undefined
            })
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        const merged = mergeSummaryFromData(data);
        fileSummaries.push(merged);
        sortSummariesInPlace();
        if (start) {
            // A template: open it like any note, with the cursor at the end of the title
            currentId = null;
            await selectFile(Number(data.id));
            renderList();
            // Show the dash so the name can be typed straight after it
            if (titleInput) titleInput.value = start.title;
            titleInput?.focus();
            titleInput?.setSelectionRange(titleInput.value.length, titleInput.value.length);
            showToast(`New ${NOTE_TEMPLATES[template].label.toLowerCase()}`, "success");
            return;
        }
        currentId = data.id;
        if (titleInput) titleInput.value = data.title || "";
        if (bodyInput) bodyInput.value = "";
        if (folderInput) folderInput.value = data.folder || "";
        syncNoteFolderTriggerLabel();
        dirty = false;
        setSaveState("saved", { serverUpdatedAt: data.updatedAt });
        updateFooterStats();
        applyPinUI(false);
        refreshDeskFolderMenus();
        renderList();
        titleInput?.focus();
        titleInput?.select();
        syncEditorEnabled();
        await showNoteEditor(data.kind);
        if (file && sheetHandle) {
            try {
                const rows = await sheetHandle.importFile(file);
                await saveCurrent();
                showToast(`Opened ${file.name}: ${rows} row${rows === 1 ? "" : "s"}`, "success");
            } catch {
                showToast("That file couldn't be read as a spreadsheet.", "error");
            }
            return;
        }
        showToast(data.kind === "sheet" ? "New spreadsheet created" : "New note created", "success");
    } catch {
        showToast("Could not create file", "error");
    }
}

async function deleteFileById(rawId) {
    const numId = Number(rawId);
    if (!Number.isFinite(numId)) return;
    openDeskFileDeleteModal(numId);
}

async function deleteCurrent() {
    if (!currentId) return;
    await deleteFileById(currentId);
}

export function initDeskFiles() {
    boardWorkspace = document.getElementById("boardWorkspace");
    deskWorkspace = document.getElementById("deskFilesWorkspace");
    listEl = document.getElementById("deskFilesList");
    searchEl = document.getElementById("deskFilesSearch");
    folderInput = document.getElementById("deskFilesFolderInput");
    noteFolderDdRoot = document.getElementById("deskFilesNoteFolderDd");
    noteFolderDdTrigger = document.getElementById("deskFilesNoteFolderDdTrigger");
    noteFolderDdMenu = document.getElementById("deskFilesNoteFolderDdList");
    noteFolderDdValueEl = document.getElementById("deskFilesNoteFolderDdValue");
    titleInput = document.getElementById("deskFilesTitleInput");
    bodyInput = document.getElementById("deskFilesBodyInput");
    deleteBtn = document.getElementById("deskFilesDeleteBtn");
    saveStateEl = document.getElementById("deskFilesSaveState");
    deskLastSavedEl = document.getElementById("deskFilesLastSaved");
    updateDeskLastSavedLabel();
    startDeskLastSavedTicker();
    statsEl = document.getElementById("deskFilesStats");
    pinBtn = document.getElementById("deskFilesPinBtn");
    closeNoteBtn = document.getElementById("deskFilesCloseNoteBtn");
    richRootEl = document.getElementById("deskFilesRichRoot");
    editorFrame = document.getElementById("deskFilesEditorFrame");

    let savedZoomPct = 100;
    try {
        savedZoomPct = clampDeskEditorZoomPct(localStorage.getItem(EDITOR_ZOOM_LS_KEY));
        // The old text-size menu (Small … Extra large) is now part of zoom: fold a saved size in once
        const oldScale = Number(normalizeRichFontScale(localStorage.getItem(RICH_FONT_SCALE_LS_KEY)));
        if (oldScale !== 1) {
            savedZoomPct = clampDeskEditorZoomPct(Math.round((savedZoomPct * oldScale) / EDITOR_ZOOM_STEP) * EDITOR_ZOOM_STEP);
        }
        localStorage.removeItem(RICH_FONT_SCALE_LS_KEY);
    } catch {
        /* ignore */
    }
    applyDeskEditorZoom(savedZoomPct);
    document.getElementById("deskFilesZoomOut")?.addEventListener("click", () => stepDeskEditorZoom(-1));
    document.getElementById("deskFilesZoomIn")?.addEventListener("click", () => stepDeskEditorZoom(1));
    document.getElementById("deskFilesZoomValue")?.addEventListener("click", () => applyDeskEditorZoom(100));
    // Toolbar: Insert image (file picker); paste and drop are handled in note-images.js
    const imageInput = document.getElementById("deskFilesImageInput");
    const insertMenuBtn = document.getElementById("deskFilesInsertMenuBtn");
    if (insertMenuBtn) initDropMenu(insertMenuBtn, document.getElementById("deskFilesInsertMenu"));
    // Copy, compare and print live in the ⋯ menu; delete has its own button beside the star
    const noteMenuBtn = document.getElementById("deskFilesNoteMenuBtn");
    if (noteMenuBtn) initDropMenu(noteMenuBtn, document.getElementById("deskFilesNoteMenu"));
    document.getElementById("deskFilesImageBtn")?.addEventListener("click", () => imageInput?.click());
    imageInput?.addEventListener("change", async () => {
        const editor = richEditorHandle?.getEditor?.();
        if (editor && imageInput.files?.length) await insertImages(editor, imageInput.files);
        imageInput.value = "";
    });

    // card:/note: links in a note open the card (on the board) or the note
    richRootEl?.addEventListener("click", (e) => {
        const a = e.target.closest?.("a[href]");
        const target = a && parseInternalHref(a.getAttribute("href"));
        if (!target) return;
        e.preventDefault();
        if (target.kind === "note") void selectFile(target.id);
        else void openCardById(target.id);
    });

    // The text column is narrower than the editor; a click in the margin still puts the cursor in the note
    richRootEl?.addEventListener("mousedown", (e) => {
        if (e.target === richRootEl && richEditorHandle) {
            e.preventDefault();
            richEditorHandle.getEditor?.().commands.focus("end");
        }
    });

    const KNOWN_VIEWS = [
        "board",
        "desk-files",
        "note-compare",
        "music",
        "link-library",
        "calendar",
        "review",
        "people",
        "focus-timer"
    ];
    let initial = "board";
    try {
        const saved = localStorage.getItem(PRIMARY_VIEW_KEY);
        if (KNOWN_VIEWS.includes(saved)) initial = saved;
        else if (saved === "history") initial = "review";
        else if (saved === "snippets" || saved === "scratchpad") initial = "desk-files";
    } catch {
        /* ignore */
    }

    const fromHash = primaryViewFromHash();
    if (fromHash) initial = fromHash;

    openPrimaryView(initial);
    syncBoardSearchForPrimaryView();

    document.getElementById("boardWorkspaceBtn")?.addEventListener("click", async () => {
        await ensureBoardPrimaryView();
        setPrimaryView("board");
    });
    // Snippets live here now: Copy puts the open note's text on the clipboard.
    document.getElementById("deskFilesCopyBtn")?.addEventListener("click", async () => {
        const text = bodyInput?.value ?? "";
        try {
            await navigator.clipboard.writeText(text);
            showToast("Note copied", "success");
        } catch {
            showToast("Could not copy — the browser blocked clipboard access", "error");
        }
    });
    document.getElementById("deskFilesCompareBtn")?.addEventListener("click", async () => {
        const text = bodyInput?.value ?? "";
        if (dirty && currentId) await saveCurrent();
        const m = await import("./note-compare.js");
        m.openNoteCompare({ left: text });
    });
    document.getElementById("deskFilesBtn")?.addEventListener("click", () => void openDeskFiles());
    document.getElementById("deskFilesMobileBtn")?.addEventListener("click", () => void openDeskFiles());
    window.addEventListener("hashchange", () => {
        const v = primaryViewFromHash();
        if (!v) return;
        if (v === "board") {
            void ensureBoardPrimaryView();
            return;
        }
        openPrimaryView(v);
    });

    noteFolderDdTrigger?.addEventListener("click", (e) => {
        e.stopPropagation();
        setNoteFolderDdOpen(!isNoteFolderDdOpen());
    });
    noteFolderDdTrigger?.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setNoteFolderDdOpen(!isNoteFolderDdOpen());
        }
    });
    noteFolderDdMenu?.addEventListener("click", (e) => {
        const opt = e.target.closest(".desk-files-folder-dd-option");
        if (!opt || !noteFolderDdMenu.contains(opt)) return;
        const v = opt.getAttribute("data-value") ?? "";
        applyNoteFolderChoice(v);
    });
    noteFolderDdMenu?.addEventListener("keydown", (e) => {
        const inp = e.target.closest(".desk-files-note-folder-dd-new");
        if (!inp || !noteFolderDdMenu?.contains(inp)) return;
        if (e.key !== "Enter") return;
        e.preventDefault();
        e.stopPropagation();
        const v = inp.value.trim();
        if (!v) return;
        applyNoteFolderChoice(v);
        inp.value = "";
    });
    document.addEventListener("mousedown", (e) => {
        if (isNoteFolderDdOpen() && noteFolderDdRoot && !noteFolderDdRoot.contains(e.target)) {
            setNoteFolderDdOpen(false);
        }
    });

    searchEl?.addEventListener("input", () => renderList());

    document.getElementById("deskFilesNewBtn")?.addEventListener("click", () => void createNew());
    document.getElementById("deskFilesEmptyNewBtn")?.addEventListener("click", () => void createNew());
    const newMenuBtn = document.getElementById("deskFilesNewMenuBtn");
    if (newMenuBtn) initDropMenu(newMenuBtn, document.getElementById("deskFilesNewMenu"));
    const sheetFileInput = document.getElementById("deskFilesSheetFileInput");
    document.getElementById("deskFilesNewSheetBtn")?.addEventListener("click", () => void createNew({ kind: "sheet" }));
    for (const btn of document.querySelectorAll("[data-note-template]"))
        btn.addEventListener("click", () => void createNew({ template: btn.dataset.noteTemplate }));
    document.getElementById("deskFilesOpenSheetBtn")?.addEventListener("click", () => {
        if (!sheetFileInput) return;
        sheetFileInput.dataset.mode = "new";
        sheetFileInput.click();
    });
    sheetFileInput?.addEventListener("change", async () => {
        const file = sheetFileInput.files?.[0];
        const mode = sheetFileInput.dataset.mode;
        sheetFileInput.value = "";
        if (!file) return;
        if (mode === "replace" && sheetHandle) {
            try {
                await sheetHandle.importFile(file);
                showToast(`Replaced with ${file.name}`, "success");
            } catch {
                showToast("That file couldn't be read as a spreadsheet.", "error");
            }
        } else await createNew({ kind: "sheet", file });
    });
    const sheetFileBtn = document.getElementById("deskFilesSheetFileBtn");
    if (sheetFileBtn) initDropMenu(sheetFileBtn, document.getElementById("deskFilesSheetFileMenu"));
    document.getElementById("deskFilesSheetToolbar")?.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-sheet-cmd]");
        if (btn && !btn.disabled) void runSheetCmd(btn.dataset.sheetCmd);
    });
    document.getElementById("deskFilesRecent")?.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-id]");
        if (btn) void selectFile(btn.dataset.id);
    });

    if (listEl) {
        initNoteFolders(listEl, {
            move: moveNoteToFolder,
            rename: renameFolder,
            redraw: renderList,
            folders: () => folderPaths,
            newNote: (folder) => {
                newNoteFolder = folder;
                revealFolder(folder);
                void createNew();
            },
            newFolder: (parent) => void createFolder(parent),
            remove: (folder) => void deleteFolder(folder)
        });
    }
    document.getElementById("deskFilesNewFolderBtn")?.addEventListener("click", () => void createFolder());
    listEl?.addEventListener("click", (e) => {
        const foldBtn = e.target.closest(".desk-files-folder-toggle");
        if (foldBtn && listEl.contains(foldBtn)) {
            e.preventDefault();
            const key = foldBtn.getAttribute("data-folder-key");
            if (key != null && key !== "") toggleFolderGroup(key);
            return;
        }
        const delBtn = e.target.closest(".desk-files-list-delete");
        if (delBtn) {
            e.preventDefault();
            e.stopPropagation();
            const id = delBtn.getAttribute("data-id");
            if (id) void deleteFileById(id);
            return;
        }
        if (e.target.closest("[data-scratch-create]")) {
            void createScratchpad();
            return;
        }
        const btn = e.target.closest(".desk-files-list-item");
        if (!btn) return;
        const id = btn.getAttribute("data-id");
        if (id) void selectFile(id);
    });

    deleteBtn?.addEventListener("click", () => void deleteCurrent());

    pinBtn?.addEventListener("click", () => void togglePinDesk());

    closeNoteBtn?.addEventListener("click", () => void closeNoteFromView());

    deskWorkspace?.addEventListener("click", (e) => {
        const btn = e.target.closest(".desk-files-insert-btn");
        if (!btn || !deskWorkspace.contains(btn) || btn.disabled) return;
        const block = btn.getAttribute("data-desk-block");
        if (block) return void insertDeskBlock(block);
        const ins = btn.getAttribute("data-desk-insert");
        if (ins != null) void insertIntoDeskNoteBody(ins);
    });

    const deskDelModal = getDeskFileDeleteModal();
    deskDelModal?.addEventListener("click", (e) => {
        if (e.target === deskDelModal) closeDeskFileDeleteModal();
    });
    document.getElementById("deskFileDeleteCancel")?.addEventListener("click", () => closeDeskFileDeleteModal());
    document.getElementById("deskFileDeleteConfirm")?.addEventListener("click", () => {
        const numId = pendingDeskDeleteId;
        if (numId == null) return;
        closeDeskFileDeleteModal();
        void (async () => {
            try {
                const snap = await fetchDeskNoteSnapshotForUndo(numId);
                const ok = await executeDeskFileDelete(numId, { silentSuccess: true });
                if (ok) recordDeskFileDeleteUndo(snap);
            } catch {
                showToast("Could not delete", "error");
            }
        })();
    });

    const markDirtyAndSchedule = () => {
        if (!currentId) return;
        dirty = true;
        setSaveState("dirty");
        updateFooterStats();
        scheduleAutoSave();
    };

    titleInput?.addEventListener("input", markDirtyAndSchedule);
    bodyInput?.addEventListener("input", markDirtyAndSchedule);

    window.addEventListener("beforeunload", (e) => {
        if (dirty && currentId && isDeskFilesOpen()) {
            e.preventDefault();
            e.returnValue = "";
        }
    });

    syncEditorEnabled();

    refreshDeskFolderMenus();

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && getDeskFileDeleteModal()?.classList.contains("open")) {
            e.preventDefault();
            closeDeskFileDeleteModal();
            return;
        }
        if (!isDeskFilesOpen()) return;

        if (e.key === "Escape" && isNoteFolderDdOpen()) {
            e.preventDefault();
            setNoteFolderDdOpen(false);
            noteFolderDdTrigger?.focus();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key === "s") {
            const t = e.target;
            if (
                t === titleInput ||
                t === bodyInput ||
                t === noteFolderDdTrigger ||
                (richRootEl && richRootEl.contains(t)) ||
                deskWorkspace?.contains(t)
            ) {
                e.preventDefault();
                void saveCurrent();
            }
        }
    });
}
