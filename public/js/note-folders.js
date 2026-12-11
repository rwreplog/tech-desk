/**
 * Notebook folder list: drag a note onto a folder to move it, rename a folder in place, and a folder menu
 * (⋯ or right-click) for a new note or subfolder there, rename, move into another folder, and delete.
 * Folder keys are paths: "Projects/Wi-Fi" is Wi-Fi inside Projects.
 */
import { escapeAttr, escapeHtml } from "./labels.js";
import { positionFloatingMenu } from "./utils.js";

const NOTE_TYPE = "application/x-desk-note"; // not text, so a note dropped in the editor doesn't paste its id

let list = null;
let dragging = false;
let renaming = false;

/** The list must not be redrawn under a drag or a half-typed name. */
export function isFolderListBusy() {
    return dragging || renaming;
}

const parentOf = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1);
const within = (path, base) => path === base || path.startsWith(base + "/");

/**
 * @param {HTMLElement} listEl
 * @param {{
 *   move: (id: number, folder: string) => Promise<void>,
 *   rename: (from: string, to: string) => Promise<unknown>,
 *   redraw: () => void,
 *   folders: () => string[],
 *   newNote: (folder: string) => void,
 *   newFolder: (parent: string) => void,
 *   remove: (folder: string) => void
 * }} actions
 */
export function initNoteFolders(listEl, { move, rename, redraw, folders, newNote, newFolder, remove }) {
    list = listEl;
    const folderAt = (e) => (dragging ? e.target.closest(".desk-files-folder-block") : null);
    const folderOf = (block) => {
        const key = block.querySelector(":scope > .desk-files-folder-head [data-folder-key]").dataset.folderKey;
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
        const menuBtn = e.target.closest(".desk-files-folder-menu-btn");
        if (menuBtn) {
            const r = menuBtn.getBoundingClientRect();
            openMenu(menuBtn.closest(".desk-files-folder-block"), r.left, r.bottom + 4, menuBtn);
        }
    });
    list.addEventListener("contextmenu", (e) => {
        const head = e.target.closest(".desk-files-folder-head");
        const block = head?.closest(".desk-files-folder-block");
        if (!block || !folderOf(block)) return;
        e.preventDefault();
        openMenu(block, e.clientX, e.clientY, head.querySelector(".desk-files-folder-toggle"));
    });

    // ---- Folder menu ----
    const menu = document.createElement("div");
    menu.className = "context-menu desk-files-folder-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Folder actions");
    document.body.append(menu);
    let menuFolder = "";
    let returnFocus = null;

    const item = (action, icon, label, extra = "") =>
        `<button type="button" class="context-item${action === "delete" ? " danger" : ""}" role="menuitem" data-folder-action="${action}" ${extra}><i data-lucide="${icon}" class="icon-sm" aria-hidden="true"></i> ${label}</button>`;

    function showMenu(html, x, y) {
        menu.innerHTML = html;
        menu.classList.add("visible");
        if (typeof lucide !== "undefined") lucide.createIcons({ node: menu });
        positionFloatingMenu(menu, x, y);
        menu.querySelector("button:not(:disabled)")?.focus();
    }

    function openMenu(block, x, y, focusBack) {
        menuFolder = folderOf(block);
        returnFocus = focusBack;
        const deep = menuFolder.split("/").length >= 5;
        showMenu(
            `<div class="context-group-label">${escapeHtml(nameOf(menuFolder))}</div>
            ${item("new-note", "file-plus", "New note here")}
            ${deep ? "" : item("new-folder", "folder-plus", "New subfolder")}
            ${item("rename", "pencil", "Rename")}
            ${item("move", "folder-input", "Move to…")}
            ${item("delete", "trash-2", "Delete folder")}`,
            x,
            y
        );
    }

    /** Where a folder can go: the top level or any folder that isn't it, inside it, or already its parent. */
    function showMoveTargets() {
        const from = menuFolder;
        const r = menu.getBoundingClientRect();
        // The folder it's in now stays in the list (marked, not choosable) so the tree reads right
        const targets = folders().filter((p) => !within(p, from));
        showMenu(
            `<div class="context-group-label">Move ${escapeHtml(nameOf(from))} to</div>
            ${parentOf(from) ? item("move-to", "list-tree", "Top level", 'data-target=""') : ""}
            ${targets
                .map(
                    (p) =>
                        `<button type="button" class="context-item desk-files-folder-menu-target" role="menuitem" data-folder-action="move-to" data-target="${escapeAttr(p)}" style="--depth:${p.split("/").length - 1}" title="${escapeAttr(p.split("/").join(" › "))}"${p === parentOf(from) ? ' disabled aria-disabled="true"' : ""}><i data-lucide="folder" class="icon-sm" aria-hidden="true"></i> ${escapeHtml(nameOf(p))}${p === parentOf(from) ? '<span class="desk-files-folder-menu-here">here now</span>' : ""}</button>`
                )
                .join("")}
            ${targets.length || parentOf(from) ? "" : '<p class="desk-files-folder-menu-none">No other folders yet</p>'}`,
            r.left,
            r.top
        );
    }

    function closeMenu(refocus = false) {
        if (!menu.classList.contains("visible")) return;
        menu.classList.remove("visible");
        if (refocus) returnFocus?.focus();
    }

    menu.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-folder-action]");
        if (!btn) return;
        const folder = menuFolder;
        const action = btn.dataset.folderAction;
        if (action === "move") return showMoveTargets();
        closeMenu();
        if (action === "new-note") newNote(folder);
        else if (action === "new-folder") newFolder(folder);
        else if (action === "delete") remove(folder);
        else if (action === "rename") {
            const toggle = [...list.querySelectorAll(".desk-files-folder-toggle")].find((t) => t.dataset.folderKey === folder);
            if (toggle) startRename(toggle.closest(".desk-files-folder-block"));
        } else if (action === "move-to") {
            const target = btn.dataset.target || "";
            void rename(folder, target ? `${target}/${nameOf(folder)}` : nameOf(folder));
        }
    });
    menu.addEventListener("keydown", (e) => {
        const items = [...menu.querySelectorAll("button:not(:disabled)")];
        const i = items.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            closeMenu(true);
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
        } else if (e.key === "Tab") {
            closeMenu(true);
        }
    });
    document.addEventListener("pointerdown", (e) => {
        if (!menu.contains(e.target) && !e.target.closest?.(".desk-files-folder-menu-btn")) closeMenu();
    });
    window.addEventListener("kanban:primary-view-changed", () => closeMenu());
    window.addEventListener("blur", () => closeMenu());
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
        const head = block.querySelector(":scope > .desk-files-folder-head");
        const input = document.createElement("input");
        input.type = "text";
        input.className = "desk-files-folder-rename";
        input.maxLength = 120;
        input.value = nameOf(from);
        input.setAttribute("aria-label", `New name for the folder ${nameOf(from)}`);
        head.classList.add("is-renaming");
        head.append(input);
        input.focus();
        input.select();

        const finish = async (save, refocus) => {
            if (!renaming) return;
            renaming = false;
            const name = input.value.trim().replace(/\//g, "-");
            const to = name ? (parentOf(from) ? `${parentOf(from)}/${name}` : name) : "";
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
