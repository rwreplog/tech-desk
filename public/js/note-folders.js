/** Notebook folder list: drag a note onto a folder to move it, and rename a folder in place. */
const NOTE_TYPE = "application/x-desk-note"; // not text, so a note dropped in the editor doesn't paste its id

let list = null;
let dragging = false;
let renaming = false;

/** The list must not be redrawn under a drag or a half-typed name. */
export function isFolderListBusy() {
    return dragging || renaming;
}

/**
 * @param {HTMLElement} listEl
 * @param {{ move: (id: number, folder: string) => Promise<void>, rename: (from: string, to: string) => Promise<void>, redraw: () => void }} actions
 */
export function initNoteFolders(listEl, { move, rename, redraw }) {
    list = listEl;
    const folderAt = (e) => (dragging ? e.target.closest(".desk-files-folder-block") : null);
    const folderOf = (block) => {
        const key = block.querySelector("[data-folder-key]").dataset.folderKey;
        return key === "__unfiled__" ? "" : key;
    };
    const mark = (block) => {
        list.querySelectorAll(".is-drop-target").forEach((el) => el !== block && el.classList.remove("is-drop-target"));
        block?.classList.add("is-drop-target");
    };

    list.addEventListener("dragstart", (e) => {
        const row = e.target.closest?.(".desk-files-list-row[draggable]");
        if (!row) return;
        dragging = true;
        e.dataTransfer.setData(NOTE_TYPE, row.querySelector("[data-id]").dataset.id);
        e.dataTransfer.effectAllowed = "move";
        // Changing the list inside dragstart can cancel the drag
        setTimeout(() => {
            if (!dragging) return;
            list.classList.add("is-dragging-note");
            row.classList.add("is-dragged");
        });
    });
    list.addEventListener("dragover", (e) => {
        const block = folderAt(e);
        mark(block);
        if (!block) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
    });
    list.addEventListener("dragleave", (e) => {
        if (!list.contains(e.relatedTarget)) mark(null);
    });
    list.addEventListener("drop", (e) => {
        const block = folderAt(e);
        if (!block) return;
        e.preventDefault();
        const id = Number(e.dataTransfer.getData(NOTE_TYPE));
        const folder = folderOf(block);
        endDrag();
        if (id) void move(id, folder);
    });
    list.addEventListener("dragend", () => {
        if (dragging) endDrag();
    });

    function endDrag() {
        dragging = false;
        list.classList.remove("is-dragging-note");
        list.querySelectorAll(".is-dragged").forEach((el) => el.classList.remove("is-dragged"));
        mark(null);
        redraw();
    }

    list.addEventListener("click", (e) => {
        const btn = e.target.closest(".desk-files-folder-rename-btn");
        if (btn) startRename(btn.closest(".desk-files-folder-block"));
    });
    list.addEventListener("keydown", (e) => {
        if (e.key !== "F2") return;
        const toggle = e.target.closest(".desk-files-folder-toggle");
        if (!toggle || toggle.dataset.folderKey === "__unfiled__") return;
        e.preventDefault();
        startRename(toggle.closest(".desk-files-folder-block"));
    });

    function startRename(block) {
        if (renaming) return;
        renaming = true;
        const from = folderOf(block);
        const head = block.querySelector(".desk-files-folder-head");
        const input = document.createElement("input");
        input.type = "text";
        input.className = "desk-files-folder-rename";
        input.maxLength = 120;
        input.value = from;
        input.setAttribute("aria-label", `New name for the folder ${from}`);
        head.classList.add("is-renaming");
        head.append(input);
        input.focus();
        input.select();

        const finish = async (save, refocus) => {
            if (!renaming) return;
            renaming = false;
            const to = input.value.trim();
            input.remove();
            head.classList.remove("is-renaming");
            const changed = save && to && to !== from;
            if (changed) await rename(from, to);
            else redraw();
            if (!refocus) return;
            const toggles = [...list.querySelectorAll(".desk-files-folder-toggle")];
            const find = (key) => toggles.find((t) => t.dataset.folderKey === key);
            ((changed && find(to)) || find(from))?.focus();
        };
        input.addEventListener("keydown", (e) => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            if (e.isComposing) return;
            e.preventDefault();
            e.stopPropagation();
            void finish(e.key === "Enter", true);
        });
        input.addEventListener("blur", () => void finish(true, false));
    }
}
