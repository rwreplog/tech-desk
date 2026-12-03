import { userProfile } from "./profile.js";
import { fetchCalendarSummary, syncCalendarPresenceUi } from "./calendar-briefing.js";
import { ensureBoardPrimaryView } from "./desk-files.js";
import { escapeHtml } from "./labels.js";
import { setBoardFilter } from "./stats.js";
import { checklistForToday, readTicks, writeTicks } from "./recurring-checklist.js";

const LS_BRIEFING_DATE = "kanbanMorningBriefingDate";
const TODAYS_TODO_TITLE = "Today's TODO";

function todayKey() {
    return new Date().toDateString();
}

function findTodaysTodoCard() {
    return Array.from(document.querySelectorAll(".board .card")).find((c) => c.dataset.title === TODAYS_TODO_TITLE);
}

function countDoingCards() {
    return document.querySelectorAll('.column[data-kind="doing"] .card:not(.card--snoozed)').length;
}

function countTodayAttention() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
    let dueToday = 0;
    let blockers = 0;
    let pinned = 0;
    let overdue = 0;

    document.querySelectorAll(".board .card").forEach((card) => {
        if (card.dataset.blocker === "1") blockers += 1;
        if (card.dataset.pinned === "1") pinned += 1;
        const dueRaw = card.dataset.dueDate;
        if (!dueRaw) return;
        const due = new Date(dueRaw);
        if (Number.isNaN(due.getTime())) return;
        const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate());
        const col = card.closest(".cards")?.dataset.status;
        if (col !== "Done" && dueDay.getTime() < today.getTime()) overdue += 1;
        if (dueDay.getTime() === today.getTime()) dueToday += 1;
        void tomorrow;
    });

    return {
        dueToday,
        blockers,
        pinned,
        overdue,
        doing: countDoingCards()
    };
}

function agingDoingCards() {
    return [...document.querySelectorAll('.column[data-kind="doing"] .card.aging, .column[data-kind="doing"] .card.stale')].map(
        (card) => ({
            title: card.dataset.title || card.querySelector(".card-title-text")?.textContent?.trim() || "Untitled",
            stale: card.classList.contains("stale")
        })
    );
}

async function ensureTodaysTodoPinned(card) {
    if (!card || card.dataset.pinned === "1") return;
    try {
        await fetch("/pin", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: card.dataset.id, title: TODAYS_TODO_TITLE, pinned: true })
        });
        card.dataset.pinned = "1";
        card.classList.add("pinned");
    } catch {
        /* ignore */
    }
}

function scrollToCard(card) {
    if (!card) return;
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.classList.add("card--banner-highlight");
    window.setTimeout(() => card.classList.remove("card--banner-highlight"), 2200);
}

function closeMorningBriefingModal() {
    document.getElementById("morningBriefingModal")?.classList.remove("open");
}

function formatOutLine(summary) {
    if (!summary) return "";
    const parts = [];
    if (summary.holidayToday?.title) parts.push(`Holiday: ${summary.holidayToday.title}`);
    if (Array.isArray(summary.outToday) && summary.outToday.length) {
        const names = summary.outToday
            .map((o) => o.personName)
            .filter(Boolean)
            .join(", ");
        if (names) parts.push(`Out today: ${names}`);
    }
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowYmd = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
    if (Array.isArray(summary.upcomingPto) && summary.upcomingPto.length) {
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
    if (Array.isArray(summary.returningTomorrow) && summary.returningTomorrow.length) {
        const names = summary.returningTomorrow
            .map((o) => o.personName)
            .filter(Boolean)
            .join(", ");
        if (names) parts.push(`Back tomorrow: ${names}`);
    }
    return parts.join(" · ");
}

function renderMeetings(calSummary) {
    const section = document.getElementById("morningBriefingMeetingsSection");
    const list = document.getElementById("morningBriefingMeetingsList");
    if (!section || !list) return 0;
    const meetings = Array.isArray(calSummary?.meetingsToday) ? calSummary.meetingsToday : [];
    list.innerHTML = meetings
        .slice(0, 12)
        .map(
            (m) =>
                `<li><span>${escapeHtml(m.title)}</span><span class="morning-briefing-pill">${escapeHtml(m.allDay ? "All day" : m.time || "")}</span></li>`
        )
        .join("");
    section.hidden = meetings.length === 0;
    return meetings.length;
}

function renderChecklist() {
    const section = document.getElementById("morningBriefingChecklistSection");
    const list = document.getElementById("morningBriefingChecklistList");
    if (!section || !list) return 0;
    const checklist = checklistForToday();
    if (!checklist) {
        section.hidden = true;
        list.replaceChildren();
        return 0;
    }
    const titleEl = document.getElementById("morningBriefingChecklistTitle");
    const progressEl = document.getElementById("morningBriefingChecklistProgress");
    if (titleEl) titleEl.textContent = checklist.title;
    const ticks = readTicks();
    const syncProgress = () => {
        if (progressEl) progressEl.textContent = `${ticks.size} of ${checklist.items.length}`;
    };
    list.replaceChildren(
        ...checklist.items.map((text, i) => {
            const li = document.createElement("li");
            li.className = "recurring-checklist-item";
            li.innerHTML = `<label class="recurring-checklist-item-label">
                    <input type="checkbox" class="recurring-checklist-check" />
                    <span class="recurring-checklist-check-box" aria-hidden="true"><i data-lucide="check" class="icon-sm"></i></span>
                    <span class="recurring-checklist-item-text"></span>
                </label>`;
            li.querySelector(".recurring-checklist-item-text").textContent = text;
            const cb = li.querySelector("input");
            cb.checked = ticks.has(i);
            cb.addEventListener("change", () => {
                if (cb.checked) ticks.add(i);
                else ticks.delete(i);
                writeTicks(ticks);
                syncProgress();
            });
            return li;
        })
    );
    syncProgress();
    section.hidden = false;
    return checklist.items.length;
}

function renderMorningBriefingModal({ counts, calSummary, aging }) {
    const modal = document.getElementById("morningBriefingModal");
    if (!modal) return;

    const dateEl = document.getElementById("morningBriefingDate");
    if (dateEl) {
        dateEl.textContent = new Date().toLocaleDateString(undefined, {
            weekday: "long",
            month: "short",
            day: "numeric"
        });
    }

    const statsEl = document.getElementById("morningBriefingStats");
    if (statsEl) {
        const chips = [
            { key: "doing", label: "In progress", value: counts.doing },
            { key: "due", label: "Due today", value: counts.dueToday },
            { key: "overdue", label: "Overdue", value: counts.overdue },
            { key: "blockers", label: "Blockers", value: counts.blockers },
            { key: "pinned", label: "Pinned", value: counts.pinned }
        ].filter((c) => c.value > 0);

        statsEl.innerHTML = chips.length
            ? chips
                  .map(
                      (c) =>
                          `<article class="morning-briefing-stat morning-briefing-stat--${escapeHtml(c.key)}"><span class="morning-briefing-stat__value">${c.value}</span><span class="morning-briefing-stat__label">${escapeHtml(c.label)}</span></article>`
                  )
                  .join("")
            : "";
        statsEl.hidden = chips.length === 0;
    }

    const outSection = document.getElementById("morningBriefingOutSection");
    const outText = document.getElementById("morningBriefingOutText");
    const outLine = formatOutLine(calSummary);
    if (outSection && outText) {
        outText.textContent = outLine;
        outSection.hidden = !outLine;
    }

    const agingSection = document.getElementById("morningBriefingAgingSection");
    const agingList = document.getElementById("morningBriefingAgingList");
    if (agingSection && agingList) {
        if (aging.length) {
            agingList.innerHTML = aging
                .slice(0, 6)
                .map(
                    (a) =>
                        `<li><span>${escapeHtml(a.title)}</span>${a.stale ? '<span class="morning-briefing-pill morning-briefing-pill--stale">Stale</span>' : '<span class="morning-briefing-pill">Aging</span>'}</li>`
                )
                .join("");
            agingSection.hidden = false;
        } else {
            agingList.innerHTML = "";
            agingSection.hidden = true;
        }
    }

    const meetingCount = renderMeetings(calSummary);
    const checklistCount = renderChecklist();

    const empty = document.getElementById("morningBriefingEmpty");
    if (empty) {
        const quiet =
            !counts.doing &&
            !counts.dueToday &&
            !counts.overdue &&
            !counts.blockers &&
            !outLine &&
            aging.length === 0 &&
            meetingCount === 0 &&
            checklistCount === 0;
        empty.hidden = !quiet;
    }

    modal.classList.add("open");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: modal });
    requestAnimationFrame(() => document.getElementById("morningBriefingDismissBtn")?.focus());
}

export async function runMorningRoutine() {
    if (userProfile.enableMorningBriefing === false) {
        return;
    }

    const key = todayKey();
    try {
        if (localStorage.getItem(LS_BRIEFING_DATE) === key) return;
    } catch {
        return;
    }

    await ensureBoardPrimaryView();

    const todoCard = findTodaysTodoCard();
    if (todoCard) await ensureTodaysTodoPinned(todoCard);

    const counts = countTodayAttention();
    const aging = agingDoingCards();
    const calSummary = await fetchCalendarSummary();

    renderMorningBriefingModal({ counts, calSummary, aging });

    if (todoCard) {
        window.setTimeout(() => scrollToCard(todoCard), 100);
    }

    try {
        localStorage.setItem(LS_BRIEFING_DATE, key);
    } catch {
        /* ignore */
    }

    void syncCalendarPresenceUi();
}

export function initMorningRoutine() {
    const modal = document.getElementById("morningBriefingModal");
    const close = () => closeMorningBriefingModal();

    document.getElementById("morningBriefingCloseX")?.addEventListener("click", close);
    document.getElementById("morningBriefingDismissBtn")?.addEventListener("click", close);
    modal?.addEventListener("click", (e) => {
        if (e.target === modal) close();
    });

    document.getElementById("morningBriefingTodayBtn")?.addEventListener("click", () => {
        close();
        void ensureBoardPrimaryView().then(() => setBoardFilter("today"));
    });

    document.getElementById("morningBriefingStandupBtn")?.addEventListener("click", () => {
        close();
        void import("./review-workspace.js").then((m) => m.openReviewWorkspace("today"));
    });
}
