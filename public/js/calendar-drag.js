/**
 * Calendar drag gestures (mouse / pen; touch keeps scrolling):
 *  - drag across days → open the Add form with that date range
 *  - drag an event's start or end edge → change its dates
 *  - drag an event's middle → move it (same length)
 * A plain click still opens the day / event as before.
 */
const DAY = 86400000;

function toUtc(ymd) {
    const [y, m, d] = ymd.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
}
function fromUtc(ms) {
    return new Date(ms).toISOString().slice(0, 10);
}
const addDays = (ymd, n) => fromUtc(toUtc(ymd) + n * DAY);
const diffDays = (a, b) => Math.round((toUtc(b) - toUtc(a)) / DAY);
const minYmd = (a, b) => (a <= b ? a : b);
const maxYmd = (a, b) => (a >= b ? a : b);

/** The date of the day cell under the pointer (null over padding days or outside the grid). */
function dateAt(host, x, y) {
    for (const week of host.querySelectorAll(".calendar-week")) {
        const r = week.getBoundingClientRect();
        if (y < r.top || y > r.bottom || x < r.left || x > r.right) continue;
        const cells = week.querySelectorAll(".calendar-week-head > .calendar-day");
        const col = Math.max(0, Math.min(6, Math.floor(((x - r.left) / r.width) * 7)));
        return cells[col]?.dataset.date || null;
    }
    return null;
}

function clearOverlay(host) {
    host.querySelectorAll(".calendar-drag-range").forEach((el) => el.remove());
}

/** Shades start…end across the weeks it touches. */
function drawOverlay(host, start, end) {
    clearOverlay(host);
    for (const week of host.querySelectorAll(".calendar-week")) {
        const cells = [...week.querySelectorAll(".calendar-week-head > .calendar-day")];
        const cols = cells
            .map((c, i) => (c.dataset.date && c.dataset.date >= start && c.dataset.date <= end ? i : -1))
            .filter((i) => i >= 0);
        if (!cols.length) continue;
        const el = document.createElement("div");
        el.className = "calendar-drag-range";
        el.style.left = `${(cols[0] / 7) * 100}%`;
        el.style.width = `${((cols[cols.length - 1] - cols[0] + 1) / 7) * 100}%`;
        week.appendChild(el);
    }
}

/**
 * @param {{ host: HTMLElement, findEvent: (id:number)=>any, onRange: (start:string,end:string)=>void, onChanged: ()=>Promise<void>|void, toast: (msg:string,type?:string)=>void }} opts
 */
export function initCalendarDrag({ host, findEvent, onRange, onChanged, toast }) {
    if (!host || host.dataset.dragWired) return;
    host.dataset.dragWired = "1";
    let g = null; // active gesture
    let suppressClick = false;

    // A drag that ended over a day/bar mustn't also count as a click on it
    window.addEventListener(
        "click",
        (e) => {
            if (!suppressClick) return;
            suppressClick = false;
            e.preventDefault();
            e.stopPropagation();
        },
        true
    );

    host.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.pointerType === "touch") return;
        const at = dateAt(host, e.clientX, e.clientY);
        const bar = e.target.closest(".calendar-span-bar[data-edit-id]");
        if (bar) {
            const ev = findEvent(Number(bar.dataset.editId));
            if (!ev || !at) return;
            const r = bar.getBoundingClientRect();
            const end = ev.endDate || ev.startDate;
            let mode = "move";
            if (e.clientX - r.left < 8 && bar.classList.contains("calendar-span-bar--cap-start")) mode = "start";
            else if (r.right - e.clientX < 8 && bar.classList.contains("calendar-span-bar--cap-end")) mode = "end";
            g = { mode, ev, anchor: at, start: ev.startDate, end, range: [ev.startDate, end], active: false };
        } else if (at && e.target.closest(".calendar-week")) {
            g = { mode: "create", anchor: at, range: [at, at], active: false };
        } else {
            return;
        }
        g.x = e.clientX;
    });

    window.addEventListener("pointermove", (e) => {
        if (!g) return;
        const at = dateAt(host, e.clientX, e.clientY);
        if (!g.active) {
            const moved = Math.abs(e.clientX - g.x) > 4;
            if (!(at && at !== g.anchor) && !((g.mode === "start" || g.mode === "end") && moved)) return;
            g.active = true;
            host.classList.add("calendar-grid-host--dragging");
            document.getSelection()?.removeAllRanges();
        }
        if (!at) return;
        if (g.mode === "create") g.range = [minYmd(g.anchor, at), maxYmd(g.anchor, at)];
        else if (g.mode === "start") g.range = [minYmd(at, g.end), g.end];
        else if (g.mode === "end") g.range = [g.start, maxYmd(at, g.start)];
        else {
            const delta = diffDays(g.anchor, at);
            g.range = [addDays(g.start, delta), addDays(g.end, delta)];
        }
        drawOverlay(host, g.range[0], g.range[1]);
    });

    const finish = async () => {
        const done = g;
        g = null;
        host.classList.remove("calendar-grid-host--dragging");
        clearOverlay(host);
        if (!done?.active) return;
        suppressClick = true;
        setTimeout(() => (suppressClick = false), 0);
        const [start, end] = done.range;
        if (done.mode === "create") {
            onRange(start, end);
            return;
        }
        if (start === done.ev.startDate && end === (done.ev.endDate || done.ev.startDate)) return;
        try {
            const res = await fetch("/calendar-events/update", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: done.ev.id, startDate: start, endDate: end })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Could not change the dates");
            toast("Dates updated", "success");
            await onChanged();
        } catch (err) {
            toast(err.message, "error");
        }
    };
    window.addEventListener("pointerup", () => void finish());
    window.addEventListener("pointercancel", () => {
        g = null;
        host.classList.remove("calendar-grid-host--dragging");
        clearOverlay(host);
    });
}
