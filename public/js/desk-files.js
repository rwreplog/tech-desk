import { escapeAttr, escapeHtml } from "./labels.js";
import { showToast, workspaceEmptyStateHtml, listLoadingSkeletonHtml } from "./ui.js";
import { recordDeskFileDeleteUndo } from "./destructive-undo.js";

export const PRIMARY_VIEW_KEY = "kanban-primary-view";

/** @returns {"board"|"desk-files"|"note-compare"|"music"|"link-library"|"calendar"|"history"|"snippets"|"people"|"focus-timer"|"habits"|"scratchpad"|null} */
function primaryViewFromHash() {
    const h = (typeof location !== "undefined" && location.hash ? location.hash : "")
        .replace(/^#/, "")
        .trim()
        .toLowerCase();
    if (h === "desk-files" || h === "desk") return "desk-files";
    if (h === "music") return "music";
    if (h === "note-compare" || h === "compare") return "note-compare";
    if (h === "links" || h === "link-library" || h === "bookmarks") return "link-library";
    if (h === "calendar" || h === "pto") return "calendar";
    if (h === "history" || h === "archive" || h === "activity" || h.startsWith("history/")) return "history";
    if (h === "snippets" || h === "snippet") return "snippets";
    if (h === "people" || h === "roster" || h === "team") return "people";
    if (h === "focus-timer" || h === "timer" || h === "pomodoro") return "focus-timer";
    if (h === "habits" || h === "habit") return "habits";
    if (h === "scratch" || h === "scratchpad") return "scratchpad";
    if (h === "board") return "board";
    return null;
}

/** @returns {"archive"|"activity"|null} */
export function historyTabFromHash() {
    const h = (typeof location !== "undefined" && location.hash ? location.hash : "")
        .replace(/^#/, "")
        .trim()
        .toLowerCase();
    if (h === "activity" || h === "history/activity") return "activity";
    if (h === "archive" || h === "history/archive") return "archive";
    return null;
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
                history: "#history",
                snippets: "#snippets",
                people: "#people",
                "focus-timer": "#focus-timer",
                habits: "#habits",
                scratchpad: "#scratchpad"
            };
            const next = map[view];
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

let boardWorkspace;
let deskWorkspace;
let listEl;
let searchEl;
/** Folder section keys (`__unfiled__` or folder name); presence = expanded in sidebar tree (default: all collapsed). */
let expandedFolderKeys = new Set();
let folderInput;
let titleInput;
let bodyInput;
let saveBtn;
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
let richFontSizeEl;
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
    const displayName =
        Number(numId) === Number(currentId) ? (titleInput?.value?.trim() || fromList) : fromList;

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
        pinned: Boolean(j.pinned)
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

function applyRichEditorFontScale(scale) {
    const s = normalizeRichFontScale(scale);
    if (richRootEl) richRootEl.style.setProperty("--desk-tiptap-scale", s);
    if (richFontSizeEl) richFontSizeEl.value = s;
}

function clampDeskEditorZoomPct(raw) {
    const v = Math.round(Number(raw));
    if (!Number.isFinite(v)) return 100;
    return Math.min(EDITOR_ZOOM_MAX, Math.max(EDITOR_ZOOM_MIN, v));
}

/** Whole editor frame zoom (CSS `zoom`); separate from rich-text font size. */
function applyDeskEditorZoom(pct) {
    const p = clampDeskEditorZoomPct(pct);
    if (editorFrame) editorFrame.style.zoom = `${p}%`;
    const zr = document.getElementById("deskFilesZoomRange");
    if (zr instanceof HTMLInputElement) {
        zr.value = String(p);
        zr.setAttribute("aria-valuetext", `${p}%`);
    }
    const zv = document.getElementById("deskFilesZoomValue");
    if (zv) zv.textContent = `${p}%`;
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
        case "link": {
            const prev = editor.getAttributes("link").href;
            const url = window.prompt("Link URL", prev || "https://");
            if (url === null) break;
            const t = String(url).trim();
            if (t === "") chain.extendMarkRange("link").unsetLink().run();
            else chain.extendMarkRange("link").setLink({ href: t }).run();
            break;
        }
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

function destroyRichEditor() {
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
    richEditorHandle = mountDeskRichEditor({
        root: richRootEl,
        textarea: bodyInput,
        initialMarkdown: bodyInput.value,
        placeholder:
            "Write something worth keeping — meeting notes, specs, scratch ideas… (Ctrl+S to save)",
        onMarkdownChange: () => {
            if (!currentId) return;
            dirty = true;
            setSaveState("dirty");
            updateFooterStats();
            scheduleAutoSave();
        }
    });
    if (richEditorHandle?.getEditor) {
        bindDeskRichToolbar(richEditorHandle.getEditor());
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

/** True when `text` is a task-list markdown starter (use markdown insert so it parses as a task). */
function deskInsertPrefersMarkdown(text) {
    return /^\s*-\s*\[/.test(String(text));
}

/** Inserts into the open note (TipTap / markdown storage). */
async function insertIntoDeskNoteBody(text) {
    if (!bodyInput || text == null || text === "") return;
    if (!currentId) return;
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
    const lines = text === "" ? 0 : text.split(/\n/).length;
    const chars = text.length;
    const words = text.trim() === "" ? 0 : text.trim().split(/\s+/).filter(Boolean).length;
    statsEl.textContent = `${words} words · ${chars} chars · ${lines} lines`;
}

function refreshDeskFolderMenus() {
    if (isNoteFolderDdOpen()) buildNoteFolderDdMenu();
}

function isFolderGroupExpanded(key) {
    return expandedFolderKeys.has(key);
}

function toggleFolderGroup(key) {
    if (expandedFolderKeys.has(key)) expandedFolderKeys.delete(key);
    else expandedFolderKeys.add(key);
    renderList();
}

function newFileFolderFromFilter() {
    return "";
}

function sortedUniqueFolderNames() {
    return [...new Set(fileSummaries.map((f) => f.folder).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b)
    );
}

function syncNoteFolderTriggerLabel() {
    if (!noteFolderDdValueEl) return;
    const v = folderInput?.value != null ? String(folderInput.value).trim() : "";
    noteFolderDdValueEl.textContent = v === "" ? "Unfiled" : v;
}

function buildNoteFolderDdMenu() {
    if (!noteFolderDdMenu) return;
    const cur = folderInput?.value != null ? String(folderInput.value).trim() : "";
    const names = sortedUniqueFolderNames();
    const rows = [
        `<li class="desk-files-folder-dd-option" role="option" data-value="" aria-selected="${cur === "" ? "true" : "false"}">Unfiled</li>`,
        ...names.map(
            (n) =>
                `<li class="desk-files-folder-dd-option" role="option" data-value="${escapeAttr(n)}" aria-selected="${n === cur ? "true" : "false"}">${escapeHtml(n)}</li>`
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
    const v = raw != null ? String(raw).trim() : "";
    const prev = String(folderInput.value);
    folderInput.value = v;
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

function syncDeskEditorEmptyOverlay() {
    const emptyEl = document.getElementById("deskFilesEditorEmpty");
    const on = currentId != null;
    if (emptyEl) emptyEl.hidden = on;
    editorFrame?.classList.toggle("desk-files-editor-frame--no-note", !on);
    document.getElementById("deskFilesEditorColumn")?.classList.toggle("desk-files-editor-column--no-note", !on);
}

function syncEditorEnabled() {
    const on = currentId != null;
    if (!on) {
        destroyRichEditor();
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
    if (saveBtn) saveBtn.disabled = !on;
    if (folderInput) folderInput.disabled = !on;
    if (noteFolderDdTrigger) noteFolderDdTrigger.disabled = !on;
    if (!on) setNoteFolderDdOpen(false);
    if (pinBtn) pinBtn.disabled = !on;
    if (closeNoteBtn) closeNoteBtn.disabled = !on;
    if (deleteBtn) deleteBtn.disabled = !on;
    document.querySelectorAll(".desk-files-insert-btn").forEach((b) => {
        b.disabled = !on;
    });
    document.querySelectorAll("#deskFilesRichToolbar .desk-files-rich-tool").forEach((b) => {
        b.disabled = !on;
    });
    if (richFontSizeEl) richFontSizeEl.disabled = !on;
    syncDeskEditorEmptyOverlay();
}

function syncBoardSearchForPrimaryView() {
    const input = document.getElementById("searchInput");
    const wrap = document.querySelector(".navbar-search");
    if (!input || !wrap) return;
    const view = document.body?.dataset?.primaryView || "board";
    const phBoard = input.getAttribute("data-placeholder-board") || input.placeholder;
    const phDesk = input.getAttribute("data-placeholder-desk") || "Notebook: use sidebar search";
    const phLinks = input.getAttribute("data-placeholder-links") || "Link library: use search in the Links workspace";
    if (view === "desk-files") {
        input.placeholder = phDesk;
        input.disabled = true;
        input.setAttribute("aria-disabled", "true");
        wrap.classList.add("navbar-search--desk-disabled");
    } else if (view === "link-library") {
        input.placeholder = phLinks;
        input.disabled = true;
        input.setAttribute("aria-disabled", "true");
        wrap.classList.add("navbar-search--desk-disabled");
    } else {
        input.placeholder = phBoard;
        input.disabled = false;
        input.removeAttribute("aria-disabled");
        wrap.classList.remove("navbar-search--desk-disabled");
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
    const isHistory = view === "history";
    const isSnippets = view === "snippets";
    const isPeople = view === "people";
    const isFocusTimer = view === "focus-timer";
    const isHabits = view === "habits";
    const isScratchpad = view === "scratchpad";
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
    const historyEl = document.getElementById("historyWorkspace");
    if (historyEl) historyEl.hidden = !isHistory;
    const snippetsEl = document.getElementById("snippetsWorkspace");
    if (snippetsEl) snippetsEl.hidden = !isSnippets;
    const peopleEl = document.getElementById("peopleWorkspace");
    if (peopleEl) peopleEl.hidden = !isPeople;
    const focusTimerEl = document.getElementById("focusTimerWorkspace");
    if (focusTimerEl) focusTimerEl.hidden = !isFocusTimer;
    const habitsEl = document.getElementById("habitsWorkspace");
    if (habitsEl) habitsEl.hidden = !isHabits;
    const scratchpadEl = document.getElementById("scratchpadWorkspace");
    if (scratchpadEl) scratchpadEl.hidden = !isScratchpad;
    try {
        /* After hidden flags so music embed layout sees the correct workspace visibility. */
        window.dispatchEvent(new CustomEvent("kanban:music-view-visibility", { detail: { visible: isMusic } }));
    } catch {
        /* ignore */
    }
    document.getElementById("deskFilesBtn")?.classList.toggle("active", isDesk);
    document.getElementById("noteCompareBtn")?.classList.toggle("active", isCompare);
    document.getElementById("musicPlayerBtn")?.classList.toggle("active", isMusic);
    document.getElementById("linkLibraryBtn")?.classList.toggle("active", isLinkLib);
    document.getElementById("calendarWorkspaceBtn")?.classList.toggle("active", isCalendar);
    document.getElementById("historyWorkspaceBtn")?.classList.toggle("active", isHistory);
    document.getElementById("snippetsWorkspaceBtn")?.classList.toggle("active", isSnippets);
    document.getElementById("peopleWorkspaceBtn")?.classList.toggle("active", isPeople);
    document.getElementById("focusTimerWorkspaceBtn")?.classList.toggle("active", isFocusTimer);
    document.getElementById("habitsWorkspaceBtn")?.classList.toggle("active", isHabits);
    document.getElementById("scratchpadWorkspaceBtn")?.classList.toggle("active", isScratchpad);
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
    if (v === "link-library" || v === "history" || v === "calendar" || v === "snippets" || v === "people" || v === "focus-timer" || v === "habits" || v === "scratchpad") {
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
    deskLastSavedEl.textContent = `Last saved ${formatDeskSavedAgo(deskLastSavedAt)}`;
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

function formatRelative(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    return sameDay
        ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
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

async function fetchList() {
    const res = await fetch("/desk-files", { cache: "no-store" });
    if (!res.ok) throw new Error("List failed");
    const raw = await res.json();
    fileSummaries = Array.isArray(raw) ? raw.map(normalizeSummary) : [];
}

function deskNoteRowHtml(f) {
    const title = f.title || "Untitled";
    const safeTitle = escapeHtml(title);
    const active = Number(f.id) === Number(currentId);
    const pinIcon = f.pinned
        ? '<span class="desk-files-list-pinned" title="Pinned"><i data-lucide="star" class="icon-sm" aria-hidden="true"></i></span>'
        : "";
    const dateStr = formatRelative(f.updatedAt);
    return `
        <li class="desk-files-list-row">
            <div class="desk-files-list-item-wrap${active ? " is-active" : ""}">
                <button type="button" class="desk-files-list-item" data-id="${f.id}">
                    <span class="desk-files-list-item-top">
                        ${pinIcon ? `<span class="desk-files-list-pin-slot">${pinIcon}</span>` : ""}
                        <span class="desk-files-list-title">${safeTitle}</span>
                    </span>
                    <span class="desk-files-list-item-meta">
                        <span class="desk-files-list-date">${dateStr || "—"}</span>
                    </span>
                </button>
                <button type="button" class="desk-files-list-delete" data-id="${f.id}" title="Delete note" aria-label="Delete ${escapeAttr(title)}"><i data-lucide="trash-2" class="icon-sm" aria-hidden="true"></i></button>
            </div>
        </li>`;
}

function groupSummariesByFolder(filtered) {
    const unfiled = [];
    const named = new Map();
    for (const f of filtered) {
        const name = (f.folder || "").trim();
        if (!name) unfiled.push(f);
        else {
            if (!named.has(name)) named.set(name, []);
            named.get(name).push(f);
        }
    }
    const names = [...named.keys()].sort((a, b) => a.localeCompare(b));
    return { unfiled, names, named };
}

function renderList() {
    if (!listEl) return;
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
            icon: "file-text",
            messageHtml: "No notes yet.",
            hintHtml: "Use New note to capture ideas, meeting notes, or drafts.",
            ctaHtml: '<button type="button" class="workspace-empty-cta" data-desk-empty-new><i data-lucide="plus" class="icon-sm"></i> New note</button>'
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

    const { unfiled, names, named } = groupSummariesByFolder(filtered);
    const blocks = [];
    let panelIdx = 0;

    function pushGroup(key, label, files) {
        if (files.length === 0) return;
        const expanded = isFolderGroupExpanded(key);
        const panelId = `deskFilesFolderPanel-${panelIdx++}`;
        const chevronIcon = expanded ? "chevron-down" : "chevron-right";
        blocks.push(`
      <section class="desk-files-folder-block${expanded ? "" : " is-collapsed"}">
        <button type="button" class="desk-files-folder-toggle" aria-expanded="${expanded ? "true" : "false"}" aria-controls="${panelId}" data-folder-key="${escapeAttr(key)}">
          <span class="desk-files-folder-toggle-chevron" aria-hidden="true"><i data-lucide="${chevronIcon}" class="icon-sm"></i></span>
          <span class="desk-files-folder-toggle-label">${escapeHtml(label)}</span>
          <span class="desk-files-folder-toggle-count">${files.length}</span>
        </button>
        <ul id="${panelId}" class="desk-files-folder-notes" role="list" ${expanded ? "" : "hidden"}>
          ${files.map((f) => deskNoteRowHtml(f)).join("")}
        </ul>
      </section>`);
    }

    pushGroup("__unfiled__", "Unfiled", unfiled);
    for (const name of names) {
        pushGroup(name, name, named.get(name) || []);
    }

    listEl.innerHTML = blocks.join("");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: listEl });
    syncSidebarCount();
}

async function saveCurrent() {
    if (!currentId) return false;
    clearAutoSaveTimer();
    const title = titleInput?.value?.trim() || "Untitled";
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
        setSaveState("saved", { serverUpdatedAt: data.updatedAt });
        updateFooterStats();
        refreshDeskFolderMenus();
        renderList();
        applyPinUI(Boolean(data.pinned));
        return true;
    } catch {
        setSaveState("dirty");
        showToast("Could not save file", "error");
        return false;
    }
}

function scheduleAutoSave() {
    if (!currentId) return;
    clearAutoSaveTimer();
    autoSaveTimer = setTimeout(() => {
        autoSaveTimer = null;
        if (dirty && currentId) void saveCurrent();
    }, AUTOSAVE_MS);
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
        await setDeskRichMode(true);
        richEditorHandle?.focus();
    } catch {
        showToast("Could not load file", "error");
        await clearDeskEditorSelection();
        renderList();
    } finally {
        setDeskEditorBusy(false);
    }
}

async function createNew() {
    clearAutoSaveTimer();
    if (dirty && currentId != null) {
        const ok = await saveCurrent();
        if (!ok) return;
    }
    const folder = newFileFolderFromFilter();
    try {
        const res = await fetch("/desk-files/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: "Untitled", body: "", folder })
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        const merged = mergeSummaryFromData(data);
        fileSummaries.push(merged);
        sortSummariesInPlace();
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
        await setDeskRichMode(true);
        showToast("New note created", "success");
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
    saveBtn = document.getElementById("deskFilesSaveBtn");
    deleteBtn = document.getElementById("deskFilesDeleteBtn");
    saveStateEl = document.getElementById("deskFilesSaveState");
    deskLastSavedEl = document.getElementById("deskFilesLastSaved");
    updateDeskLastSavedLabel();
    startDeskLastSavedTicker();
    statsEl = document.getElementById("deskFilesStats");
    pinBtn = document.getElementById("deskFilesPinBtn");
    closeNoteBtn = document.getElementById("deskFilesCloseNoteBtn");
    richRootEl = document.getElementById("deskFilesRichRoot");
    richFontSizeEl = /** @type {HTMLSelectElement | null} */ (document.getElementById("deskFilesRichFontSize"));
    editorFrame = document.getElementById("deskFilesEditorFrame");

    let savedRichScale = "1";
    try {
        savedRichScale = normalizeRichFontScale(localStorage.getItem(RICH_FONT_SCALE_LS_KEY));
    } catch {
        /* ignore */
    }
    applyRichEditorFontScale(savedRichScale);
    richFontSizeEl?.addEventListener("change", () => {
        const v = richFontSizeEl?.value ?? "1";
        applyRichEditorFontScale(v);
        try {
            localStorage.setItem(RICH_FONT_SCALE_LS_KEY, normalizeRichFontScale(v));
        } catch {
            /* ignore */
        }
    });

    let savedZoomPct = 100;
    try {
        savedZoomPct = clampDeskEditorZoomPct(localStorage.getItem(EDITOR_ZOOM_LS_KEY));
    } catch {
        /* ignore */
    }
    applyDeskEditorZoom(savedZoomPct);
    const zoomRange = document.getElementById("deskFilesZoomRange");
    if (zoomRange instanceof HTMLInputElement) {
        zoomRange.addEventListener("input", () => applyDeskEditorZoom(zoomRange.value));
    }
    document.getElementById("deskFilesZoomReset")?.addEventListener("click", () => applyDeskEditorZoom(100));

    let initial = "board";
    try {
        const s = localStorage.getItem(PRIMARY_VIEW_KEY);
        if (
            s === "desk-files" ||
            s === "board" ||
            s === "note-compare" ||
            s === "music" ||
            s === "link-library" ||
            s === "calendar" ||
            s === "history" ||
            s === "snippets" ||
            s === "people" ||
            s === "focus-timer" ||
            s === "habits" ||
            s === "scratchpad"
        )
            initial = s;
    } catch {
        /* ignore */
    }

    const fromHash = primaryViewFromHash();
    if (fromHash) initial = fromHash;

    try {
        if (initial === "habits" && localStorage.getItem("kanbanEnableHabitsWorkspace") !== "true") initial = "board";
        if (initial === "scratchpad" && localStorage.getItem("kanbanEnableScratchpadWorkspace") !== "true")
            initial = "board";
    } catch {
        /* ignore */
    }

    if (initial === "desk-files") {
        setPrimaryView("desk-files");
        void loadDeskFilesContent();
    } else if (initial === "note-compare") {
        setPrimaryView("note-compare");
    } else if (initial === "music") {
        setPrimaryView("music");
    } else if (initial === "link-library") {
        setPrimaryView("link-library");
        void import("./link-library.js").then((m) => m.loadLinkLibraryContent());
    } else if (initial === "calendar") {
        void import("./calendar-workspace.js").then((m) => m.openCalendarWorkspace());
    } else if (initial === "history") {
        const tab = historyTabFromHash();
        void import("./history-workspace.js").then((m) => m.openHistoryWorkspace(tab || undefined));
    } else if (initial === "snippets") {
        void import("./snippets-workspace.js").then((m) => m.openSnippetsWorkspace());
    } else if (initial === "people") {
        void import("./people-workspace.js").then((m) => m.openPeopleWorkspace());
    } else if (initial === "focus-timer") {
        void import("./focus-timer-workspace.js").then((m) => m.openFocusTimerWorkspace());
    } else if (initial === "habits") {
        void import("./habits-workspace.js").then((m) => m.openHabitsWorkspace());
    } else if (initial === "scratchpad") {
        void import("./scratchpad-workspace.js").then((m) => m.openScratchpadWorkspace());
    } else {
        setPrimaryView("board");
    }

    syncBoardSearchForPrimaryView();

    document.getElementById("boardWorkspaceBtn")?.addEventListener("click", async () => {
        await ensureBoardPrimaryView();
        setPrimaryView("board");
    });
    document.getElementById("deskFilesBtn")?.addEventListener("click", () => void openDeskFiles());
    document.getElementById("deskFilesMobileBtn")?.addEventListener("click", () => void openDeskFiles());
    window.addEventListener("hashchange", () => {
        const v = primaryViewFromHash();
        if (!v) return;
        if (v === "desk-files") {
            void openDeskFiles();
            return;
        }
        if (v === "board") {
            void ensureBoardPrimaryView();
            return;
        }
        if (v === "note-compare") {
            void import("./note-compare.js").then((m) => m.openNoteCompare());
            return;
        }
        if (v === "music") {
            void import("./music-player.js").then((m) => m.openMusicPlayer());
            return;
        }
        if (v === "link-library") {
            void import("./link-library.js").then((m) => m.openLinkLibrary());
            return;
        }
        if (v === "calendar") {
            void import("./calendar-workspace.js").then((m) => m.openCalendarWorkspace());
            return;
        }
        if (v === "history") {
            const tab = historyTabFromHash();
            void import("./history-workspace.js").then((m) => m.openHistoryWorkspace(tab || undefined));
            return;
        }
        if (v === "snippets") {
            void import("./snippets-workspace.js").then((m) => m.openSnippetsWorkspace());
            return;
        }
        if (v === "people") {
            void import("./people-workspace.js").then((m) => m.openPeopleWorkspace());
            return;
        }
        if (v === "focus-timer") {
            void import("./focus-timer-workspace.js").then((m) => m.openFocusTimerWorkspace());
            return;
        }
        if (v === "habits") {
            void import("./habits-workspace.js").then((m) => m.openHabitsWorkspace());
            return;
        }
        if (v === "scratchpad") {
            void import("./scratchpad-workspace.js").then((m) => m.openScratchpadWorkspace());
        }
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
        const btn = e.target.closest(".desk-files-list-item");
        if (!btn) return;
        const id = btn.getAttribute("data-id");
        if (id) void selectFile(id);
    });

    saveBtn?.addEventListener("click", () => void saveCurrent());

    deleteBtn?.addEventListener("click", () => void deleteCurrent());

    pinBtn?.addEventListener("click", () => void togglePinDesk());

    closeNoteBtn?.addEventListener("click", () => void closeNoteFromView());

    deskWorkspace?.addEventListener("click", (e) => {
        const btn = e.target.closest(".desk-files-insert-btn");
        if (!btn || !deskWorkspace.contains(btn) || btn.disabled) return;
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
