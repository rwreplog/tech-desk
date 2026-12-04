import { showToast, showToastWithAction, dismissAllToasts } from "./ui.js";
import { collectCardLinkUrls } from "./card-links.js";
import { relocateCardToColumn } from "./board-move-dom.js";
import { loadStats } from "./stats.js";
import { columnLabel } from "./utils.js";
import { refreshDeskProductivityHints } from "./desk-productivity.js";

const undoStack = [];
const MAX_UNDO = 20;
let undoSeq = 0;

function pushUndo(action) {
    undoStack.push(action);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
}

function isEditableTarget(el) {
    if (!el || !(el instanceof Element)) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function findCardByTitle(title) {
    return document.querySelector(`.card[data-title="${CSS.escape(title)}"]`);
}

async function undoMoveInPlace(title, fromStatus) {
    const res = await fetch("/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: findCardByTitle(title)?.dataset.id, title, newStatus: fromStatus })
    });
    if (!res.ok) throw new Error("move");
    const data = await res.json();
    const card = findCardByTitle(title);
    if (!card) {
        window.location.reload();
        return;
    }
    relocateCardToColumn(card, fromStatus, {
        completedAt: data.completedAt || null,
        statusEnteredAt: data.statusEnteredAt || null
    });
    loadStats();
    refreshDeskProductivityHints();
}

/**
 * Record a successful column move for Ctrl/Cmd+Z and show a toast with Undo.
 * @param {{ title: string, fromStatus: string, toStatus: string }} p
 */
export function recordMoveUndo({ title, fromStatus, toStatus }) {
    const id = ++undoSeq;
    pushUndo({ type: "move", title, fromStatus, toStatus, id });
    const short = title.length > 42 ? `${title.slice(0, 40)}…` : title;
    showToastWithAction(`Moved to ${columnLabel(toStatus)}: ${short}`, "success", {
        actionLabel: "Undo",
        duration: 9000,
        onAction: async () => {
            const top = undoStack[undoStack.length - 1];
            if (!top || top.type !== "move" || top.id !== id) {
                showToast("That move is no longer the latest undo.", "warning");
                return;
            }
            undoStack.pop();
            try {
                await undoMoveInPlace(top.title, top.fromStatus);
                showToast(`Moved back to ${top.fromStatus}`, "success");
            } catch {
                undoStack.push(top);
                showToast("Could not undo move", "error");
            }
        }
    });
}

/**
 * @param {DOMStringMap} ds
 * @param {string} status
 */
function cardSnapshotFromDataset(ds, status) {
    return {
        status,
        title: ds.title || "",
        description: ds.description || "",
        priority: ds.priority || "Medium",
        dueDate: ds.dueDate || "",
        clickupLink: ds.clickupLink || "",
        notes: ds.notes || "",
        subtasks: ds.subtasks || "",
        labels: ds.labels || "",
        links: ds.links || "",
        created: ds.created || "",
        pinned: ds.pinned || "",
        blocker: ds.blocker || "",
        parked: ds.parked || "",
        parkedAt: ds.parkedAt || "",
        parkedMsAccum: ds.parkedMsAccum || "0",
        snoozeUntil: ds.snoozeUntil || "",
        tags: ds.tags || "",
        completedAt: ds.completedAt || ""
    };
}

async function restoreCardFromSnapshot(s) {
    const body = {
        title: s.title,
        description: s.description || "",
        status: s.status,
        priority: s.priority || "Medium",
        dueDate: s.dueDate || "",
        ahaLink: "",
        notes: s.notes || "",
        tags: s.tags || "",
        labels: s.labels || "",
        links: collectCardLinkUrls(s.links, s.clickupLink).join("|"),
        subtasksAsStored: s.subtasks || "",
        createdAt: s.created || undefined,
        completedAt: s.completedAt || "",
        snoozeUntil: s.snoozeUntil || "",
        pinned: s.pinned === "1",
        isBlocker: s.blocker === "1",
        isParked: s.parked === "1",
        parkedAt: s.parkedAt || "",
        parkedMsAccum: s.parkedMsAccum != null ? Number(s.parkedMsAccum) || 0 : 0
    };
    const res = await fetch("/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error();
}

/**
 * After a card is removed from the DOM, offer toast + stack undo.
 * @param {{ title: string, status: string, dataset: DOMStringMap }} p
 */
export function recordCardDeleteUndo({ title, status, dataset }) {
    const id = ++undoSeq;
    const snapshot = cardSnapshotFromDataset(dataset, status);
    pushUndo({ type: "delete", id, title, snapshot });
    const short = title.length > 42 ? `${title.slice(0, 40)}…` : title;
    showToastWithAction(`Deleted: ${short}`, "success", {
        actionLabel: "Undo",
        duration: 10000,
        onAction: async () => {
            const top = undoStack[undoStack.length - 1];
            if (!top || top.type !== "delete" || top.id !== id) {
                showToast("That delete is no longer the latest undo.", "warning");
                return;
            }
            undoStack.pop();
            try {
                await restoreCardFromSnapshot(top.snapshot);
                location.reload();
            } catch {
                undoStack.push(top);
                showToast("Could not restore card", "error");
            }
        }
    });
}

async function restoreDeskNoteFromSnapshot(snap) {
    const res = await fetch("/desk-files/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            title: snap.title != null ? String(snap.title) : "Untitled",
            body: snap.body != null ? String(snap.body) : "",
            folder: snap.folder != null ? String(snap.folder) : "",
            meeting: snap.meeting || undefined,
            kind: snap.kind
        })
    });
    if (!res.ok) throw new Error();
    const data = await res.json();
    if (snap.pinned && data.id != null) {
        const u = await fetch("/desk-files/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: data.id, pinned: true })
        });
        if (!u.ok) throw new Error();
    }
}

/**
 * @param {{ title: string, body: string, folder: string, pinned?: boolean }} snapshot
 */
export function recordDeskFileDeleteUndo(snapshot) {
    const id = ++undoSeq;
    pushUndo({ type: "deskDelete", id, snapshot: { ...snapshot } });
    const t = (snapshot.title || "Note").trim() || "Note";
    const short = t.length > 36 ? `${t.slice(0, 34)}…` : t;
    showToastWithAction(`Note deleted: ${short}`, "success", {
        actionLabel: "Undo",
        duration: 12000,
        onAction: async () => {
            const top = undoStack[undoStack.length - 1];
            if (!top || top.type !== "deskDelete" || top.id !== id) {
                showToast("That delete is no longer the latest undo.", "warning");
                return;
            }
            undoStack.pop();
            try {
                await restoreDeskNoteFromSnapshot(top.snapshot);
                location.reload();
            } catch {
                undoStack.push(top);
                showToast("Could not restore note", "error");
            }
        }
    });
}

async function restoreDeleted({ token, onRestored }) {
    const res = await fetch("/undo-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token })
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Could not undo");
    await onRestored?.();
}

/**
 * Undo (toast and Ctrl/Cmd+Z) for a delete whose route answered with an `undo` token.
 * @param {{ message: string, token: string | null, onRestored?: () => unknown }} p
 */
export function recordServerDeleteUndo({ message, token, onRestored }) {
    if (!token) return showToast(message, "success");
    const action = { type: "serverDelete", token, onRestored };
    pushUndo(action);
    showToastWithAction(message, "success", {
        actionLabel: "Undo",
        duration: 10000,
        onAction: async () => {
            const at = undoStack.indexOf(action);
            if (at >= 0) undoStack.splice(at, 1);
            try {
                await restoreDeleted(action);
                showToast("Restored", "success");
            } catch (e) {
                showToast(e.message, "error");
            }
        }
    });
}

async function applyUndoAction(action) {
    if (action.type === "serverDelete") {
        await restoreDeleted(action);
        showToast("Restored", "success");
        return;
    }
    if (action.type === "move") {
        await undoMoveInPlace(action.title, action.fromStatus);
        showToast(`Undid move — back to ${action.fromStatus}`, "success");
        return;
    }
    if (action.type === "delete") {
        await restoreCardFromSnapshot(action.snapshot);
        location.reload();
        return;
    }
    if (action.type === "deskDelete") {
        await restoreDeskNoteFromSnapshot(action.snapshot);
        location.reload();
        return;
    }
}

export function initDestructiveUndo() {
    document.addEventListener("keydown", async (e) => {
        const mod = e.ctrlKey || e.metaKey;
        if (!mod || e.key.toLowerCase() !== "z" || e.shiftKey || undoStack.length === 0) return;
        if (isEditableTarget(e.target)) return;

        e.preventDefault();
        dismissAllToasts();
        const action = undoStack.pop();
        if (!action) return;

        try {
            await applyUndoAction(action);
        } catch (err) {
            console.error("Undo failed:", err);
            undoStack.push(action);
            showToast("Could not undo", "error");
        }
    });
}
