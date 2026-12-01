import { ensureBoardPrimaryView, setPrimaryView } from "./desk-files.js";
import { openEditModal } from "./cards.js";
import { openForm } from "./board.js";
import { escapeHtml } from "./labels.js";
import { userProfile } from "./profile.js";

/** @typedef {{ id: string, label: string, hint?: string, keywords?: string, icon: string, group: string, run: () => void | Promise<void> }} PaletteCommand */

/** @type {PaletteCommand[]} */
let cachedDynamic = [];
let cacheAt = 0;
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
            hint: "Kanban board",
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
            hint: "Saved notes",
            keywords: "desk files notes",
            icon: "file-text",
            group: "Workspaces",
            run: () =>
                goWorkspace(() => import("./desk-files.js").then((m) => m.openDeskFiles()))
        },
        {
            id: "ws-snippets",
            label: "Snippets",
            hint: "Reusable text",
            keywords: "copy paste macros",
            icon: "scissors",
            group: "Workspaces",
            run: () =>
                goWorkspace(() => import("./snippets-workspace.js").then((m) => m.openSnippetsWorkspace()))
        },
        {
            id: "ws-compare",
            label: "Compare",
            hint: "Line diff",
            keywords: "diff text",
            icon: "git-compare",
            group: "Workspaces",
            run: () =>
                goWorkspace(() => import("./note-compare.js").then((m) => m.openNoteCompare()))
        },
        {
            id: "ws-calendar",
            label: "Calendar",
            hint: "PTO and events",
            keywords: "pto holiday release",
            icon: "calendar",
            group: "Workspaces",
            run: () =>
                goWorkspace(() => import("./calendar-workspace.js").then((m) => m.openCalendarWorkspace()))
        },
        {
            id: "ws-people",
            label: "People",
            hint: "Team roster",
            keywords: "roster team",
            icon: "users",
            group: "Workspaces",
            run: () =>
                goWorkspace(() => import("./people-workspace.js").then((m) => m.openPeopleWorkspace()))
        },
        {
            id: "ws-links",
            label: "Links",
            hint: "Saved bookmarks",
            keywords: "bookmarks urls",
            icon: "bookmark",
            group: "Workspaces",
            run: () =>
                goWorkspace(() => import("./link-library.js").then((m) => m.openLinkLibrary()))
        },
        {
            id: "ws-music",
            label: "Music",
            hint: "YouTube playlists",
            keywords: "audio player",
            icon: "headphones",
            group: "Workspaces",
            run: () =>
                goWorkspace(() => import("./music-player.js").then((m) => m.openMusicPlayer()))
        },
        {
            id: "ws-history",
            label: "History",
            hint: "Archive and activity",
            keywords: "archive log",
            icon: "history",
            group: "Workspaces",
            run: () =>
                goWorkspace(() => import("./history-workspace.js").then((m) => m.openHistoryWorkspace()))
        },
        {
            id: "ws-timer",
            label: "Focus Timer",
            hint: "Timed work session",
            keywords: "pomodoro timer focus",
            icon: "timer",
            group: "Workspaces",
            run: () =>
                goWorkspace(() => import("./focus-timer-workspace.js").then((m) => m.openFocusTimerWorkspace()))
        },
        ...(userProfile.enableHabitsWorkspace
            ? [
                  {
                      id: "ws-habits",
                      label: "Habits",
                      hint: "Daily check-ins",
                      keywords: "streak habit routine",
                      icon: "flame",
                      group: "Workspaces",
                      run: () =>
                          goWorkspace(() => import("./habits-workspace.js").then((m) => m.openHabitsWorkspace()))
                  }
              ]
            : []),
        ...(userProfile.enableScratchpadWorkspace
            ? [
                  {
                      id: "ws-scratch",
                      label: "Scratchpad",
                      hint: "Ephemeral dump pad",
                      keywords: "scratch notes dump",
                      icon: "sticky-note",
                      group: "Workspaces",
                      run: () =>
                          goWorkspace(() =>
                              import("./scratchpad-workspace.js").then((m) => m.openScratchpadWorkspace())
                          )
                  }
              ]
            : []),
        {
            id: "act-standup",
            label: "Daily Standup",
            hint: "Ritual",
            keywords: "standup morning",
            icon: "sun",
            group: "Actions",
            run: () => clickNav("standupBtn")
        },
        {
            id: "act-quickwin",
            label: "Quick Win",
            hint: "Log a win",
            keywords: "trophy celebrate",
            icon: "trophy",
            group: "Actions",
            run: () => clickNav("quickWinBtn")
        },
        {
            id: "act-review",
            label: "Weekly Review",
            hint: "Ritual",
            keywords: "review friday",
            icon: "bar-chart-3",
            group: "Actions",
            run: () => clickNav("weeklyReviewBtn")
        },
        {
            id: "act-new-card",
            label: "New card",
            hint: "Add to To Do",
            keywords: "create add task",
            icon: "plus",
            group: "Actions",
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
                const found =
                    [...document.querySelectorAll(".board .card")].find((c) => c.dataset.title === title) || card;
                found.scrollIntoView({ behavior: "smooth", block: "nearest" });
                found.classList.add("kb-selected");
                openEditModal(found);
            }
        };
    });
}

async function loadDynamicCommands() {
    const now = Date.now();
    if (cachedDynamic.length && now - cacheAt < CACHE_MS) return cachedDynamic;

    /** @type {PaletteCommand[]} */
    const list = [...cardCommands()];

    try {
        const [snipRes, peopleRes] = await Promise.all([
            fetch("/snippets", { cache: "no-store" }),
            fetch("/calendar-team", { cache: "no-store" })
        ]);
        if (snipRes.ok) {
            const raw = await snipRes.json();
            if (Array.isArray(raw)) {
                for (const s of raw) {
                    list.push({
                        id: `snip-${s.id}`,
                        label: s.title || "Untitled snippet",
                        hint: "Snippet",
                        keywords: `snippet ${s.tags || ""}`,
                        icon: "scissors",
                        group: "Snippets",
                        run: async () => {
                            closeCommandPalette();
                            const m = await import("./snippets-workspace.js");
                            await m.openSnippetsWorkspace();
                            // Best-effort: click matching list item after load
                            requestAnimationFrame(() => {
                                document
                                    .querySelector(`.snippets-list-item[data-snippet-id="${s.id}"]`)
                                    ?.click();
                            });
                        }
                    });
                }
            }
        }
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
    return [...staticCommands(), ...dynamic];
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
        </button>`);
    });
    el.innerHTML = parts.join("");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: el });
    el.querySelector(".command-palette-item.is-active")?.scrollIntoView({ block: "nearest" });
}

function applyFilter(query) {
    const q = normalize(query);
    const dynamic = cachedDynamic.length ? cachedDynamic : cardCommands();
    filtered = allCommands(dynamic).filter((c) => matches(c, q));
    activeIndex = filtered.length ? 0 : -1;
    renderList();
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
