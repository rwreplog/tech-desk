/** Today's timeline (Review → Today): meetings from feeds plus the Today cards' time slots. Times are minutes since midnight. */
const DAY = 1440;
const MIN_SLOT = 15;

/** Parses Cards.TodaySlot ("570+45") into { start, minutes }, or null. */
function parseSlot(raw) {
    const m = /^(\d+)\+(\d+)$/.exec(String(raw || ""));
    return m ? validSlot(Number(m[1]), Number(m[2])) : null;
}

function validSlot(start, minutes) {
    if (!Number.isInteger(start) || !Number.isInteger(minutes)) return null;
    if (start < 0 || minutes < MIN_SLOT || start + minutes > DAY) return null;
    return { start, minutes };
}

/** A timed feed event's part of `day` as { start, end }; null when it doesn't touch that day. */
function meetingSpan(event, day, timeZone) {
    const { zonedDateString, zonedMinutes } = require("./time-zone");
    const s = new Date(event.start);
    const e = new Date(event.end);
    const sDay = zonedDateString(s, timeZone);
    const eDay = zonedDateString(e, timeZone);
    if (sDay > day || eDay < day) return null;
    const start = sDay < day ? 0 : zonedMinutes(s, timeZone);
    const end = eDay > day ? DAY : zonedMinutes(e, timeZone);
    if (end <= start && sDay < day) return null; // ended at midnight
    return { start, end: Math.max(end, start) };
}

module.exports = { parseSlot, validSlot, meetingSpan };
