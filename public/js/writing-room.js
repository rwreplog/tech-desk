/**
 * Distraction-free fullscreen editor for description & notes fields.
 * Syncs live with the source input/textarea; Esc or Done returns focus to the field.
 */

let sourceElement = null;
let initialized = false;

function wordCount(text) {
    const t = String(text || "").trim();
    if (!t) return 0;
    return t.split(/\s+/).filter(Boolean).length;
}

function updateFooter(editor, countEl) {
    if (!countEl || !editor) return;
    const v = editor.value;
    const words = wordCount(v);
    const chars = v.length;
    countEl.textContent = `${chars.toLocaleString()} characters · ${words.toLocaleString()} word${words === 1 ? "" : "s"}`;
}

export function isWritingRoomOpen() {
    return document.getElementById("writingRoomOverlay")?.classList.contains("open") ?? false;
}

export function closeWritingRoom() {
    const overlay = document.getElementById("writingRoomOverlay");
    const editor = document.getElementById("writingRoomEditor");
    const prev = sourceElement;

    if (editor && sourceElement) {
        sourceElement.value = editor.value;
        sourceElement.dispatchEvent(new Event("input", { bubbles: true }));
        sourceElement.dispatchEvent(new Event("change", { bubbles: true }));
    }

    sourceElement = null;
    overlay?.classList.remove("open");
    document.body.classList.remove("writing-room-active");

    if (prev && document.body.contains(prev)) {
        requestAnimationFrame(() => prev.focus());
    }
}

export function openWritingRoom({ sourceField, title, kicker = "Writing room" }) {
    if (!sourceField || !document.body.contains(sourceField)) return;

    const overlay = document.getElementById("writingRoomOverlay");
    const editor = document.getElementById("writingRoomEditor");
    const titleEl = document.getElementById("writingRoomTitle");
    const kickerEl = document.getElementById("writingRoomKicker");
    const countEl = document.getElementById("writingRoomCount");

    if (!overlay || !editor) return;

    sourceElement = sourceField;
    editor.value = sourceField.value;
    if (titleEl) titleEl.textContent = title || "Writing";
    if (kickerEl) kickerEl.textContent = kicker;

    updateFooter(editor, countEl);
    overlay.classList.add("open");
    document.body.classList.add("writing-room-active");

    requestAnimationFrame(() => {
        editor.focus();
        editor.setSelectionRange(editor.value.length, editor.value.length);
    });

    if (typeof lucide !== "undefined") lucide.createIcons({ node: overlay });
}

function resolveCardTitle(form) {
    const t = form?.querySelector?.('[name="title"]')?.value?.trim();
    return t || "Card";
}

const FIELD_LABELS = {
    description: "Description",
    notes: "Notes"
};

export function initWritingRoom() {
    if (initialized) return;
    initialized = true;

    const overlay = document.getElementById("writingRoomOverlay");
    const editor = document.getElementById("writingRoomEditor");
    const done = document.getElementById("writingRoomDone");
    const countEl = document.getElementById("writingRoomCount");

    if (!overlay || !editor) return;

    editor.addEventListener("input", () => {
        if (sourceElement) sourceElement.value = editor.value;
        updateFooter(editor, countEl);
    });

    done?.addEventListener("click", () => closeWritingRoom());

    overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeWritingRoom();
    });

    document.addEventListener("click", (e) => {
        const btn = e.target.closest(".writing-room-trigger");
        if (!btn) return;
        const form = btn.closest("form");
        if (!form) return;
        const field = btn.dataset.writingFor;
        if (!field) return;
        const el = form.querySelector(`[name="${field}"]`);
        if (!el) return;

        const label = FIELD_LABELS[field] || field;
        const cardTitle = resolveCardTitle(form);
        openWritingRoom({
            sourceField: el,
            title: `${label} — ${cardTitle}`,
            kicker: "Writing room"
        });
    });
}
