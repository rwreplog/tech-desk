/**
 * The New card and Edit card form (views/partials/dialogs/card-form.ejs): option chips with small
 * pickers, the checklist editor, and sections that stay out of the way until they hold something.
 * The form's named fields hold the values; everything else on screen is drawn from them.
 */
import { getBoardColumns, columnLabel, formatDisplayDate } from "./utils.js";
import { buildCardLabelsHtml, cardLinksForForm, collectCardLinkUrls, escapeAttr, escapeHtml } from "./labels.js";
import { parseSubtaskListFromStored } from "./subtasks-inline.js";
import { formatYMDLocal } from "./snooze.js";

const REPEATS = [
    ["", "Doesn't repeat"],
    ["daily", "Every day"],
    ["weekdays", "Every weekday"],
    ["weekly", "Every week"],
    ["monthly", "Every month"]
];
const SECTIONS = ["subtasks", "notes", "links"];
const FIELDS = ["title", "description", "dueDate", "notes", "snoozeUntil"];

const inDays = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return formatYMDLocal(d);
};
const nextMonday = () => inDays((8 - new Date().getDay()) % 7 || 7);
const splitLabels = (csv) =>
    String(csv || "")
        .split(",")
        .map((l) => l.trim())
        .filter(Boolean);

/** Choices for a property's picker: [value, label, hint]. */
function optionsFor(prop, value) {
    const day = (ymd, label) => [
        ymd,
        label,
        new Date(`${ymd}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
    ];
    switch (prop) {
        case "status":
            return getBoardColumns().map((c) => [c.key, columnLabel(c.key)]);
        case "priority":
            return ["High", "Medium", "Low"].map((p) => [p, p]);
        case "repeat":
            return REPEATS;
        case "dueDate":
            return [
                day(inDays(0), "Today"),
                day(inDays(1), "Tomorrow"),
                day(nextMonday(), "Next week"),
                ...(value ? [["", "No due date"]] : [])
            ];
        case "snoozeUntil":
            return [
                day(inDays(1), "Tomorrow"),
                day(inDays(3), "3 days"),
                day(inDays(7), "1 week"),
                ...(value ? [["", "Don't snooze"]] : [])
            ];
        default:
            return [];
    }
}

/** Text (or label chips) shown on the property's button; empty when it isn't set. */
function valueHtml(prop, value) {
    if (!value) return "";
    if (prop === "labels") return buildCardLabelsHtml(value);
    if (prop === "status") return escapeHtml(columnLabel(value));
    if (prop === "repeat") return escapeHtml(REPEATS.find(([v]) => v === value)?.[1] || value);
    if (prop === "dueDate" || prop === "snoozeUntil") return escapeHtml(formatDisplayDate(`${value}T00:00:00`));
    return escapeHtml(value);
}

function drawProp(form, el) {
    const prop = el.dataset.prop;
    const value = form.elements[prop].value;
    el.classList.toggle("is-set", Boolean(value));
    el.dataset.value = value;
    el.querySelector(".card-prop-value").innerHTML = valueHtml(prop, value);
    if (prop === "labels") {
        const selected = splitLabels(value).map((l) => l.toLowerCase());
        el.querySelectorAll(".label-chip").forEach((chip) => {
            const on = selected.includes(chip.dataset.label.toLowerCase());
            chip.classList.toggle("selected", on);
            chip.setAttribute("aria-pressed", String(on));
        });
        return;
    }
    const list = el.querySelector(".card-prop-options") || el.querySelector(".card-prop-pop");
    list.innerHTML = optionsFor(prop, value)
        .map(
            ([v, label, hint]) =>
                `<button type="button" class="card-prop-option" data-option="${escapeAttr(v)}" aria-pressed="${v === value}"><span>${escapeHtml(label)}</span>${hint ? `<span class="card-prop-option-hint">${escapeHtml(hint)}</span>` : ""}</button>`
        )
        .join("");
}

// --- Pickers ---
let openProp = null;

function closePicker({ focus = false } = {}) {
    if (!openProp) return;
    const el = openProp;
    openProp = null;
    el.querySelector(".card-prop-pop").hidden = true;
    const btn = el.querySelector(".card-prop-btn");
    btn.setAttribute("aria-expanded", "false");
    if (focus) btn.focus();
}

function openPicker(form, el) {
    closePicker();
    drawProp(form, el);
    const btn = el.querySelector(".card-prop-btn");
    const pop = el.querySelector(".card-prop-pop");
    pop.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    openProp = el;
    // Fixed, so the scrolling form doesn't clip it
    const b = btn.getBoundingClientRect();
    const p = pop.getBoundingClientRect();
    const below = b.bottom + 4 + p.height <= innerHeight - 8;
    pop.style.left = `${Math.max(8, Math.min(b.left, innerWidth - p.width - 8))}px`;
    pop.style.top = `${below ? b.bottom + 4 : Math.max(8, b.top - p.height - 4)}px`;
    (pop.querySelector('[aria-pressed="true"]') || pop.querySelector("button, input"))?.focus({ preventScroll: true });
}

function onPickerKeydown(e) {
    if (!openProp) return;
    if (e.key === "Escape") {
        // Only the picker closes, not the panel behind it
        e.preventDefault();
        e.stopImmediatePropagation();
        closePicker({ focus: true });
        return;
    }
    const pop = openProp.querySelector(".card-prop-pop");
    if (!pop.contains(e.target)) return;
    if (e.key === "Enter" && e.target.matches('input[type="date"]')) {
        e.preventDefault();
        closePicker({ focus: true });
    } else if (["ArrowDown", "ArrowUp"].includes(e.key) && e.target.matches("button")) {
        e.preventDefault();
        const items = [...pop.querySelectorAll("button")];
        items[(items.indexOf(e.target) + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
    }
}

// --- Checklist ---
function checklistRow({ text = "", done = false } = {}) {
    const li = document.createElement("li");
    li.className = "card-checklist-item";
    li.innerHTML = `<span class="card-checklist-handle" title="Drag to reorder" aria-hidden="true"><i data-lucide="grip-vertical" class="icon-sm"></i></span>
        <input type="checkbox" aria-label="Done" />
        <input type="text" class="card-checklist-text" aria-label="Checklist item" title="Enter adds an item · Alt+↑/↓ moves it" placeholder="New item" autocomplete="off" maxlength="500" />
        <button type="button" class="card-checklist-remove" title="Remove item" aria-label="Remove item"><i data-lucide="x" class="icon-sm"></i></button>`;
    li.querySelector('[type="checkbox"]').checked = done;
    li.querySelector(".card-checklist-text").value = text;
    return li;
}

const checklistOf = (form) => form.querySelector(".card-checklist");

/** Rows → the stored "0:text|1:text" field, plus the count. */
function syncChecklist(form) {
    const items = [...checklistOf(form).children]
        .map((li) => ({
            done: li.querySelector('[type="checkbox"]').checked,
            text: li.querySelector(".card-checklist-text").value.replace(/\|/g, "/").trim() // "|" separates items
        }))
        .filter((i) => i.text);
    form.elements.subtasks.value = items.map((i) => `${i.done ? 1 : 0}:${i.text}`).join("|");
    form.querySelector(".card-checklist-count").textContent = items.length
        ? `${items.filter((i) => i.done).length}/${items.length}`
        : "";
}

function addChecklistRow(form, { after = null, ...item } = {}) {
    const row = checklistRow(item);
    if (after) after.after(row);
    else checklistOf(form).appendChild(row);
    if (typeof lucide !== "undefined") lucide.createIcons({ node: row });
    row.querySelector(".card-checklist-text").focus();
    return row;
}

function removeChecklistRow(form, row) {
    const next = row.previousElementSibling || row.nextElementSibling;
    row.remove();
    syncChecklist(form);
    (next?.querySelector(".card-checklist-text") || form.querySelector(".card-checklist-add")).focus();
}

function onChecklistKeydown(form, e) {
    const row = e.target.closest(".card-checklist-item");
    if (!row || !e.target.matches(".card-checklist-text") || e.isComposing) return;
    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault(); // Enter would submit the form
        if (e.target.value.trim()) addChecklistRow(form, { after: row });
    } else if (e.key === "Backspace" && !e.target.value) {
        e.preventDefault();
        removeChecklistRow(form, row);
    } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        if (e.key === "ArrowUp") row.previousElementSibling?.before(row);
        else row.nextElementSibling?.after(row);
        e.target.focus();
        syncChecklist(form);
    }
}

/** Pasting several lines makes one item per line. */
function onChecklistPaste(form, e) {
    if (!e.target.matches(".card-checklist-text")) return;
    const lines = (e.clipboardData?.getData("text") || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    if (lines.length < 2) return;
    e.preventDefault();
    let row = e.target.closest(".card-checklist-item");
    e.target.setRangeText(lines.shift(), e.target.selectionStart, e.target.selectionEnd, "end");
    lines.forEach((text) => (row = addChecklistRow(form, { after: row, text })));
    syncChecklist(form);
}

// --- Sections ---
function showSection(form, name, show) {
    form.querySelector(`[data-section="${name}"]`).hidden = !show;
    form.querySelector(`[data-reveal="${name}"]`).hidden = show;
}

// --- Public ---

/** Redraws the option chips from the form's fields. */
export function refreshCardForm(form) {
    if (!form.elements.status.value) form.elements.status.value = getBoardColumns()[0].key;
    if (!form.elements.priority.value) form.elements.priority.value = "Medium";
    form.querySelectorAll(".card-prop").forEach((el) => drawProp(form, el));
}

/** Puts a card's values (dataset names) in the form; anything missing is cleared. */
export function fillCardForm(form, card) {
    closePicker();
    FIELDS.forEach((name) => {
        if (form.elements[name]) form.elements[name].value = card[name] || "";
    });
    ["status", "priority", "labels", "repeat"].forEach((name) => (form.elements[name].value = card[name] || ""));
    form.elements.links.value = cardLinksForForm(card.links);
    checklistOf(form).replaceChildren(...parseSubtaskListFromStored(card.subtasks).map(checklistRow));
    syncChecklist(form);
    form.dataset.initialSubtasks = form.elements.subtasks.value;
    SECTIONS.forEach((name) => showSection(form, name, Boolean(form.elements[name].value.trim())));
    refreshCardForm(form);
    if (typeof lucide !== "undefined") lucide.createIcons({ node: form });
}

/** The form's values; `subtasks` is in the stored format. */
export function readCardForm(form) {
    const f = form.elements;
    return {
        ...Object.fromEntries(FIELDS.filter((n) => f[n]).map((n) => [n, f[n].value.trim()])),
        status: f.status.value,
        priority: f.priority.value,
        labels: f.labels.value,
        repeat: f.repeat.value,
        links: collectCardLinkUrls(f.links.value.replace(/\r?\n/g, "|")).join("|"),
        subtasks: f.subtasks.value,
        subtasksChanged: f.subtasks.value !== form.dataset.initialSubtasks
    };
}

function wireCardForm(form) {
    form.addEventListener("click", (e) => {
        const prop = e.target.closest(".card-prop");
        if (prop && e.target.closest(".card-prop-btn")) {
            if (openProp === prop) closePicker({ focus: true });
            else openPicker(form, prop);
            return;
        }
        const option = e.target.closest("[data-option]");
        if (option) {
            form.elements[prop.dataset.prop].value = option.dataset.option;
            closePicker({ focus: true });
            drawProp(form, prop);
            return;
        }
        const chip = e.target.closest(".label-chip");
        if (chip) {
            const name = chip.dataset.label;
            const current = splitLabels(form.elements.labels.value);
            const rest = current.filter((l) => l.toLowerCase() !== name.toLowerCase());
            form.elements.labels.value = (rest.length === current.length ? [...current, name] : rest).join(",");
            drawProp(form, prop);
            return;
        }
        const reveal = e.target.closest("[data-reveal]");
        if (reveal) {
            const name = reveal.dataset.reveal;
            showSection(form, name, true);
            if (name === "subtasks") addChecklistRow(form);
            else form.elements[name].focus();
            return;
        }
        if (e.target.closest(".card-checklist-add")) addChecklistRow(form);
        const remove = e.target.closest(".card-checklist-remove");
        if (remove) removeChecklistRow(form, remove.closest(".card-checklist-item"));
    });
    form.addEventListener("change", (e) => {
        if (e.target.matches('.card-prop input[type="date"]')) drawProp(form, e.target.closest(".card-prop"));
    });
    const list = checklistOf(form);
    list.addEventListener("input", () => syncChecklist(form));
    list.addEventListener("keydown", (e) => onChecklistKeydown(form, e));
    list.addEventListener("paste", (e) => onChecklistPaste(form, e));
    if (typeof Sortable !== "undefined") {
        new Sortable(list, { handle: ".card-checklist-handle", animation: 150, onEnd: () => syncChecklist(form) });
    }
    form.querySelector(".card-form-body").addEventListener("scroll", () => closePicker(), { passive: true });
}

export function initCardForms() {
    const forms = ["addForm", "editForm"].map((id) => document.getElementById(id)).filter(Boolean);
    forms.forEach((form) => {
        wireCardForm(form);
        fillCardForm(form, {});
    });
    document.addEventListener("keydown", onPickerKeydown, true);
    // Clicking or tabbing out closes the open picker
    const leave = (e) => {
        if (openProp && e.target instanceof Node && !openProp.contains(e.target)) closePicker();
    };
    document.addEventListener("pointerdown", leave, true);
    document.addEventListener("focusin", leave);
    window.addEventListener("resize", () => closePicker());
}
