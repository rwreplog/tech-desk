/** Time maths for the day timeline; all times are minutes since midnight. No DOM, so tests can import it. */
export const DAY = 1440;
export const SNAP = 15;

export const snap = (min) => Math.round(min / SNAP) * SNAP;

/** "9:30 AM" */
export function clock(min) {
    const h = Math.floor(min / 60) % 24;
    return `${h % 12 || 12}:${String(min % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "1h 30m" */
export function duration(min) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return [h ? `${h}h` : "", m ? `${m}m` : ""].filter(Boolean).join(" ") || "0m";
}

/** Sorted, merged copies of [{ start, end }]. */
export function mergeSpans(spans) {
    const out = [];
    for (const s of [...spans].filter((x) => x.end > x.start).sort((a, b) => a.start - b.start)) {
        const last = out[out.length - 1];
        if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
        else out.push({ start: s.start, end: s.end });
    }
    return out;
}

/** Free stretches between `from` and `to` of at least `min` minutes. */
export function freeGaps(busy, from, to, min = SNAP) {
    const gaps = [];
    let at = from;
    for (const b of mergeSpans(busy)) {
        if (b.start >= to) break;
        if (b.start - at >= min) gaps.push({ start: at, end: b.start });
        at = Math.max(at, b.end);
    }
    if (to - at >= min) gaps.push({ start: at, end: to });
    return gaps;
}

/**
 * Where a card of `minutes` dropped at `start` goes: moved past anything already there and shortened to
 * fit the gap (never under SNAP). Null when nothing is free until midnight.
 */
export function fitSlot(start, minutes, busy) {
    const gap = freeGaps(busy, Math.max(0, start), DAY, SNAP)[0];
    return gap ? { start: gap.start, minutes: Math.min(minutes, gap.end - gap.start) } : null;
}

/** Side-by-side columns for overlapping items: sets `lane` and `lanes` on each. */
export function layoutLanes(items) {
    const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
    let group = [];
    let groupEnd = -1;
    const close = () => {
        const lanes = Math.max(0, ...group.map((i) => i.lane + 1));
        group.forEach((i) => (i.lanes = lanes));
        group = [];
    };
    for (const item of sorted) {
        if (item.start >= groupEnd) close();
        const taken = new Set(group.filter((i) => i.end > item.start).map((i) => i.lane));
        item.lane = 0;
        while (taken.has(item.lane)) item.lane++;
        group.push(item);
        groupEnd = Math.max(group.length === 1 ? -1 : groupEnd, item.end);
    }
    close();
    return sorted;
}
