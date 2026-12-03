/** Calendar events (incl. seeded public holidays) and team presence. */
const { buildHolidayDefs } = require("../lib/holidays");
const { loadStore, saveStore, getRows, setRows, nextId } = require("./store");

function parseCalendarYmd(raw) {
    const s = String(raw || "").trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return s;
}

function normalizeCalendarEventType(raw) {
    const t = String(raw || "event")
        .trim()
        .toLowerCase();
    if (t === "pto" || t === "event" || t === "release" || t === "holiday" || t === "other") return t;
    return "event";
}

const calendarEventOps = {
    getAll() {
        const store = loadStore();
        const rows = getRows(store, "CalendarEvents");
        return [...rows].sort((a, b) => {
            const sa = String(a.StartDate || "");
            const sb = String(b.StartDate || "");
            if (sa !== sb) return sa.localeCompare(sb);
            return String(a.PersonName || a.Title || "").localeCompare(String(b.PersonName || b.Title || ""), undefined, {
                sensitivity: "base"
            });
        });
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    create({ title, personName, eventType, startDate, start, endDate, end, notes }) {
        const startYmd = parseCalendarYmd(startDate != null ? startDate : start);
        let endYmd = parseCalendarYmd(endDate != null ? endDate : end);
        if (!startYmd) return { error: "invalid_start" };
        if (!endYmd) endYmd = startYmd;
        if (endYmd < startYmd) return { error: "invalid_range" };
        const type = normalizeCalendarEventType(eventType);
        const person = String(personName != null ? personName : "")
            .trim()
            .slice(0, 120);
        let titleStr = String(title != null ? title : "")
            .trim()
            .slice(0, 200);
        if (type === "pto" && !person) return { error: "person_required" };
        if (type === "pto" && !titleStr) titleStr = `${person} — PTO`;
        if (!titleStr && type !== "pto") titleStr = "Event";
        const store = loadStore();
        const rows = getRows(store, "CalendarEvents");
        const id = nextId(rows);
        const now = new Date().toISOString();
        const row = {
            ID: id,
            Title: titleStr,
            PersonName: person,
            EventType: type,
            StartDate: startYmd,
            EndDate: endYmd,
            Notes: notes != null ? String(notes).slice(0, 2000) : "",
            CreatedAt: now,
            UpdatedAt: now
        };
        rows.push(row);
        setRows(store, "CalendarEvents", rows);
        saveStore(store);
        return { lastInsertRowid: id, row };
    },
    update({ id, title, personName, eventType, startDate, endDate, notes }) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        const store = loadStore();
        const rows = getRows(store, "CalendarEvents");
        const idx = rows.findIndex((r) => Number(r.ID) === n);
        if (idx === -1) return null;
        const cur = { ...rows[idx] };
        if (title !== undefined) cur.Title = String(title).trim().slice(0, 200);
        if (personName !== undefined) cur.PersonName = String(personName).trim().slice(0, 120);
        if (eventType !== undefined) cur.EventType = normalizeCalendarEventType(eventType);
        if (startDate !== undefined) {
            const s = parseCalendarYmd(startDate);
            if (!s) return { error: "invalid_start" };
            cur.StartDate = s;
        }
        if (endDate !== undefined) {
            const e = parseCalendarYmd(endDate);
            if (!e) return { error: "invalid_end" };
            cur.EndDate = e;
        }
        if (cur.EndDate < cur.StartDate) return { error: "invalid_range" };
        if (cur.EventType === "pto" && !String(cur.PersonName || "").trim()) return { error: "person_required" };
        if (notes !== undefined) cur.Notes = String(notes).slice(0, 2000);
        cur.UpdatedAt = new Date().toISOString();
        rows[idx] = cur;
        setRows(store, "CalendarEvents", rows);
        saveStore(store);
        return cur;
    },
    delete(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return { changes: 0 };
        const store = loadStore();
        const rows = getRows(store, "CalendarEvents");
        const next = rows.filter((r) => Number(r.ID) !== n);
        if (next.length === rows.length) return { changes: 0 };
        setRows(store, "CalendarEvents", next);
        saveStore(store);
        return { changes: 1 };
    },
    /** Active PTO + holidays for morning briefing and /calendar-summary */
    getSummary() {
        const today = parseCalendarYmd(formatCalendarTodayYmd());
        if (!today) {
            return {
                outToday: [],
                returningTomorrow: [],
                holidayToday: null,
                eventsToday: [],
                upcomingPto: [],
                upcomingEvents: []
            };
        }
        const all = this.getAll();
        const pto = all
            .filter((e) => String(e.EventType || "").toLowerCase() === "pto")
            .map((e) => {
                const startDate = parseCalendarYmd(e.StartDate) || String(e.StartDate || "").trim();
                const endDate =
                    parseCalendarYmd(e.EndDate) || parseCalendarYmd(e.StartDate) || String(e.EndDate || e.StartDate || "").trim();
                return { ...e, StartDate: startDate, EndDate: endDate };
            })
            .filter((e) => e.StartDate && e.EndDate);
        const nonPto = all.filter((e) => String(e.EventType || "").toLowerCase() !== "pto");

        const mapEventRow = (e) => ({
            id: Number(e.ID),
            title: String(e.Title || e.PersonName || "").trim(),
            eventType: String(e.EventType || "event").toLowerCase(),
            startDate: e.StartDate,
            endDate: e.EndDate || e.StartDate
        });
        const outToday = pto
            .filter((e) => {
                const end = e.EndDate || e.StartDate;
                return e.StartDate <= today && end >= today;
            })
            .map((e) => ({
                id: Number(e.ID),
                personName: String(e.PersonName || "").trim(),
                startDate: e.StartDate,
                endDate: e.EndDate || e.StartDate,
                notes: e.Notes != null ? String(e.Notes) : ""
            }))
            .sort((a, b) => a.personName.localeCompare(b.personName, undefined, { sensitivity: "base" }));

        const tomorrow = addCalendarDaysYmd(today, 1);
        const upcomingThrough = addCalendarDaysYmd(today, 14);
        const isUpcomingInWindow = (startDate) => startDate > today && startDate <= upcomingThrough;

        /** Inclusive date range: person is out on `ymd` for any PTO row. */
        const personOutOnDate = (personName, ymd) => {
            const key = String(personName || "")
                .trim()
                .toLowerCase();
            if (!key || !ymd) return false;
            return pto.some((e) => {
                if (
                    String(e.PersonName || "")
                        .trim()
                        .toLowerCase() !== key
                ) {
                    return false;
                }
                const end = e.EndDate || e.StartDate;
                return e.StartDate <= ymd && end >= ymd;
            });
        };

        // EndDate is inclusive (still out that day). Back tomorrow = last out day is today,
        // and no other PTO keeps them out tomorrow.
        const returningSeen = new Set();
        const returningTomorrow = pto
            .filter((e) => {
                const end = e.EndDate || e.StartDate;
                if (end !== today) return false;
                const name = String(e.PersonName || "").trim();
                if (!name) return false;
                if (personOutOnDate(name, tomorrow)) return false;
                const key = name.toLowerCase();
                if (returningSeen.has(key)) return false;
                returningSeen.add(key);
                return true;
            })
            .map((e) => ({
                id: Number(e.ID),
                personName: String(e.PersonName || "").trim()
            }))
            .sort((a, b) => a.personName.localeCompare(b.personName, undefined, { sensitivity: "base" }));

        const holidayRow = all.find((e) => {
            if (String(e.EventType || "").toLowerCase() !== "holiday") return false;
            const end = e.EndDate || e.StartDate;
            return e.StartDate <= today && end >= today;
        });
        const holidayToday = holidayRow
            ? { title: String(holidayRow.Title || "Holiday").trim(), startDate: holidayRow.StartDate }
            : null;

        const eventsToday = nonPto
            .filter((e) => {
                const type = String(e.EventType || "").toLowerCase();
                if (type === "holiday") return false;
                const end = e.EndDate || e.StartDate;
                return e.StartDate <= today && end >= today;
            })
            .map(mapEventRow)
            .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));

        const upcomingPto = pto
            .filter((e) => isUpcomingInWindow(e.StartDate))
            .sort(
                (a, b) =>
                    a.StartDate.localeCompare(b.StartDate) ||
                    a.PersonName.localeCompare(b.PersonName, undefined, { sensitivity: "base" })
            )
            .map((e) => ({
                id: Number(e.ID),
                personName: String(e.PersonName || "").trim(),
                startDate: e.StartDate,
                endDate: e.EndDate || e.StartDate
            }));

        const upcomingEvents = nonPto
            .filter((e) => isUpcomingInWindow(e.StartDate))
            .map(mapEventRow)
            .sort(
                (a, b) =>
                    a.startDate.localeCompare(b.startDate) || a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
            );

        return { outToday, returningTomorrow, holidayToday, eventsToday, upcomingPto, upcomingEvents };
    },
    seedHolidays(year, region) {
        const y = Number(year);
        if (!Number.isFinite(y) || y < 1970 || y > 2100) return { error: "invalid_year" };
        const defs = buildHolidayDefs(region, y);
        const existing = this.getAll();
        const seen = new Set(
            existing
                .filter((e) => String(e.EventType || "").toLowerCase() === "holiday")
                .map(
                    (e) =>
                        `${String(e.Title || "")
                            .trim()
                            .toLowerCase()}|${e.StartDate}`
                )
        );
        let added = 0;
        let skipped = 0;
        for (const def of defs) {
            const key = `${def.title.toLowerCase()}|${def.startDate}`;
            if (seen.has(key)) {
                skipped++;
                continue;
            }
            const result = this.create({
                title: def.title,
                eventType: "holiday",
                startDate: def.startDate,
                endDate: def.endDate,
                notes: def.notes || ""
            });
            if (!result?.error) {
                added++;
                seen.add(key);
            }
        }
        return { added, skipped, year: y };
    }
};

function formatCalendarTodayYmd() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function addCalendarDaysYmd(ymd, days) {
    const p = parseCalendarYmd(ymd);
    if (!p) return ymd;
    const [y, mo, d] = p.split("-").map(Number);
    const dt = new Date(y, mo - 1, d + days);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

const calendarTeamOps = {
    getAll() {
        const store = loadStore();
        const rows = getRows(store, "CalendarTeam");
        return [...rows].sort((a, b) => {
            const sa = Number(a.SortOrder);
            const sb = Number(b.SortOrder);
            if (Number.isFinite(sa) && Number.isFinite(sb) && sa !== sb) return sa - sb;
            return String(a.Name || "").localeCompare(String(b.Name || ""), undefined, { sensitivity: "base" });
        });
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    create({ name, role, notes, birthday }) {
        const n = String(name || "")
            .trim()
            .slice(0, 120);
        if (!n) return { error: "name_required" };
        const store = loadStore();
        const rows = getRows(store, "CalendarTeam");
        if (
            rows.some(
                (r) =>
                    String(r.Name || "")
                        .trim()
                        .toLowerCase() === n.toLowerCase()
            )
        ) {
            return { error: "duplicate" };
        }
        const id = nextId(rows);
        const sortOrder = rows.length;
        const now = new Date().toISOString();
        const bday = normalizeOptionalYmd(birthday);
        rows.push({
            ID: id,
            Name: n,
            Role: String(role || "")
                .trim()
                .slice(0, 120),
            Notes: notes != null ? String(notes).slice(0, 2000) : "",
            Birthday: bday,
            SortOrder: sortOrder,
            CreatedAt: now
        });
        setRows(store, "CalendarTeam", rows);
        saveStore(store);
        return { lastInsertRowid: id };
    },
    update({ id, name, role, notes, birthday }) {
        const nid = parseInt(String(id), 10);
        if (!Number.isFinite(nid)) return null;
        const store = loadStore();
        const rows = getRows(store, "CalendarTeam");
        const idx = rows.findIndex((r) => Number(r.ID) === nid);
        if (idx === -1) return null;
        if (name !== undefined) {
            const n = String(name || "")
                .trim()
                .slice(0, 120);
            if (!n) return { error: "name_required" };
            if (
                rows.some(
                    (r, i) =>
                        i !== idx &&
                        String(r.Name || "")
                            .trim()
                            .toLowerCase() === n.toLowerCase()
                )
            ) {
                return { error: "duplicate" };
            }
            rows[idx].Name = n;
        }
        if (role !== undefined)
            rows[idx].Role = String(role || "")
                .trim()
                .slice(0, 120);
        if (notes !== undefined) rows[idx].Notes = notes != null ? String(notes).slice(0, 2000) : "";
        if (birthday !== undefined) rows[idx].Birthday = normalizeOptionalYmd(birthday);
        setRows(store, "CalendarTeam", rows);
        saveStore(store);
        return rows[idx];
    },
    delete(id) {
        const nid = parseInt(String(id), 10);
        if (!Number.isFinite(nid)) return { changes: 0 };
        const store = loadStore();
        const rows = getRows(store, "CalendarTeam");
        const next = rows.filter((r) => Number(r.ID) !== nid);
        if (next.length === rows.length) return { changes: 0 };
        next.forEach((r, i) => {
            r.SortOrder = i;
        });
        setRows(store, "CalendarTeam", next);
        saveStore(store);
        return { changes: 1 };
    }
};

function normalizeOptionalYmd(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
    return s;
}

module.exports = {
    calendarEventOps,
    calendarTeamOps
};
