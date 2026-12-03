/**
 * Quick capture shorthand: "Fix login bug tomorrow !high #backend @doing"
 *   → { title: "Fix login bug", dueDate: "2026-12-03", priority: "High", labels: ["Backend"], status: "Doing" }
 *
 * - Priority: !high / !h / !! / !urgent, !low / !l, !medium / !med / !m
 * - Labels:   #name (matched to existing labels ignoring case; new names are kept as typed)
 * - Column:   @name (a column key or label, ignoring case, spaces and dashes)
 * - Due date: today, tomorrow, mon…sun, next week, next fri, in 3 days, 3d, 2w, eow,
 *             dec 5 / 5 dec (next one if passed), 12/5, 12/5/2027, 2026-12-05
 *   A date is only taken at the end of the text or after "due", "by" or "on", so a title like
 *   "Plan monday standup" stays a title.
 *
 * Pure (no DOM), so the browser and the tests share it.
 */

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december"
];

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** "fri", "friday", "thurs" → 5/4…; -1 if not a weekday (3+ letters, a prefix of the name). */
function weekdayIndex(word) {
    const w = word.toLowerCase();
    if (w.length < 3) return -1;
    return WEEKDAYS.findIndex((d) => d.startsWith(w));
}

function monthIndex(word) {
    const w = word.toLowerCase().replace(/\.$/, "");
    if (w.length < 3) return -1;
    return MONTHS.findIndex((m) => m.startsWith(w));
}

/** Next date with that weekday (today counts). */
function nextWeekday(now, idx) {
    const diff = (idx - now.getDay() + 7) % 7;
    return addDays(now, diff);
}

function validDate(y, m, d) {
    const dt = new Date(y, m, d);
    return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d ? dt : null;
}

/** Month + day without a year: this year, or next year if that day has passed. */
function upcoming(now, m, d) {
    const dt = validDate(now.getFullYear(), m, d);
    if (!dt) return null;
    return dt < now ? validDate(now.getFullYear() + 1, m, d) : dt;
}

/**
 * Date phrases, longest first. Each: [regex source (whole phrase), (match, now) => Date|null].
 * Matched case-insensitively against the end of the text (or after due/by/on).
 */
const DATE_PATTERNS = [
    [String.raw`(\d{4})-(\d{1,2})-(\d{1,2})`, (m) => validDate(+m[1], +m[2] - 1, +m[3])],
    [String.raw`(\d{1,2})\/(\d{1,2})\/(\d{2,4})`, (m) => validDate(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2])],
    [String.raw`(\d{1,2})\/(\d{1,2})`, (m, now) => upcoming(now, +m[1] - 1, +m[2])],
    [
        String.raw`([a-z]{3,9}\.?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?`,
        (m, now) => {
            const mo = monthIndex(m[1]);
            if (mo < 0) return null;
            return m[3] ? validDate(+m[3], mo, +m[2]) : upcoming(now, mo, +m[2]);
        }
    ],
    [
        String.raw`(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9}\.?)(?:\s+(\d{4}))?`,
        (m, now) => {
            const mo = monthIndex(m[2]);
            if (mo < 0) return null;
            return m[3] ? validDate(+m[3], mo, +m[1]) : upcoming(now, mo, +m[1]);
        }
    ],
    [String.raw`in\s+(\d{1,3})\s+(day|days|week|weeks)`, (m, now) => addDays(now, +m[1] * (m[2].startsWith("week") ? 7 : 1))],
    [String.raw`(\d{1,3})(d|w)`, (m, now) => addDays(now, +m[1] * (m[2].toLowerCase() === "w" ? 7 : 1))],
    // "next week" = next Monday; "next fri" = the Friday of next week (Mon–Sun)
    [String.raw`next\s+week`, (m, now) => nextWeekday(addDays(now, 1), 1)],
    [
        String.raw`next\s+([a-z]{3,9})`,
        (m, now) => {
            const idx = weekdayIndex(m[1]);
            if (idx < 0) return null;
            const nextMonday = nextWeekday(addDays(now, 1), 1);
            return addDays(nextMonday, (idx + 6) % 7);
        }
    ],
    [String.raw`(?:eow|end\s+of\s+(?:the\s+)?week)`, (m, now) => nextWeekday(now, 5)],
    [String.raw`(?:today|tod)`, (m, now) => now],
    [String.raw`(?:tomorrow|tmrw|tmr)`, (m, now) => addDays(now, 1)],
    [
        String.raw`([a-z]{3,9})`,
        (m, now) => {
            const idx = weekdayIndex(m[1]);
            return idx < 0 ? null : nextWeekday(now, idx);
        }
    ]
];

const PRIORITY_WORDS = {
    high: "High",
    h: "High",
    hi: "High",
    urgent: "High",
    "!": "High",
    medium: "Medium",
    med: "Medium",
    m: "Medium",
    low: "Low",
    l: "Low",
    lo: "Low"
};

const squash = (s) =>
    String(s)
        .toLowerCase()
        .replace(/[\s_-]+/g, "");

/**
 * @param {string} text
 * @param {{ now?: Date, labels?: string[], columns?: { key: string, label: string }[] }} [opts]
 */
export function parseQuickCapture(text, { now = new Date(), labels = [], columns = [] } = {}) {
    const today = startOfDay(now);
    let rest = ` ${String(text || "")} `;
    const out = { title: "", priority: null, dueDate: null, labels: [], status: null, tokens: [] };

    // !priority
    rest = rest.replace(/\s!(!|high|hi|h|urgent|medium|med|m|low|lo|l)(?=\s)/gi, (all, word) => {
        const p = PRIORITY_WORDS[word.toLowerCase()];
        if (!p) return all;
        out.priority = p;
        out.tokens.push({ type: "priority", value: p });
        return " ";
    });

    // #label
    rest = rest.replace(/\s#([\p{L}\p{N}][\p{L}\p{N}_-]*)(?=\s)/gu, (all, name) => {
        const known = labels.find((l) => l.toLowerCase() === name.toLowerCase());
        const value = known || name;
        if (!out.labels.some((l) => l.toLowerCase() === value.toLowerCase())) {
            out.labels.push(value);
            out.tokens.push({ type: "label", value });
        }
        return " ";
    });

    // @column
    rest = rest.replace(/\s@([\p{L}\p{N}][\p{L}\p{N}_-]*)(?=\s)/gu, (all, name) => {
        const col = columns.find((c) => squash(c.key) === squash(name) || squash(c.label) === squash(name));
        if (!col) return all;
        out.status = col.key;
        out.tokens.push({ type: "status", value: col.key, display: col.label });
        return " ";
    });

    // Due date: after due/by/on anywhere, else at the very end
    for (const [src, toDate] of DATE_PATTERNS) {
        const prefixed = new RegExp(String.raw`\s(?:due|by|on)\s+(?:${src})(?=\s)`, "i");
        const trailing = new RegExp(String.raw`\s(?:${src})\s*$`, "i");
        for (const re of [prefixed, trailing]) {
            const m = re.exec(rest);
            if (!m) continue;
            const inner = new RegExp(`^(?:${src})$`, "i").exec(m[0].trim().replace(/^(?:due|by|on)\s+/i, ""));
            const d = inner && toDate(inner, today);
            if (!d) continue;
            out.dueDate = ymd(d);
            out.tokens.push({ type: "due", value: out.dueDate });
            rest = rest.slice(0, m.index) + " " + rest.slice(m.index + m[0].length);
            break;
        }
        if (out.dueDate) break;
    }

    out.title = rest.replace(/\s+/g, " ").trim();
    return out;
}
