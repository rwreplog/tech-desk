/** The desk's time zone (Settings → Board & region), used for scheduled jobs and date-keyed titles. */
const { profileOps } = require("../db");
const { normalizeTimeZone } = require("./settings");

function getAppTimeZone() {
    return normalizeTimeZone(profileOps.get().TimeZone);
}

/** YYYY-MM-DD for `d` as seen in `timeZone`. */
function zonedDateString(d = new Date(), timeZone = getAppTimeZone()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    })
        .formatToParts(d)
        .reduce((acc, p) => {
            if (p.type !== "literal") acc[p.type] = p.value;
            return acc;
        }, {});
    return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Minutes since midnight for `d` as seen in `timeZone`. */
function zonedMinutes(d = new Date(), timeZone = getAppTimeZone()) {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
    }).formatToParts(d);
    const get = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
    return get("hour") * 60 + get("minute");
}

module.exports = { getAppTimeZone, zonedDateString, zonedMinutes };
