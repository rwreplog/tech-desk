import { userProfile } from "./profile.js";

const LS_THEME_MOMENTS = "kanbanEnableThemeMoments";
/** Local hours (inclusive start, exclusive end) for the warm “dawn” tint. */
const DAWN_HOUR_START = 6;
const DAWN_HOUR_END = 10;

let tickId = null;

export function readThemeMomentsPref() {
    try {
        userProfile.enableThemeMoments = localStorage.getItem(LS_THEME_MOMENTS) !== "false";
    } catch {
        userProfile.enableThemeMoments = true;
    }
    return userProfile.enableThemeMoments !== false;
}

export function saveThemeMomentsPrefFromForm() {
    try {
        localStorage.setItem(
            LS_THEME_MOMENTS,
            document.getElementById("toggleThemeMoments")?.checked === false ? "false" : "true"
        );
    } catch {
        /* ignore */
    }
    readThemeMomentsPref();
    syncThemeMoments();
}

/**
 * Apply ambient theme moments:
 * - soft warm tint during morning hours
 */
export function syncThemeMoments() {
    const root = document.documentElement;
    if (userProfile.enableThemeMoments === false) {
        root.removeAttribute("data-theme-moment");
        return;
    }

    const hour = new Date().getHours();
    if (hour >= DAWN_HOUR_START && hour < DAWN_HOUR_END) {
        root.setAttribute("data-theme-moment", "dawn");
        return;
    }

    root.removeAttribute("data-theme-moment");
}

export function initThemeMoments() {
    readThemeMomentsPref();
    syncThemeMoments();

    if (tickId != null) clearInterval(tickId);
    tickId = window.setInterval(syncThemeMoments, 5 * 60 * 1000);

    window.addEventListener("kanban:primary-view-changed", () => syncThemeMoments());
}
