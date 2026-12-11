/**
 * Top bar: today's date beside the greeting, and the next meeting on the right (from the same
 * calendar summary the Today rail uses). Clicking the meeting opens Review → Today with the day plan.
 */
import { escapeHtml } from "./labels.js";
import { CALENDAR_SUMMARY_EVENT } from "./today-rail.js";

/** @type {any[]} today's meetings from the last summary */
let meetings = [];

function renderDate() {
    const el = document.getElementById("navbarDate");
    if (el) el.textContent = new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function renderNextMeeting() {
    const btn = /** @type {HTMLButtonElement|null} */ (document.getElementById("navbarNextMeeting"));
    if (!btn) return;
    const now = Date.now();
    const next = meetings
        .filter((m) => !m.allDay && m.start)
        .sort((a, b) => String(a.start).localeCompare(String(b.start)))
        .find((m) => Date.parse(m.end || m.start) > now);
    btn.hidden = !next;
    if (!next) return;
    const started = Date.parse(next.start) <= now;
    const when = started
        ? "Now"
        : String(next.time || "")
              .split("–")[0]
              .trim();
    const title = next.title || "Meeting";
    btn.innerHTML = `<i data-lucide="video" class="icon-sm" aria-hidden="true"></i><span class="navbar-next-meeting__when">${escapeHtml(when)}</span><span class="navbar-next-meeting__title">${escapeHtml(title)}</span>`;
    btn.title = `${started ? "In progress" : "Next meeting"}: ${title}${next.time ? ` (${next.time})` : ""} — open the day plan`;
    if (typeof lucide !== "undefined") lucide.createIcons({ node: btn });
}

export function initNavbarToday() {
    renderDate();
    document.addEventListener(CALENDAR_SUMMARY_EVENT, (e) => {
        const data = /** @type {CustomEvent} */ (e).detail;
        meetings = Array.isArray(data?.meetingsToday) ? data.meetingsToday : [];
        renderNextMeeting();
    });
    // The date turns over at midnight and the next meeting moves on as the day does
    setInterval(() => {
        renderDate();
        renderNextMeeting();
    }, 60_000);
    document.getElementById("navbarNextMeeting")?.addEventListener("click", () => {
        void import("./review-workspace.js").then((m) => m.openReviewWorkspace("today"));
    });
}
