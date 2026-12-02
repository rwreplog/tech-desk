/**
 * Weekly focus: a few cards chosen in Review → This week, for this week or next.
 * Weeks start on Monday in the desk's time zone (a Sunday belongs to the week that just ended).
 */
const { weekPlanOps } = require("../db");

const MAX_FOCUS = 5;

/** Monday (YYYY-MM-DD) of the week containing the YYYY-MM-DD `day`. */
function mondayOf(day) {
    const [y, m, d] = day.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const back = (dt.getUTCDay() + 6) % 7; // Mon=0 … Sun=6
    dt.setUTCDate(dt.getUTCDate() - back);
    return dt.toISOString().slice(0, 10);
}

function addDays(ymd, n) {
    const [y, m, d] = ymd.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + n));
    return dt.toISOString().slice(0, 10);
}

function weekStarts() {
    const today = require("./cards").deskToday();
    const thisWeek = mondayOf(today);
    return { thisWeek, nextWeek: addDays(thisWeek, 7) };
}

let cache = { at: 0, ids: new Set() };
/** Card ids in this week's focus (cached briefly; cleared when a plan is saved). */
function focusIdsThisWeek() {
    if (Date.now() - cache.at > 30000) {
        cache = { at: Date.now(), ids: new Set(weekPlanOps.get(weekStarts().thisWeek)) };
    }
    return cache.ids;
}

function savePlan(weekStart, ids) {
    const unique = [...new Set(ids.map(Number).filter(Number.isFinite))].slice(0, MAX_FOCUS);
    weekPlanOps.set(weekStart, unique);
    cache.at = 0;
    return unique;
}

module.exports = { MAX_FOCUS, mondayOf, weekStarts, focusIdsThisWeek, savePlan };
