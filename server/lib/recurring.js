/**
 * Recurring cards: each rule creates a new To Do card (due that day) on its schedule.
 * If the previous card from a rule is still open, no duplicate is added; the day is skipped.
 */
const log = require("./log");
const { cardOps, recurringOps, activityOps } = require("../db");
const { isOpenStatus } = require("./columns");
const { zonedDateString } = require("./time-zone");
const { normalizeCardStatus } = require("./cards");

const SCHEDULES = ["daily", "weekdays", "weekly", "monthly"];
const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function ymdParts(ymd) {
    const [y, m, d] = ymd.split("-").map(Number);
    return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/** Validates client input; returns { rule } or { error }. `today` anchors defaults. */
function normalizeRuleInput(body, today) {
    const title = String(body?.title || "")
        .trim()
        .slice(0, 300);
    if (!title) return { error: "Title is required" };
    const schedule = String(body?.schedule || "").toLowerCase();
    if (!SCHEDULES.includes(schedule)) return { error: `Schedule must be one of ${SCHEDULES.join(", ")}` };
    const startDate = YMD_RE.test(String(body?.startDate || "")) ? String(body.startDate) : today;
    const start = ymdParts(startDate);
    let weekday = "";
    let monthDay = "";
    if (schedule === "weekly") {
        const w = Number(body?.weekday);
        weekday = Number.isInteger(w) && w >= 0 && w <= 6 ? w : start.dow;
    }
    if (schedule === "monthly") {
        const md = Number(body?.monthDay);
        monthDay = Number.isInteger(md) && md >= 1 && md <= 31 ? md : start.d;
    }
    const priority = ["High", "Medium", "Low"].includes(body?.priority) ? body.priority : "Medium";
    return {
        rule: {
            title,
            description: String(body?.description || "").slice(0, 20000),
            priority,
            labels: String(body?.labels || "").slice(0, 500),
            schedule,
            weekday,
            monthDay,
            startDate
        }
    };
}

/** Whether a rule fires on `ymd`. Monthly days past the month's end fire on its last day. */
function isDueOn(row, ymd) {
    if (String(row.StartDate || "") > ymd) return false;
    const { y, m, d, dow } = ymdParts(ymd);
    switch (String(row.Schedule)) {
        case "daily":
            return true;
        case "weekdays":
            return dow >= 1 && dow <= 5;
        case "weekly":
            return Number(row.Weekday) === dow;
        case "monthly": {
            const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
            return Math.min(Number(row.MonthDay) || 1, lastDay) === d;
        }
        default:
            return false;
    }
}

function describeSchedule(row) {
    switch (String(row.Schedule)) {
        case "daily":
            return "Every day";
        case "weekdays":
            return "Every weekday";
        case "weekly":
            return `Every ${WEEKDAY_NAMES[Number(row.Weekday)] || "week"}`;
        case "monthly": {
            const n = Number(row.MonthDay) || 1;
            const sfx =
                n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
            return `Monthly on the ${n}${sfx}`;
        }
        default:
            return String(row.Schedule || "");
    }
}

function ruleToJson(row) {
    return {
        id: Number(row.ID),
        title: String(row.Title || ""),
        description: String(row.Description || ""),
        priority: String(row.Priority || "Medium"),
        labels: String(row.Labels || ""),
        schedule: String(row.Schedule || ""),
        weekday: row.Weekday === "" || row.Weekday == null ? null : Number(row.Weekday),
        monthDay: row.MonthDay === "" || row.MonthDay == null ? null : Number(row.MonthDay),
        startDate: String(row.StartDate || ""),
        lastCreatedDate: String(row.LastCreatedDate || ""),
        lastCardId: row.LastCardId === "" || row.LastCardId == null ? null : Number(row.LastCardId),
        paused: row.Paused == 1,
        summary: describeSchedule(row)
    };
}

function createCardForRule(row, ymd) {
    const now = new Date().toISOString();
    const { lastInsertRowid } = cardOps.create({
        title: String(row.Title),
        description: String(row.Description || ""),
        status: "To Do",
        priority: String(row.Priority || "Medium"),
        due_date: ymd,
        notes: "",
        tags: "",
        subtasks: "",
        labels: String(row.Labels || ""),
        links: "",
        created_at: now
    });
    activityOps.create({
        action: "Recurring card created",
        card_title: String(row.Title),
        details: describeSchedule(row),
        timestamp: now
    });
    return lastInsertRowid;
}

function lastCardStillOpen(row) {
    if (row.LastCardId === "" || row.LastCardId == null) return false;
    const card = cardOps.getById(Number(row.LastCardId));
    if (!card) return false;
    const st = normalizeCardStatus(card.Status);
    return isOpenStatus(st);
}

/** Creates today's cards for every due rule. Returns the number of cards created. */
function runRecurringCards(today = zonedDateString()) {
    let created = 0;
    for (const row of recurringOps.getAll()) {
        if (row.Paused == 1) continue;
        if (String(row.LastCreatedDate || "") >= today) continue;
        if (!isDueOn(row, today)) continue;
        if (lastCardStillOpen(row)) {
            recurringOps.patch(row.ID, { LastCreatedDate: today });
            continue;
        }
        const cardId = createCardForRule(row, today);
        recurringOps.patch(row.ID, { LastCreatedDate: today, LastCardId: cardId });
        created++;
    }
    return created;
}

let timer = null;
function scheduleRecurringCards() {
    const tick = () => {
        try {
            const n = runRecurringCards();
            if (n) log.info(`Created ${n} recurring card(s).`);
        } catch (e) {
            log.error("Recurring cards failed:", e.message);
        }
    };
    tick();
    if (timer) clearInterval(timer);
    timer = setInterval(tick, 15 * 60 * 1000);
    timer.unref?.();
}

module.exports = {
    SCHEDULES,
    normalizeRuleInput,
    isDueOn,
    describeSchedule,
    ruleToJson,
    runRecurringCards,
    scheduleRecurringCards,
    createCardForRule
};
