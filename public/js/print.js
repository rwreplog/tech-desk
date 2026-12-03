// Printing (and Save as PDF): light colors whatever the theme, and the note's title as the file name. Layout: print.css.
let before = null;

function prepare() {
    if (before) return;
    const root = document.documentElement;
    before = { theme: root.getAttribute("data-theme"), title: document.title };
    root.setAttribute("data-theme", "dawn");
    const view = document.body.dataset.primaryView;
    const noteTitle = document.getElementById("deskFilesTitleInput")?.value.trim();
    if (view === "desk-files" && noteTitle) {
        document.querySelector(".desk-files-title-row")?.setAttribute("data-print-title", noteTitle);
        document.title = noteTitle;
    } else if (view === "review") {
        document.title = `Review ${document.getElementById("reviewWeekRange")?.textContent || ""}`.trim();
    }
}

function restore() {
    if (!before) return;
    if (before.theme) document.documentElement.setAttribute("data-theme", before.theme);
    else document.documentElement.removeAttribute("data-theme");
    document.title = before.title;
    before = null;
}

export function initPrint() {
    window.addEventListener("beforeprint", prepare);
    window.addEventListener("afterprint", restore);
    document.querySelectorAll("[data-print]").forEach((btn) => btn.addEventListener("click", () => window.print()));
}
