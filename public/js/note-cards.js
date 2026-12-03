/**
 * Note lines ↔ cards. "Make cards" turns the selected lines into To Do cards and the lines into links to them;
 * links to finished cards are struck through.
 */
import { showToast } from "./ui.js";
import { parseInternalHref } from "./note-links.js";

const MAX_TITLE = 200;
const MAX_LINES = 50;

/**
 * The lines touched by the selection (the cursor's line when nothing is selected): { from, to, text, append }.
 * Headings, code blocks, ticked tasks and lines that already link to a card are left out. `append` is set when
 * the line has links or code of its own, which a card link around the whole line would replace.
 */
export function selectedLines(state) {
    const { from, to, empty } = state.selection;
    const lines = [];
    state.doc.nodesBetween(from, to, (node, pos, parent) => {
        if (!node.isTextblock) return true;
        if (node.type.name !== "paragraph") return false;
        if (parent?.type.name === "taskItem" && parent.attrs.checked) return false;
        let line = { from: pos + 1, to: pos + 1, text: "", append: false, linked: false };
        const parts = [line];
        node.forEach((child, offset) => {
            const start = pos + 1 + offset;
            if (child.type.name === "hardBreak") {
                line = { from: start + child.nodeSize, to: start + child.nodeSize, text: "", append: false, linked: false };
                parts.push(line);
                return;
            }
            line.to = start + child.nodeSize;
            line.text += child.text || "";
            for (const mark of child.marks) {
                if (mark.type.name === "code") line.append = true;
                if (mark.type.name !== "link") continue;
                if (parseInternalHref(mark.attrs.href)?.kind === "card") line.linked = true;
                else line.append = true;
            }
        });
        // A selection that only touches a line's edge (a drag ending at the start of the next line) doesn't include it
        lines.push(...parts.filter((l) => (empty ? from >= l.from && from <= l.to : from < l.to && to > l.from)));
        return false;
    });
    return lines
        .map((l) => ({ ...l, text: l.text.replace(/\s+/g, " ").trim() }))
        .filter((l) => l.text && !l.linked)
        .map(({ from: f, to: t, text, append }) => ({ from: f, to: t, text, append }));
}

async function createCard(text) {
    const long = text.length > MAX_TITLE;
    const res = await fetch("/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            title: long ? `${text.slice(0, MAX_TITLE - 1)}…` : text,
            description: long ? text : "",
            status: "To Do"
        })
    });
    if (!res.ok) throw new Error();
    const id = Number((await res.json()).card?.ID);
    if (!Number.isFinite(id)) throw new Error();
    return id;
}

let making = false;

export async function makeCardsFromSelection(editor) {
    if (making) return;
    const lines = selectedLines(editor.state);
    if (!lines.length) {
        showToast("Select the lines to turn into cards", "info");
        return;
    }
    if (lines.length > MAX_LINES) {
        showToast(`Select up to ${MAX_LINES} lines at a time`, "warning");
        return;
    }
    making = true;
    // Typing may go on while the cards are being made: keep each line's position current
    const follow = ({ transaction }) => {
        if (!transaction.docChanged) return;
        for (const l of lines) {
            l.from = transaction.mapping.map(l.from, 1);
            l.to = transaction.mapping.map(l.to, -1);
        }
    };
    editor.on("transaction", follow);
    let failed = false;
    try {
        for (const l of lines) l.id = await createCard(l.text);
    } catch {
        failed = true;
    } finally {
        editor.off("transaction", follow);
        making = false;
    }

    const made = lines.filter((l) => l.id);
    if (made.length && !editor.isDestroyed) {
        const { schema, tr } = editor.state;
        // Last line first, so inserted text doesn't shift the lines still to do
        for (const l of [...made].reverse()) {
            if (l.to <= l.from) continue;
            const link = schema.marks.link.create({ href: `card:${l.id}` });
            if (l.append) tr.insert(l.to, [schema.text(" "), schema.text(`Card ${l.id}`, [link])]);
            else tr.addMark(l.from, l.to, link);
        }
        editor.view.dispatch(tr);
    }
    if (made.length) {
        void import("./live-board.js").then((m) => m.syncBoardNow({ force: true }));
    }
    if (failed)
        showToast(
            made.length
                ? `Made ${made.length} of ${lines.length} cards, then the server stopped responding`
                : "Could not make the cards",
            "error"
        );
    else showToast(made.length === 1 ? "Card added to To Do" : `${made.length} cards added to To Do`, "success");
}

/**
 * Strikes through links to finished cards. The styling lives in a stylesheet, not in the note's own markup,
 * so it can never count as an edit. Returns a cleanup function.
 */
export function attachCardDoneMarks(editor) {
    const style = document.createElement("style");
    document.head.appendChild(style);
    let known = "";
    let timer = null;

    const linkedIds = () => {
        const ids = new Set();
        editor.state.doc.descendants((node) => {
            for (const mark of node.marks) {
                const t = mark.type.name === "link" ? parseInternalHref(mark.attrs.href) : null;
                if (t?.kind === "card") ids.add(t.id);
            }
        });
        return [...ids].sort((a, b) => a - b).join(",");
    };

    async function refresh() {
        if (editor.isDestroyed) return;
        const ids = linkedIds();
        known = ids;
        if (!ids) {
            style.textContent = "";
            return;
        }
        try {
            const { done = [] } = await (await fetch(`/card-done?ids=${ids}`, { cache: "no-store" })).json();
            if (ids !== known) return; // a newer check is under way
            const links = done.flatMap((id) => [
                `.desk-files-rich-root .desk-files-tiptap a[href="card:${Number(id)}"]`,
                `.desk-files-rich-root .desk-files-tiptap a[href="card://${Number(id)}"]`
            ]);
            style.textContent = links.length
                ? `${links.join(",")}{text-decoration:line-through;color:var(--text-muted);background:var(--bg-inset);--note-link-icon:var(--note-link-icon-done)}`
                : "";
        } catch {
            /* offline: links keep their last look */
        }
    }

    const onUpdate = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (!editor.isDestroyed && linkedIds() !== known) void refresh();
        }, 400);
    };
    const onView = () => void refresh();
    editor.on("update", onUpdate);
    window.addEventListener("focus", onView);
    window.addEventListener("kanban:primary-view-changed", onView);
    void refresh();

    return () => {
        clearTimeout(timer);
        editor.off("update", onUpdate);
        window.removeEventListener("focus", onView);
        window.removeEventListener("kanban:primary-view-changed", onView);
        style.remove();
    };
}
