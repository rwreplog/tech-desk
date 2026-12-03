/**
 * Read-only calendar subscriptions (.ics URLs from Outlook, Google, etc.), set in Settings → Calendar feeds.
 * Feeds are fetched on demand and cached in memory for CACHE_MS; recurring meetings are expanded with ical.js.
 */
const ICAL = require("ical.js");
const { profileOps } = require("../db");
const { getAppTimeZone, zonedDateString } = require("./time-zone");

const MAX_FEEDS = 5;
const CACHE_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15000;
const MAX_FEED_BYTES = 10 * 1024 * 1024;
const MAX_OCCURRENCES_PER_EVENT = 1000;

/** @type {Map<string, { at: number, text: string }>} */
const cache = new Map();

/** "webcal://" is how Outlook/Apple hand out subscribe links; it's plain HTTPS underneath. */
function normalizeFeedUrl(raw) {
    let s = String(raw || "").trim();
    if (!s) return null;
    if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:\/\//i, "https://");
    let u;
    try {
        u = new URL(s);
    } catch {
        return null;
    }
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString();
}

/** Accepts the stored JSON string or an array; returns [{ name, url }] (max MAX_FEEDS, valid URLs only). */
function normalizeFeeds(raw) {
    let list = raw;
    if (typeof raw === "string") {
        try {
            list = raw.trim() ? JSON.parse(raw) : [];
        } catch {
            list = [];
        }
    }
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const f of list) {
        const url = normalizeFeedUrl(f && f.url);
        if (!url || out.some((o) => o.url === url)) continue;
        const name =
            String((f && f.name) || "")
                .trim()
                .slice(0, 60) || new URL(url).hostname;
        out.push({ name, url });
        if (out.length >= MAX_FEEDS) break;
    }
    return out;
}

function getFeeds() {
    return normalizeFeeds(profileOps.get().CalendarFeeds);
}

async function fetchFeedText(url, { force = false } = {}) {
    const hit = cache.get(url);
    if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.text;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
        const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "text/calendar, */*" }, redirect: "follow" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const len = Number(res.headers.get("content-length") || 0);
        if (len > MAX_FEED_BYTES) throw new Error("feed is too large");
        const text = await res.text();
        if (text.length > MAX_FEED_BYTES) throw new Error("feed is too large");
        if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("not an iCalendar (.ics) feed");
        cache.set(url, { at: Date.now(), text });
        return text;
    } catch (e) {
        if (e.name === "AbortError") throw new Error("timed out");
        throw e;
    } finally {
        clearTimeout(t);
    }
}

function timeLabel(d, timeZone) {
    return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
}

const MAX_ATTENDEES = 40;

/** Display name of an ATTENDEE / ORGANIZER property: its CN, else the address without "mailto:". */
function personName(prop) {
    const cn = String(prop.getParameter("cn") || "")
        .trim()
        .replace(/^["']+|["']+$/g, "");
    return (
        cn ||
        String(prop.getFirstValue() || "")
            .replace(/^mailto:/i, "")
            .trim()
    );
}

/** Everyone invited, organizer first; rooms, equipment and people who declined are left out. */
function attendeeNames(component) {
    const names = [];
    const organizer = component.getFirstProperty("organizer");
    if (organizer) names.push(personName(organizer));
    for (const a of component.getAllProperties("attendee")) {
        if (/^(ROOM|RESOURCE)$/i.test(String(a.getParameter("cutype") || ""))) continue;
        if (/^DECLINED$/i.test(String(a.getParameter("partstat") || ""))) continue;
        names.push(personName(a));
    }
    return [...new Set(names.filter(Boolean))].slice(0, MAX_ATTENDEES);
}

/**
 * Expands one .ics document into occurrences overlapping [rangeStart, rangeEnd) (Dates).
 * Timed events carry ISO start/end plus a local `date` (YYYY-MM-DD in the desk's zone); all-day ones only dates.
 * `noteKey` names the occurrence and stays the same when the meeting is moved (meeting notes are filed under it).
 */
function expandIcs(text, rangeStart, rangeEnd, { feedName = "", timeZone = getAppTimeZone() } = {}) {
    const comp = new ICAL.Component(ICAL.parse(text));
    for (const tz of comp.getAllSubcomponents("vtimezone")) {
        try {
            ICAL.TimezoneService.register(tz);
        } catch {
            /* malformed zone: times fall back to UTC/floating */
        }
    }
    const vevents = comp.getAllSubcomponents("vevent");
    const masters = new Map();
    const exceptions = [];
    for (const ve of vevents) {
        const ev = new ICAL.Event(ve);
        if (ev.isRecurrenceException()) exceptions.push(ev);
        else masters.set(ev.uid, ev);
    }
    for (const ex of exceptions) {
        const master = masters.get(ex.uid);
        if (master) master.relateException(ex);
        else masters.set(`${ex.uid}#${ex.recurrenceId}`, ex);
    }

    const out = [];
    const push = (ev, start, end, recurrenceId = ev.recurrenceId) => {
        const status = String(ev.component.getFirstPropertyValue("status") || "").toUpperCase();
        if (status === "CANCELLED") return;
        const allDay = start.isDate;
        const s = start.toJSDate();
        const e = end ? end.toJSDate() : s;
        if (e <= rangeStart && !(allDay && +e === +s && s >= rangeStart)) return;
        if (s >= rangeEnd) return;
        const title = String(ev.summary || "").trim() || "(No title)";
        const base = { feed: feedName, title, location: String(ev.location || "").trim(), allDay };
        base.uid = String(ev.uid || "");
        base.noteKey = recurrenceId ? `${base.uid}|${recurrenceId.toString()}` : base.uid;
        base.attendees = attendeeNames(ev.component);
        if (allDay) {
            const startDate = start.toString().slice(0, 10);
            // DTEND of an all-day event is exclusive.
            const endDate = end ? end.clone() : start.clone();
            if (end && end.compare(start) > 0) endDate.adjust(-1, 0, 0, 0);
            out.push({ ...base, id: `${ev.uid}|${startDate}`, date: startDate, endDate: endDate.toString().slice(0, 10) });
        } else {
            out.push({
                ...base,
                id: `${ev.uid}|${s.toISOString()}`,
                start: s.toISOString(),
                end: e.toISOString(),
                date: zonedDateString(s, timeZone),
                time: `${timeLabel(s, timeZone)}–${timeLabel(e, timeZone)}`
            });
        }
    };

    for (const ev of masters.values()) {
        if (!ev.startDate) continue;
        if (!ev.isRecurring()) {
            push(ev, ev.startDate, ev.endDate);
            continue;
        }
        const it = ev.iterator();
        let next;
        let n = 0;
        while ((next = it.next()) && n++ < MAX_OCCURRENCES_PER_EVENT) {
            if (next.toJSDate() >= rangeEnd) break;
            const occ = ev.getOccurrenceDetails(next);
            push(occ.item, occ.startDate, occ.endDate, next);
        }
    }
    out.sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date));
    return out;
}

/** All feeds' events in [rangeStart, rangeEnd). Per-feed failures are reported, not thrown. */
async function getFeedEvents(rangeStart, rangeEnd, { force = false } = {}) {
    const feeds = getFeeds();
    const timeZone = getAppTimeZone();
    const results = await Promise.all(
        feeds.map(async (f) => {
            try {
                const text = await fetchFeedText(f.url, { force });
                return { events: expandIcs(text, rangeStart, rangeEnd, { feedName: f.name, timeZone }) };
            } catch (e) {
                return { error: { feed: f.name, error: e.message || String(e) } };
            }
        })
    );
    const events = results.flatMap((r) => r.events || []);
    events.sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date));
    return { events, errors: results.map((r) => r.error).filter(Boolean), feedCount: feeds.length };
}

module.exports = { normalizeFeeds, normalizeFeedUrl, getFeeds, expandIcs, getFeedEvents, MAX_FEEDS };
