/** The rolling "Today's TODO" card. */
const log = require("./log");
const { cardOps, activityOps } = require("../db");
const { getAppTimeZone, zonedDateString } = require("./time-zone");
const { cardToFrontend } = require("./cards");

const DAILY_TODO_TITLE = "Today's TODO";

function formatDailyTodoArchiveTitle(createdAt) {
    const d = createdAt ? new Date(createdAt) : new Date();
    if (Number.isNaN(d.getTime())) return "TODO";
    return `TODO — ${d.toLocaleDateString(undefined, { timeZone: getAppTimeZone() })}`;
}

/**
 * Create a fresh "Today's TODO" card once per calendar day (US Eastern).
 * Renames any older card still titled "Today's TODO" so titles stay unique.
 */
function createDailyTodoCard() {
    const now = new Date();
    const todayYMD = zonedDateString(now);
    const existing = cardOps.getAll().filter((c) => c.Title === DAILY_TODO_TITLE);
    const createdTodayRow = existing.find((c) => {
        if (!c.CreatedAt) return false;
        return zonedDateString(new Date(c.CreatedAt)) === todayYMD;
    });
    if (createdTodayRow) {
        return { created: false, reason: "already_exists", renamed: [], card: cardToFrontend(createdTodayRow) };
    }

    /** @type {{ id: number, oldTitle: string, newTitle: string }[]} */
    const renamed = [];
    for (const card of existing) {
        const newTitle = formatDailyTodoArchiveTitle(card.CreatedAt);
        cardOps.updateTitle(card.ID, newTitle);
        renamed.push({ id: Number(card.ID), oldTitle: DAILY_TODO_TITLE, newTitle });
    }

    const createdAt = now.toISOString();
    const result = cardOps.create({
        title: DAILY_TODO_TITLE,
        description: "",
        status: "To Do",
        priority: "Medium",
        due_date: "",
        notes: "",
        tags: "",
        subtasks: "",
        labels: "",
        links: "",
        created_at: createdAt,
        pinned: true
    });

    const row = cardOps.getById(result.lastInsertRowid);
    activityOps.create({
        action: "Daily TODO created",
        card_title: DAILY_TODO_TITLE,
        details: "Created from board",
        timestamp: createdAt
    });

    log.info(`Daily TODO: created "${DAILY_TODO_TITLE}" (${todayYMD})`);
    return { created: true, renamed, card: cardToFrontend(row) };
}

module.exports = {
    DAILY_TODO_TITLE,
    createDailyTodoCard
};
