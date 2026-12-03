/** Public-holiday sets the calendar can seed. Each builder returns [{ title, startDate, endDate, notes }] for a year. */

function ymd(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function addDays(d, n) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** n-th (1-based) weekday of a month; n = -1 for the last one. weekday: 0 = Sunday. */
function nthWeekday(y, monthIndex, weekday, n) {
    if (n > 0) {
        const first = new Date(y, monthIndex, 1);
        return addDays(first, ((weekday - first.getDay() + 7) % 7) + (n - 1) * 7);
    }
    const last = new Date(y, monthIndex + 1, 0);
    return addDays(last, -((last.getDay() - weekday + 7) % 7));
}

/** US federal rule: Saturday → Friday before, Sunday → Monday after. */
function usObserved(d) {
    if (d.getDay() === 6) return addDays(d, -1);
    if (d.getDay() === 0) return addDays(d, 1);
    return d;
}

/** UK rule: weekend holidays move to the next weekday not already a holiday (weekday originals keep their date). */
function ukSubstituteAll(dates) {
    const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;
    const taken = new Set(dates.filter((d) => !isWeekend(d)).map(ymd));
    return dates.map((d) => {
        if (!isWeekend(d)) return d;
        let out = d;
        while (isWeekend(out) || taken.has(ymd(out))) out = addDays(out, 1);
        taken.add(ymd(out));
        return out;
    });
}

/** Western Easter Sunday (anonymous Gregorian algorithm). */
function easterSunday(y) {
    const a = y % 19;
    const b = Math.floor(y / 100);
    const c = y % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, month - 1, day);
}

function entry(title, date, notes) {
    const s = ymd(date);
    return { title, startDate: s, endDate: s, notes };
}

function buildUs(y) {
    const n = "US federal holiday";
    return [
        entry("New Year's Day", usObserved(new Date(y, 0, 1)), n),
        entry("Martin Luther King Jr. Day", nthWeekday(y, 0, 1, 3), n),
        entry("Washington's Birthday", nthWeekday(y, 1, 1, 3), n),
        entry("Memorial Day", nthWeekday(y, 4, 1, -1), n),
        entry("Juneteenth", usObserved(new Date(y, 5, 19)), n),
        entry("Independence Day", usObserved(new Date(y, 6, 4)), n),
        entry("Labor Day", nthWeekday(y, 8, 1, 1), n),
        entry("Columbus Day", nthWeekday(y, 9, 1, 2), n),
        entry("Veterans Day", usObserved(new Date(y, 10, 11)), n),
        entry("Thanksgiving Day", nthWeekday(y, 10, 4, 4), n),
        entry("Christmas Day", usObserved(new Date(y, 11, 25)), n)
    ];
}

function buildCa(y) {
    const n = "Canada federal statutory holiday";
    const may24 = new Date(y, 4, 24);
    const canadaDay = new Date(y, 6, 1);
    return [
        entry("New Year's Day", new Date(y, 0, 1), n),
        entry("Good Friday", addDays(easterSunday(y), -2), n),
        entry("Victoria Day", addDays(may24, -((may24.getDay() + 6) % 7)), n),
        entry("Canada Day", canadaDay.getDay() === 0 ? addDays(canadaDay, 1) : canadaDay, n),
        entry("Labour Day", nthWeekday(y, 8, 1, 1), n),
        entry("National Day for Truth and Reconciliation", new Date(y, 8, 30), n),
        entry("Thanksgiving", nthWeekday(y, 9, 1, 2), n),
        entry("Remembrance Day", new Date(y, 10, 11), n),
        entry("Christmas Day", new Date(y, 11, 25), n),
        entry("Boxing Day", new Date(y, 11, 26), n)
    ];
}

function buildGb(y) {
    const n = "UK bank holiday (England & Wales)";
    const easter = easterSunday(y);
    const [newYear] = ukSubstituteAll([new Date(y, 0, 1)]);
    const [christmas, boxing] = ukSubstituteAll([new Date(y, 11, 25), new Date(y, 11, 26)]);
    return [
        entry("New Year's Day", newYear, n),
        entry("Good Friday", addDays(easter, -2), n),
        entry("Easter Monday", addDays(easter, 1), n),
        entry("Early May bank holiday", nthWeekday(y, 4, 1, 1), n),
        entry("Spring bank holiday", nthWeekday(y, 4, 1, -1), n),
        entry("Summer bank holiday", nthWeekday(y, 7, 1, -1), n),
        entry("Christmas Day", christmas, n),
        entry("Boxing Day", boxing, n)
    ];
}

const HOLIDAY_REGIONS = {
    US: { label: "US holidays", build: buildUs },
    CA: { label: "Canada holidays", build: buildCa },
    GB: { label: "UK holidays", build: buildGb }
};

/** "US" | "CA" | "GB" | "none"; anything unknown falls back to US (the original behavior). */
function normalizeHolidayRegion(raw) {
    const v = String(raw ?? "")
        .trim()
        .toUpperCase();
    if (v === "NONE") return "none";
    return HOLIDAY_REGIONS[v] ? v : "US";
}

function buildHolidayDefs(region, year) {
    const r = HOLIDAY_REGIONS[normalizeHolidayRegion(region)];
    return r ? r.build(year) : [];
}

module.exports = { HOLIDAY_REGIONS, normalizeHolidayRegion, buildHolidayDefs, easterSunday };
