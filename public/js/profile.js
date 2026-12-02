import { setLabelPalette, fillLabelPickers, getLabelPalette, refreshBoardCardLabels, refreshBoardCardLinks, setLinkRules } from "./labels.js";
import { refreshColumnLabels } from "./utils.js";

export let userProfile = {
    name: "",
    enableStandup: true,
    enableQuickWin: true,
    enableFocus: true,
    enableReview: true,
    enableXP: false,
    enableTheme: true,
    enableBreakReminder: false,
    enableBadges: false,
    theme: "midnight",
    autoArchiveDoneDays: 14,
    labelPalette: [],
    enableQuickCapture: true,
    wipLimitDoing: 0,
    enableEndOfDayPrompt: false,
    endOfDayPromptHour: 17,
    enableWeeklyCsvExport: true,
    weeklyCsvExportHour: 17,
    weeklyCsvExportMinute: 0,
    uiFontScalePct: 0,
    enableRecurringChecklist: false,
    recurringChecklistTitle: "Routine check-in",
    recurringChecklistSchedule: "daily",
    recurringChecklistDays: [1, 2, 3, 4, 5],
    recurringChecklistHour: 9,
    recurringChecklistMinute: 0,
    recurringChecklistItems: [],
    enableMorningBriefing: true,
    enableThemeMoments: true,
    enableHabitsWorkspace: false,
    enableMusic: true,
    enableDueReminders: false,
    calendarFeeds: [],
    timeZone: "",
    holidayRegion: "US",
    columnLabels: { "To Do": "To Do", Doing: "Doing", Done: "Done" },
    linkRules: []
};

const HOLIDAY_BUTTON_LABELS = { US: "US holidays", CA: "Canada holidays", GB: "UK holidays" };

/** "Name | host | regex | label" lines ⇄ rule objects (Settings → Link shortcuts). */
function linkRulesToText(rules) {
    return (Array.isArray(rules) ? rules : []).map((r) => [r.name, r.host, r.pattern, r.label].join(" | ")).join("\n");
}

function linkRulesFromText(text) {
    const lines = String(text || "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
    if (!lines.length) return ""; // server restores the default rules
    return lines.map((line) => {
        const [name = "", host = "", pattern = "", label = ""] = line.split(/\s+\|\s+/);
        const prev = (userProfile.linkRules || []).find((r) => r.name === name.trim() && r.host === host.trim());
        return { name, host, pattern, label: label || "{1}", upper: Boolean(prev?.upper) };
    });
}

/** "Name | URL" lines ⇄ [{ name, url }] (Settings → Calendar feeds). */
function calendarFeedsToText(feeds) {
    return (Array.isArray(feeds) ? feeds : []).map((f) => `${f.name} | ${f.url}`).join("\n");
}

function calendarFeedsFromText(text) {
    return String(text || "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
            const bar = line.lastIndexOf(" | ");
            return bar === -1 ? { name: "", url: line } : { name: line.slice(0, bar).trim(), url: line.slice(bar + 3).trim() };
        });
}

/** Music off hides every way into the player and stops playback. Cached locally so the first paint is right. */
function applyMusicSetting() {
    const on = userProfile.enableMusic !== false;
    try {
        localStorage.setItem("kanbanEnableMusic", on ? "true" : "false");
    } catch {
        /* ignore */
    }
    document.body.classList.toggle("music-disabled", !on);
    for (const id of ["musicPlayerBtn", "musicPlayerMobileBtn", "focusTimerOpenMusicBtn"]) {
        const el = document.getElementById(id);
        if (el) el.hidden = !on;
    }
    if (!on) {
        window.dispatchEvent(new CustomEvent("kanban:music-disabled"));
        if (document.body?.dataset?.primaryView === "music") {
            void import("./desk-files.js").then((m) => m.setPrimaryView("board"));
        }
    }
}

// --- Columns editor (Settings → Board → Columns) ---

function columnsFromProfile() {
    return Array.isArray(userProfile.columns) && userProfile.columns.length
        ? userProfile.columns
        : [
              { key: "To Do", label: (userProfile.columnLabels || {})["To Do"] || "To Do", kind: "todo" },
              { key: "Doing", label: (userProfile.columnLabels || {}).Doing || "Doing", kind: "doing" },
              { key: "Done", label: (userProfile.columnLabels || {}).Done || "Done", kind: "done" }
          ];
}

const COLUMN_KIND_NOTE = { todo: "First — new cards land here", doing: "In progress", done: "Last — finished work" };

function columnRowHtml(col) {
    const fixed = col.kind !== "doing";
    const key = col.key ? ` data-key="${escapeAttrLocal(col.key)}"` : "";
    return `<li class="columns-editor-row columns-editor-row--${col.kind}"${key} data-kind="${col.kind}">
        <input type="text" class="profile-text-input columns-editor-label" maxlength="24" value="${escapeAttrLocal(col.label || "")}" placeholder="${col.kind === "doing" ? "Column name" : escapeAttrLocal(col.key)}" aria-label="Column name" />
        <span class="columns-editor-note">${COLUMN_KIND_NOTE[col.kind]}</span>
        ${
            fixed
                ? ""
                : `<span class="columns-editor-actions">
            <button type="button" class="icon-btn columns-editor-up" title="Move left" aria-label="Move column left"><i data-lucide="arrow-up" class="icon-sm"></i></button>
            <button type="button" class="icon-btn columns-editor-down" title="Move right" aria-label="Move column right"><i data-lucide="arrow-down" class="icon-sm"></i></button>
            <button type="button" class="icon-btn columns-editor-remove" title="Remove column" aria-label="Remove column"><i data-lucide="x" class="icon-sm"></i></button>
        </span>`
        }
    </li>`;
}

function escapeAttrLocal(v) {
    return String(v ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function renderColumnsEditor() {
    const list = document.getElementById("columnsEditor");
    if (!list) return;
    list.innerHTML = columnsFromProfile().map(columnRowHtml).join("");
    syncColumnsEditorButtons();
    if (typeof lucide !== "undefined") lucide.createIcons({ node: list });
}

function syncColumnsEditorButtons() {
    const list = document.getElementById("columnsEditor");
    if (!list) return;
    const middles = [...list.querySelectorAll('.columns-editor-row[data-kind="doing"]')];
    middles.forEach((row, i) => {
        row.querySelector(".columns-editor-up").disabled = i === 0;
        row.querySelector(".columns-editor-down").disabled = i === middles.length - 1;
    });
    const add = document.getElementById("addColumnBtn");
    if (add) add.disabled = middles.length >= 6;
}

/** [{ key?, label }] in board order; unnamed new rows are skipped until they get a name. */
function collectColumnsFromEditor() {
    const list = document.getElementById("columnsEditor");
    if (!list || !list.children.length) return undefined;
    return [...list.querySelectorAll(".columns-editor-row")]
        .map((row) => ({
            key: row.dataset.key || undefined,
            label: row.querySelector(".columns-editor-label")?.value.trim() || row.dataset.key || ""
        }))
        .filter((c) => c.label);
}

/** True when the saved column set/order differs from what the board was rendered with. */
function columnsStructureChanged() {
    const rendered = (window.__columns || []).map((c) => c.key).join("\u241f");
    const saved = columnsFromProfile().map((c) => c.key).join("\u241f");
    return Boolean(rendered) && rendered !== saved;
}

function wireColumnsEditor() {
    const list = document.getElementById("columnsEditor");
    if (!list) return;
    document.getElementById("addColumnBtn")?.addEventListener("click", () => {
        const last = list.querySelector('.columns-editor-row[data-kind="done"]');
        const tpl = document.createElement("template");
        tpl.innerHTML = columnRowHtml({ key: "", label: "", kind: "doing" }).trim();
        const row = tpl.content.firstElementChild;
        list.insertBefore(row, last);
        syncColumnsEditorButtons();
        if (typeof lucide !== "undefined") lucide.createIcons({ node: row });
        row.querySelector("input")?.focus();
    });
    list.addEventListener("click", (e) => {
        const row = e.target.closest(".columns-editor-row");
        if (!row) return;
        if (e.target.closest(".columns-editor-remove")) {
            const key = row.dataset.key;
            const count = key ? document.querySelectorAll(`.board .cards[data-status="${CSS.escape(key)}"] .card`).length : 0;
            const label = row.querySelector("input")?.value || key || "this column";
            if (count && !window.confirm(`Remove "${label}"? Its ${count} card(s) move to the column before it.`)) return;
            row.remove();
        } else if (e.target.closest(".columns-editor-up")) {
            const prev = row.previousElementSibling;
            if (prev?.dataset.kind === "doing") list.insertBefore(row, prev);
        } else if (e.target.closest(".columns-editor-down")) {
            const next = row.nextElementSibling;
            if (next?.dataset.kind === "doing") list.insertBefore(next, row);
        } else {
            return;
        }
        syncColumnsEditorButtons();
    });
}

/** Column names, link pills and the Calendar holiday button follow Settings without a reload. */
function applyBoardRegionSettings() {
    window.__columnLabels = userProfile.columnLabels || {};
    // Renames apply live; added/removed/reordered columns need the board re-rendered (on closing Settings).
    if (!columnsStructureChanged() && Array.isArray(userProfile.columns)) window.__columns = userProfile.columns;
    refreshColumnLabels();
    setLinkRules(userProfile.linkRules);
    refreshBoardCardLinks();
    const btn = document.getElementById("calendarSeedHolidaysBtn");
    if (btn) {
        const label = HOLIDAY_BUTTON_LABELS[userProfile.holidayRegion];
        btn.hidden = !label;
        if (label) {
            btn.title = `Add ${label} for this year`;
            btn.innerHTML = `<i data-lucide="flag" class="icon-sm"></i> ${label}`;
            if (typeof lucide !== "undefined") lucide.createIcons({ node: btn });
        }
    }
}

const LS_MORNING_BRIEFING = "kanbanEnableMorningBriefing";
const LS_HABITS_WORKSPACE = "kanbanEnableHabitsWorkspace";

function readMorningPrefsFromStorage() {
    try {
        userProfile.enableMorningBriefing = localStorage.getItem(LS_MORNING_BRIEFING) !== "false";
    } catch {
        userProfile.enableMorningBriefing = true;
    }
}

function readOptionalWorkspacePrefsFromStorage() {
    try {
        // Opt-in: only enabled when explicitly "true"
        userProfile.enableHabitsWorkspace = localStorage.getItem(LS_HABITS_WORKSPACE) === "true";
    } catch {
        userProfile.enableHabitsWorkspace = false;
    }
}

function saveOptionalWorkspacePrefsToStorage() {
    try {
        localStorage.setItem(
            LS_HABITS_WORKSPACE,
            document.getElementById("toggleHabitsWorkspace")?.checked ? "true" : "false"
        );
    } catch {
        /* ignore */
    }
    readOptionalWorkspacePrefsFromStorage();
    syncOptionalWorkspaceNav();
}

function syncOptionalWorkspaceNav() {
    const habitsOn = userProfile.enableHabitsWorkspace === true;
    const habitsBtn = document.getElementById("habitsWorkspaceBtn");
    if (habitsBtn) habitsBtn.hidden = !habitsOn;

    const view = document.body?.dataset?.primaryView || "board";
    if (!habitsOn && view === "habits") {
        void import("./desk-files.js").then((m) => {
            m.setPrimaryView("board");
        });
    }
}

function saveMorningPrefsToStorage() {
    try {
        localStorage.setItem(
            LS_MORNING_BRIEFING,
            document.getElementById("toggleMorningBriefing")?.checked === false ? "false" : "true"
        );
    } catch {
        /* ignore */
    }
    readMorningPrefsFromStorage();
    void import("./theme-moments.js").then((m) => m.saveThemeMomentsPrefFromForm());
}

/** 0 = Auto: 100% on laptops, a little larger on big monitors (wide.css). */
const UI_FONT_SCALE_OPTIONS = [0, 85, 90, 95, 100, 105, 110, 115, 125, 135, 150];

function clampUIFontScalePctValue(pct) {
    const n = parseInt(String(pct), 10);
    if (!Number.isFinite(n) || n === 0) return 0;
    return Math.min(160, Math.max(85, n));
}

function nearestUiFontScaleOption(pct) {
    const n = clampUIFontScalePctValue(pct);
    if (UI_FONT_SCALE_OPTIONS.includes(n)) return n;
    return UI_FONT_SCALE_OPTIONS.filter(Boolean).reduce(
        (best, x) => (Math.abs(x - n) < Math.abs(best - n) ? x : best),
        100
    );
}

/** Applies desk-wide rem scale (Settings → Appearance); persists to localStorage for fast first paint next load. */
export function applyUIFontScalePct(pct) {
    const n = nearestUiFontScaleOption(pct);
    const root = document.documentElement;
    if (n === 0) {
        // Auto: the stylesheet picks the scale from the window width
        root.dataset.uiScale = "auto";
        root.style.removeProperty("--ui-font-scale");
    } else {
        delete root.dataset.uiScale;
        root.style.setProperty("--ui-font-scale", String(n / 100));
    }
    try {
        localStorage.setItem("kanban-ui-font-scale-pct", String(n));
    } catch {
        /* ignore */
    }
}

const themeMetaColors = {
    midnight: "#0a0e17",
    slate: "#121212",
    dawn: "#f4f5f7",
    evergreen: "#0c1412",
    ember: "#18120e"
};

export function applyTheme(themeName) {
    const theme = themeName || "midnight";
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("kanban-theme", theme);

    const meta = document.getElementById("metaThemeColor");
    if (meta) meta.content = themeMetaColors[theme] || themeMetaColors.midnight;

    document.querySelectorAll(".theme-select-option").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.theme === theme);
    });
}

export async function loadProfile({ keepForm = false } = {}) {
    readMorningPrefsFromStorage();
    readOptionalWorkspacePrefsFromStorage();
    try {
        const res = await fetch("/profile");
        userProfile = { ...userProfile, ...(await res.json()) };
        readMorningPrefsFromStorage();
        readOptionalWorkspacePrefsFromStorage();
        applyProfileSettings({ keepForm });
    } catch (error) {
        console.error("Failed to load profile:", error);
    }
}

function applyProfileSettings({ keepForm = false } = {}) {
    const deskTitle = document.getElementById("deskTitle");
    if (deskTitle) {
        deskTitle.textContent = userProfile.name ? `${userProfile.name}'s Desk` : "My Desk";
    }

    document.title = userProfile.name ? `${userProfile.name}'s Desk` : "My Desk";

    const savedTheme = localStorage.getItem("kanban-theme") || userProfile.theme || "midnight";
    applyTheme(savedTheme);

    const fs =
        typeof userProfile.uiFontScalePct === "number"
            ? userProfile.uiFontScalePct
            : parseInt(String(userProfile.uiFontScalePct ?? 0), 10);
    applyUIFontScalePct(Number.isFinite(fs) ? fs : 0);

    const quickWinBtn = document.getElementById("quickWinBtn");
    const gamificationBarMobile = document.getElementById("gamificationBarMobile");
    const achievementsBtn = document.getElementById("achievementsBtn");

    if (quickWinBtn) quickWinBtn.classList.toggle("hidden", !userProfile.enableQuickWin);
    document.getElementById("boardModeGroup")?.classList.toggle("hidden", !userProfile.enableFocus);
    applyMusicSetting();
    if (gamificationBarMobile) gamificationBarMobile.classList.toggle("hidden", !userProfile.enableXP);
    if (achievementsBtn) achievementsBtn.classList.toggle("hidden", !userProfile.enableBadges);
    syncOptionalWorkspaceNav();

    updateGreeting();
    syncLabelPaletteFromProfile();
    applyBoardRegionSettings();
    if (!keepForm) updateProfileForm();
    document.dispatchEvent(new CustomEvent("kanban-profile-applied"));
}

function syncLabelPaletteFromProfile() {
    const lp = Array.isArray(userProfile.labelPalette) ? userProfile.labelPalette : [];
    setLabelPalette(lp);
    fillLabelPickers();
    refreshBoardCardLabels();
}

function createLabelPaletteRow(name = "", color = "#4f6bff") {
    const row = document.createElement("div");
    row.className = "label-palette-row";
    const safeColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : "#4f6bff";
    row.innerHTML = `
        <input type="text" class="label-palette-name" placeholder="Label name" />
        <input type="color" class="label-palette-color" value="${safeColor}" title="Color" />
        <button type="button" class="label-palette-remove icon-btn" aria-label="Remove label"><i data-lucide="x" class="icon-sm"></i></button>
    `;
    row.querySelector(".label-palette-name").value = name;
    return row;
}

function renderLabelPaletteEditor() {
    const el = document.getElementById("labelPaletteEditor");
    if (!el) return;
    el.innerHTML = "";
    const list =
        Array.isArray(userProfile.labelPalette) && userProfile.labelPalette.length > 0
            ? userProfile.labelPalette
            : getLabelPalette();
    list.forEach((def) => {
        el.appendChild(createLabelPaletteRow(def.name, def.color));
    });
    if (typeof lucide !== "undefined" && el.closest("#profileModal")) {
        lucide.createIcons({ node: el });
    }
}

function collectLabelPaletteFromEditor() {
    const el = document.getElementById("labelPaletteEditor");
    if (!el) return [];
    const out = [];
    el.querySelectorAll(".label-palette-row").forEach((row) => {
        const name = row.querySelector(".label-palette-name")?.value.trim();
        const color = row.querySelector(".label-palette-color")?.value;
        if (name) {
            out.push({
                name,
                color: /^#[0-9a-fA-F]{6}$/i.test(color) ? color : "#4f6bff"
            });
        }
    });
    return out;
}

function createRecurringChecklistRow(text = "") {
    const row = document.createElement("div");
    row.className = "recurring-checklist-editor-row";
    row.innerHTML = `
        <span class="recurring-checklist-editor-index">1</span>
        <span class="recurring-checklist-editor-grip" aria-hidden="true"><i data-lucide="grip-vertical" class="icon-sm"></i></span>
        <input type="text" class="recurring-checklist-editor-text" placeholder="Checklist item" maxlength="120" />
        <button type="button" class="recurring-checklist-editor-remove icon-btn" aria-label="Remove item"><i data-lucide="x" class="icon-sm"></i></button>
    `;
    row.querySelector(".recurring-checklist-editor-text").value = text;
    return row;
}

function renumberRecurringChecklistEditor() {
    const el = document.getElementById("recurringChecklistEditor");
    if (!el) return;
    el.querySelectorAll(".recurring-checklist-editor-row").forEach((row, i) => {
        const indexEl = row.querySelector(".recurring-checklist-editor-index");
        if (indexEl) indexEl.textContent = String(i + 1);
    });
}

function setRecurringScheduleMode(mode) {
    const weekly = mode === "weekly";
    const hidden = document.getElementById("recurringChecklistSchedule");
    if (hidden) hidden.value = weekly ? "weekly" : "daily";
    document.querySelectorAll(".recurring-schedule-segment-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.schedule === (weekly ? "weekly" : "daily"));
    });
}

function applyRecurringDayPreset(daysCsv) {
    const days = String(daysCsv || "")
        .split(",")
        .map((d) => parseInt(d.trim(), 10))
        .filter((d) => d >= 0 && d <= 6);
    const picker = document.getElementById("recurringChecklistDays");
    if (!picker) return;
    picker.querySelectorAll(".profile-day-chip[data-day]").forEach((chip) => {
        const dayNum = parseInt(chip.dataset.day, 10);
        chip.setAttribute("aria-pressed", days.includes(dayNum) ? "true" : "false");
    });
}

function renderRecurringChecklistEditor() {
    const el = document.getElementById("recurringChecklistEditor");
    if (!el) return;
    el.innerHTML = "";
    const list = Array.isArray(userProfile.recurringChecklistItems) ? userProfile.recurringChecklistItems : [];
    list.forEach((text) => {
        el.appendChild(createRecurringChecklistRow(text));
    });
    renumberRecurringChecklistEditor();
    el.dataset.synced = "true";
    if (typeof lucide !== "undefined" && el.closest("#profileModal")) {
        lucide.createIcons({ node: el });
    }
}

function collectRecurringChecklistFromEditor() {
    const el = document.getElementById("recurringChecklistEditor");
    if (!el) return [];
    const out = [];
    el.querySelectorAll(".recurring-checklist-editor-row").forEach((row) => {
        const text = row.querySelector(".recurring-checklist-editor-text")?.value.trim();
        if (text) out.push(text);
    });
    return out.slice(0, 40);
}

function collectRecurringChecklistItemsForSave() {
    const el = document.getElementById("recurringChecklistEditor");
    if (el?.dataset.synced === "true") return collectRecurringChecklistFromEditor();
    return Array.isArray(userProfile.recurringChecklistItems) ? userProfile.recurringChecklistItems : [];
}

function collectRecurringChecklistItemsLive() {
    const fromEditor = collectRecurringChecklistFromEditor();
    if (fromEditor.length > 0) return fromEditor;
    return Array.isArray(userProfile.recurringChecklistItems) ? userProfile.recurringChecklistItems : [];
}

function collectRecurringChecklistDaysFromForm() {
    const picker = document.getElementById("recurringChecklistDays");
    if (!picker) return [1, 2, 3, 4, 5];
    const days = [];
    picker.querySelectorAll(".profile-day-chip[data-day]").forEach((chip) => {
        if (chip.getAttribute("aria-pressed") === "true") {
            days.push(parseInt(chip.dataset.day, 10));
        }
    });
    return days.length ? days.sort((a, b) => a - b) : [1, 2, 3, 4, 5];
}

function syncRecurringChecklistSettingsUi() {
    const enabled = Boolean(document.getElementById("toggleRecurringChecklist")?.checked);
    const schedule = document.getElementById("recurringChecklistSchedule")?.value || "daily";
    const weekly = schedule === "weekly";
    const fields = document.getElementById("recurringChecklistFields");
    const dayWrap = document.getElementById("recurringChecklistDaysWrap");
    if (fields) fields.hidden = !enabled;
    if (dayWrap) dayWrap.hidden = !enabled || !weekly;

    ["recurringChecklistTitle"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.disabled = !enabled;
    });
    document.querySelectorAll(".recurring-schedule-segment-btn").forEach((btn) => {
        btn.disabled = !enabled;
    });
    document.getElementById("recurringChecklistDays")?.querySelectorAll(".profile-day-chip").forEach((chip) => {
        chip.disabled = !enabled || !weekly;
    });
    document.querySelectorAll(".profile-day-preset").forEach((btn) => {
        btn.disabled = !enabled || !weekly;
    });
    document.getElementById("addRecurringChecklistRow")?.toggleAttribute("disabled", !enabled);
    document.querySelectorAll("#recurringChecklistEditor .recurring-checklist-editor-text").forEach((input) => {
        input.disabled = !enabled;
    });
    document.querySelectorAll("#recurringChecklistEditor .recurring-checklist-editor-remove").forEach((btn) => {
        btn.disabled = !enabled;
    });
}

export function updateGreeting() {
    const hour = new Date().getHours();
    const greetingEl = document.getElementById("greeting");
    if (!greetingEl) return;

    let greeting = "Good evening";

    if (hour >= 5 && hour < 12) {
        greeting = "Good morning";
    } else if (hour >= 12 && hour < 17) {
        greeting = "Good afternoon";
    }

    const name = userProfile.name || "";
    greetingEl.textContent = name ? `${greeting}, ${name}` : greeting;
}

function updateProfileForm() {
    const profileName = document.getElementById("profileName");
    const toggleStandup = document.getElementById("toggleStandup");
    const toggleQuickWin = document.getElementById("toggleQuickWin");
    const toggleFocus = document.getElementById("toggleFocus");
    const toggleReview = document.getElementById("toggleReview");
    const toggleXP = document.getElementById("toggleXP");
    const toggleBadges = document.getElementById("toggleBadges");
    const toggleBreakReminder = document.getElementById("toggleBreakReminder");

    if (profileName) profileName.value = userProfile.name || "";

    renderColumnsEditor();
    const tzEl = document.getElementById("profileTimeZone");
    if (tzEl) {
        tzEl.value = userProfile.timeZone || "";
        tzEl.placeholder = userProfile.effectiveTimeZone ? `Server time zone (${userProfile.effectiveTimeZone})` : "Server time zone";
    }
    const tzList = document.getElementById("profileTimeZoneList");
    if (tzList && !tzList.childElementCount && typeof Intl.supportedValuesOf === "function") {
        tzList.innerHTML = Intl.supportedValuesOf("timeZone").map((z) => `<option value="${z}"></option>`).join("");
    }
    const regionEl = document.getElementById("profileHolidayRegion");
    if (regionEl) regionEl.value = userProfile.holidayRegion || "US";
    const rulesEl = document.getElementById("profileLinkRules");
    if (rulesEl) rulesEl.value = linkRulesToText(userProfile.linkRules);
    if (toggleStandup) toggleStandup.checked = userProfile.enableStandup;
    if (toggleQuickWin) toggleQuickWin.checked = userProfile.enableQuickWin;
    if (toggleFocus) toggleFocus.checked = userProfile.enableFocus;
    if (toggleReview) toggleReview.checked = userProfile.enableReview;
    if (toggleXP) toggleXP.checked = userProfile.enableXP;
    if (toggleBadges) toggleBadges.checked = userProfile.enableBadges;
    if (toggleBreakReminder) toggleBreakReminder.checked = userProfile.enableBreakReminder;

    const autoArchiveInput = document.getElementById("autoArchiveDoneDays");
    if (autoArchiveInput) {
        const d =
            typeof userProfile.autoArchiveDoneDays === "number"
                ? userProfile.autoArchiveDoneDays
                : parseInt(String(userProfile.autoArchiveDoneDays ?? 14), 10);
        autoArchiveInput.value = Number.isFinite(d) ? String(Math.min(365, Math.max(0, d))) : "14";
    }

    const savedTheme = localStorage.getItem("kanban-theme") || userProfile.theme || "midnight";
    document.querySelectorAll(".theme-select-option").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.theme === savedTheme);
    });

    // Do not rebuild label rows while Settings is open — async loadProfile() would undo removes/edits.
    if (!document.getElementById("profileModal")?.classList.contains("open")) {
        renderLabelPaletteEditor();
    }

    const toggleQuickCapture = document.getElementById("toggleQuickCapture");
    const toggleEndOfDay = document.getElementById("toggleEndOfDayPrompt");
    const wipEl = document.getElementById("wipLimitDoing");
    const eodTimeEl = document.getElementById("endOfDayPromptTime");
    if (toggleQuickCapture) toggleQuickCapture.checked = userProfile.enableQuickCapture !== false;
    if (toggleEndOfDay) toggleEndOfDay.checked = Boolean(userProfile.enableEndOfDayPrompt);
    const toggleMorningBriefing = document.getElementById("toggleMorningBriefing");
    if (toggleMorningBriefing) toggleMorningBriefing.checked = userProfile.enableMorningBriefing !== false;
    const toggleHabitsWorkspace = document.getElementById("toggleHabitsWorkspace");
    if (toggleHabitsWorkspace) toggleHabitsWorkspace.checked = userProfile.enableHabitsWorkspace === true;
    const toggleMusic = document.getElementById("toggleMusic");
    if (toggleMusic) toggleMusic.checked = userProfile.enableMusic !== false;
    const toggleDueReminders = document.getElementById("toggleDueReminders");
    if (toggleDueReminders) toggleDueReminders.checked = userProfile.enableDueReminders === true;
    const feedsEl = document.getElementById("profileCalendarFeeds");
    if (feedsEl) feedsEl.value = calendarFeedsToText(userProfile.calendarFeeds);
    const toggleThemeMoments = document.getElementById("toggleThemeMoments");
    if (toggleThemeMoments) {
        void import("./theme-moments.js").then((m) => {
            toggleThemeMoments.checked = m.readThemeMomentsPref();
        });
    }
    if (wipEl) {
        const w =
            typeof userProfile.wipLimitDoing === "number"
                ? userProfile.wipLimitDoing
                : parseInt(String(userProfile.wipLimitDoing ?? 0), 10);
        wipEl.value = Number.isFinite(w) ? String(Math.min(50, Math.max(0, w))) : "0";
    }
    if (eodTimeEl) {
        const h =
            typeof userProfile.endOfDayPromptHour === "number"
                ? userProfile.endOfDayPromptHour
                : parseInt(String(userProfile.endOfDayPromptHour ?? 17), 10);
        const hh = Number.isFinite(h) ? Math.min(23, Math.max(0, h)) : 17;
        eodTimeEl.value = `${String(hh).padStart(2, "0")}:00`;
        eodTimeEl.disabled = toggleEndOfDay ? !toggleEndOfDay.checked : false;
    }

    const toggleWeeklyCsv = document.getElementById("toggleWeeklyCsvExport");
    const weeklyCsvTime = document.getElementById("weeklyCsvExportTime");
    if (toggleWeeklyCsv) toggleWeeklyCsv.checked = userProfile.enableWeeklyCsvExport !== false;
    if (weeklyCsvTime) {
        const h =
            typeof userProfile.weeklyCsvExportHour === "number"
                ? userProfile.weeklyCsvExportHour
                : parseInt(String(userProfile.weeklyCsvExportHour ?? 17), 10);
        const m =
            typeof userProfile.weeklyCsvExportMinute === "number"
                ? userProfile.weeklyCsvExportMinute
                : parseInt(String(userProfile.weeklyCsvExportMinute ?? 0), 10);
        const hh = Number.isFinite(h) ? Math.min(23, Math.max(0, h)) : 17;
        const mm = Number.isFinite(m) ? Math.min(59, Math.max(0, m)) : 0;
        weeklyCsvTime.value = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
        weeklyCsvTime.disabled = toggleWeeklyCsv ? !toggleWeeklyCsv.checked : false;
    }

    const uiFontSel = document.getElementById("uiFontScaleSelect");
    if (uiFontSel) {
        const fp =
            typeof userProfile.uiFontScalePct === "number"
                ? userProfile.uiFontScalePct
                : parseInt(String(userProfile.uiFontScalePct ?? 0), 10);
        const opt = nearestUiFontScaleOption(Number.isFinite(fp) ? fp : 0);
        uiFontSel.value = String(opt);
    }

    const toggleRecurring = document.getElementById("toggleRecurringChecklist");
    const recurringTitle = document.getElementById("recurringChecklistTitle");
    const recurringSchedule = document.getElementById("recurringChecklistSchedule");
    if (toggleRecurring) toggleRecurring.checked = Boolean(userProfile.enableRecurringChecklist);
    if (recurringTitle) recurringTitle.value = userProfile.recurringChecklistTitle || "Routine check-in";
    if (recurringSchedule) {
        const mode = userProfile.recurringChecklistSchedule === "weekly" ? "weekly" : "daily";
        recurringSchedule.value = mode;
        setRecurringScheduleMode(mode);
    }
    const dayPicker = document.getElementById("recurringChecklistDays");
    if (dayPicker) {
        const days = Array.isArray(userProfile.recurringChecklistDays)
            ? userProfile.recurringChecklistDays
            : [1, 2, 3, 4, 5];
        const today = new Date().getDay();
        dayPicker.querySelectorAll(".profile-day-chip[data-day]").forEach((chip) => {
            const dayNum = parseInt(chip.dataset.day, 10);
            chip.setAttribute("aria-pressed", days.includes(dayNum) ? "true" : "false");
            chip.classList.toggle("profile-day-chip--today", dayNum === today);
        });
    }

    renderRecurringChecklistEditor();

    syncRecurringChecklistSettingsUi();
}

/** Reads the Settings form into the POST /profile payload. */
function collectProfileFromForm() {

    const currentTheme = localStorage.getItem("kanban-theme") || "midnight";
    const daysEl = document.getElementById("autoArchiveDoneDays");
    let autoArchiveDoneDays = 14;
    if (daysEl && daysEl.value !== "") {
        const n = parseInt(daysEl.value, 10);
        if (Number.isFinite(n)) autoArchiveDoneDays = Math.min(365, Math.max(0, n));
    }

    let wipLimitDoing = 0;
    const wipEl = document.getElementById("wipLimitDoing");
    if (wipEl && wipEl.value !== "") {
        const w = parseInt(wipEl.value, 10);
        if (Number.isFinite(w)) wipLimitDoing = Math.min(50, Math.max(0, w));
    }

    let endOfDayPromptHour = 17;
    const eodTimeEl = document.getElementById("endOfDayPromptTime");
    if (eodTimeEl && eodTimeEl.value) {
        const parts = eodTimeEl.value.split(":");
        const hh = parseInt(parts[0], 10);
        if (Number.isFinite(hh)) endOfDayPromptHour = Math.min(23, Math.max(0, hh));
    }

    let weeklyCsvExportHour = 17;
    let weeklyCsvExportMinute = 0;
    const weeklyCsvTimeEl = document.getElementById("weeklyCsvExportTime");
    if (weeklyCsvTimeEl && weeklyCsvTimeEl.value) {
        const parts = weeklyCsvTimeEl.value.split(":");
        const hh = parseInt(parts[0], 10);
        const mm = parseInt(parts[1], 10);
        if (Number.isFinite(hh)) weeklyCsvExportHour = Math.min(23, Math.max(0, hh));
        if (Number.isFinite(mm)) weeklyCsvExportMinute = Math.min(59, Math.max(0, mm));
    }

    let uiFontScalePct = 0;
    const uiFontEl = document.getElementById("uiFontScaleSelect");
    if (uiFontEl && uiFontEl.value !== "") {
        const u = parseInt(uiFontEl.value, 10);
        uiFontScalePct = nearestUiFontScaleOption(Number.isFinite(u) ? u : 0);
    }

    const newProfile = {
        name: document.getElementById("profileName")?.value.trim() || "",
        enableStandup: document.getElementById("toggleStandup")?.checked ?? true,
        enableQuickWin: document.getElementById("toggleQuickWin")?.checked ?? true,
        enableFocus: document.getElementById("toggleFocus")?.checked ?? true,
        enableReview: document.getElementById("toggleReview")?.checked ?? true,
        enableXP: document.getElementById("toggleXP")?.checked ?? false,
        enableBadges: document.getElementById("toggleBadges")?.checked ?? false,
        enableTheme: true,
        enableBreakReminder: document.getElementById("toggleBreakReminder")?.checked ?? false,
        enableMusic: document.getElementById("toggleMusic")?.checked ?? true,
        enableDueReminders: document.getElementById("toggleDueReminders")?.checked ?? false,
        calendarFeeds: calendarFeedsFromText(document.getElementById("profileCalendarFeeds")?.value),
        theme: currentTheme,
        autoArchiveDoneDays,
        labelPalette: collectLabelPaletteFromEditor(),
        enableQuickCapture: document.getElementById("toggleQuickCapture")?.checked ?? true,
        wipLimitDoing,
        enableEndOfDayPrompt: document.getElementById("toggleEndOfDayPrompt")?.checked ?? false,
        endOfDayPromptHour,
        enableWeeklyCsvExport: document.getElementById("toggleWeeklyCsvExport")?.checked ?? true,
        weeklyCsvExportHour,
        weeklyCsvExportMinute,
        uiFontScalePct,
        enableRecurringChecklist: document.getElementById("toggleRecurringChecklist")?.checked ?? false,
        recurringChecklistTitle:
            document.getElementById("recurringChecklistTitle")?.value.trim() || "Routine check-in",
        recurringChecklistSchedule:
            document.getElementById("recurringChecklistSchedule")?.value === "weekly" ? "weekly" : "daily",
        recurringChecklistDays: collectRecurringChecklistDaysFromForm(),
        recurringChecklistItems: collectRecurringChecklistItemsForSave(),
        columns: collectColumnsFromEditor(),
        timeZone: document.getElementById("profileTimeZone")?.value.trim() || "",
        holidayRegion: document.getElementById("profileHolidayRegion")?.value || "US",
        linkRules: linkRulesFromText(document.getElementById("profileLinkRules")?.value)
    };
    return newProfile;
}

let lastSavedProfilePayload = "";
let profileSaveTimer = null;
let profileSaving = null;
let profileSaveAgain = false;

function setSettingsSaveStatus(state) {
    const el = document.getElementById("settingsSaveStatus");
    if (!el) return;
    const text = {
        idle: "Changes save automatically",
        saving: "Saving…",
        saved: "All changes saved",
        error: "Couldn't save — check the server and try again"
    }[state];
    el.textContent = text || "";
    el.dataset.state = state;
}

function scheduleProfileSave(delay) {
    clearTimeout(profileSaveTimer);
    setSettingsSaveStatus("saving");
    profileSaveTimer = setTimeout(() => void saveProfileFromForm(), delay);
}

/** Saves the form if it changed since the last save. Overlapping calls coalesce into one follow-up save. */
async function saveProfileFromForm() {
    clearTimeout(profileSaveTimer);
    if (profileSaving) {
        profileSaveAgain = true;
        return profileSaving;
    }
    const newProfile = collectProfileFromForm();
    const payload = JSON.stringify(newProfile);
    if (payload === lastSavedProfilePayload) {
        setSettingsSaveStatus("saved");
        return;
    }
    setSettingsSaveStatus("saving");
    profileSaving = (async () => {
        try {
            if (newProfile.enableDueReminders && !userProfile.enableDueReminders) {
                const { requestReminderPermission } = await import("./due-reminders.js");
                await requestReminderPermission();
            }
            const res = await fetch("/profile", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: payload
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            lastSavedProfilePayload = payload;
            saveMorningPrefsToStorage();
            saveOptionalWorkspacePrefsToStorage();
            // Apply everywhere, but don't rewrite fields the user may still be typing in.
            await loadProfile({ keepForm: true });
            setSettingsSaveStatus("saved");
        } catch (error) {
            console.error("Failed to save profile:", error);
            setSettingsSaveStatus("error");
        }
    })();
    try {
        await profileSaving;
    } finally {
        profileSaving = null;
    }
    if (profileSaveAgain) {
        profileSaveAgain = false;
        await saveProfileFromForm();
    }
}

const LS_SETTINGS_TAB = "kanban-settings-tab";

function showSettingsTab(key) {
    const panels = [...document.querySelectorAll("[data-settings-panel]")];
    if (!panels.some((p) => p.dataset.settingsPanel === key)) key = panels[0]?.dataset.settingsPanel;
    panels.forEach((p) => (p.hidden = p.dataset.settingsPanel !== key));
    document.querySelectorAll("[data-settings-tab]").forEach((t) => {
        const on = t.dataset.settingsTab === key;
        t.classList.toggle("is-active", on);
        t.setAttribute("aria-selected", on ? "true" : "false");
        t.tabIndex = on ? 0 : -1;
    });
    const sel = document.getElementById("settingsTabSelect");
    if (sel) sel.value = key;
    document.querySelector(".settings-panels")?.scrollTo?.(0, 0);
    try {
        localStorage.setItem(LS_SETTINGS_TAB, key);
    } catch {
        /* ignore */
    }
}

export function initProfile() {
    const profileBtn = document.getElementById("profileBtn");
    const profileModal = document.getElementById("profileModal");
    const profileCancel = document.getElementById("profileCancel");
    const profileForm = document.getElementById("profileForm");

    const labelPaletteEditor = document.getElementById("labelPaletteEditor");
    labelPaletteEditor?.addEventListener("click", (e) => {
        const removeBtn = e.target.closest(".label-palette-remove");
        if (!removeBtn || !labelPaletteEditor.contains(removeBtn)) return;
        e.preventDefault();
        e.stopPropagation();
        removeBtn.closest(".label-palette-row")?.remove();
    });

    document.getElementById("addLabelPaletteRow")?.addEventListener("click", () => {
        const el = document.getElementById("labelPaletteEditor");
        if (!el) return;
        el.appendChild(createLabelPaletteRow("New label", "#4f6bff"));
        if (typeof lucide !== "undefined") lucide.createIcons({ node: el });
    });

    document.getElementById("toggleWeeklyCsvExport")?.addEventListener("change", (e) => {
        const timeEl = document.getElementById("weeklyCsvExportTime");
        if (timeEl) timeEl.disabled = !e.target.checked;
    });

    document.getElementById("toggleEndOfDayPrompt")?.addEventListener("change", (e) => {
        const timeEl = document.getElementById("endOfDayPromptTime");
        if (timeEl) timeEl.disabled = !e.target.checked;
    });

    const recurringEditor = document.getElementById("recurringChecklistEditor");
    recurringEditor?.addEventListener("click", (e) => {
        const removeBtn = e.target.closest(".recurring-checklist-editor-remove");
        if (!removeBtn || !recurringEditor.contains(removeBtn)) return;
        e.preventDefault();
        e.stopPropagation();
        removeBtn.closest(".recurring-checklist-editor-row")?.remove();
        renumberRecurringChecklistEditor();
    });

    document.getElementById("addRecurringChecklistRow")?.addEventListener("click", () => {
        const el = document.getElementById("recurringChecklistEditor");
        if (!el) return;
        const row = createRecurringChecklistRow("");
        el.appendChild(row);
        renumberRecurringChecklistEditor();
        el.dataset.synced = "true";
        if (typeof lucide !== "undefined") lucide.createIcons({ node: row });
        row.querySelector(".recurring-checklist-editor-text")?.focus();
    });

    document.querySelector(".recurring-schedule-segment")?.addEventListener("click", (e) => {
        const btn = e.target.closest(".recurring-schedule-segment-btn");
        if (!btn || btn.disabled) return;
        setRecurringScheduleMode(btn.dataset.schedule === "weekly" ? "weekly" : "daily");
        syncRecurringChecklistSettingsUi();
    });

    document.getElementById("recurringChecklistDays")?.closest(".recurring-checklist-settings-panel")?.addEventListener("click", (e) => {
        const preset = e.target.closest(".profile-day-preset");
        if (preset && !preset.disabled) {
            applyRecurringDayPreset(preset.dataset.days);
            return;
        }
        const chip = e.target.closest(".profile-day-chip");
        if (!chip || chip.disabled) return;
        const pressed = chip.getAttribute("aria-pressed") === "true";
        chip.setAttribute("aria-pressed", pressed ? "false" : "true");
    });

    document.getElementById("toggleRecurringChecklist")?.addEventListener("change", () => {
        syncRecurringChecklistSettingsUi();
    });

    profileBtn?.addEventListener("click", () => {
        updateProfileForm();
        renderRecurringChecklistEditor();
        lastSavedProfilePayload = JSON.stringify(collectProfileFromForm());
        setSettingsSaveStatus("idle");
        try {
            showSettingsTab(localStorage.getItem(LS_SETTINGS_TAB) || "general");
        } catch {
            showSettingsTab("general");
        }
        profileModal?.classList.add("open");
        if (typeof lucide !== "undefined" && profileModal) lucide.createIcons({ node: profileModal });
        void import("./settings-data.js").then((m) => m.refreshSettingsData());
    });

    // "Done": settings are already saved; flush anything still pending, then close.
    profileCancel?.addEventListener("click", async () => {
        await saveProfileFromForm();
        profileModal?.classList.remove("open");
    });
    wireColumnsEditor();

    // However Settings closes (Done, ✕, backdrop, Esc): save anything pending, and rebuild the board
    // if columns were added, removed or reordered.
    if (profileModal) {
        let wasOpen = profileModal.classList.contains("open");
        new MutationObserver(async () => {
            const open = profileModal.classList.contains("open");
            if (wasOpen && !open) {
                await saveProfileFromForm();
                if (columnsStructureChanged()) window.location.reload();
            }
            wasOpen = open;
        }).observe(profileModal, { attributes: true, attributeFilter: ["class"] });
    }

    // Section headings inside tabs are titles; keep them from collapsing their section.
    document.querySelectorAll("#profileModal .settings-panel details > summary").forEach((sum) => {
        sum.tabIndex = -1;
        sum.addEventListener("click", (e) => e.preventDefault());
    });

    document.querySelectorAll("[data-settings-tab]").forEach((tab) => {
        tab.addEventListener("click", () => showSettingsTab(tab.dataset.settingsTab));
    });
    document.querySelector(".settings-tabs")?.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        const tabs = [...document.querySelectorAll("[data-settings-tab]")];
        const i = tabs.findIndex((t) => t.classList.contains("is-active"));
        const next = tabs[(i + (e.key === "ArrowDown" ? 1 : -1) + tabs.length) % tabs.length];
        e.preventDefault();
        showSettingsTab(next.dataset.settingsTab);
        next.focus();
    });
    document.getElementById("settingsTabSelect")?.addEventListener("change", (e) => {
        e.stopPropagation(); // not a setting — don't trigger autosave
        showSettingsTab(e.target.value);
    });

    const themeGrid = document.getElementById("themeSelectGrid");
    themeGrid?.addEventListener("click", e => {
        const btn = e.target.closest("[data-theme]");
        if (!btn) return;
        applyTheme(btn.dataset.theme);
    });

    document.getElementById("uiFontScaleSelect")?.addEventListener("change", (e) => {
        const v = parseInt(e.target.value, 10);
        applyUIFontScalePct(Number.isFinite(v) ? v : 0);
    });

    // Settings save as you change them: debounced autosave; the footer shows the state.
    profileForm?.addEventListener("submit", (e) => {
        e.preventDefault();
        void saveProfileFromForm();
    });
    profileForm?.addEventListener("change", () => scheduleProfileSave(250));
    profileForm?.addEventListener("input", (e) => {
        if (e.target.matches?.("textarea, input[type=text], input[type=search], input:not([type])")) scheduleProfileSave(900);
    });
    profileForm?.addEventListener("click", (e) => {
        if (
            e.target.closest?.(
                ".columns-editor-remove, .columns-editor-up, .columns-editor-down, .label-palette-remove, .recurring-checklist-editor-remove, .profile-day-chip, .profile-day-preset, .recurring-schedule-segment-btn, .theme-select-option, #addLabelPaletteRow, #addRecurringChecklistRow"
            )
        ) {
            scheduleProfileSave(400);
        }
    });

    // Side navigation collapse/expand
    const sideNav = document.getElementById("sideNav");
    const sideNavToggle = document.getElementById("sideNavToggle");
    const sideNavToggleIcon = document.getElementById("sideNavToggleIcon");

    function syncSideNavToggleUi(isCollapsed) {
        if (sideNavToggleIcon) {
            sideNavToggleIcon.setAttribute("data-lucide", isCollapsed ? "panel-left-open" : "panel-left-close");
        }
        if (sideNavToggle) {
            sideNavToggle.title = isCollapsed ? "Expand sidebar" : "Collapse sidebar";
            sideNavToggle.setAttribute("aria-label", isCollapsed ? "Expand sidebar" : "Collapse sidebar");
            sideNavToggle.setAttribute("aria-expanded", isCollapsed ? "false" : "true");
        }
        if (typeof lucide !== "undefined") {
            lucide.createIcons({ node: sideNavToggle || sideNav });
        }
        document.dispatchEvent(new CustomEvent("kanban:side-nav-changed", { detail: { collapsed: isCollapsed } }));
    }

    const sideNavExpanded = localStorage.getItem("sideNavExpanded");
    if (sideNavExpanded === "false" && sideNav) {
        sideNav.classList.add("collapsed");
        syncSideNavToggleUi(true);
    } else {
        syncSideNavToggleUi(false);
    }

    sideNavToggle?.addEventListener("click", () => {
        const isCollapsed = sideNav?.classList.toggle("collapsed");
        localStorage.setItem("sideNavExpanded", isCollapsed ? "false" : "true");
        syncSideNavToggleUi(Boolean(isCollapsed));
    });

    // Friday review reminder
    const today = new Date();
    const isFriday = today.getDay() === 5;
    const reviewBtn = document.getElementById("reviewWorkspaceBtn");

    if (reviewBtn && isFriday) {
        reviewBtn.classList.add("friday-reminder");
        reviewBtn.title = "It's Friday! Time to export your weekly review";
    }
}
