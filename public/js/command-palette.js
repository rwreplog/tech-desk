import { ensureBoardPrimaryView, setPrimaryView } from "./desk-files.js";
import { openEditModal } from "./cards.js";
import { openForm } from "./board.js";
import { escapeHtml } from "./labels.js";
import { userProfile } from "./profile.js";
import { toolResults } from "./desk-tools.js";
import { showToast } from "./ui.js";

/** @typedef {{ id: string, label: string, hint?: string, keywords?: string, icon: string, group: string, kbd?: string, run: () => void | Promise<void> }} PaletteCommand */

/** @type {PaletteCommand[]} */
let cachedDynamic = [];
let cacheAt = 0;
/** @type {PaletteCommand[]} */
let cachedRecent = [];
const CACHE_MS = 15_000;

let open = false;
/** @type {PaletteCommand[]} */
let filtered = [];
let activeIndex = 0;

function overlay() {
    return document.getElementById("commandPaletteOverlay");
}

function inputEl() {
    return document.getElementById("commandPaletteInput");
}

function listEl() {
    return document.getElementById("commandPaletteList");
}

function normalize(s) {
    return String(s || "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

function matches(cmd, query) {
    if (!query) return true;
    const hay = normalize(`${cmd.label} ${cmd.hint || ""} ${cmd.keywords || ""} ${cmd.group}`);
    const parts = query.split(" ").filter(Boolean);
    return parts.every((p) => hay.includes(p));
}

/** How well a command fits: the query starting a word of the label beats it inside the label, which beats a hint or keyword match. */
function matchScore(cmd, query) {
    const label = normalize(cmd.label);
    const parts = query.split(" ").filter(Boolean);
    let score = 0;
    for (const p of parts) {
        if (label.startsWith(p)) score += 4;
        else if (label.includes(` ${p}`) || label.includes(`(${p}`)) score += 3;
        else if (label.includes(p)) score += 2;
        else score += 1;
    }
    return score;
}

/** Best matches first, keeping each group together: groups go in order of their best match. */
function rankByMatch(cmds, query) {
    const scored = cmds.map((cmd, i) => ({ cmd, i, score: matchScore(cmd, query) }));
    const groupBest = new Map();
    for (const { cmd, score } of scored) groupBest.set(cmd.group, Math.max(groupBest.get(cmd.group) ?? 0, score));
    const groupFirst = new Map();
    scored.forEach(({ cmd, i }) => groupFirst.has(cmd.group) || groupFirst.set(cmd.group, i));
    return scored
        .sort(
            (a, b) =>
                groupBest.get(b.cmd.group) - groupBest.get(a.cmd.group) ||
                groupFirst.get(a.cmd.group) - groupFirst.get(b.cmd.group) ||
                b.score - a.score ||
                a.i - b.i
        )
        .map((x) => x.cmd);
}

async function goWorkspace(openFn) {
    closeCommandPalette();
    await openFn();
}

function clickNav(id) {
    closeCommandPalette();
    document.getElementById(id)?.click();
}

/** @returns {PaletteCommand[]} */
function staticCommands() {
    return [
        {
            id: "ws-board",
            label: "Board",
            hint: "Cards in columns",
            keywords: "home kanban columns",
            icon: "layout-dashboard",
            group: "Workspaces",
            run: async () => {
                closeCommandPalette();
                await ensureBoardPrimaryView();
                setPrimaryView("board");
            }
        },
        {
            id: "ws-notebook",
            label: "Notebook",
            hint: "Notes, snippets and scratchpad",
            keywords: "desk files notes snippets scratchpad",
            icon: "file-text",
            group: "Workspaces",
            run: () => goWorkspace(() => import("./desk-files.js").then((m) => m.openDeskFiles()))
        },
        {
            id: "ws-compare",
            label: "Compare",
            hint: "Line diff (Notebook)",
            keywords: "diff text compare notebook",
            icon: "git-compare",
            group: "Workspaces",
            run: () => goWorkspace(() => import("./note-compare.js").then((m) => m.openNoteCompare()))
        },
        {
            id: "ws-calendar",
            label: "Calendar",
            hint: "PTO, events and meetings",
            keywords: "pto holiday release meetings ics",
            icon: "calendar",
            group: "Workspaces",
            run: () => goWorkspace(() => import("./calendar-workspace.js").then((m) => m.openCalendarWorkspace()))
        },
        {
            id: "ws-people",
            label: "People",
            hint: "Team roster (Calendar)",
            keywords: "roster team calendar",
            icon: "users",
            group: "Workspaces",
            run: () => goWorkspace(() => import("./people-workspace.js").then((m) => m.openPeopleWorkspace()))
        },
        {
            id: "ws-links",
            label: "Links",
            hint: "Saved bookmarks",
            keywords: "bookmarks urls",
            icon: "bookmark",
            group: "Workspaces",
            run: () => goWorkspace(() => import("./link-library.js").then((m) => m.openLinkLibrary()))
        },
        ...(userProfile.enableMusic !== false
            ? [
                  {
                      id: "ws-music",
                      label: "Music",
                      hint: "YouTube playlists",
                      keywords: "audio player",
                      icon: "headphones",
                      group: "Workspaces",
                      run: () => goWorkspace(() => import("./music-player.js").then((m) => m.openMusicPlayer()))
                  }
              ]
            : []),
        {
            id: "ws-review",
            label: "Review",
            hint: "Today, this week, history and saved CSVs",
            keywords: "review standup weekly history archive activity exports csv",
            icon: "bar-chart-3",
            group: "Workspaces",
            run: () => goWorkspace(() => import("./review-workspace.js").then((m) => m.openReviewWorkspace()))
        },
        {
            id: "ws-history",
            label: "History",
            hint: "Review · archive and activity",
            keywords: "archive log activity",
            icon: "history",
            group: "Workspaces",
            run: () => goWorkspace(() => import("./review-workspace.js").then((m) => m.openReviewWorkspace("history")))
        },
        {
            id: "ws-timer",
            label: "Focus timer",
            hint: "Timed work session",
            keywords: "pomodoro timer focus",
            icon: "timer",
            group: "Workspaces",
            run: () => goWorkspace(() => import("./focus-timer-workspace.js").then((m) => m.openFocusTimerWorkspace()))
        },
        {
            id: "act-standup",
            label: "Daily standup",
            hint: "Review · Today",
            keywords: "standup morning today",
            icon: "sun",
            group: "Actions",
            run: () => goWorkspace(() => import("./review-workspace.js").then((m) => m.openReviewWorkspace("today")))
        },
        {
            id: "act-quickwin",
            label: "Quick win",
            hint: "Log a win",
            keywords: "trophy",
            icon: "trophy",
            group: "Actions",
            run: () => clickNav("quickWinBtn")
        },
        {
            id: "act-review",
            label: "Weekly review",
            hint: "Review · This week",
            keywords: "review friday week",
            icon: "bar-chart-3",
            group: "Actions",
            run: () => goWorkspace(() => import("./review-workspace.js").then((m) => m.openReviewWorkspace("week")))
        },
        {
            id: "act-new-card",
            label: "New card",
            hint: "Add to To Do",
            keywords: "create add task",
            icon: "plus",
            group: "Actions",
            kbd: "N",
            run: async () => {
                closeCommandPalette();
                await ensureBoardPrimaryView();
                setPrimaryView("board");
                openForm();
            }
        },
        {
            id: "act-help",
            label: "Help",
            hint: "Shortcuts and legend",
            keywords: "keyboard ?",
            icon: "circle-help",
            group: "Actions",
            kbd: "?",
            run: () => clickNav("kbdHintBtn")
        },
        {
            id: "act-settings",
            label: "Settings",
            hint: "Profile and preferences",
            keywords: "profile preferences",
            icon: "settings",
            group: "Actions",
            run: () => clickNav("profileBtn")
        }
    ];
}

/** @returns {PaletteCommand[]} */
function cardCommands() {
    return [...document.querySelectorAll(".board .card")].map((card, i) => {
        const title = card.dataset.title || card.querySelector(".card-title-text")?.textContent?.trim() || "Untitled";
        const col = card.closest(".column")?.dataset.column || "";
        return {
            id: `card-${i}-${title}`,
            label: title,
            hint: col ? `Card · ${col}` : "Card",
            keywords: `card ${col}`,
            icon: "square-kanban",
            group: "Cards",
            run: async () => {
                closeCommandPalette();
                await ensureBoardPrimaryView();
                setPrimaryView("board");
                const found = [...document.querySelectorAll(".board .card")].find((c) => c.dataset.title === title) || card;
                found.scrollIntoView({ behavior: "smooth", block: "nearest" });
                found.classList.add("kb-selected");
                openEditModal(found);
            }
        };
    });
}

/** The notes changed most recently, for the palette before anything is typed. @returns {Promise<PaletteCommand[]>} */
async function loadRecentNotes() {
    try {
        const res = await fetch("/desk-files", { cache: "no-store" });
        if (!res.ok) return [];
        const notes = await res.json();
        if (!Array.isArray(notes)) return [];
        return (
            notes
                // Scratchpad has its own row in the Notebook
                .filter(
                    (n) =>
                        n &&
                        n.id &&
                        String(n.title || "")
                            .trim()
                            .toLowerCase() !== "scratchpad"
                )
                .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
                .slice(0, 4)
                .map((n) => ({
                    id: `recent-${n.id}`,
                    label: n.title || "Untitled",
                    hint: [n.kind === "sheet" ? "Spreadsheet" : "Note", n.folder].filter(Boolean).join(" · "),
                    icon: n.kind === "sheet" ? "sheet" : "file-text",
                    group: "Recent",
                    run: async () => {
                        closeCommandPalette();
                        const m = await import("./desk-files.js");
                        await m.openDeskFileById(n.id);
                    }
                }))
        );
    } catch {
        return [];
    }
}

async function loadDynamicCommands() {
    const now = Date.now();
    if (cachedDynamic.length && now - cacheAt < CACHE_MS) return cachedDynamic;

    /** @type {PaletteCommand[]} */
    const list = [...cardCommands()];
    cachedRecent = await loadRecentNotes();

    try {
        const peopleRes = await fetch("/calendar-team", { cache: "no-store" });
        if (peopleRes.ok) {
            const raw = await peopleRes.json();
            if (Array.isArray(raw)) {
                for (const p of raw) {
                    list.push({
                        id: `person-${p.id}`,
                        label: p.name || "Unnamed",
                        hint: p.role ? `People · ${p.role}` : "People",
                        keywords: `person roster ${p.role || ""}`,
                        icon: "user",
                        group: "People",
                        run: async () => {
                            closeCommandPalette();
                            await import("./people-workspace.js").then((m) => m.openPeopleWorkspace());
                        }
                    });
                }
            }
        }
    } catch {
        /* ignore network errors — static + cards still work */
    }

    cachedDynamic = list;
    cacheAt = Date.now();
    return list;
}

function allCommands(dynamic) {
    return [...staticCommands(), ...toolStarters(), ...dynamic];
}

// --- Tools: timestamps, Base64, JSON, UUIDs (desk-tools.js), answered as you type ---
const TOOL_ICON = { timestamp: "clock", base64: "binary", json: "braces", uuid: "fingerprint" };

/** Puts a tool's keyword in the box, so its answers appear as you finish typing. */
function fillPalette(text) {
    const input = inputEl();
    if (!input) return;
    input.value = text;
    input.focus();
    applyFilter(text);
}

/** @returns {PaletteCommand[]} */
function toolStarters() {
    const starter = (id, label, hint, keywords, icon, text) => ({
        id,
        label,
        hint,
        keywords,
        icon,
        group: "Tools",
        run: () => fillPalette(text)
    });
    return [
        starter(
            "tool-ts",
            "Timestamp converter",
            "Type ts and a Unix time or a date",
            "unix epoch time date convert",
            "clock",
            "ts "
        ),
        starter("tool-b64", "Base64 encode or decode", "Type b64 and the text", "base64 encode decode", "binary", "b64 "),
        starter("tool-json", "Format JSON", "Type json and paste it", "json pretty format minify validate", "braces", "json "),
        starter("tool-uuid", "New UUID", "Type uuid (or uuid 5 for five)", "uuid guid generate random id", "fingerprint", "uuid")
    ];
}

async function copyToolValue(value, what) {
    try {
        await navigator.clipboard.writeText(value);
        showToast(`Copied ${what}`, "success");
        closeCommandPalette();
    } catch {
        showToast("Couldn't copy: the browser blocked the clipboard", "error");
    }
}

async function jsonToNote(pretty) {
    closeCommandPalette();
    const res = await fetch("/desk-files/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "JSON", body: "```json\n" + pretty + "\n```\n" })
    });
    if (!res.ok) return showToast("Could not create the note", "error");
    const note = await res.json();
    const m = await import("./desk-files.js");
    await m.openDeskFileById(note.id);
}

/** @returns {PaletteCommand[]} */
function toolCommands(raw) {
    const preview = (v) => (v.length > 90 ? v.slice(0, 90) + "…" : v).replace(/\s*\n\s*/g, " ");
    const out = [];
    toolResults(raw).forEach((r, i) => {
        const icon = TOOL_ICON[r.kind] || "wrench";
        if (r.error) {
            out.push({ id: `tool-${i}`, label: r.label, hint: r.value, icon: "circle-alert", group: "Tools", run: () => {} });
            return;
        }
        const what = r.label.toLowerCase();
        out.push({
            id: `tool-${i}`,
            label: r.multiline ? r.label : r.value,
            hint: r.multiline ? `${preview(r.value)} · Enter copies` : `${r.label} · Enter copies`,
            icon,
            group: "Tools",
            run: () => copyToolValue(r.value, what)
        });
        if (r.kind === "json" && r.multiline) {
            out.push({
                id: `tool-${i}-note`,
                label: "Open formatted JSON as a note",
                hint: "A new note with the JSON in a code block",
                icon: "file-plus",
                group: "Tools",
                run: () => jsonToNote(r.value)
            });
        }
    });
    return out;
}

// --- Search across the whole desk (cards incl. archived, notes, links) via /search ---
let searchQuery = "";
/** @type {PaletteCommand[]} */
let searchResults = [];
let searchTimer = null;
let searchSeq = 0;

function focusBoardCard(id) {
    const card = document.querySelector(`.board .card[data-id="${CSS.escape(String(id))}"]`);
    if (!card) return false;
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    card.classList.add("kb-selected");
    openEditModal(card);
    return true;
}

/** @returns {PaletteCommand[]} */
function searchCommands(data, onBoardIds) {
    const out = [];
    for (const c of data.cards || []) {
        // Cards already on the board are listed under "Cards"; search adds archived and filtered-out ones.
        if (onBoardIds.has(String(c.id))) continue;
        out.push({
            id: `search-card-${c.id}`,
            label: c.title,
            hint: c.excerpt ? `${c.status} · ${c.excerpt}` : c.status,
            icon: c.status === "Archive" ? "archive" : "square-kanban",
            group: "Search · Cards",
            run: async () => {
                closeCommandPalette();
                await ensureBoardPrimaryView();
                setPrimaryView("board");
                if (focusBoardCard(c.id)) return;
                const m = await import("./review-workspace.js");
                await m.openReviewWorkspace("history", { historyTab: "archive" });
                const box = document.getElementById("historySearchInput");
                if (box) {
                    box.value = c.title;
                    box.dispatchEvent(new Event("input", { bubbles: true }));
                }
            }
        });
    }
    for (const n of data.notes || []) {
        out.push({
            id: `search-note-${n.id}`,
            label: n.title,
            hint: [n.folder, n.excerpt].filter(Boolean).join(" · ") || "Note",
            icon: "file-text",
            group: "Search · Notes",
            run: async () => {
                closeCommandPalette();
                const m = await import("./desk-files.js");
                await m.openDeskFileById(n.id);
            }
        });
    }
    for (const ev of data.events || []) {
        const when = ev.endDate && ev.endDate !== ev.startDate ? `${ev.startDate} → ${ev.endDate}` : ev.startDate;
        out.push({
            id: `search-event-${ev.id}`,
            label: ev.title,
            hint: [ev.type === "pto" ? "PTO" : ev.type, when].filter(Boolean).join(" · "),
            icon: "calendar",
            group: "Search · Calendar",
            run: () => goWorkspace(() => import("./calendar-workspace.js").then((m) => m.openCalendarWorkspace()))
        });
    }
    for (const p of data.people || []) {
        out.push({
            id: `search-person-${p.id}`,
            label: p.name,
            hint: p.role || "Team",
            icon: "user",
            group: "Search · People",
            run: () => goWorkspace(() => import("./people-workspace.js").then((m) => m.openPeopleWorkspace()))
        });
    }
    for (const l of data.links || []) {
        out.push({
            id: `search-link-${l.id}`,
            label: l.title,
            hint: l.url,
            icon: "bookmark",
            group: "Search · Links",
            run: () => {
                closeCommandPalette();
                if (/^https?:\/\//i.test(l.url)) window.open(l.url, "_blank", "noopener");
            }
        });
    }
    return out;
}

function scheduleSearch(query) {
    const q = normalize(query);
    if (searchTimer) clearTimeout(searchTimer);
    if (q.length < 2) {
        searchQuery = "";
        searchResults = [];
        return;
    }
    if (q === searchQuery) return;
    searchTimer = setTimeout(async () => {
        const seq = ++searchSeq;
        try {
            const res = await fetch(`/search?q=${encodeURIComponent(q)}`, { cache: "no-store" });
            if (!res.ok || seq !== searchSeq || !open) return;
            const onBoard = new Set([...document.querySelectorAll(".board .card[data-id]")].map((c) => c.dataset.id));
            searchQuery = q;
            searchResults = searchCommands(await res.json(), onBoard);
            if (normalize(inputEl()?.value) === q) applyFilter(q, { keepActive: true });
        } catch {
            /* offline: local results only */
        }
    }, 180);
}

function renderList() {
    const el = listEl();
    if (!el) return;
    if (!filtered.length) {
        el.innerHTML = `<div class="command-palette-empty" role="status">No matches</div>`;
        return;
    }

    let lastGroup = "";
    const parts = [];
    filtered.forEach((cmd, i) => {
        if (cmd.group !== lastGroup) {
            lastGroup = cmd.group;
            parts.push(`<div class="command-palette-group" role="presentation">${escapeHtml(cmd.group)}</div>`);
        }
        const active = i === activeIndex ? " is-active" : "";
        parts.push(`<button type="button" class="command-palette-item${active}" role="option" data-palette-index="${i}" aria-selected="${i === activeIndex ? "true" : "false"}">
            <span class="command-palette-item__icon" aria-hidden="true"><i data-lucide="${cmd.icon}" class="icon-sm"></i></span>
            <span class="command-palette-item__body">
                <span class="command-palette-item__label">${escapeHtml(cmd.label)}</span>
                ${cmd.hint ? `<span class="command-palette-item__hint">${escapeHtml(cmd.hint)}</span>` : ""}
            </span>
            ${cmd.kbd ? `<kbd class="command-palette-item__kbd">${escapeHtml(cmd.kbd)}</kbd>` : ""}
        </button>`);
    });
    el.innerHTML = parts.join("");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: el });
    el.querySelector(".command-palette-item.is-active")?.scrollIntoView({ block: "nearest" });
}

function applyFilter(query, { keepActive = false } = {}) {
    const q = normalize(query);
    const dynamic = cachedDynamic.length ? cachedDynamic : cardCommands();
    // Tool answers come first; with answers showing, the tool starters would only repeat them
    const tools = toolCommands(String(query || ""));
    if (!q) {
        // Before typing: recent notes, then actions and places; cards and people wait for a search
        const groupOrder = ["Actions", "Workspaces", "Tools"];
        const rest = allCommands([]).sort((a, b) => groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group));
        filtered = [...cachedRecent, ...rest];
        if (!keepActive || activeIndex < 0 || activeIndex >= filtered.length) activeIndex = filtered.length ? 0 : -1;
        renderList();
        if (!keepActive) scheduleSearch(q);
        return;
    }
    const hits = allCommands(dynamic).filter((c) => matches(c, q) && !(tools.length && c.id.startsWith("tool-")));
    filtered = [...tools, ...rankByMatch(hits, q)];
    if (q && q === searchQuery) filtered = filtered.concat(searchResults);
    if (!keepActive || activeIndex < 0 || activeIndex >= filtered.length) activeIndex = filtered.length ? 0 : -1;
    renderList();
    if (!keepActive) scheduleSearch(q);
}

async function runActive() {
    const cmd = filtered[activeIndex];
    if (!cmd) return;
    try {
        await cmd.run();
    } catch {
        closeCommandPalette();
    }
}

export function isCommandPaletteOpen() {
    return open;
}

export function closeCommandPalette() {
    const ov = overlay();
    if (!ov) return;
    open = false;
    ov.classList.remove("open");
    ov.setAttribute("aria-hidden", "true");
    const input = inputEl();
    if (input) input.value = "";
    searchQuery = "";
    searchResults = [];
}

export async function openCommandPalette() {
    const ov = overlay();
    const input = inputEl();
    if (!ov || !input) return;

    // Close help if open
    document.getElementById("kbdModalOverlay")?.classList.remove("open");

    open = true;
    ov.classList.add("open");
    ov.setAttribute("aria-hidden", "false");
    input.value = "";
    applyFilter("");
    input.focus();
    if (typeof lucide !== "undefined") lucide.createIcons({ node: ov });

    void loadDynamicCommands().then(() => {
        if (!open) return;
        applyFilter(input.value);
    });
}

export function toggleCommandPalette() {
    if (open) closeCommandPalette();
    else void openCommandPalette();
}

export function initCommandPalette() {
    const ov = overlay();
    const input = inputEl();
    const list = listEl();
    if (!ov || !input || !list) return;

    ov.addEventListener("click", (e) => {
        if (e.target === ov) closeCommandPalette();
    });

    document.getElementById("commandPaletteClose")?.addEventListener("click", closeCommandPalette);

    input.addEventListener("input", () => applyFilter(input.value));

    input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            if (!filtered.length) return;
            activeIndex = (activeIndex + 1) % filtered.length;
            renderList();
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (!filtered.length) return;
            activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
            renderList();
        } else if (e.key === "Enter") {
            e.preventDefault();
            void runActive();
        } else if (e.key === "Escape") {
            e.preventDefault();
            closeCommandPalette();
        }
    });

    list.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-palette-index]");
        if (!btn) return;
        const idx = Number(btn.getAttribute("data-palette-index"));
        if (!Number.isFinite(idx)) return;
        activeIndex = idx;
        void runActive();
    });

    list.addEventListener("mousemove", (e) => {
        const btn = e.target.closest("[data-palette-index]");
        if (!btn) return;
        const idx = Number(btn.getAttribute("data-palette-index"));
        if (!Number.isFinite(idx) || idx === activeIndex) return;
        activeIndex = idx;
        renderList();
    });

    document.addEventListener(
        "keydown",
        (e) => {
            if (!(e.ctrlKey || e.metaKey) || e.shiftKey) return;
            if (e.key !== "k" && e.key !== "K") return;
            // Ctrl+Shift+K is Quick Capture — leave that alone
            e.preventDefault();
            e.stopPropagation();
            toggleCommandPalette();
        },
        true
    );

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && open) {
            e.preventDefault();
            closeCommandPalette();
        }
    });
}
