/**
 * Day plan (Review → Today): a timeline of today's meetings with the Today cards placed in the gaps.
 *  - mouse / pen: drag a row from "Planned for today" onto the timeline; drag a block to move it, its bottom edge to resize
 *  - touch / keyboard: the clock button on a row picks the next free gap; a block opens a small form for time and length
 *    (arrow keys move it, Shift+arrows resize it, Delete takes it off)
 */
import { escapeAttr, escapeHtml } from "./labels.js";
import { showToast } from "./ui.js";
import { openCardById } from "./desk-files.js";
import { meetingNoteAttrs } from "./meeting-notes.js";
import { DAY, SNAP, clock, duration, fitSlot, freeGaps, layoutLanes, snap } from "./day-plan-slots.js";

const DEFAULT_MINUTES = 30;
const WORK_START = 8 * 60;
const WORK_END = 18 * 60;
const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240];
const DRAG_THRESHOLD = 5;

/** @type {{ date: string, now: number, meetings: any[], cards: any[] } | null} */
let plan = null;
let loadedAt = 0;
let range = { start: WORK_START, end: WORK_END };
let editingId = null;
let focusId = null; // block to focus again after a re-render
let onChanged = async () => {};

const $ = (id) => document.getElementById(id);
const nowMinutes = () => plan.now + Math.floor((Date.now() - loadedAt) / 60000);
const cardById = (id) => plan?.cards.find((c) => c.id === Number(id));
const slotEnd = (slot) => slot.start + slot.minutes;

/** "9:30 AM · 45m" */
export function slotLabel(slot) {
    return `${clock(slot.start)} · ${duration(slot.minutes)}`;
}

/** Clock button on a "Planned for today" row. */
export function scheduleButtonHtml(card) {
    const label = card.slot ? "Change time" : "Add to day plan";
    return `<button type="button" class="day-plan-schedule" data-plan-schedule="${Number(card.id)}" title="${label}" aria-label="${label}: ${escapeAttr(card.title)}"><i data-lucide="${card.slot ? "clock-3" : "calendar-plus"}" class="icon-sm" aria-hidden="true"></i></button>`;
}

/** Times already taken, leaving out card `exceptId`. */
function busySpans(exceptId = null) {
    return [
        ...plan.meetings.map((m) => ({ start: m.start, end: m.end })),
        ...plan.cards.filter((c) => c.slot && c.id !== exceptId).map((c) => ({ start: c.slot.start, end: slotEnd(c.slot) }))
    ];
}

// ---- Rendering ----

function place(start, end, lane = 0, lanes = 1) {
    const total = range.end - range.start;
    return `top:${((start - range.start) / total) * 100}%;height:${((end - start) / total) * 100}%;--lane:${lane};--lanes:${lanes}`;
}

function blockHtml(item) {
    const style = place(item.start, item.boxEnd, item.lane, item.lanes);
    const short = item.boxEnd - item.start < 45 ? " is-short" : "";
    const time = `${clock(item.start)}–${clock(item.end)}`;
    if (item.meeting) {
        const m = item.meeting;
        return `<button type="button" class="day-plan-block day-plan-block--meeting${short}" style="${style}" ${meetingNoteAttrs(m)} title="${escapeAttr(`${m.title}, ${time}. ${m.noteId ? "Open note" : "Take notes"}`)}">
            <span class="day-plan-block-title">${escapeHtml(m.title)}</span>
            <span class="day-plan-block-time">${time}</span>
            <i data-lucide="${m.noteId ? "file-text" : "file-plus-2"}" class="icon-sm" aria-hidden="true"></i>
        </button>`;
    }
    const c = item.card;
    return `<button type="button" class="day-plan-block day-plan-block--card${c.done ? " is-done" : ""}${short}${c.id === editingId ? " is-editing" : ""}" style="${style}" data-plan-card="${c.id}" title="${escapeAttr(`${c.title}, ${time}`)}">
        <span class="day-plan-block-title">${escapeHtml(c.title)}</span>
        <span class="day-plan-block-time">${time}${c.done ? " · Done" : ""}</span>
        <span class="day-plan-resize" aria-hidden="true"></span>
    </button>`;
}

function render() {
    const timeline = $("dayPlanTimeline");
    if (!timeline || !plan) return;
    const scheduled = plan.cards.filter((c) => c.slot);
    // Very short meetings still get a block tall enough to read and click
    const items = [
        ...plan.meetings.map((m) => ({ start: m.start, end: m.end, meeting: m })),
        ...scheduled.map((c) => ({ start: c.slot.start, end: slotEnd(c.slot), card: c }))
    ].map((i) => ({ ...i, boxEnd: Math.min(DAY, Math.max(i.end, i.start + SNAP)) }));
    range = {
        start: Math.floor(Math.min(WORK_START, ...items.map((i) => i.start)) / 60) * 60,
        end: Math.ceil(Math.max(WORK_END, ...items.map((i) => i.boxEnd)) / 60) * 60
    };
    const lanes = layoutLanes(items.map((i) => ({ start: i.start, end: i.boxEnd, i }))).map((l) => ({
        ...l.i,
        lane: l.lane,
        lanes: l.lanes
    }));

    const hours = [];
    for (let m = range.start; m < range.end; m += 60) {
        hours.push(`<div class="day-plan-hour" style="${place(m, m + 60)}"><span>${clock(m).replace(":00", "")}</span></div>`);
    }
    const gaps = items.length
        ? freeGaps(items, range.start, range.end, 30).map(
              (g) => `<div class="day-plan-gap" style="${place(g.start, g.end)}">${duration(g.end - g.start)} free</div>`
          )
        : [];
    timeline.style.setProperty("--hours", (range.end - range.start) / 60);
    timeline.innerHTML = `<div class="day-plan-hours" aria-hidden="true">${hours.join("")}</div>
        <div class="day-plan-track" id="dayPlanTrack">${gaps.join("")}${lanes.map(blockHtml).join("")}
            <div class="day-plan-now" id="dayPlanNow" aria-hidden="true" hidden></div>
            <div class="day-plan-preview" id="dayPlanPreview" aria-hidden="true" hidden></div>
        </div>`;

    const planned = scheduled.reduce((sum, c) => sum + c.slot.minutes, 0);
    const count = plan.meetings.length;
    $("dayPlanSummary").textContent = [
        count ? `${count} meeting${count === 1 ? "" : "s"}` : "",
        planned ? `${duration(planned)} planned` : ""
    ]
        .filter(Boolean)
        .join(" · ");
    const waiting = plan.cards.some((c) => !c.slot && !c.done);
    $("dayPlanHint").textContent = waiting
        ? "Drag a planned card here, or use the button beside it"
        : plan.cards.length
          ? "Select a card to change its time"
          : "Plan cards for today with the sun button, then place them here";

    placeNow();
    if (typeof lucide !== "undefined") lucide.createIcons({ node: timeline });
    if (focusId != null) {
        timeline.querySelector(`[data-plan-card="${focusId}"]`)?.focus({ preventScroll: true });
        focusId = null;
    }
}

function placeNow() {
    const line = $("dayPlanNow");
    if (!line || !plan) return;
    const now = nowMinutes();
    line.hidden = now < range.start || now >= range.end;
    line.style.top = `${((now - range.start) / (range.end - range.start)) * 100}%`;
}

export async function loadDayPlan() {
    try {
        const res = await fetch("/day-plan", { cache: "no-store" });
        if (!res.ok) throw new Error();
        plan = await res.json();
        loadedAt = Date.now();
        if (editingId != null && !cardById(editingId)?.slot) closeEditor();
        render();
    } catch {
        if (!plan) $("dayPlanHint").textContent = "Could not load the day plan";
    }
}

// ---- Changes ----

async function saveSlot(id, slot) {
    try {
        const res = await fetch("/day-plan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: Number(id), start: slot ? slot.start : null, minutes: slot?.minutes })
        });
        if (!res.ok) throw new Error();
        await onChanged();
        return true;
    } catch {
        showToast("Could not save the day plan", "error");
        return false;
    }
}

function dropSlot(id, start, minutes) {
    return fitSlot(start, minutes, busySpans(Number(id)));
}

/** Clock button: the next gap of at least half an hour from now (any gap if there is none). */
async function scheduleNext(id) {
    const card = cardById(id);
    if (!card) return;
    if (card.slot) return openEditor(card.id);
    const from = Math.max(WORK_START, Math.ceil(nowMinutes() / SNAP) * SNAP);
    const gap = freeGaps(busySpans(), from, DAY, DEFAULT_MINUTES)[0] || freeGaps(busySpans(), from, DAY, SNAP)[0];
    if (!gap) {
        showToast("Nothing is free for the rest of today", "info");
        return;
    }
    const slot = { start: gap.start, minutes: Math.min(DEFAULT_MINUTES, gap.end - gap.start) };
    if (await saveSlot(id, slot)) showToast(`Planned for ${clock(slot.start)}`, "success");
}

// ---- Form for one block ----

const toInput = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

function openEditor(id) {
    const card = cardById(id);
    const form = $("dayPlanEditor");
    if (!card?.slot || !form) return;
    editingId = card.id;
    const lengths = [...new Set([...LENGTHS, card.slot.minutes])].sort((a, b) => a - b);
    form.setAttribute("aria-label", `Time for ${card.title}`);
    form.innerHTML = `<div class="day-plan-editor-title">${escapeHtml(card.title)}</div>
        <label>Start <input type="time" name="start" required value="${toInput(card.slot.start)}" /></label>
        <label>Length <select name="minutes">${lengths.map((m) => `<option value="${m}"${m === card.slot.minutes ? " selected" : ""}>${duration(m)}</option>`).join("")}</select></label>
        <div class="day-plan-editor-actions">
            <button type="submit" class="productivity-section-link">Save</button>
            <button type="button" class="productivity-section-link" data-plan-action="open">Open card</button>
            <button type="button" class="productivity-section-link" data-plan-action="remove">Take off plan</button>
            <button type="button" class="productivity-section-link" data-plan-action="close">Close</button>
        </div>`;
    form.hidden = false;
    render();
    form.elements.start.focus({ preventScroll: true });
    form.scrollIntoView({ block: "nearest" });
}

function closeEditor({ refocus = false } = {}) {
    if (refocus) focusId = editingId;
    editingId = null;
    const form = $("dayPlanEditor");
    if (form) form.hidden = true;
    if (plan) render();
}

async function submitEditor(form) {
    const [h, m] = form.elements.start.value.split(":").map(Number);
    const start = h * 60 + m;
    const minutes = Math.min(Number(form.elements.minutes.value), DAY - start);
    if (!Number.isFinite(start) || minutes < SNAP) {
        showToast("That runs past midnight", "warning");
        return;
    }
    const id = editingId;
    if (await saveSlot(id, { start, minutes })) closeEditor({ refocus: true });
}

// ---- Dragging ----

let drag = null;
let suppressClickUntil = 0;

function minuteAt(y) {
    const r = $("dayPlanTrack").getBoundingClientRect();
    return range.start + ((y - r.top) / r.height) * (range.end - range.start);
}

function startDrag(e, id, mode) {
    const card = cardById(id);
    if (!card || card.done || e.button !== 0 || e.pointerType === "touch") return;
    const slot = card.slot;
    drag = {
        id: card.id,
        mode,
        title: card.title,
        x: e.clientX,
        y: e.clientY,
        minutes: slot?.minutes || DEFAULT_MINUTES,
        start: slot?.start,
        grab: mode === "move" ? minuteAt(e.clientY) - slot.start : 0,
        active: false,
        result: null
    };
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", cancelDrag);
    window.addEventListener("keydown", onDragKey, true);
}

function onDragMove(e) {
    if (!drag) return;
    if (!drag.active) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_THRESHOLD) return;
        drag.active = true;
        document.body.classList.add("day-plan-dragging");
        drag.ghost = document.createElement("div");
        drag.ghost.className = "day-plan-ghost";
        drag.ghost.textContent = drag.title;
        drag.ghost.hidden = drag.mode !== "add";
        document.body.appendChild(drag.ghost);
    }
    drag.ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 8}px)`;
    const r = $("dayPlanTrack").getBoundingClientRect();
    const over =
        drag.mode === "resize" ||
        (e.clientX >= r.left - 50 && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
    const at = minuteAt(e.clientY);
    if (!over) drag.result = null;
    else if (drag.mode === "resize") {
        const next = freeGaps(busySpans(drag.id), drag.start, DAY, 1)[0];
        const limit = next && next.start === drag.start ? next.end : DAY;
        drag.result = { start: drag.start, minutes: Math.max(SNAP, Math.min(limit, snap(at)) - drag.start) };
    } else {
        drag.result = dropSlot(drag.id, Math.max(0, Math.min(snap(at - drag.grab), range.end - SNAP)), drag.minutes);
    }
    const preview = $("dayPlanPreview");
    preview.hidden = !drag.result;
    if (drag.result) {
        preview.style.cssText = place(drag.result.start, Math.min(range.end, slotEnd(drag.result)));
        preview.textContent = `${clock(drag.result.start)}–${clock(slotEnd(drag.result))}`;
    }
}

function stopDrag() {
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", endDrag);
    window.removeEventListener("pointercancel", cancelDrag);
    window.removeEventListener("keydown", onDragKey, true);
    document.body.classList.remove("day-plan-dragging");
    drag?.ghost?.remove();
    const preview = $("dayPlanPreview");
    if (preview) preview.hidden = true;
    const d = drag;
    drag = null;
    return d;
}

function cancelDrag() {
    if (stopDrag()?.active) suppressClickUntil = Date.now() + 300;
}

function onDragKey(e) {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    cancelDrag();
}

function endDrag() {
    const d = stopDrag();
    if (!d?.active) return;
    suppressClickUntil = Date.now() + 300;
    if (d.result && (d.mode === "add" || d.result.start !== d.start || d.result.minutes !== d.minutes))
        void saveSlot(d.id, d.result);
}

// ---- Wiring ----

function onBlockKey(e) {
    const block = e.target.closest("[data-plan-card]");
    const card = block && cardById(block.dataset.planCard);
    if (!card?.slot) return;
    const { start, minutes } = card.slot;
    let slot;
    if (e.key === "Delete" || e.key === "Backspace") slot = null;
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        const step = e.key === "ArrowDown" ? SNAP : -SNAP;
        slot = e.shiftKey ? { start, minutes: minutes + step } : { start: start + step, minutes };
        if (slot.start < 0 || slot.minutes < SNAP || slotEnd(slot) > DAY) return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    focusId = card.id;
    void saveSlot(card.id, slot);
}

export function initDayPlan({ onChanged: changed }) {
    onChanged = changed;
    const section = $("dayPlanSection");
    const timeline = $("dayPlanTimeline");
    const form = $("dayPlanEditor");
    const list = $("standupPlanned");
    if (!section || !timeline || !form || !list) return;

    // A drag that ends over a button must not also click it
    $("reviewViewToday").addEventListener(
        "click",
        (e) => {
            if (Date.now() > suppressClickUntil) return;
            suppressClickUntil = 0;
            e.preventDefault();
            e.stopPropagation();
        },
        true
    );

    list.addEventListener("pointerdown", (e) => {
        const row = e.target.closest(".productivity-item");
        const id = row?.querySelector("[data-plan-schedule]")?.dataset.planSchedule;
        if (id && plan && !e.target.closest("[data-plan-schedule]")) startDrag(e, id, "add");
    });
    list.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-plan-schedule]");
        if (btn && plan) void scheduleNext(btn.dataset.planSchedule);
    });

    timeline.addEventListener("pointerdown", (e) => {
        const block = e.target.closest("[data-plan-card]");
        if (block) startDrag(e, block.dataset.planCard, e.target.closest(".day-plan-resize") ? "resize" : "move");
    });
    timeline.addEventListener("click", (e) => {
        const block = e.target.closest("[data-plan-card]");
        if (block) openEditor(block.dataset.planCard);
    });
    timeline.addEventListener("keydown", onBlockKey);

    form.addEventListener("submit", (e) => {
        e.preventDefault();
        void submitEditor(form);
    });
    form.addEventListener("click", (e) => {
        const action = e.target.closest("[data-plan-action]")?.dataset.planAction;
        if (action === "close") closeEditor({ refocus: true });
        else if (action === "open") void openCardById(editingId);
        else if (action === "remove") void saveSlot(editingId, null);
    });
    form.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        closeEditor({ refocus: true });
    });

    setInterval(() => {
        if (!plan || $("reviewViewToday").hidden || document.hidden || document.body.dataset.primaryView !== "review") return;
        if (nowMinutes() >= DAY)
            void onChanged(); // a new day: start fresh
        else placeNow();
    }, 60000);
}
