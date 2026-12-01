/** Habits sheet and weekday streak math. */
const {
    loadWorkbook,
    saveWorkbook,
    getSheet,
    setSheet,
    nextId
} = require('./workbook');

function todayYmdLocal() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function addDaysYmd(ymd, delta) {
    const p = String(ymd || "").split("-");
    if (p.length !== 3) return "";
    const dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    if (Number.isNaN(dt.getTime())) return "";
    dt.setDate(dt.getDate() + delta);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/** Local calendar: Sat/Sun are non-habit days. */
function isWeekendYmd(ymd) {
    const p = String(ymd || "").split("-");
    if (p.length !== 3) return false;
    const dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    if (Number.isNaN(dt.getTime())) return false;
    const day = dt.getDay();
    return day === 0 || day === 6;
}

/** Last `count` weekdays on or before `fromYmd` (oldest → newest). */
function lastWeekdayYmds(fromYmd, count) {
    const n = Math.max(0, Number(count) || 0);
    const out = [];
    let cursor = fromYmd;
    let guard = 0;
    while (out.length < n && cursor && guard < 400) {
        if (!isWeekendYmd(cursor)) out.unshift(cursor);
        cursor = addDaysYmd(cursor, -1);
        guard += 1;
    }
    return out;
}

/** Streak of consecutive weekdays checked; weekends are skipped (do not break or count). */
function habitStreakFromDates(dateSet, fromYmd) {
    let streak = 0;
    let cursor = fromYmd;
    let guard = 0;
    while (cursor && guard < 400) {
        guard += 1;
        if (isWeekendYmd(cursor)) {
            cursor = addDaysYmd(cursor, -1);
            continue;
        }
        if (!dateSet.has(cursor)) break;
        streak += 1;
        cursor = addDaysYmd(cursor, -1);
    }
    return streak;
}

const habitOps = {
    getAll() {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Habits");
        return [...rows]
            .filter((r) => r.Active === undefined || r.Active === 1 || r.Active === "1" || r.Active === true)
            .sort((a, b) => {
                const sa = Number(a.SortOrder);
                const sb = Number(b.SortOrder);
                if (Number.isFinite(sa) && Number.isFinite(sb) && sa !== sb) return sa - sb;
                return Number(a.ID) - Number(b.ID);
            });
    },
    getAllIncludingInactive() {
        const wb = loadWorkbook();
        return [...getSheet(wb, "Habits")].sort((a, b) => Number(a.ID) - Number(b.ID));
    },
    create({ title }) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Habits");
        const id = nextId(rows);
        const now = new Date().toISOString();
        const maxSo = rows.reduce((m, r) => Math.max(m, Number(r.SortOrder) || 0), -1);
        rows.push({
            ID: id,
            Title: String(title || "").trim() || "New habit",
            Active: 1,
            SortOrder: maxSo + 1,
            CreatedAt: now
        });
        setSheet(wb, "Habits", rows);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    update({ id, title, active }) {
        const nid = parseInt(String(id), 10);
        if (!Number.isFinite(nid)) return null;
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Habits");
        const idx = rows.findIndex((r) => Number(r.ID) === nid);
        if (idx === -1) return null;
        if (title !== undefined) rows[idx].Title = String(title || "").trim() || "Untitled habit";
        if (active !== undefined) rows[idx].Active = active ? 1 : 0;
        setSheet(wb, "Habits", rows);
        saveWorkbook(wb);
        return rows[idx];
    },
    delete(id) {
        const nid = parseInt(String(id), 10);
        if (!Number.isFinite(nid)) return { changes: 0 };
        const wb = loadWorkbook();
        const habits = getSheet(wb, "Habits");
        const nextHabits = habits.filter((r) => Number(r.ID) !== nid);
        if (nextHabits.length === habits.length) return { changes: 0 };
        const logs = getSheet(wb, "HabitLogs").filter((r) => Number(r.HabitId) !== nid);
        setSheet(wb, "Habits", nextHabits);
        setSheet(wb, "HabitLogs", logs);
        saveWorkbook(wb);
        return { changes: 1 };
    },
    /** Last `days` weekdays inclusive of today (Sat/Sun omitted). Streaks skip weekends. */
    getDashboard(days = 14) {
        const n = Math.min(60, Math.max(7, Number(days) || 14));
        const today = todayYmdLocal();
        const dayKeys = lastWeekdayYmds(today, n);
        const start = dayKeys[0] || today;
        const habits = this.getAll();
        const wb = loadWorkbook();
        const logs = getSheet(wb, "HabitLogs").filter((r) => {
            const d = String(r.Date || "");
            return d >= start && d <= today;
        });
        const byHabit = new Map();
        for (const log of logs) {
            const hid = Number(log.HabitId);
            if (!byHabit.has(hid)) byHabit.set(hid, new Set());
            byHabit.get(hid).add(String(log.Date));
        }
        return {
            today,
            days: dayKeys,
            weekdaysOnly: true,
            habits: habits.map((h) => {
                const id = Number(h.ID);
                const dates = byHabit.get(id) || new Set();
                return {
                    id,
                    title: h.Title || "Untitled",
                    streak: habitStreakFromDates(dates, today),
                    checked: dayKeys.map((d) => dates.has(d))
                };
            })
        };
    },
    toggle(habitId, dateYmd) {
        const hid = parseInt(String(habitId), 10);
        const day = String(dateYmd || "").trim();
        if (!Number.isFinite(hid) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
        if (isWeekendYmd(day)) return { error: "Weekends are skipped for habits", done: false, date: day, habitId: hid };
        const wb = loadWorkbook();
        const habits = getSheet(wb, "Habits");
        if (!habits.some((r) => Number(r.ID) === hid)) return null;
        const logs = getSheet(wb, "HabitLogs");
        const idx = logs.findIndex((r) => Number(r.HabitId) === hid && String(r.Date) === day);
        let done;
        if (idx >= 0) {
            logs.splice(idx, 1);
            done = false;
        } else {
            logs.push({ ID: nextId(logs), HabitId: hid, Date: day });
            done = true;
        }
        setSheet(wb, "HabitLogs", logs);
        saveWorkbook(wb);
        return { done, date: day, habitId: hid };
    }
};

module.exports = {
    habitOps
};
