import { escapeHtml } from "./labels.js";

/** @param {{ holidayToday?: { title: string } | null, outToday?: { personName: string }[], returningTomorrow?: { personName: string }[], upcomingPto?: { personName: string, startDate: string }[], eventsToday?: { title: string, eventType: string }[], upcomingEvents?: { title: string, eventType: string, startDate: string }[] }} summary */
export function formatCalendarBriefingLine(summary) {
    if (!summary) return "";
    const parts = [];
    if (summary.holidayToday?.title) {
        parts.push(`Holiday: ${summary.holidayToday.title}`);
    }
    if (Array.isArray(summary.outToday) && summary.outToday.length > 0) {
        const names = summary.outToday.map((o) => o.personName).filter(Boolean).join(", ");
        if (names) parts.push(`Out today: ${names}`);
    }
    const tomorrowYmd = (() => {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    })();
    if (Array.isArray(summary.upcomingPto) && summary.upcomingPto.length > 0) {
        const names = [
            ...new Set(
                summary.upcomingPto
                    .filter((o) => o.startDate === tomorrowYmd)
                    .map((o) => String(o.personName || "").trim())
                    .filter(Boolean)
            )
        ];
        if (names.length) parts.push(`Out tomorrow: ${names.join(", ")}`);
    }
    if (Array.isArray(summary.returningTomorrow) && summary.returningTomorrow.length > 0) {
        const names = summary.returningTomorrow.map((o) => o.personName).filter(Boolean).join(", ");
        if (names) parts.push(`Back tomorrow: ${names}`);
    }
    return parts.join(" · ");
}

export async function fetchCalendarSummary() {
    try {
        const res = await fetch("/calendar-summary", { cache: "no-store" });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    }
}

export async function fetchCalendarBriefingLine() {
    return formatCalendarBriefingLine(await fetchCalendarSummary());
}

const CALENDAR_NAV_TITLE = "Team calendar — PTO and events";

function personColor(name) {
    const s = String(name || "Team").trim();
    let h = 0;
    for (let i = 0; i < s.length; i++) h = s.charCodeAt(i) + ((h << 5) - h);
    return `hsl(${Math.abs(h) % 360} 58% 48%)`;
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

function todayYmd() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function daysUntilYmd(startYmd) {
    const s = parseYmd(startYmd);
    const t = parseYmd(todayYmd());
    if (!s || !t) return 0;
    return Math.round((s - t) / 86400000);
}

function upcomingWhenLabel(startDate, { kind = "event" } = {}) {
    const days = daysUntilYmd(startDate);
    if (kind === "pto") {
        if (days === 1) return "Out tomorrow";
        if (days > 1 && days <= 14) return `Out in ${days}d`;
    } else {
        if (days === 1) return "Tomorrow";
        if (days > 1 && days <= 14) return `In ${days}d`;
    }
    const d = parseYmd(startDate);
    if (!d) return startDate;
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function chipHtml(name, when, { variant = "today", color = null } = {}) {
    const style = color ? ` style="--pto-chip-color:${color}"` : "";
    const whenHtml = when ? `<span class="workspace-pto-strip__chip-when">${escapeHtml(when)}</span>` : "";
    return `<span class="workspace-pto-strip__chip workspace-pto-strip__chip--${variant}"${style}><span class="workspace-pto-strip__chip-name">${escapeHtml(name)}</span>${whenHtml}</span>`;
}

function groupHtml(label, chipsHtml, variant) {
    if (!chipsHtml) return "";
    return `<div class="workspace-pto-strip__group workspace-pto-strip__group--${variant}">
        <span class="workspace-pto-strip__label">${escapeHtml(label)}</span>
        <div class="workspace-pto-strip__chips">${chipsHtml}</div>
    </div>`;
}

function eventDisplayTitle(e) {
    const title = String(e.title || "").trim();
    if (title) return title;
    if (e.eventType === "holiday") return "Holiday";
    if (e.eventType === "release") return "Release";
    if (e.eventType === "other") return "Event";
    return "Event";
}

function eventChipVariant(eventType) {
    if (eventType === "holiday") return "event-holiday";
    if (eventType === "release") return "event-release";
    return "event";
}

/** @type {{ kind: "pto"|"event", startDate: string, label: string, eventType?: string, color?: string|null }[]} */
function mergeUpcomingItems(data, limit = 6) {
    /** @type {{ kind: "pto"|"event", startDate: string, label: string, eventType?: string, color?: string|null }[]} */
    const items = [];
    for (const o of Array.isArray(data?.upcomingPto) ? data.upcomingPto : []) {
        const name = String(o.personName || "").trim();
        if (!name) continue;
        items.push({
            kind: "pto",
            startDate: o.startDate,
            label: name,
            color: personColor(name)
        });
    }
    for (const e of Array.isArray(data?.upcomingEvents) ? data.upcomingEvents : []) {
        const label = eventDisplayTitle(e);
        if (!label) continue;
        items.push({
            kind: "event",
            startDate: e.startDate,
            label,
            eventType: e.eventType
        });
    }
    items.sort(
        (a, b) =>
            a.startDate.localeCompare(b.startDate) ||
            a.label.localeCompare(b.label, undefined, { sensitivity: "base" })
    );
    return { shown: items.slice(0, limit), more: Math.max(0, items.length - limit) };
}

function buildWorkspacePtoStripHtml(data) {
    const outToday = Array.isArray(data?.outToday) ? data.outToday : [];
    const eventsToday = Array.isArray(data?.eventsToday) ? data.eventsToday : [];
    const returning = Array.isArray(data?.returningTomorrow) ? data.returningTomorrow : [];
    const holiday = data?.holidayToday?.title ? String(data.holidayToday.title).trim() : "";
    const { shown: upcomingItems, more: upcomingMore } = mergeUpcomingItems(data);

    const todayChips = [];
    if (holiday) todayChips.push(chipHtml(holiday, null, { variant: "holiday" }));
    for (const o of outToday) {
        const name = String(o.personName || "").trim();
        if (name) todayChips.push(chipHtml(name, null, { variant: "today", color: personColor(name) }));
    }
    for (const e of eventsToday) {
        const title = eventDisplayTitle(e);
        todayChips.push(chipHtml(title, "Now", { variant: eventChipVariant(e.eventType) }));
    }

    const upcomingChips = upcomingItems
        .map((item) => {
            if (item.kind === "pto") {
                return chipHtml(item.label, upcomingWhenLabel(item.startDate, { kind: "pto" }), {
                    variant: "upcoming",
                    color: item.color
                });
            }
            return chipHtml(item.label, upcomingWhenLabel(item.startDate, { kind: "event" }), {
                variant: eventChipVariant(item.eventType || "event")
            });
        })
        .filter(Boolean);
    if (upcomingMore > 0) {
        upcomingChips.push(
            `<span class="workspace-pto-strip__chip workspace-pto-strip__chip--more">+${upcomingMore} more</span>`
        );
    }

    const backChips = returning
        .map((o) => {
            const name = String(o.personName || "").trim();
            if (!name) return "";
            return chipHtml(name, "Returns", { variant: "returning", color: personColor(name) });
        })
        .filter(Boolean);

    const groups = [
        groupHtml("Today", todayChips.join(""), "today"),
        groupHtml("Upcoming · 2 wk", upcomingChips.join(""), "upcoming"),
        groupHtml("Back tomorrow", backChips.join(""), "returning")
    ].filter(Boolean);

    if (!groups.length) return "";

    return `<button type="button" class="workspace-pto-strip__hit" title="Open Calendar — team schedule">
        <span class="workspace-pto-strip__lead" aria-hidden="true"><i data-lucide="calendar-clock" class="icon-sm"></i></span>
        <span class="workspace-pto-strip__groups">${groups.join('<span class="workspace-pto-strip__sep" aria-hidden="true"></span>')}</span>
        <span class="workspace-pto-strip__chevron" aria-hidden="true"><i data-lucide="chevron-right" class="icon-sm"></i></span>
    </button>`;
}

function applyCalendarNavBadge(data) {
    const badge = document.getElementById("calendarNavBadge");
    const btn = document.getElementById("calendarWorkspaceBtn");
    if (!badge) return;

    const n = Array.isArray(data?.outToday) ? data.outToday.length : 0;

    if (n > 0) {
        badge.textContent = n > 9 ? "9+" : String(n);
        badge.hidden = false;
        badge.setAttribute("aria-hidden", "false");
        badge.setAttribute("aria-label", `${n} out today`);
        if (btn) {
            btn.classList.add("side-nav-item--has-badge");
            btn.title = `${n} team member${n === 1 ? "" : "s"} out today — open Calendar`;
        }
    } else {
        badge.hidden = true;
        badge.setAttribute("aria-hidden", "true");
        badge.removeAttribute("aria-label");
        if (btn) {
            btn.classList.remove("side-nav-item--has-badge");
            btn.title = CALENDAR_NAV_TITLE;
        }
    }
}

function applyWorkspacePtoStrip(data) {
    const bar = document.getElementById("workspaceOutTodayBar");
    if (!bar) return;

    const html = buildWorkspacePtoStripHtml(data);
    if (!html) {
        bar.hidden = true;
        bar.innerHTML = "";
        return;
    }

    bar.hidden = false;
    bar.innerHTML = html;
    if (typeof lucide !== "undefined") lucide.createIcons({ node: bar });
}

/** Update sidebar badge and global workspace PTO strip from one summary fetch. */
export async function syncCalendarPresenceUi() {
    const data = await fetchCalendarSummary();
    applyCalendarNavBadge(data);
    applyWorkspacePtoStrip(data);
}

/** @deprecated alias — use syncCalendarPresenceUi */
export async function syncCalendarNavBadge() {
    return syncCalendarPresenceUi();
}

export function initWorkspaceOutTodayBar() {
    document.getElementById("workspaceOutTodayBar")?.addEventListener("click", () => {
        void import("./calendar-workspace.js").then((m) => m.openCalendarWorkspace());
    });
}
