/**
 * One "New" entry point for everything you can create: card, Today's TODO, quick win, note, link, calendar event.
 * Desktop: popover under the sidebar's New button. Phones: bottom sheet from the New floating button.
 */
import { ensureBoardPrimaryView, setPrimaryView } from "./desk-files.js";
import { openForm } from "./board.js";

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

function menuEl() {
    return document.getElementById("newMenu");
}

function isPhone() {
    return window.matchMedia("(max-width: 768px)").matches;
}

export function isNewMenuOpen() {
    return Boolean(menuEl() && !menuEl().hidden);
}

export function closeNewMenu() {
    const menu = menuEl();
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    menu.classList.remove("new-menu--sheet", "new-menu--popover");
    document.body.classList.remove("new-menu-open");
    document.getElementById("newMenuBtn")?.setAttribute("aria-expanded", "false");
}

/** @param {HTMLElement | null} anchor */
export function openNewMenu(anchor) {
    const menu = menuEl();
    if (!menu) return;
    const panel = menu.querySelector(".new-menu-panel");
    const sheet = isPhone() || !anchor;
    menu.classList.toggle("new-menu--sheet", sheet);
    menu.classList.toggle("new-menu--popover", !sheet);
    if (panel) {
        panel.style.top = "";
        panel.style.left = "";
        if (!sheet && anchor) {
            const r = anchor.getBoundingClientRect();
            panel.style.top = `${Math.round(r.bottom + 6)}px`;
            panel.style.left = `${Math.round(r.left)}px`;
        }
    }
    menu.hidden = false;
    document.body.classList.add("new-menu-open");
    document.getElementById("newMenuBtn")?.setAttribute("aria-expanded", "true");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: menu });
    menu.querySelector(".new-menu-item:not([hidden])")?.focus();
}

async function goBoard() {
    await ensureBoardPrimaryView();
    setPrimaryView("board");
}

const ACTIONS = {
    async card() {
        await goBoard();
        openForm();
    },
    async todo() {
        await goBoard();
        document.getElementById("inlineTodoBtn")?.click();
    },
    win() {
        /* #quickWinBtn has its own click handler (productivity.js) */
    },
    async note() {
        const m = await import("./desk-files.js");
        await m.openDeskFiles();
        await nextFrame();
        document.getElementById("deskFilesNewBtn")?.click();
    },
    async link() {
        const m = await import("./link-library.js");
        await m.openLinkLibrary();
        await nextFrame();
        document.getElementById("linkLibraryAddBtn")?.click();
    },
    async event() {
        const m = await import("./calendar-workspace.js");
        await m.openCalendarWorkspace();
        await nextFrame();
        const title = document.getElementById("calendarTitleInput");
        title?.scrollIntoView({ block: "center", behavior: "smooth" });
        title?.focus({ preventScroll: true });
    }
};

export function initNewMenu() {
    const menu = menuEl();
    if (!menu) return;
    const desktopBtn = document.getElementById("newMenuBtn");
    desktopBtn?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (isNewMenuOpen()) closeNewMenu();
        else openNewMenu(desktopBtn);
    });
    document.getElementById("newFab")?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (isNewMenuOpen()) closeNewMenu();
        else openNewMenu(null);
    });
    menu.addEventListener("click", (e) => {
        if (e.target.closest("[data-new-close]")) {
            closeNewMenu();
            return;
        }
        const item = e.target.closest("[data-new]");
        if (!item) return;
        closeNewMenu();
        void ACTIONS[item.dataset.new]?.();
    });
    menu.addEventListener("keydown", (e) => {
        const items = [...menu.querySelectorAll(".new-menu-item:not([hidden])")];
        const i = items.indexOf(document.activeElement);
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            closeNewMenu();
            desktopBtn?.focus();
        } else if (e.key === "ArrowDown") {
            e.preventDefault();
            items[(i + 1) % items.length]?.focus();
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            items[(i - 1 + items.length) % items.length]?.focus();
        }
    });
    document.addEventListener("click", (e) => {
        if (isNewMenuOpen() && !e.target.closest(".new-menu-panel")) closeNewMenu();
    });
    window.addEventListener("resize", closeNewMenu);
}
