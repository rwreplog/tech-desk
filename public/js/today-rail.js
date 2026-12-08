/**
 * Today rail: on a big monitor (1900px and up) the board's columns stop at a comfortable width, which
 * leaves room on the right. A slim panel there shows the day at a glance: cards planned for today,
 * what's due, the next meeting and who's out. On smaller screens it stays hidden and the PTO strip
 * above the board carries the who's-out part.
 */
import { escapeHtml, escapeAttr } from "./labels.js";
import { onCardCountsUpdated } from "./stats.js";

export const CALENDAR_SUMMARY_EVENT = "kanban:calendar-summary";
const WIDE = "(min-width: 1900px)";
const MAX_ROWS = 6;

/** @type {any} last /calendar-summary */
let summary = null;

function localYmd(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function shortDate(ymd) {
    const [y, m, d] = String(ymd || "")
        .split("-")
        .map(Number);
    if (!y) return "";
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function openCards() {
    return [...document.querySelectorAll(".board .column:not([data-kind='done']) .card")].filter(
        (c) => !c.classList.contains("card--snoozed")
    );
}

function cardRowHtml(card, meta = "", tone = "") {
    const title = card.querySelector(".card-title-text")?.textContent?.trim() || "Untitled";
    return `<li><button type="button" class="today-rail-card${tone ? ` today-rail-card--${tone}` : ""}" data-rail-card="${escapeAttr(card.dataset.id)}">
        <span class="today-rail-card-title">${escapeHtml(title)}</span>${meta ? `<span class="today-rail-card-meta">${escapeHtml(meta)}</span>` : ""}
    </button></li>`;
}

function sectionHtml(icon, title, body, count) {
    return `<section class="today-rail-section">
        <h3 class="today-rail-heading"><i data-lucide="${icon}" class="icon-sm" aria-hidden="true"></i> ${escapeHtml(title)}${count ? ` <span class="today-rail-count">${count}</span>` : ""}</h3>
        ${body}
    </section>`;
}

function listOrQuiet(rows, quiet) {
    if (!rows.length) return `<p class="today-rail-quiet">${escapeHtml(quiet)}</p>`;
    const more = rows.length > MAX_ROWS ? `<li class="today-rail-more">+${rows.length - MAX_ROWS} more</li>` : "";
    return `<ul class="today-rail-list">${rows.slice(0, MAX_ROWS).join("")}${more}</ul>`;
}

function plannedHtml(cards) {
    const planned = cards.filter((c) => c.dataset.today === "1");
    const rows = planned.map((c) => cardRowHtml(c, c.closest(".column")?.dataset.kind === "doing" ? "In progress" : ""));
    return sectionHtml("sun", "Planned", listOrQuiet(rows, "Nothing planned yet — use the sun on a card"), planned.length);
}

function dueHtml(cards) {
    const today = localYmd();
    const due = cards
        .map((c) => ({ c, d: String(c.dataset.dueDate || "").slice(0, 10) }))
        .filter((x) => x.d && x.d <= today)
        .sort((a, b) => a.d.localeCompare(b.d));
    if (!due.length) return "";
    const rows = due.map(({ c, d }) =>
        cardRowHtml(c, d < today ? `Overdue · ${shortDate(d)}` : "Today", d < today ? "late" : "")
    );
    return sectionHtml("calendar-check", "Due", listOrQuiet(rows, ""), due.length);
}

function meetingHtml() {
    const meetings = Array.isArray(summary?.meetingsToday) ? summary.meetingsToday : [];
    if (!meetings.length) return "";
    const now = Date.now();
    const timed = meetings.filter((m) => !m.allDay && m.start).sort((a, b) => a.start.localeCompare(b.start));
    const next = timed.find((m) => Date.parse(m.end || m.start) > now);
    const later = next ? timed.filter((m) => Date.parse(m.start) > Date.parse(next.start)).length : 0;
    const body = next
        ? `<div class="today-rail-meeting">
            <span class="today-rail-meeting-time">${escapeHtml(next.time || "")}${Date.parse(next.start) <= now ? " · now" : ""}</span>
            <span class="today-rail-meeting-title">${escapeHtml(next.title || "Meeting")}</span>
            ${later ? `<span class="today-rail-card-meta">${later} more later today</span>` : ""}
        </div>`
        : `<p class="today-rail-quiet">No more meetings today</p>`;
    return sectionHtml("video", "Next meeting", body, 0);
}

function outHtml() {
    if (!summary) return "";
    const out = (summary.outToday || []).map((o) => String(o.personName || "").trim()).filter(Boolean);
    const soon = (summary.upcomingPto || []).slice(0, 3);
    if (!out.length && !soon.length) return sectionHtml("plane", "Out", `<p class="today-rail-quiet">Everyone's in today</p>`, 0);
    const rows = [
        ...out.map(
            (n) =>
                `<li class="today-rail-person"><span>${escapeHtml(n)}</span><span class="today-rail-card-meta">Today</span></li>`
        ),
        ...soon.map(
            (p) =>
                `<li class="today-rail-person today-rail-person--soon"><span>${escapeHtml(p.personName)}</span><span class="today-rail-card-meta">${escapeHtml(shortDate(p.startDate))}</span></li>`
        )
    ];
    return sectionHtml(
        "plane",
        "Out",
        `<ul class="today-rail-list">${rows.join("")}</ul><button type="button" class="today-rail-link" data-rail-calendar>Open calendar</button>`,
        out.length
    );
}

export function renderTodayRail() {
    const rail = document.getElementById("boardTodayRail");
    if (!rail) return;
    const wide = window.matchMedia(WIDE).matches;
    rail.hidden = !wide;
    document.body.classList.toggle("has-today-rail", wide);
    if (!wide) return;
    const cards = openCards();
    rail.innerHTML = `<h2 class="today-rail-title">Today <span class="today-rail-date">${escapeHtml(
        new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })
    )}</span></h2>${plannedHtml(cards)}${dueHtml(cards)}${meetingHtml()}${outHtml()}`;
    if (typeof lucide !== "undefined") lucide.createIcons({ node: rail });
}

export function initTodayRail() {
    const rail = document.getElementById("boardTodayRail");
    if (!rail) return;
    let queued = false;
    const schedule = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            renderTodayRail();
        });
    };
    onCardCountsUpdated(schedule);
    document.addEventListener(CALENDAR_SUMMARY_EVENT, (e) => {
        summary = /** @type {CustomEvent} */ (e).detail;
        schedule();
    });
    window.matchMedia(WIDE).addEventListener("change", schedule);
    // The next meeting moves on as the day does
    setInterval(schedule, 60_000);
    rail.addEventListener("click", (e) => {
        const cardBtn = e.target.closest("[data-rail-card]");
        if (cardBtn) {
            void import("./desk-files.js").then((m) => m.openCardById(cardBtn.dataset.railCard));
            return;
        }
        if (e.target.closest("[data-rail-calendar]")) {
            void import("./calendar-workspace.js").then((m) => m.openCalendarWorkspace());
        }
    });
    schedule();
}
