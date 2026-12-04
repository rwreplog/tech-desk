import { showToast, flashSuccess } from "./ui.js";
import { userProfile } from "./profile.js";
import { ensureBoardPrimaryView, openCardById } from "./desk-files.js";
import { initDestructiveUndo } from "./destructive-undo.js";
import { setBoardFilter, getActiveFilter } from "./stats.js";
import { escapeHtml } from "./labels.js";
import { meetingNoteButtonHtml } from "./meeting-notes.js";
import { loadDayPlan, initDayPlan, scheduleButtonHtml, slotLabel } from "./day-plan.js";

function formatShortDate(value) {
    if (!value) return "";
    // A plain YYYY-MM-DD is a local day, not midnight UTC
    const d = value instanceof Date ? value : new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function productivityEmptyHtml(message, { icon = "sparkles", cta = "" } = {}) {
    const ctaHtml = cta ? `<div class="productivity-empty__cta">${cta}</div>` : "";
    return `<li class="productivity-empty">
        <span class="productivity-empty__icon" aria-hidden="true"><i data-lucide="${icon}" class="icon-sm"></i></span>
        <span class="productivity-empty__text">${escapeHtml(message)}</span>
        ${ctaHtml}
    </li>`;
}

/** First load only: shimmer rows in lists that have never been filled, so the panel doesn't open blank. */
function showListSkeletons(ids, rows = 2) {
    const html = Array.from(
        { length: rows },
        () =>
            `<li class="productivity-skeleton" aria-hidden="true"><span class="loading-skeleton loading-skeleton--block"></span></li>`
    ).join("");
    for (const id of ids) {
        const el = document.getElementById(id);
        if (el && !el.dataset.loaded) {
            el.innerHTML = html;
            el.dataset.loaded = "1";
        }
    }
}

/** One row of a Review list. With `id` the title is a button that covers the row and opens the card. */
export function productivityItemHtml({ id = null, text, meta = "", variant = "", icon = "circle", trailing = "" }) {
    const variantCls = variant ? ` productivity-item--${variant}` : "";
    const title = id
        ? `<button type="button" class="productivity-item__text productivity-item__open" data-review-card="${Number(id)}">${escapeHtml(text)}</button>`
        : `<div class="productivity-item__text">${escapeHtml(text)}</div>`;
    return `<li class="productivity-item${variantCls}">
        <span class="productivity-item__icon" aria-hidden="true"><i data-lucide="${icon}" class="icon-sm"></i></span>
        <div class="productivity-item__body">
            ${title}
            ${meta ? `<div class="productivity-item__meta">${escapeHtml(meta)}</div>` : ""}
        </div>
        ${trailing}
    </li>`;
}

function refreshProductivityIcons(root) {
    if (typeof lucide !== "undefined" && root) lucide.createIcons({ node: root });
}

function setSideNavRitualAccent(btnId, className, on) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.classList.toggle(className, Boolean(on));
}

function setReviewWeekRangeLabel(weekStartIso, weekEndIso) {
    const el = document.getElementById("reviewWeekRange");
    if (!el) return;
    const start = weekStartIso ? new Date(weekStartIso) : null;
    const end = weekEndIso ? new Date(weekEndIso) : new Date();
    if (start && !Number.isNaN(start.getTime())) {
        el.textContent = `${formatShortDate(start)} – ${formatShortDate(end)} · this work week`;
        return;
    }
    // Fallback: Mon–today local
    const localStart = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    const day = localStart.getDay();
    localStart.setDate(localStart.getDate() - (day === 0 ? 6 : day - 1));
    el.textContent = `${formatShortDate(localStart)} – ${formatShortDate(end)} · this work week`;
}

let standupLoader = null;
let weeklyReviewLoader = null;

/** Fills the Review → Today panel (yesterday / today / blockers). */
export async function loadStandup() {
    await standupLoader?.();
}

/** Fills the Review → This week panel. */
export async function loadWeeklyReview() {
    await weeklyReviewLoader?.();
}

/**
 * Sections with nothing in them fold into one quiet line at the end of their column ("Nothing in Overdue or
 * Clean up"), so the page shows what needs you. Done this week and Next week (it has the focus button) stay.
 */
function foldEmptyReviewSections() {
    for (const column of document.querySelectorAll("#reviewViewWeek .review-column")) {
        for (const section of column.querySelectorAll(".review-section")) {
            const lists = [...section.querySelectorAll("ul.productivity-item-list:not([hidden])")];
            const isEmpty =
                lists.length > 0 &&
                lists.every((ul) => [...ul.children].every((li) => li.classList.contains("productivity-empty"))) &&
                !section.matches(".review-section--completed, .review-section--next");
            section.classList.toggle("review-section--folded", isEmpty);
        }
        const names = [...column.querySelectorAll(".review-section--folded h4")].map((h) =>
            [...h.childNodes]
                .filter((n) => n.nodeType === Node.TEXT_NODE)
                .map((n) => n.textContent)
                .join("")
                .trim()
        );
        let line = column.querySelector(".review-all-clear");
        if (!names.length) {
            line?.remove();
            continue;
        }
        if (!line) {
            line = document.createElement("p");
            line.className = "review-all-clear";
            column.querySelector(".review-sections")?.append(line);
        }
        const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
        line.innerHTML = `<i data-lucide="circle-check" class="icon-sm" aria-hidden="true"></i> <span>Nothing in ${escapeHtml(list)}</span>`;
    }
}

/** Done this week, grouped by label (a card with two labels shows under both); unlabeled cards last. */
function renderDoneByLabel(items) {
    const el = document.getElementById("reviewCompletedList");
    if (!el) return;
    if (!items.length) {
        el.innerHTML = productivityEmptyHtml("No tasks completed this week.");
        return;
    }
    const groups = new Map();
    for (const item of items) {
        for (const label of item.labels?.length ? item.labels : [""]) {
            if (!groups.has(label)) groups.set(label, []);
            groups.get(label).push(item);
        }
    }
    const order = [...groups.keys()].sort((a, b) => !a - !b || groups.get(b).length - groups.get(a).length || a.localeCompare(b));
    el.innerHTML = order
        .map(
            (label) =>
                `<li class="review-group-head"><span>${escapeHtml(label || "No label")}</span><span class="review-group-count">${groups.get(label).length}</span></li>` +
                groups
                    .get(label)
                    .map((item) =>
                        productivityItemHtml({
                            id: item.id,
                            text: item.title,
                            meta: item.completedAt ? formatShortDate(item.completedAt) : "",
                            variant: "done",
                            icon: "check-circle-2"
                        })
                    )
                    .join("")
        )
        .join("");
}

const EVENT_ICON = { pto: "plane", holiday: "flag", release: "rocket" };

function dayName(ymd) {
    const [y, m, d] = String(ymd).split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short" });
}

/** Next week: cards due, then what's on the calendar. The focus picked for next week is added by week-plan.js. */
function renderNextWeek(next) {
    const el = document.getElementById("reviewNextList");
    const range = document.getElementById("reviewNextRange");
    if (!el || !next) return;
    if (range) range.textContent = `${formatShortDate(next.start)} – ${formatShortDate(next.end)}`;
    const due = next.due.map((c) =>
        productivityItemHtml({
            id: c.id,
            text: c.title,
            meta: `Due ${dayName(c.dueDate)}`,
            variant: "planned",
            icon: "calendar-clock"
        })
    );
    const events = next.events.map((e) => {
        const start = e.startDate < next.start ? next.start : e.startDate;
        const end = e.endDate > next.end ? next.end : e.endDate;
        const when = start === end ? dayName(start) : `${dayName(start)} – ${dayName(end)}`;
        const text = e.type === "pto" ? `${e.person || e.title} out` : e.title || e.person;
        return productivityItemHtml({ text, meta: when, variant: "doing", icon: EVENT_ICON[e.type] || "calendar" });
    });
    el.dataset.hasItems = String(due.length + events.length > 0);
    el.innerHTML =
        due.length + events.length
            ? [...due, ...events].join("")
            : productivityEmptyHtml("Nothing due and nothing on the calendar next week.");
}

function cleanupButtons(c) {
    const b = (action, icon, label) =>
        `<button type="button" class="icon-btn review-cleanup-btn" data-cleanup="${action}" data-card-id="${Number(c.id)}" title="${label}" aria-label="${label}: ${escapeHtml(c.title)}"><i data-lucide="${icon}" class="icon-sm" aria-hidden="true"></i></button>`;
    return `<span class="review-cleanup-actions">${b("start", "play", "Move to Doing")}${b("snooze", "moon", "Snooze a week")}${b("archive", "archive", "Archive")}</span>`;
}

function renderCleanup(items) {
    const el = document.getElementById("reviewCleanupList");
    if (!el) return;
    el.innerHTML = items.length
        ? items
              .map((c) =>
                  productivityItemHtml({
                      id: c.id,
                      text: c.title,
                      meta: c.reason === "parked" ? `Parked ${c.days} days` : `${c.days} days in ${c.status}`,
                      variant: "aging",
                      icon: c.reason === "parked" ? "pause-circle" : "hourglass",
                      trailing: cleanupButtons(c)
                  })
              )
              .join("")
        : productivityEmptyHtml("Nothing has sat still for two weeks.");
}

function renderNotesThisWeek(notes) {
    const el = document.getElementById("reviewNotesList");
    if (!el) return;
    el.innerHTML = notes.length
        ? notes
              .map(
                  (n) => `<li class="productivity-item productivity-item--note">
            <span class="productivity-item__icon" aria-hidden="true"><i data-lucide="file-text" class="icon-sm"></i></span>
            <div class="productivity-item__body">
                <button type="button" class="productivity-item__text productivity-item__open" data-review-note="${Number(n.id)}">${escapeHtml(n.title)}</button>
                <div class="productivity-item__meta">${escapeHtml([n.folder, formatShortDate(n.updatedAt)].filter(Boolean).join(" · "))}</div>
            </div>
        </li>`
              )
              .join("")
        : productivityEmptyHtml("No notes written or edited this week.");
}

async function runCleanup(btn) {
    const id = Number(btn.dataset.cardId);
    const action = btn.dataset.cleanup;
    btn.disabled = true;
    let ok = false;
    const doing = document.querySelector('.column[data-kind="doing"]')?.dataset.column || "Doing";
    if (action === "snooze") {
        const d = new Date();
        d.setDate(d.getDate() + 7);
        const until = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
        ok = (
            await fetch("/snooze", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id, snoozeUntil: until })
            })
        ).ok;
    } else {
        const newStatus = action === "archive" ? "Archive" : doing;
        ok = (
            await fetch("/move", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id, newStatus })
            })
        ).ok;
    }
    if (!ok) {
        btn.disabled = false;
        showToast("Could not update that card", "error");
        return;
    }
    showToast(action === "snooze" ? "Snoozed for a week" : action === "archive" ? "Archived" : `Moved to ${doing}`, "success");
    void import("./live-board.js").then((m) => m.syncBoardNow({ force: true }));
    await loadWeeklyReview();
}

export function initProductivity() {
    initDestructiveUndo();

    // Break reminders
    const breakReminder = document.getElementById("breakReminder");
    const breakDismiss = document.getElementById("breakDismiss");
    let lastBreakTime = Date.now();

    function checkBreakReminder() {
        if (!userProfile.enableBreakReminder) return;

        const workDuration = 45 * 60 * 1000;
        if (Date.now() - lastBreakTime > workDuration) {
            breakReminder?.classList.add("visible");
        }
    }

    breakDismiss?.addEventListener("click", () => {
        breakReminder?.classList.remove("visible");
        lastBreakTime = Date.now();
    });

    setInterval(checkBreakReminder, 5 * 60 * 1000);

    document.getElementById("reviewWorkspace")?.addEventListener("click", (e) => {
        const cleanup = e.target.closest("[data-cleanup]");
        if (cleanup) return void runCleanup(cleanup);
        const note = e.target.closest("[data-review-note]");
        if (note) return void import("./desk-files.js").then((m) => m.openDeskFileById(Number(note.dataset.reviewNote)));
        const btn = e.target.closest("[data-review-card]");
        if (btn) void openCardById(btn.dataset.reviewCard);
    });

    initDayPlan({ onChanged: () => loadStandup() });

    // --- Daily Standup (Review → Today) ---
    const standupPanel = document.getElementById("reviewViewToday");
    const standupCopy = document.getElementById("standupCopy");

    function renderStandupList(el, items, emptyMessage, { variant, icon, emptyIcon, formatItem }) {
        if (!el) return;
        el.innerHTML =
            items.length === 0
                ? productivityEmptyHtml(emptyMessage, { icon: emptyIcon || "sparkles" })
                : items.map((item) => formatItem(item, variant, icon)).join("");
    }

    /** Today's meetings from subscribed calendars (Settings → Calendar feeds); hidden when there are none. */
    async function renderStandupMeetings() {
        const section = document.getElementById("standupMeetingsSection");
        const list = document.getElementById("standupMeetings");
        if (!section || !list) return;
        let meetings = [];
        try {
            const summary = await (await fetch("/calendar-summary", { cache: "no-store" })).json();
            meetings = Array.isArray(summary.meetingsToday) ? summary.meetingsToday : [];
        } catch {
            /* feeds are optional */
        }
        section.hidden = meetings.length === 0;
        list.innerHTML = meetings
            .map((m) =>
                productivityItemHtml({
                    text: m.title,
                    meta: [m.allDay ? "All day" : m.time, m.location].filter(Boolean).join(" · "),
                    variant: "doing",
                    icon: "calendar-clock",
                    trailing: meetingNoteButtonHtml(m)
                })
            )
            .join("");
    }

    standupLoader = async () => {
        showListSkeletons(["standupPlanned", "standupYesterday", "standupToday", "standupBlockers"]);
        try {
            const res = await fetch("/standup", { cache: "no-store" });
            const data = await res.json();

            renderStandupList(
                document.getElementById("standupPlanned"),
                data.planned || [],
                "Nothing planned yet — use the sun button on a card to plan it for today.",
                {
                    emptyIcon: "sun",
                    formatItem: (t) =>
                        productivityItemHtml({
                            id: t.id,
                            text: t.title,
                            meta: t.done
                                ? "Done"
                                : t.slot
                                  ? slotLabel(t.slot)
                                  : t.status === "To Do"
                                    ? "To Do"
                                    : `In ${t.status}`,
                            variant: t.done ? "done" : "planned",
                            icon: t.done ? "check-circle-2" : "sun",
                            trailing: t.done ? "" : scheduleButtonHtml(t)
                        })
                }
            );

            renderStandupList(
                document.getElementById("standupYesterday"),
                data.yesterday,
                "No tasks completed yesterday — finish something today and it'll show here tomorrow.",
                {
                    variant: "done",
                    icon: "check-circle-2",
                    emptyIcon: "moon",
                    formatItem: (t) =>
                        productivityItemHtml({
                            id: t.id,
                            text: t.title,
                            variant: "done",
                            icon: "check-circle-2"
                        })
                }
            );

            renderStandupList(
                document.getElementById("standupToday"),
                data.today,
                "Nothing in progress — pick a card from To Do.",
                {
                    variant: "doing",
                    icon: "hammer",
                    emptyIcon: "crosshair",
                    formatItem: (t) =>
                        productivityItemHtml({
                            id: t.id,
                            text: t.title,
                            meta: t.dueDate ? `Due ${formatShortDate(t.dueDate)}` : "In Doing",
                            variant: "doing",
                            icon: "hammer"
                        })
                }
            );

            renderStandupList(document.getElementById("standupBlockers"), data.blockers, "No blockers — you're clear!", {
                variant: "danger",
                icon: "alert-circle",
                emptyIcon: "party-popper",
                formatItem: (t) =>
                    productivityItemHtml({
                        id: t.id,
                        text: t.title,
                        meta: t.isExplicitBlocker ? "Blocked" : `Due ${formatShortDate(t.dueDate)}`,
                        variant: "danger",
                        icon: "alert-circle"
                    })
            });

            await Promise.all([renderStandupMeetings(), loadDayPlan()]);
            refreshProductivityIcons(standupPanel);
        } catch (error) {
            console.error("Failed to load standup:", error);
            showToast("Could not load standup", "error");
        }
    };

    document.getElementById("standupShowPlannedBtn")?.addEventListener("click", async () => {
        await ensureBoardPrimaryView();
        if (getActiveFilter() !== "planned") setBoardFilter("planned");
    });

    document.getElementById("standupOpenTodayBtn")?.addEventListener("click", async () => {
        await ensureBoardPrimaryView();
        if (getActiveFilter() !== "due-today") {
            setBoardFilter("due-today");
        }
    });

    standupCopy?.addEventListener("click", () => {
        const itemText = (li) => li.querySelector(".productivity-item__text")?.textContent?.trim() || "";
        const yesterday = Array.from(document.querySelectorAll("#standupYesterday .productivity-item")).map(itemText);
        const today = Array.from(document.querySelectorAll("#standupToday .productivity-item")).map(itemText);
        const blockers = Array.from(document.querySelectorAll("#standupBlockers .productivity-item")).map(itemText);
        const meetings = Array.from(document.querySelectorAll("#standupMeetings .productivity-item")).map(itemText);

        const planned = Array.from(document.querySelectorAll("#standupPlanned .productivity-item")).map(itemText);

        let text = "DAILY STANDUP\n\n";
        if (planned.length) text += "Planned for today:\n" + planned.map((t) => `  - ${t}`).join("\n") + "\n\n";
        text += "Yesterday:\n";
        text += yesterday.length ? yesterday.map((t) => `  - ${t}`).join("\n") : "  - (none)";
        text += "\n\nToday:\n";
        text += today.length ? today.map((t) => `  - ${t}`).join("\n") : "  - (none)";
        if (meetings.length) text += "\n\nMeetings:\n" + meetings.map((t) => `  - ${t}`).join("\n");
        text += "\n\nBlockers:\n";
        text += blockers.length ? blockers.map((t) => `  - ${t}`).join("\n") : "  - None";

        navigator.clipboard.writeText(text).then(() => {
            showToast("Standup copied to clipboard", "success");
            standupCopy.innerHTML = '<i data-lucide="check" class="icon-sm"></i> Copied!';
            if (typeof lucide !== "undefined") lucide.createIcons();
            setTimeout(() => {
                standupCopy.innerHTML = '<i data-lucide="clipboard" class="icon-sm"></i> Copy to Clipboard';
                if (typeof lucide !== "undefined") lucide.createIcons();
            }, 2000);
        });
    });

    // --- Weekly Review (Review → This week) ---
    const reviewPanel = document.getElementById("reviewViewWeek");
    const reviewExport = document.getElementById("reviewExport");
    let currentReviewData = null;

    weeklyReviewLoader = async () => {
        showListSkeletons([
            "reviewQuickWinsList",
            "reviewCompletedList",
            "reviewInProgressList",
            "reviewAgingList",
            "reviewOverdueList",
            "reviewNextList",
            "reviewCleanupList",
            "reviewNotesList"
        ]);
        let data;
        try {
            const res = await fetch("/weekly-review", { cache: "no-store" });
            data = await res.json();
        } catch {
            showToast("Could not load weekly review", "error");
            return;
        }
        currentReviewData = data;
        setReviewWeekRangeLabel(data.weekStart, data.weekEnd);
        void import("./week-plan.js").then((m) => {
            m.initWeekPlan();
            return m.loadWeekFocus();
        });

        document.getElementById("reviewCompleted").textContent = data.completedThisWeek.length;
        document.getElementById("reviewQuickWins").textContent = data.quickWinsThisWeek.length;
        document.getElementById("reviewCreated").textContent = data.createdCount;
        document.getElementById("reviewAvgDays").textContent = data.avgDays;

        const quickWinsList = document.getElementById("reviewQuickWinsList");
        quickWinsList.innerHTML =
            data.quickWinsThisWeek.length > 0
                ? data.quickWinsThisWeek
                      .map((item) =>
                          productivityItemHtml({
                              text: item.text,
                              meta: formatShortDate(item.createdAt),
                              variant: "win",
                              icon: "trophy"
                          })
                      )
                      .join("")
                : productivityEmptyHtml("No quick wins this week — add some from the Quick Win tool.");

        renderDoneByLabel(data.completedThisWeek);
        const delta = document.getElementById("reviewCompletedDelta");
        if (delta) {
            const diff = data.completedThisWeek.length - (data.completedLastWeek || 0);
            delta.textContent =
                diff === 0 ? "same as last week" : `${Math.abs(diff)} ${diff > 0 ? "more" : "fewer"} than last week`;
            delta.dataset.trend = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
        }
        renderNextWeek(data.nextWeek);
        renderCleanup(data.cleanup || []);
        renderNotesThisWeek(data.notesThisWeek || []);

        const inProgressList = document.getElementById("reviewInProgressList");
        inProgressList.innerHTML =
            data.inProgress.length > 0
                ? data.inProgress
                      .map((item) =>
                          productivityItemHtml({
                              id: item.id,
                              text: item.title,
                              meta: item.dueDate ? `Due ${formatShortDate(item.dueDate)}` : "In Doing",
                              variant: "doing",
                              icon: "hammer"
                          })
                      )
                      .join("")
                : productivityEmptyHtml("Nothing in progress right now.");

        const agingList = document.getElementById("reviewAgingList");
        const agingSection = document.getElementById("reviewAgingSection");
        const agingSub = document.getElementById("reviewAgingSub");
        const agingItems = Array.isArray(data.agingInDoing) ? data.agingInDoing : [];
        const staleN = agingItems.filter((x) => x.stale).length;
        if (agingSub) {
            agingSub.textContent =
                agingItems.length > 0
                    ? staleN > 0
                        ? `(${staleN} stale, ${agingItems.length - staleN} aging)`
                        : `(${agingItems.length} aging)`
                    : "";
        }
        if (agingList) {
            agingList.innerHTML =
                agingItems.length > 0
                    ? agingItems
                          .map((item) => {
                              const badge = item.stale
                                  ? `<span class="review-aging-badge review-aging-badge--stale">${item.days}d stale</span>`
                                  : `<span class="review-aging-badge review-aging-badge--aging">${item.days}d aging</span>`;
                              return productivityItemHtml({
                                  id: item.id,
                                  text: item.title,
                                  variant: item.stale ? "danger" : "aging",
                                  icon: "timer",
                                  trailing: badge
                              });
                          })
                          .join("")
                    : productivityEmptyHtml("No aging cards in Doing — nice flow!");
        }
        if (agingSection) agingSection.hidden = false;

        const overdueList = document.getElementById("reviewOverdueList");
        overdueList.innerHTML =
            data.overdue.length > 0
                ? data.overdue
                      .map((item) =>
                          productivityItemHtml({
                              id: item.id,
                              text: item.title,
                              meta: item.dueDate ? `Due ${formatShortDate(item.dueDate)}` : "Overdue",
                              variant: "danger",
                              icon: "alert-circle"
                          })
                      )
                      .join("")
                : productivityEmptyHtml("No overdue items — you're on track.");

        foldEmptyReviewSections();
        refreshProductivityIcons(reviewPanel);
    };

    reviewExport?.addEventListener("click", () => {
        if (!currentReviewData) return;

        const now = new Date();
        const weekStart = currentReviewData.weekStart
            ? new Date(currentReviewData.weekStart)
            : (() => {
                  const s = new Date(now.getFullYear(), now.getMonth(), now.getDate());
                  const day = s.getDay();
                  s.setDate(s.getDate() - (day === 0 ? 6 : day - 1));
                  return s;
              })();

        let text = `WEEKLY REVIEW\n`;
        text += `${weekStart.toLocaleDateString()} - ${now.toLocaleDateString()} (this work week)\n`;
        text += `${"=".repeat(50)}\n\n`;

        text += `SUMMARY\n`;
        text += `-`.repeat(30) + `\n`;
        text += `Tasks Completed: ${currentReviewData.completedThisWeek.length}\n`;
        text += `Quick Wins: ${currentReviewData.quickWinsThisWeek.length}\n`;
        text += `Tasks Created: ${currentReviewData.createdCount}\n`;
        text += `Avg Days to Complete: ${currentReviewData.avgDays}\n\n`;

        if (currentReviewData.quickWinsThisWeek.length > 0) {
            text += `QUICK WINS\n`;
            text += `-`.repeat(30) + `\n`;
            currentReviewData.quickWinsThisWeek.forEach((item) => {
                text += `• ${item.text} (${new Date(item.createdAt).toLocaleDateString()})\n`;
            });
            text += `\n`;
        }

        if (currentReviewData.completedThisWeek.length > 0) {
            text += `COMPLETED TASKS\n`;
            text += `-`.repeat(30) + `\n`;
            currentReviewData.completedThisWeek.forEach((item) => {
                text += `• ${item.title} (${new Date(item.completedAt).toLocaleDateString()})\n`;
            });
            text += `\n`;
        }

        if (currentReviewData.inProgress.length > 0) {
            text += `IN PROGRESS\n`;
            text += `-`.repeat(30) + `\n`;
            currentReviewData.inProgress.forEach((item) => {
                text += `• ${item.title}${item.dueDate ? ` (Due: ${new Date(item.dueDate).toLocaleDateString()})` : ""}\n`;
            });
            text += `\n`;
        }

        if (currentReviewData.overdue.length > 0) {
            text += `OVERDUE\n`;
            text += `-`.repeat(30) + `\n`;
            currentReviewData.overdue.forEach((item) => {
                text += `• ${item.title} (Due: ${new Date(item.dueDate).toLocaleDateString()})\n`;
            });
            text += `\n`;
        }

        if (Array.isArray(currentReviewData.agingInDoing) && currentReviewData.agingInDoing.length > 0) {
            text += `AGING IN DOING\n`;
            text += `-`.repeat(30) + `\n`;
            currentReviewData.agingInDoing.forEach((item) => {
                text += `• ${item.title} (${item.days}d${item.stale ? ", stale" : ", aging"})\n`;
            });
            text += `\n`;
        }

        const filename = `weekly-review-${now.toISOString().split("T")[0]}.txt`;

        fetch("/save-review", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: text, filename })
        })
            .then((res) => res.json())
            .then((data) => {
                if (data.success) {
                    showToast(`Weekly review saved to weekly_review/${filename}`, "success");
                }
            })
            .catch((err) => {
                console.error("Error saving review:", err);
                showToast("Error saving review", "error");
            });
    });

    // --- Quick Wins ---
    const quickWinBtn = document.getElementById("quickWinBtn");
    const quickWinModal = document.getElementById("quickWinModal");
    const quickWinForm = document.getElementById("quickWinForm");
    const quickWinCancel = document.getElementById("quickWinCancel");

    async function loadRecentQuickWins() {
        const res = await fetch("/quick-wins");
        const wins = await res.json();

        const list = document.getElementById("recentQuickWins");
        const countEl = document.getElementById("quickWinWeekCount");
        if (countEl) {
            countEl.textContent = wins.length > 0 ? `${wins.length} logged` : "";
        }
        if (!list) return;

        list.innerHTML =
            wins.length > 0
                ? wins
                      .map((w) =>
                          productivityItemHtml({
                              text: w.Text,
                              meta: formatShortDate(w.CreatedAt),
                              variant: "win",
                              icon: "trophy",
                              trailing: `<button type="button" class="productivity-item__delete delete-win" data-id="${w.ID}" title="Remove" aria-label="Remove quick win"><i data-lucide="trash-2" class="icon-sm"></i></button>`
                          })
                      )
                      .join("")
                : productivityEmptyHtml("No quick wins yet this week.", { icon: "trophy" });

        refreshProductivityIcons(list);
    }

    function closeQuickWinModal() {
        quickWinModal?.classList.remove("open");
        setSideNavRitualAccent("quickWinBtn", "side-nav-tool--ritual-gold", false);
    }

    quickWinBtn?.addEventListener("click", async () => {
        await loadRecentQuickWins();
        quickWinModal.classList.add("open");
        quickWinForm.querySelector("textarea")?.focus();
        setSideNavRitualAccent("quickWinBtn", "side-nav-tool--ritual-gold", true);
    });

    quickWinCancel?.addEventListener("click", closeQuickWinModal);
    document.getElementById("quickWinCloseX")?.addEventListener("click", closeQuickWinModal);

    quickWinModal?.addEventListener("click", (e) => {
        if (e.target === quickWinModal) closeQuickWinModal();
    });

    quickWinForm?.addEventListener("submit", async (e) => {
        e.preventDefault();

        const text = quickWinForm.querySelector("textarea").value.trim();
        if (!text) return;

        await fetch("/quick-wins", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text })
        });

        quickWinForm.reset();
        await loadRecentQuickWins();
        showToast("Quick win logged!", "success");
        const firstWin = document.querySelector("#recentQuickWins .productivity-item");
        if (firstWin) flashSuccess(firstWin);
    });

    document.addEventListener("click", async (e) => {
        const btn = e.target.closest(".delete-win");
        if (!btn) return;

        const id = btn.dataset.id;
        if (!id) return;
        await fetch(`/quick-wins/${id}`, { method: "DELETE" });
        await loadRecentQuickWins();
    });
}
