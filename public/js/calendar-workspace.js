import { meetingNoteButtonHtml } from "./meeting-notes.js";
import { openCardById, setPrimaryView } from "./desk-files.js";
import { escapeHtml, escapeAttr } from "./labels.js";
import { showToast } from "./ui.js";
import { recordServerDeleteUndo } from "./destructive-undo.js";
import { initCalendarDrag } from "./calendar-drag.js";
import { syncCalendarPresenceUi } from "./calendar-briefing.js";

/** @type {object[]} */
let events = [];
/** @type {{ id: number, name: string }[]} */
let teamRoster = [];
/** @type {Date} */
let gridAnchor = startOfMonth(new Date());
/** @type {1|3|4} */
let monthsVisible = 1; // one readable month by default; 3 and 4 are a click away (remembered)

/** @type {"all"|"pto"|"release"|"holiday"|"due"} */
let filterMode = "all";
/** @type {string|null} */
let dayDetailYmd = null;

const FILTER_LS_KEY = "kanban-calendar-filter";
const MONTHS_LS_KEY = "kanban-calendar-months";
const OTHER_HOLIDAYS_LS_KEY = "kanban-calendar-other-holidays";
const EVENT_TYPE_LS_KEY = "kanban-calendar-event-type";

const CALENDAR_EVENT_TYPES = new Set(["pto", "event", "release", "holiday", "other"]);

/** @type {boolean} */
let showHolidaysInOther = true;

function maxWeekLanes() {
    return monthsVisible === 1 ? 6 : 4;
}

function startOfMonth(d) {
    return new Date(d.getFullYear(), d.getMonth(), 1);
}

function parseYmd(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "").trim());
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]) - 1;
    const day = Number(m[3]);
    const dt = new Date(y, mo, day);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo || dt.getDate() !== day) return null;
    return dt;
}

function formatYmd(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function todayYmd() {
    return formatYmd(new Date());
}

function addMonths(d, n) {
    return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

function personColor(name) {
    const s = String(name || "Team").trim();
    let h = 0;
    for (let i = 0; i < s.length; i++) h = s.charCodeAt(i) + ((h << 5) - h);
    const hue = Math.abs(h) % 360;
    return `hsl(${hue} 58% 48%)`;
}

function eventLabel(ev) {
    if (ev.eventType === "pto" && ev.personName) return ev.personName;
    return ev.title || ev.personName || "Event";
}

function calendarTypeBadgeLabel(eventType) {
    if (eventType === "pto") return "PTO";
    if (eventType === "holiday") return "Holiday";
    if (eventType === "release") return "Release";
    if (eventType === "event") return "Event";
    if (eventType === "other") return "Other";
    return eventType || "Event";
}

function calendarTypeBadgeClass(eventType) {
    if (eventType === "pto") return "calendar-list-badge--pto";
    if (eventType === "holiday") return "calendar-list-badge--holiday";
    if (eventType === "release") return "calendar-list-badge--release";
    return "";
}

function eventInRange(ev, day) {
    const start = parseYmd(ev.startDate);
    const end = parseYmd(ev.endDate || ev.startDate);
    const d = parseYmd(formatYmd(day));
    if (!start || !end || !d) return false;
    return d >= start && d <= end;
}

function formatRangeShort(startYmd, endYmd) {
    const s = parseYmd(startYmd);
    const e = parseYmd(endYmd || startYmd);
    if (!s) return startYmd;
    const opts = { month: "short", day: "numeric" };
    const sStr = s.toLocaleDateString(undefined, opts);
    if (!e || formatYmd(s) === formatYmd(e)) return sStr;
    const sameYear = s.getFullYear() === e.getFullYear();
    const eStr = e.toLocaleDateString(undefined, sameYear ? opts : { ...opts, year: "numeric" });
    return `${sStr} – ${eStr}`;
}

function formatDayLong(ymd) {
    const d = parseYmd(ymd);
    if (!d) return ymd;
    return d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

function daysUntil(startYmd) {
    const s = parseYmd(startYmd);
    const t = parseYmd(todayYmd());
    if (!s || !t) return 0;
    return Math.round((s - t) / 86400000);
}

function loadFilterPrefs() {
    try {
        const f = localStorage.getItem(FILTER_LS_KEY);
        if (f === "all" || f === "pto" || f === "release" || f === "holiday" || f === "due") filterMode = f;
        const m = Number(localStorage.getItem(MONTHS_LS_KEY));
        if (m === 1 || m === 3 || m === 4) monthsVisible = m;
        const holidays = localStorage.getItem(OTHER_HOLIDAYS_LS_KEY);
        if (holidays === "0" || holidays === "false") showHolidaysInOther = false;
        else if (holidays === "1" || holidays === "true") showHolidaysInOther = true;
    } catch {
        /* ignore */
    }
}

function saveOtherHolidaysPref() {
    try {
        localStorage.setItem(OTHER_HOLIDAYS_LS_KEY, showHolidaysInOther ? "1" : "0");
    } catch {
        /* ignore */
    }
}

function syncOtherHolidaysToggle() {
    const toggle = document.getElementById("calendarOtherHolidaysToggle");
    if (toggle instanceof HTMLInputElement) toggle.checked = showHolidaysInOther;
}

function saveFilterPrefs() {
    try {
        localStorage.setItem(FILTER_LS_KEY, filterMode);
        localStorage.setItem(MONTHS_LS_KEY, String(monthsVisible));
    } catch {
        /* ignore */
    }
}

function eventMatchesTypeFilter(ev) {
    if (filterMode === "all") return true;
    if (filterMode === "pto") return ev.eventType === "pto";
    if (filterMode === "release") return ev.eventType === "release";
    if (filterMode === "holiday") return ev.eventType === "holiday";
    if (filterMode === "due") return false;
    return true;
}

function loadCreateEventTypePref() {
    try {
        const t = localStorage.getItem(EVENT_TYPE_LS_KEY);
        if (t && CALENDAR_EVENT_TYPES.has(t)) return t;
    } catch {
        /* ignore */
    }
    return "event";
}

function saveCreateEventTypePref(eventType) {
    if (!CALENDAR_EVENT_TYPES.has(eventType)) return;
    try {
        localStorage.setItem(EVENT_TYPE_LS_KEY, eventType);
    } catch {
        /* ignore */
    }
}

function filteredEvents(list = events) {
    return list.filter((ev) => eventMatchesTypeFilter(ev));
}

function eventVisibleOnGrid(ev) {
    return eventMatchesTypeFilter(ev);
}

function pillColor(ev) {
    if (ev.eventType === "pto") return personColor(ev.personName);
    if (ev.eventType === "holiday") return "var(--accent-warning, #c9872a)";
    if (ev.eventType === "release") return "var(--accent-success)";
    return "var(--accent-primary)";
}

async function loadEvents() {
    const res = await fetch("/calendar-events", { cache: "no-store" });
    if (!res.ok) throw new Error("load failed");
    const raw = await res.json();
    events = Array.isArray(raw) ? raw : [];
}

/** Read-only meetings from subscribed .ics feeds (Settings → Calendar feeds), keyed by YYYY-MM-DD. */
let feedEventsByDay = new Map();
let feedErrors = [];

async function loadFeedEvents({ refresh = false } = {}) {
    const today = new Date();
    const from = new Date(today.getFullYear(), today.getMonth() - 2, 1);
    const to = new Date(today.getFullYear(), today.getMonth() + 7, 0);
    const qs = new URLSearchParams({ start: formatYmd(from), end: formatYmd(to) });
    if (refresh) qs.set("refresh", "1");
    feedEventsByDay = new Map();
    feedErrors = [];
    try {
        const res = await fetch(`/calendar-feed-events?${qs}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        feedErrors = Array.isArray(data.errors) ? data.errors : [];
        for (const ev of data.events || []) {
            const start = parseYmd(ev.date);
            const end = parseYmd(ev.endDate || ev.date) || start;
            if (!start) continue;
            for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
                const key = formatYmd(d);
                if (!feedEventsByDay.has(key)) feedEventsByDay.set(key, []);
                feedEventsByDay.get(key).push(ev);
            }
        }
    } catch {
        /* offline: calendar still works without feeds */
    }
}

/** How many cards due on one day it takes to show them as one "N due" chip */
const DUE_GROUP_AT = 3;

/** Open board cards with a due date: { id, title, dueDate } */
let dueCards = [];

async function loadDueCards() {
    try {
        const res = await fetch("/board-sync", { cache: "no-store" });
        if (!res.ok) return;
        const { cards } = await res.json();
        dueCards = cards
            .filter((c) => c.dueDate && c.status !== "Done" && !c.snoozed)
            .map((c) => ({ id: c.id, title: c.title, dueDate: c.dueDate.slice(0, 10) }));
    } catch {
        /* the calendar still works without them */
    }
}

function cardsDueOn(ymd) {
    return dueCards.filter((c) => c.dueDate === ymd);
}

function meetingsOn(ymd) {
    return feedEventsByDay.get(ymd) || [];
}

async function loadTeamRoster() {
    const res = await fetch("/calendar-team", { cache: "no-store" });
    if (!res.ok) throw new Error("team load failed");
    const raw = await res.json();
    teamRoster = Array.isArray(raw) ? raw : [];
}

function rosterNames() {
    return teamRoster
        .map((m) => String(m.name || "").trim())
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

const EVENT_TYPE_LABELS = {
    pto: "PTO — team member out",
    event: "General event",
    release: "Release",
    holiday: "Holiday",
    other: "Other"
};

function eventTypeLabel(value) {
    return EVENT_TYPE_LABELS[value] || EVENT_TYPE_LABELS.event;
}

/**
 * Set value on a `.calendar-dd` (hidden input + trigger label + selected option).
 * @param {HTMLElement|null} dd
 * @param {string} value
 * @param {{ label?: string, placeholder?: string }} [opts]
 */
function setCalendarDdValue(dd, value, opts = {}) {
    if (!dd || !dd.classList.contains("calendar-dd")) return;
    const hidden = dd.querySelector('input[type="hidden"]');
    const valueEl = dd.querySelector(".calendar-dd-value");
    const trigger = dd.querySelector(".calendar-dd-trigger");
    const next = value == null ? "" : String(value);
    const placeholder = opts.placeholder || "Select…";
    const label =
        opts.label != null
            ? opts.label
            : next
              ? dd.classList.contains("calendar-dd--person")
                  ? next
                  : eventTypeLabel(next)
              : placeholder;

    if (hidden) hidden.value = next;
    dd.dataset.value = next;
    if (dd.hasAttribute("data-cal-type") || dd.querySelector("[data-cal-type]")) {
        dd.dataset.calType = next || "event";
    }
    if (valueEl) {
        valueEl.textContent = label;
        valueEl.classList.toggle("calendar-dd-value--placeholder", !next);
    }
    if (trigger) {
        trigger.disabled = dd.classList.contains("is-disabled");
        const fieldLabel = dd.closest(".calendar-field")?.querySelector(".calendar-field-label")?.textContent || "Choice";
        trigger.setAttribute("aria-label", next ? `${fieldLabel}: ${label}` : fieldLabel);
    }
    dd.querySelectorAll('.calendar-dd-option[role="option"]').forEach((opt) => {
        const sel = opt.dataset.value === next;
        opt.setAttribute("aria-selected", sel ? "true" : "false");
        opt.classList.toggle("is-selected", sel);
    });
}

function setCalendarDdDisabled(dd, disabled) {
    if (!dd) return;
    dd.classList.toggle("is-disabled", Boolean(disabled));
    const trigger = dd.querySelector(".calendar-dd-trigger");
    if (trigger) trigger.disabled = Boolean(disabled);
}

/** One-time listeners per `.calendar-dd` (idempotent via data-cal-dd-wired). */
function wireCalendarDd(dd) {
    if (!dd || dd.getAttribute("data-cal-dd-wired") === "1") return;
    const trigger = dd.querySelector(".calendar-dd-trigger");
    const menu = dd.querySelector(".calendar-dd-menu");
    const hidden = dd.querySelector('input[type="hidden"]');
    if (!trigger || !menu || !hidden) return;

    let docClick = null;
    let docKey = null;
    let winResize = null;
    let scrollClose = null;

    function applyMenuGeometry() {
        const r = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - r.bottom;
        const preferUp = spaceBelow < 220 && r.top > spaceBelow;
        menu.style.position = "fixed";
        menu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - r.width - 8))}px`;
        menu.style.width = `${r.width}px`;
        menu.style.minWidth = `${Math.min(r.width, 280)}px`;
        menu.style.zIndex = "2100";
        if (preferUp) {
            menu.style.top = "auto";
            menu.style.bottom = `${window.innerHeight - r.top + 4}px`;
            menu.style.maxHeight = `${Math.min(260, r.top - 12)}px`;
        } else {
            menu.style.bottom = "auto";
            menu.style.top = `${r.bottom + 4}px`;
            menu.style.maxHeight = `${Math.min(260, spaceBelow - 12)}px`;
        }
    }

    function clearMenuGeometry() {
        menu.style.position = "";
        menu.style.left = "";
        menu.style.top = "";
        menu.style.bottom = "";
        menu.style.width = "";
        menu.style.minWidth = "";
        menu.style.maxHeight = "";
        menu.style.zIndex = "";
    }

    function closeMenu() {
        if (menu.hidden) return;
        menu.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
        dd.classList.remove("is-open");
        clearMenuGeometry();
        if (winResize) {
            window.removeEventListener("resize", winResize);
            winResize = null;
        }
        if (scrollClose) {
            document.removeEventListener("scroll", scrollClose, true);
            scrollClose = null;
        }
        if (docClick) {
            document.removeEventListener("click", docClick, true);
            document.removeEventListener("keydown", docKey, true);
            docClick = null;
            docKey = null;
        }
    }

    function openMenu() {
        if (!menu.hidden || dd.classList.contains("is-disabled") || trigger.disabled) return;
        document.querySelectorAll(".calendar-dd.is-open").forEach((other) => {
            if (other !== dd) other.dispatchEvent(new CustomEvent("calendar-dd-close"));
        });
        menu.hidden = false;
        trigger.setAttribute("aria-expanded", "true");
        dd.classList.add("is-open");
        applyMenuGeometry();
        winResize = () => closeMenu();
        window.addEventListener("resize", winResize);
        scrollClose = (e) => {
            const t = e.target;
            if (t === menu || (t instanceof Node && menu.contains(t))) return;
            closeMenu();
        };
        document.addEventListener("scroll", scrollClose, true);
        requestAnimationFrame(() => {
            docKey = (e) => {
                if (e.key === "Escape") closeMenu();
            };
            docClick = (e) => {
                if (!dd.contains(e.target) && !menu.contains(e.target)) closeMenu();
            };
            document.addEventListener("keydown", docKey, true);
            document.addEventListener("click", docClick, true);
        });
    }

    dd.addEventListener("calendar-dd-close", closeMenu);

    trigger.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (menu.hidden) openMenu();
        else closeMenu();
    });

    menu.addEventListener(
        "wheel",
        (e) => {
            e.stopPropagation();
        },
        { passive: true }
    );

    menu.addEventListener(
        "touchmove",
        (e) => {
            e.stopPropagation();
        },
        { passive: true }
    );

    menu.addEventListener("click", (e) => {
        const opt = e.target.closest(".calendar-dd-option");
        if (!opt || opt.getAttribute("aria-disabled") === "true") return;
        e.preventDefault();
        e.stopPropagation();
        const val = opt.dataset.value || "";
        const label = opt.querySelector(".calendar-dd-option-label")?.textContent?.trim() || val;
        setCalendarDdValue(dd, val, { label: val ? label : undefined });
        closeMenu();
        hidden.dispatchEvent(new Event("change", { bubbles: true }));
    });

    trigger.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            if (menu.hidden) {
                e.preventDefault();
                openMenu();
                const options = [...menu.querySelectorAll('.calendar-dd-option[role="option"]:not([aria-disabled="true"])')];
                const idx = e.key === "ArrowDown" ? 0 : options.length - 1;
                options[idx]?.focus();
            }
        } else if ((e.key === "Enter" || e.key === " ") && menu.hidden) {
            e.preventDefault();
            openMenu();
        }
    });

    menu.addEventListener("keydown", (e) => {
        const options = [...menu.querySelectorAll('.calendar-dd-option[role="option"]:not([aria-disabled="true"])')];
        const cur = options.indexOf(document.activeElement);
        if (e.key === "Escape") {
            e.preventDefault();
            closeMenu();
            trigger.focus();
            return;
        }
        if (e.key === "ArrowDown") {
            e.preventDefault();
            if (cur === -1) options[0]?.focus();
            else options[Math.min(options.length - 1, cur + 1)]?.focus();
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (cur === -1) options[options.length - 1]?.focus();
            else options[Math.max(0, cur - 1)]?.focus();
        } else if (e.key === "Enter" || e.key === " ") {
            const act = document.activeElement;
            if (act?.matches?.(".calendar-dd-option")) {
                e.preventDefault();
                const val = act.dataset.value || "";
                const label = act.querySelector(".calendar-dd-option-label")?.textContent?.trim() || val;
                setCalendarDdValue(dd, val, { label: val ? label : undefined });
                closeMenu();
                trigger.focus();
                hidden.dispatchEvent(new Event("change", { bubbles: true }));
            }
        }
    });

    menu.querySelectorAll(".calendar-dd-option").forEach((el) => {
        if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    });

    dd.setAttribute("data-cal-dd-wired", "1");
}

function wireAllCalendarDropdowns(root = document) {
    root.querySelectorAll('.calendar-dd:not([data-cal-dd-wired="1"])').forEach(wireCalendarDd);
}

function formatRangeLabel(startYmd, endYmd) {
    if (!startYmd) return "";
    return formatRangeShort(startYmd, endYmd || startYmd);
}

/**
 * Sync hidden inputs + trigger label for a `.calendar-range-picker`.
 * @param {HTMLElement|null} root
 * @param {string} startYmd
 * @param {string} endYmd
 */
function setCalendarRangeValue(root, startYmd, endYmd) {
    if (!root) return;
    const startInput = root.querySelector('input[id$="StartInput"], input[name="startDate"]');
    const endInput = root.querySelector('input[id$="EndInput"], input[name="endDate"]');
    const labelEl = root.querySelector("[data-range-label]");
    let s = String(startYmd || "").trim();
    let e = String(endYmd || "").trim() || s;
    if (s && e && e < s) {
        const t = s;
        s = e;
        e = t;
    }
    if (startInput instanceof HTMLInputElement) startInput.value = s;
    if (endInput instanceof HTMLInputElement) endInput.value = e || s;
    if (labelEl) {
        const text = formatRangeLabel(s, e);
        labelEl.textContent = text || "Select dates…";
        labelEl.classList.toggle("calendar-range-trigger__text--placeholder", !s);
    }
    root.dataset.start = s;
    root.dataset.end = e || s;
}

function wireCalendarRangePicker(root) {
    if (!root || root.getAttribute("data-cal-range-wired") === "1") return;
    const trigger = root.querySelector(".calendar-range-trigger");
    const popover = root.querySelector(".calendar-range-popover");
    const grid = root.querySelector("[data-range-grid]");
    const monthEl = root.querySelector("[data-range-month]");
    const hintEl = root.querySelector("[data-range-hint]");
    const startInput = root.querySelector('input[id$="StartInput"], input[name="startDate"]');
    const endInput = root.querySelector('input[id$="EndInput"], input[name="endDate"]');
    if (!trigger || !popover || !grid || !(startInput instanceof HTMLInputElement) || !(endInput instanceof HTMLInputElement))
        return;

    /** @type {Date} */
    let viewMonth = startOfMonth(new Date());
    /** @type {string} */
    let draftStart = startInput.value || "";
    /** @type {string} */
    let draftEnd = endInput.value || "";
    /** @type {"start"|"end"} */
    let pickStep = "start";

    let docClick = null;
    let docKey = null;

    function syncHint() {
        if (!hintEl) return;
        if (!draftStart) hintEl.textContent = "Click a start date, then an end date";
        else if (pickStep === "end") hintEl.textContent = "Now click an end date (or the same day)";
        else hintEl.textContent = formatRangeLabel(draftStart, draftEnd) || "Range selected";
    }

    function applyCommitted() {
        setCalendarRangeValue(root, draftStart, draftEnd || draftStart);
        startInput.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function closePopover() {
        if (popover.hidden) return;
        popover.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
        root.classList.remove("is-open");
        if (docClick) {
            document.removeEventListener("click", docClick, true);
            document.removeEventListener("keydown", docKey, true);
            docClick = null;
            docKey = null;
        }
    }

    function renderGrid() {
        const y = viewMonth.getFullYear();
        const mo = viewMonth.getMonth();
        if (monthEl) {
            monthEl.textContent = viewMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" });
        }
        const firstDow = new Date(y, mo, 1).getDay();
        const dim = new Date(y, mo + 1, 0).getDate();
        const today = todayYmd();
        const s = draftStart;
        const e = draftEnd || draftStart;
        const rangeLo = s && e ? (s <= e ? s : e) : s;
        const rangeHi = s && e ? (s <= e ? e : s) : s;

        let html = "";
        for (let i = 0; i < firstDow; i++) {
            html += '<span class="calendar-range-day calendar-range-day--empty" aria-hidden="true"></span>';
        }
        for (let day = 1; day <= dim; day++) {
            const ymd = formatYmd(new Date(y, mo, day));
            const classes = ["calendar-range-day"];
            if (ymd === today) classes.push("is-today");
            if (rangeLo && ymd === rangeLo) classes.push("is-start");
            if (rangeHi && ymd === rangeHi) classes.push("is-end");
            if (rangeLo && rangeHi && ymd > rangeLo && ymd < rangeHi) classes.push("is-in-range");
            if (rangeLo && rangeHi && rangeLo === rangeHi && ymd === rangeLo) classes.push("is-single");
            html += `<button type="button" class="${classes.join(" ")}" data-ymd="${ymd}" aria-label="${ymd}">${day}</button>`;
        }
        grid.innerHTML = html;
        syncHint();
    }

    function openPopover() {
        if (!popover.hidden) return;
        document.querySelectorAll(".calendar-range-picker.is-open").forEach((other) => {
            if (other !== root) other.dispatchEvent(new CustomEvent("calendar-range-close"));
        });
        draftStart = startInput.value || "";
        draftEnd = endInput.value || "";
        pickStep = "start";
        const anchor = parseYmd(draftStart) || new Date();
        viewMonth = startOfMonth(anchor);
        popover.hidden = false;
        trigger.setAttribute("aria-expanded", "true");
        root.classList.add("is-open");
        renderGrid();
        if (typeof lucide !== "undefined") lucide.createIcons({ node: popover });
        requestAnimationFrame(() => {
            docKey = (e) => {
                if (e.key === "Escape") closePopover();
            };
            docClick = (e) => {
                if (!root.contains(e.target)) closePopover();
            };
            document.addEventListener("keydown", docKey, true);
            document.addEventListener("click", docClick, true);
        });
    }

    root.addEventListener("calendar-range-close", closePopover);

    trigger.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (popover.hidden) openPopover();
        else closePopover();
    });

    root.querySelectorAll("[data-range-nav]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const dir = Number(btn.getAttribute("data-range-nav")) || 0;
            viewMonth = addMonths(viewMonth, dir);
            renderGrid();
        });
    });

    grid.addEventListener("click", (e) => {
        const dayBtn = e.target.closest(".calendar-range-day[data-ymd]");
        if (!dayBtn) return;
        e.preventDefault();
        e.stopPropagation();
        const ymd = dayBtn.getAttribute("data-ymd") || "";
        if (!ymd) return;

        if (pickStep === "start" || !draftStart) {
            draftStart = ymd;
            draftEnd = ymd;
            pickStep = "end";
            renderGrid();
            return;
        }

        // second click
        if (ymd < draftStart) {
            draftEnd = draftStart;
            draftStart = ymd;
        } else {
            draftEnd = ymd;
        }
        pickStep = "start";
        applyCommitted();
        renderGrid();
        // Keep open briefly so user sees the range; Done also closes
    });

    root.querySelector("[data-range-clear]")?.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        draftStart = "";
        draftEnd = "";
        pickStep = "start";
        setCalendarRangeValue(root, "", "");
        startInput.dispatchEvent(new Event("change", { bubbles: true }));
        renderGrid();
    });

    root.querySelector("[data-range-done]")?.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (draftStart) applyCommitted();
        closePopover();
    });

    // Initialize label from any existing values
    setCalendarRangeValue(root, startInput.value, endInput.value);
    root.setAttribute("data-cal-range-wired", "1");
}

function wireAllCalendarRangePickers(root = document) {
    root.querySelectorAll('.calendar-range-picker:not([data-cal-range-wired="1"])').forEach(wireCalendarRangePicker);
}

function buildPersonMenuHtml(selected = "", { includeLegacy = false, emptyMessage = "" } = {}) {
    const names = rosterNames();
    const legacy = includeLegacy && selected && !names.some((n) => n.toLowerCase() === selected.toLowerCase()) ? [selected] : [];
    const all = [...legacy, ...names];
    if (!all.length) {
        const msg = emptyMessage || "No team members yet";
        return `<li role="option" class="calendar-dd-option calendar-dd-option--empty" data-value="" aria-selected="false" aria-disabled="true" tabindex="-1"><span class="calendar-dd-option-label">${escapeHtml(msg)}</span></li>`;
    }
    let html = `<li role="option" class="calendar-dd-option${!selected ? " is-selected" : ""}" data-value="" aria-selected="${!selected ? "true" : "false"}" tabindex="-1"><span class="calendar-dd-option-label">Select…</span></li>`;
    for (const n of all) {
        const sel = n === selected;
        html += `<li role="option" class="calendar-dd-option${sel ? " is-selected" : ""}" data-value="${escapeAttr(n)}" aria-selected="${sel ? "true" : "false"}" tabindex="-1"><span class="calendar-dd-person-dot" aria-hidden="true" style="background:${personColor(n)}"></span><span class="calendar-dd-option-label">${escapeHtml(n)}</span></li>`;
    }
    return html;
}

function syncPersonSelect(selectId, selected = "", { includeLegacy = false, isCreate = false } = {}) {
    const hidden = document.getElementById(selectId);
    const dd = hidden?.closest?.(".calendar-dd");
    const menu = dd?.querySelector?.(".calendar-dd-menu");
    const hintId = isCreate ? "calendarPersonRosterHint" : null;
    const hint = hintId ? document.getElementById(hintId) : null;
    if (!hidden || !dd || !menu) return;

    const names = rosterNames();
    if (!names.length && isCreate) {
        menu.innerHTML = buildPersonMenuHtml("", { emptyMessage: "No team members yet" });
        setCalendarDdValue(dd, "", { placeholder: "No team members yet" });
        setCalendarDdDisabled(dd, true);
        if (hint) hint.hidden = false;
        return;
    }

    setCalendarDdDisabled(dd, false);
    if (hint) hint.hidden = true;
    menu.innerHTML = buildPersonMenuHtml(selected, { includeLegacy });
    setCalendarDdValue(dd, selected, { label: selected || undefined, placeholder: "Select…" });
}

function readPersonFromSelect(selectId) {
    const el = document.getElementById(selectId);
    if (el instanceof HTMLInputElement && el.value) return el.value.trim();
    if (el instanceof HTMLSelectElement && el.value) return el.value.trim();
    return "";
}

function syncFormForType(prefix = "") {
    const isEdit = prefix === "edit";
    const typeEl = document.getElementById(isEdit ? "calendarEditEventType" : "calendarEventType");
    const personWrap = document.getElementById(isEdit ? "calendarEditPersonField" : "calendarPersonField");
    const personHidden = document.getElementById(isEdit ? "calendarEditPersonSelect" : "calendarPersonSelect");
    const personDd = personHidden?.closest?.(".calendar-dd");
    const titleWrap = document.getElementById(isEdit ? "calendarEditTitleField" : "calendarTitleField");
    const titleInput = document.getElementById(isEdit ? "calendarEditTitleInput" : "calendarTitleInput");
    if (!typeEl) return;
    const isPto = typeEl.value === "pto";
    if (personWrap) personWrap.hidden = !isPto;
    if (titleWrap) titleWrap.hidden = isPto;
    if (!isPto && personDd) setCalendarDdValue(personDd, "", { placeholder: "Select…" });
    if (titleInput instanceof HTMLInputElement) titleInput.required = !isPto;
}

function applyCreateEventTypePref() {
    const typeEl = document.getElementById("calendarEventType");
    const dd = document.getElementById("calendarEventTypeDd");
    if (!(typeEl instanceof HTMLInputElement) || !dd) return;
    const next = loadCreateEventTypePref();
    setCalendarDdValue(dd, next);
    syncFormForType();
}

function syncFilterChips() {
    document.querySelectorAll(".calendar-filter-chip[data-cal-filter]").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-cal-filter") === filterMode);
    });
    document.querySelectorAll(".calendar-filter-chip[data-cal-months]").forEach((btn) => {
        btn.classList.toggle("active", Number(btn.getAttribute("data-cal-months")) === monthsVisible);
    });
}

function buildMonthWeeks(y, mo) {
    const firstDow = new Date(y, mo, 1).getDay();
    const dim = new Date(y, mo + 1, 0).getDate();
    /** @type {(string|null)[][]} */
    const weeks = [];
    /** @type {(string|null)[]} */
    let week = Array(7).fill(null);
    let day = 1;
    for (let i = firstDow; i < 7 && day <= dim; i++) {
        week[i] = formatYmd(new Date(y, mo, day++));
    }
    weeks.push(week);
    while (day <= dim) {
        week = Array(7).fill(null);
        for (let i = 0; i < 7 && day <= dim; i++) {
            week[i] = formatYmd(new Date(y, mo, day++));
        }
        weeks.push(week);
    }
    return weeks;
}

function eventOverlapsWeek(ev, week) {
    const end = ev.endDate || ev.startDate;
    return week.some((ymd) => ymd && ymd >= ev.startDate && ymd <= end);
}

function weekSegmentForEvent(ev, week) {
    const end = ev.endDate || ev.startDate;
    let startCol = -1;
    let endCol = -1;
    for (let c = 0; c < 7; c++) {
        const ymd = week[c];
        if (!ymd || ymd < ev.startDate || ymd > end) continue;
        if (startCol === -1) startCol = c;
        endCol = c;
    }
    if (startCol === -1) return null;
    return { startCol, endCol, span: endCol - startCol + 1 };
}

function assignWeekLanes(segments) {
    const sorted = [...segments].sort((a, b) => {
        if (a.seg.startCol !== b.seg.startCol) return a.seg.startCol - b.seg.startCol;
        return b.seg.span - a.seg.span;
    });
    /** @type {number[]} */
    const laneEnds = [];
    /** @type {{ ev: object, seg: { startCol: number, endCol: number, span: number }, lane: number }[]} */
    const result = [];
    for (const item of sorted) {
        let lane = 0;
        while (lane < laneEnds.length && laneEnds[lane] >= item.seg.startCol) lane++;
        laneEnds[lane] = item.seg.endCol;
        result.push({ ...item, lane });
    }
    return result;
}

function weekLaneStats(week) {
    const laneCap = maxWeekLanes();
    const visibleEv = events.filter((ev) => eventVisibleOnGrid(ev));
    const overlapping = visibleEv.filter((ev) => eventOverlapsWeek(ev, week));
    const segments = overlapping.map((ev) => ({ ev, seg: weekSegmentForEvent(ev, week) })).filter((item) => item.seg);
    const assigned = assignWeekLanes(segments);
    // One month has room for the cards due each day; they take the free lanes under the events
    if (monthsVisible === 1 && (filterMode === "all" || filterMode === "due")) {
        week.forEach((ymd, col) => {
            if (!ymd) return;
            const due = cardsDueOn(ymd);
            // Three or more on one day fold into a single "3 due" chip that opens the day
            const items = due.length >= DUE_GROUP_AT ? [{ dueGroup: { ymd, cards: due } }] : due.map((card) => ({ card }));
            for (const item of items) {
                let lane = 0;
                while (assigned.some((a) => a.lane === lane && a.seg.startCol <= col && a.seg.endCol >= col)) lane++;
                assigned.push({ ...item, seg: { startCol: col, endCol: col, span: 1 }, lane });
            }
        });
    }
    const maxLane = assigned.length ? Math.max(...assigned.map((a) => a.lane)) + 1 : 0;
    return {
        assigned,
        laneCap,
        displayLanes: Math.max(1, Math.min(maxLane, laneCap)),
        overflowLanes: maxLane > laneCap ? maxLane - laneCap : 0
    };
}

function maxLanesForMonth(y, mo) {
    const weeks = buildMonthWeeks(y, mo);
    let max = 1;
    for (const week of weeks) {
        max = Math.max(max, weekLaneStats(week).displayLanes);
    }
    return max;
}

function firstEventDayInMonth(ev, y, mo) {
    const end = ev.endDate || ev.startDate;
    const dim = new Date(y, mo + 1, 0).getDate();
    for (let d = 1; d <= dim; d++) {
        const ymd = formatYmd(new Date(y, mo, d));
        if (ymd >= ev.startDate && ymd <= end) return ymd;
    }
    return null;
}

function segmentShowsLabel(ev, week, startCol, monthCtx) {
    const ymd = week[startCol];
    if (!ymd) return false;
    if (ymd === ev.startDate) return true;
    const firstInMonth = firstEventDayInMonth(ev, monthCtx.y, monthCtx.mo);
    return ymd === firstInMonth;
}

function spanBarClass(ev, caps) {
    let cls = "calendar-span-bar";
    if (ev.eventType === "pto") cls += " calendar-span-bar--pto";
    else if (ev.eventType === "holiday") cls += " calendar-span-bar--holiday";
    else if (ev.eventType === "release") cls += " calendar-span-bar--release";
    if (caps.roundStart) cls += " calendar-span-bar--cap-start";
    if (caps.roundEnd) cls += " calendar-span-bar--cap-end";
    return cls;
}

function renderWeek(week, today, monthCtx) {
    const { assigned, laneCap, overflowLanes } = weekLaneStats(week);

    let daysHtml = "";
    for (let c = 0; c < 7; c++) {
        const ymd = week[c];
        if (!ymd) {
            // Days of the months either side, as faded numbers
            const known = week.findIndex(Boolean);
            const pad = parseYmd(addDaysYmd(week[known], c - known));
            const num = monthsVisible === 1 ? `<span class="calendar-day-num">${pad.getDate()}</span>` : "";
            daysHtml += `<div class="calendar-day calendar-day--pad" aria-hidden="true">${num}</div>`;
            continue;
        }
        const dt = parseYmd(ymd);
        const isToday = ymd === today;
        const meetingCount = meetingsOn(ymd).length;
        const meetingLabel = meetingCount ? `, ${meetingCount} meeting${meetingCount === 1 ? "" : "s"}` : "";
        const when = isToday ? " calendar-day--today" : ymd < today ? " calendar-day--past" : "";
        const weekend = c === 0 || c === 6 ? " calendar-day--weekend" : "";
        daysHtml += `<button type="button" class="calendar-day${when}${weekend}" data-date="${ymd}" aria-label="${escapeAttr(formatDayLong(ymd) + meetingLabel)}">
            <span class="calendar-day-num">${dt ? dt.getDate() : ""}</span>${meetingCount ? `<span class="calendar-day-meetings" title="${meetingCount} meeting${meetingCount === 1 ? "" : "s"}" aria-hidden="true">${meetingCount}</span>` : ""}
        </button>`;
    }

    const barsHtml = assigned
        .filter((a) => a.lane < laneCap)
        .map(({ ev, card, dueGroup, seg, lane }) => {
            if (dueGroup) {
                const n = dueGroup.cards.length;
                const late = dueGroup.ymd < today ? " calendar-due-card--late" : "";
                const titles = dueGroup.cards.map((c) => c.title).join("\n");
                return `<button type="button" class="calendar-due-card calendar-due-card--group${late}" data-due-day="${dueGroup.ymd}" style="grid-column:${seg.startCol + 1};grid-row:${lane + 1}" title="${escapeAttr(`${n} cards due:\n${titles}`)}"><i data-lucide="square-kanban" aria-hidden="true"></i><span>${n} due</span></button>`;
            }
            if (card) {
                const late = card.dueDate < today ? " calendar-due-card--late" : "";
                return `<button type="button" class="calendar-due-card${late}" data-due-card="${Number(card.id)}" style="grid-column:${seg.startCol + 1};grid-row:${lane + 1}" title="${escapeAttr(`Due: ${card.title}`)}"><i data-lucide="square-kanban" aria-hidden="true"></i><span>${escapeHtml(card.title)}</span></button>`;
            }
            const end = ev.endDate || ev.startDate;
            const startYmd = week[seg.startCol];
            const endYmd = week[seg.endCol];
            const caps = {
                roundStart: startYmd === ev.startDate,
                roundEnd: endYmd === end
            };
            const color = pillColor(ev);
            // Every week's piece is labelled, so a bar that carries on from last week still says what it is
            const continues = !segmentShowsLabel(ev, week, seg.startCol, monthCtx);
            const label = escapeHtml(eventLabel(ev));
            let cls = spanBarClass(ev, caps);
            if (continues) cls += " calendar-span-bar--continue";
            return `<button type="button" class="${cls}" data-edit-id="${ev.id}" style="grid-column:${seg.startCol + 1} / span ${seg.span};grid-row:${lane + 1};--cal-pill-color:${color}" title="${escapeAttr(ev.title || eventLabel(ev))}">${label}</button>`;
        })
        .join("");

    const overflowHtml =
        overflowLanes > 0
            ? `<span class="calendar-week-overflow" title="${overflowLanes} more row${overflowLanes === 1 ? "" : "s"} this week; select a day to see everything">+${overflowLanes}</span>`
            : "";

    const todayCol = week.indexOf(today);
    return `<div class="calendar-week${todayCol >= 0 ? " calendar-week--today" : ""}" style="--today-col:${todayCol}">
        ${overflowHtml}
        <div class="calendar-week-head">${daysHtml}</div>
        <div class="calendar-week-bars">${barsHtml}</div>
    </div>`;
}

function renderGrid() {
    const host = document.getElementById("calendarGridHost");
    if (!host) return;

    const months = [];
    for (let i = 0; i < monthsVisible; i++) months.push(addMonths(gridAnchor, i));

    const rangeStart = months[0];
    const labelEl = document.getElementById("calendarRangeLabel");
    if (labelEl) {
        const a = rangeStart.toLocaleDateString(undefined, { month: "long", year: "numeric" });
        const b = months[months.length - 1].toLocaleDateString(undefined, { month: "long", year: "numeric" });
        labelEl.textContent = a === b ? a : `${a} – ${b}`;
    }

    if (isAgendaLayout()) {
        if (labelEl) labelEl.textContent = rangeStart.toLocaleDateString(undefined, { month: "long", year: "numeric" });
        host.dataset.months = "agenda";
        host.innerHTML = renderAgenda(rangeStart);
        if (typeof lucide !== "undefined") lucide.createIcons({ node: host });
        return;
    }
    host.dataset.months = String(monthsVisible);
    host.innerHTML = months.map((m) => renderMonth(m)).join("");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: host });
}

/* ---- Phone: the month as a list of the days that have something on them ---- */
const AGENDA_QUERY = "(max-width: 600px)";
/** In the current month the list starts at today; this shows the days before it too */
let agendaShowEarlier = false;

function isAgendaLayout() {
    return window.matchMedia(AGENDA_QUERY).matches;
}

function agendaDayItems(ymd) {
    const dt = parseYmd(ymd);
    const evs = dt ? events.filter((ev) => eventVisibleOnGrid(ev) && eventInRange(ev, dt)) : [];
    const meetings = filterMode === "all" ? meetingsOn(ymd) : [];
    const due = filterMode === "all" || filterMode === "due" ? cardsDueOn(ymd) : [];
    return { evs, meetings, due, count: evs.length + meetings.length + due.length };
}

function renderAgenda(monthDate) {
    const y = monthDate.getFullYear();
    const mo = monthDate.getMonth();
    const today = todayYmd();
    const dim = new Date(y, mo + 1, 0).getDate();
    const isThisMonth = today.startsWith(`${y}-${String(mo + 1).padStart(2, "0")}`);
    const days = [];
    let earlier = 0;
    for (let d = 1; d <= dim; d++) {
        const ymd = formatYmd(new Date(y, mo, d));
        const items = agendaDayItems(ymd);
        if (!items.count && ymd !== today) continue;
        if (isThisMonth && ymd < today && !agendaShowEarlier) {
            earlier++;
            continue;
        }
        days.push({ ymd, ...items });
    }
    const dayHtml = ({ ymd, evs, meetings, due }) => {
        const dt = parseYmd(ymd);
        const isToday = ymd === today;
        const head = dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
        const rows = [
            ...evs.map((ev) => {
                const continues = ev.startDate < ymd;
                const range = ev.endDate && ev.endDate !== ev.startDate ? formatRangeShort(ev.startDate, ev.endDate) : "";
                return `<li><button type="button" class="calendar-agenda-row" data-edit-id="${ev.id}">
                    <span class="calendar-agenda-swatch" style="background:${pillColor(ev)}"></span>
                    <span class="calendar-agenda-text"><span class="calendar-agenda-title">${continues ? "↳ " : ""}${escapeHtml(eventLabel(ev))}</span>${range ? `<span class="calendar-agenda-meta">${escapeHtml(range)}</span>` : ""}</span>
                </button></li>`;
            }),
            ...meetings.map(
                (m) => `<li><div class="calendar-agenda-row calendar-agenda-row--meeting">
                    <span class="calendar-agenda-swatch" style="background:var(--accent-info)"></span>
                    <span class="calendar-agenda-text"><span class="calendar-agenda-title">${escapeHtml(m.title)}</span><span class="calendar-agenda-meta">${escapeHtml(m.allDay ? "All day" : m.time || "")}</span></span>
                </div></li>`
            ),
            ...due.map(
                (
                    c
                ) => `<li><button type="button" class="calendar-agenda-row calendar-agenda-row--due${c.dueDate < today ? " calendar-agenda-row--late" : ""}" data-due-card="${Number(c.id)}">
                    <i data-lucide="square-kanban" class="calendar-agenda-icon" aria-hidden="true"></i>
                    <span class="calendar-agenda-text"><span class="calendar-agenda-title">${escapeHtml(c.title)}</span><span class="calendar-agenda-meta">Card due</span></span>
                </button></li>`
            )
        ];
        return `<section class="calendar-agenda-day${isToday ? " calendar-agenda-day--today" : ""}" aria-label="${escapeAttr(formatDayLong(ymd))}">
            <button type="button" class="calendar-agenda-date" data-agenda-day="${ymd}" title="Open this day">${escapeHtml(head)}${isToday ? ' <span class="calendar-agenda-today">Today</span>' : ""}</button>
            ${rows.length ? `<ul class="calendar-agenda-list">${rows.join("")}</ul>` : '<p class="calendar-agenda-quiet">Nothing on today</p>'}
        </section>`;
    };
    const earlierBtn = earlier
        ? `<button type="button" class="calendar-agenda-earlier" data-agenda-earlier>Show ${earlier} earlier day${earlier === 1 ? "" : "s"} this month</button>`
        : "";
    const body = days.length
        ? days.map(dayHtml).join("")
        : `<p class="calendar-agenda-quiet calendar-agenda-quiet--month">Nothing this month.</p>`;
    return `<div class="calendar-agenda">${earlierBtn}${body}</div>`;
}

function renderMonth(monthDate) {
    const y = monthDate.getFullYear();
    const mo = monthDate.getMonth();
    const title = monthDate.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const today = todayYmd();
    const monthCtx = { y, mo };
    const weeks = buildMonthWeeks(y, mo);
    const monthLanes = maxLanesForMonth(y, mo);
    const weeksHtml = weeks.map((w) => renderWeek(w, today, monthCtx)).join("");
    const singleClass = monthsVisible === 1 ? " calendar-month--solo" : "";

    return `<section class="calendar-month${singleClass}" style="--month-lanes:${monthLanes}" aria-label="${escapeAttr(title)}">
        <h3 class="calendar-month-title">${escapeHtml(title)}</h3>
        <div class="calendar-weekdays" aria-hidden="true">
            <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
        </div>
        <div class="calendar-weeks">${weeksHtml}</div>
    </section>`;
}

function addDaysYmd(ymd, days) {
    const d = parseYmd(ymd);
    if (!d) return ymd;
    const out = new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
    return formatYmd(out);
}

function isUpcomingWithinTwoWeeks(startYmd) {
    const today = todayYmd();
    return startYmd > today && startYmd <= addDaysYmd(today, 14);
}

function renderSidebarLists() {
    const today = todayYmd();
    const visible = filteredEvents(events);
    const ptoEvents = visible.filter((e) => e.eventType === "pto");

    const active = ptoEvents
        .filter((e) => {
            const end = e.endDate || e.startDate;
            return e.startDate <= today && end >= today;
        })
        .sort((a, b) => a.personName.localeCompare(b.personName, undefined, { sensitivity: "base" }));

    const upcoming = ptoEvents
        .filter((e) => isUpcomingWithinTwoWeeks(e.startDate))
        .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.personName.localeCompare(b.personName));

    const otherUpcoming = visible
        .filter((e) => e.eventType !== "pto")
        .filter((e) => showHolidaysInOther || e.eventType !== "holiday")
        .filter((e) => {
            const end = e.endDate || e.startDate;
            if (e.startDate <= today && end >= today) return true;
            return isUpcomingWithinTwoWeeks(e.startDate);
        })
        .sort((a, b) => a.startDate.localeCompare(b.startDate));

    renderListSection("calendarActivePtoList", active, "No one is out today.", true, {
        icon: "users",
        hint: "Add PTO from the calendar grid or Team roster."
    });
    renderListSection("calendarUpcomingPtoList", upcoming, "No PTO scheduled in the next 2 weeks.", false, {
        icon: "calendar-clock",
        hint: "Upcoming time off will appear here."
    });
    renderListSection(
        "calendarUpcomingOtherList",
        otherUpcoming,
        showHolidaysInOther ? "No other events in the next 2 weeks." : "No other events in the next 2 weeks (holidays hidden).",
        false,
        { icon: "calendar-days", hint: "Releases, holidays, and general events show up here." }
    );

    const activeSection = document.getElementById("calendarActivePtoSection");
    if (activeSection) {
        activeSection.classList.toggle("calendar-sidebar-section--highlight", active.length > 0);
    }
}

/** Side-panel lists: just the message, in muted text. */
function calendarEmptyHtml(message) {
    return `<p class="calendar-list-empty" role="status">${escapeHtml(message)}</p>`;
}

function renderListSection(listId, items, emptyMsg, isActive, emptyOpts = {}) {
    const el = document.getElementById(listId);
    if (!el) return;
    if (!items.length) {
        el.innerHTML = calendarEmptyHtml(emptyMsg, emptyOpts);
        if (typeof lucide !== "undefined") lucide.createIcons({ node: el });
        return;
    }
    el.innerHTML = items
        .map((ev) => {
            const color = pillColor(ev);
            const range = formatRangeShort(ev.startDate, ev.endDate);
            const days = !isActive && ev.startDate > todayYmd() ? daysUntil(ev.startDate) : null;
            const meta =
                days != null && days >= 0
                    ? days === 0
                        ? "Starts today"
                        : days === 1
                          ? "Starts tomorrow"
                          : `Starts in ${days} days`
                    : isActive
                      ? "Out now"
                      : formatRangeShort(ev.startDate, ev.endDate);
            const badgeCls = calendarTypeBadgeClass(ev.eventType);
            // Only types that tell you something get a tag: PTO already has its own sections, and "Other" says nothing
            const typeBadge =
                ev.eventType === "release" || ev.eventType === "holiday"
                    ? `<span class="calendar-list-badge${badgeCls ? ` ${badgeCls}` : ""}">${escapeHtml(calendarTypeBadgeLabel(ev.eventType))}</span>`
                    : "";
            return `<div class="calendar-list-item" data-event-id="${ev.id}">
                <span class="calendar-list-swatch" style="background:${color}" aria-hidden="true"></span>
                <div class="calendar-list-body calendar-list-body--clickable" data-edit-id="${ev.id}" role="button" tabindex="0" title="Edit">
                    <div class="calendar-list-title-row">${typeBadge}<strong>${escapeHtml(eventLabel(ev))}</strong></div>
                    <div class="calendar-list-meta">${escapeHtml(range)} · ${escapeHtml(meta)}</div>
                    ${ev.notes ? `<div class="calendar-list-notes">${escapeHtml(ev.notes)}</div>` : ""}
                </div>
                <button type="button" class="calendar-list-edit" data-edit-id="${ev.id}" title="Edit" aria-label="Edit event"><i data-lucide="pencil" class="icon-sm"></i></button>
                <button type="button" class="calendar-list-delete" data-delete-id="${ev.id}" title="Remove" aria-label="Remove event"><i data-lucide="trash-2" class="icon-sm"></i></button>
            </div>`;
        })
        .join("");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: el });
}

function renderAll() {
    syncFilterChips();
    syncPersonSelect("calendarPersonSelect", "", { isCreate: true });
    renderGrid();
    renderSidebarLists();
}

function findEvent(id) {
    return events.find((e) => Number(e.id) === Number(id)) || null;
}

function openEditModal(ev) {
    const modal = document.getElementById("calendarEventEditModal");
    if (!modal || !ev) return;
    document.getElementById("calendarEditId").value = String(ev.id);
    const type = ev.eventType || "event";
    setCalendarDdValue(document.getElementById("calendarEditEventTypeDd"), type);
    syncPersonSelect("calendarEditPersonSelect", ev.personName || "", { includeLegacy: true });
    document.getElementById("calendarEditTitleInput").value = ev.title || "";
    setCalendarRangeValue(
        document.getElementById("calendarEditDatesPicker"),
        ev.startDate || "",
        ev.endDate || ev.startDate || ""
    );
    document.getElementById("calendarEditNotesInput").value = ev.notes || "";
    syncFormForType("edit");
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: modal });
}

function closeEditModal() {
    const modal = document.getElementById("calendarEventEditModal");
    if (!modal) return;
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
}

function openDayDetailModal(ymd) {
    dayDetailYmd = ymd;
    const modal = document.getElementById("calendarDayDetailModal");
    const dateEl = document.getElementById("calendarDayDetailDate");
    const listEl = document.getElementById("calendarDayDetailList");
    if (!modal || !dateEl || !listEl) return;

    dateEl.textContent = formatDayLong(ymd);
    const dt = parseYmd(ymd);
    const dayEvents = dt ? events.filter((ev) => eventInRange(ev, dt)) : [];
    const meetings = meetingsOn(ymd);
    const meetingsHtml = meetings
        .map(
            (m) => `<div class="calendar-day-detail-item calendar-day-detail-item--meeting">
                    <span class="calendar-list-swatch" style="background:var(--accent-info)"></span>
                    <div class="calendar-day-detail-item-body">
                        <strong>${escapeHtml(m.title)}</strong>
                        <span class="calendar-list-badge">${escapeHtml(m.feed || "Meeting")}</span>
                        <div class="calendar-list-meta">${escapeHtml(m.allDay ? "All day" : m.time || "")}${m.location ? ` · ${escapeHtml(m.location)}` : ""}</div>
                    </div>
                    ${meetingNoteButtonHtml(m)}
                </div>`
        )
        .join("");

    const due = cardsDueOn(ymd);
    const dueHtml = due
        .map(
            (c) => `<div class="calendar-day-detail-item">
                    <span class="calendar-list-swatch" style="background:var(--text-muted)"></span>
                    <div class="calendar-day-detail-item-body">
                        <strong>${escapeHtml(c.title)}</strong>
                        <span class="calendar-list-badge">Card due</span>
                    </div>
                    <button type="button" class="calendar-list-edit" data-due-card="${Number(c.id)}" title="Open card" aria-label="${escapeAttr(`Open card: ${c.title}`)}"><i data-lucide="square-kanban" class="icon-sm"></i></button>
                </div>`
        )
        .join("");

    if (!dayEvents.length && !meetings.length && !due.length) {
        listEl.innerHTML = calendarEmptyHtml("Nothing scheduled for this day.");
    } else {
        listEl.innerHTML =
            dayEvents
                .map((ev) => {
                    const color = pillColor(ev);
                    const badgeCls = calendarTypeBadgeClass(ev.eventType);
                    const badge = calendarTypeBadgeLabel(ev.eventType);
                    return `<div class="calendar-day-detail-item">
                    <span class="calendar-list-swatch" style="background:${color}"></span>
                    <div class="calendar-day-detail-item-body">
                        <strong>${escapeHtml(eventLabel(ev))}</strong>
                        <span class="calendar-list-badge${badgeCls ? ` ${badgeCls}` : ""}">${escapeHtml(badge)}</span>
                        <div class="calendar-list-meta">${escapeHtml(formatRangeShort(ev.startDate, ev.endDate))}</div>
                        ${ev.notes ? `<div class="calendar-list-notes">${escapeHtml(ev.notes)}</div>` : ""}
                    </div>
                    <button type="button" class="calendar-list-edit" data-edit-id="${ev.id}" title="Edit"><i data-lucide="pencil" class="icon-sm"></i></button>
                </div>`;
                })
                .join("") +
            meetingsHtml +
            dueHtml;
    }

    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: modal });
}

function closeDayDetailModal() {
    const modal = document.getElementById("calendarDayDetailModal");
    if (!modal) return;
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    dayDetailYmd = null;
}

export async function loadCalendarContent() {
    await Promise.all([loadEvents(), loadTeamRoster(), loadFeedEvents(), loadDueCards()]);
    renderAll();
    if (feedErrors.length) {
        showToast(`Calendar feed problem: ${feedErrors.map((e) => `${e.feed} (${e.error})`).join(", ")}`, "warning", 7000);
    }
    void syncCalendarPresenceUi();
    const ws = document.getElementById("calendarWorkspace");
    if (typeof lucide !== "undefined" && ws) lucide.createIcons({ node: ws });
}

export async function openCalendarWorkspace() {
    setPrimaryView("calendar");
    const host = document.getElementById("calendarGridHost");
    // First visit: a placeholder in the month's shape while events, feeds and due cards load
    if (host && !host.children.length)
        host.innerHTML = '<div class="loading-skeleton calendar-grid-skeleton" aria-hidden="true"></div>';
    try {
        await loadCalendarContent();
    } catch {
        showToast("Could not load calendar", "error");
    }
}

async function submitEventForm(e) {
    e.preventDefault();
    const typeEl = document.getElementById("calendarEventType");
    const titleInput = document.getElementById("calendarTitleInput");
    const startInput = document.getElementById("calendarStartInput");
    const endInput = document.getElementById("calendarEndInput");
    const notesInput = document.getElementById("calendarNotesInput");
    const submitBtn = document.getElementById("calendarSubmitBtn");

    const eventType = typeEl?.value || "event";
    const personName = readPersonFromSelect("calendarPersonSelect");
    const title = titleInput?.value?.trim() || "";
    const startDate = startInput?.value || "";
    const endDate = endInput?.value || startDate;
    const notes = notesInput?.value?.trim() || "";

    if (eventType === "pto" && !personName) {
        showToast("Select a team member from the roster", "warning");
        return;
    }
    if (!startDate) {
        showToast("Start date is required", "warning");
        startInput?.focus();
        return;
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
        const res = await fetch("/calendar-events/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ eventType, personName, title, startDate, endDate, notes })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not save event", "error");
            return;
        }
        saveCreateEventTypePref(eventType);
        showToast(eventType === "pto" ? "PTO added" : "Event added", "success");
        document.getElementById("calendarEventForm")?.reset();
        setCalendarRangeValue(document.getElementById("calendarDatesPicker"), startDate, endDate);
        applyCreateEventTypePref();
        syncPersonSelect("calendarPersonSelect", "", { isCreate: true });
        setAddFormOpen(false);
        await loadCalendarContent();
    } catch {
        showToast("Could not save event", "error");
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
}

async function submitEditForm(e) {
    e.preventDefault();
    const id = Number(document.getElementById("calendarEditId")?.value);
    if (!Number.isFinite(id)) return;

    const eventType = document.getElementById("calendarEditEventType")?.value || "event";
    const personName = readPersonFromSelect("calendarEditPersonSelect");
    const title = document.getElementById("calendarEditTitleInput")?.value?.trim() || "";
    const startDate = document.getElementById("calendarEditStartInput")?.value || "";
    const endDate = document.getElementById("calendarEditEndInput")?.value || startDate;
    const notes = document.getElementById("calendarEditNotesInput")?.value?.trim() || "";

    if (eventType === "pto" && !personName) {
        showToast("Team member is required for PTO", "warning");
        return;
    }
    if (!startDate) {
        showToast("Start date is required", "warning");
        return;
    }

    try {
        const res = await fetch("/calendar-events/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, eventType, personName, title, startDate, endDate, notes })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not save changes", "error");
            return;
        }
        showToast("Updated", "success");
        closeEditModal();
        await loadCalendarContent();
        if (dayDetailYmd) openDayDetailModal(dayDetailYmd);
    } catch {
        showToast("Could not save changes", "error");
    }
}

async function seedHolidays() {
    const y = new Date().getFullYear();
    const years = [y, y + 1];
    let totalAdded = 0;
    let totalSkipped = 0;
    try {
        for (const year of years) {
            const res = await fetch("/calendar-events/seed-holidays", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ year })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                showToast(data.error || "Could not add holidays", "error");
                return;
            }
            totalAdded += data.added || 0;
            totalSkipped += data.skipped || 0;
        }
        showToast(
            totalAdded
                ? `Added ${totalAdded} holiday${totalAdded === 1 ? "" : "s"} (${totalSkipped} already on calendar)`
                : "Holidays for this year and next are already on the calendar",
            totalAdded ? "success" : "info"
        );
        await loadCalendarContent();
    } catch {
        showToast("Could not add holidays", "error");
    }
}

/** The add form lives behind "Add event" so the month grid gets the room. */
function setAddFormOpen(open) {
    const form = document.getElementById("calendarEventForm");
    const btn = document.getElementById("calendarAddEventBtn");
    if (!form) return;
    form.hidden = !open;
    btn?.setAttribute("aria-expanded", open ? "true" : "false");
    btn?.classList.toggle("active", open);
    if (open) {
        form.scrollIntoView({ behavior: "smooth", block: "nearest" });
        form.querySelector(".calendar-dd-trigger")?.focus({ preventScroll: true });
    }
}

function prefillFormForDay(ymd) {
    setCalendarRangeValue(document.getElementById("calendarDatesPicker"), ymd, ymd);
    closeDayDetailModal();
    setAddFormOpen(true);
}

export function initCalendarWorkspace() {
    // Turning a phone or resizing across the line swaps the month grid and the day list
    window.matchMedia(AGENDA_QUERY).addEventListener("change", () => {
        if (document.getElementById("calendarGridHost")?.children.length) renderGrid();
    });
    initCalendarDrag({
        host: document.getElementById("calendarGridHost"),
        findEvent,
        onRange: (start, end) => {
            setCalendarRangeValue(document.getElementById("calendarDatesPicker"), start, end);
            setAddFormOpen(true);
        },
        onChanged: () => loadCalendarContent(),
        toast: showToast
    });
    loadFilterPrefs();
    syncFilterChips();
    syncOtherHolidaysToggle();
    void syncCalendarPresenceUi();

    document.getElementById("calendarWorkspaceBtn")?.addEventListener("click", () => void openCalendarWorkspace());
    // The roster lives in People (a sub-view of Calendar) — roles, notes and birthdays as well as names.
    document.getElementById("calendarTeamBtn")?.addEventListener("click", () => {
        void import("./people-workspace.js").then((m) => m.openPeopleWorkspace());
    });
    document.getElementById("calendarSeedHolidaysBtn")?.addEventListener("click", () => void seedHolidays());
    const moreMenu = document.getElementById("calendarMoreMenu");
    document.addEventListener("click", (e) => {
        if (moreMenu?.open && !e.target.closest("#calendarMoreMenu > summary")) moreMenu.open = false;
    });
    moreMenu?.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || !moreMenu.open) return;
        e.stopPropagation();
        moreMenu.open = false;
        moreMenu.querySelector("summary").focus();
    });

    document.getElementById("calendarPrevBtn")?.addEventListener("click", () => {
        gridAnchor = addMonths(gridAnchor, -1);
        renderGrid();
    });
    document.getElementById("calendarNextBtn")?.addEventListener("click", () => {
        gridAnchor = addMonths(gridAnchor, 1);
        renderGrid();
    });
    document.getElementById("calendarTodayBtn")?.addEventListener("click", () => {
        gridAnchor = startOfMonth(new Date());
        renderGrid();
    });

    document.querySelectorAll(".calendar-filter-chip[data-cal-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
            filterMode = /** @type {"all"|"pto"|"release"|"holiday"|"due"} */ (btn.getAttribute("data-cal-filter") || "all");
            saveFilterPrefs();
            renderAll();
        });
    });

    document.querySelectorAll(".calendar-filter-chip[data-cal-months]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const n = Number(btn.getAttribute("data-cal-months"));
            if (n !== 1 && n !== 3 && n !== 4) return;
            monthsVisible = n;
            saveFilterPrefs();
            renderAll();
        });
    });

    document.getElementById("calendarOtherHolidaysToggle")?.addEventListener("change", (e) => {
        const input = e.target;
        if (!(input instanceof HTMLInputElement)) return;
        showHolidaysInOther = input.checked;
        saveOtherHolidaysPref();
        renderSidebarLists();
    });

    document.getElementById("calendarEventType")?.addEventListener("change", (e) => {
        const typeEl = e.target;
        if (typeEl instanceof HTMLInputElement || typeEl instanceof HTMLSelectElement) {
            saveCreateEventTypePref(typeEl.value);
        }
        syncFormForType();
    });
    document.getElementById("calendarEditEventType")?.addEventListener("change", () => syncFormForType("edit"));

    wireAllCalendarDropdowns();
    wireAllCalendarRangePickers();
    applyCreateEventTypePref();
    syncPersonSelect("calendarPersonSelect", "", { isCreate: true });
    document.getElementById("calendarEventForm")?.addEventListener("submit", (e) => void submitEventForm(e));
    document.getElementById("calendarEventEditForm")?.addEventListener("submit", (e) => void submitEditForm(e));

    document.getElementById("calendarAddEventBtn")?.addEventListener("click", () => {
        setAddFormOpen(document.getElementById("calendarEventForm")?.hidden ?? true);
    });
    document.getElementById("calendarAddEventClose")?.addEventListener("click", () => setAddFormOpen(false));
    document.getElementById("calendarEventEditCancel")?.addEventListener("click", closeEditModal);
    document.getElementById("calendarEventEditCloseX")?.addEventListener("click", closeEditModal);
    document.getElementById("calendarDayDetailCloseX")?.addEventListener("click", closeDayDetailModal);
    document.getElementById("calendarDayDetailAddBtn")?.addEventListener("click", () => {
        if (dayDetailYmd) prefillFormForDay(dayDetailYmd);
    });
    document.addEventListener("click", async (e) => {
        const dueBtn = e.target.closest("[data-due-card]");
        if (dueBtn) {
            closeDayDetailModal();
            void openCardById(dueBtn.dataset.dueCard);
            return;
        }
        const agendaDay = e.target.closest("[data-agenda-day]");
        if (agendaDay) {
            openDayDetailModal(agendaDay.getAttribute("data-agenda-day"));
            return;
        }
        if (e.target.closest("[data-agenda-earlier]")) {
            agendaShowEarlier = true;
            renderGrid();
            return;
        }
        const dueDayBtn = e.target.closest("[data-due-day]");
        if (dueDayBtn) {
            openDayDetailModal(dueDayBtn.getAttribute("data-due-day"));
            return;
        }
        const dayBtn = e.target.closest(".calendar-day[data-date]");
        if (dayBtn && document.getElementById("calendarWorkspace")?.contains(dayBtn)) {
            const ymd = dayBtn.getAttribute("data-date");
            if (ymd) openDayDetailModal(ymd);
            return;
        }

        const editBtn = e.target.closest("[data-edit-id]");
        if (editBtn) {
            const id = Number(editBtn.getAttribute("data-edit-id"));
            const ev = findEvent(id);
            if (ev) openEditModal(ev);
            return;
        }

        const del = e.target.closest("[data-delete-id]");
        if (!del || !document.getElementById("calendarWorkspace")?.contains(del)) return;
        e.preventDefault();
        const id = Number(del.getAttribute("data-delete-id"));
        if (!Number.isFinite(id)) return;
        try {
            const res = await fetch("/calendar-events/delete", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id })
            });
            if (!res.ok) {
                showToast("Could not delete", "error");
                return;
            }
            const { undo } = await res.json();
            recordServerDeleteUndo({
                message: `Removed: ${findEvent(id)?.title || "calendar entry"}`,
                token: undo,
                onRestored: loadCalendarContent
            });
            await loadCalendarContent();
        } catch {
            showToast("Could not delete", "error");
        }
    });

    document.addEventListener("keydown", (e) => {
        const body = e.target.closest(".calendar-list-body--clickable");
        if (body && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            const id = Number(body.getAttribute("data-edit-id"));
            const ev = findEvent(id);
            if (ev) openEditModal(ev);
        }
    });

    applyCreateEventTypePref();
}
