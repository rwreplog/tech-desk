// Looks kept per device (localStorage): following the computer's light/dark setting, and compact cards.
// The inline script in board.ejs applies both before the first paint.
import { applyTheme } from "./profile.js";

const AUTO = "kanban-theme-auto"; // the dark theme to use, or missing when off
const CARDS = "kanban-card-size";
const dark = window.matchMedia("(prefers-color-scheme: dark)");
const $ = (id) => document.getElementById(id);

function followComputer() {
    const darkTheme = localStorage.getItem(AUTO);
    if (darkTheme) applyTheme(dark.matches ? darkTheme : "dawn");
}

function syncForm() {
    const darkTheme = localStorage.getItem(AUTO);
    $("themeAutoToggle").checked = Boolean(darkTheme);
    $("themeAutoDarkRow").hidden = !darkTheme;
    if (darkTheme) $("themeAutoDark").value = darkTheme;
    $("cardSizeSelect").value = localStorage.getItem(CARDS) === "compact" ? "compact" : "roomy";
}

export function initDeviceLook() {
    if (!$("themeAutoToggle")) return;
    const onChange = (id, fn) =>
        $(id).addEventListener("change", (e) => {
            e.stopPropagation(); // kept on this device, so nothing to save on the server
            fn(e.target);
            syncForm();
        });
    onChange("themeAutoToggle", (el) => {
        if (!el.checked) return localStorage.removeItem(AUTO);
        const now = localStorage.getItem("kanban-theme");
        localStorage.setItem(AUTO, [...$("themeAutoDark").options].some((o) => o.value === now) ? now : "midnight");
        followComputer();
    });
    onChange("themeAutoDark", (el) => {
        localStorage.setItem(AUTO, el.value);
        followComputer();
    });
    onChange("cardSizeSelect", (el) => {
        localStorage.setItem(CARDS, el.value);
        document.documentElement.toggleAttribute("data-compact-cards", el.value === "compact");
    });
    // Choosing a theme yourself turns following off
    $("themeSelectGrid").addEventListener("click", (e) => {
        if (!e.target.closest("[data-theme]")) return;
        localStorage.removeItem(AUTO);
        syncForm();
    });
    $("setupTheme")?.addEventListener("change", () => localStorage.removeItem(AUTO));
    dark.addEventListener("change", followComputer);
    syncForm();
}
