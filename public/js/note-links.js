/**
 * Links between notes and cards. In a note, typing [[ opens a picker of cards and notes; choosing one
 * inserts a link like [Fix login bug](card:42) or [Meeting notes](note:7). Clicking such a link opens
 * the card (on the board) or the note. Cards list the notes that mention them (Edit card → Linked notes).
 */
import { escapeHtml } from "./labels.js";

const TRIGGER = /\[\[([^[\]\n]{0,60})$/;
const MAX_ITEMS = 8;

/** Parses a card:/note: href into { kind, id } (null for anything else). */
export function parseInternalHref(href) {
    const m = /^(card|note):(?:\/\/)?(\d+)$/i.exec(String(href || "").trim());
    return m ? { kind: m[1].toLowerCase(), id: Number(m[2]) } : null;
}

async function loadTargets(getNotes, currentNoteId) {
    let cards = [];
    try {
        const { cards: list = [] } = await (await fetch("/board-sync", { cache: "no-store" })).json();
        cards = list.map((c) => ({ kind: "card", id: c.id, title: c.title, meta: c.status }));
    } catch {
        /* notes still work */
    }
    const notes = (getNotes() || [])
        .filter((n) => Number(n.id) !== Number(currentNoteId))
        .map((n) => ({ kind: "note", id: n.id, title: n.title || "Untitled", meta: n.folder || "Note" }));
    return [...cards, ...notes];
}

function rank(items, q) {
    const s = q.toLowerCase().trim();
    if (!s) return items.slice(0, MAX_ITEMS);
    return items
        .map((it) => {
            const t = it.title.toLowerCase();
            const score = t.startsWith(s) ? 0 : t.split(/\s+/).some((w) => w.startsWith(s)) ? 1 : t.includes(s) ? 2 : 9;
            return { it, score };
        })
        .filter((x) => x.score < 9)
        .sort((a, b) => a.score - b.score || a.it.title.length - b.it.title.length)
        .slice(0, MAX_ITEMS)
        .map((x) => x.it);
}

/**
 * Wires the [[ picker into a TipTap editor. `getNotes` returns the notebook's note summaries,
 * `currentNoteId` the open note (left out of the list). Returns a cleanup function.
 */
export function attachNoteLinkPicker(editor, { getNotes, currentNoteId }) {
    const popup = document.createElement("div");
    popup.className = "note-link-picker";
    popup.setAttribute("role", "listbox");
    popup.setAttribute("aria-label", "Link a card or note");
    popup.hidden = true;
    document.body.appendChild(popup);

    let targets = null;
    let items = [];
    let active = 0;
    let match = null; // { query, from, to }

    const close = () => {
        popup.hidden = true;
        match = null;
    };

    function render() {
        popup.innerHTML = items.length
            ? items
                  .map(
                      (
                          it,
                          i
                      ) => `<div class="note-link-option${i === active ? " is-active" : ""}" role="option" aria-selected="${i === active}" data-i="${i}">
                <i data-lucide="${it.kind === "card" ? "square-kanban" : "file-text"}" class="icon-sm" aria-hidden="true"></i>
                <span class="note-link-option-title">${escapeHtml(it.title)}</span>
                <span class="note-link-option-meta">${escapeHtml(it.kind === "card" ? it.meta : "Note")}</span>
            </div>`
                  )
                  .join("")
            : `<div class="note-link-empty">No cards or notes match “${escapeHtml(match?.query || "")}”</div>`;
        if (typeof lucide !== "undefined") lucide.createIcons({ node: popup });
        const coords = editor.view.coordsAtPos(match.to);
        popup.style.left = `${Math.min(coords.left, window.innerWidth - 340)}px`;
        popup.style.top = `${coords.bottom + 6}px`;
        popup.hidden = false;
    }

    async function check() {
        const { state } = editor;
        const sel = state.selection;
        if (!sel.empty) return close();
        const $from = sel.$from;
        const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 64), $from.parentOffset, undefined, "￼");
        const m = TRIGGER.exec(before);
        if (!m) return close();
        match = { query: m[1], from: sel.from - m[0].length, to: sel.from };
        if (!targets) targets = await loadTargets(getNotes, currentNoteId());
        if (!match) return; // closed while loading
        items = rank(targets, match.query);
        active = Math.min(active, Math.max(0, items.length - 1));
        render();
    }

    function choose(i) {
        const it = items[i];
        if (!it || !match) return;
        editor
            .chain()
            .focus()
            .deleteRange({ from: match.from, to: match.to })
            .insertContent([
                { type: "text", text: it.title, marks: [{ type: "link", attrs: { href: `${it.kind}:${it.id}` } }] },
                { type: "text", text: " " }
            ])
            .unsetMark("link")
            .run();
        close();
    }

    const onKey = (e) => {
        if (popup.hidden) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            e.stopPropagation();
            active = (active + (e.key === "ArrowDown" ? 1 : -1) + items.length) % Math.max(1, items.length);
            render();
        } else if (e.key === "Enter" || e.key === "Tab") {
            if (!items.length) return;
            e.preventDefault();
            e.stopPropagation();
            choose(active);
        } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            close();
        }
    };
    const onMouseDown = (e) => {
        const opt = e.target.closest(".note-link-option");
        if (!opt) return;
        e.preventDefault();
        choose(Number(opt.dataset.i));
    };
    const onUpdate = () => {
        targets = targets && match ? targets : null; // refresh the list each time the picker opens
        void check();
    };
    const onBlur = () => setTimeout(close, 120);

    editor.view.dom.addEventListener("keydown", onKey, true);
    popup.addEventListener("mousedown", onMouseDown);
    editor.on("update", onUpdate);
    editor.on("selectionUpdate", onUpdate);
    editor.on("blur", onBlur);

    return () => {
        editor.view.dom.removeEventListener("keydown", onKey, true);
        editor.off("update", onUpdate);
        editor.off("selectionUpdate", onUpdate);
        editor.off("blur", onBlur);
        popup.remove();
    };
}
